/* =========================================================
   Collection Vault — カードゲーム風コレクション画面
   - db/cards のカードを図鑑（バインダー）へ自動で振り分け
   - バインダーを押す → 棚から飛び出して表紙が開く
   - 見開きページ（1ページ9ポケット）にカードを収納・ページめくり
   - カードを選ぶ → ポケットから取り出す演出 → 3Dビューアで表示
   公開API: window.CollectionVault.{ init, update, open, close, isOpen }
   ========================================================= */
(function () {
  'use strict';

  const ASSET_BASE = './assets/collection/';
  // 1ページあたりのカード枚数（表示サイズ）: 小=9枚 / 中=4枚 / 大=1枚
  const DENSITIES = [
    { per: 9, cols: 3, rows: 3, label: '小', title: '1ページ9枚（一覧向け）' },
    { per: 4, cols: 2, rows: 2, label: '中', title: '1ページ4枚（大きめ）' },
    { per: 1, cols: 1, rows: 1, label: '大', title: '1ページ1枚（特大・説明つき）' }
  ];
  const DENSITY_KEY = 'lcs-collection-density-v1';
  const PAGE_RATIO = 0.74; // ページの 幅/高さ
  const SEEN_KEY = 'lcs-collection-seen-v1';
  const THUMB_W = 210;
  const THUMB_H = 294;
  const CARD_BASE_W = 330; // 3Dビューアのカード基準幅（レイヤー位置の基準）

  // ------------------------------------------
  // 図鑑（バインダー）定義と自動振り分けルール
  // 優先順: meta.collection → meta.badge → 科名・名前のキーワード → その他
  // ------------------------------------------
  const BINDER_DEFS = [
    { key: 'insect', name: '昆虫図鑑',         en: 'INSECTA',        emblem: '虫', leather: '#1f4a2f', accent: '#4ade80',
      badges: ['虫', '蝶', '蛾', '甲', '蜂', '蟲'],
      re: /(ムシ|チョウ|ガ科|トンボ|バッタ|セミ|ハチ|アリ|カブト|クワガタ|カミキリ|タテハ|アゲハ|シジミ|昆虫|insect|beetle|butterfly|moth)/i },
    { key: 'bird',   name: '鳥類図鑑',         en: 'AVES',           emblem: '鳥', leather: '#1d3f66', accent: '#7dd3fc',
      badges: ['鳥', '禽'],
      re: /(鳥|ドリ|エナガ|カワセミ|フクロウ|ワシ|タカ|スズメ|ツル|サギ|bird|aves)/i },
    { key: 'mammal', name: '哺乳類図鑑',       en: 'MAMMALIA',       emblem: '獣', leather: '#6b3a1f', accent: '#f59e0b',
      badges: ['獣', '哺'],
      re: /(哺乳|イヌ科|ネコ科|クマ|シカ|リス|ウサギ|サル|コウモリ|mammal)/i },
    { key: 'herp',   name: '両生・爬虫類図鑑', en: 'HERPTILIA',      emblem: '両', leather: '#145a52', accent: '#2dd4bf',
      badges: ['両', '爬', '蛙', '蛇', '亀'],
      re: /(ガエル|カエル|イモリ|サンショウウオ|トカゲ|ヘビ|カメ|ヤモリ|amphibia|reptil|frog|lizard|snake)/i },
    { key: 'aqua',   name: '水の生き物図鑑',   en: 'AQUATICA',       emblem: '魚', leather: '#0f2f5c', accent: '#38bdf8',
      badges: ['魚', '貝', '海', '水', '蟹', '甲殻'],
      re: /(魚|サケ|メダカ|クラゲ|カニ|エビ|イカ|タコ|貝|サンゴ|fish|crab|coral)/i },
    { key: 'flora',  name: '植物・菌類図鑑',   en: 'FLORA & FUNGI',  emblem: '花', leather: '#4a5a1f', accent: '#a3e635',
      badges: ['花', '菌', '草', '木', '植', '苔', '茸'],
      re: /(植物|花|草|樹|木|キノコ|菌|コケ|シダ|plant|flower|fung|moss)/i },
    { key: 'scene',  name: '風景・幻想図鑑',   en: 'SCENERY & MYTH', emblem: '景', leather: '#33205c', accent: '#a78bfa',
      badges: ['景', '幻', '星', '空', '神', '竜'],
      re: /(風景|景色|幻想|伝説|ドラゴン|竜|神話|scenery|fantasy|myth)/i },
    { key: 'other',  name: 'その他の図鑑',     en: 'MISCELLANEA',    emblem: '他', leather: '#3a2a1c', accent: '#e2c686',
      badges: [], re: null }
  ];

  const state = {
    cards: [],
    binders: [],
    activeId: null,
    openBinderKey: null,
    spread: 0,
    busy: false,
    isOpen: false,
    loaded: false,
    density: 9,
    view: 'shelf',
    layout: null,
    seen: null,
    availableArt: new Map(),
    handlers: { onSelect: null, beforeSelect: null, onOpenList: null, onClose: null, onToggleFavorite: null }
  };

  const thumbCache = new Map();
  const thumbQueue = [];
  let thumbRunning = 0;

  let els = null;

  // ------------------------------------------
  // ユーティリティ
  // ------------------------------------------
  function h(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = text;
    return el;
  }

  function starCount(rarity) {
    const n = (String(rarity || '').match(/★/g) || []).length;
    return Math.max(1, Math.min(5, n || 1));
  }

  function cardNumber(card) {
    const n = parseInt(String(card.meta?.no || '').replace(/[^0-9]/g, ''), 10);
    return Number.isFinite(n) ? n : 99999;
  }

  function slugOf(text) {
    return Array.from(String(text)).map((c) => c.codePointAt(0).toString(36)).join('').slice(0, 40);
  }

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function dur(ms) {
    return prefersReducedMotion() ? 1 : ms;
  }

  function loadSeen() {
    try {
      const raw = localStorage.getItem(SEEN_KEY);
      if (raw) return new Set(JSON.parse(raw));
    } catch (_) { /* ignore */ }
    return null;
  }

  function saveSeen() {
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(Array.from(state.seen || [])));
    } catch (_) { /* ignore */ }
  }

  function isNew(card) {
    return state.seen ? !state.seen.has(card.id) : false;
  }

  function markSeen(id) {
    if (!state.seen) state.seen = new Set();
    if (!state.seen.has(id)) {
      state.seen.add(id);
      saveSeen();
    }
  }

  // ------------------------------------------
  // 自動振り分け
  // ------------------------------------------
  function categorize(card) {
    const m = card.meta || {};
    const col = String(m.collection || '').trim();
    if (col) {
      const lower = col.toLowerCase();
      const def = BINDER_DEFS.find((d) => d.key === lower || d.name === col || d.name.replace('図鑑', '') === col);
      if (def) return def;
      return {
        key: `custom-${slugOf(col)}`,
        name: /図鑑$/.test(col) ? col : `${col}図鑑`,
        en: 'SPECIAL EDITION',
        emblem: Array.from(col)[0] || '★',
        leather: '#4a1f2a',
        accent: m.accent || '#f472b6',
        custom: true
      };
    }
    const badge = String(m.badge || '').trim();
    if (badge) {
      const byBadge = BINDER_DEFS.find((d) => d.badges.some((b) => badge.includes(b)));
      if (byBadge) return byBadge;
    }
    const hay = `${m.family || ''} ${m.title || ''} ${m.latin || ''} ${m.headerTitle || ''}`;
    const byWord = BINDER_DEFS.find((d) => d.re && d.re.test(hay));
    if (byWord) return byWord;
    return BINDER_DEFS[BINDER_DEFS.length - 1];
  }

  function buildBinders(cards) {
    const map = new Map();
    BINDER_DEFS.forEach((d) => map.set(d.key, { ...d, cards: [] }));
    cards.forEach((card) => {
      const def = categorize(card);
      if (!map.has(def.key)) map.set(def.key, { ...def, cards: [] });
      map.get(def.key).cards.push(card);
    });
    const sortCards = (arr) => {
      arr.sort((a, c) => {
        const d = cardNumber(a) - cardNumber(c);
        if (d) return d;
        return (Date.parse(a.createdAt || '') || 0) - (Date.parse(c.createdAt || '') || 0);
      });
    };
    const list = Array.from(map.values());
    list.forEach((b) => sortCards(b.cards));

    const favCards = cards.filter((c) => c.favorite);
    sortCards(favCards);
    const favBinder = {
      key: 'favorites',
      name: 'お気に入り図鑑',
      en: 'FAVORITES',
      emblem: '★',
      leather: '#5c3c0e',
      accent: '#fbbf24',
      virtual: true,
      cards: favCards
    };
    return [favBinder, ...list];
  }

  function currentBinder() {
    return state.binders.find((b) => b.key === state.openBinderKey) || null;
  }

  // ------------------------------------------
  // アセット存在チェック（Antigravity生成物が後から増えても反映）
  // ------------------------------------------
  function probeArt(file) {
    if (state.availableArt.get(file) === true) return Promise.resolve(true);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { state.availableArt.set(file, true); resolve(true); };
      img.onerror = () => { state.availableArt.set(file, false); resolve(false); };
      img.src = `${ASSET_BASE}${file}?v=${Date.now()}`;
    });
  }

  function coverFile(binder) {
    return `binder-${binder.custom ? 'other' : binder.key}.jpg`;
  }

  function applyCoverStyle(el, binder) {
    el.style.setProperty('--leather', binder.leather);
    el.style.setProperty('--accent', binder.accent);
    const file = coverFile(binder);
    const ok = state.availableArt.get(file) === true;
    el.style.setProperty('--cover-img', ok ? `url('${ASSET_BASE}${file}')` : 'none');
    el.classList.toggle('no-art', !ok);
    el.dataset.emblem = binder.emblem;
  }

  // ------------------------------------------
  // サムネイル生成（5層を小さなキャンバスで合成＆簡易クロマキー）
  // ------------------------------------------
  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
  }

  function detectChroma(data, w, h) {
    const pts = [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3], [Math.floor(w / 2), 2]];
    let r = 0; let g = 0; let b = 0;
    pts.forEach(([x, y]) => {
      const i = (y * w + x) * 4;
      r += data[i]; g += data[i + 1]; b += data[i + 2];
    });
    r /= pts.length; g /= pts.length; b /= pts.length;
    if (r > 215 && g > 215 && b > 215) return 'white';
    if (g > 150 && g > r * 1.35 && g > b * 1.35) return 'green';
    if (r > 150 && b > 150 && g < Math.min(r, b) * 0.65) return 'magenta';
    return 'none';
  }

  function keyOut(ctx, w, h, chroma) {
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const mode = chroma === 'auto' ? detectChroma(d, w, h) : chroma;
    if (mode === 'none') return mode;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i]; const g = d[i + 1]; const b = d[i + 2];
      let a = 255;
      if (mode === 'white') {
        const mn = Math.min(r, g, b);
        if (mn > 238) a = 0;
        else if (mn > 214) a = Math.round(((238 - mn) / 24) * 255);
      } else if (mode === 'green') {
        const dom = g - Math.max(r, b);
        if (g > 120 && dom > 60) a = 0;
        else if (g > 100 && dom > 30) a = Math.round(((60 - dom) / 30) * 255);
      } else if (mode === 'magenta') {
        const dom = Math.min(r, b) - g;
        if (r > 130 && b > 130 && dom > 70) a = 0;
        else if (dom > 35) a = Math.round(((70 - dom) / 35) * 255);
      }
      if (a < 255) d[i + 3] = Math.min(d[i + 3], a);
    }
    ctx.putImageData(imgData, 0, 0);
    return mode;
  }

  function drawCover(ctx, img, W, H) {
    const s = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const dw = img.naturalWidth * s;
    const dh = img.naturalHeight * s;
    ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
  }

  async function buildThumb(card) {
    const W = THUMB_W;
    const H = THUMB_H;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0c1712';
    ctx.fillRect(0, 0, W, H);
    const k = W / CARD_BASE_W;
    for (const key of ['bg', 'mid', 'log', 'hero', 'fg']) {
      const def = card.layers?.[key];
      if (!def || !def.url || def.visible === false) continue;
      let img;
      try { img = await loadImage(def.url); } catch (_) { continue; }
      const layer = document.createElement('canvas');
      layer.width = W;
      layer.height = H;
      const lctx = layer.getContext('2d', { willReadFrequently: true });
      drawCover(lctx, img, W, H);
      const chroma = key === 'bg' ? 'none' : (def.chroma || 'auto');
      if (key !== 'bg') {
        const mode = keyOut(lctx, W, H, chroma);
        if (mode === 'none' && key !== 'bg') {
          // 透過できない前景は主役以外スキップ（背景を覆い隠さないため）
          if (key !== 'hero') continue;
        }
      }
      const sc = Number(def.scale) || 1;
      ctx.save();
      ctx.translate(W / 2 + (Number(def.x) || 0) * k, H / 2 + (Number(def.y) || 0) * k);
      ctx.scale(sc, sc);
      ctx.drawImage(layer, -W / 2, -H / 2);
      ctx.restore();
    }
    return canvas.toDataURL('image/jpeg', 0.86);
  }

  function thumbKey(card) {
    // 画像だけ差し替えられて card.json の updatedAt が変わらない場合にも追従できるよう、
    // 各レイヤーのURL（?t=更新時刻 付き）と配置もキーに含める
    const layerSig = ['bg', 'mid', 'log', 'hero', 'fg'].map((k) => {
      const l = card.layers?.[k] || {};
      return `${l.url || ''}|${l.chroma || ''}|${l.x || 0},${l.y || 0},${l.scale || 1},${l.visible !== false ? 1 : 0}`;
    }).join(';');
    return `${card.id}@${card.updatedAt || ''}@${layerSig}`;
  }

  function requestThumb(card) {
    const key = thumbKey(card);
    if (thumbCache.has(key)) return thumbCache.get(key);
    const p = new Promise((resolve) => {
      thumbQueue.push({ card, resolve });
      pumpThumbs();
    });
    thumbCache.set(key, p);
    return p;
  }

  function pumpThumbs() {
    while (thumbRunning < 3 && thumbQueue.length) {
      const job = thumbQueue.shift();
      thumbRunning += 1;
      buildThumb(job.card)
        .catch(() => job.card.layers?.bg?.url || '')
        .then((url) => {
          thumbRunning -= 1;
          job.resolve(url);
          pumpThumbs();
        });
    }
  }

  function fillArt(imgEl, card) {
    imgEl.src = card.layers?.bg?.url || '';
    requestThumb(card).then((url) => {
      if (url && imgEl.isConnected !== false) imgEl.src = url;
    });
  }

  // ------------------------------------------
  // DOM 構築
  // ------------------------------------------
  function buildDom() {
    const root = h('div', 'vault');
    root.id = 'collectionVault';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'コレクション図鑑');

    // ヘッダー
    const header = h('div', 'vault-header');
    const title = h('div', 'vault-title');
    title.appendChild(h('span', 'en', 'MY COLLECTION'));
    title.appendChild(h('span', 'jp', 'コレクション図鑑'));
    const stats = h('div', 'vault-stats');
    const actions = h('div', 'vault-actions');
    const btnList = h('button', 'vault-btn', '☰ 一覧・管理');
    btnList.type = 'button';
    btnList.title = '検索・削除・プリセットなどの管理リストを開く';
    const btnClose = h('button', 'vault-btn', '✕ 閉じる');
    btnClose.type = 'button';
    btnClose.title = '3Dビューアに戻る (Esc)';
    actions.appendChild(btnList);
    actions.appendChild(btnClose);
    header.appendChild(title);
    header.appendChild(stats);
    header.appendChild(actions);

    // 棚
    const shelf = h('div', 'vault-shelf');

    // 本（見開き）
    const bookView = h('div', 'book-view');
    const toolbar = h('div', 'book-toolbar');
    const btnBack = h('button', 'vault-btn', '← 棚に戻る');
    btnBack.type = 'button';
    const btName = h('span', 'bt-name');
    const btCount = h('span', 'bt-count');
    toolbar.appendChild(btnBack);
    toolbar.appendChild(btName);
    toolbar.appendChild(btCount);
    const sizeBox = h('div', 'bt-size');
    sizeBox.setAttribute('role', 'group');
    sizeBox.setAttribute('aria-label', 'カードの表示サイズ');
    sizeBox.appendChild(h('span', 'bt-size-label', 'サイズ'));
    DENSITIES.forEach((d) => {
      const b = h('button', 'bt-size-btn', d.label);
      b.type = 'button';
      b.title = `${d.title}（キー: ＋ / −）`;
      b.dataset.per = String(d.per);
      b.addEventListener('click', () => setDensity(d.per));
      sizeBox.appendChild(b);
    });
    toolbar.appendChild(sizeBox);

    const fly = h('div', 'book-fly');
    const book = h('div', 'book');
    const board = h('div', 'book-board');
    const shadow = h('div', 'book-shadow');
    const pageLeft = h('div', 'page page-left page-surface');
    const pageRight = h('div', 'page page-right page-surface');
    const cover = h('div', 'book-cover');
    const coverFront = h('div', 'cover-front');
    const coverBack = h('div', 'cover-back page-surface');
    cover.appendChild(coverFront);
    cover.appendChild(coverBack);
    const ribbon = h('div', 'book-ribbon');
    book.appendChild(shadow);
    book.appendChild(board);
    book.appendChild(pageLeft);
    book.appendChild(pageRight);
    book.appendChild(cover);
    book.appendChild(ribbon);
    fly.appendChild(book);

    const navPrev = h('button', 'book-nav prev', '‹');
    navPrev.type = 'button';
    navPrev.title = '前のページ (←)';
    const navNext = h('button', 'book-nav next', '›');
    navNext.type = 'button';
    navNext.title = '次のページ (→)';
    const foot = h('div', 'book-foot', 'カードを選ぶと取り出して3D表示 ／ ← → でページめくり');

    bookView.appendChild(toolbar);
    bookView.appendChild(fly);
    bookView.appendChild(navPrev);
    bookView.appendChild(navNext);
    bookView.appendChild(foot);

    root.appendChild(shelf);
    root.appendChild(bookView);
    root.appendChild(header);
    document.body.appendChild(root);

    btnClose.addEventListener('click', () => close());
    btnList.addEventListener('click', () => {
      close().then(() => state.handlers.onOpenList && state.handlers.onOpenList());
    });
    btnBack.addEventListener('click', () => closeBinder());
    navPrev.addEventListener('click', () => turn(-1));
    navNext.addEventListener('click', () => turn(1));

    // スワイプでページめくり
    let swipeX = null;
    bookView.addEventListener('pointerdown', (e) => { swipeX = e.clientX; });
    bookView.addEventListener('pointerup', (e) => {
      if (swipeX === null) return;
      const dx = e.clientX - swipeX;
      swipeX = null;
      if (Math.abs(dx) > 60) turn(dx < 0 ? 1 : -1);
    });

    return {
      root, stats, shelf, bookView, toolbar, btName, btCount, fly, book,
      pageLeft, pageRight, cover, coverFront, coverBack, navPrev, navNext
    };
  }

  // ------------------------------------------
  // 棚の描画
  // ------------------------------------------
  function renderStats() {
    const total = state.cards.length;
    const filled = state.binders.filter((b) => !b.virtual && b.cards.length).length;
    const favCount = state.cards.filter((c) => c.favorite).length;
    const legend = state.cards.filter((c) => starCount(c.meta?.rarity) >= 5).length;
    const fresh = state.cards.filter(isNew).length;
    els.stats.innerHTML = '';
    const chip = (label, val) => {
      const c = h('span', 'vault-chip', label);
      c.appendChild(h('b', null, String(val)));
      return c;
    };
    els.stats.appendChild(chip('収集カード', total));
    els.stats.appendChild(chip('図鑑', `${filled}冊`));
    if (favCount) els.stats.appendChild(chip('★ お気に入り', favCount));
    els.stats.appendChild(chip('★5', legend));
    if (fresh) els.stats.appendChild(chip('NEW', fresh));
  }

  function makeBinderTile(binder, idx, locked) {
    const btn = h('button', `binder${locked ? ' is-locked' : ''}`);
    btn.type = 'button';
    btn.style.setProperty('--i', String(idx));
    btn.style.setProperty('--accent', binder.accent);
    btn.dataset.key = binder.key;
    btn.setAttribute('aria-label', `${binder.name}（${binder.cards.length}枚）`);
    if (locked) btn.disabled = true;

    if (!locked) {
      const peek = h('div', 'binder-peek');
      const show = binder.cards.slice(-3);
      const spreadDeg = [-12, 0, 12];
      const spreadDx = [-22, 0, 22];
      show.forEach((card, i) => {
        const pc = h('div', 'peek-card');
        const slot = show.length === 1 ? 1 : (show.length === 2 ? [0, 2][i] : i);
        pc.style.setProperty('--rot', `${spreadDeg[slot]}deg`);
        pc.style.setProperty('--dx', `${spreadDx[slot]}px`);
        pc.style.backgroundImage = `url('${card.layers?.bg?.url || ''}')`;
        requestThumb(card).then((url) => { if (url) pc.style.backgroundImage = `url('${url}')`; });
        peek.appendChild(pc);
      });
      btn.appendChild(peek);
    }

    const bookEl = h('div', 'binder-book');
    bookEl.appendChild(h('div', 'binder-pages'));
    const cover = h('div', 'binder-cover');
    applyCoverStyle(cover, binder);
    const plate = h('div', 'binder-plate');
    plate.appendChild(h('span', 'jp', binder.name));
    plate.appendChild(h('span', 'en', binder.en));
    cover.appendChild(plate);
    bookEl.appendChild(cover);
    bookEl.appendChild(h('div', 'binder-spine-glint'));
    btn.appendChild(bookEl);

    const meta = h('div', 'binder-meta');
    if (locked) {
      meta.textContent = '未発見';
    } else {
      meta.appendChild(h('span', 'count', `${binder.cards.length}`));
      meta.appendChild(h('span', null, '枚収集'));
      const fresh = binder.cards.filter(isNew).length;
      if (fresh) meta.appendChild(h('span', 'new-dot', `NEW ${fresh}`));
    }
    btn.appendChild(meta);

    if (!locked) btn.addEventListener('click', () => openBinder(binder.key, btn));
    return btn;
  }

  function renderShelf() {
    renderStats();
    const shelf = els.shelf;
    shelf.innerHTML = '';
    const owned = state.binders.filter((b) => b.cards.length);
    const empty = state.binders.filter((b) => !b.cards.length && !b.custom && !b.virtual);

    if (!owned.length) {
      const box = h('div', 'shelf-empty');
      box.innerHTML = !state.loaded ? 'コレクションを読み込み中…' : 'まだカードがありません。<br>Antigravity に「〇〇のカードを作って」と頼むと、<br>カードは自動で図鑑に振り分けられてここに並びます。';
      shelf.appendChild(box);
    } else {
      const label = h('div', 'shelf-section-label', 'COLLECTION BINDERS');
      shelf.appendChild(label);
      const grid = h('div', 'shelf-grid');
      owned.forEach((b, i) => grid.appendChild(makeBinderTile(b, i, false)));
      shelf.appendChild(grid);
    }

    if (empty.length) {
      shelf.appendChild(h('div', 'shelf-section-label', '未発見の図鑑'));
      const grid2 = h('div', 'shelf-grid is-dim');
      empty.forEach((b, i) => grid2.appendChild(makeBinderTile(b, i + owned.length, true)));
      shelf.appendChild(grid2);
    }
  }

  // ------------------------------------------
  // 見開きの描画
  // ------------------------------------------
  function computeLayout() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const single = vw < 760;
    const topSpace = vw <= 640 ? 200 : 124;
    const availH = Math.max(260, vh - topSpace - 46);
    const availW = single ? Math.max(200, vw - 90) : Math.max(260, (vw - 170) / 2);
    const pageH = Math.min(availH, availW / PAGE_RATIO);
    const pageW = pageH * PAGE_RATIO;
    return { single, pageW: Math.round(pageW), pageH: Math.round(pageH), pagesPerView: single ? 1 : 2 };
  }

  function applyLayout() {
    state.layout = computeLayout();
    const L = state.layout;
    els.bookView.style.setProperty('--page-w', `${L.pageW}px`);
    els.bookView.style.setProperty('--page-h', `${L.pageH}px`);
    els.bookView.classList.toggle('is-single', L.single);
  }

  function densityDef() {
    return DENSITIES.find((d) => d.per === state.density) || DENSITIES[0];
  }

  function perPage() {
    return densityDef().per;
  }

  function applyDensityVars() {
    const d = densityDef();
    els.bookView.style.setProperty('--cols', String(d.cols));
    els.bookView.style.setProperty('--rows', String(d.rows));
    els.bookView.dataset.density = String(d.per);
  }

  function pageCount(binder) {
    const per = state.layout ? state.layout.pagesPerView : 2;
    let pages = Math.max(1, Math.ceil(binder.cards.length / perPage()));
    if (per === 2 && pages % 2) pages += 1;
    return Math.max(per, pages);
  }

  function spreadCount(binder) {
    return Math.ceil(pageCount(binder) / state.layout.pagesPerView);
  }

  function pagesOfSpread(s) {
    if (state.layout.single) return { left: null, right: s };
    return { left: s * 2, right: s * 2 + 1 };
  }

  function buildPageContent(binder, pageIdx) {
    const inner = h('div', 'page-inner');
    if (pageIdx === null || pageIdx === undefined) return inner;
    const head = h('div', 'page-head');
    head.appendChild(h('span', 'ph-name', binder.name));
    head.appendChild(h('span', 'ph-no', `P.${String(pageIdx + 1).padStart(2, '0')}`));
    inner.appendChild(head);

    const grid = h('div', 'pocket-grid');
    const PER = perPage();
    const start = pageIdx * PER;
    for (let i = 0; i < PER; i++) {
      const card = binder.cards[start + i];
      const pocket = h('div', `pocket${card ? '' : ' is-empty'}`);
      if (card) {
        pocket.appendChild(makeMiniCard(card, i));
      } else {
        pocket.appendChild(h('div', 'pocket-back'));
      }
      grid.appendChild(pocket);
    }
    inner.appendChild(grid);
    inner.appendChild(h('div', 'page-foot', `${binder.en} · ${String(start + 1).padStart(3, '0')}–${String(start + PER).padStart(3, '0')}`));
    return inner;
  }

  function makeMiniCard(card, i) {
    const m = card.meta || {};
    const stars = starCount(m.rarity);
    const btn = h('button', `mini-card r${stars}${card.id === state.activeId ? ' is-active' : ''}`);
    btn.type = 'button';
    btn.style.setProperty('--i', String(i));
    btn.style.setProperty('--accent', m.accent || '#38bdf8');
    btn.title = `${m.no || ''} ${m.title || card.id}`;
    btn.dataset.id = card.id;

    const art = h('div', 'mini-art');
    const img = h('img');
    img.alt = '';
    img.draggable = false;
    fillArt(img, card);
    art.appendChild(img);
    btn.appendChild(art);

    const top = h('div', 'mini-top');
    top.appendChild(h('span', 'mini-no', m.no || '---'));
    const topRight = h('div', 'mini-top-right');
    const fav = h('span', `mini-fav${card.favorite ? ' is-fav' : ''}`, card.favorite ? '★' : '☆');
    fav.setAttribute('role', 'button');
    fav.title = card.favorite ? 'お気に入りを解除' : 'お気に入りに登録';
    fav.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (state.handlers.onToggleFavorite) state.handlers.onToggleFavorite(card);
    });
    fav.addEventListener('pointerdown', (e) => e.stopPropagation());
    fav.addEventListener('pointerup', (e) => e.stopPropagation());
    topRight.appendChild(fav);
    topRight.appendChild(h('span', 'mini-badge', m.badge || '生'));
    top.appendChild(topRight);
    btn.appendChild(top);

    const name = h('div', 'mini-name');
    name.appendChild(h('span', 't', m.title || card.id));
    name.appendChild(h('span', 'r', m.rarity || ''));
    // 大サイズ表示のときだけ見える説明（CSSコンテナクエリで切替）
    if (m.skill) name.appendChild(h('span', 'mini-skill', m.skill));
    if (m.desc) name.appendChild(h('span', 'mini-desc', m.desc));
    btn.appendChild(name);

    if (isNew(card)) btn.appendChild(h('span', 'mini-new', 'NEW'));

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      selectCard(card, btn);
    });
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('pointerup', (e) => e.stopPropagation());
    return btn;
  }

  function fillPage(el, binder, pageIdx) {
    el.innerHTML = '';
    el.appendChild(buildPageContent(binder, pageIdx));
  }

  function renderSpreadStatic() {
    const binder = currentBinder();
    if (!binder) return;
    const total = spreadCount(binder);
    state.spread = Math.max(0, Math.min(state.spread, total - 1));
    const p = pagesOfSpread(state.spread);
    if (!state.layout.single) fillPage(els.pageLeft, binder, p.left);
    fillPage(els.pageRight, binder, p.right);
    updateToolbar();
  }

  function updateToolbar() {
    const binder = currentBinder();
    if (!binder) return;
    const total = spreadCount(binder);
    const pages = pageCount(binder);
    const p = pagesOfSpread(state.spread);
    const label = state.layout.single
      ? `P.${p.right + 1} / ${pages}`
      : `P.${p.left + 1}–${p.right + 1} / ${pages}`;
    els.btName.textContent = binder.name;
    els.btCount.textContent = `${binder.cards.length}枚 · ${label}`;
    els.navPrev.disabled = state.spread <= 0;
    els.navNext.disabled = state.spread >= total - 1;
    els.toolbar.querySelectorAll('.bt-size-btn').forEach((b) => {
      const on = Number(b.dataset.per) === state.density;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  // 表示サイズ切替（見ていた先頭カードの位置を保ったまま再ページング）
  function setDensity(per) {
    if (!DENSITIES.some((d) => d.per === per) || per === state.density) return;
    let firstCard = 0;
    if (state.view === 'book' && state.layout) {
      const p = pagesOfSpread(state.spread);
      firstCard = (state.layout.single ? p.right : p.left) * perPage();
    }
    state.density = per;
    try { localStorage.setItem(DENSITY_KEY, String(per)); } catch (_) { /* ignore */ }
    applyDensityVars();
    if (state.view === 'book' && !state.busy) {
      state.spread = Math.floor(Math.floor(firstCard / per) / state.layout.pagesPerView);
      renderSpreadStatic();
    }
  }

  function stepDensity(dir) {
    const idx = DENSITIES.findIndex((d) => d.per === state.density);
    const next = DENSITIES[Math.max(0, Math.min(DENSITIES.length - 1, idx + dir))];
    setDensity(next.per);
  }

  // ------------------------------------------
  // アニメーション: 開く / 閉じる / めくる
  // ------------------------------------------
  const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const EASE_BOOK = 'cubic-bezier(0.45, 0.05, 0.25, 1)';

  async function openBinder(key, tileEl) {
    if (state.busy) return;
    const binder = state.binders.find((b) => b.key === key);
    if (!binder) return;
    state.busy = true;
    state.openBinderKey = key;
    state.spread = 0;
    state.view = 'book';

    applyLayout();
    const L = state.layout;
    applyCoverStyle(els.coverFront, binder);
    els.bookView.style.setProperty('--leather', binder.leather);
    els.coverFront.innerHTML = '';
    const plate = h('div', 'binder-plate');
    plate.appendChild(h('span', 'jp', binder.name));
    plate.appendChild(h('span', 'en', binder.en));
    els.coverFront.appendChild(plate);

    renderSpreadStatic();
    // 表紙の裏＝左ページ（開いた後に左ページと入れ替える）
    els.coverBack.innerHTML = '';
    if (!L.single) els.coverBack.appendChild(buildPageContent(binder, pagesOfSpread(0).left));

    els.bookView.classList.remove('is-ready');
    els.bookView.classList.add('is-active', 'is-closed');
    els.cover.style.display = '';
    els.cover.style.transform = 'translateZ(1px) rotateY(0deg)';
    els.pageLeft.style.visibility = 'hidden';
    const closedShift = L.single ? 0 : -L.pageW / 2;
    els.book.style.transform = `translateX(${closedShift}px)`;

    // 棚のバインダー位置 → 画面中央へ飛ばす（FLIP）
    const flyRect = els.fly.getBoundingClientRect();
    const cx = flyRect.left + flyRect.width / 2;
    const cy = flyRect.top + flyRect.height / 2;
    const srcEl = tileEl ? tileEl.querySelector('.binder-book') : null;
    const src = srcEl ? srcEl.getBoundingClientRect() : { left: cx - 60, top: cy - 80, width: 120, height: 160 };
    const s = Math.max(0.05, src.width / L.pageW);
    const dx = src.left + src.width / 2 - cx;
    const dy = src.top + src.height / 2 - cy;
    if (srcEl) srcEl.style.visibility = 'hidden';

    els.shelf.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur(320), fill: 'forwards' })
      .finished.then(() => els.shelf.classList.add('is-hidden'));

    await els.fly.animate([
      { transform: `translate(${dx}px, ${dy}px) scale(${s}) rotateY(-14deg)` },
      { transform: 'translate(0, -18px) scale(1.04) rotateY(-6deg)', offset: 0.7 },
      { transform: 'none' }
    ], { duration: dur(620), easing: EASE_OUT }).finished;

    if (srcEl) srcEl.style.visibility = '';

    // 表紙を開く（裏板は開きに合わせてフェードイン）
    els.bookView.classList.remove('is-closed');
    const coverKeys = L.single
      ? [
        { transform: 'translateZ(1px) rotateY(0deg)', opacity: 1 },
        { transform: 'translateZ(1px) rotateY(-110deg)', opacity: 1, offset: 0.6 },
        { transform: 'translateZ(1px) rotateY(-180deg)', opacity: 0 }
      ]
      : [
        { transform: 'translateZ(1px) rotateY(0deg)' },
        { transform: 'translateZ(1px) rotateY(-180deg)' }
      ];
    const anims = [els.cover.animate(coverKeys, { duration: dur(1050), easing: EASE_BOOK, fill: 'forwards' })];
    if (!L.single) {
      anims.push(els.book.animate([
        { transform: `translateX(${closedShift}px)` },
        { transform: 'translateX(0px)' }
      ], { duration: dur(1050), easing: EASE_BOOK, fill: 'forwards' }));
    }
    await Promise.all(anims.map((a) => a.finished));

    els.book.style.transform = 'translateX(0px)';
    anims.forEach((a) => a.cancel());
    els.pageLeft.style.visibility = '';
    els.cover.style.display = 'none';
    els.bookView.classList.add('is-ready');
    state.busy = false;
    const first = els.pageRight.querySelector('.mini-card') || els.pageLeft.querySelector('.mini-card');
    if (first) first.focus({ preventScroll: true });
  }

  async function closeBinder() {
    if (state.busy || state.view !== 'book') return;
    state.busy = true;
    const binder = currentBinder();
    const L = state.layout;
    els.bookView.classList.remove('is-ready');

    if (binder && !L.single) {
      els.coverBack.innerHTML = '';
      els.coverBack.appendChild(buildPageContent(binder, pagesOfSpread(state.spread).left));
    }
    els.cover.style.display = '';
    els.pageLeft.style.visibility = 'hidden';
    const closedShift = L.single ? 0 : -L.pageW / 2;
    const coverKeys = L.single
      ? [
        { transform: 'translateZ(1px) rotateY(-180deg)', opacity: 0 },
        { transform: 'translateZ(1px) rotateY(-110deg)', opacity: 1, offset: 0.4 },
        { transform: 'translateZ(1px) rotateY(0deg)', opacity: 1 }
      ]
      : [
        { transform: 'translateZ(1px) rotateY(-180deg)' },
        { transform: 'translateZ(1px) rotateY(0deg)' }
      ];
    const anims = [els.cover.animate(coverKeys, { duration: dur(800), easing: EASE_BOOK, fill: 'forwards' })];
    if (!L.single) {
      anims.push(els.book.animate([
        { transform: 'translateX(0px)' },
        { transform: `translateX(${closedShift}px)` }
      ], { duration: dur(800), easing: EASE_BOOK, fill: 'forwards' }));
    }
    await Promise.all(anims.map((a) => a.finished));
    els.bookView.classList.add('is-closed');

    // 棚へ戻す
    els.shelf.getAnimations().forEach((a) => a.cancel());
    els.shelf.classList.remove('is-hidden');
    renderShelf();
    const tile = els.shelf.querySelector(`.binder[data-key="${CSS.escape(state.openBinderKey || '')}"] .binder-book`);
    let target = 'translate(0, 60px) scale(0.4)';
    if (tile) {
      const fr = els.fly.getBoundingClientRect();
      const tr = tile.getBoundingClientRect();
      const s = tr.width / L.pageW;
      // fly のアニメーション原点（中心）は閉じた本の中心と一致
      target = `translate(${tr.left + tr.width / 2 - (fr.left + fr.width / 2)}px, ${tr.top + tr.height / 2 - (fr.top + fr.height / 2)}px) scale(${s}) rotateY(-14deg)`;
      tile.style.visibility = 'hidden';
    }
    const shelfIn = els.shelf.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur(420), fill: 'forwards' });
    await els.fly.animate([{ transform: 'none' }, { transform: target }], { duration: dur(480), easing: EASE_OUT, fill: 'forwards' }).finished;
    if (tile) tile.style.visibility = '';

    els.bookView.classList.remove('is-active', 'is-closed');
    anims.forEach((a) => a.cancel());
    els.fly.getAnimations().forEach((a) => a.cancel());
    shelfIn.finished.then(() => shelfIn.cancel());
    els.book.style.transform = '';
    els.cover.style.display = '';
    els.pageLeft.style.visibility = '';
    state.view = 'shelf';
    state.openBinderKey = null;
    state.busy = false;
  }

  function makeLeaf(direction, frontContent, backContent) {
    const leaf = h('div', `leaf ${direction === 1 ? 'from-right' : 'from-left'}`);
    const front = h('div', 'leaf-face front page-surface');
    const back = h('div', 'leaf-face back page-surface');
    if (frontContent) front.appendChild(frontContent);
    if (backContent) back.appendChild(backContent);
    leaf.appendChild(front);
    leaf.appendChild(back);
    els.book.appendChild(leaf);
    return leaf;
  }

  async function turn(dir) {
    if (state.busy || state.view !== 'book') return;
    const binder = currentBinder();
    if (!binder) return;
    const total = spreadCount(binder);
    const to = state.spread + dir;
    if (to < 0 || to >= total) return;
    state.busy = true;
    const L = state.layout;
    const fromP = pagesOfSpread(state.spread);
    const toP = pagesOfSpread(to);
    const D = dur(720);

    if (L.single) {
      if (dir === 1) {
        const leaf = makeLeaf(1, buildPageContent(binder, fromP.right), null);
        fillPage(els.pageRight, binder, toP.right);
        await leaf.animate([
          { transform: 'translateZ(1px) rotateY(0deg)', opacity: 1 },
          { transform: 'translateZ(1px) rotateY(-120deg)', opacity: 1, offset: 0.65 },
          { transform: 'translateZ(1px) rotateY(-180deg)', opacity: 0 }
        ], { duration: D, easing: EASE_BOOK, fill: 'forwards' }).finished;
        leaf.remove();
      } else {
        const leaf = makeLeaf(1, buildPageContent(binder, toP.right), null);
        await leaf.animate([
          { transform: 'translateZ(1px) rotateY(-180deg)', opacity: 0 },
          { transform: 'translateZ(1px) rotateY(-120deg)', opacity: 1, offset: 0.35 },
          { transform: 'translateZ(1px) rotateY(0deg)', opacity: 1 }
        ], { duration: D, easing: EASE_BOOK, fill: 'forwards' }).finished;
        fillPage(els.pageRight, binder, toP.right);
        leaf.remove();
      }
    } else if (dir === 1) {
      const leaf = makeLeaf(1, buildPageContent(binder, fromP.right), buildPageContent(binder, toP.left));
      fillPage(els.pageRight, binder, toP.right);
      await leaf.animate([
        { transform: 'translateZ(1px) rotateY(0deg)' },
        { transform: 'translateZ(1px) rotateY(-180deg)' }
      ], { duration: D, easing: EASE_BOOK, fill: 'forwards' }).finished;
      fillPage(els.pageLeft, binder, toP.left);
      leaf.remove();
    } else {
      const leaf = makeLeaf(-1, buildPageContent(binder, fromP.left), buildPageContent(binder, toP.right));
      fillPage(els.pageLeft, binder, toP.left);
      await leaf.animate([
        { transform: 'translateZ(1px) rotateY(0deg)' },
        { transform: 'translateZ(1px) rotateY(180deg)' }
      ], { duration: D, easing: EASE_BOOK, fill: 'forwards' }).finished;
      fillPage(els.pageRight, binder, toP.right);
      leaf.remove();
    }
    state.spread = to;
    updateToolbar();
    state.busy = false;
  }

  // ------------------------------------------
  // カード選択: ポケットから取り出す → 3Dビューアへ
  // ------------------------------------------
  async function selectCard(card, cardEl) {
    if (state.busy) return;
    // 未保存の変更がある場合など、呼び出し側が切替を拒否したら何もしない
    if (state.handlers.beforeSelect && state.handlers.beforeSelect(card) === false) return;
    state.busy = true;
    markSeen(card.id);
    state.activeId = card.id;

    const rect = cardEl.getBoundingClientRect();
    const clone = h('div', 'card-pull');
    clone.style.left = `${rect.left}px`;
    clone.style.top = `${rect.top}px`;
    clone.style.width = `${rect.width}px`;
    clone.style.height = `${rect.height}px`;
    const img = h('img');
    img.src = cardEl.querySelector('.mini-art img')?.src || '';
    img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block';
    clone.appendChild(img);
    const flash = h('div', 'card-pull-flash');
    document.body.appendChild(flash);
    document.body.appendChild(clone);
    cardEl.style.visibility = 'hidden';

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const tw = Math.min(330, vw * 0.76, (vh * 0.58) / 1.4);
    const s = tw / rect.width;
    const dx = vw / 2 - (rect.left + rect.width / 2);
    const dy = vh / 2 - (rect.top + rect.height / 2);
    clone.style.transformOrigin = '50% 50%';

    // 先にビューア側の読み込みを開始（裏で処理）
    const loading = Promise.resolve(state.handlers.onSelect ? state.handlers.onSelect(card) : null).catch(() => null);

    flash.animate([{ opacity: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], { duration: dur(900) });
    await clone.animate([
      { transform: 'perspective(900px) translate(0, 0) scale(1) rotateY(0deg)' },
      { transform: `perspective(900px) translate(${dx * 0.15}px, ${-rect.height * 0.55}px) scale(1.35) rotate(-5deg)`, offset: 0.3 },
      { transform: `perspective(900px) translate(${dx}px, ${dy}px) scale(${s}) rotateY(360deg)` }
    ], { duration: dur(820), easing: EASE_OUT, fill: 'forwards' }).finished;

    await close({ keepBusy: true });
    await Promise.race([loading, new Promise((r) => setTimeout(r, 1200))]);
    await clone.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur(380), fill: 'forwards' }).finished;
    clone.remove();
    flash.remove();
    cardEl.style.visibility = '';
    state.busy = false;
  }

  // ------------------------------------------
  // 開閉
  // ------------------------------------------
  async function open() {
    if (!els) return;
    if (state.isOpen) return;
    state.isOpen = true;
    state.view = 'shelf';
    state.openBinderKey = null;
    els.bookView.classList.remove('is-active', 'is-ready', 'is-closed');
    els.shelf.classList.remove('is-hidden');
    els.shelf.getAnimations().forEach((a) => a.cancel());
    els.root.classList.remove('is-closing');
    els.root.classList.add('is-open');
    document.body.classList.add('vault-open');
    renderShelf();
    // 新しく生成された画像アセットを反映
    const files = Array.from(new Set(state.binders.map(coverFile)));
    const before = files.map((f) => state.availableArt.get(f) === true);
    const after = await Promise.all(files.map((f) => probeArt(f)));
    if (after.some((ok, i) => ok !== before[i]) && state.view === 'shelf' && !state.busy) renderShelf();
  }

  async function close(opts = {}) {
    if (!state.isOpen) return;
    if (state.busy && !opts.keepBusy) return;
    els.root.classList.add('is-closing');
    await new Promise((r) => setTimeout(r, dur(280)));
    els.root.classList.remove('is-open', 'is-closing');
    els.bookView.classList.remove('is-active', 'is-ready', 'is-closed');
    els.shelf.classList.remove('is-hidden');
    els.shelf.getAnimations().forEach((a) => a.cancel());
    els.book.style.transform = '';
    els.cover.style.display = '';
    els.pageLeft.style.visibility = '';
    document.body.classList.remove('vault-open');
    state.isOpen = false;
    state.view = 'shelf';
    state.openBinderKey = null;
    if (state.handlers.onClose) state.handlers.onClose();
  }

  function isOpen() {
    return state.isOpen;
  }

  // ------------------------------------------
  // データ更新（SSEでカードが増減した時）
  // ------------------------------------------
  function update(cards, activeId) {
    state.cards = Array.isArray(cards) ? cards.slice() : [];
    state.loaded = true;
    if (activeId !== undefined) state.activeId = activeId;
    if (!state.seen) {
      state.seen = new Set(state.cards.map((c) => c.id));
      saveSeen();
    }
    state.binders = buildBinders(state.cards);
    if (!els || !state.isOpen || state.busy) return;
    if (state.view === 'shelf') {
      renderShelf();
    } else if (state.view === 'book') {
      const binder = currentBinder();
      if (!binder || !binder.cards.length) {
        closeBinder();
      } else {
        renderSpreadStatic();
      }
    }
  }

  function setActive(id) {
    state.activeId = id;
  }

  function onKeyDown(e) {
    if (!state.isOpen) return;
    if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (state.view === 'book') closeBinder();
      else close();
    } else if (state.view === 'book' && ['+', '=', ';', '-', '_'].includes(e.key)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      stepDensity(e.key === '-' || e.key === '_' ? -1 : 1);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (state.view === 'book') turn(e.key === 'ArrowRight' ? 1 : -1);
    }
  }

  let resizeTimer = null;
  function onResize() {
    if (!state.isOpen || state.view !== 'book') return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.busy) return;
      const wasSingle = state.layout && state.layout.single;
      const firstPage = state.layout ? pagesOfSpread(state.spread)[wasSingle ? 'right' : 'left'] : 0;
      applyLayout();
      state.spread = Math.floor(firstPage / state.layout.pagesPerView);
      renderSpreadStatic();
    }, 150);
  }

  function init(opts = {}) {
    if (els) return;
    state.handlers.onSelect = opts.onSelect || null;
    state.handlers.beforeSelect = opts.beforeSelect || null;
    state.handlers.onOpenList = opts.onOpenList || null;
    state.handlers.onClose = opts.onClose || null;
    state.handlers.onToggleFavorite = opts.onToggleFavorite || null;
    state.seen = loadSeen();
    try {
      const saved = Number(localStorage.getItem(DENSITY_KEY));
      if (DENSITIES.some((d) => d.per === saved)) state.density = saved;
    } catch (_) { /* ignore */ }
    els = buildDom();
    applyLayout();
    applyDensityVars();
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    // 表紙アセットを先読み
    Array.from(new Set(BINDER_DEFS.map((d) => `binder-${d.key}.jpg`))).forEach((f) => probeArt(f));
  }

  window.CollectionVault = { init, update, open, close, isOpen, setActive, categorize, markSeen };
})();
