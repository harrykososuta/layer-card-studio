'use strict';

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const CARDS_DIR = path.join(ROOT_DIR, 'db', 'cards');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

function isSafeSegment(seg) {
  return Boolean(seg) && seg !== '.' && !seg.includes('..') && !seg.includes('/') && !seg.includes('\\');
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

function loadCardForStatic(cardId) {
  if (!isSafeSegment(cardId)) return null;
  const cardDir = path.join(CARDS_DIR, cardId);
  const metaPath = path.join(cardDir, 'card.json');
  if (!fs.existsSync(metaPath)) return null;

  const raw = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const stat = fs.statSync(metaPath);
  const rawLayers = raw.layers || {};
  const layers = {};

  for (const key of ['bg', 'mid', 'log', 'hero', 'fg']) {
    const srcDef = rawLayers[key] || (key === 'hero' ? rawLayers.beetle : null) || {};
    const found = detectLayerFile(cardDir, key, srcDef.file);
    layers[key] = {
      file: found ? found.filename : (srcDef.file || ''),
      url: found ? `./db/cards/${encodeURIComponent(cardId)}/${encodeURIComponent(found.filename)}?t=${found.mtime}` : '',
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

// Clean & rebuild dist/
fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.mkdirSync(DIST_DIR, { recursive: true });

// 1. Copy public/ -> dist/
fs.cpSync(PUBLIC_DIR, DIST_DIR, { recursive: true });

// 2. Copy db/cards/ -> dist/db/cards/ & generate dist/cards-index.json
const cards = [];
if (fs.existsSync(CARDS_DIR)) {
  fs.cpSync(CARDS_DIR, path.join(DIST_DIR, 'db', 'cards'), { recursive: true });
  for (const entry of fs.readdirSync(CARDS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const card = loadCardForStatic(entry.name);
    if (card) cards.push(card);
  }
}

cards.sort((a, b) => {
  const ta = Date.parse(a.createdAt || '') || 0;
  const tb = Date.parse(b.createdAt || '') || 0;
  if (tb !== ta) return tb - ta;
  return b.id.localeCompare(a.id);
});

fs.writeFileSync(
  path.join(DIST_DIR, 'cards-index.json'),
  JSON.stringify({ cards, staticMode: true, builtAt: new Date().toISOString() }, null, 2) + '\n',
  'utf8'
);

// 3. Prevent GitHub Pages Jekyll processing
fs.writeFileSync(path.join(DIST_DIR, '.nojekyll'), '', 'utf8');

console.log(`[build-pages] Built static site in dist/ with ${cards.length} cards.`);
