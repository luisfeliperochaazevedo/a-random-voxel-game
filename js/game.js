(function () {
  window.RVG = window.RVG || {};

  const canvas = document.getElementById('game-canvas');
  const settings = RVG.Storage.loadSettings();
  RVG.setLang(settings.language);
  RVG.Audio.setVolume(settings.volume);

  const renderer = new RVG.Renderer(canvas);
  renderer.resize(settings.pixelRatio);

  let activeWorld = null;
  let activePlayer = null;
  let menuWorld = null;
  let menuCamAngle = 0;

  const particles = [];
  let autoSaveTimer = 0;
  let timeSec = 0;
  let lastFrame = performance.now();

  let fpsFrames = 0;
  let fpsTimer = 0;
  let currentFps = 60;

  // Input state
  const keys = new Set();
  let mouseLeft = false;
  let mouseRight = false;
  let pointerLocked = false;
  let lastSpaceTap = 0;
  let prevTarget = null;

  const mobile = new RVG.MobileControls({
    onToggleFlight: () => {
      if (activePlayer && activePlayer.mode === 'creative') {
        activePlayer.toggleFlight();
        RVG.Audio.playClick();
      }
    },
  });

  function spawnParticles(x, y, z, blockId, count = 8) {
    for (let i = 0; i < count; i++) {
      if (particles.length >= 96) particles.shift();
      particles.push({
        x: x + (Math.random() - 0.5) * 0.5,
        y: y + (Math.random() - 0.5) * 0.5,
        z: z + (Math.random() - 0.5) * 0.5,
        vx: (Math.random() - 0.5) * 4.5,
        vy: 1.5 + Math.random() * 3.5,
        vz: (Math.random() - 0.5) * 4.5,
        size: 0.14 + Math.random() * 0.12,
        life: 0.35 + Math.random() * 0.3,
        blockId,
      });
    }
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.vy -= 18 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }
  }

  // ==================== MENU PANORAMA ====================
  function initMenuPanorama() {
    if (menuWorld) return;
    menuWorld = new RVG.World({
      id: '__menu__',
      name: 'Menu',
      seed: 'voxel-panorama-42',
      worldType: 'normal',
      timeOfDay: 0.20,
    }, new Map());
    menuWorld.preloadArea(0, 0, 3, renderer, settings.ao);
  }

  function disposeMenuPanorama() {
    if (!menuWorld) return;
    menuWorld.disposeAllMeshes(renderer);
    menuWorld = null;
  }

  // ==================== WORLD LIFECYCLE ====================
  async function startWorld(meta) {
    disposeMenuPanorama();
    if (activeWorld) {
      activeWorld.disposeAllMeshes(renderer);
    }

    const savedChunks = await RVG.Storage.loadAllWorldChunks(meta.id);
    activeWorld = new RVG.World(meta, savedChunks);

    let playerPos = meta.player;
    if (!playerPos || typeof playerPos.x !== 'number') {
      const sp = activeWorld.getSpawnPoint();
      playerPos = {
        x: sp.x,
        y: sp.y,
        z: sp.z,
        yaw: 0,
        pitch: -0.15,
        flying: meta.mode === 'creative',
      };
    }

    activePlayer = new RVG.Player(playerPos, meta.mode || 'creative');
    activeWorld.preloadArea(activePlayer.x, activePlayer.z, Math.min(4, settings.renderDistance), renderer, settings.ao);

    particles.length = 0;
    autoSaveTimer = 0;
    keys.clear();
    mouseLeft = false;
    mouseRight = false;

    RVG.UI.refreshHotbar(activePlayer);
    RVG.UI.setScreen('playing');
    mobile.updateVisibility(settings.mobileMode, true);
    requestLockIfDesktop();
  }

  async function saveWorld(silent = false) {
    if (!activeWorld || !activePlayer) return;
    const meta = Object.assign({}, activeWorld.meta, {
      updatedAt: Date.now(),
      timeOfDay: activeWorld.timeOfDay,
      mode: activePlayer.mode,
      player: activePlayer.serialize(),
    });
    activeWorld.meta = meta;
    await RVG.Storage.saveWorldMeta(meta);

    const chunkEntries = activeWorld.collectModifiedChunksForSave();
    if (chunkEntries.length > 0) {
      await RVG.Storage.saveChunksBatch(meta.id, chunkEntries);
    }
    if (!silent) {
      RVG.UI.showToast(RVG.t('hud.saved'));
    }
  }

  async function createAndStartWorld(opts) {
    const id = 'w_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    const meta = {
      id,
      name: opts.name,
      seed: opts.seed,
      mode: opts.mode || 'creative',
      worldType: opts.worldType || 'normal',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      timeOfDay: 0.22,
      player: null,
    };
    await RVG.Storage.saveWorldMeta(meta);
    await startWorld(meta);
  }

  async function quickPlay() {
    const worlds = await RVG.Storage.listWorlds();
    if (worlds.length > 0) {
      await startWorld(worlds[0]);
    } else {
      await createAndStartWorld({
        name: RVG.getLang() === 'en' ? 'My Voxel World' : 'Meu Mundo Voxel',
        seed: String(Math.floor(Math.random() * 999999)),
        mode: 'creative',
        worldType: 'normal',
      });
    }
  }

  async function saveAndQuitToMenu() {
    await saveWorld(true);
    if (document.pointerLockElement === canvas) {
      document.exitPointerLock();
    }
    if (activeWorld) {
      activeWorld.disposeAllMeshes(renderer);
      activeWorld = null;
    }
    activePlayer = null;
    mobile.updateVisibility(settings.mobileMode, false);
    initMenuPanorama();
    RVG.UI.setScreen('menu');
  }

  function requestLockIfDesktop() {
    if (mobile.enabled) return;
    if (canvas.requestPointerLock && document.pointerLockElement !== canvas) {
      try {
        const res = canvas.requestPointerLock();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {
        // Fallback mouse drag still works
      }
    }
  }

  function pauseGame() {
    if (RVG.UI.getScreen() !== 'playing') return;
    keys.clear();
    mouseLeft = false;
    mouseRight = false;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    RVG.UI.setScreen('pause');
    mobile.updateVisibility(settings.mobileMode, false);
  }

  function resumeGame() {
    if (!activePlayer) return;
    RVG.UI.setScreen('playing');
    mobile.updateVisibility(settings.mobileMode, true);
    requestLockIfDesktop();
  }

  function openInventory() {
    if (!activePlayer) return;
    keys.clear();
    mouseLeft = false;
    mouseRight = false;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    RVG.UI.renderCreativeInventory(activePlayer);
    RVG.UI.setScreen('inventory');
    mobile.updateVisibility(settings.mobileMode, false);
  }

  function closeInventory() {
    if (!activePlayer) return;
    RVG.UI.refreshHotbar(activePlayer);
    RVG.UI.setScreen('playing');
    mobile.updateVisibility(settings.mobileMode, true);
    requestLockIfDesktop();
  }

  // ==================== INPUT LISTENERS ====================
  window.addEventListener('resize', () => {
    renderer.resize(settings.pixelRatio);
  });

  document.addEventListener('pointerlockchange', () => {
    pointerLocked = document.pointerLockElement === canvas;
  });

  canvas.addEventListener('click', () => {
    if (RVG.UI.getScreen() === 'playing' && !mobile.enabled) {
      requestLockIfDesktop();
    }
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  let draggingFallback = false;
  canvas.addEventListener('mousedown', (e) => {
    if (RVG.UI.getScreen() !== 'playing' || mobile.enabled) return;
    if (!pointerLocked) {
      requestLockIfDesktop();
      if (e.button === 0) draggingFallback = true;
    }
    if (e.button === 0) mouseLeft = true;
    else if (e.button === 2) mouseRight = true;
    else if (e.button === 1 && activePlayer && prevTarget) {
      e.preventDefault();
      if (activePlayer.pickBlock(prevTarget)) {
        RVG.UI.refreshHotbar(activePlayer);
      }
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) {
      mouseLeft = false;
      draggingFallback = false;
    } else if (e.button === 2) {
      mouseRight = false;
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (RVG.UI.getScreen() !== 'playing' || !activePlayer) return;
    if (!pointerLocked && !draggingFallback) return;

    const sens = 0.0022 * settings.sensitivity;
    const invY = settings.invertY ? -1 : 1;
    activePlayer.yaw -= e.movementX * sens;
    activePlayer.pitch = Math.max(-1.55, Math.min(1.55, activePlayer.pitch - e.movementY * sens * invY));
  });

  window.addEventListener('wheel', (e) => {
    if (RVG.UI.getScreen() !== 'playing' || !activePlayer) return;
    const dir = e.deltaY > 0 ? 1 : -1;
    activePlayer.selectedSlot = (activePlayer.selectedSlot + dir + 9) % 9;
    RVG.UI.refreshHotbar(activePlayer);
  }, { passive: true });

  window.addEventListener('keydown', (e) => {
    const code = e.code;

    // Ignore hotkeys when typing in inputs
    if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'SELECT')) {
      return;
    }

    if (code === 'F3') {
      e.preventDefault();
      RVG.UI.toggleDebugExpanded();
      return;
    }

    const scr = RVG.UI.getScreen();
    if (code === 'Escape' || code === 'KeyP') {
      if (scr === 'playing') { pauseGame(); return; }
      if (scr === 'pause') { resumeGame(); return; }
      if (scr === 'inventory') { closeInventory(); return; }
    }

    if (code === 'KeyE') {
      if (scr === 'playing') { openInventory(); return; }
      if (scr === 'inventory') { closeInventory(); return; }
    }

    if (scr !== 'playing' || !activePlayer) return;

    if (!e.repeat && code === 'Space') {
      const now = performance.now();
      if (now - lastSpaceTap < 280 && activePlayer.mode === 'creative') {
        activePlayer.toggleFlight();
        lastSpaceTap = 0;
      } else {
        lastSpaceTap = now;
      }
    }

    if (!e.repeat && code === 'KeyF' && activePlayer.mode === 'creative') {
      activePlayer.toggleFlight();
    }

    if (!e.repeat && code === 'KeyQ' && prevTarget) {
      if (activePlayer.pickBlock(prevTarget)) {
        RVG.UI.refreshHotbar(activePlayer);
      }
    }

    if (code.startsWith('Digit')) {
      const n = Number(code.slice(5));
      if (n >= 1 && n <= 9) {
        activePlayer.selectedSlot = n - 1;
        RVG.UI.refreshHotbar(activePlayer);
      }
    }

    keys.add(code);
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('blur', () => {
    keys.clear();
    mouseLeft = false;
    mouseRight = false;
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && activeWorld && activePlayer) {
      saveWorld(true);
    }
  });

  // ==================== UI INITIALIZATION ====================
  RVG.UI.syncSettingsUI(settings);
  RVG.UI.bindSettingsEvents(settings, (newSettings, rebuildMeshes) => {
    renderer.resize(newSettings.pixelRatio);
    if (rebuildMeshes && activeWorld) {
      activeWorld.invalidateAllMeshes();
    }
    const inGame = RVG.UI.getScreen() === 'playing';
    mobile.updateVisibility(newSettings.mobileMode, inGame);
  });

  RVG.UI.init({
    onQuickPlay: quickPlay,
    onPlayWorld: startWorld,
    onCreateWorld: createAndStartWorld,
    pauseGame,
    resumeGame,
    openInventory,
    closeInventory,
    getPlayer: () => activePlayer,
    saveNow: () => saveWorld(false),
    saveAndQuit: saveAndQuitToMenu,
    toggleMode: () => {
      if (!activePlayer) return;
      const next = activePlayer.mode === 'creative' ? 'survival' : 'creative';
      activePlayer.setMode(next);
      RVG.UI.showToast(next === 'creative' ? RVG.t('mode.creative') : RVG.t('mode.survival'));
    },
    cycleTime: () => {
      if (!activeWorld) return;
      const cur = activeWorld.timeOfDay;
      if (cur < 0.40) {
        activeWorld.timeOfDay = 0.48; // Sunset
        RVG.UI.showToast(RVG.t('hud.timeSunset'));
      } else if (cur < 0.65) {
        activeWorld.timeOfDay = 0.75; // Night
        RVG.UI.showToast(RVG.t('hud.timeNight'));
      } else {
        activeWorld.timeOfDay = 0.22; // Day
        RVG.UI.showToast(RVG.t('hud.timeDay'));
      }
    },
  });

  // ==================== MAIN GAME LOOP ====================
  function gatherPlayerInput() {
    let moveX = 0;
    let moveZ = 0;
    if (keys.has('KeyD') || keys.has('ArrowRight')) moveX += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) moveX -= 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) moveZ += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) moveZ -= 1;

    const jump = keys.has('Space') || mobile.jump;
    const down = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyC') || mobile.down;
    const sprint = keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('KeyR') || mobile.sprint;

    if (mobile.enabled) {
      moveX += mobile.moveX;
      moveZ += mobile.moveZ;
    }

    return { moveX, moveZ, jump, down, sprint };
  }

  function frame(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;
    timeSec += dt;

    fpsFrames++;
    fpsTimer += dt;
    if (fpsTimer >= 0.5) {
      currentFps = Math.round(fpsFrames / fpsTimer);
      fpsFrames = 0;
      fpsTimer = 0;
    }

    const scr = RVG.UI.getScreen();
    if (activeWorld && activePlayer) {
      if (settings.dayCycle) {
        activeWorld.timeOfDay = (activeWorld.timeOfDay + dt * 0.0022) % 1.0;
      }

      if (scr === 'playing') {
        // Apply mobile look delta
        if (mobile.enabled) {
          const d = mobile.consumeLookDelta();
          if (d.dx !== 0 || d.dy !== 0) {
            const sens = 0.0052 * settings.sensitivity;
            const invY = settings.invertY ? -1 : 1;
            activePlayer.yaw -= d.dx * sens;
            activePlayer.pitch = Math.max(-1.55, Math.min(1.55, activePlayer.pitch - d.dy * sens * invY));
          }
        }

        const input = gatherPlayerInput();
        activePlayer.update(dt, activeWorld, input);

        // Raycast & interactions
        prevTarget = activePlayer.raycastTarget(activeWorld);
        const wantBreak = mouseLeft || mobile.breaking;
        const wantPlace = mouseRight || mobile.placing;

        if (wantBreak) {
          activePlayer.tryBreak(dt, activeWorld, prevTarget, (x, y, z, id) => spawnParticles(x, y, z, id, 8));
        } else {
          activePlayer.breakProgress = 0;
          activePlayer.breakTargetKey = null;
        }

        if (wantPlace) {
          activePlayer.tryPlace(activeWorld, prevTarget);
        }
      } else {
        prevTarget = null;
      }

      // World simulation (sand/gravel falling + water cellular flow + chunk streaming)
      activeWorld.updateFallingBlocks(dt, (x, y, z, id, inWater) => {
        if (inWater) RVG.Audio.playSplash();
        else RVG.Audio.playBlock('sand', false);
        spawnParticles(x + 0.5, y + 0.2, z + 0.5, id, 4);
      });
      activeWorld.stepWaterSimulation(dt);
      activeWorld.updateChunksAround(activePlayer.x, activePlayer.z, settings.renderDistance, renderer, settings.ao);

      updateParticles(dt);

      const cam = activePlayer.getEyePos();
      renderer.render(activeWorld, cam, settings, timeSec, prevTarget, particles);
      RVG.UI.updateHUD(currentFps, activePlayer, activeWorld, renderer, settings, prevTarget, pointerLocked, mobile.enabled);

      // Periodic auto-save every 25s
      autoSaveTimer += dt;
      if (autoSaveTimer >= 25) {
        autoSaveTimer = 0;
        saveWorld(true);
      }
    } else if (menuWorld) {
      // Orbiting 3D menu backdrop
      menuCamAngle += dt * 0.09;
      const r = 24;
      const camX = Math.cos(menuCamAngle) * r;
      const camZ = Math.sin(menuCamAngle) * r;
      menuWorld.updateChunksAround(camX, camZ, 3, renderer, settings.ao);
      const cam = {
        x: camX,
        y: 68 + Math.sin(menuCamAngle * 2) * 4,
        z: camZ,
        yaw: -menuCamAngle - Math.PI * 0.5,
        pitch: -0.28,
        headInWater: false,
      };
      renderer.render(menuWorld, cam, settings, timeSec, null, null);
    }

    requestAnimationFrame(frame);
  }

  // Boot!
  initMenuPanorama();
  RVG.UI.setScreen('menu');
  requestAnimationFrame(frame);
})();
