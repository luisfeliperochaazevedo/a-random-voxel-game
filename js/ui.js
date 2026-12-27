(function () {
  window.RVG = window.RVG || {};

  const SCREENS = {
    menu: document.getElementById('screen-menu'),
    worlds: document.getElementById('screen-worlds'),
    create: document.getElementById('screen-create-world'),
    settings: document.getElementById('screen-settings'),
    controls: document.getElementById('screen-controls'),
    credits: document.getElementById('screen-credits'),
    inventory: document.getElementById('screen-inventory'),
    pause: document.getElementById('screen-pause'),
  };

  const hudEl = document.getElementById('hud');
  const toastContainer = document.getElementById('toast-container');

  let currentScreen = 'menu';
  let returnScreen = 'menu'; // where Settings / Controls return to ('menu' or 'pause')
  let activeCat = 'all';
  let invSearchQuery = '';
  let debugExpanded = false;

  function showToast(msg, durationMs = 2400) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, durationMs);
  }

  function setScreen(name) {
    currentScreen = name;
    for (const [k, el] of Object.entries(SCREENS)) {
      if (k === name) el.classList.add('active');
      else el.classList.remove('active');
    }

    const inGame = name === 'playing' || name === 'inventory' || name === 'pause';
    if (inGame) hudEl.classList.remove('hidden');
    else hudEl.classList.add('hidden');
  }

  function getScreen() {
    return currentScreen;
  }

  function isDebugExpanded() {
    return debugExpanded;
  }

  function toggleDebugExpanded() {
    debugExpanded = !debugExpanded;
    return debugExpanded;
  }

  // ==================== HOTBAR & CREATIVE INVENTORY ====================
  function renderHotbarInto(container, player, onSlotClick) {
    container.innerHTML = '';
    for (let i = 0; i < 9; i++) {
      const id = player.hotbar[i];
      const b = RVG.getBlock(id);
      const slot = document.createElement('div');
      slot.className = 'hotbar-slot' + (i === player.selectedSlot ? ' selected' : '');

      const idxSpan = document.createElement('span');
      idxSpan.className = 'slot-index';
      idxSpan.textContent = String(i + 1);
      slot.appendChild(idxSpan);

      if (id > 0) {
        const img = document.createElement('img');
        img.src = RVG.Textures.getBlockIcon(id);
        img.alt = RVG.getBlockName(id);
        slot.appendChild(img);

        if (b.shape === 'slab' || b.shape === 'stair') {
          const badge = document.createElement('span');
          badge.className = 'slot-shape-badge';
          badge.textContent = b.shape === 'slab' ? '▬' : '▟';
          slot.appendChild(badge);
        }
      }

      slot.addEventListener('click', (e) => {
        e.stopPropagation();
        if (onSlotClick) onSlotClick(i);
      });
      container.appendChild(slot);
    }
  }

  function refreshHotbar(player, onSelectSlot) {
    const mainBar = document.getElementById('hotbar');
    renderHotbarInto(mainBar, player, (i) => {
      player.selectedSlot = i;
      RVG.Audio.playClick();
      refreshHotbar(player, onSelectSlot);
      if (onSelectSlot) onSelectSlot(i);
    });
    const invBar = document.getElementById('inv-hotbar-slots');
    if (invBar) {
      renderHotbarInto(invBar, player, (i) => {
        player.selectedSlot = i;
        RVG.Audio.playClick();
        refreshHotbar(player, onSelectSlot);
      });
    }
  }

  function renderCreativeInventory(player) {
    const tabsEl = document.getElementById('inv-tabs');
    const gridEl = document.getElementById('inv-grid');

    const cats = [
      { id: 'all', label: RVG.t('inv.cat.all') },
      { id: 'natural', label: RVG.t('inv.cat.natural') },
      { id: 'ores', label: RVG.t('inv.cat.ores') },
      { id: 'building', label: RVG.t('inv.cat.building') },
      { id: 'slabs', label: RVG.t('inv.cat.slabs') },
      { id: 'stairs', label: RVG.t('inv.cat.stairs') },
    ];

    tabsEl.innerHTML = '';
    for (const c of cats) {
      const btn = document.createElement('button');
      btn.className = 'inv-tab' + (activeCat === c.id ? ' active' : '');
      btn.textContent = c.label;
      btn.addEventListener('click', () => {
        activeCat = c.id;
        RVG.Audio.playClick();
        renderCreativeInventory(player);
      });
      tabsEl.appendChild(btn);
    }

    const q = invSearchQuery.trim().toLowerCase();
    const list = RVG.getCreativeList().filter((b) => {
      if (activeCat !== 'all' && b.cat !== activeCat) return false;
      if (q) {
        return b.pt.toLowerCase().includes(q) || b.en.toLowerCase().includes(q) || b.key.includes(q);
      }
      return true;
    });

    gridEl.innerHTML = '';
    for (const b of list) {
      const item = document.createElement('div');
      item.className = 'inv-item';
      const img = document.createElement('img');
      img.src = RVG.Textures.getBlockIcon(b.id);
      img.alt = RVG.getBlockName(b.id);
      const name = document.createElement('div');
      name.className = 'inv-item-name';
      name.textContent = RVG.getBlockName(b.id);

      item.appendChild(img);
      item.appendChild(name);
      item.addEventListener('click', () => {
        player.hotbar[player.selectedSlot] = b.id;
        RVG.Audio.playClick();
        refreshHotbar(player);
      });
      gridEl.appendChild(item);
    }

    refreshHotbar(player);
  }

  // ==================== WORLDS LIST ====================
  async function refreshWorldsList(handlers) {
    const listEl = document.getElementById('worlds-list');
    const worlds = await RVG.Storage.listWorlds();
    listEl.innerHTML = '';

    if (worlds.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = RVG.t('worlds.empty');
      listEl.appendChild(empty);
      return;
    }

    for (const w of worlds) {
      const card = document.createElement('div');
      card.className = 'world-card';

      const info = document.createElement('div');
      info.className = 'world-info';

      const nameEl = document.createElement('div');
      nameEl.className = 'world-name';
      nameEl.textContent = w.name;

      const metaEl = document.createElement('div');
      metaEl.className = 'world-meta';
      const modeTag = w.mode === 'survival' ? RVG.t('mode.survivalShort') : RVG.t('mode.creativeShort');
      const terrainTag = w.worldType === 'flat' ? RVG.t('terrain.flat') : RVG.t('terrain.normal');
      const dateStr = new Date(w.updatedAt || w.createdAt || Date.now()).toLocaleDateString();

      metaEl.innerHTML = `
        <span class="world-tag">${modeTag}</span>
        <span class="world-tag">${terrainTag}</span>
        <span>${RVG.t('worlds.seed')}: <code>${w.seed}</code></span>
        <span>${dateStr}</span>
      `;

      info.appendChild(nameEl);
      info.appendChild(metaEl);

      const actions = document.createElement('div');
      actions.className = 'world-actions';

      const playBtn = document.createElement('button');
      playBtn.className = 'btn btn-sm btn-primary';
      playBtn.innerHTML = `<svg class="icon-sm" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg><span>${RVG.t('worlds.play')}</span>`;
      playBtn.addEventListener('click', () => {
        RVG.Audio.playClick();
        handlers.onPlayWorld(w);
      });

      const expBtn = document.createElement('button');
      expBtn.className = 'btn btn-sm btn-ghost';
      expBtn.innerHTML = `<svg class="icon-sm" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"><path d="M12 4v12M7 11l5 5 5-5M4 20h16"/></svg><span>${RVG.t('worlds.export')}</span>`;
      expBtn.addEventListener('click', async () => {
        RVG.Audio.playClick();
        const json = await RVG.Storage.exportWorldJSON(w.id);
        if (!json) return;
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${w.name.replace(/[^a-z0-9_-]/gi, '_')}.rvg.json`;
        a.click();
        URL.revokeObjectURL(url);
      });

      const delBtn = document.createElement('button');
      delBtn.className = 'btn btn-sm btn-danger';
      delBtn.innerHTML = `<svg class="icon-sm" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"><path d="M18 6L6 18M6 6l12 12"/></svg><span>${RVG.t('worlds.delete')}</span>`;
      delBtn.addEventListener('click', async () => {
        if (confirm(RVG.t('worlds.confirmDelete', { name: w.name }))) {
          await RVG.Storage.deleteWorld(w.id);
          refreshWorldsList(handlers);
        }
      });

      actions.appendChild(playBtn);
      actions.appendChild(expBtn);
      actions.appendChild(delBtn);

      card.appendChild(info);
      card.appendChild(actions);
      listEl.appendChild(card);
    }
  }

  // ==================== SETTINGS BINDING ====================
  function syncSettingsUI(settings) {
    document.getElementById('opt-render-dist').value = settings.renderDistance;
    document.getElementById('val-render-dist').textContent = `${settings.renderDistance} chunks`;

    document.getElementById('opt-fov').value = settings.fov;
    document.getElementById('val-fov').textContent = `${settings.fov}°`;

    document.getElementById('opt-pixel-ratio').value = settings.pixelRatio;
    document.getElementById('val-pixel-ratio').textContent = `${Number(settings.pixelRatio).toFixed(2).replace(/\.00$/, '.0')}x`;

    document.getElementById('opt-ao').checked = settings.ao;
    document.getElementById('opt-clouds').checked = settings.clouds;
    document.getElementById('opt-day-cycle').checked = settings.dayCycle;
    document.getElementById('opt-show-fps').checked = settings.showFps;

    document.getElementById('opt-sensitivity').value = settings.sensitivity;
    document.getElementById('val-sensitivity').textContent = `${Number(settings.sensitivity).toFixed(1)}x`;

    document.getElementById('opt-invert-y').checked = settings.invertY;
    document.getElementById('opt-mobile-mode').value = settings.mobileMode;

    document.getElementById('opt-volume').value = settings.volume;
    document.getElementById('val-volume').textContent = `${Math.round(settings.volume * 100)}%`;

    document.getElementById('opt-language').value = settings.language;
  }

  function bindSettingsEvents(settings, onChanged) {
    const update = () => {
      syncSettingsUI(settings);
      RVG.Storage.saveSettings(settings);
      onChanged(settings);
    };

    document.getElementById('opt-render-dist').addEventListener('input', (e) => {
      settings.renderDistance = Number(e.target.value);
      update();
    });
    document.getElementById('opt-fov').addEventListener('input', (e) => {
      settings.fov = Number(e.target.value);
      update();
    });
    document.getElementById('opt-pixel-ratio').addEventListener('input', (e) => {
      settings.pixelRatio = Number(e.target.value);
      update();
    });
    document.getElementById('opt-ao').addEventListener('change', (e) => {
      settings.ao = e.target.checked;
      onChanged(settings, true); // rebuild meshes
      update();
    });
    document.getElementById('opt-clouds').addEventListener('change', (e) => {
      settings.clouds = e.target.checked;
      update();
    });
    document.getElementById('opt-day-cycle').addEventListener('change', (e) => {
      settings.dayCycle = e.target.checked;
      update();
    });
    document.getElementById('opt-show-fps').addEventListener('change', (e) => {
      settings.showFps = e.target.checked;
      update();
    });
    document.getElementById('opt-sensitivity').addEventListener('input', (e) => {
      settings.sensitivity = Number(e.target.value);
      update();
    });
    document.getElementById('opt-invert-y').addEventListener('change', (e) => {
      settings.invertY = e.target.checked;
      update();
    });
    document.getElementById('opt-mobile-mode').addEventListener('change', (e) => {
      settings.mobileMode = e.target.value;
      update();
    });
    document.getElementById('opt-volume').addEventListener('input', (e) => {
      settings.volume = Number(e.target.value);
      RVG.Audio.setVolume(settings.volume);
      update();
    });
    document.getElementById('opt-language').addEventListener('change', (e) => {
      settings.language = e.target.value;
      RVG.setLang(settings.language);
      update();
    });

    document.getElementById('btn-settings-reset').addEventListener('click', () => {
      Object.assign(settings, RVG.Storage.DEFAULT_SETTINGS);
      RVG.setLang(settings.language);
      RVG.Audio.setVolume(settings.volume);
      onChanged(settings, true);
      update();
      RVG.Audio.playClick();
    });
  }

  // ==================== HUD LIVE UPDATE ====================
  function updateHUD(fps, player, world, renderer, settings, target, pointerLocked, mobileActive) {
    const fpsBadge = document.getElementById('fps-badge');
    const debugPanel = document.getElementById('debug-panel');

    if (debugExpanded) {
      fpsBadge.classList.add('hidden');
      debugPanel.classList.remove('hidden');
      const bx = Math.floor(player.x), by = Math.floor(player.y), bz = Math.floor(player.z);
      const biomeId = world.getBiomeAt(bx, bz);
      const biomeName = RVG.t('biome.' + biomeId);
      debugPanel.textContent =
        `FPS: ${fps} | Chunks: ${renderer.renderedChunks}/${world.chunks.size} | Draws: ${renderer.drawCalls}\n` +
        `XYZ: ${player.x.toFixed(1)}, ${player.y.toFixed(1)}, ${player.z.toFixed(1)}\n` +
        `Bioma: ${biomeName} | Queda: ${world.fallingBlocks.length} | Água: ${world.waterQueue.length}`;
    } else if (settings.showFps) {
      debugPanel.classList.add('hidden');
      fpsBadge.classList.remove('hidden');
      fpsBadge.textContent = `${fps} FPS`;
    } else {
      debugPanel.classList.add('hidden');
      fpsBadge.classList.add('hidden');
    }

    // Mode & Flight chip
    const modeEl = document.getElementById('mode-indicator');
    const modeLabel = player.mode === 'creative' ? RVG.t('mode.creativeShort') : RVG.t('mode.survivalShort');
    modeEl.textContent = player.flying ? `${modeLabel} • ${RVG.t('hud.flying')}` : modeLabel;

    // Survival hearts (flat SVG icons)
    const heartsEl = document.getElementById('survival-hearts');
    if (player.mode === 'survival') {
      heartsEl.classList.remove('hidden');
      const fullHearts = Math.ceil(player.health / 2);
      const heartSvg = (filled) =>
        `<svg class="heart-icon${filled ? '' : ' empty'}" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M12 20l-7.5-7.5L4.5 7 8 4.5 12 8l4-3.5L19.5 7v5.5L12 20z"/></svg>`;
      let s = '';
      for (let i = 0; i < 10; i++) s += heartSvg(i < fullHearts);
      heartsEl.innerHTML = s;
    } else {
      heartsEl.classList.add('hidden');
    }

    // Break progress bar
    const bpWrap = document.getElementById('break-progress-wrap');
    const bpBar = document.getElementById('break-progress-bar');
    if (player.mode === 'survival' && player.breakProgress > 0.02) {
      bpWrap.classList.remove('hidden');
      bpBar.style.width = `${Math.min(100, player.breakProgress * 100)}%`;
    } else {
      bpWrap.classList.add('hidden');
    }

    // Target block tooltip
    const tgtEl = document.getElementById('target-block-label');
    if (target) {
      tgtEl.classList.remove('hidden');
      tgtEl.textContent = RVG.getBlockName(target.blockId);
    } else {
      tgtEl.classList.add('hidden');
    }

    // Underwater & Damage overlay
    const uwEl = document.getElementById('underwater-overlay');
    if (player.headInWater) uwEl.classList.remove('hidden');
    else uwEl.classList.add('hidden');

    const dmgEl = document.getElementById('damage-overlay');
    if (player.damageFlash > 0) dmgEl.classList.remove('hidden');
    else dmgEl.classList.add('hidden');

    // Click to play prompt (desktop only when not pointer-locked & playing)
    const ctpEl = document.getElementById('click-to-play');
    if (currentScreen === 'playing' && !pointerLocked && !mobileActive) {
      ctpEl.classList.remove('hidden');
    } else {
      ctpEl.classList.add('hidden');
    }
  }

  function init(handlers) {
    document.getElementById('inv-search').addEventListener('input', (e) => {
      invSearchQuery = e.target.value;
      if (handlers.getPlayer()) renderCreativeInventory(handlers.getPlayer());
    });

    document.getElementById('btn-close-inv').addEventListener('click', () => {
      RVG.Audio.playClick();
      handlers.closeInventory();
    });

    document.getElementById('btn-open-inventory').addEventListener('click', (e) => {
      e.stopPropagation();
      RVG.Audio.playClick();
      handlers.openInventory();
    });

    // Main menu buttons
    document.getElementById('btn-quick-play').addEventListener('click', () => {
      RVG.Audio.playClick();
      handlers.onQuickPlay();
    });
    document.getElementById('btn-worlds').addEventListener('click', async () => {
      RVG.Audio.playClick();
      await refreshWorldsList(handlers);
      setScreen('worlds');
    });
    document.getElementById('btn-settings').addEventListener('click', () => {
      RVG.Audio.playClick();
      returnScreen = 'menu';
      setScreen('settings');
    });
    document.getElementById('btn-controls').addEventListener('click', () => {
      RVG.Audio.playClick();
      returnScreen = 'menu';
      setScreen('controls');
    });
    document.getElementById('btn-credits').addEventListener('click', () => {
      RVG.Audio.playClick();
      returnScreen = 'menu';
      setScreen('credits');
    });

    // Worlds screen
    document.getElementById('btn-worlds-back').addEventListener('click', () => {
      RVG.Audio.playClick();
      setScreen('menu');
    });
    document.getElementById('btn-new-world').addEventListener('click', () => {
      RVG.Audio.playClick();
      document.getElementById('input-world-name').value =
        RVG.getLang() === 'en' ? `Voxel World ${Math.floor(Math.random() * 900 + 100)}` : `Mundo Voxel ${Math.floor(Math.random() * 900 + 100)}`;
      document.getElementById('input-world-seed').value = String(Math.floor(Math.random() * 999999));
      setScreen('create');
    });
    document.getElementById('btn-random-seed').addEventListener('click', () => {
      RVG.Audio.playClick();
      document.getElementById('input-world-seed').value = String(Math.floor(Math.random() * 9999999));
    });
    document.getElementById('btn-create-cancel').addEventListener('click', () => {
      RVG.Audio.playClick();
      setScreen('worlds');
    });
    document.getElementById('create-world-form').addEventListener('submit', (e) => {
      e.preventDefault();
      RVG.Audio.playClick();
      const name = document.getElementById('input-world-name').value.trim() || 'Meu Mundo Voxel';
      const seed = document.getElementById('input-world-seed').value.trim() || String(Math.floor(Math.random() * 999999));
      const mode = document.getElementById('select-world-mode').value;
      const worldType = document.getElementById('select-world-type').value;
      handlers.onCreateWorld({ name, seed, mode, worldType });
    });

    // Import world JSON
    const importInput = document.getElementById('import-world-input');
    document.getElementById('btn-import-world').addEventListener('click', () => importInput.click());
    importInput.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const meta = await RVG.Storage.importWorldJSON(text);
        showToast(RVG.t('worlds.imported', { name: meta.name }));
        await refreshWorldsList(handlers);
      } catch {
        showToast(RVG.t('worlds.importError'));
      }
      importInput.value = '';
    });

    // Settings & Controls back buttons
    document.getElementById('btn-settings-back').addEventListener('click', () => {
      RVG.Audio.playClick();
      setScreen(returnScreen);
    });
    document.getElementById('btn-controls-back').addEventListener('click', () => {
      RVG.Audio.playClick();
      setScreen(returnScreen);
    });
    document.getElementById('btn-credits-back').addEventListener('click', () => {
      RVG.Audio.playClick();
      setScreen('menu');
    });

    // Pause buttons
    document.getElementById('btn-pause-resume').addEventListener('click', () => {
      RVG.Audio.playClick();
      handlers.resumeGame();
    });
    document.getElementById('btn-pause-toggle-mode').addEventListener('click', () => {
      RVG.Audio.playClick();
      handlers.toggleMode();
    });
    document.getElementById('btn-pause-time').addEventListener('click', () => {
      RVG.Audio.playClick();
      handlers.cycleTime();
    });
    document.getElementById('btn-pause-save').addEventListener('click', () => {
      RVG.Audio.playConfirm();
      handlers.saveNow();
    });
    document.getElementById('btn-pause-settings').addEventListener('click', () => {
      RVG.Audio.playClick();
      returnScreen = 'pause';
      setScreen('settings');
    });
    document.getElementById('btn-pause-controls').addEventListener('click', () => {
      RVG.Audio.playClick();
      returnScreen = 'pause';
      setScreen('controls');
    });
    document.getElementById('btn-pause-quit').addEventListener('click', () => {
      RVG.Audio.playClick();
      handlers.saveAndQuit();
    });

    // Top-right HUD pause button
    document.getElementById('btn-hud-pause').addEventListener('click', (e) => {
      e.stopPropagation();
      RVG.Audio.playClick();
      handlers.pauseGame();
    });

    const toggleDbg = (e) => {
      e.stopPropagation();
      RVG.Audio.playClick();
      toggleDebugExpanded();
    };
    const toggleDbgKey = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleDbg(e);
      }
    };
    const fpsEl = document.getElementById('fps-badge');
    const dbgEl = document.getElementById('debug-panel');
    fpsEl.addEventListener('click', toggleDbg);
    dbgEl.addEventListener('click', toggleDbg);
    fpsEl.addEventListener('keydown', toggleDbgKey);
    dbgEl.addEventListener('keydown', toggleDbgKey);
  }

  RVG.UI = {
    init,
    setScreen,
    getScreen,
    showToast,
    refreshHotbar,
    renderCreativeInventory,
    refreshWorldsList,
    syncSettingsUI,
    bindSettingsEvents,
    updateHUD,
    isDebugExpanded,
    toggleDebugExpanded,
  };
})();
