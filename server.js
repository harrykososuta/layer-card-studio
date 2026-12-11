'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DB_DIR = path.join(ROOT_DIR, 'db');
const CARDS_DIR = path.join(DB_DIR, 'cards');
const PORT = Number(process.env.PORT || 3456);
const HOST = process.env.HOST || '127.0.0.1';

fs.mkdirSync(CARDS_DIR, { recursive: true });

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// ==========================================
// SSE Clients & Directory Watcher
// ==========================================
const sseClients = new Set();
let watchDebounceTimer = null;

function broadcastEvent(eventName, payload) {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(data);
    } catch (_) {
      sseClients.delete(res);
    }
  }
}

function scheduleCardsChanged(reason = 'fs-change', changedPath = '') {
  clearTimeout(watchDebounceTimer);
  watchDebounceTimer = setTimeout(() => {
    broadcastEvent('cards-updated', {
      reason,
      changedPath,
      timestamp: Date.now()
    });
  }, 350);
}

try {
  fs.watch(CARDS_DIR, { recursive: true }, (_eventType, filename) => {
    scheduleCardsChanged('fs-watch', filename ? String(filename) : '');
  });
} catch (err) {
  console.warn('[watcher] Recursive fs.watch fallback warning:', err.message);
}

// Heartbeat to keep SSE connections alive
setInterval(() => {
  for (const res of sseClients) {
    try {
      res.write(': ping\n\n');
    } catch (_) {
      sseClients.delete(res);
    }
  }
}, 25000);

// ==========================================
// Helpers
// ==========================================
function sanitizeCardId(raw) {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || `card-${Date.now()}`;
}

function isSafeSegment(seg) {
  return Boolean(seg) && seg !== '.' && !seg.includes('..') && !seg.includes('/') && !seg.includes('\\');
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readJsonBody(req, maxBytes = 60 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error('Payload too large');
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        const err = new Error('Invalid JSON body');
        err.status = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function decodeDataUrl(dataUrl) {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(String(dataUrl || ''));
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const extMap = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif'
  };
  return {
    mime,
    ext: extMap[mime] || '.png',
    buffer: Buffer.from(match[2], 'base64')
  };
}

function detectLayerFile(cardDir, layerKey, configuredFile) {
  if (configuredFile && isSafeSegment(configuredFile)) {
    const p = path.join(cardDir, configuredFile);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      return { filename: configuredFile, mtime: Math.floor(fs.statSync(p).mtimeMs) };
    }
  }
  const aliases = layerKey === 'hero' ? ['hero', 'beetle'] : [layerKey];
  const exts = ['.png', '.webp', '.jpg', '.jpeg'];
  for (const base of aliases) {
    for (const ext of exts) {
      const candidate = `${base}${ext}`;
      const p = path.join(cardDir, candidate);
      if (fs.existsSync(p) && fs.statSync(p).isFile()) {
        return { filename: candidate, mtime: Math.floor(fs.statSync(p).mtimeMs) };
      }
    }
  }
  return null;
}

function loadCardFromDir(cardId) {
  if (!isSafeSegment(cardId)) return null;
  const cardDir = path.join(CARDS_DIR, cardId);
  const metaPath = path.join(cardDir, 'card.json');
  if (!fs.existsSync(metaPath)) return null;

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  } catch (err) {
    console.warn(`[db] Failed to parse ${metaPath}:`, err.message);
    return null;
  }

  const stat = fs.statSync(metaPath);
  const rawLayers = raw.layers || {};
  const layerKeys = ['bg', 'mid', 'log', 'hero', 'fg'];
  const layers = {};

  for (const key of layerKeys) {
    const srcDef = rawLayers[key] || (key === 'hero' ? rawLayers.beetle : null) || {};
    const found = detectLayerFile(cardDir, key, srcDef.file);
    layers[key] = {
      file: found ? found.filename : (srcDef.file || ''),
      url: found ? `/db/cards/${encodeURIComponent(cardId)}/${encodeURIComponent(found.filename)}?t=${found.mtime}` : '',
      chroma: srcDef.chroma || (key === 'bg' ? 'none' : 'auto'),
      x: Number.isFinite(Number(srcDef.x)) ? Number(srcDef.x) : 0,
      y: Number.isFinite(Number(srcDef.y)) ? Number(srcDef.y) : 0,
      scale: Number.isFinite(Number(srcDef.scale)) ? Number(srcDef.scale) : 1,
      visible: srcDef.visible !== false,
      prompt: srcDef.prompt || ''
    };
  }

  return {
    id: cardId,
    createdAt: raw.createdAt || stat.birthtime.toISOString(),
    updatedAt: raw.updatedAt || stat.mtime.toISOString(),
    source: raw.source || 'local-db',
    ratio: raw.ratio === 'landscape' ? 'landscape' : 'portrait',
    favorite: Boolean(raw.favorite),
    meta: {
      title: raw.meta?.title || cardId,
      headerTitle: raw.meta?.headerTitle || `${raw.meta?.title || cardId}の世界`,
      latin: raw.meta?.latin || '',
      fullLatin: raw.meta?.fullLatin || raw.meta?.latin || '',
      badge: raw.meta?.badge || '生',
      rarity: raw.meta?.rarity || '★★★★☆',
      skill: raw.meta?.skill || '自然の躍動',
      size: raw.meta?.size || '',
      serial: raw.meta?.serial || `LOCAL-${cardId.toUpperCase().slice(0, 12)}`,
      desc: raw.meta?.desc || '',
      no: raw.meta?.no || 'No.---',
      family: raw.meta?.family || '',
      season: raw.meta?.season || '',
      ecology: raw.meta?.ecology || raw.meta?.desc || '',
      accent: raw.meta?.accent || '#38bdf8',
      livesInJapan: raw.meta?.livesInJapan !== false,
      defaultMapMode: raw.meta?.defaultMapMode || (raw.meta?.livesInJapan === false ? 'world' : 'jp'),
      mapJpLabel: raw.meta?.mapJpLabel || '',
      mapWorldLabel: raw.meta?.mapWorldLabel || '',
      highlightCountryIds: Array.isArray(raw.meta?.highlightCountryIds) ? raw.meta.highlightCountryIds : [],
      jpPoints: Array.isArray(raw.meta?.jpPoints) ? raw.meta.jpPoints : [],
      worldPoints: Array.isArray(raw.meta?.worldPoints) ? raw.meta.worldPoints : [],
      // 任意: コレクション図鑑（バインダー）の明示指定。空ならバッジ等から自動振り分け
      collection: typeof raw.meta?.collection === 'string' ? raw.meta.collection : ''
    },
    layers,
    view: {
      cardMode: raw.view?.cardMode === 'exploded' ? 'exploded' : 'unified',
      wallStyle: raw.view?.wallStyle === 'solid' ? 'solid' : 'crystal',
      depthScale: Number.isFinite(Number(raw.view?.depthScale)) ? Number(raw.view.depthScale) : 1.15,
      extrudeScale: Number.isFinite(Number(raw.view?.extrudeScale)) ? Number(raw.view.extrudeScale) : 1.0,
      uiZ: Number.isFinite(Number(raw.view?.uiZ)) ? Number(raw.view.uiZ) : 178,
      showUiFront: raw.view?.showUiFront !== false,
      showFrame: raw.view?.showFrame !== false,
      showParticles: raw.view?.showParticles !== false,
      showHolo: raw.view?.showHolo !== false
    }
  };
}

function listAllCards() {
  if (!fs.existsSync(CARDS_DIR)) return [];
  const entries = fs.readdirSync(CARDS_DIR, { withFileTypes: true });
  const cards = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const card = loadCardFromDir(entry.name);
    if (card) cards.push(card);
  }
  cards.sort((a, b) => {
    const ta = Date.parse(a.createdAt || '') || 0;
    const tb = Date.parse(b.createdAt || '') || 0;
    if (tb !== ta) return tb - ta;
    return b.id.localeCompare(a.id);
  });
  return cards;
}

function saveCardData(cardId, body, isNew) {
  // 更新時は既存フォルダ名をそのまま使う（大文字等を含むIDが別フォルダに分裂しないように）
  const safeId = isNew ? sanitizeCardId(cardId) : cardId;
  const cardDir = path.join(CARDS_DIR, safeId);
  fs.mkdirSync(cardDir, { recursive: true });

  const metaPath = path.join(cardDir, 'card.json');
  const existing = fs.existsSync(metaPath)
    ? JSON.parse(fs.readFileSync(metaPath, 'utf8'))
    : null;

  const nowIso = new Date().toISOString();
  const nextLayers = {};
  const layerKeys = ['bg', 'mid', 'log', 'hero', 'fg'];
  const incomingLayers = body.layers || {};

  const hasNewImage = (inc) => typeof inc.dataUrl === 'string' && inc.dataUrl.startsWith('data:image/');
  // 新画像を書き込まないレイヤーが参照しているファイルは上書き禁止（レイヤー入れ替え時のデータ消失防止）
  const reservedFiles = new Set();
  for (const key of layerKeys) {
    const inc = incomingLayers[key] || {};
    if (hasNewImage(inc)) continue;
    const prev = existing?.layers?.[key] || {};
    const f = inc.file !== undefined ? inc.file : prev.file;
    if (f) reservedFiles.add(String(f).toLowerCase());
  }
  const writtenFiles = new Set();

  for (const key of layerKeys) {
    const prev = existing?.layers?.[key] || {};
    const inc = incomingLayers[key] || {};
    let file = inc.file !== undefined ? inc.file : (prev.file || '');

    if (hasNewImage(inc)) {
      const decoded = decodeDataUrl(inc.dataUrl);
      if (decoded) {
        let candidate = `${key}${decoded.ext}`;
        let n = 2;
        while (reservedFiles.has(candidate.toLowerCase()) || writtenFiles.has(candidate.toLowerCase())) {
          candidate = `${key}-${n++}${decoded.ext}`;
        }
        file = candidate;
        writtenFiles.add(file.toLowerCase());
        fs.writeFileSync(path.join(cardDir, file), decoded.buffer);
      }
    }

    nextLayers[key] = {
      file,
      chroma: inc.chroma || prev.chroma || (key === 'bg' ? 'none' : 'auto'),
      x: Number.isFinite(Number(inc.x)) ? Number(inc.x) : (Number(prev.x) || 0),
      y: Number.isFinite(Number(inc.y)) ? Number(inc.y) : (Number(prev.y) || 0),
      scale: Number.isFinite(Number(inc.scale)) ? Number(inc.scale) : (Number(prev.scale) || 1),
      visible: inc.visible !== undefined ? Boolean(inc.visible) : (prev.visible !== false),
      prompt: inc.prompt !== undefined ? String(inc.prompt) : (prev.prompt || '')
    };
  }

  const record = {
    id: safeId,
    createdAt: isNew ? nowIso : (existing?.createdAt || body.createdAt || nowIso),
    updatedAt: nowIso,
    source: body.source || existing?.source || 'local-app',
    ratio: body.ratio || existing?.ratio || 'portrait',
    favorite: body.favorite !== undefined ? Boolean(body.favorite) : Boolean(existing?.favorite),
    meta: {
      ...(existing?.meta || {}),
      ...(body.meta || {})
    },
    layers: nextLayers,
    view: {
      ...(existing?.view || {}),
      ...(body.view || {})
    }
  };

  fs.writeFileSync(metaPath, JSON.stringify(record, null, 2) + '\n', 'utf8');
  return loadCardFromDir(safeId);
}

function serveStaticFile(res, filePath, noCache = false) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const headers = { 'Content-Type': mime };
  if (noCache) {
    headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
  }
  const stream = fs.createReadStream(filePath);
  stream.on('error', (err) => {
    console.warn('[static] read error:', filePath, err.message);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Read Error');
    } else {
      res.destroy();
    }
  });
  stream.once('open', () => {
    res.writeHead(200, headers);
    stream.pipe(res);
  });
}

// ==========================================
// Local-Only Security Guards (DNS Rebinding & CSRF)
// ==========================================
const ALLOWED_HOSTS = new Set([
  `127.0.0.1:${PORT}`,
  `localhost:${PORT}`,
  `[::1]:${PORT}`,
  `${HOST.toLowerCase()}:${PORT}`
]);

const ALLOWED_ORIGINS = new Set([
  `http://127.0.0.1:${PORT}`,
  `http://localhost:${PORT}`,
  `http://[::1]:${PORT}`,
  `http://${HOST.toLowerCase()}:${PORT}`
]);

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isInsideDir(baseDir, targetPath) {
  const rel = path.relative(baseDir, targetPath);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// ==========================================
// HTTP Server
// ==========================================
const server = http.createServer(async (req, res) => {
  try {
    // 1) DNS Rebinding defense: strictly allow only local Host headers
    const reqHost = String(req.headers.host || '').trim().toLowerCase();
    if (!ALLOWED_HOSTS.has(reqHost)) {
      sendError(res, 403, 'Forbidden Host');
      return;
    }

    const parsedUrl = new URL(req.url, `http://${reqHost}`);
    const pathname = decodeURIComponent(parsedUrl.pathname);

    // 2) Cross-site request / CSRF defense for API routes and mutating requests
    const fetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
    const originHeader = req.headers.origin !== undefined ? String(req.headers.origin).trim().toLowerCase() : null;
    const isMutating = MUTATING_METHODS.has(req.method);

    if (isMutating || pathname.startsWith('/api/')) {
      if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
        sendError(res, 403, 'Cross-site request blocked');
        return;
      }
      if (originHeader !== null && !ALLOWED_ORIGINS.has(originHeader)) {
        sendError(res, 403, 'Forbidden Origin');
        return;
      }
    }

    if (isMutating) {
      const referer = String(req.headers.referer || '').trim().toLowerCase();
      if (referer && !Array.from(ALLOWED_ORIGINS).some((o) => referer === o || referer.startsWith(`${o}/`))) {
        sendError(res, 403, 'Forbidden Referer');
        return;
      }
      if (req.method !== 'DELETE') {
        const ct = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (ct !== 'application/json') {
          sendError(res, 415, 'Content-Type must be application/json');
          return;
        }
      }
    }

    // Health check
    if (req.method === 'GET' && pathname === '/api/health') {
      sendJson(res, 200, { ok: true, port: PORT });
      return;
    }

    // SSE live updates
    if (req.method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive'
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, time: Date.now() })}\n\n`);
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    // List all cards
    if (req.method === 'GET' && pathname === '/api/cards') {
      const cards = listAllCards();
      sendJson(res, 200, { cards });
      return;
    }

    // Create a new card
    if (req.method === 'POST' && pathname === '/api/cards') {
      const body = await readJsonBody(req);
      let baseId = sanitizeCardId(body.id || body.meta?.latin || body.meta?.title || `card-${Date.now()}`);
      let finalId = baseId;
      let counter = 2;
      while (fs.existsSync(path.join(CARDS_DIR, finalId))) {
        finalId = `${baseId}-${counter++}`;
      }
      const saved = saveCardData(finalId, body, true);
      scheduleCardsChanged('api-create', finalId);
      sendJson(res, 201, { card: saved });
      return;
    }

    // Single card GET / PUT / DELETE
    const cardMatch = /^\/api\/cards\/([^/]+)$/.exec(pathname);
    if (cardMatch) {
      const cardId = cardMatch[1];
      if (!isSafeSegment(cardId)) {
        sendError(res, 400, 'Invalid card ID');
        return;
      }
      if (req.method === 'GET') {
        const card = loadCardFromDir(cardId);
        if (!card) {
          sendError(res, 404, 'Card not found');
          return;
        }
        sendJson(res, 200, { card });
        return;
      }
      if (req.method === 'PUT') {
        if (!fs.existsSync(path.join(CARDS_DIR, cardId, 'card.json'))) {
          sendError(res, 404, 'Card not found');
          return;
        }
        const body = await readJsonBody(req);
        const saved = saveCardData(cardId, body, false);
        scheduleCardsChanged('api-update', cardId);
        sendJson(res, 200, { card: saved });
        return;
      }
      if (req.method === 'PATCH') {
        const metaPath = path.join(CARDS_DIR, cardId, 'card.json');
        if (!fs.existsSync(metaPath)) {
          sendError(res, 404, 'Card not found');
          return;
        }
        const existing = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        const body = await readJsonBody(req);
        const patched = {
          ...existing,
          updatedAt: new Date().toISOString()
        };
        if (body.favorite !== undefined) {
          patched.favorite = Boolean(body.favorite);
        }
        if (body.meta && typeof body.meta === 'object') {
          patched.meta = { ...(existing.meta || {}), ...body.meta };
        }
        fs.writeFileSync(metaPath, JSON.stringify(patched, null, 2) + '\n', 'utf8');
        const saved = loadCardFromDir(cardId);
        scheduleCardsChanged('api-patch', cardId);
        sendJson(res, 200, { card: saved });
        return;
      }
      if (req.method === 'DELETE') {
        const cardDir = path.join(CARDS_DIR, cardId);
        if (!fs.existsSync(cardDir)) {
          sendError(res, 404, 'Card not found');
          return;
        }
        fs.rmSync(cardDir, { recursive: true, force: true });
        scheduleCardsChanged('api-delete', cardId);
        sendJson(res, 200, { ok: true, deleted: cardId });
        return;
      }
    }

    // Serve DB card images: /db/cards/:id/:filename
    const dbImgMatch = /^\/db\/cards\/([^/]+)\/([^/]+)$/.exec(pathname);
    if (req.method === 'GET' && dbImgMatch) {
      const [, cardId, filename] = dbImgMatch;
      if (!isSafeSegment(cardId) || !isSafeSegment(filename)) {
        res.writeHead(400);
        res.end('Bad Request');
        return;
      }
      const target = path.resolve(CARDS_DIR, cardId, filename);
      if (!isInsideDir(CARDS_DIR, target)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      serveStaticFile(res, target, true);
      return;
    }

    // Serve static files from public/
    if (req.method === 'GET') {
      const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const resolved = path.resolve(PUBLIC_DIR, rel);
      if (!isInsideDir(PUBLIC_DIR, resolved)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      serveStaticFile(res, resolved, true);
      return;
    }

    sendError(res, 405, 'Method Not Allowed');
  } catch (err) {
    const status = Number.isInteger(err?.status) ? err.status : 500;
    if (status >= 500) console.error('[server error]', err);
    sendError(res, status, err.message || 'Internal Server Error');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n================================================`);
  console.log(`  Layer-Card Studio Local Server Running!`);
  console.log(`  URL: http://${HOST}:${PORT}`);
  console.log(`  DB : ${CARDS_DIR}`);
  console.log(`================================================\n`);
});
