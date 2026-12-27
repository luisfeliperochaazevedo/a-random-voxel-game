(function () {
  window.RVG = window.RVG || {};

  const SETTINGS_KEY = 'rvg_settings_v1';
  const DB_NAME = 'RVG_Worlds_DB';
  const DB_VERSION = 1;

  const DEFAULT_SETTINGS = {
    renderDistance: 5,
    fov: 75,
    pixelRatio: 1.0,
    ao: true,
    clouds: true,
    dayCycle: true,
    showFps: false,
    sensitivity: 1.0,
    invertY: false,
    mobileMode: 'auto', // 'auto' | 'on' | 'off'
    volume: 0.7,
    language: 'pt',
  };

  let dbPromise = null;
  const memoryFallbackWorlds = new Map();
  const memoryFallbackChunks = new Map();

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return Object.assign({}, DEFAULT_SETTINGS);
      return Object.assign({}, DEFAULT_SETTINGS, JSON.parse(raw));
    } catch {
      return Object.assign({}, DEFAULT_SETTINGS);
    }
  }

  function saveSettings(settings) {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (!window.indexedDB) {
        resolve(null);
        return;
      }
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('worlds')) {
            db.createObjectStore('worlds', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('chunks')) {
            const store = db.createObjectStore('chunks', { keyPath: 'key' });
            store.createIndex('worldId', 'worldId', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }

  function rleEncode(arr) {
    const out = [];
    let i = 0;
    const len = arr.length;
    while (i < len) {
      const val = arr[i];
      let count = 1;
      while (i + count < len && arr[i + count] === val && count < 65535) {
        count++;
      }
      out.push(val, count);
      i += count;
    }
    return new Uint16Array(out);
  }

  function rleDecode(rle, targetLen) {
    const out = new Uint16Array(targetLen);
    let idx = 0;
    for (let i = 0; i < rle.length; i += 2) {
      const val = rle[i];
      const count = rle[i + 1];
      out.fill(val, idx, idx + count);
      idx += count;
    }
    return out;
  }

  async function listWorlds() {
    const db = await openDB();
    if (!db) {
      return Array.from(memoryFallbackWorlds.values()).sort((a, b) => b.updatedAt - a.updatedAt);
    }
    return new Promise((resolve) => {
      const tx = db.transaction('worlds', 'readonly');
      const req = tx.objectStore('worlds').getAll();
      req.onsuccess = () => {
        const list = req.result || [];
        list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
  }

  async function getWorld(id) {
    const db = await openDB();
    if (!db) return memoryFallbackWorlds.get(id) || null;
    return new Promise((resolve) => {
      const tx = db.transaction('worlds', 'readonly');
      const req = tx.objectStore('worlds').get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  }

  async function saveWorldMeta(meta) {
    const db = await openDB();
    if (!db) {
      memoryFallbackWorlds.set(meta.id, meta);
      return;
    }
    return new Promise((resolve) => {
      const tx = db.transaction('worlds', 'readwrite');
      tx.objectStore('worlds').put(meta);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async function saveChunksBatch(worldId, entries) {
    // entries: Array of { cx, cz, blocks: Uint16Array }
    if (!entries || entries.length === 0) return;
    const db = await openDB();
    if (!db) {
      for (const e of entries) {
        memoryFallbackChunks.set(`${worldId}:${e.cx},${e.cz}`, rleEncode(e.blocks));
      }
      return;
    }
    return new Promise((resolve) => {
      const tx = db.transaction('chunks', 'readwrite');
      const store = tx.objectStore('chunks');
      for (const e of entries) {
        const rle = rleEncode(e.blocks);
        store.put({
          key: `${worldId}:${e.cx},${e.cz}`,
          worldId,
          cx: e.cx,
          cz: e.cz,
          rle,
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async function loadAllWorldChunks(worldId) {
    const result = new Map(); // "cx,cz" -> Uint16Array
    const db = await openDB();
    if (!db) {
      for (const [k, rle] of memoryFallbackChunks.entries()) {
        if (k.startsWith(worldId + ':')) {
          const coordKey = k.slice(worldId.length + 1);
          result.set(coordKey, rleDecode(rle, 16 * 128 * 16));
        }
      }
      return result;
    }
    return new Promise((resolve) => {
      const tx = db.transaction('chunks', 'readonly');
      const idx = tx.objectStore('chunks').index('worldId');
      const req = idx.getAll(IDBKeyRange.only(worldId));
      req.onsuccess = () => {
        const rows = req.result || [];
        for (const row of rows) {
          result.set(`${row.cx},${row.cz}`, rleDecode(row.rle, 16 * 128 * 16));
        }
        resolve(result);
      };
      req.onerror = () => resolve(result);
    });
  }

  async function deleteWorld(worldId) {
    const db = await openDB();
    if (!db) {
      memoryFallbackWorlds.delete(worldId);
      for (const k of Array.from(memoryFallbackChunks.keys())) {
        if (k.startsWith(worldId + ':')) memoryFallbackChunks.delete(k);
      }
      return;
    }
    return new Promise((resolve) => {
      const tx = db.transaction(['worlds', 'chunks'], 'readwrite');
      tx.objectStore('worlds').delete(worldId);
      const idx = tx.objectStore('chunks').index('worldId');
      const req = idx.openCursor(IDBKeyRange.only(worldId));
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async function exportWorldJSON(worldId) {
    const meta = await getWorld(worldId);
    if (!meta) return null;
    const chunks = await loadAllWorldChunks(worldId);
    const serializedChunks = [];
    for (const [key, blocks] of chunks.entries()) {
      const [cx, cz] = key.split(',').map(Number);
      serializedChunks.push({
        cx,
        cz,
        rle: Array.from(rleEncode(blocks)),
      });
    }
    return JSON.stringify({
      format: 'rvg-world-v1',
      meta,
      chunks: serializedChunks,
    });
  }

  async function importWorldJSON(jsonStr) {
    const parsed = JSON.parse(jsonStr);
    if (!parsed || parsed.format !== 'rvg-world-v1' || !parsed.meta) {
      throw new Error('Invalid format');
    }
    const newId = 'w_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    const meta = Object.assign({}, parsed.meta, {
      id: newId,
      name: (parsed.meta.name || 'Imported World') + ' (Import)',
      updatedAt: Date.now(),
    });
    await saveWorldMeta(meta);
    if (Array.isArray(parsed.chunks) && parsed.chunks.length > 0) {
      const entries = parsed.chunks.map((c) => ({
        cx: c.cx,
        cz: c.cz,
        blocks: rleDecode(new Uint16Array(c.rle), 16 * 128 * 16),
      }));
      await saveChunksBatch(newId, entries);
    }
    return meta;
  }

  RVG.Storage = {
    DEFAULT_SETTINGS,
    loadSettings,
    saveSettings,
    listWorlds,
    getWorld,
    saveWorldMeta,
    saveChunksBatch,
    loadAllWorldChunks,
    deleteWorld,
    exportWorldJSON,
    importWorldJSON,
  };
})();
