(function () {
  window.RVG = window.RVG || {};

  const CHUNK_SIZE = 16;
  const CHUNK_HEIGHT = 128;
  const CHUNK_VOL = CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE;
  const SEA_LEVEL = 42;

  const B = RVG.BlockId;

  function chunkKey(cx, cz) {
    return `${cx},${cz}`;
  }

  function worldToChunk(wx) {
    return Math.floor(wx / 16);
  }

  function worldToLocal(wx) {
    return ((wx % 16) + 16) % 16;
  }

  class Chunk {
    constructor(cx, cz) {
      this.cx = cx;
      this.cz = cz;
      this.key = chunkKey(cx, cz);
      this.blocks = new Uint16Array(CHUNK_VOL);
      this.light = new Uint8Array(CHUNK_VOL);
      this.biomes = new Uint8Array(256);
      this.maxSolidY = 1;
      this.generated = false;
      this.lit = false;
      this.dirtyMesh = false;
      this.dirtySave = false;
      this.glMesh = null;
    }

    getState(lx, ly, lz) {
      return this.blocks[(ly << 8) | (lz << 4) | lx];
    }

    setState(lx, ly, lz, state) {
      this.blocks[(ly << 8) | (lz << 4) | lx] = state;
      if ((state & 0xFF) !== 0 && ly > this.maxSolidY) {
        this.maxSolidY = ly;
      }
    }
  }

  // Reusable light BFS queues (up to 65536 nodes, storing packed chunk-local or world coords)
  const bfsQueue = new Int32Array(131072 * 4); // [wx, wy, wz, val]

  class World {
    constructor(meta, savedChunksMap) {
      this.meta = meta;
      this.seedStr = meta.seed || 'A Random Voxel game';
      this.seedNum = RVG.Noise.hashString(this.seedStr);
      this.worldType = meta.worldType || 'normal'; // 'normal' | 'flat'
      this.timeOfDay = typeof meta.timeOfDay === 'number' ? meta.timeOfDay : 0.22;

      this.noiseCont = new RVG.Noise.SimplexNoise(this.seedNum + 11);
      this.noiseDetail = new RVG.Noise.SimplexNoise(this.seedNum + 23);
      this.noiseRidged = new RVG.Noise.SimplexNoise(this.seedNum + 37);
      this.noiseRiver = new RVG.Noise.SimplexNoise(this.seedNum + 53);
      this.noiseTemp = new RVG.Noise.SimplexNoise(this.seedNum + 71);
      this.noiseMoist = new RVG.Noise.SimplexNoise(this.seedNum + 89);
      this.noiseCaveA = new RVG.Noise.SimplexNoise(this.seedNum + 101);
      this.noiseCaveB = new RVG.Noise.SimplexNoise(this.seedNum + 131);
      this.noiseOre = new RVG.Noise.SimplexNoise(this.seedNum + 157);

      this.chunks = new Map(); // "cx,cz" -> Chunk
      this.savedChunkData = savedChunksMap || new Map(); // "cx,cz" -> Uint16Array
      this.modifiedChunksToSave = new Set(); // "cx,cz"

      this.fallingBlocks = []; // { x, y, z, vy, blockId }
      this.waterQueue = [];
      this.waterQueuedSet = new Set();
      this.waterTimer = 0;

      this.biomeCache = new Map();
    }

    getChunk(cx, cz) {
      return this.chunks.get(chunkKey(cx, cz)) || null;
    }

    getBlockState(wx, wy, wz) {
      if (wy < 0 || wy >= CHUNK_HEIGHT) return 0;
      const cx = worldToChunk(wx);
      const cz = worldToChunk(wz);
      const chunk = this.chunks.get(chunkKey(cx, cz));
      if (!chunk) return 0;
      return chunk.blocks[(wy << 8) | (worldToLocal(wz) << 4) | worldToLocal(wx)];
    }

    getBlockId(wx, wy, wz) {
      return this.getBlockState(wx, wy, wz) & 0xFF;
    }

    getBlockMeta(wx, wy, wz) {
      return (this.getBlockState(wx, wy, wz) >> 8) & 0xFF;
    }

    getPackedLight(wx, wy, wz) {
      if (wy < 0) return 0;
      if (wy >= CHUNK_HEIGHT) return 0xF0;
      const chunk = this.chunks.get(chunkKey(worldToChunk(wx), worldToChunk(wz)));
      if (!chunk) return 0xF0;
      return chunk.light[(wy << 8) | (worldToLocal(wz) << 4) | worldToLocal(wx)];
    }

    setBlockState(wx, wy, wz, state, options = {}) {
      if (wy < 0 || wy >= CHUNK_HEIGHT) return false;
      const cx = worldToChunk(wx);
      const cz = worldToChunk(wz);
      const chunk = this.chunks.get(chunkKey(cx, cz));
      if (!chunk) return false;

      const lx = worldToLocal(wx);
      const lz = worldToLocal(wz);
      const idx = (wy << 8) | (lz << 4) | lx;
      const prevState = chunk.blocks[idx];
      if (prevState === state) return false;

      chunk.blocks[idx] = state;
      if ((state & 0xFF) !== 0 && wy > chunk.maxSolidY) {
        chunk.maxSolidY = wy;
      }

      if (!options.skipSaveMark) {
        chunk.dirtySave = true;
        this.modifiedChunksToSave.add(chunk.key);
        this.savedChunkData.set(chunk.key, chunk.blocks);
      }

      // Mark chunk + touching neighbors dirty for meshing
      this._markMeshDirtyAt(wx, wz);

      // Update lighting locally
      if (!options.skipLight) {
        this._updateLightAt(wx, wy, wz, prevState & 0xFF, state & 0xFF);
      }

      // Schedule gravity & water neighbor updates
      if (!options.skipPhysics) {
        this.schedulePhysicsAround(wx, wy, wz);
      }

      return true;
    }

    _markMeshDirtyAt(wx, wz) {
      const cx = worldToChunk(wx);
      const cz = worldToChunk(wz);
      const lx = worldToLocal(wx);
      const lz = worldToLocal(wz);
      const c = this.getChunk(cx, cz);
      if (c) c.dirtyMesh = true;
      if (lx === 0) { const n = this.getChunk(cx - 1, cz); if (n) n.dirtyMesh = true; }
      if (lx === 15) { const n = this.getChunk(cx + 1, cz); if (n) n.dirtyMesh = true; }
      if (lz === 0) { const n = this.getChunk(cx, cz - 1); if (n) n.dirtyMesh = true; }
      if (lz === 15) { const n = this.getChunk(cx, cz + 1); if (n) n.dirtyMesh = true; }
    }

    // ==================== BIOME & TERRAIN SAMPLING ====================
    getClimateAt(wx, wz) {
      const warpX = this.noiseDetail.noise2D(wx * 0.008, wz * 0.008) * 18;
      const warpZ = this.noiseDetail.noise2D(wx * 0.008 + 90, wz * 0.008 - 90) * 18;
      const sx = wx + warpX;
      const sz = wz + warpZ;
      const temp = this.noiseTemp.fbm2D(sx * 0.0032, sz * 0.0032, 3);
      const moist = this.noiseMoist.fbm2D(sx * 0.0032 + 200, sz * 0.0032 - 200, 3);
      return { temp, moist };
    }

    getBiomeAt(wx, wz) {
      if (this.worldType === 'flat') return 0;
      const chunk = this.chunks.get(chunkKey(worldToChunk(wx), worldToChunk(wz)));
      if (chunk && chunk.generated) {
        return chunk.biomes[(worldToLocal(wz) << 4) | worldToLocal(wx)];
      }
      return this._computeBiome(wx, wz);
    }

    _computeBiome(wx, wz) {
      if (this.worldType === 'flat') return 0;
      const { temp, moist } = this.getClimateAt(wx, wz);
      if (temp < -0.18) return 2; // Taiga Nevada
      if (temp > 0.24) return 1;  // Deserto Dourado
      if (moist > 0.08) return 3; // Selva Tropical
      return 0;                   // Planície Verdejante
    }

    _computeSurfaceInfo(wx, wz) {
      if (this.worldType === 'flat') {
        return { height: 32, biome: 0, riverFactor: 0, ridgeFactor: 0 };
      }

      const biome = this._computeBiome(wx, wz);
      const cont = this.noiseCont.fbm2D(wx * 0.0026, wz * 0.0026, 4);
      const detail = this.noiseDetail.fbm2D(wx * 0.013, wz * 0.013, 3);
      const ridged = this.noiseRidged.ridged2D(wx * 0.0052, wz * 0.0052, 4);
      const riverRaw = Math.abs(this.noiseRiver.fbm2D(wx * 0.0028, wz * 0.0028, 3));
      const riverFactor = Math.max(0, 1.0 - riverRaw * 11.5);

      // Base height curve (continentalness -> ocean, lowland, highland)
      let baseH = 44 + cont * 20 + detail * 6;

      // Biome height modulation
      if (biome === 1) {
        // Desert: sweeping dunes + occasional flat sandstone mesa
        const dune = Math.sin(wx * 0.06 + detail * 4.0) * 3.2 + detail * 4.0;
        const mesaMask = Math.max(0, cont - 0.15) * 42;
        baseH = 45 + cont * 12 + dune + Math.min(18, mesaMask);
      } else if (biome === 2) {
        // Snowy Taiga: alpine peaks!
        const peakLift = Math.pow(Math.max(0, ridged), 1.5) * 48;
        baseH = 46 + cont * 16 + detail * 7 + peakLift;
      } else if (biome === 3) {
        // Tropical Jungle: dramatic ridges & lush hills
        const jungleLift = Math.pow(Math.max(0, ridged), 1.4) * 30;
        baseH = 45 + cont * 16 + detail * 9 + jungleLift;
      } else {
        // Plains: gentle hills with occasional scenic cliffs
        const hillLift = Math.max(0, ridged - 0.28) * 24;
        baseH = 44 + cont * 14 + detail * 5 + hillLift;
      }

      // Carve winding riverbeds smoothly
      if (riverFactor > 0.01) {
        const riverFloor = SEA_LEVEL - 4 - riverFactor * 3;
        baseH = baseH * (1 - riverFactor * 0.85) + riverFloor * (riverFactor * 0.85);
      }

      const height = Math.max(8, Math.min(108, Math.round(baseH)));
      return { height, biome, riverFactor, ridgeFactor: ridged };
    }

    getSpawnPoint() {
      if (this.worldType === 'flat') {
        return { x: 8.5, y: 34, z: 8.5 };
      }
      // Spiral search near origin for dry land above SEA_LEVEL
      for (let r = 0; r <= 128; r += 4) {
        for (let a = 0; a < 8; a++) {
          const ang = (a / 8) * Math.PI * 2;
          const wx = Math.round(Math.cos(ang) * r);
          const wz = Math.round(Math.sin(ang) * r);
          const info = this._computeSurfaceInfo(wx, wz);
          if (info.height >= SEA_LEVEL + 2 && info.height <= 75) {
            return { x: wx + 0.5, y: info.height + 2.2, z: wz + 0.5 };
          }
        }
      }
      return { x: 8.5, y: 58, z: 8.5 };
    }

    // ==================== CHUNK GENERATION ====================
    generateChunk(cx, cz) {
      const key = chunkKey(cx, cz);
      let chunk = this.chunks.get(key);
      if (chunk && chunk.generated) return chunk;
      if (!chunk) {
        chunk = new Chunk(cx, cz);
        this.chunks.set(key, chunk);
      }

      // Restore saved modified chunk directly if it exists!
      const savedBlocks = this.savedChunkData.get(key);
      if (savedBlocks) {
        chunk.blocks.set(savedBlocks);
        let maxY = 1;
        for (let i = 0; i < CHUNK_VOL; i++) {
          if ((chunk.blocks[i] & 0xFF) !== 0) {
            const y = i >> 8;
            if (y > maxY) maxY = y;
          }
        }
        chunk.maxSolidY = maxY;
        // Still compute biome map for smooth grass/foliage tints
        const baseWx = cx * 16;
        const baseWz = cz * 16;
        for (let lz = 0; lz < 16; lz++) {
          for (let lx = 0; lx < 16; lx++) {
            chunk.biomes[(lz << 4) | lx] = this._computeBiome(baseWx + lx, baseWz + lz);
          }
        }
        chunk.generated = true;
        this._computeInitialSkylight(chunk);
        chunk.dirtyMesh = true;
        return chunk;
      }

      const blocks = chunk.blocks;
      const baseWx = cx * 16;
      const baseWz = cz * 16;

      if (this.worldType === 'flat') {
        for (let lz = 0; lz < 16; lz++) {
          for (let lx = 0; lx < 16; lx++) {
            chunk.biomes[(lz << 4) | lx] = 0;
            blocks[(0 << 8) | (lz << 4) | lx] = B.BEDROCK;
            for (let y = 1; y <= 27; y++) blocks[(y << 8) | (lz << 4) | lx] = B.STONE;
            for (let y = 28; y <= 31; y++) blocks[(y << 8) | (lz << 4) | lx] = B.DIRT;
            blocks[(32 << 8) | (lz << 4) | lx] = B.GRASS;
          }
        }
        chunk.maxSolidY = 32;
        chunk.generated = true;
        this._computeInitialSkylight(chunk);
        chunk.dirtyMesh = true;
        return chunk;
      }

      const surfaceHeights = new Uint8Array(256);
      const surfaceBiomes = new Uint8Array(256);
      let maxSolid = 1;

      for (let lz = 0; lz < 16; lz++) {
        const wz = baseWz + lz;
        for (let lx = 0; lx < 16; lx++) {
          const wx = baseWx + lx;
          const colIdx = (lz << 4) | lx;
          const info = this._computeSurfaceInfo(wx, wz);
          const h = info.height;
          const biome = info.biome;
          surfaceHeights[colIdx] = h;
          surfaceBiomes[colIdx] = biome;
          chunk.biomes[colIdx] = biome;

          const underWater = h < SEA_LEVEL;

          // Bedrock
          blocks[colIdx] = B.BEDROCK;
          if (RVG.Noise.hash3i(wx, 1, wz, this.seedNum) < 0.55) {
            blocks[(1 << 8) | colIdx] = B.BEDROCK;
          }

          // Vertical column fill + 3D Caves + Ores
          for (let y = 1; y <= h; y++) {
            const idx = (y << 8) | colIdx;
            if (blocks[idx] === B.BEDROCK) continue;

            // Keep roof under water watertight (no cave holes draining sea/rivers)
            const caveSafe = !underWater && y >= 4 && y <= h - 3;
            let isCave = false;
            if (caveSafe) {
              const ca = this.noiseCaveA.noise3D(wx * 0.042, y * 0.052, wz * 0.042);
              const cb = this.noiseCaveB.noise3D(wx * 0.042 + 120, y * 0.052, wz * 0.042 - 120);
              if (Math.abs(ca) < 0.085 && Math.abs(cb) < 0.095) {
                isCave = true;
              } else if (y < 34) {
                const cheese = this.noiseCaveA.noise3D(wx * 0.025, y * 0.035, wz * 0.025);
                if (cheese > 0.68) isCave = true;
              }
            }

            if (isCave) continue;

            // Determine layer material
            const depth = h - y;
            let mat = B.STONE;

            if (biome === 1) {
              // Desert: Sand top (stabilized over sandstone so deserts don't collapse into caves)
              if (depth === 0) mat = underWater ? B.SAND : B.SAND;
              else if (depth <= 2) mat = B.SAND;
              else if (depth <= 6) mat = B.SANDSTONE;
            } else if (biome === 2) {
              // Snowy Taiga
              if (underWater) {
                mat = depth <= 2 ? (RVG.Noise.hash2i(wx, wz, this.seedNum) < 0.45 ? B.GRAVEL : B.DIRT) : B.STONE;
              } else if (depth === 0) {
                mat = h > 76 && info.ridgeFactor > 0.55 ? B.STONE : B.SNOW_BLOCK;
              } else if (depth <= 2) {
                mat = h > 76 && info.ridgeFactor > 0.55 ? B.STONE : B.DIRT;
              }
            } else {
              // Plains & Tropical Jungle
              if (underWater) {
                if (depth <= 1) {
                  const r = RVG.Noise.hash2i(wx, wz, this.seedNum + 9);
                  mat = r < 0.25 ? B.CLAY : (r < 0.6 ? B.SAND : B.GRAVEL);
                } else if (depth <= 3) {
                  mat = B.DIRT;
                }
              } else {
                if (depth === 0) {
                  // Sandy beach near sea level
                  mat = h <= SEA_LEVEL + 1 ? B.SAND : B.GRASS;
                } else if (depth <= 3) {
                  mat = h <= SEA_LEVEL + 1 ? B.SAND : B.DIRT;
                }
              }
            }

            // Ores inside deep Stone
            if (mat === B.STONE && depth > 3) {
              const oreNoise = this.noiseOre.noise3D(wx * 0.14, y * 0.14, wz * 0.14);
              const rOre = RVG.Noise.hash3i(wx, y, wz, this.seedNum + 777);
              if (y <= 18 && oreNoise > 0.64 && rOre < 0.28) mat = B.DIAMOND_ORE;
              else if (y <= 34 && oreNoise > 0.58 && rOre < 0.34) mat = B.GOLD_ORE;
              else if (y <= 58 && oreNoise > 0.52 && rOre < 0.44) mat = B.IRON_ORE;
              else if (y <= 78 && oreNoise > 0.46 && rOre < 0.52) mat = B.COAL_ORE;
              else if (y < 28 && oreNoise < -0.66) mat = B.GRAVEL;
            }

            blocks[idx] = mat;
            if (y > maxSolid) maxSolid = y;
          }

          // Dramatic 3D mountain overhangs on high steep peaks
          if (h > 56 && biome !== 1) {
            for (let y = h + 1; y < Math.min(116, h + 12); y++) {
              const oh = this.noiseCaveB.noise3D(wx * 0.048, y * 0.06, wz * 0.048);
              if (oh > 0.56 - (h - 56) * 0.008) {
                blocks[(y << 8) | colIdx] = biome === 2 && y > 62 ? B.SNOW_BLOCK : B.STONE;
                if (y > maxSolid) maxSolid = y;
              }
            }
          }

          // Fill water up to SEA_LEVEL
          if (h < SEA_LEVEL) {
            for (let y = h + 1; y <= SEA_LEVEL; y++) {
              const isIce = biome === 2 && y === SEA_LEVEL;
              blocks[(y << 8) | colIdx] = isIce ? B.ICE : (B.WATER | (8 << 8));
              if (y > maxSolid) maxSolid = y;
            }
          }

          // Surface flora (tall grass & flowers)
          const topBlock = blocks[(h << 8) | colIdx] & 0xFF;
          if (h >= SEA_LEVEL + 1 && (topBlock === B.GRASS) && h + 1 < CHUNK_HEIGHT) {
            const rf = RVG.Noise.hash2i(wx, wz, this.seedNum + 313);
            if (biome === 0) {
              if (rf < 0.12) blocks[((h + 1) << 8) | colIdx] = B.TALL_GRASS;
              else if (rf < 0.135) blocks[((h + 1) << 8) | colIdx] = B.FLOWER_RED;
              else if (rf < 0.15) blocks[((h + 1) << 8) | colIdx] = B.FLOWER_YELLOW;
            } else if (biome === 3) {
              if (rf < 0.28) blocks[((h + 1) << 8) | colIdx] = B.TALL_GRASS;
              else if (rf < 0.30) blocks[((h + 1) << 8) | colIdx] = B.FLOWER_YELLOW;
            }
            if ((blocks[((h + 1) << 8) | colIdx] & 0xFF) !== 0 && h + 1 > maxSolid) {
              maxSolid = h + 1;
            }
          }
        }
      }

      // Deterministic Cross-Chunk Trees & Cacti
      maxSolid = Math.max(maxSolid, this._decorateTrees(chunk, baseWx, baseWz));

      chunk.maxSolidY = maxSolid;
      chunk.generated = true;
      this._computeInitialSkylight(chunk);
      chunk.dirtyMesh = true;
      return chunk;
    }

    _decorateTrees(chunk, baseWx, baseWz) {
      let maxY = 1;
      const blocks = chunk.blocks;

      const setIfInChunk = (wx, y, wz, id, overwritePlants = true) => {
        if (y < 1 || y >= CHUNK_HEIGHT) return;
        const lx = wx - baseWx;
        const lz = wz - baseWz;
        if (lx < 0 || lx >= 16 || lz < 0 || lz >= 16) return;
        const idx = (y << 8) | (lz << 4) | lx;
        const cur = blocks[idx] & 0xFF;
        if (cur === 0 || (overwritePlants && (cur === B.TALL_GRASS || cur === B.FLOWER_RED || cur === B.FLOWER_YELLOW))) {
          blocks[idx] = id;
          if (y > maxY) maxY = y;
        }
      };

      const setTrunk = (wx, y, wz, id) => {
        if (y < 1 || y >= CHUNK_HEIGHT) return;
        const lx = wx - baseWx;
        const lz = wz - baseWz;
        if (lx < 0 || lx >= 16 || lz < 0 || lz >= 16) return;
        blocks[(y << 8) | (lz << 4) | lx] = id;
        if (y > maxY) maxY = y;
      };

      // Scan padded [ -4 .. 19 ] so canopies crossing chunk boundaries match identically
      for (let gz = -4; gz < 20; gz++) {
        const wz = baseWz + gz;
        for (let gx = -4; gx < 20; gx++) {
          const wx = baseWx + gx;
          // Space trees cleanly with grid jitter check
          const rTree = RVG.Noise.hash2i(wx, wz, this.seedNum + 991);
          const info = this._computeSurfaceInfo(wx, wz);
          const biome = info.biome;
          const h = info.height;
          if (h <= SEA_LEVEL + 1 || h > 88) continue;

          // Deterministic spacing using 3x3 local maximum check so trunks never clump together
          if (biome === 1) {
            // Desert Cactus
            if (rTree < 0.0085) {
              const cactusH = 2 + Math.floor(RVG.Noise.hash2i(wx + 7, wz - 3, this.seedNum) * 2.5);
              for (let y = 1; y <= cactusH; y++) setTrunk(wx, h + y, wz, B.CACTUS);
            }
            continue;
          }

          const density = biome === 3 ? 0.032 : (biome === 2 ? 0.022 : 0.0085);
          if (rTree >= density) continue;

          // Ensure no neighbor within 2 blocks won a lower hash (clean spacing)
          let localWinner = true;
          for (let dz = -2; dz <= 2 && localWinner; dz++) {
            for (let dx = -2; dx <= 2; dx++) {
              if (dx === 0 && dz === 0) continue;
              if (RVG.Noise.hash2i(wx + dx, wz + dz, this.seedNum + 991) < rTree) {
                localWinner = false;
                break;
              }
            }
          }
          if (!localWinner) continue;

          if (biome === 0) {
            // Oak Tree
            const th = 4 + Math.floor(RVG.Noise.hash2i(wx, wz, this.seedNum + 5) * 3);
            for (let y = 1; y <= th; y++) setTrunk(wx, h + y, wz, B.OAK_LOG);
            for (let dy = th - 2; dy <= th + 1; dy++) {
              const rad = dy === th + 1 ? 1 : 2;
              for (let dz = -rad; dz <= rad; dz++) {
                for (let dx = -rad; dx <= rad; dx++) {
                  if (Math.abs(dx) === rad && Math.abs(dz) === rad && (dy === th + 1 || RVG.Noise.hash3i(wx + dx, h + dy, wz + dz, 42) < 0.45)) continue;
                  setIfInChunk(wx + dx, h + dy, wz + dz, B.OAK_LEAVES);
                }
              }
            }
          } else if (biome === 2) {
            // Snowy Pine Tree
            const th = 6 + Math.floor(RVG.Noise.hash2i(wx, wz, this.seedNum + 8) * 5);
            for (let y = 1; y <= th; y++) setTrunk(wx, h + y, wz, B.PINE_LOG);
            for (let dy = 2; dy <= th + 1; dy++) {
              const progress = (dy - 2) / (th - 1);
              const rad = dy === th + 1 ? 0 : (progress > 0.72 ? 1 : (dy % 2 === 0 ? 2 : 1));
              for (let dz = -rad; dz <= rad; dz++) {
                for (let dx = -rad; dx <= rad; dx++) {
                  if (rad >= 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
                  setIfInChunk(wx + dx, h + dy, wz + dz, B.PINE_LEAVES);
                }
              }
            }
            setIfInChunk(wx, h + th + 2, wz, B.SNOW_BLOCK);
          } else if (biome === 3) {
            // Tall Tropical Jungle Tree
            const th = 8 + Math.floor(RVG.Noise.hash2i(wx, wz, this.seedNum + 19) * 6);
            for (let y = 1; y <= th; y++) setTrunk(wx, h + y, wz, B.JUNGLE_LOG);
            for (let dy = th - 3; dy <= th + 1; dy++) {
              const rad = dy === th + 1 ? 1 : (dy === th ? 2 : 3);
              for (let dz = -rad; dz <= rad; dz++) {
                for (let dx = -rad; dx <= rad; dx++) {
                  const distSq = dx * dx + dz * dz;
                  if (distSq > rad * rad + 1) continue;
                  setIfInChunk(wx + dx, h + dy, wz + dz, B.JUNGLE_LEAVES);
                }
              }
            }
          }
        }
      }

      return maxY;
    }

    // ==================== LIGHTING ====================
    _computeInitialSkylight(chunk) {
      const blocks = chunk.blocks;
      const light = chunk.light;
      const emitters = [];

      // Top-down sunlight pass + collect light emitters (Glowstone / Lantern)
      for (let lz = 0; lz < 16; lz++) {
        for (let lx = 0; lx < 16; lx++) {
          let sky = 15;
          const col = (lz << 4) | lx;
          for (let y = CHUNK_HEIGHT - 1; y >= 0; y--) {
            const idx = (y << 8) | col;
            const id = blocks[idx] & 0xFF;
            if (id !== 0) {
              const b = RVG.getBlock(id);
              if (b.opaque) {
                sky = 0;
              } else if (b.liquid) {
                sky = Math.max(0, sky - 2);
              } else if (b.cutout) {
                sky = Math.max(0, sky - 1);
              }
              if (b.light > 0) {
                light[idx] = (sky << 4) | b.light;
                emitters.push([lx, y, lz, b.light]);
                continue;
              }
            }
            light[idx] = sky << 4;
          }
        }
      }

      // Fast intra-chunk skylight horizontal bleed into caves/overhangs
      let head = 0;
      let tail = 0;
      // Seed cave entrances where sky=15 borders sky=0 horizontally
      for (let y = 1; y <= chunk.maxSolidY + 1 && y < CHUNK_HEIGHT; y++) {
        for (let lz = 0; lz < 16; lz++) {
          for (let lx = 0; lx < 16; lx++) {
            const idx = (y << 8) | (lz << 4) | lx;
            const sky = (light[idx] >> 4) & 0x0F;
            if (sky <= 1) continue;
            // Check if adjacent neighbor has sky < sky - 1 and is non-opaque
            const checkNeighbor = (nx, nz) => {
              if (nx < 0 || nx > 15 || nz < 0 || nz > 15) return false;
              const nIdx = (y << 8) | (nz << 4) | nx;
              const nId = blocks[nIdx] & 0xFF;
              if (nId && RVG.getBlock(nId).opaque) return false;
              return ((light[nIdx] >> 4) & 0x0F) < sky - 1;
            };
            if (checkNeighbor(lx + 1, lz) || checkNeighbor(lx - 1, lz) || checkNeighbor(lx, lz + 1) || checkNeighbor(lx, lz - 1)) {
              if (tail < 100000) {
                const p = tail * 4;
                bfsQueue[p] = lx; bfsQueue[p + 1] = y; bfsQueue[p + 2] = lz; bfsQueue[p + 3] = sky;
                tail++;
              }
            }
          }
        }
      }

      const DIRS = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
      while (head < tail) {
        const p = head * 4;
        const lx = bfsQueue[p], y = bfsQueue[p + 1], lz = bfsQueue[p + 2], val = bfsQueue[p + 3];
        head++;
        if (val <= 1) continue;
        for (let d = 0; d < 6; d++) {
          const nx = lx + DIRS[d][0];
          const ny = y + DIRS[d][1];
          const nz = lz + DIRS[d][2];
          if (nx < 0 || nx > 15 || nz < 0 || nz > 15 || ny < 0 || ny >= CHUNK_HEIGHT) continue;
          const nIdx = (ny << 8) | (nz << 4) | nx;
          const nId = blocks[nIdx] & 0xFF;
          if (nId && RVG.getBlock(nId).opaque) continue;
          const curSky = (light[nIdx] >> 4) & 0x0F;
          const nextVal = val - 1;
          if (curSky < nextVal && tail < 120000) {
            light[nIdx] = (nextVal << 4) | (light[nIdx] & 0x0F);
            const np = tail * 4;
            bfsQueue[np] = nx; bfsQueue[np + 1] = ny; bfsQueue[np + 2] = nz; bfsQueue[np + 3] = nextVal;
            tail++;
          }
        }
      }

      // Blocklight BFS if any emitters in saved chunk
      if (emitters.length > 0) {
        for (let i = 0; i < emitters.length; i++) {
          const e = emitters[i];
          this._propagateBlockLightWorld(
            chunk.cx * 16 + e[0],
            e[1],
            chunk.cz * 16 + e[2],
            e[3]
          );
        }
      }

      chunk.lit = true;
    }

    _setLightNibble(wx, wy, wz, skyOrBlk, isBlock) {
      if (wy < 0 || wy >= CHUNK_HEIGHT) return false;
      const chunk = this.chunks.get(chunkKey(worldToChunk(wx), worldToChunk(wz)));
      if (!chunk) return false;
      const idx = (wy << 8) | (worldToLocal(wz) << 4) | worldToLocal(wx);
      const prev = chunk.light[idx];
      const next = isBlock ? ((prev & 0xF0) | (skyOrBlk & 0x0F)) : (((skyOrBlk & 0x0F) << 4) | (prev & 0x0F));
      if (prev !== next) {
        chunk.light[idx] = next;
        this._markMeshDirtyAt(wx, wz);
        return true;
      }
      return false;
    }

    _propagateBlockLightWorld(startX, startY, startZ, level) {
      const queue = [[startX, startY, startZ, level]];
      let head = 0;
      const DIRS = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
      while (head < queue.length && head < 4096) {
        const [wx, wy, wz, val] = queue[head++];
        this._setLightNibble(wx, wy, wz, val, true);
        if (val <= 1) continue;
        for (let d = 0; d < 6; d++) {
          const nx = wx + DIRS[d][0], ny = wy + DIRS[d][1], nz = wz + DIRS[d][2];
          if (ny < 0 || ny >= CHUNK_HEIGHT) continue;
          const nid = this.getBlockId(nx, ny, nz);
          if (nid && RVG.getBlock(nid).opaque) continue;
          const cur = this.getPackedLight(nx, ny, nz) & 0x0F;
          if (cur < val - 1) {
            this._setLightNibble(nx, ny, nz, val - 1, true);
            queue.push([nx, ny, nz, val - 1]);
          }
        }
      }
    }

    _clearBlockLightAround(wx, wy, wz) {
      const queue = [[wx, wy, wz, this.getPackedLight(wx, wy, wz) & 0x0F]];
      const reemit = [];
      this._setLightNibble(wx, wy, wz, 0, true);
      let head = 0;
      const DIRS = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
      while (head < queue.length && head < 4096) {
        const [x, y, z, oldVal] = queue[head++];
        for (let d = 0; d < 6; d++) {
          const nx = x + DIRS[d][0], ny = y + DIRS[d][1], nz = z + DIRS[d][2];
          if (ny < 0 || ny >= CHUNK_HEIGHT) continue;
          const nBlk = this.getPackedLight(nx, ny, nz) & 0x0F;
          if (nBlk === 0) continue;
          const nid = this.getBlockId(nx, ny, nz);
          const emit = nid ? RVG.getBlock(nid).light : 0;
          if (emit > 0) {
            reemit.push([nx, ny, nz, emit]);
          } else if (nBlk < oldVal) {
            this._setLightNibble(nx, ny, nz, 0, true);
            queue.push([nx, ny, nz, nBlk]);
          } else {
            reemit.push([nx, ny, nz, nBlk]);
          }
        }
      }
      for (const item of reemit) {
        this._propagateBlockLightWorld(item[0], item[1], item[2], item[3]);
      }
    }

    _updateLightAt(wx, wy, wz, prevId, newId) {
      // 1. Recompute skylight down the column (wx, wz)
      const chunk = this.getChunk(worldToChunk(wx), worldToChunk(wz));
      if (chunk) {
        const lx = worldToLocal(wx);
        const lz = worldToLocal(wz);
        const col = (lz << 4) | lx;
        let sky = 15;
        for (let y = CHUNK_HEIGHT - 1; y >= 0; y--) {
          const idx = (y << 8) | col;
          const id = chunk.blocks[idx] & 0xFF;
          if (id !== 0) {
            const b = RVG.getBlock(id);
            if (b.opaque) sky = 0;
            else if (b.liquid) sky = Math.max(0, sky - 2);
            else if (b.cutout) sky = Math.max(0, sky - 1);
          }
          const prevSky = (chunk.light[idx] >> 4) & 0x0F;
          if (prevSky !== sky) {
            chunk.light[idx] = (sky << 4) | (chunk.light[idx] & 0x0F);
          }
        }
        // Small horizontal skylight fill around edited block
        const DIRS = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
        const q = [];
        for (let y = Math.max(0, wy - 3); y <= Math.min(CHUNK_HEIGHT - 1, wy + 3); y++) {
          let best = (this.getPackedLight(wx, y, wz) >> 4) & 0x0F;
          if (!(this.getBlockId(wx, y, wz) && RVG.getBlock(this.getBlockId(wx, y, wz)).opaque)) {
            for (const d of DIRS) {
              const ns = (this.getPackedLight(wx + d[0], y + d[1], wz + d[2]) >> 4) & 0x0F;
              if (ns - 1 > best) best = ns - 1;
            }
            if (best > ((this.getPackedLight(wx, y, wz) >> 4) & 0x0F)) {
              this._setLightNibble(wx, y, wz, best, false);
              q.push([wx, y, wz, best]);
            }
          }
        }
        let head = 0;
        while (head < q.length && head < 512) {
          const [x, y, z, val] = q[head++];
          if (val <= 1) continue;
          for (const d of DIRS) {
            const nx = x + d[0], ny = y + d[1], nz = z + d[2];
            if (ny < 0 || ny >= CHUNK_HEIGHT) continue;
            const nid = this.getBlockId(nx, ny, nz);
            if (nid && RVG.getBlock(nid).opaque) continue;
            const cs = (this.getPackedLight(nx, ny, nz) >> 4) & 0x0F;
            if (cs < val - 1) {
              this._setLightNibble(nx, ny, nz, val - 1, false);
              q.push([nx, ny, nz, val - 1]);
            }
          }
        }
      }

      // 2. Block light updates
      const prevEmit = prevId ? RVG.getBlock(prevId).light : 0;
      const newEmit = newId ? RVG.getBlock(newId).light : 0;
      if (prevEmit > 0) {
        this._clearBlockLightAround(wx, wy, wz);
      }
      if (newEmit > 0) {
        this._propagateBlockLightWorld(wx, wy, wz, newEmit);
      } else if (prevId && !newId) {
        // Check if neighboring block light should spill into newly opened air
        const DIRS = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
        let maxNB = 0;
        for (const d of DIRS) {
          const nb = this.getPackedLight(wx + d[0], wy + d[1], wz + d[2]) & 0x0F;
          if (nb - 1 > maxNB) maxNB = nb - 1;
        }
        if (maxNB > 0) this._propagateBlockLightWorld(wx, wy, wz, maxNB);
      } else if (!prevId && newId && RVG.getBlock(newId).opaque) {
        this._clearBlockLightAround(wx, wy, wz);
      }
    }

    // ==================== PHYSICS: SAND, GRAVEL & WATER ====================
    schedulePhysicsAround(wx, wy, wz) {
      const offsets = [
        [0, 0, 0], [0, 1, 0], [0, -1, 0],
        [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1],
      ];
      for (let i = 0; i < offsets.length; i++) {
        const nx = wx + offsets[i][0];
        const ny = wy + offsets[i][1];
        const nz = wz + offsets[i][2];
        if (ny < 1 || ny >= CHUNK_HEIGHT) continue;
        const id = this.getBlockId(nx, ny, nz);
        if (id === 0) continue;
        const b = RVG.getBlock(id);
        if (b.gravity) {
          this._checkFallingSandAt(nx, ny, nz);
        } else if (b.liquid) {
          this.enqueueWater(nx, ny, nz);
        }
      }
      // Also enqueue any adjacent water flowing into newly empty space
      if (this.getBlockId(wx, wy, wz) === 0) {
        for (let i = 1; i < offsets.length; i++) {
          const nx = wx + offsets[i][0];
          const ny = wy + offsets[i][1];
          const nz = wz + offsets[i][2];
          if (this.getBlockId(nx, ny, nz) === B.WATER) {
            this.enqueueWater(nx, ny, nz);
          }
        }
      }
    }

    _isPassableForFall(id) {
      if (id === 0) return true;
      const b = RVG.getBlock(id);
      return b.liquid || b.shape === 'cross';
    }

    _checkFallingSandAt(wx, wy, wz) {
      if (wy <= 1) return;
      const id = this.getBlockId(wx, wy, wz);
      const b = RVG.getBlock(id);
      if (!b.gravity) return;
      const belowId = this.getBlockId(wx, wy - 1, wz);
      if (!this._isPassableForFall(belowId)) return;

      // Avoid duplicating if already falling from same position
      if (this.fallingBlocks.length > 256) return;

      this.setBlockState(wx, wy, wz, 0, { skipPhysics: true });
      this.fallingBlocks.push({
        x: wx,
        y: wy,
        z: wz,
        vy: 0,
        blockId: id,
      });
      // Cascade column above!
      this.schedulePhysicsAround(wx, wy + 1, wz);
    }

    updateFallingBlocks(dt, onLandCallback) {
      if (this.fallingBlocks.length === 0) return;

      for (let i = this.fallingBlocks.length - 1; i >= 0; i--) {
        const fb = this.fallingBlocks[i];
        const fx = Math.floor(fb.x);
        const fz = Math.floor(fb.z);
        const curId = this.getBlockId(fx, Math.floor(fb.y + 0.3), fz);
        const inWater = curId === B.WATER;

        const grav = inWater ? -8.5 : -26.0;
        const maxFall = inWater ? -4.5 : -22.0;
        fb.vy = Math.max(maxFall, fb.vy + grav * dt);
        fb.y += fb.vy * dt;

        const checkY = Math.floor(fb.y);
        if (checkY <= 0) {
          this.setBlockState(fx, 1, fz, fb.blockId);
          this.fallingBlocks.splice(i, 1);
          if (onLandCallback) onLandCallback(fx, 1, fz, fb.blockId, inWater);
          continue;
        }

        const hitId = this.getBlockId(fx, checkY, fz);
        if (!this._isPassableForFall(hitId)) {
          const landY = checkY + 1;
          const destId = this.getBlockId(fx, landY, fz);
          if (this._isPassableForFall(destId) && landY < CHUNK_HEIGHT) {
            this.setBlockState(fx, landY, fz, fb.blockId);
            if (onLandCallback) onLandCallback(fx, landY, fz, fb.blockId, destId === B.WATER);
          }
          this.fallingBlocks.splice(i, 1);
        }
      }
    }

    enqueueWater(wx, wy, wz) {
      if (wy < 1 || wy >= CHUNK_HEIGHT) return;
      const k = `${wx},${wy},${wz}`;
      if (this.waterQueuedSet.has(k)) return;
      this.waterQueuedSet.add(k);
      this.waterQueue.push([wx, wy, wz]);
    }

    _canWaterReplace(id) {
      if (id === 0) return true;
      const b = RVG.getBlock(id);
      return b.shape === 'cross';
    }

    // Small bounded BFS check (max 3 blocks out) to see if flowing toward dir reaches a drop sooner
    _findDropDirs(wx, wy, wz) {
      const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      let bestDist = 99;
      const bestDirs = [];

      for (let d = 0; d < 4; d++) {
        const nx = wx + DIRS[d][0];
        const nz = wz + DIRS[d][1];
        const nid = this.getBlockId(nx, wy, nz);
        if (!this._canWaterReplace(nid) && nid !== B.WATER) continue;

        let foundDist = 99;
        const below = this.getBlockId(nx, wy - 1, nz);
        if (this._canWaterReplace(below) || below === B.WATER) {
          foundDist = 1;
        } else {
          // Check 2 steps further
          for (let d2 = 0; d2 < 4; d2++) {
            const nx2 = nx + DIRS[d2][0];
            const nz2 = nz + DIRS[d2][1];
            const nid2 = this.getBlockId(nx2, wy, nz2);
            if (!this._canWaterReplace(nid2) && nid2 !== B.WATER) continue;
            const b2 = this.getBlockId(nx2, wy - 1, nz2);
            if (this._canWaterReplace(b2) || b2 === B.WATER) {
              foundDist = Math.min(foundDist, 2);
            }
          }
        }

        if (foundDist < bestDist) {
          bestDist = foundDist;
          bestDirs.length = 0;
          bestDirs.push(d);
        } else if (foundDist === bestDist && foundDist < 99) {
          bestDirs.push(d);
        }
      }

      return bestDist < 99 ? bestDirs : null;
    }

    stepWaterSimulation(dt) {
      this.waterTimer += dt;
      if (this.waterTimer < 0.13) return;
      this.waterTimer = 0;
      if (this.waterQueue.length === 0) return;

      const batch = Math.min(this.waterQueue.length, 280);
      const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

      for (let i = 0; i < batch; i++) {
        const [wx, wy, wz] = this.waterQueue.shift();
        this.waterQueuedSet.delete(`${wx},${wy},${wz}`);

        const state = this.getBlockState(wx, wy, wz);
        const id = state & 0xFF;
        if (id !== B.WATER) continue;

        let meta = (state >> 8) & 0xFF;
        let lvl = meta & 0x0F;
        if (lvl === 0) lvl = 8;
        const isSource = lvl >= 8;

        // 1. Check feeding & drying for non-source blocks
        if (!isSource) {
          const aboveState = this.getBlockState(wx, wy + 1, wz);
          const aboveIsWater = (aboveState & 0xFF) === B.WATER;
          let maxNeighborLvl = 0;
          let adjSources = 0;

          for (let d = 0; d < 4; d++) {
            const nState = this.getBlockState(wx + DIRS[d][0], wy, wz + DIRS[d][1]);
            if ((nState & 0xFF) === B.WATER) {
              const nl = ((nState >> 8) & 0x0F) || 8;
              if (nl > maxNeighborLvl) maxNeighborLvl = nl;
              if (nl >= 8) adjSources++;
            }
          }

          // Infinite water source rule
          const belowId = this.getBlockId(wx, wy - 1, wz);
          const solidOrSourceBelow = belowId === B.WATER || (belowId !== 0 && !this._canWaterReplace(belowId));
          if (adjSources >= 2 && solidOrSourceBelow) {
            this.setBlockState(wx, wy, wz, B.WATER | (8 << 8), { skipPhysics: true });
            this.enqueueWater(wx, wy, wz);
            for (const d of DIRS) this.enqueueWater(wx + d[0], wy, wz + d[1]);
            continue;
          }

          let targetLvl = 0;
          let falling = false;
          if (aboveIsWater) {
            targetLvl = 7;
            falling = true;
          } else if (maxNeighborLvl > 1) {
            targetLvl = maxNeighborLvl - 1;
          }

          if (targetLvl === 0) {
            this.setBlockState(wx, wy, wz, 0);
            for (const d of DIRS) this.enqueueWater(wx + d[0], wy, wz + d[1]);
            this.enqueueWater(wx, wy - 1, wz);
            continue;
          } else {
            const newMeta = targetLvl | (falling ? 0x10 : 0);
            if (newMeta !== meta) {
              this.setBlockState(wx, wy, wz, B.WATER | (newMeta << 8), { skipPhysics: true });
              lvl = targetLvl;
              meta = newMeta;
              for (const d of DIRS) this.enqueueWater(wx + d[0], wy, wz + d[1]);
              this.enqueueWater(wx, wy - 1, wz);
            }
          }
        }

        // 2. Flow downwards first (waterfall!)
        if (wy > 1) {
          const belowState = this.getBlockState(wx, wy - 1, wz);
          const belowId = belowState & 0xFF;
          if (this._canWaterReplace(belowId)) {
            this.setBlockState(wx, wy - 1, wz, B.WATER | ((7 | 0x10) << 8), { skipPhysics: true });
            this.enqueueWater(wx, wy - 1, wz);
            // Only sources spread sideways while also falling straight down
            if (!isSource) continue;
          } else if (belowId === B.WATER) {
            const bMeta = (belowState >> 8) & 0xFF;
            if ((bMeta & 0x0F) < 7 || (bMeta & 0x10) === 0) {
              this.setBlockState(wx, wy - 1, wz, B.WATER | ((7 | 0x10) << 8), { skipPhysics: true });
              this.enqueueWater(wx, wy - 1, wz);
            }
            if (!isSource && (meta & 0x10)) continue;
          }
        }

        // 3. Flow horizontally on solid/water support
        if (lvl > 1) {
          const nextLvl = isSource ? 7 : lvl - 1;
          const dropDirs = this._findDropDirs(wx, wy, wz);
          for (let d = 0; d < 4; d++) {
            if (dropDirs && dropDirs.indexOf(d) === -1) continue;
            const nx = wx + DIRS[d][0];
            const nz = wz + DIRS[d][1];
            const nState = this.getBlockState(nx, wy, nz);
            const nId = nState & 0xFF;
            if (this._canWaterReplace(nId)) {
              this.setBlockState(nx, wy, nz, B.WATER | (nextLvl << 8), { skipPhysics: true });
              this.enqueueWater(nx, wy, nz);
            } else if (nId === B.WATER) {
              const nl = ((nState >> 8) & 0x0F) || 8;
              if (nl < nextLvl) {
                this.setBlockState(nx, wy, nz, B.WATER | (nextLvl << 8), { skipPhysics: true });
                this.enqueueWater(nx, wy, nz);
              }
            }
          }
        }
      }
    }

    // ==================== STREAMING & MESH BUDGET ====================
    updateChunksAround(px, pz, renderDistance, renderer, useAO) {
      const pcx = worldToChunk(px);
      const pcz = worldToChunk(pz);
      const genDist = renderDistance + 1;

      // 1. Unload far chunks cleanly
      const unloadDist = genDist + 2;
      for (const [key, chunk] of this.chunks.entries()) {
        if (Math.abs(chunk.cx - pcx) > unloadDist || Math.abs(chunk.cz - pcz) > unloadDist) {
          if (chunk.dirtySave) {
            this.savedChunkData.set(key, chunk.blocks);
          }
          renderer.disposeChunkMesh(chunk);
          this.chunks.delete(key);
        }
      }

      // 2. Collect missing chunks sorted closest first
      const missing = [];
      for (let dz = -genDist; dz <= genDist; dz++) {
        for (let dx = -genDist; dx <= genDist; dx++) {
          if (dx * dx + dz * dz > genDist * genDist + 2) continue;
          const cx = pcx + dx;
          const cz = pcz + dz;
          const k = chunkKey(cx, cz);
          const ch = this.chunks.get(k);
          if (!ch || !ch.generated) {
            missing.push({ cx, cz, d2: dx * dx + dz * dz });
          }
        }
      }

      if (missing.length > 0) {
        missing.sort((a, b) => a.d2 - b.d2);
        const genBudget = 2;
        for (let i = 0; i < Math.min(genBudget, missing.length); i++) {
          const item = missing[i];
          this.generateChunk(item.cx, item.cz);
          // Mark orthogonal neighbors dirty so border faces cull cleanly
          const n1 = this.getChunk(item.cx + 1, item.cz); if (n1 && n1.glMesh) n1.dirtyMesh = true;
          const n2 = this.getChunk(item.cx - 1, item.cz); if (n2 && n2.glMesh) n2.dirtyMesh = true;
          const n3 = this.getChunk(item.cx, item.cz + 1); if (n3 && n3.glMesh) n3.dirtyMesh = true;
          const n4 = this.getChunk(item.cx, item.cz - 1); if (n4 && n4.glMesh) n4.dirtyMesh = true;
        }
      }

      // 3. Mesh dirty chunks whose 4 orthogonal neighbors are generated
      const dirtyList = [];
      for (const chunk of this.chunks.values()) {
        if (!chunk.generated || !chunk.dirtyMesh) continue;
        const dx = chunk.cx - pcx;
        const dz = chunk.cz - pcz;
        if (dx * dx + dz * dz > renderDistance * renderDistance + 2) continue;
        const n1 = this.getChunk(chunk.cx + 1, chunk.cz);
        const n2 = this.getChunk(chunk.cx - 1, chunk.cz);
        const n3 = this.getChunk(chunk.cx, chunk.cz + 1);
        const n4 = this.getChunk(chunk.cx, chunk.cz - 1);
        if (n1 && n1.generated && n2 && n2.generated && n3 && n3.generated && n4 && n4.generated) {
          dirtyList.push({ chunk, d2: dx * dx + dz * dz });
        }
      }

      if (dirtyList.length > 0) {
        dirtyList.sort((a, b) => a.d2 - b.d2);
        const meshBudget = 4;
        for (let i = 0; i < Math.min(meshBudget, dirtyList.length); i++) {
          const c = dirtyList[i].chunk;
          const meshData = RVG.Mesher.meshChunk(this, c, useAO);
          renderer.uploadChunkMesh(c, meshData);
          c.dirtyMesh = false;
        }
      }
    }

    // Immediate synchronous load around spawn so first frame looks full and lush!
    preloadArea(px, pz, radius, renderer, useAO) {
      const pcx = worldToChunk(px);
      const pcz = worldToChunk(pz);
      for (let dz = -(radius + 1); dz <= radius + 1; dz++) {
        for (let dx = -(radius + 1); dx <= radius + 1; dx++) {
          this.generateChunk(pcx + dx, pcz + dz);
        }
      }
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const c = this.getChunk(pcx + dx, pcz + dz);
          if (c) {
            const meshData = RVG.Mesher.meshChunk(this, c, useAO);
            renderer.uploadChunkMesh(c, meshData);
            c.dirtyMesh = false;
          }
        }
      }
    }

    invalidateAllMeshes() {
      for (const chunk of this.chunks.values()) {
        chunk.dirtyMesh = true;
      }
    }

    collectModifiedChunksForSave() {
      const entries = [];
      for (const key of this.modifiedChunksToSave) {
        const blocks = this.savedChunkData.get(key) || this.chunks.get(key)?.blocks;
        if (!blocks) continue;
        const [cx, cz] = key.split(',').map(Number);
        entries.push({ cx, cz, blocks });
      }
      return entries;
    }

    disposeAllMeshes(renderer) {
      for (const chunk of this.chunks.values()) {
        renderer.disposeChunkMesh(chunk);
      }
      this.chunks.clear();
    }
  }

  RVG.World = World;
  RVG.SEA_LEVEL = SEA_LEVEL;
})();
