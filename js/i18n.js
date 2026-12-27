(function () {
  window.RVG = window.RVG || {};

  const STRINGS = {
    pt: {
      'menu.badge': 'SANDBOX VOXEL 8×8',
      'menu.subtitle': 'Explore 4 biomas, construa com escadas, lajes e física real direto no navegador.',
      'menu.quickPlay': 'Jogar Agora',
      'menu.worlds': 'Meus Mundos',
      'menu.settings': 'Configurações',
      'menu.controls': 'Controles',
      'menu.credits': 'Créditos',
      'menu.footer': 'Salvamento local automático • WebGL2 • Texturas 8×8',

      'credits.title': 'Créditos e Agradecimentos',
      'credits.audioTitle': 'Efeitos Sonoros (Áudio)',
      'credits.audioKenney': 'Agradecimento especial a Kenney (kenney.nl) pelos pacotes gratuitos de efeitos sonoros Impact Sounds e Interface Sounds (licença CC0 — Domínio Público).',
      'credits.audioFallback': 'Efeitos complementares de água e reserva procedural gerados via Web Audio API.',
      'credits.engineTitle': 'Desenvolvimento',
      'credits.engineDesc': 'A Random Voxel game — Motor voxel customizado em WebGL2 com texturas 8×8, física de água/areia/cascalho, 4 biomas, escadas, lajes e salvamento local via IndexedDB.',

      'worlds.title': 'Mundos Salvos',
      'worlds.import': 'Importar JSON',
      'worlds.create': 'Novo Mundo',
      'worlds.empty': 'Nenhum mundo salvo ainda. Clique em "+ Novo Mundo" para começar!',
      'worlds.play': 'Jogar',
      'worlds.export': 'Exportar',
      'worlds.delete': 'Excluir',
      'worlds.confirmDelete': 'Excluir o mundo "{name}" permanentemente?',
      'worlds.seed': 'Seed',
      'worlds.chunks': 'chunks modificados',
      'worlds.imported': 'Mundo "{name}" importado!',
      'worlds.importError': 'Arquivo de mundo inválido.',

      'create.title': 'Criar Novo Mundo',
      'create.name': 'Nome do Mundo',
      'create.seed': 'Semente (Seed)',
      'create.mode': 'Modo de Jogo',
      'create.terrain': 'Tipo de Terreno',
      'create.submit': 'Criar e Jogar',

      'mode.creative': 'Criativo (Voo + Blocos Infinitos)',
      'mode.survival': 'Sobrevivência',
      'mode.creativeShort': 'Criativo',
      'mode.survivalShort': 'Sobrevivência',
      'terrain.normal': '4 Biomas (Infinito)',
      'terrain.flat': 'Plano (Construção)',

      'settings.title': 'Configurações',
      'settings.graphics': 'Gráficos e Desempenho',
      'settings.renderDist': 'Distância de Renderização',
      'settings.fov': 'Campo de Visão (FOV)',
      'settings.pixelRatio': 'Escala de Resolução',
      'settings.ao': 'Oclusão Ambiental Suave (AO)',
      'settings.clouds': 'Nuvens 3D',
      'settings.dayCycle': 'Ciclo Dia/Noite',
      'settings.showFps': 'Mostrar FPS e Debug',
      'settings.controls': 'Controles e Áudio',
      'settings.sensitivity': 'Sensibilidade da Câmera',
      'settings.invertY': 'Inverter Eixo Y',
      'settings.mobileControls': 'Controles para Celular',
      'settings.volume': 'Volume do Áudio',
      'settings.language': 'Idioma / Language',
      'settings.reset': 'Restaurar Padrões',

      'mobile.auto': 'Automático',
      'mobile.on': 'Sempre Mostrar',
      'mobile.off': 'Ocultar',

      'controls.title': 'Controles e Guia',
      'controls.desktop': 'Computador (Teclado e Mouse)',
      'controls.move': 'Mover',
      'controls.jump': 'Pular / Subir (2x = Voar no Criativo)',
      'controls.crouch': 'Agachar / Descer Voando',
      'controls.sprint': 'Correr',
      'controls.break': 'Quebrar Bloco',
      'controls.place': 'Colocar Bloco / Laje / Escada',
      'controls.pick': 'Copiar Bloco Mirado',
      'controls.hotbar': 'Selecionar Slot',
      'controls.inv': 'Abrir Inventário de Blocos',
      'controls.debug': 'Alternar Info Debug / Bioma',
      'controls.pause': 'Pausar / Menu',
      'controls.mobileTitle': 'Celular / Touch',
      'controls.mStick': 'Analógico Esquerdo: Mover (arraste para a borda para correr)',
      'controls.mLook': 'Deslizar na Tela: Girar Câmera',
      'controls.mActions': 'Botões Quebrar / Colocar: Interagir com o bloco mirado',
      'controls.mJump': 'Pular (2x toque rápido ativa/desativa Voo)',
      'controls.mDown': 'Agachar / Descer Voando',
      'controls.tipsTitle': 'Dicas de Construção',
      'controls.tips': 'Mire na metade superior da lateral de um bloco para colocar lajes superiores ou escadas invertidas. Empilhe duas lajes iguais para formar um bloco inteiro!',

      'hud.clickToPlay': 'Clique na tela para travar o mouse e jogar',
      'hud.flying': 'Voando',
      'hud.saved': 'Mundo salvo localmente!',
      'hud.timeDay': 'Horário: Dia',
      'hud.timeSunset': 'Horário: Pôr do Sol',
      'hud.timeNight': 'Horário: Noite',

      'inv.title': 'Inventário Criativo',
      'inv.search': 'Buscar bloco...',
      'inv.hint': 'Clique em um bloco para colocar no slot selecionado da hotbar (ou clique em um slot abaixo):',
      'inv.cat.all': 'Todos',
      'inv.cat.natural': 'Naturais',
      'inv.cat.ores': 'Minérios',
      'inv.cat.building': 'Construção',
      'inv.cat.slabs': 'Lajes',
      'inv.cat.stairs': 'Escadas',

      'pause.title': 'Jogo Pausado',
      'pause.resume': 'Continuar Jogando',
      'pause.toggleMode': 'Alternar Criativo / Sobrevivência',
      'pause.toggleTime': 'Alternar Dia / Noite',
      'pause.save': 'Salvar Mundo Agora',
      'pause.quit': 'Salvar e Voltar ao Menu',

      'common.back': 'Voltar',
      'common.cancel': 'Cancelar',
      'common.done': 'Concluir',

      'biome.0': 'Planície Verdejante',
      'biome.1': 'Deserto Dourado',
      'biome.2': 'Taiga Nevada',
      'biome.3': 'Selva Tropical',
    },
    en: {
      'menu.badge': '8×8 VOXEL SANDBOX',
      'menu.subtitle': 'Explore 4 biomes, build with stairs, slabs and real physics right in your browser.',
      'menu.quickPlay': 'Play Now',
      'menu.worlds': 'My Worlds',
      'menu.settings': 'Settings',
      'menu.controls': 'Controls',
      'menu.credits': 'Credits',
      'menu.footer': 'Auto local save • WebGL2 • 8×8 Textures',

      'credits.title': 'Credits & Acknowledgements',
      'credits.audioTitle': 'Sound Effects (Audio)',
      'credits.audioKenney': 'Special thanks to Kenney (kenney.nl) for the free Impact Sounds and Interface Sounds audio packs (CC0 license — Public Domain).',
      'credits.audioFallback': 'Additional water effects and procedural fallback synthesized via Web Audio API.',
      'credits.engineTitle': 'Development',
      'credits.engineDesc': 'A Random Voxel game — Custom WebGL2 voxel engine with 8×8 textures, water/sand/gravel physics, 4 biomes, stairs, slabs, and local IndexedDB saving.',

      'worlds.title': 'Saved Worlds',
      'worlds.import': 'Import JSON',
      'worlds.create': 'New World',
      'worlds.empty': 'No saved worlds yet. Click "+ New World" to begin!',
      'worlds.play': 'Play',
      'worlds.export': 'Export',
      'worlds.delete': 'Delete',
      'worlds.confirmDelete': 'Permanently delete world "{name}"?',
      'worlds.seed': 'Seed',
      'worlds.chunks': 'modified chunks',
      'worlds.imported': 'World "{name}" imported!',
      'worlds.importError': 'Invalid world file.',

      'create.title': 'Create New World',
      'create.name': 'World Name',
      'create.seed': 'Seed',
      'create.mode': 'Game Mode',
      'create.terrain': 'Terrain Type',
      'create.submit': 'Create & Play',

      'mode.creative': 'Creative (Flight + Unlimited Blocks)',
      'mode.survival': 'Survival',
      'mode.creativeShort': 'Creative',
      'mode.survivalShort': 'Survival',
      'terrain.normal': '4 Biomes (Infinite)',
      'terrain.flat': 'Flat (Building)',

      'settings.title': 'Settings',
      'settings.graphics': 'Graphics & Performance',
      'settings.renderDist': 'Render Distance',
      'settings.fov': 'Field of View (FOV)',
      'settings.pixelRatio': 'Resolution Scale',
      'settings.ao': 'Smooth Ambient Occlusion (AO)',
      'settings.clouds': '3D Clouds',
      'settings.dayCycle': 'Day/Night Cycle',
      'settings.showFps': 'Show FPS & Debug',
      'settings.controls': 'Controls & Audio',
      'settings.sensitivity': 'Camera Sensitivity',
      'settings.invertY': 'Invert Y Axis',
      'settings.mobileControls': 'Mobile Controls',
      'settings.volume': 'Audio Volume',
      'settings.language': 'Language / Idioma',
      'settings.reset': 'Reset Defaults',

      'mobile.auto': 'Automatic',
      'mobile.on': 'Always Show',
      'mobile.off': 'Hide',

      'controls.title': 'Controls & Guide',
      'controls.desktop': 'Desktop (Keyboard & Mouse)',
      'controls.move': 'Move',
      'controls.jump': 'Jump / Ascend (2x = Toggle Flight)',
      'controls.crouch': 'Crouch / Descend',
      'controls.sprint': 'Sprint',
      'controls.break': 'Break Block',
      'controls.place': 'Place Block / Slab / Stair',
      'controls.pick': 'Pick Targeted Block',
      'controls.hotbar': 'Select Slot',
      'controls.inv': 'Open Block Inventory',
      'controls.debug': 'Toggle Debug / Biome Info',
      'controls.pause': 'Pause / Menu',
      'controls.mobileTitle': 'Mobile / Touch',
      'controls.mStick': 'Left Stick: Move (push to outer edge to sprint)',
      'controls.mLook': 'Swipe Screen: Look Around',
      'controls.mActions': 'Break / Place Buttons: Interact with targeted block',
      'controls.mJump': 'Jump (double-tap toggles Flight)',
      'controls.mDown': 'Crouch / Descend while flying',
      'controls.tipsTitle': 'Building Tips',
      'controls.tips': 'Aim at the upper half of a side face to place top slabs or upside-down stairs. Stack two matching slabs to merge into a full block!',

      'hud.clickToPlay': 'Click screen to lock pointer and play',
      'hud.flying': 'Flying',
      'hud.saved': 'World saved locally!',
      'hud.timeDay': 'Time: Day',
      'hud.timeSunset': 'Time: Sunset',
      'hud.timeNight': 'Time: Night',

      'inv.title': 'Creative Inventory',
      'inv.search': 'Search block...',
      'inv.hint': 'Click a block to place it in the selected hotbar slot (or click a slot below):',
      'inv.cat.all': 'All',
      'inv.cat.natural': 'Natural',
      'inv.cat.ores': 'Ores',
      'inv.cat.building': 'Building',
      'inv.cat.slabs': 'Slabs',
      'inv.cat.stairs': 'Stairs',

      'pause.title': 'Game Paused',
      'pause.resume': 'Resume Game',
      'pause.toggleMode': 'Switch Creative / Survival',
      'pause.toggleTime': 'Switch Day / Night',
      'pause.save': 'Save World Now',
      'pause.quit': 'Save & Exit to Menu',

      'common.back': 'Back',
      'common.cancel': 'Cancel',
      'common.done': 'Done',

      'biome.0': 'Verdant Plains',
      'biome.1': 'Golden Desert',
      'biome.2': 'Snowy Taiga',
      'biome.3': 'Tropical Jungle',
    }
  };

  let currentLang = 'pt';

  RVG.setLang = function (lang) {
    currentLang = STRINGS[lang] ? lang : 'pt';
    document.documentElement.lang = currentLang === 'pt' ? 'pt-BR' : 'en';
    RVG.applyI18n();
  };

  RVG.getLang = function () {
    return currentLang;
  };

  RVG.t = function (key, vars) {
    const dict = STRINGS[currentLang] || STRINGS.pt;
    let str = dict[key] || STRINGS.pt[key] || key;
    if (vars) {
      for (const k of Object.keys(vars)) {
        str = str.replaceAll(`{${k}}`, String(vars[k]));
      }
    }
    return str;
  };

  RVG.applyI18n = function () {
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = RVG.t(el.getAttribute('data-i18n'));
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      el.setAttribute('placeholder', RVG.t(el.getAttribute('data-i18n-placeholder')));
    });
  };
})();
