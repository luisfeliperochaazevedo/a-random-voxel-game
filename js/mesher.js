(function () {
  window.RVG = window.RVG || {};

  const CHUNK_SIZE = 16;
  const CHUNK_HEIGHT = 128;
  const STRIDE_BYTES = 36; // 7 float32 (28B) + 8 uint8 (8B)
  const STRIDE_WORDS = 9;

  const AO_CURVE = [0.46, 0.68, 0.85, 1.0];
  const FACE_SHADE = [0.76, 0.76, 1.0, 0.60, 0.86, 0.86];

  // Face definitions: normal, U (right), V (up), origin offset inside unit voxel
  const FACES = [
    { dir: 0, n: [1, 0, 0],  u: [0, 0, -1], v: [0, 1, 0], o: [1, 0, 1] }, // +X
    { dir: 1, n: [-1, 0, 0], u: [0, 0, 1],  v: [0, 1, 0], o: [0, 0, 0] }, // -X
    { dir: 2, n: [0, 1, 0],  u: [1, 0, 0],  v: [0, 0, -1], o: [0, 1, 1] }, // +Y
    { dir: 3, n: [0, -1, 0], u: [1, 0, 0],  v: [0, 0, 1], o: [0, 0, 0] }, // -Y
    { dir: 4, n: [0, 0, 1],  u: [1, 0, 0],  v: [0, 1, 0], o: [0, 0, 1] }, // +Z
    { dir: 5, n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0], o: [1, 0, 0] }, // -Z
  ];

  class MeshBuilder {
    constructor(initialVerts = 4096) {
      this.capVerts = initialVerts;
      this.buf = new ArrayBuffer(initialVerts * STRIDE_BYTES);
      this.f32 = new Float32Array(this.buf);
      this.u8 = new Uint8Array(this.buf);
      this.vertCount = 0;

      this.capIdx = initialVerts * 1.5;
      this.indices = new Uint32Array(this.capIdx);
      this.idxCount = 0;
    }

    reset() {
      this.vertCount = 0;
      this.idxCount = 0;
    }

    ensureVerts(extra) {
      if (this.vertCount + extra <= this.capVerts) return;
      let newCap = this.capVerts * 2;
      while (newCap < this.vertCount + extra) newCap *= 2;
      const newBuf = new ArrayBuffer(newCap * STRIDE_BYTES);
      new Uint8Array(newBuf).set(new Uint8Array(this.buf, 0, this.vertCount * STRIDE_BYTES));
      this.buf = newBuf;
      this.f32 = new Float32Array(this.buf);
      this.u8 = new Uint8Array(this.buf);
      this.capVerts = newCap;
    }

    ensureIdx(extra) {
      if (this.idxCount + extra <= this.capIdx) return;
      let newCap = this.capIdx * 2;
      while (newCap < this.idxCount + extra) newCap *= 2;
      const newArr = new Uint32Array(newCap);
      newArr.set(this.indices.subarray(0, this.idxCount));
      this.indices = newArr;
      this.capIdx = newCap;
    }

    pushVertex(x, y, z, u, v, texLayer, overlayLayer, r, g, b, aoByte, skyByte, blockByte, flags, shadeByte = 255) {
      this.ensureVerts(1);
      const vi = this.vertCount++;
      const fw = vi * STRIDE_WORDS;
      const f32 = this.f32;
      f32[fw] = x;
      f32[fw + 1] = y;
      f32[fw + 2] = z;
      f32[fw + 3] = u;
      f32[fw + 4] = v;
      f32[fw + 5] = texLayer;
      f32[fw + 6] = overlayLayer;

      const bi = vi * STRIDE_BYTES + 28;
      const u8 = this.u8;
      u8[bi] = r;
      u8[bi + 1] = g;
      u8[bi + 2] = b;
      u8[bi + 3] = aoByte;
      u8[bi + 4] = skyByte;
      u8[bi + 5] = blockByte;
      u8[bi + 6] = flags;
      u8[bi + 7] = shadeByte;
      return vi;
    }

    pushQuad(v0, v1, v2, v3, flipDiag) {
      this.ensureIdx(6);
      const idx = this.indices;
      let c = this.idxCount;
      if (!flipDiag) {
        idx[c++] = v0; idx[c++] = v1; idx[c++] = v2;
        idx[c++] = v0; idx[c++] = v2; idx[c++] = v3;
      } else {
        idx[c++] = v1; idx[c++] = v2; idx[c++] = v3;
        idx[c++] = v1; idx[c++] = v3; idx[c++] = v0;
      }
      this.idxCount = c;
    }

    toResult() {
      if (this.idxCount === 0) return null;
      return {
        vertices: this.buf.slice(0, this.vertCount * STRIDE_BYTES),
        indices: this.indices.slice(0, this.idxCount),
        indexCount: this.idxCount,
      };
    }
  }

  // Reusable builders & greedy buffers (single-threaded safe)
  const opaqueBuilder = new MeshBuilder(8192);
  const transBuilder = new MeshBuilder(2048);

  const MAX_MASK = 16 * 128;
  const maskKey = new Float64Array(MAX_MASK); // stores non-zero key or 0 for empty
  const maskData = new Int32Array(MAX_MASK * 4); // [texLayer, overlayLayer, rgbPacked, lightAoPacked]

  // Precomputed 16x16 smoothed biome tints
  const grassTint = new Uint8Array(256 * 3);
  const foliageTint = new Uint8Array(256 * 3);
  const waterTint = new Uint8Array(256 * 3);

  function precomputeColumnTints(world, cx, cz) {
    const baseWx = cx * CHUNK_SIZE;
    const baseWz = cz * CHUNK_SIZE;
    const BIOMES = RVG.BIOMES;

    for (let z = 0; z < 16; z++) {
      for (let x = 0; x < 16; x++) {
        let gr = 0, gg = 0, gb = 0;
        let fr = 0, fg = 0, fb = 0;
        let wr = 0, wg = 0, wb = 0;
        let count = 0;

        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const bid = world.getBiomeAt(baseWx + x + dx, baseWz + z + dz);
            const bm = BIOMES[bid] || BIOMES[0];
            gr += bm.grassColor[0]; gg += bm.grassColor[1]; gb += bm.grassColor[2];
            fr += bm.foliageColor[0]; fg += bm.foliageColor[1]; fb += bm.foliageColor[2];
            wr += bm.waterColor[0]; wg += bm.waterColor[1]; wb += bm.waterColor[2];
            count++;
          }
        }

        const idx = (z * 16 + x) * 3;
        // Quantize slightly to help greedy meshing merge adjacent flat columns
        grassTint[idx]     = Math.round(gr / count) & 0xF8;
        grassTint[idx + 1] = Math.round(gg / count) & 0xF8;
        grassTint[idx + 2] = Math.round(gb / count) & 0xF8;

        foliageTint[idx]     = Math.round(fr / count) & 0xF8;
        foliageTint[idx + 1] = Math.round(fg / count) & 0xF8;
        foliageTint[idx + 2] = Math.round(fb / count) & 0xF8;

        waterTint[idx]     = Math.round(wr / count) & 0xF8;
        waterTint[idx + 1] = Math.round(wg / count) & 0xF8;
        waterTint[idx + 2] = Math.round(wb / count) & 0xF8;
      }
    }
  }

  function getTintForBlock(blockDef, lx, lz, dir) {
    if (!blockDef || blockDef.tint === 'none') return [255, 255, 255];
    const cx = lx < 0 ? 0 : (lx > 15 ? 15 : lx);
    const cz = lz < 0 ? 0 : (lz > 15 ? 15 : lz);
    const i = (cz * 16 + cx) * 3;
    if (blockDef.tint === 'grass') {
      // Grass side uses white base for dirt, overlay uses biome tint!
      if (blockDef.overlaySide && dir !== 2 && dir !== 3) {
        return [grassTint[i], grassTint[i + 1], grassTint[i + 2]];
      }
      if (dir === 3) return [255, 255, 255];
      return [grassTint[i], grassTint[i + 1], grassTint[i + 2]];
    }
    if (blockDef.tint === 'foliage') {
      return [foliageTint[i], foliageTint[i + 1], foliageTint[i + 2]];
    }
    if (blockDef.tint === 'water') {
      return [waterTint[i], waterTint[i + 1], waterTint[i + 2]];
    }
    return [255, 255, 255];
  }

  function waterTopHeight(meta) {
    if (meta & 0x10) return 1.0; // falling waterfall
    const lvl = meta & 0x0F;
    if (lvl >= 8 || lvl === 0) return 0.88;
    return 0.10 + lvl * 0.095;
  }

  // Emit a sub-voxel axis-aligned box [x0..x1, y0..y1, z0..z1] inside (lx, ly, lz)
  function emitBox(builder, blockId, lx, ly, lz, x0, y0, z0, x1, y1, z1, skyLight, blockLight, tintRgb, flags = 0) {
    const shadeList = FACE_SHADE;
    const skyByte = Math.round((skyLight / 15) * 255);
    const blkByte = Math.round((blockLight / 15) * 255);

    // +X (dir 0): U = -Z, V = +Y
    {
      const tex = RVG.Textures.getFaceTexLayer(blockId, 0);
      const ov = RVG.Textures.getOverlayLayer(blockId, 0);
      const s = shadeList[0];
      const r = Math.round(tintRgb[0] * s), g = Math.round(tintRgb[1] * s), b = Math.round(tintRgb[2] * s);
      const u0 = 1 - z1, u1 = 1 - z0, v0 = 1 - y0, v1 = 1 - y1;
      const p0 = builder.pushVertex(lx + x1, ly + y0, lz + z1, u0, v0, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p1 = builder.pushVertex(lx + x1, ly + y0, lz + z0, u1, v0, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p2 = builder.pushVertex(lx + x1, ly + y1, lz + z0, u1, v1, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p3 = builder.pushVertex(lx + x1, ly + y1, lz + z1, u0, v1, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      builder.pushQuad(p0, p1, p2, p3, false);
    }

    // -X (dir 1): U = +Z, V = +Y
    {
      const tex = RVG.Textures.getFaceTexLayer(blockId, 1);
      const ov = RVG.Textures.getOverlayLayer(blockId, 1);
      const s = shadeList[1];
      const r = Math.round(tintRgb[0] * s), g = Math.round(tintRgb[1] * s), b = Math.round(tintRgb[2] * s);
      const u0 = z0, u1 = z1, v0 = 1 - y0, v1 = 1 - y1;
      const p0 = builder.pushVertex(lx + x0, ly + y0, lz + z0, u0, v0, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p1 = builder.pushVertex(lx + x0, ly + y0, lz + z1, u1, v0, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p2 = builder.pushVertex(lx + x0, ly + y1, lz + z1, u1, v1, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p3 = builder.pushVertex(lx + x0, ly + y1, lz + z0, u0, v1, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      builder.pushQuad(p0, p1, p2, p3, false);
    }

    // +Y (dir 2): U = +X, V = -Z
    {
      const tex = RVG.Textures.getFaceTexLayer(blockId, 2);
      const ov = RVG.Textures.getOverlayLayer(blockId, 2);
      const s = shadeList[2];
      const r = Math.round(tintRgb[0] * s), g = Math.round(tintRgb[1] * s), b = Math.round(tintRgb[2] * s);
      const u0 = x0, u1 = x1, v0 = 1 - z1, v1 = 1 - z0;
      const p0 = builder.pushVertex(lx + x0, ly + y1, lz + z1, u0, v1, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p1 = builder.pushVertex(lx + x1, ly + y1, lz + z1, u1, v1, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p2 = builder.pushVertex(lx + x1, ly + y1, lz + z0, u1, v0, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p3 = builder.pushVertex(lx + x0, ly + y1, lz + z0, u0, v0, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      builder.pushQuad(p0, p1, p2, p3, false);
    }

    // -Y (dir 3): U = +X, V = +Z
    {
      const tex = RVG.Textures.getFaceTexLayer(blockId, 3);
      const ov = RVG.Textures.getOverlayLayer(blockId, 3);
      const s = shadeList[3];
      const r = Math.round(tintRgb[0] * s), g = Math.round(tintRgb[1] * s), b = Math.round(tintRgb[2] * s);
      const u0 = x0, u1 = x1, v0 = z0, v1 = z1;
      const p0 = builder.pushVertex(lx + x0, ly + y0, lz + z0, u0, v0, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p1 = builder.pushVertex(lx + x1, ly + y0, lz + z0, u1, v0, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p2 = builder.pushVertex(lx + x1, ly + y0, lz + z1, u1, v1, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p3 = builder.pushVertex(lx + x0, ly + y0, lz + z1, u0, v1, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      builder.pushQuad(p0, p1, p2, p3, false);
    }

    // +Z (dir 4): U = +X, V = +Y
    {
      const tex = RVG.Textures.getFaceTexLayer(blockId, 4);
      const ov = RVG.Textures.getOverlayLayer(blockId, 4);
      const s = shadeList[4];
      const r = Math.round(tintRgb[0] * s), g = Math.round(tintRgb[1] * s), b = Math.round(tintRgb[2] * s);
      const u0 = x0, u1 = x1, v0 = 1 - y0, v1 = 1 - y1;
      const p0 = builder.pushVertex(lx + x0, ly + y0, lz + z1, u0, v0, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p1 = builder.pushVertex(lx + x1, ly + y0, lz + z1, u1, v0, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p2 = builder.pushVertex(lx + x1, ly + y1, lz + z1, u1, v1, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p3 = builder.pushVertex(lx + x0, ly + y1, lz + z1, u0, v1, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      builder.pushQuad(p0, p1, p2, p3, false);
    }

    // -Z (dir 5): U = -X, V = +Y
    {
      const tex = RVG.Textures.getFaceTexLayer(blockId, 5);
      const ov = RVG.Textures.getOverlayLayer(blockId, 5);
      const s = shadeList[5];
      const r = Math.round(tintRgb[0] * s), g = Math.round(tintRgb[1] * s), b = Math.round(tintRgb[2] * s);
      const u0 = 1 - x1, u1 = 1 - x0, v0 = 1 - y0, v1 = 1 - y1;
      const p0 = builder.pushVertex(lx + x1, ly + y0, lz + z0, u0, v0, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p1 = builder.pushVertex(lx + x0, ly + y0, lz + z0, u1, v0, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p2 = builder.pushVertex(lx + x0, ly + y1, lz + z0, u1, v1, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      const p3 = builder.pushVertex(lx + x1, ly + y1, lz + z0, u0, v1, tex, ov, r, g, b, 255, skyByte, blkByte, flags);
      builder.pushQuad(p0, p1, p2, p3, false);
    }
  }

  function emitCrossPlant(builder, blockId, lx, ly, lz, skyLight, blockLight, tintRgb) {
    const tex = RVG.Textures.getFaceTexLayer(blockId, 0);
    const skyByte = Math.round((skyLight / 15) * 255);
    const blkByte = Math.round((blockLight / 15) * 255);
    const r = Math.round(tintRgb[0] * 0.94);
    const g = Math.round(tintRgb[1] * 0.94);
    const b = Math.round(tintRgb[2] * 0.94);
    const a = 0.15, c = 0.85;

    // Two double-sided intersecting quads
    const quads = [
      [lx + a, ly, lz + a, lx + c, ly, lz + c, lx + c, ly + 1, lz + c, lx + a, ly + 1, lz + a],
      [lx + c, ly, lz + c, lx + a, ly, lz + a, lx + a, ly + 1, lz + a, lx + c, ly + 1, lz + c],
      [lx + a, ly, lz + c, lx + c, ly, lz + a, lx + c, ly + 1, lz + a, lx + a, ly + 1, lz + c],
      [lx + c, ly, lz + a, lx + a, ly, lz + c, lx + a, ly + 1, lz + c, lx + c, ly + 1, lz + a],
    ];

    for (const q of quads) {
      const p0 = builder.pushVertex(q[0], q[1], q[2], 0, 1, tex, -1, r, g, b, 255, skyByte, blkByte, 0);
      const p1 = builder.pushVertex(q[3], q[4], q[5], 1, 1, tex, -1, r, g, b, 255, skyByte, blkByte, 0);
      const p2 = builder.pushVertex(q[6], q[7], q[8], 1, 0, tex, -1, r, g, b, 255, skyByte, blkByte, 0);
      const p3 = builder.pushVertex(q[9], q[10], q[11], 0, 0, tex, -1, r, g, b, 255, skyByte, blkByte, 0);
      builder.pushQuad(p0, p1, p2, p3, false);
    }
  }

  function meshChunk(world, chunk, useAO) {
    opaqueBuilder.reset();
    transBuilder.reset();

    const cx = chunk.cx;
    const cz = chunk.cz;
    const baseWx = cx * CHUNK_SIZE;
    const baseWz = cz * CHUNK_SIZE;
    const blocks = chunk.blocks;
    const light = chunk.light;
    const maxY = Math.min(CHUNK_HEIGHT - 1, chunk.maxSolidY + 2);

    precomputeColumnTints(world, cx, cz);

    // Helper reading neighbor block/light across chunk borders
    const nChunkPX = world.getChunk(cx + 1, cz);
    const nChunkNX = world.getChunk(cx - 1, cz);
    const nChunkPZ = world.getChunk(cx, cz + 1);
    const nChunkNZ = world.getChunk(cx, cz - 1);

    function getStateLocal(lx, ly, lz) {
      if (ly < 0 || ly >= CHUNK_HEIGHT) return 0;
      if (lx >= 0 && lx < 16 && lz >= 0 && lz < 16) {
        return blocks[(ly << 8) | (lz << 4) | lx];
      }
      if (lx === 16 && lz >= 0 && lz < 16 && nChunkPX) return nChunkPX.blocks[(ly << 8) | (lz << 4)];
      if (lx === -1 && lz >= 0 && lz < 16 && nChunkNX) return nChunkNX.blocks[(ly << 8) | (lz << 4) | 15];
      if (lz === 16 && lx >= 0 && lx < 16 && nChunkPZ) return nChunkPZ.blocks[(ly << 8) | lx];
      if (lz === -1 && lx >= 0 && lx < 16 && nChunkNZ) return nChunkNZ.blocks[(ly << 8) | (15 << 4) | lx];
      return world.getBlockState(baseWx + lx, ly, baseWz + lz);
    }

    function getLightLocal(lx, ly, lz) {
      if (ly < 0) return 0;
      if (ly >= CHUNK_HEIGHT) return 0xF0; // full sky light
      if (lx >= 0 && lx < 16 && lz >= 0 && lz < 16) {
        return light[(ly << 8) | (lz << 4) | lx];
      }
      if (lx === 16 && lz >= 0 && lz < 16 && nChunkPX) return nChunkPX.light[(ly << 8) | (lz << 4)];
      if (lx === -1 && lz >= 0 && lz < 16 && nChunkNX) return nChunkNX.light[(ly << 8) | (lz << 4) | 15];
      if (lz === 16 && lx >= 0 && lx < 16 && nChunkPZ) return nChunkPZ.light[(ly << 8) | lx];
      if (lz === -1 && lx >= 0 && lx < 16 && nChunkNZ) return nChunkNZ.light[(ly << 8) | (15 << 4) | lx];
      return world.getPackedLight(baseWx + lx, ly, baseWz + lz);
    }

    function isOpaqueLocal(lx, ly, lz) {
      const id = getStateLocal(lx, ly, lz) & 0xFF;
      if (id === 0) return false;
      return RVG.getBlock(id).opaque;
    }

    function computeCornerAO(nx, ny, nz, ux, uy, uz, vx, vy, vz, su, sv) {
      if (!useAO) return 3;
      const s1 = isOpaqueLocal(nx + su * ux, ny + su * uy, nz + su * uz) ? 1 : 0;
      const s2 = isOpaqueLocal(nx + sv * vx, ny + sv * vy, nz + sv * vz) ? 1 : 0;
      if (s1 && s2) return 0;
      const c = isOpaqueLocal(nx + su * ux + sv * vx, ny + su * uy + sv * vy, nz + su * uz + sv * vz) ? 1 : 0;
      return 3 - (s1 + s2 + c);
    }

    // ==================== 1. GREEDY MESHING FOR FULL OPAQUE & CUTOUT CUBES ====================
    for (let fIdx = 0; fIdx < 6; fIdx++) {
      const f = FACES[fIdx];
      const nx = f.n[0], ny = f.n[1], nz = f.n[2];
      const ux = f.u[0], uy = f.u[1], uz = f.u[2];
      const vx = f.v[0], vy = f.v[1], vz = f.v[2];
      const shade = FACE_SHADE[fIdx];

      // Determine slice axis and dimensions (uLen, vLen)
      // For +X/-X: slice along X (0..15), U=-Z/+Z (16), V=+Y (maxY+1)
      // For +Y/-Y: slice along Y (0..maxY), U=+X (16), V=-Z/+Z (16)
      // For +Z/-Z: slice along Z (0..15), U=+X/-X (16), V=+Y (maxY+1)
      const isYFace = ny !== 0;
      const sliceCount = isYFace ? (maxY + 1) : 16;
      const uLen = 16;
      const vLen = isYFace ? 16 : (maxY + 1);

      for (let s = 0; s < sliceCount; s++) {
        let hasFace = false;

        for (let v = 0; v < vLen; v++) {
          for (let u = 0; u < uLen; u++) {
            const lx = (fIdx === 0 || fIdx === 1) ? s : (fIdx === 5 ? 15 - u : u);
            const ly = isYFace ? s : v;
            const lz = isYFace ? (fIdx === 2 ? 15 - v : v) : (fIdx === 0 ? 15 - u : (fIdx === 1 ? u : s));

            const mIdx = v * uLen + u;
            const state = blocks[(ly << 8) | (lz << 4) | lx];
            const id = state & 0xFF;
            if (id === 0) {
              maskKey[mIdx] = 0;
              continue;
            }
            const b = RVG.getBlock(id);
            // Full opaque OR cutout leaves cubes go through greedy pass
            if (b.shape !== 'full' || (!b.opaque && !b.cutout)) {
              maskKey[mIdx] = 0;
              continue;
            }

            const nState = getStateLocal(lx + nx, ly + ny, lz + nz);
            const nId = nState & 0xFF;
            const nb = nId ? RVG.getBlock(nId) : null;

            // Cull if neighbor is opaque, or both are identical cutout (optional: keep leaves visible inside? keeping leaves visible against leaves looks lush, culling internal leaves saves huge triangles! Let's cull only against opaque!)
            if (nb && nb.opaque) {
              maskKey[mIdx] = 0;
              continue;
            }

            const tex = RVG.Textures.getFaceTexLayer(id, fIdx);
            const ov = RVG.Textures.getOverlayLayer(id, fIdx);
            const tint = getTintForBlock(b, lx, lz, fIdx);
            const r = Math.round(tint[0] * shade);
            const g = Math.round(tint[1] * shade);
            const bl = Math.round(tint[2] * shade);

            const nlx = lx + nx, nly = ly + ny, nlz = lz + nz;
            const ao0 = computeCornerAO(nlx, nly, nlz, ux, uy, uz, vx, vy, vz, -1, -1);
            const ao1 = computeCornerAO(nlx, nly, nlz, ux, uy, uz, vx, vy, vz, 1, -1);
            const ao2 = computeCornerAO(nlx, nly, nlz, ux, uy, uz, vx, vy, vz, 1, 1);
            const ao3 = computeCornerAO(nlx, nly, nlz, ux, uy, uz, vx, vy, vz, -1, 1);

            const pk = getLightLocal(nlx, nly, nlz);
            let sky = (pk >> 4) & 0x0F;
            let blk = pk & 0x0F;
            if (b.light > blk) blk = b.light;

            const aoPacked = ao0 | (ao1 << 2) | (ao2 << 4) | (ao3 << 6);
            const rgbPacked = r | (g << 8) | (bl << 16);
            const lightPacked = sky | (blk << 4) | (aoPacked << 8);

            // Unique numeric merge key (exact float64 integer < 2^53)
            const key =
              (tex + 1) +
              (ov + 2) * 128 +
              rgbPacked * 16384 +
              lightPacked * 1099511627776; // wait: 16384 * 2^24 = 2^38, plus lightPacked * 2^38 might exceed 2^53 if lightPacked > 2^15!
            // Better: pack tightly under 53 bits!
            // tex: 7 bits (0..127), ov: 7 bits (0..127), r/g/b quantized by 8 (5+5+5 = 15 bits), sky:4, blk:4, ao:8 => 7+7+15+4+4+8 = 45 bits! Fits losslessly inside IEEE-754 double (53 bits)!
            const rq = r >> 3, gq = g >> 3, bq = bl >> 3;
            const safeKey =
              (tex + 1) +
              (ov + 2) * 128 +
              ((rq | (gq << 5) | (bq << 10)) * 16384) +
              ((sky | (blk << 4) | (aoPacked << 8)) * 536870912); // 16384 * 32768 = 536870912 (2^29). * 2^16 = 2^45 < 2^53!

            maskKey[mIdx] = safeKey;
            const dIdx = mIdx * 4;
            maskData[dIdx] = tex;
            maskData[dIdx + 1] = ov;
            maskData[dIdx + 2] = rgbPacked;
            maskData[dIdx + 3] = lightPacked;
            hasFace = true;
          }
        }

        if (!hasFace) continue;

        // Greedy merge over maskKey
        for (let v = 0; v < vLen; v++) {
          for (let u = 0; u < uLen; ) {
            const mIdx = v * uLen + u;
            const k = maskKey[mIdx];
            if (k === 0) {
              u++;
              continue;
            }

            let w = 1;
            while (u + w < uLen && maskKey[mIdx + w] === k) {
              w++;
            }

            let h = 1;
            outer: while (v + h < vLen) {
              const rowOff = (v + h) * uLen + u;
              for (let k2 = 0; k2 < w; k2++) {
                if (maskKey[rowOff + k2] !== k) break outer;
              }
              h++;
            }

            // Emit merged quad
            const dIdx = mIdx * 4;
            const tex = maskData[dIdx];
            const ov = maskData[dIdx + 1];
            const rgbPacked = maskData[dIdx + 2];
            const lightPacked = maskData[dIdx + 3];

            const r = rgbPacked & 0xFF;
            const g = (rgbPacked >> 8) & 0xFF;
            const bl = (rgbPacked >> 16) & 0xFF;
            const sky = lightPacked & 0x0F;
            const blk = (lightPacked >> 4) & 0x0F;
            const ao0 = (lightPacked >> 8) & 3;
            const ao1 = (lightPacked >> 10) & 3;
            const ao2 = (lightPacked >> 12) & 3;
            const ao3 = (lightPacked >> 14) & 3;

            const skyByte = Math.round((sky / 15) * 255);
            const blkByte = Math.round((blk / 15) * 255);
            const shadeByte = Math.round(shade * 255);

            // Origin voxel (u, v) in chunk coords
            const lx0 = (fIdx === 0 || fIdx === 1) ? s : (fIdx === 5 ? 15 - u : u);
            const ly0 = isYFace ? s : v;
            const lz0 = isYFace ? (fIdx === 2 ? 15 - v : v) : (fIdx === 0 ? 15 - u : (fIdx === 1 ? u : s));

            const ox = lx0 + f.o[0];
            const oy = ly0 + f.o[1];
            const oz = lz0 + f.o[2];

            const p0 = opaqueBuilder.pushVertex(
              ox, oy, oz,
              0, h, tex, ov, r, g, bl,
              Math.round(AO_CURVE[ao0] * 255), skyByte, blkByte, 0, shadeByte
            );
            const p1 = opaqueBuilder.pushVertex(
              ox + w * ux, oy + w * uy, oz + w * uz,
              w, h, tex, ov, r, g, bl,
              Math.round(AO_CURVE[ao1] * 255), skyByte, blkByte, 0, shadeByte
            );
            const p2 = opaqueBuilder.pushVertex(
              ox + w * ux + h * vx, oy + w * uy + h * vy, oz + w * uz + h * vz,
              w, 0, tex, ov, r, g, bl,
              Math.round(AO_CURVE[ao2] * 255), skyByte, blkByte, 0, shadeByte
            );
            const p3 = opaqueBuilder.pushVertex(
              ox + h * vx, oy + h * vy, oz + h * vz,
              0, 0, tex, ov, r, g, bl,
              Math.round(AO_CURVE[ao3] * 255), skyByte, blkByte, 0, shadeByte
            );

            opaqueBuilder.pushQuad(p0, p1, p2, p3, (ao0 + ao2) < (ao1 + ao3));

            // Clear merged rectangle
            for (let dy = 0; dy < h; dy++) {
              const rowOff = (v + dy) * uLen + u;
              for (let dx = 0; dx < w; dx++) {
                maskKey[rowOff + dx] = 0;
              }
            }

            u += w;
          }
        }
      }
    }

    // ==================== 2. NON-FULL & TRANSLUCENT BLOCKS ====================
    for (let ly = 0; ly <= maxY; ly++) {
      for (let lz = 0; lz < 16; lz++) {
        for (let lx = 0; lx < 16; lx++) {
          const state = blocks[(ly << 8) | (lz << 4) | lx];
          const id = state & 0xFF;
          if (id === 0) continue;
          const b = RVG.getBlock(id);
          if (b.shape === 'full' && (b.opaque || b.cutout)) continue;

          const meta = (state >> 8) & 0xFF;
          const pk = light[(ly << 8) | (lz << 4) | lx];
          const sky = Math.max((pk >> 4) & 0x0F, getLightLocal(lx, ly + 1, lz) >> 4);
          const blk = Math.max(pk & 0x0F, b.light || 0);
          const tint = getTintForBlock(b, lx, lz, 2);

          if (b.shape === 'slab') {
            const isTop = (meta & 1) !== 0;
            emitBox(opaqueBuilder, id, lx, ly, lz, 0, isTop ? 0.5 : 0, 0, 1, isTop ? 1 : 0.5, 1, sky, blk, tint);
          } else if (b.shape === 'stair') {
            const dir = meta & 0x03; // 0:N(-Z), 1:E(+X), 2:S(+Z), 3:W(-X)
            const upDown = (meta & 0x04) !== 0;
            // Base half
            emitBox(opaqueBuilder, id, lx, ly, lz, 0, upDown ? 0.5 : 0, 0, 1, upDown ? 1 : 0.5, 1, sky, blk, tint);
            // Step half
            const sy0 = upDown ? 0 : 0.5;
            const sy1 = upDown ? 0.5 : 1;
            let sx0 = 0, sx1 = 1, sz0 = 0, sz1 = 1;
            if (dir === 0) sz1 = 0.5;
            else if (dir === 1) sx0 = 0.5;
            else if (dir === 2) sz0 = 0.5;
            else sx1 = 0.5;
            emitBox(opaqueBuilder, id, lx, ly, lz, sx0, sy0, sz0, sx1, sy1, sz1, sky, blk, tint);
          } else if (b.shape === 'cross') {
            emitCrossPlant(opaqueBuilder, id, lx, ly, lz, sky, blk, tint);
          } else if (b.translucent) {
            if (b.liquid) {
              emitWaterVoxel(transBuilder, id, meta, lx, ly, lz, sky, blk, tint, getStateLocal);
            } else {
              // Glass or Ice: emit visible faces not touching same translucent block or opaque block
              emitTranslucentCube(transBuilder, id, lx, ly, lz, sky, blk, tint, getStateLocal);
            }
          }
        }
      }
    }

    return {
      opaque: opaqueBuilder.toResult(),
      translucent: transBuilder.toResult(),
    };
  }

  function emitTranslucentCube(builder, blockId, lx, ly, lz, sky, blk, tint, getStateLocal) {
    const skyByte = Math.round((sky / 15) * 255);
    const blkByte = Math.round((blk / 15) * 255);

    for (let fIdx = 0; fIdx < 6; fIdx++) {
      const f = FACES[fIdx];
      const nState = getStateLocal(lx + f.n[0], ly + f.n[1], lz + f.n[2]);
      const nId = nState & 0xFF;
      if (nId === blockId) continue;
      if (nId && RVG.getBlock(nId).opaque) continue;

      const tex = RVG.Textures.getFaceTexLayer(blockId, fIdx);
      const shade = FACE_SHADE[fIdx];
      const r = Math.round(tint[0] * shade);
      const g = Math.round(tint[1] * shade);
      const b = Math.round(tint[2] * shade);

      const ox = lx + f.o[0], oy = ly + f.o[1], oz = lz + f.o[2];
      const ux = f.u[0], uy = f.u[1], uz = f.u[2];
      const vx = f.v[0], vy = f.v[1], vz = f.v[2];

      const p0 = builder.pushVertex(ox, oy, oz, 0, 1, tex, -1, r, g, b, 255, skyByte, blkByte, 0);
      const p1 = builder.pushVertex(ox + ux, oy + uy, oz + uz, 1, 1, tex, -1, r, g, b, 255, skyByte, blkByte, 0);
      const p2 = builder.pushVertex(ox + ux + vx, oy + uy + vy, oz + uz + vz, 1, 0, tex, -1, r, g, b, 255, skyByte, blkByte, 0);
      const p3 = builder.pushVertex(ox + vx, oy + vy, oz + vz, 0, 0, tex, -1, r, g, b, 255, skyByte, blkByte, 0);
      builder.pushQuad(p0, p1, p2, p3, false);
    }
  }

  function emitWaterVoxel(builder, blockId, meta, lx, ly, lz, sky, blk, tint, getStateLocal) {
    const aboveState = getStateLocal(lx, ly + 1, lz);
    const aboveId = aboveState & 0xFF;
    const isWaterAbove = aboveId === blockId;
    const h = isWaterAbove ? 1.0 : waterTopHeight(meta);

    const skyByte = Math.round((sky / 15) * 255);
    const blkByte = Math.round((blk / 15) * 255);
    const tex = RVG.Textures.getFaceTexLayer(blockId, 2);
    const flags = 1; // animated water flag

    // Top face (+Y) + underside (-Y) when exposed to air above so underwater view shows surface!
    if (!isWaterAbove) {
      const r = tint[0], g = tint[1], b = tint[2];
      const p0 = builder.pushVertex(lx,     ly + h, lz + 1, 0, 1, tex, -1, r, g, b, 255, skyByte, blkByte, flags);
      const p1 = builder.pushVertex(lx + 1, ly + h, lz + 1, 1, 1, tex, -1, r, g, b, 255, skyByte, blkByte, flags);
      const p2 = builder.pushVertex(lx + 1, ly + h, lz,     1, 0, tex, -1, r, g, b, 255, skyByte, blkByte, flags);
      const p3 = builder.pushVertex(lx,     ly + h, lz,     0, 0, tex, -1, r, g, b, 255, skyByte, blkByte, flags);
      builder.pushQuad(p0, p1, p2, p3, false);
    }

    // Bottom face (-Y) if not water/opaque below
    const belowState = getStateLocal(lx, ly - 1, lz);
    const belowId = belowState & 0xFF;
    if (belowId !== blockId && (!belowId || !RVG.getBlock(belowId).opaque)) {
      const s = FACE_SHADE[3];
      const r = Math.round(tint[0] * s), g = Math.round(tint[1] * s), b = Math.round(tint[2] * s);
      const p0 = builder.pushVertex(lx,     ly, lz,     0, 0, tex, -1, r, g, b, 255, skyByte, blkByte, flags);
      const p1 = builder.pushVertex(lx + 1, ly, lz,     1, 0, tex, -1, r, g, b, 255, skyByte, blkByte, flags);
      const p2 = builder.pushVertex(lx + 1, ly, lz + 1, 1, 1, tex, -1, r, g, b, 255, skyByte, blkByte, flags);
      const p3 = builder.pushVertex(lx,     ly, lz + 1, 0, 1, tex, -1, r, g, b, 255, skyByte, blkByte, flags);
      builder.pushQuad(p0, p1, p2, p3, false);
    }

    // Side faces
    for (const fIdx of [0, 1, 4, 5]) {
      const f = FACES[fIdx];
      const nState = getStateLocal(lx + f.n[0], ly + f.n[1], lz + f.n[2]);
      const nId = nState & 0xFF;
      if (nId && RVG.getBlock(nId).opaque) continue;
      if (nId === blockId) {
        const nAbove = getStateLocal(lx + f.n[0], ly + 1, lz + f.n[2]) & 0xFF;
        const nh = nAbove === blockId ? 1.0 : waterTopHeight((nState >> 8) & 0xFF);
        if (nh >= h - 0.01) continue;
      }

      const s = FACE_SHADE[fIdx];
      const r = Math.round(tint[0] * s), g = Math.round(tint[1] * s), b = Math.round(tint[2] * s);
      const ox = lx + f.o[0], oz = lz + f.o[2];
      const ux = f.u[0], uz = f.u[2];
      const p0 = builder.pushVertex(ox,      ly,     oz,      0, h, tex, -1, r, g, b, 255, skyByte, blkByte, flags);
      const p1 = builder.pushVertex(ox + ux, ly,     oz + uz, 1, h, tex, -1, r, g, b, 255, skyByte, blkByte, flags);
      const p2 = builder.pushVertex(ox + ux, ly + h, oz + uz, 1, 0, tex, -1, r, g, b, 255, skyByte, blkByte, flags);
      const p3 = builder.pushVertex(ox,      ly + h, oz,      0, 0, tex, -1, r, g, b, 255, skyByte, blkByte, flags);
      builder.pushQuad(p0, p1, p2, p3, false);
    }
  }

  RVG.Mesher = {
    STRIDE_BYTES,
    meshChunk,
  };
})();
