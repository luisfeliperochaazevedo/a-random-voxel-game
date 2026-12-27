(function () {
  window.RVG = window.RVG || {};

  const AUDIO_BASE = 'assets/audio/';

  const SAMPLE_GROUPS = {
    step_grass: ['footstep_grass_000.ogg', 'footstep_grass_001.ogg', 'footstep_grass_002.ogg'],
    step_stone: ['footstep_concrete_000.ogg', 'footstep_concrete_001.ogg', 'footstep_concrete_002.ogg'],
    step_wood:  ['footstep_wood_000.ogg', 'footstep_wood_001.ogg', 'footstep_wood_002.ogg'],
    step_sand:  ['footstep_snow_000.ogg', 'footstep_snow_001.ogg', 'footstep_snow_002.ogg'],

    break_stone: ['impactMining_000.ogg', 'impactMining_001.ogg', 'impactMining_002.ogg'],
    place_stone: ['footstep_concrete_000.ogg', 'footstep_concrete_001.ogg'],

    break_wood:  ['impactWood_heavy_000.ogg', 'impactWood_heavy_001.ogg'],
    place_wood:  ['impactWood_medium_000.ogg', 'impactWood_medium_001.ogg'],

    break_grass: ['impactSoft_medium_000.ogg', 'impactSoft_medium_001.ogg'],
    place_grass: ['footstep_grass_000.ogg', 'footstep_grass_001.ogg'],

    break_dirt:  ['impactSoft_heavy_000.ogg', 'impactSoft_medium_000.ogg'],
    place_dirt:  ['impactSoft_medium_001.ogg', 'footstep_snow_000.ogg'],

    break_sand:  ['footstep_snow_001.ogg', 'footstep_snow_002.ogg'],
    place_sand:  ['footstep_snow_000.ogg', 'footstep_snow_001.ogg'],

    break_glass: ['impactGlass_heavy_000.ogg', 'impactGlass_heavy_001.ogg'],
    place_glass: ['impactGlass_light_000.ogg', 'impactGlass_light_001.ogg'],

    ui_click:    ['click_002.ogg', 'click_003.ogg'],
    ui_confirm:  ['confirmation_001.ogg'],
  };

  let ctx = null;
  let masterGain = null;
  let noiseBuf = null;
  let masterVol = 0.7;

  const bufferCache = new Map(); // filename -> AudioBuffer | null
  let preloadStarted = false;
  let canFetchAudio = window.location.protocol !== 'file:';

  function ensureCtx() {
    if (masterVol <= 0.005) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.gain.value = masterVol;
      masterGain.connect(ctx.destination);

      const len = Math.floor(ctx.sampleRate * 0.6);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        d[i] = Math.random() * 2 - 1;
      }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (!preloadStarted && canFetchAudio) {
      preloadStarted = true;
      preloadAllSamples();
    }
    return ctx;
  }

  async function loadSample(filename) {
    if (bufferCache.has(filename) || !ctx) return;
    bufferCache.set(filename, null);
    try {
      const resp = await fetch(AUDIO_BASE + filename);
      if (!resp.ok) return;
      const arr = await resp.arrayBuffer();
      const buf = await ctx.decodeAudioData(arr);
      bufferCache.set(filename, buf);
    } catch {
      // Fallback synthesizer remains active cleanly
    }
  }

  function preloadAllSamples() {
    const unique = new Set();
    for (const list of Object.values(SAMPLE_GROUPS)) {
      for (const f of list) unique.add(f);
    }
    unique.forEach((f) => loadSample(f));
  }

  function setVolume(v) {
    masterVol = Math.max(0, Math.min(1, v));
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(masterVol, ctx.currentTime, 0.02);
    }
  }

  function playGroupSample(groupKey, gain = 0.55, rateMin = 0.92, rateMax = 1.08) {
    const ac = ensureCtx();
    if (!ac || !masterGain) return false;
    const list = SAMPLE_GROUPS[groupKey];
    if (!list || list.length === 0) return false;

    const loaded = [];
    for (let i = 0; i < list.length; i++) {
      const buf = bufferCache.get(list[i]);
      if (buf) loaded.push(buf);
    }
    if (loaded.length === 0) return false;

    const buf = loaded[(Math.random() * loaded.length) | 0];
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rateMin + Math.random() * (rateMax - rateMin);

    const g = ac.createGain();
    g.gain.value = gain;

    src.connect(g);
    g.connect(masterGain);
    src.start(ac.currentTime);
    return true;
  }

  // ==================== PROCEDURAL FALLBACK & WATER SYNTH ====================
  function playTone(freqStart, freqEnd, dur, type = 'triangle', gain = 0.14, delay = 0) {
    const ac = ensureCtx();
    if (!ac || !masterGain) return;
    const t0 = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t0 + dur);
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.01);
  }

  function playNoise(freqStart, freqEnd, q, dur, gain = 0.15, filterType = 'bandpass', delay = 0) {
    const ac = ensureCtx();
    if (!ac || !noiseBuf || !masterGain) return;
    const t0 = ac.currentTime + delay;
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const filter = ac.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(60, freqEnd), t0 + dur);
    }
    filter.Q.setValueAtTime(q, t0);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(masterGain);
    src.start(t0);
    src.stop(t0 + dur + 0.01);
  }

  function playWaterBubble(intensity = 1.0) {
    const j = 0.88 + Math.random() * 0.24;
    playNoise(420 * j, 1150 * j, 2.2, 0.16, 0.18 * intensity, 'bandpass');
    playTone(260 * j, 580 * j, 0.11, 'sine', 0.11 * intensity, 0.01);
    playTone(390 * j, 760 * j, 0.08, 'sine', 0.07 * intensity, 0.055);
  }

  // ==================== PUBLIC API ====================
  function playBlock(soundGroup, isBreak) {
    if (masterVol <= 0.005) return;
    const action = isBreak ? 'break' : 'place';

    if (soundGroup === 'water') {
      playWaterBubble(isBreak ? 1.0 : 0.78);
      return;
    }

    const key = `${action}_${soundGroup}`;
    const volMap = {
      break_stone: 0.65,
      place_stone: 0.45,
      break_wood:  0.62,
      place_wood:  0.50,
      break_grass: 0.50,
      place_grass: 0.42,
      break_dirt:  0.54,
      place_dirt:  0.46,
      break_sand:  0.48,
      place_sand:  0.40,
      break_glass: 0.56,
      place_glass: 0.48,
    };

    const rateMin = isBreak ? 0.88 : 0.98;
    const rateMax = isBreak ? 1.06 : 1.16;
    if (playGroupSample(key, volMap[key] || 0.52, rateMin, rateMax)) {
      return;
    }

    // Rich procedural fallback (used on file:// or before samples finish decoding)
    const j = 0.9 + Math.random() * 0.2;
    switch (soundGroup) {
      case 'wood':
        playTone((isBreak ? 210 : 255) * j, 95, 0.09, 'triangle', 0.19);
        playNoise(780 * j, 420 * j, 2.2, 0.07, 0.12);
        break;
      case 'grass':
        playNoise((isBreak ? 680 : 560) * j, 300 * j, 1.4, 0.09, 0.14);
        playTone(150 * j, 80, 0.05, 'sine', 0.08);
        break;
      case 'dirt':
        playNoise((isBreak ? 460 : 380) * j, 180 * j, 1.3, 0.10, 0.17);
        playTone(125 * j, 60, 0.07, 'sine', 0.14);
        break;
      case 'sand':
        playNoise(1500 * j, 900 * j, 0.9, 0.11, 0.14, 'highpass');
        break;
      case 'glass':
        playTone((isBreak ? 1480 : 1120) * j, 820, 0.12, 'sine', 0.13);
        playTone((isBreak ? 2240 : 1780) * j, 1260, 0.08, 'triangle', 0.07, 0.015);
        playNoise(2800 * j, 1900 * j, 2.8, 0.06, 0.09);
        break;
      case 'stone':
      default:
        playTone((isBreak ? 190 : 230) * j, 75, 0.08, 'triangle', 0.16);
        playNoise(1050 * j, 460 * j, 2.2, 0.08, 0.15);
        break;
    }
  }

  function playStep(soundGroup) {
    if (masterVol <= 0.005) return;
    if (soundGroup === 'water') {
      playWaterBubble(0.45);
      return;
    }

    let key = 'step_stone';
    let vol = 0.24;
    if (soundGroup === 'grass') { key = 'step_grass'; vol = 0.26; }
    else if (soundGroup === 'wood') { key = 'step_wood'; vol = 0.25; }
    else if (soundGroup === 'sand' || soundGroup === 'dirt') { key = 'step_sand'; vol = 0.22; }

    if (playGroupSample(key, vol, 0.90, 1.12)) {
      return;
    }

    const j = 0.86 + Math.random() * 0.28;
    if (soundGroup === 'sand') {
      playNoise(1450 * j, 1000 * j, 1.2, 0.06, 0.06, 'highpass');
    } else if (soundGroup === 'wood') {
      playTone(170 * j, 88, 0.045, 'triangle', 0.07);
    } else if (soundGroup === 'grass') {
      playNoise(620 * j, 340 * j, 1.5, 0.055, 0.06);
    } else {
      playNoise(520 * j, 280 * j, 1.8, 0.05, 0.06);
    }
  }

  function playSplash() {
    if (masterVol <= 0.005) return;
    playNoise(900, 320, 1.2, 0.26, 0.24, 'bandpass');
    playWaterBubble(1.1);
  }

  function playClick() {
    if (masterVol <= 0.005) return;
    if (playGroupSample('ui_click', 0.36, 0.96, 1.06)) {
      return;
    }
    playTone(540, 680, 0.04, 'sine', 0.08);
  }

  function playConfirm() {
    if (masterVol <= 0.005) return;
    if (playGroupSample('ui_confirm', 0.38, 0.98, 1.02)) {
      return;
    }
    playTone(520, 740, 0.08, 'sine', 0.09);
  }

  RVG.Audio = {
    setVolume,
    playBlock,
    playStep,
    playSplash,
    playClick,
    playConfirm,
  };
})();
