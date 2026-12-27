(function () {
  window.RVG = window.RVG || {};

  const TILE_SIZE = 8;
  const textures = new Map(); // name -> Uint8Array(8*8*4)
  const layerIndex = new Map(); // name -> int layer
  const orderedNames = [];
  const iconCache = new Map(); // blockId -> dataURL

  function hexToRgba(hex, alpha = 255) {
    const clean = hex.replace('#', '');
    const n = parseInt(clean, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
  }

  function makeGrid(rows, palette) {
    const data = new Uint8Array(TILE_SIZE * TILE_SIZE * 4);
    for (let y = 0; y < 8; y++) {
      const row = rows[y];
      for (let x = 0; x < 8; x++) {
        const ch = row[x];
        const col = palette[ch] || [0, 0, 0, 0];
        const i = (y * 8 + x) * 4;
        data[i] = col[0];
        data[i + 1] = col[1];
        data[i + 2] = col[2];
        data[i + 3] = col[3] !== undefined ? col[3] : 255;
      }
    }
    return data;
  }

  function makeNoise8x8(seed, baseRgb, variance, alpha = 255, specks = null) {
    const rand = RVG.Noise.mulberry32(seed);
    const data = new Uint8Array(TILE_SIZE * TILE_SIZE * 4);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const delta = Math.round((rand() - 0.5) * 2 * variance);
        let r = Math.max(0, Math.min(255, baseRgb[0] + delta));
        let g = Math.max(0, Math.min(255, baseRgb[1] + delta));
        let b = Math.max(0, Math.min(255, baseRgb[2] + delta));
        let a = alpha;
        if (specks) {
          const sp = specks(x, y, rand);
          if (sp) {
            r = sp[0];
            g = sp[1];
            b = sp[2];
            if (sp[3] !== undefined) a = sp[3];
          }
        }
        const i = (y * 8 + x) * 4;
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = a;
      }
    }
    return data;
  }

  function registerTex(name, rgba) {
    if (!textures.has(name)) {
      layerIndex.set(name, orderedNames.length);
      orderedNames.push(name);
    }
    textures.set(name, rgba);
  }

  function generateAllTextures() {
    if (orderedNames.length > 0) return;

    // 1. Grass top (grayscale noise tinted by biome color)
    registerTex('grass_top', makeNoise8x8(101, [222, 222, 222], 24, 255, (x, y, rand) => {
      if (rand() < 0.16) return [192, 192, 192, 255];
      if (rand() < 0.12) return [245, 245, 245, 255];
      return null;
    }));

    // Grass side overlay (only top 2-3px lip in grayscale with alpha=255, rest alpha=0)
    registerTex('grass_side_overlay', makeGrid([
      'ABCCBAAB',
      'BABCABCA',
      '.A.B..C.',
      '........',
      '........',
      '........',
      '........',
      '........',
    ], {
      '.': [0, 0, 0, 0],
      'A': [210, 210, 210, 255],
      'B': [235, 235, 235, 255],
      'C': [185, 185, 185, 255],
    }));

    // 2. Dirt
    registerTex('dirt', makeNoise8x8(202, [134, 92, 62], 18, 255, (x, y, rand) => {
      if (rand() < 0.12) return [104, 70, 46, 255];
      if (rand() < 0.08) return [156, 114, 80, 255];
      return null;
    }));

    // 3. Stone
    registerTex('stone', makeNoise8x8(303, [128, 132, 138], 14, 255, (x, y, rand) => {
      if ((x + y * 3) % 7 === 0 && rand() < 0.5) return [106, 110, 118, 255];
      return null;
    }));

    // 4. Cobblestone
    registerTex('cobblestone', makeGrid([
      'AAABCCCD',
      'AAABCCCD',
      'DDDBAAAD',
      'CCCDAAAB',
      'CCCDDDAB',
      'BAAADDDB',
      'BCCCAAAD',
      'BCCCBBBD',
    ], {
      'A': [144, 148, 152, 255],
      'B': [116, 120, 125, 255],
      'C': [132, 136, 140, 255],
      'D': [92, 96, 102, 255],
    }));

    // 5. Sand & Gravel
    registerTex('sand', makeNoise8x8(505, [224, 206, 148], 14, 255, (x, y, rand) => {
      if (rand() < 0.14) return [205, 185, 126, 255];
      if (rand() < 0.10) return [242, 226, 172, 255];
      return null;
    }));

    registerTex('gravel', makeNoise8x8(606, [130, 126, 124], 26, 255, (x, y, rand) => {
      if (rand() < 0.2) return [162, 156, 152, 255];
      if (rand() < 0.15) return [96, 92, 92, 255];
      return null;
    }));

    // 6. Sandstone
    registerTex('sandstone_top', makeNoise8x8(707, [214, 194, 136], 12, 255));
    registerTex('sandstone_side', makeGrid([
      'AAAAAAAA',
      'BBBBBBBB',
      'ACACAACA',
      'BBBBBBBB',
      'CCCCCCCC',
      'CBBCCBBC',
      'AAAAAAAA',
      'BBBBBBBB',
    ], {
      'A': [218, 198, 142, 255],
      'B': [198, 176, 118, 255],
      'C': [182, 158, 104, 255],
    }));

    // 7. Snow, Ice, Clay, Terracotta
    registerTex('snow', makeNoise8x8(808, [238, 246, 252], 10, 255));
    registerTex('ice', makeGrid([
      'AABAAABA',
      'ABCCBACA',
      'ACCCCCCA',
      'BCCCCCCB',
      'ACCCCCCA',
      'ACACCBCA',
      'BAABABAA',
      'AAACAAAA',
    ], {
      'A': [175, 224, 252, 210],
      'B': [210, 242, 255, 225],
      'C': [135, 198, 242, 185],
    }));
    registerTex('clay', makeNoise8x8(1010, [158, 166, 178], 10, 255));
    registerTex('terracotta', makeNoise8x8(1111, [164, 92, 66], 12, 255));

    // 8. Water (grayscale-ish light cyan so biome water tint pops!)
    registerTex('water', makeGrid([
      'AABBBAAA',
      'ABCCCBA.',
      'BCCCCBBA',
      'AABBBAAA',
      'AAAABBBB',
      'AABCCCCB',
      'ABCCCCBA',
      'AAABBBAA',
    ].map((r) => r.replace('.', 'A')), {
      'A': [188, 226, 255, 196],
      'B': [212, 240, 255, 184],
      'C': [238, 250, 255, 206],
    }));

    // 9. Logs & Leaves (Oak, Pine, Jungle)
    registerTex('oak_log_top', makeGrid([
      'AAAAAAAA',
      'ABBBBBBA',
      'ABCCCCBA',
      'ABCDDCBA',
      'ABCDDCBA',
      'ABCCCCBA',
      'ABBBBBBA',
      'AAAAAAAA',
    ], {
      'A': [102, 74, 44, 255],
      'B': [176, 140, 92, 255],
      'C': [150, 114, 70, 255],
      'D': [124, 92, 54, 255],
    }));
    registerTex('oak_log_side', makeGrid([
      'ABACABCA',
      'ABACABCA',
      'CBABACAB',
      'ABACABCA',
      'ABCBABCA',
      'ACABABCB',
      'ABACABCA',
      'CBABACAB',
    ], {
      'A': [108, 78, 46, 255],
      'B': [86, 60, 34, 255],
      'C': [126, 94, 58, 255],
    }));

    registerTex('pine_log_top', makeGrid([
      'AAAAAAAA',
      'ABBBBBBA',
      'ABCCCCBA',
      'ABCDDCBA',
      'ABCDDCBA',
      'ABCCCCBA',
      'ABBBBBBA',
      'AAAAAAAA',
    ], {
      'A': [66, 46, 28, 255],
      'B': [144, 108, 72, 255],
      'C': [118, 86, 54, 255],
      'D': [94, 66, 40, 255],
    }));
    registerTex('pine_log_side', makeGrid([
      'ABACABCA',
      'CBABACAB',
      'ABACABCA',
      'ABCBABCA',
      'CBABACAB',
      'ABACABCA',
      'ACABABCB',
      'ABACABCA',
    ], {
      'A': [68, 46, 28, 255],
      'B': [52, 34, 20, 255],
      'C': [84, 58, 36, 255],
    }));

    registerTex('jungle_log_top', makeGrid([
      'AAAAAAAA',
      'ABBBBBBA',
      'ABCCCCBA',
      'ABCDDCBA',
      'ABCDDCBA',
      'ABCCCCBA',
      'ABBBBBBA',
      'AAAAAAAA',
    ], {
      'A': [92, 74, 46, 255],
      'B': [174, 134, 96, 255],
      'C': [148, 108, 72, 255],
      'D': [122, 86, 54, 255],
    }));
    registerTex('jungle_log_side', makeGrid([
      'ABACCABA',
      'BBACAABB',
      'AABCCBBA',
      'ABBCAABA',
      'CCAABABB',
      'ABCCABBA',
      'BBAACABB',
      'AACBBACA',
    ], {
      'A': [94, 74, 46, 255],
      'B': [74, 58, 34, 255],
      'C': [112, 92, 54, 255],
    }));

    // Leaves (grayscale-ish with transparent cutouts for crisp 8x8 pixel foliage)
    registerTex('leaves_oak', makeGrid([
      'AB.BA.AB',
      'BCACABBC',
      '.ABCBCA.',
      'ABC.CABA',
      'BCAB.CBC',
      '.CABABC.',
      'AB.BC.BA',
      'CAABACAB',
    ], {
      '.': [0, 0, 0, 0],
      'A': [182, 182, 182, 255],
      'B': [224, 224, 224, 255],
      'C': [144, 144, 144, 255],
    }));

    registerTex('leaves_pine', makeGrid([
      'A.AB.BA.',
      'BCABACBC',
      'AB.CA.AB',
      'CBABCABC',
      '.BCAB.CA',
      'ABCBACBC',
      'CA.BA.AB',
      'BCABC.BA',
    ], {
      '.': [0, 0, 0, 0],
      'A': [156, 178, 170, 255],
      'B': [196, 218, 210, 255],
      'C': [120, 144, 136, 255],
    }));

    registerTex('leaves_jungle', makeGrid([
      'ABBCAB.A',
      'B.CBACBC',
      'ABC.BCAB',
      'CABAB.CA',
      '.BCABCAB',
      'ABC.CABC',
      'BCABAB.B',
      'A.CBABCA',
    ], {
      '.': [0, 0, 0, 0],
      'A': [192, 206, 180, 255],
      'B': [232, 245, 220, 255],
      'C': [150, 168, 138, 255],
    }));

    // 10. Cactus & Plants
    registerTex('cactus_top', makeGrid([
      'AAAAAAAA',
      'ABBBBBBA',
      'ABCCCCBA',
      'ABCCCCBA',
      'ABCCCCBA',
      'ABCCCCBA',
      'ABBBBBBA',
      'AAAAAAAA',
    ], {
      'A': [44, 112, 46, 255],
      'B': [68, 148, 66, 255],
      'C': [92, 176, 86, 255],
    }));
    registerTex('cactus_side', makeGrid([
      'ABACABCA',
      'ABACABCA',
      'DBACABCA',
      'ABACDBCA',
      'ABACABCA',
      'ABDCABCA',
      'ABACABDA',
      'ABACABCA',
    ], {
      'A': [56, 134, 58, 255],
      'B': [42, 108, 44, 255],
      'C': [78, 160, 74, 255],
      'D': [224, 232, 186, 255],
    }));

    registerTex('tall_grass', makeGrid([
      '........',
      '.A....B.',
      '.A.B..A.',
      '.B.A.BA.',
      'AB.B.AB.',
      'BAAABAA.',
      'CAACAACA',
      'CCCCCCCC',
    ], {
      '.': [0, 0, 0, 0],
      'A': [218, 218, 218, 255],
      'B': [242, 242, 242, 255],
      'C': [175, 175, 175, 255],
    }));

    registerTex('flower_red', makeGrid([
      '........',
      '...RR...',
      '..RRRR..',
      '..RYRR..',
      '...RR...',
      '...GG...',
      '..GGG...',
      '...G....',
    ], {
      '.': [0, 0, 0, 0],
      'R': [228, 48, 56, 255],
      'Y': [248, 206, 62, 255],
      'G': [58, 148, 54, 255],
    }));

    registerTex('flower_yellow', makeGrid([
      '........',
      '..YYYY..',
      '..YOOY..',
      '..YYYY..',
      '...GG...',
      '...GGG..',
      '..GG....',
      '...G....',
    ], {
      '.': [0, 0, 0, 0],
      'Y': [250, 222, 54, 255],
      'O': [212, 134, 28, 255],
      'G': [58, 148, 54, 255],
    }));

    // 11. Ores & Underground
    function makeOre(seed, fleckRgb) {
      return makeNoise8x8(seed, [126, 130, 136], 12, 255, (x, y) => {
        const key = `${x},${y}`;
        if (key === '2,1' || key === '3,2' || key === '5,3' || key === '6,3' || key === '1,5' || key === '2,5' || key === '4,6') {
          return [...fleckRgb, 255];
        }
        return null;
      });
    }

    registerTex('coal_ore', makeOre(2301, [34, 36, 40]));
    registerTex('iron_ore', makeOre(2401, [206, 174, 144]));
    registerTex('gold_ore', makeOre(2501, [246, 206, 56]));
    registerTex('diamond_ore', makeOre(2601, [74, 232, 238]));
    registerTex('obsidian', makeNoise8x8(2701, [28, 20, 44], 12, 255, (x, y, rand) => {
      if (rand() < 0.16) return [54, 34, 82, 255];
      return null;
    }));
    registerTex('bedrock', makeNoise8x8(2801, [54, 54, 58], 26, 255, (x, y, rand) => {
      if (rand() < 0.2) return [28, 28, 32, 255];
      return null;
    }));

    // 12. Planks & Masonry
    function makePlanks(c1, c2, c3) {
      return makeGrid([
        'CCCCCCCC',
        'AABAAABA',
        'BAAABAAA',
        'CCCCCCCC',
        'ABAABAAA',
        'AAABAABA',
        'CCCCCCCC',
        'BAAABABA',
      ], { 'A': c1, 'B': c2, 'C': c3 });
    }

    registerTex('oak_planks', makePlanks([176, 138, 86, 255], [192, 152, 98, 255], [134, 100, 58, 255]));
    registerTex('pine_planks', makePlanks([128, 92, 56, 255], [142, 104, 66, 255], [92, 64, 36, 255]));
    registerTex('jungle_planks', makePlanks([168, 118, 84, 255], [184, 134, 98, 255], [128, 86, 58, 255]));

    registerTex('bricks', makeGrid([
      'MMMMMMMM',
      'AAAMBBBB',
      'AAAMBBBB',
      'MMMMMMMM',
      'BMAAAAMB',
      'BMAAAAMB',
      'MMMMMMMM',
      'BBBMBAAA',
    ], {
      'M': [202, 198, 188, 255],
      'A': [166, 74, 58, 255],
      'B': [144, 60, 46, 255],
    }));

    registerTex('stone_bricks', makeGrid([
      'MMMMMMMM',
      'AAAMBBBB',
      'AAAMBBBB',
      'MMMMMMMM',
      'BMAAAAMB',
      'BMAAAAMB',
      'MMMMMMMM',
      'BBBMBAAA',
    ], {
      'M': [84, 88, 94, 255],
      'A': [140, 144, 150, 255],
      'B': [122, 126, 132, 255],
    }));

    // 13. Glass, Glowstone, Lantern
    registerTex('glass', makeGrid([
      'FFFFFFFF',
      'FG....BF',
      'F.G....F',
      'F..G...F',
      'F......F',
      'F....G.F',
      'FB....GF',
      'FFFFFFFF',
    ], {
      '.': [180, 232, 248, 56],
      'F': [174, 224, 240, 235],
      'G': [240, 252, 255, 210],
      'B': [220, 245, 255, 160],
    }));

    registerTex('glowstone', makeGrid([
      'BBBBBBBB',
      'BYYYYYYB',
      'BYWWYYWB',
      'BYYWWYYB',
      'BYYWWYYB',
      'BWYYWWYB',
      'BYYYYYYB',
      'BBBBBBBB',
    ], {
      'B': [172, 116, 44, 255],
      'Y': [248, 206, 94, 255],
      'W': [255, 244, 196, 255],
    }));

    registerTex('lantern_top', makeGrid([
      'FFFFFFFF',
      'FCCCCCCF',
      'FCWWWWCF',
      'FCWWWWCF',
      'FCWWWWCF',
      'FCWWWWCF',
      'FCCCCCCF',
      'FFFFFFFF',
    ], {
      'F': [54, 48, 58, 255],
      'C': [120, 92, 62, 255],
      'W': [255, 214, 110, 255],
    }));

    registerTex('lantern_side', makeGrid([
      'FFFFFFFF',
      'FYYYYYYF',
      'FYWWWWYF',
      'FYWWWWYF',
      'FYWWWWYF',
      'FYWWWWYF',
      'FYYYYYYF',
      'FFFFFFFF',
    ], {
      'F': [48, 44, 54, 255],
      'Y': [242, 174, 58, 255],
      'W': [255, 236, 168, 255],
    }));

    // 14. Wools
    registerTex('wool_white', makeNoise8x8(3701, [238, 240, 244], 10, 255));
    registerTex('wool_red', makeNoise8x8(3801, [202, 54, 54], 12, 255));
    registerTex('wool_blue', makeNoise8x8(3901, [54, 102, 204], 12, 255));
    registerTex('wool_yellow', makeNoise8x8(4001, [236, 196, 52], 12, 255));
    registerTex('wool_green', makeNoise8x8(4101, [68, 164, 72], 12, 255));
  }

  function getLayerIndex(name) {
    if (!name) return -1;
    const idx = layerIndex.get(name);
    return idx === undefined ? 0 : idx;
  }

  function getFaceTexLayer(blockId, faceDir) {
    const b = RVG.getBlock(blockId);
    if (!b || !b.tex) return 0;
    if (typeof b.tex === 'string') return getLayerIndex(b.tex);
    if (faceDir === 2) return getLayerIndex(b.tex.top);
    if (faceDir === 3) return getLayerIndex(b.tex.bottom);
    return getLayerIndex(b.tex.side);
  }

  function getOverlayLayer(blockId, faceDir) {
    const b = RVG.getBlock(blockId);
    if (!b || !b.overlaySide) return -1;
    // Side faces are 0 (+X), 1 (-X), 4 (+Z), 5 (-Z)
    if (faceDir !== 2 && faceDir !== 3) {
      return getLayerIndex(b.overlaySide);
    }
    return -1;
  }

  function buildTextureArray(gl) {
    generateAllTextures();
    const count = orderedNames.length;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texImage3D(
      gl.TEXTURE_2D_ARRAY,
      0,
      gl.RGBA8,
      TILE_SIZE,
      TILE_SIZE,
      count,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null
    );

    for (let i = 0; i < count; i++) {
      const rgba = textures.get(orderedNames[i]);
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY,
        0,
        0, 0, i,
        TILE_SIZE, TILE_SIZE, 1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        rgba
      );
    }

    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    return tex;
  }

  // Generate crisp 32x32 UI icons using the 8x8 pixel buffers
  function tileToCanvas(texName, tintRgb, overlayName) {
    const c = document.createElement('canvas');
    c.width = 8;
    c.height = 8;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(8, 8);
    const src = textures.get(texName) || textures.get('stone');
    const ov = overlayName ? textures.get(overlayName) : null;

    for (let i = 0; i < 64; i++) {
      const p = i * 4;
      let r = src[p];
      let g = src[p + 1];
      let b = src[p + 2];
      let a = src[p + 3];

      if (tintRgb && !ov) {
        r = (r * tintRgb[0]) / 255;
        g = (g * tintRgb[1]) / 255;
        b = (b * tintRgb[2]) / 255;
      }

      if (ov && ov[p + 3] > 0) {
        const oa = ov[p + 3] / 255;
        const tr = tintRgb ? (ov[p] * tintRgb[0]) / 255 : ov[p];
        const tg = tintRgb ? (ov[p + 1] * tintRgb[1]) / 255 : ov[p + 1];
        const tb = tintRgb ? (ov[p + 2] * tintRgb[2]) / 255 : ov[p + 2];
        r = r * (1 - oa) + tr * oa;
        g = g * (1 - oa) + tg * oa;
        b = b * (1 - oa) + tb * oa;
        a = Math.max(a, ov[p + 3]);
      }

      img.data[p] = r;
      img.data[p + 1] = g;
      img.data[p + 2] = b;
      img.data[p + 3] = a;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  function getBlockIcon(blockId) {
    generateAllTextures();
    if (iconCache.has(blockId)) return iconCache.get(blockId);

    const b = RVG.getBlock(blockId);
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    const topName = typeof b.tex === 'string' ? b.tex : (b.tex?.top || 'stone');
    const sideName = typeof b.tex === 'string' ? b.tex : (b.tex?.side || 'stone');

    let tint = null;
    if (b.tint === 'grass') tint = RVG.BIOMES[0].grassColor;
    else if (b.tint === 'foliage') tint = RVG.BIOMES[0].foliageColor;
    else if (b.tint === 'water') tint = RVG.BIOMES[0].waterColor;

    const topC = tileToCanvas(topName, tint, null);
    const sideC = tileToCanvas(sideName, b.overlaySide ? tint : (b.tint !== 'none' ? tint : null), b.overlaySide);

    if (b.shape === 'cross') {
      ctx.drawImage(sideC, 4, 2, 24, 28);
    } else if (b.shape === 'slab') {
      // Half-height front/top isometric slab look
      ctx.drawImage(topC, 4, 12, 24, 8);
      ctx.filter = 'brightness(0.84)';
      ctx.drawImage(sideC, 0, 4, 8, 4, 4, 20, 24, 10);
      ctx.filter = 'none';
    } else if (b.shape === 'stair') {
      // Clear 2-step stair silhouette
      ctx.filter = 'brightness(0.95)';
      ctx.drawImage(sideC, 0, 4, 8, 4, 4, 18, 24, 11); // bottom step
      ctx.drawImage(sideC, 0, 0, 4, 4, 16, 6, 12, 12); // top step
      ctx.filter = 'brightness(1.08)';
      ctx.drawImage(topC, 0, 0, 4, 4, 4, 13, 12, 5);
      ctx.drawImage(topC, 0, 0, 4, 4, 16, 3, 12, 4);
      ctx.filter = 'none';
    } else {
      // Full block (crisp shaded cube preview)
      ctx.drawImage(topC, 5, 2, 22, 8);
      ctx.filter = 'brightness(0.86)';
      ctx.drawImage(sideC, 5, 10, 22, 20);
      ctx.filter = 'none';
    }

    const url = canvas.toDataURL();
    iconCache.set(blockId, url);
    return url;
  }

  RVG.Textures = {
    TILE_SIZE,
    generateAllTextures,
    buildTextureArray,
    getLayerIndex,
    getFaceTexLayer,
    getOverlayLayer,
    getBlockIcon,
  };
})();
