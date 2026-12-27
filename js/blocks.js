(function () {
  window.RVG = window.RVG || {};

  const B = {
    AIR: 0,
    GRASS: 1,
    DIRT: 2,
    STONE: 3,
    COBBLESTONE: 4,
    SAND: 5,
    GRAVEL: 6,
    SANDSTONE: 7,
    SNOW_BLOCK: 8,
    ICE: 9,
    CLAY: 10,
    TERRACOTTA: 11,
    WATER: 12,
    OAK_LOG: 13,
    OAK_LEAVES: 14,
    PINE_LOG: 15,
    PINE_LEAVES: 16,
    JUNGLE_LOG: 17,
    JUNGLE_LEAVES: 18,
    CACTUS: 19,
    TALL_GRASS: 20,
    FLOWER_RED: 21,
    FLOWER_YELLOW: 22,

    COAL_ORE: 23,
    IRON_ORE: 24,
    GOLD_ORE: 25,
    DIAMOND_ORE: 26,
    OBSIDIAN: 27,
    BEDROCK: 28,

    OAK_PLANKS: 29,
    PINE_PLANKS: 30,
    JUNGLE_PLANKS: 31,
    BRICKS: 32,
    STONE_BRICKS: 33,
    GLASS: 34,
    GLOWSTONE: 35,
    LANTERN: 36,
    WOOL_WHITE: 37,
    WOOL_RED: 38,
    WOOL_BLUE: 39,
    WOOL_YELLOW: 40,
    WOOL_GREEN: 41,

    // Slabs
    OAK_SLAB: 42,
    PINE_SLAB: 43,
    COBBLESTONE_SLAB: 44,
    STONE_SLAB: 45,
    STONE_BRICK_SLAB: 46,
    BRICK_SLAB: 47,
    SANDSTONE_SLAB: 48,

    // Stairs
    OAK_STAIRS: 49,
    PINE_STAIRS: 50,
    COBBLESTONE_STAIRS: 51,
    STONE_BRICK_STAIRS: 52,
    BRICK_STAIRS: 53,
    SANDSTONE_STAIRS: 54,
  };

  const BLOCKS = [];

  function def(id, cfg) {
    BLOCKS[id] = Object.assign({
      id,
      key: '',
      pt: '',
      en: '',
      cat: 'building',
      shape: 'full', // 'air' | 'full' | 'slab' | 'stair' | 'cross'
      solid: true,
      opaque: true,
      translucent: false,
      cutout: false,
      liquid: false,
      gravity: false,
      unbreakable: false,
      hardness: 0.8,
      light: 0,
      sound: 'stone',
      tint: 'none', // 'none' | 'grass' | 'foliage' | 'water'
      tex: null, // { top, bottom, side } or string
      overlaySide: null,
      fullBlockId: 0,
      iconFlip: false,
    }, cfg);
  }

  def(B.AIR, {
    key: 'air', pt: 'Ar', en: 'Air', cat: 'hidden',
    shape: 'air', solid: false, opaque: false, tex: null,
  });

  def(B.GRASS, {
    key: 'grass', pt: 'Bloco de Grama', en: 'Grass Block', cat: 'natural',
    sound: 'grass', hardness: 0.6, tint: 'grass',
    tex: { top: 'grass_top', bottom: 'dirt', side: 'dirt' },
    overlaySide: 'grass_side_overlay',
  });

  def(B.DIRT, {
    key: 'dirt', pt: 'Terra', en: 'Dirt', cat: 'natural',
    sound: 'dirt', hardness: 0.5, tex: 'dirt',
  });

  def(B.STONE, {
    key: 'stone', pt: 'Pedra', en: 'Stone', cat: 'natural',
    sound: 'stone', hardness: 1.5, tex: 'stone',
  });

  def(B.COBBLESTONE, {
    key: 'cobblestone', pt: 'Pedregulho', en: 'Cobblestone', cat: 'building',
    sound: 'stone', hardness: 1.8, tex: 'cobblestone',
  });

  def(B.SAND, {
    key: 'sand', pt: 'Areia', en: 'Sand', cat: 'natural',
    sound: 'sand', hardness: 0.5, gravity: true, tex: 'sand',
  });

  def(B.GRAVEL, {
    key: 'gravel', pt: 'Cascalho', en: 'Gravel', cat: 'natural',
    sound: 'sand', hardness: 0.6, gravity: true, tex: 'gravel',
  });

  def(B.SANDSTONE, {
    key: 'sandstone', pt: 'Arenito', en: 'Sandstone', cat: 'natural',
    sound: 'stone', hardness: 1.1,
    tex: { top: 'sandstone_top', bottom: 'sandstone_top', side: 'sandstone_side' },
  });

  def(B.SNOW_BLOCK, {
    key: 'snow', pt: 'Bloco de Neve', en: 'Snow Block', cat: 'natural',
    sound: 'sand', hardness: 0.4, tex: 'snow',
  });

  def(B.ICE, {
    key: 'ice', pt: 'Gelo', en: 'Ice', cat: 'natural',
    sound: 'glass', hardness: 0.5, opaque: false, translucent: true, tex: 'ice',
  });

  def(B.CLAY, {
    key: 'clay', pt: 'Argila', en: 'Clay', cat: 'natural',
    sound: 'dirt', hardness: 0.6, tex: 'clay',
  });

  def(B.TERRACOTTA, {
    key: 'terracotta', pt: 'Terracota', en: 'Terracotta', cat: 'building',
    sound: 'stone', hardness: 1.2, tex: 'terracotta',
  });

  def(B.WATER, {
    key: 'water', pt: 'Água', en: 'Water', cat: 'natural',
    sound: 'water', hardness: 100, solid: false, opaque: false, translucent: true,
    liquid: true, tint: 'water', tex: 'water',
  });

  def(B.OAK_LOG, {
    key: 'oak_log', pt: 'Tronco de Carvalho', en: 'Oak Log', cat: 'natural',
    sound: 'wood', hardness: 1.2,
    tex: { top: 'oak_log_top', bottom: 'oak_log_top', side: 'oak_log_side' },
  });

  def(B.OAK_LEAVES, {
    key: 'oak_leaves', pt: 'Folhas de Carvalho', en: 'Oak Leaves', cat: 'natural',
    sound: 'grass', hardness: 0.25, opaque: false, cutout: true, tint: 'foliage',
    tex: 'leaves_oak',
  });

  def(B.PINE_LOG, {
    key: 'pine_log', pt: 'Tronco de Pinheiro', en: 'Pine Log', cat: 'natural',
    sound: 'wood', hardness: 1.2,
    tex: { top: 'pine_log_top', bottom: 'pine_log_top', side: 'pine_log_side' },
  });

  def(B.PINE_LEAVES, {
    key: 'pine_leaves', pt: 'Folhas de Pinheiro', en: 'Pine Leaves', cat: 'natural',
    sound: 'grass', hardness: 0.25, opaque: false, cutout: true, tint: 'foliage',
    tex: 'leaves_pine',
  });

  def(B.JUNGLE_LOG, {
    key: 'jungle_log', pt: 'Tronco da Selva', en: 'Jungle Log', cat: 'natural',
    sound: 'wood', hardness: 1.2,
    tex: { top: 'jungle_log_top', bottom: 'jungle_log_top', side: 'jungle_log_side' },
  });

  def(B.JUNGLE_LEAVES, {
    key: 'jungle_leaves', pt: 'Folhas da Selva', en: 'Jungle Leaves', cat: 'natural',
    sound: 'grass', hardness: 0.25, opaque: false, cutout: true, tint: 'foliage',
    tex: 'leaves_jungle',
  });

  def(B.CACTUS, {
    key: 'cactus', pt: 'Cacto', en: 'Cactus', cat: 'natural',
    sound: 'grass', hardness: 0.4,
    tex: { top: 'cactus_top', bottom: 'cactus_top', side: 'cactus_side' },
  });

  def(B.TALL_GRASS, {
    key: 'tall_grass', pt: 'Grama Alta', en: 'Tall Grass', cat: 'natural',
    shape: 'cross', solid: false, opaque: false, cutout: true,
    sound: 'grass', hardness: 0.1, tint: 'grass', tex: 'tall_grass',
  });

  def(B.FLOWER_RED, {
    key: 'flower_red', pt: 'Flor Vermelha', en: 'Red Flower', cat: 'natural',
    shape: 'cross', solid: false, opaque: false, cutout: true,
    sound: 'grass', hardness: 0.1, tex: 'flower_red',
  });

  def(B.FLOWER_YELLOW, {
    key: 'flower_yellow', pt: 'Flor Amarela', en: 'Yellow Flower', cat: 'natural',
    shape: 'cross', solid: false, opaque: false, cutout: true,
    sound: 'grass', hardness: 0.1, tex: 'flower_yellow',
  });

  // Ores
  def(B.COAL_ORE, {
    key: 'coal_ore', pt: 'Minério de Carvão', en: 'Coal Ore', cat: 'ores',
    sound: 'stone', hardness: 2.0, tex: 'coal_ore',
  });
  def(B.IRON_ORE, {
    key: 'iron_ore', pt: 'Minério de Ferro', en: 'Iron Ore', cat: 'ores',
    sound: 'stone', hardness: 2.2, tex: 'iron_ore',
  });
  def(B.GOLD_ORE, {
    key: 'gold_ore', pt: 'Minério de Ouro', en: 'Gold Ore', cat: 'ores',
    sound: 'stone', hardness: 2.5, tex: 'gold_ore',
  });
  def(B.DIAMOND_ORE, {
    key: 'diamond_ore', pt: 'Minério de Diamante', en: 'Diamond Ore', cat: 'ores',
    sound: 'stone', hardness: 3.0, tex: 'diamond_ore',
  });
  def(B.OBSIDIAN, {
    key: 'obsidian', pt: 'Obsidiana', en: 'Obsidian', cat: 'ores',
    sound: 'stone', hardness: 6.0, tex: 'obsidian',
  });
  def(B.BEDROCK, {
    key: 'bedrock', pt: 'Rocha Matriz', en: 'Bedrock', cat: 'ores',
    sound: 'stone', hardness: 999, unbreakable: true, tex: 'bedrock',
  });

  // Building blocks
  def(B.OAK_PLANKS, {
    key: 'oak_planks', pt: 'Tábuas de Carvalho', en: 'Oak Planks', cat: 'building',
    sound: 'wood', hardness: 1.0, tex: 'oak_planks',
  });
  def(B.PINE_PLANKS, {
    key: 'pine_planks', pt: 'Tábuas de Pinheiro', en: 'Pine Planks', cat: 'building',
    sound: 'wood', hardness: 1.0, tex: 'pine_planks',
  });
  def(B.JUNGLE_PLANKS, {
    key: 'jungle_planks', pt: 'Tábuas da Selva', en: 'Jungle Planks', cat: 'building',
    sound: 'wood', hardness: 1.0, tex: 'jungle_planks',
  });
  def(B.BRICKS, {
    key: 'bricks', pt: 'Tijolos', en: 'Bricks', cat: 'building',
    sound: 'stone', hardness: 1.6, tex: 'bricks',
  });
  def(B.STONE_BRICKS, {
    key: 'stone_bricks', pt: 'Tijolos de Pedra', en: 'Stone Bricks', cat: 'building',
    sound: 'stone', hardness: 1.6, tex: 'stone_bricks',
  });
  def(B.GLASS, {
    key: 'glass', pt: 'Vidro', en: 'Glass', cat: 'building',
    sound: 'glass', hardness: 0.35, opaque: false, translucent: true, tex: 'glass',
  });
  def(B.GLOWSTONE, {
    key: 'glowstone', pt: 'Pedra Luminosa', en: 'Glowstone', cat: 'building',
    sound: 'glass', hardness: 0.6, light: 15, tex: 'glowstone',
  });
  def(B.LANTERN, {
    key: 'lantern', pt: 'Lanterna', en: 'Lantern', cat: 'building',
    sound: 'wood', hardness: 0.8, light: 14,
    tex: { top: 'lantern_top', bottom: 'lantern_top', side: 'lantern_side' },
  });

  def(B.WOOL_WHITE, {
    key: 'wool_white', pt: 'Lã Branca', en: 'White Wool', cat: 'building',
    sound: 'dirt', hardness: 0.5, tex: 'wool_white',
  });
  def(B.WOOL_RED, {
    key: 'wool_red', pt: 'Lã Vermelha', en: 'Red Wool', cat: 'building',
    sound: 'dirt', hardness: 0.5, tex: 'wool_red',
  });
  def(B.WOOL_BLUE, {
    key: 'wool_blue', pt: 'Lã Azul', en: 'Blue Wool', cat: 'building',
    sound: 'dirt', hardness: 0.5, tex: 'wool_blue',
  });
  def(B.WOOL_YELLOW, {
    key: 'wool_yellow', pt: 'Lã Amarela', en: 'Yellow Wool', cat: 'building',
    sound: 'dirt', hardness: 0.5, tex: 'wool_yellow',
  });
  def(B.WOOL_GREEN, {
    key: 'wool_green', pt: 'Lã Verde', en: 'Green Wool', cat: 'building',
    sound: 'dirt', hardness: 0.5, tex: 'wool_green',
  });

  // Slabs
  def(B.OAK_SLAB, {
    key: 'oak_slab', pt: 'Laje de Carvalho', en: 'Oak Slab', cat: 'slabs',
    shape: 'slab', opaque: false, sound: 'wood', hardness: 1.0,
    tex: 'oak_planks', fullBlockId: B.OAK_PLANKS,
  });
  def(B.PINE_SLAB, {
    key: 'pine_slab', pt: 'Laje de Pinheiro', en: 'Pine Slab', cat: 'slabs',
    shape: 'slab', opaque: false, sound: 'wood', hardness: 1.0,
    tex: 'pine_planks', fullBlockId: B.PINE_PLANKS,
  });
  def(B.COBBLESTONE_SLAB, {
    key: 'cobblestone_slab', pt: 'Laje de Pedregulho', en: 'Cobblestone Slab', cat: 'slabs',
    shape: 'slab', opaque: false, sound: 'stone', hardness: 1.5,
    tex: 'cobblestone', fullBlockId: B.COBBLESTONE,
  });
  def(B.STONE_SLAB, {
    key: 'stone_slab', pt: 'Laje de Pedra', en: 'Stone Slab', cat: 'slabs',
    shape: 'slab', opaque: false, sound: 'stone', hardness: 1.4,
    tex: 'stone', fullBlockId: B.STONE,
  });
  def(B.STONE_BRICK_SLAB, {
    key: 'stone_brick_slab', pt: 'Laje de Tijolo de Pedra', en: 'Stone Brick Slab', cat: 'slabs',
    shape: 'slab', opaque: false, sound: 'stone', hardness: 1.5,
    tex: 'stone_bricks', fullBlockId: B.STONE_BRICKS,
  });
  def(B.BRICK_SLAB, {
    key: 'brick_slab', pt: 'Laje de Tijolos', en: 'Brick Slab', cat: 'slabs',
    shape: 'slab', opaque: false, sound: 'stone', hardness: 1.5,
    tex: 'bricks', fullBlockId: B.BRICKS,
  });
  def(B.SANDSTONE_SLAB, {
    key: 'sandstone_slab', pt: 'Laje de Arenito', en: 'Sandstone Slab', cat: 'slabs',
    shape: 'slab', opaque: false, sound: 'stone', hardness: 1.1,
    tex: { top: 'sandstone_top', bottom: 'sandstone_top', side: 'sandstone_side' },
    fullBlockId: B.SANDSTONE,
  });

  // Stairs
  def(B.OAK_STAIRS, {
    key: 'oak_stairs', pt: 'Escada de Carvalho', en: 'Oak Stairs', cat: 'stairs',
    shape: 'stair', opaque: false, sound: 'wood', hardness: 1.0, tex: 'oak_planks',
  });
  def(B.PINE_STAIRS, {
    key: 'pine_stairs', pt: 'Escada de Pinheiro', en: 'Pine Stairs', cat: 'stairs',
    shape: 'stair', opaque: false, sound: 'wood', hardness: 1.0, tex: 'pine_planks',
  });
  def(B.COBBLESTONE_STAIRS, {
    key: 'cobblestone_stairs', pt: 'Escada de Pedregulho', en: 'Cobblestone Stairs', cat: 'stairs',
    shape: 'stair', opaque: false, sound: 'stone', hardness: 1.6, tex: 'cobblestone',
  });
  def(B.STONE_BRICK_STAIRS, {
    key: 'stone_brick_stairs', pt: 'Escada de Tijolo de Pedra', en: 'Stone Brick Stairs', cat: 'stairs',
    shape: 'stair', opaque: false, sound: 'stone', hardness: 1.6, tex: 'stone_bricks',
  });
  def(B.BRICK_STAIRS, {
    key: 'brick_stairs', pt: 'Escada de Tijolos', en: 'Brick Stairs', cat: 'stairs',
    shape: 'stair', opaque: false, sound: 'stone', hardness: 1.6, tex: 'bricks',
  });
  def(B.SANDSTONE_STAIRS, {
    key: 'sandstone_stairs', pt: 'Escada de Arenito', en: 'Sandstone Stairs', cat: 'stairs',
    shape: 'stair', opaque: false, sound: 'stone', hardness: 1.2,
    tex: { top: 'sandstone_top', bottom: 'sandstone_top', side: 'sandstone_side' },
  });

  const DEFAULT_HOTBAR = [
    B.GRASS,
    B.OAK_PLANKS,
    B.STONE_BRICKS,
    B.OAK_STAIRS,
    B.STONE_BRICK_SLAB,
    B.GLASS,
    B.GLOWSTONE,
    B.SAND,
    B.WATER,
  ];

  // 4 Biomes: Plains (0), Desert (1), Snowy Taiga (2), Tropical Jungle (3)
  const BIOMES = [
    {
      id: 0,
      grassColor: [110, 204, 78],
      foliageColor: [84, 182, 58],
      waterColor: [52, 145, 224],
      skyTint: [116, 186, 255],
    },
    {
      id: 1,
      grassColor: [192, 182, 86],
      foliageColor: [158, 166, 68],
      waterColor: [64, 175, 205],
      skyTint: [148, 202, 255],
    },
    {
      id: 2,
      grassColor: [88, 158, 122],
      foliageColor: [64, 128, 96],
      waterColor: [68, 134, 210],
      skyTint: [158, 198, 240],
    },
    {
      id: 3,
      grassColor: [64, 196, 62],
      foliageColor: [44, 176, 48],
      waterColor: [44, 182, 206],
      skyTint: [110, 196, 248],
    },
  ];

  function getBlock(id) {
    return BLOCKS[id] || BLOCKS[0];
  }

  function getBlockName(id) {
    const b = getBlock(id);
    const lang = RVG.getLang ? RVG.getLang() : 'pt';
    return lang === 'en' ? b.en : b.pt;
  }

  function getCreativeList() {
    return BLOCKS.filter((b) => b && b.id > 0 && b.cat !== 'hidden');
  }

  RVG.BlockId = B;
  RVG.BLOCKS = BLOCKS;
  RVG.BIOMES = BIOMES;
  RVG.DEFAULT_HOTBAR = DEFAULT_HOTBAR;
  RVG.getBlock = getBlock;
  RVG.getBlockName = getBlockName;
  RVG.getCreativeList = getCreativeList;
})();
