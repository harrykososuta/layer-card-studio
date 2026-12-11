(function () {
  'use strict';

  // ==========================================
  // 1. DOM参照と状態管理
  // ==========================================
  const cardRig = document.getElementById('cardRig');
  const sceneContainer = document.getElementById('sceneContainer');
  const holoGlare = document.getElementById('holoGlare');
  const cardFrame = document.getElementById('cardFrame');
  const cardUiFront = document.getElementById('cardUiFront');
  const particlesLayer = document.getElementById('particlesLayer');
  const collectionDrawer = document.getElementById('collectionDrawer');
  const layerPanel = document.getElementById('layerPanel');
  const aiModal = document.getElementById('aiModal');
  const metaModal = document.getElementById('metaModal');
  const toastBanner = document.getElementById('toastBanner');
  const hiddenFileInput = document.getElementById('hiddenFileInput');
  const multiFileInput = document.getElementById('multiFileInput');

  const layerDefs = [
    { key: 'fg',   id: 'layerFg',   imgId: 'imgLayerFg',   label: '5. 最前景（葉・演出）', extrude: 6, sliceStep: 0.95, canScale: true },
    { key: 'hero', id: 'layerHero', imgId: 'imgLayerHero', label: '4. 主役（生き物）',     extrude: 9, sliceStep: 1.05, canScale: true },
    { key: 'log',  id: 'layerLog',  imgId: 'imgLayerLog',  label: '3. 足場（倒木・枝）',   extrude: 9, sliceStep: 1.1,  canScale: true },
    { key: 'mid',  id: 'layerMid',  imgId: 'imgLayerMid',  label: '2. 中景（幹・シダ）',   extrude: 7, sliceStep: 1.05, canScale: true },
    { key: 'bg',   id: 'layerBg',   imgId: 'imgLayerBg',   label: '1. 背景（環境・森）',   extrude: 0, sliceStep: 0,    canScale: false }
  ];

  const layerState = {
    fg:   { rawSrc: '', src: '', file: '', chroma: 'auto', x: 0, y: 0, scale: 1, visible: true, prompt: '', dirtyImage: false },
    hero: { rawSrc: '', src: '', file: '', chroma: 'auto', x: 0, y: 0, scale: 1, visible: true, prompt: '', dirtyImage: false },
    log:  { rawSrc: '', src: '', file: '', chroma: 'auto', x: 0, y: 0, scale: 1, visible: true, prompt: '', dirtyImage: false },
    mid:  { rawSrc: '', src: '', file: '', chroma: 'auto', x: 0, y: 0, scale: 1, visible: true, prompt: '', dirtyImage: false },
    bg:   { rawSrc: '', src: '', file: '', chroma: 'none', x: 0, y: 0, scale: 1, visible: true, prompt: '', dirtyImage: false }
  };

  let rotX = -10;
  let rotY = 18;
  let targetRotX = -10;
  let targetRotY = 18;
  let currentDepthScale = 1.15;
  let isExplodedMode = false;
  let currentWallStyle = 'crystal';
  let isDragging = false;
  let activePointerId = null;
  let prevX = 0;
  let prevY = 0;
  let swayTime = 0;
  let lastIsBack = false;

  let currentPresetKey = 'ruriboshi';
  let currentMeta = null;
  let currentMapMode = 'jp';
  let currentUploadTargetKey = null;
  let toastTimer = null;
  let isInitialized = false;

  // ローカルDB状態
  let dbCards = [];
  let knownCardIds = new Set();
  let activeCardId = null; // null の場合は未保存カード（プリセットや手持ち写真）
  let activeCardSource = 'local-db';
  let hasUnsavedChanges = false;
  // 自分の保存・削除が起こしたSSE通知を無視する期限（ms）。失敗時は0に戻す
  let suppressSseUntil = 0;
  // カード表示の世代番号（古い読み込みが後から上書きしないように）
  let viewToken = 0;
  // コレクション棚のフィルタ＆グループ表示状態
  let activeCategoryFilter = 'all'; // 'all' | 'favorites' | <category-key>
  let isGroupByCategory = false;
  // GitHub Pages等の静的ホスティング検出（/api/cards不可時にcards-index.jsonへ自動フォールバック）
  let isStaticMode = false;
  const STATIC_FAVS_KEY = 'lcs-static-favs-v1';

  function loadStaticFavOverrides() {
    try {
      return JSON.parse(localStorage.getItem(STATIC_FAVS_KEY) || '{}') || {};
    } catch (_) {
      return {};
    }
  }

  function saveStaticFavOverride(id, fav) {
    try {
      const map = loadStaticFavOverrides();
      map[id] = Boolean(fav);
      localStorage.setItem(STATIC_FAVS_KEY, JSON.stringify(map));
    } catch (_) { /* ignore */ }
  }

  function confirmDiscardChanges() {
    if (!hasUnsavedChanges) return true;
    return window.confirm('未保存の変更があります。破棄して切り替えますか？');
  }

  function showToast(msg, duration = 2800) {
    if (!toastBanner) return;
    toastBanner.textContent = msg;
    toastBanner.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastBanner.classList.remove('is-show'), duration);
  }

  function markDirty(dirty = true) {
    hasUnsavedChanges = dirty;
    const btn = document.getElementById('btnSaveToDb');
    const lbl = document.getElementById('saveBtnLabel');
    const showTopSave = !isStaticMode && (dirty || !activeCardId);
    if (btn) {
      btn.classList.toggle('hidden', !showTopSave);
      btn.classList.toggle('flex', showTopSave);
      btn.classList.toggle('save-dirty-glow', showTopSave);
    }
    if (lbl) lbl.textContent = activeCardId ? '保存*' : '新規保存';
  }

  // ==========================================
  // 2. 標準プリセット情報（Wikimediaフォールバック兼用）
  // ==========================================
  const PRESETS = {
    ruriboshi: {
      title: 'ルリボシカミキリ',
      headerTitle: 'ルリボシカミキリの森',
      latin: 'Rosalia batesi',
      fullLatin: 'Rosalia batesi Harold, 1877',
      badge: '虫',
      rarity: '★★★☆☆',
      skill: '碧瑠璃の羽音',
      size: '20-30mm',
      serial: 'JP-FOREST-001',
      desc: '日本固有種。初夏のブナ原生林で倒木に集まり、鮮やかな瑠璃色の翅と長い触角を揺らす森の宝石。',
      no: 'No.001',
      family: 'カミキリムシ科',
      season: '6月〜8月 / ブナ帯',
      ecology: '鮮やかな空色のビロード状の微毛と黒い斑紋が特徴。ブナやカエデの倒木や伐採木に集まり、木漏れ日の中で美しく輝く日本固有種です。',
      mapJpLabel: '日本固有種（北海道〜九州の山地ブナ帯）',
      mapWorldLabel: '日本列島固有種（本州・四国・九州・北海道）',
      livesInJapan: true,
      defaultMapMode: 'jp',
      highlightCountryIds: ['392'],
      wikiFiles: {
        bg: 'File:Bijinbayashi_means_beautiful_forest.jpg',
        mid: 'File:Fagus_crenata_trunk.jpg',
        log: 'File:Hoh_Rainforest,_mossy_log_tree_NPS_Photo_(16680304244).jpg',
        hero: 'File:Rosalia_batesi_s1.JPG',
        fg: 'File:Fagus_crenata_leaves_front.JPG'
      },
      accent: '#38bdf8',
      jpPoints: [[141.3, 43.0], [140.7, 40.8], [139.9, 38.2], [138.2, 36.6], [136.8, 35.8], [134.2, 35.2], [133.4, 33.8], [131.0, 32.8]],
      worldPoints: [[138.5, 36.5], [141.2, 43.0], [131.1, 32.8]]
    },
    oomurasaki: {
      title: 'オオムラサキ',
      headerTitle: 'オオムラサキの雑木林',
      latin: 'Sasakia charonda',
      fullLatin: 'Sasakia charonda (Hewitson, 1863)',
      badge: '蝶',
      rarity: '★★★★☆',
      skill: '紫紺の飛翔',
      size: '開張100mm',
      serial: 'JP-FOREST-002',
      desc: '日本の国蝶。クヌギやコナラの樹液に集まり、太陽の光を浴びて青紫色の構造色が妖艶に煌めく大型のタテハチョウ。',
      no: 'No.002',
      family: 'タテハチョウ科',
      season: '6月〜8月 / クヌギ林',
      ecology: 'オスの翅表は角度によって深みのある青紫色に輝く構造色を持ちます。里山の雑木林で樹液を吸い、力強く羽ばたきます。',
      mapJpLabel: '北海道〜九州（里山・落葉広葉樹林）',
      mapWorldLabel: '東アジア（日本・朝鮮半島・中国東部）',
      livesInJapan: true,
      defaultMapMode: 'jp',
      highlightCountryIds: ['392', '410', '408', '156', '158'],
      wikiFiles: {
        bg: 'File:Fagus_crenata_in_Mount_Mominuka.jpg',
        mid: 'File:Fagus_crenata_trunk.jpg',
        log: 'File:Fallen_Mossy_Log_on_the_Mount_Pulag_Forest_Trail.jpg',
        hero: 'File:Sasakia_charonda_845882.jpg',
        fg: 'File:Fagus_crenata_leaves_front.JPG'
      },
      accent: '#818cf8',
      jpPoints: [[141.4, 43.2], [140.4, 38.5], [138.5, 36.2], [136.9, 35.2], [135.4, 34.8], [132.5, 34.5], [130.6, 33.1]],
      worldPoints: [[138.5, 36.2], [127.0, 37.5], [118.0, 32.0]]
    },
    amagaeru: {
      title: 'ニホンアマガエル',
      headerTitle: '雨上がりの翠葉',
      latin: 'Dryophytes japonicus',
      fullLatin: 'Dryophytes japonicus (Günther, 1859)',
      badge: '両',
      rarity: '★★☆☆☆',
      skill: '翠玉の共鳴',
      size: '30-45mm',
      serial: 'JP-WATER-003',
      desc: '艶やかなエメラルドグリーンの皮膚を持ち、葉の上や苔むした枝先で雨粒を浴びて鳴く身近な森の住人。',
      no: 'No.003',
      family: 'アマガエル科',
      season: '4月〜10月 / 湿潤林',
      ecology: '周囲の環境に合わせて体色を緑から褐色へと変化させることができます。指先の吸盤で垂直な葉や樹皮にも自在に張り付きます。',
      mapJpLabel: '北海道〜九州・周辺離島に広く生息',
      mapWorldLabel: '東アジア全域（日本・朝鮮半島・中国北東部）',
      livesInJapan: true,
      defaultMapMode: 'jp',
      highlightCountryIds: ['392', '410', '408', '156', '496', '643'],
      wikiFiles: {
        bg: 'File:Bijinbayashi_means_beautiful_forest.jpg',
        mid: 'File:Fagus_crenata_trunk.jpg',
        log: 'File:Hoh_Rainforest,_mossy_log_tree_NPS_Photo_(16680304244).jpg',
        hero: 'File:Hyla_japonica_sep01.jpg',
        fg: 'File:Fagus_crenata_leaves_front.JPG'
      },
      accent: '#4ade80',
      jpPoints: [[142.2, 43.6], [140.9, 39.7], [139.7, 35.7], [136.9, 35.1], [135.5, 34.6], [133.2, 33.6], [130.5, 32.1]],
      worldPoints: [[139.0, 36.0], [127.5, 37.0], [122.0, 42.0]]
    },
    shimaenaga: {
      title: 'シマエナガ',
      headerTitle: '白樺の森の雪妖精',
      latin: 'Aegithalos caudatus',
      fullLatin: 'Aegithalos caudatus japonicus',
      badge: '鳥',
      rarity: '★★★★★',
      skill: '粉雪のさえずり',
      size: '約14cm',
      serial: 'JP-SNOW-004',
      desc: '真っ白でふわふわな羽毛と愛らしいつぶらな瞳から「雪の妖精」と呼ばれる、北海道の白樺林に暮らす小鳥。',
      no: 'No.004',
      family: 'エナガ科',
      season: '通年（冬に群れで移動）',
      ecology: '北海道のみに生息する亜種で、本州のエナガと異なり頭部全体が真っ白です。冬季は10羽ほどの群れで樹皮の虫を探します。',
      mapJpLabel: '北海道全域（平地〜山地の森林）',
      mapWorldLabel: 'ユーラシア北部全域（亜種シマエナガは北海道）',
      livesInJapan: true,
      defaultMapMode: 'jp',
      highlightCountryIds: ['392', '643', '156', '496', '398', '246', '752', '276', '250', '826'],
      wikiFiles: {
        bg: 'File:Fagus_crenata_and_snow_in_Mount_Nobuse.jpg',
        mid: 'File:Fagus_crenata_trunk.jpg',
        log: 'File:Fallen_Mossy_Log_on_the_Mount_Pulag_Forest_Trail.jpg',
        hero: 'File:Aegithalos_caudatus_japonicus_-_National_Museum_of_Nature_and_Science,_Tokyo_-_DSC07062.JPG',
        fg: 'File:Fagus_crenata_leaves_front.JPG'
      },
      accent: '#7dd3fc',
      jpPoints: [[141.3, 43.1], [142.4, 43.8], [144.3, 43.0], [143.2, 42.6], [140.7, 41.8]],
      worldPoints: [[142.5, 43.5], [105.0, 56.0], [60.0, 58.0]]
    }
  };

  // ==========================================
  // 3. ローカルDB API & リアルタイム同期 (SSE)
  // ==========================================
  const FALLBACK_CAT_DEFS = [
    { key: 'insect', name: '昆虫図鑑',         short: '昆虫',       emblem: '虫', accent: '#4ade80', badges: ['虫', '蝶', '蛾', '甲', '蜂', '蟲'], re: /(ムシ|チョウ|ガ科|トンボ|バッタ|セミ|ハチ|アリ|カブト|クワガタ|カミキリ|タテハ|アゲハ|シジミ|昆虫|insect|beetle|butterfly|moth)/i },
    { key: 'bird',   name: '鳥類図鑑',         short: '鳥類',       emblem: '鳥', accent: '#7dd3fc', badges: ['鳥', '禽'], re: /(鳥|ドリ|エナガ|カワセミ|フクロウ|ワシ|タカ|スズメ|ツル|サギ|bird|aves)/i },
    { key: 'mammal', name: '哺乳類図鑑',       short: '哺乳類',     emblem: '獣', accent: '#f59e0b', badges: ['獣', '哺'], re: /(哺乳|イヌ科|ネコ科|クマ|シカ|リス|ウサギ|サル|コウモリ|mammal)/i },
    { key: 'herp',   name: '両生・爬虫類図鑑', short: '両生・爬虫', emblem: '両', accent: '#2dd4bf', badges: ['両', '爬', '蛙', '蛇', '亀'], re: /(ガエル|カエル|イモリ|サンショウウオ|トカゲ|ヘビ|カメ|ヤモリ|amphibia|reptil|frog|lizard|snake)/i },
    { key: 'aqua',   name: '水の生き物図鑑',   short: '水生',       emblem: '魚', accent: '#38bdf8', badges: ['魚', '貝', '海', '水', '蟹', '甲殻'], re: /(魚|サケ|メダカ|クラゲ|カニ|エビ|イカ|タコ|貝|サンゴ|fish|crab|coral)/i },
    { key: 'flora',  name: '植物・菌類図鑑',   short: '植物・菌',   emblem: '花', accent: '#a3e635', badges: ['花', '菌', '草', '木', '植', '苔', '茸'], re: /(植物|花|草|樹|木|キノコ|菌|コケ|シダ|plant|flower|fung|moss)/i },
    { key: 'scene',  name: '風景・幻想図鑑',   short: '風景・幻想', emblem: '景', accent: '#a78bfa', badges: ['景', '幻', '星', '空', '神', '竜'], re: /(風景|景色|幻想|伝説|ドラゴン|竜|神話|scenery|fantasy|myth)/i },
    { key: 'other',  name: 'その他の図鑑',     short: 'その他',     emblem: '他', accent: '#e2c686', badges: [], re: null }
  ];

  function resolveCardCategory(card) {
    if (window.CollectionVault && typeof window.CollectionVault.categorize === 'function') {
      const cat = window.CollectionVault.categorize(card);
      if (cat) {
        return {
          ...cat,
          short: cat.name.replace(/図鑑$/, '').replace(/類$/, (s) => (cat.name.length <= 4 ? s : ''))
        };
      }
    }
    const m = card?.meta || {};
    const col = String(m.collection || '').trim();
    if (col) {
      const lower = col.toLowerCase();
      const hit = FALLBACK_CAT_DEFS.find((d) => d.key === lower || d.name === col || d.short === col);
      if (hit) return hit;
      return { key: `custom-${col}`, name: /図鑑$/.test(col) ? col : `${col}図鑑`, short: col.replace(/図鑑$/, ''), emblem: Array.from(col)[0] || '★', accent: m.accent || '#f472b6' };
    }
    const badge = String(m.badge || '').trim();
    if (badge) {
      const byBadge = FALLBACK_CAT_DEFS.find((d) => d.badges.some((b) => badge.includes(b)));
      if (byBadge) return byBadge;
    }
    const hay = `${m.family || ''} ${m.title || ''} ${m.latin || ''} ${m.headerTitle || ''}`;
    const byWord = FALLBACK_CAT_DEFS.find((d) => d.re && d.re.test(hay));
    return byWord || FALLBACK_CAT_DEFS[FALLBACK_CAT_DEFS.length - 1];
  }

  function updateActiveFavoriteUI() {
    const activeCard = dbCards.find((c) => c.id === activeCardId) || null;
    const isFav = Boolean(activeCard?.favorite);
    const canFav = Boolean(activeCard);

    const topBtn = document.getElementById('btnTopbarFav');
    if (topBtn) {
      topBtn.textContent = isFav ? '★' : '☆';
      topBtn.classList.toggle('is-fav', isFav);
      topBtn.setAttribute('aria-pressed', String(isFav));
      topBtn.disabled = !canFav;
      topBtn.style.opacity = canFav ? '' : '0.35';
    }

    const panelBtn = document.getElementById('btnPanelFav');
    if (panelBtn) {
      panelBtn.classList.toggle('is-fav', isFav);
      panelBtn.setAttribute('aria-pressed', String(isFav));
      panelBtn.disabled = !canFav;
      panelBtn.style.opacity = canFav ? '' : '0.4';
      const iconEl = panelBtn.querySelector('.fav-star-icon');
      const lblEl = panelBtn.querySelector('.fav-pill-label');
      if (iconEl) iconEl.textContent = isFav ? '★' : '☆';
      if (lblEl) lblEl.textContent = isFav ? 'お気に入り済' : 'お気に入り';
    }

    const catPill = document.getElementById('backCategoryPill');
    if (catPill) {
      const cat = resolveCardCategory(activeCard || { meta: currentMeta || {} });
      catPill.innerHTML = '';
      const dot = document.createElement('span');
      dot.className = 'w-1.5 h-1.5 rounded-full flex-shrink-0';
      dot.style.background = cat.accent || '#34d399';
      const lbl = document.createElement('span');
      lbl.textContent = cat.name;
      catPill.appendChild(dot);
      catPill.appendChild(lbl);
    }
  }

  async function toggleCardFavorite(cardOrId) {
    const id = typeof cardOrId === 'string' ? cardOrId : cardOrId?.id;
    if (!id) {
      showToast('先に「DB保存」してからお気に入り登録してください');
      return;
    }
    const card = dbCards.find((c) => c.id === id);
    if (!card) return;
    const nextFav = !card.favorite;
    card.favorite = nextFav;
    updateActiveFavoriteUI();
    renderCollectionList();
    if (window.CollectionVault) window.CollectionVault.update(dbCards, activeCardId);

    if (isStaticMode) {
      saveStaticFavOverride(id, nextFav);
      const title = card.meta?.title || id;
      showToast(nextFav ? `★「${title}」をお気に入りに登録しました` : `「${title}」のお気に入りを解除しました`, 2200);
      return;
    }

    try {
      suppressSseUntil = Date.now() + 10000;
      const res = await fetch(`./api/cards/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ favorite: nextFav })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data?.card) {
        const idx = dbCards.findIndex((c) => c.id === id);
        if (idx >= 0) dbCards[idx] = data.card;
      }
      suppressSseUntil = Date.now() + 1200;
      updateActiveFavoriteUI();
      renderCollectionList();
      if (window.CollectionVault) window.CollectionVault.update(dbCards, activeCardId);
      const title = card.meta?.title || id;
      showToast(nextFav ? `★「${title}」をお気に入りに登録しました` : `「${title}」のお気に入りを解除しました`, 2200);
    } catch (err) {
      card.favorite = !nextFav;
      suppressSseUntil = 0;
      updateActiveFavoriteUI();
      renderCollectionList();
      if (window.CollectionVault) window.CollectionVault.update(dbCards, activeCardId);
      showToast('お気に入り更新エラー: ' + err.message);
    }
  }

  function renderCategoryFilterBar() {
    const bar = document.getElementById('categoryFilterBar');
    if (!bar) return;

    const favCount = dbCards.filter((c) => c.favorite).length;
    const catCounts = new Map();
    dbCards.forEach((c) => {
      const cat = resolveCardCategory(c);
      if (!catCounts.has(cat.key)) catCounts.set(cat.key, { cat, count: 0 });
      catCounts.get(cat.key).count++;
    });

    // 選択中カテゴリが空になったら「すべて」へ戻す（お気に入りは0件でも確認できるよう維持）
    if (activeCategoryFilter !== 'all' && activeCategoryFilter !== 'favorites' && !catCounts.has(activeCategoryFilter)) {
      activeCategoryFilter = 'all';
    }

    bar.innerHTML = '';

    const addPill = (key, label, count, opts = {}) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cat-pill${activeCategoryFilter === key ? ' is-active' : ''}${opts.isFav ? ' is-fav' : ''}`;
      if (opts.dotColor) {
        const dot = document.createElement('span');
        dot.className = 'cat-dot';
        dot.style.background = opts.dotColor;
        btn.appendChild(dot);
      }
      const txt = document.createElement('span');
      txt.textContent = label;
      btn.appendChild(txt);
      const cnt = document.createElement('span');
      cnt.className = 'cat-cnt';
      cnt.textContent = String(count);
      btn.appendChild(cnt);

      btn.addEventListener('click', () => {
        activeCategoryFilter = key;
        renderCollectionList();
      });
      bar.appendChild(btn);
    };

    addPill('all', 'すべて', dbCards.length);
    addPill('favorites', '★ お気に入り', favCount, { isFav: true });
    catCounts.forEach(({ cat, count }) => {
      addPill(cat.key, cat.short || cat.name, count, { dotColor: cat.accent });
    });
  }

  async function fetchDbCards() {
    let data = null;
    if (!isStaticMode) {
      try {
        const res = await fetch('./api/cards', { cache: 'no-store' });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          data = await res.json();
        }
      } catch (_) {
        // 静的サイト環境へフォールバック
      }
    }
    if (!data) {
      const staticRes = await fetch('./cards-index.json', { cache: 'no-store' });
      if (!staticRes.ok) throw new Error('カード一覧の読み込みに失敗しました');
      data = await staticRes.json();
      if (!isStaticMode) {
        isStaticMode = true;
        const dot = document.getElementById('liveSyncDot');
        if (dot) {
          dot.className = 'inline-block w-1.5 h-1.5 rounded-full bg-sky-400 shadow-[0_0_6px_#38bdf8]';
          dot.title = 'GitHub Pages 公開ギャラリー';
        }
        const savePanelBtn = document.getElementById('btnPanelSaveDb');
        if (savePanelBtn) savePanelBtn.style.display = 'none';
      }
      const favOverrides = loadStaticFavOverrides();
      if (Array.isArray(data.cards)) {
        data.cards.forEach((c) => {
          if (Object.prototype.hasOwnProperty.call(favOverrides, c.id)) {
            c.favorite = Boolean(favOverrides[c.id]);
          }
        });
      }
    }
    dbCards = Array.isArray(data.cards) ? data.cards : [];
    const badge = document.getElementById('dbCountBadge');
    if (badge) badge.textContent = String(dbCards.length);
    const hasMulti = dbCards.length > 1;
    document.getElementById('btnPrevCard')?.classList.toggle('is-hidden', !hasMulti);
    document.getElementById('btnNextCard')?.classList.toggle('is-hidden', !hasMulti);
    renderCollectionList();
    updateActiveFavoriteUI();
    // コレクション図鑑（バインダー）へ自動振り分けして反映
    if (window.CollectionVault) window.CollectionVault.update(dbCards, activeCardId);
    return dbCards;
  }

  function renderCollectionList() {
    renderCategoryFilterBar();
    const listEl = document.getElementById('dbCardList');
    if (!listEl) return;
    const query = (document.getElementById('collectionSearchInput')?.value || '').trim().toLowerCase();

    const filtered = dbCards.filter((card) => {
      if (activeCategoryFilter === 'favorites' && !card.favorite) return false;
      if (activeCategoryFilter !== 'all' && activeCategoryFilter !== 'favorites') {
        if (resolveCardCategory(card).key !== activeCategoryFilter) return false;
      }
      if (!query) return true;
      const m = card.meta || {};
      const cat = resolveCardCategory(card);
      const hay = `${card.id} ${m.title} ${m.headerTitle} ${m.latin} ${m.family} ${m.no} ${cat.name}`.toLowerCase();
      return hay.includes(query);
    });

    listEl.innerHTML = '';

    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'bg-black/35 border border-white/10 rounded-xl p-4 text-center space-y-2';
      const emptyTitle = activeCategoryFilter === 'favorites'
        ? 'お気に入りカードはまだありません'
        : (dbCards.length ? '一致するカードがありません' : 'ローカルDBにまだカードがありません');
      const emptyDesc = activeCategoryFilter === 'favorites'
        ? 'カードの「☆」ボタンを押すとお気に入り登録され、ここにまとまります。'
        : 'Antigravityに「〇〇の3Dレイヤーカードを作って」と頼むか、右上の「DB保存」で現在のカードを保存できます。';
      empty.innerHTML = `
        <p class="text-xs text-emerald-200 font-semibold">${emptyTitle}</p>
        <p class="text-[10px] text-emerald-300/75 leading-relaxed">${emptyDesc}</p>
      `;
      listEl.appendChild(empty);
      return;
    }

    const buildTile = (card) => {
      const m = card.meta || {};
      const cat = resolveCardCategory(card);
      const tile = document.createElement('div');
      tile.className = `db-card-tile ${card.id === activeCardId ? 'is-active' : ''}`;

      const thumb = document.createElement('div');
      thumb.className = 'db-thumb-box';
      if (card.layers?.bg?.url) {
        const bgImg = document.createElement('img');
        bgImg.src = card.layers.bg.url;
        bgImg.alt = '';
        thumb.appendChild(bgImg);
      }
      if (card.layers?.hero?.url) {
        const heroBadge = document.createElement('span');
        heroBadge.className = 'absolute bottom-0.5 right-0.5 px-1 rounded bg-black/75 border border-amber-300/40 text-[8px] font-bold text-amber-200';
        heroBadge.textContent = m.badge || '生';
        thumb.appendChild(heroBadge);
      }

      const info = document.createElement('div');
      info.className = 'flex-1 min-w-0';

      const topLine = document.createElement('div');
      topLine.className = 'flex items-center justify-between gap-1';
      const noSpan = document.createElement('span');
      noSpan.className = 'text-[9px] font-mono text-amber-300/90';
      noSpan.textContent = m.no || card.id;
      const catSpan = document.createElement('span');
      catSpan.className = 'text-[8px] px-1.5 py-0.5 rounded-full bg-white/8 text-emerald-100/90 border border-white/12 truncate max-w-[72px]';
      catSpan.style.borderColor = `${cat.accent || '#38bdf8'}55`;
      catSpan.textContent = cat.short || cat.name;
      topLine.appendChild(noSpan);
      topLine.appendChild(catSpan);

      const titleEl = document.createElement('div');
      titleEl.className = 'text-xs font-bold text-emerald-50 font-serif-jp truncate mt-0.5';
      titleEl.textContent = m.title || card.id;

      const subEl = document.createElement('div');
      subEl.className = 'text-[9px] text-emerald-300/75 truncate italic';
      subEl.textContent = m.latin || m.family || '';

      const rareEl = document.createElement('div');
      rareEl.className = 'text-[9px] text-amber-200/90 mt-0.5 flex items-center justify-between';
      const rareSpan = document.createElement('span');
      rareSpan.textContent = m.rarity || '';
      const ratioSpan = document.createElement('span');
      ratioSpan.className = 'text-[8px] text-emerald-300/60';
      ratioSpan.textContent = card.ratio === 'landscape' ? '横4:3' : '縦5:7';
      rareEl.appendChild(rareSpan);
      rareEl.appendChild(ratioSpan);

      info.appendChild(topLine);
      info.appendChild(titleEl);
      info.appendChild(subEl);
      info.appendChild(rareEl);

      const rightCol = document.createElement('div');
      rightCol.className = 'flex flex-col items-center gap-0.5 flex-shrink-0';

      const favBtn = document.createElement('button');
      favBtn.type = 'button';
      favBtn.title = card.favorite ? 'お気に入りを解除' : 'お気に入りに登録';
      favBtn.className = `fav-star-btn${card.favorite ? ' is-fav' : ''}`;
      favBtn.textContent = card.favorite ? '★' : '☆';
      favBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleCardFavorite(card);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.title = 'このカードをDBから削除';
      delBtn.className = 'p-1 rounded-lg bg-white/5 hover:bg-rose-500/35 text-emerald-300/55 hover:text-rose-200 transition';
      delBtn.innerHTML = `<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>`;
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!window.confirm(`「${m.title || card.id}」をローカルDBから削除しますか？`)) return;
        try {
          suppressSseUntil = Date.now() + 60000;
          const res = await fetch(`/api/cards/${encodeURIComponent(card.id)}`, { method: 'DELETE' });
          if (!res.ok) throw new Error('削除に失敗しました');
          suppressSseUntil = Date.now() + 1500;
          knownCardIds.delete(card.id);
          await fetchDbCards();
          if (activeCardId === card.id) {
            activeCardId = null;
            if (dbCards.length) {
              await loadDbCard(dbCards[0], true);
            } else {
              await applyRealPhotoPreset('ruriboshi');
            }
          }
          showToast(`「${m.title || card.id}」を削除しました`);
        } catch (err) {
          suppressSseUntil = 0;
          showToast('削除エラー: ' + err.message);
        }
      });

      rightCol.appendChild(favBtn);
      if (!isStaticMode) rightCol.appendChild(delBtn);

      tile.appendChild(thumb);
      tile.appendChild(info);
      tile.appendChild(rightCol);

      tile.addEventListener('click', () => {
        if (!confirmDiscardChanges()) return;
        loadDbCard(card, true);
        if (window.innerWidth < 1024) collectionDrawer.classList.remove('is-open');
      });
      return tile;
    };

    if (isGroupByCategory && (activeCategoryFilter === 'all' || activeCategoryFilter === 'favorites')) {
      const groups = new Map();
      filtered.forEach((card) => {
        const cat = resolveCardCategory(card);
        if (!groups.has(cat.key)) groups.set(cat.key, { cat, cards: [] });
        groups.get(cat.key).cards.push(card);
      });
      groups.forEach(({ cat, cards }) => {
        const header = document.createElement('div');
        header.className = 'cat-group-header';
        const left = document.createElement('span');
        left.className = 'flex items-center gap-1.5';
        const dot = document.createElement('span');
        dot.className = 'w-2 h-2 rounded-full';
        dot.style.background = cat.accent || '#38bdf8';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = cat.name;
        left.appendChild(dot);
        left.appendChild(nameSpan);
        const cntSpan = document.createElement('span');
        cntSpan.className = 'font-mono text-[9px] text-emerald-300/70';
        cntSpan.textContent = `${cards.length}枚`;
        header.appendChild(left);
        header.appendChild(cntSpan);
        listEl.appendChild(header);
        cards.forEach((card) => listEl.appendChild(buildTile(card)));
      });
    } else {
      filtered.forEach((card) => listEl.appendChild(buildTile(card)));
    }
  }

  async function loadDbCard(card, playPop = true) {
    if (!card) return;
    const myToken = ++viewToken;
    activeCardId = card.id;
    activeCardSource = card.source || 'local-db';
    const meta = { ...(card.meta || {}) };

    // 比率適用
    const isLand = card.ratio === 'landscape';
    document.body.classList.toggle('ratio-landscape', isLand);
    document.getElementById('btnToggleRatio').textContent = isLand ? '横4:3' : '縦5:7';

    // ビュー設定適用
    const v = card.view || {};
    const depthVal = Number.isFinite(Number(v.depthScale)) ? Number(v.depthScale) : 1.15;
    const extrudeVal = Number.isFinite(Number(v.extrudeScale)) ? Number(v.extrudeScale) : 1.0;
    const uiZVal = Number.isFinite(Number(v.uiZ)) ? Number(v.uiZ) : 178;
    applyCardMode(v.cardMode === 'exploded');
    applyWallStyle(v.wallStyle === 'solid' ? 'solid' : 'crystal');

    currentDepthScale = depthVal;
    document.getElementById('depthRange').value = String(depthVal);
    document.documentElement.style.setProperty('--depth-scale', String(depthVal));
    document.getElementById('depthValLabel').textContent = `${depthVal.toFixed(2)}x`;

    document.getElementById('extrudeRange').value = String(extrudeVal);
    document.documentElement.style.setProperty('--extrude-scale', String(extrudeVal));
    document.getElementById('extrudeValLabel').textContent = `${extrudeVal.toFixed(2)}x`;
    document.querySelectorAll('.extrude-stack').forEach((stack) => {
      stack.style.display = extrudeVal <= 0.01 ? 'none' : '';
    });

    document.getElementById('uiZRange').value = String(uiZVal);
    document.documentElement.style.setProperty('--ui-z', `${uiZVal}px`);
    updateUiZLabel(uiZVal);

    setToggleState('toggleUiFront', cardUiFront, v.showUiFront !== false);
    setToggleState('toggleFrame', cardFrame, v.showFrame !== false);
    setToggleState('toggleParticles', particlesLayer, v.showParticles !== false);
    setToggleState('toggleHolo', holoGlare, v.showHolo !== false);

    // テキスト・地図更新
    updateCardTexts(meta);
    updateActiveFavoriteUI();
    const mapMode = (meta.defaultMapMode === 'world' || meta.livesInJapan === false) ? 'world' : 'jp';
    renderGeoMap(mapMode);

    document.getElementById('sourceBadgeText').textContent = `「${meta.title}」の5層画像を処理中...`;

    // 5層画像を元ファイルから読み込み＆適応型クロマキー処理
    const keys = ['bg', 'mid', 'log', 'hero', 'fg'];
    await Promise.all(keys.map(async (key) => {
      const def = card.layers?.[key] || {};
      const st = layerState[key];
      st.file = def.file || '';
      st.rawSrc = def.url || '';
      st.chroma = def.chroma || (key === 'bg' ? 'none' : 'auto');
      st.x = Number(def.x) || 0;
      st.y = Number(def.y) || 0;
      st.scale = Number(def.scale) || 1;
      st.visible = def.visible !== false;
      st.prompt = def.prompt || '';
      st.dirtyImage = false;
      updateLayerTransform(key);

      if (st.rawSrc) {
        const processed = await processUploadedImage(st.rawSrc, {
          autoKey: st.chroma !== 'none',
          layerKey: key,
          isAiGenerated: true,
          chromaHint: st.chroma,
          forceChroma: st.chroma === 'white' || st.chroma === 'green' || st.chroma === 'magenta'
        });
        // 待っている間に別カードへ切り替わっていたら適用しない
        if (myToken !== viewToken) return;
        applyLayerImage(key, processed.url, false);
      } else {
        applyLayerImage(key, '', false);
      }
    }));
    if (myToken !== viewToken) return;

    renderLayerControls();
    renderCollectionList();
    markDirty(false);

    const srcTag = card.source === 'antigravity-nanobanana' ? 'ANTIGRAVITY 5-LAYER' : 'LOCAL 5-LAYER DB';
    const srcEl = document.getElementById('cardSourceTag');
    if (srcEl) srcEl.textContent = srcTag;

    document.getElementById('sourceBadgeText').textContent = `DBカード「${meta.title}」（ドラッグで自由チルト）`;
    if (playPop) replayPopAnimation();
  }

  function setToggleState(checkboxId, targetEl, checked) {
    const chk = document.getElementById(checkboxId);
    if (chk) chk.checked = checked;
    if (targetEl) targetEl.classList.toggle('layer-hidden', !checked);
  }

  async function saveCurrentCardToDb(forceCreateNew = false) {
    if (isStaticMode) {
      markDirty(false);
      showToast('公開ページでは一時プレビューのみ有効です（ローカルPC版でDB保存できます）', 3200);
      return null;
    }
    const meta = currentMeta || { ...PRESETS.ruriboshi };
    const ratio = document.body.classList.contains('ratio-landscape') ? 'landscape' : 'portrait';
    const view = {
      cardMode: isExplodedMode ? 'exploded' : 'unified',
      wallStyle: currentWallStyle,
      depthScale: parseFloat(document.getElementById('depthRange').value),
      extrudeScale: parseFloat(document.getElementById('extrudeRange').value),
      uiZ: parseInt(document.getElementById('uiZRange').value, 10),
      showUiFront: document.getElementById('toggleUiFront').checked,
      showFrame: document.getElementById('toggleFrame').checked,
      showParticles: document.getElementById('toggleParticles').checked,
      showHolo: document.getElementById('toggleHolo').checked
    };

    const isNew = forceCreateNew || !activeCardId;
    const layersPayload = {};
    for (const key of ['bg', 'mid', 'log', 'hero', 'fg']) {
      const st = layerState[key];
      const item = {
        file: st.file || '',
        chroma: st.chroma || (key === 'bg' ? 'none' : 'auto'),
        x: st.x,
        y: st.y,
        scale: st.scale,
        visible: st.visible,
        prompt: st.prompt || ''
      };
      // 新規カード保存時、または画像差し替え時のみdataUrlを送信
      if ((isNew || st.dirtyImage) && st.rawSrc && st.rawSrc.startsWith('data:image/')) {
        item.dataUrl = st.rawSrc;
      } else if (isNew && st.rawSrc) {
        // 既存DBカードの画像（URL）を引き継いで新規保存する場合は、元画像を取得して送る
        try {
          item.dataUrl = await urlToDataUrl(st.rawSrc);
        } catch (_) {
          if (st.src && st.src.startsWith('data:image/')) item.dataUrl = st.src;
        }
      } else if (isNew && st.src && st.src.startsWith('data:image/')) {
        item.dataUrl = st.src;
      }
      layersPayload[key] = item;
    }

    const payload = {
      source: isNew ? 'local-app' : activeCardSource,
      ratio,
      meta,
      layers: layersPayload,
      view
    };

    try {
      suppressSseUntil = Date.now() + 60000;
      const url = isNew ? './api/cards' : `./api/cards/${encodeURIComponent(activeCardId)}`;
      const method = isNew ? 'POST' : 'PUT';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      const data = await res.json();
      suppressSseUntil = Date.now() + 1500;
      const saved = data.card;
      activeCardId = saved.id;
      activeCardSource = saved.source;
      knownCardIds.add(saved.id);

      for (const key of ['bg', 'mid', 'log', 'hero', 'fg']) {
        if (saved.layers?.[key]?.url) {
          layerState[key].rawSrc = saved.layers[key].url;
          layerState[key].file = saved.layers[key].file;
        }
        layerState[key].dirtyImage = false;
      }

      await fetchDbCards();
      markDirty(false);
      showToast(isNew ? `「${meta.title}」をローカルDBに新規保存しました！` : `「${meta.title}」の調整をDBに保存しました！`);
      return saved;
    } catch (err) {
      suppressSseUntil = 0;
      showToast('DB保存エラー: ' + err.message, 4000);
      throw err;
    }
  }

  async function urlToDataUrl(url) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) throw new Error('not an image');
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error || new Error('read failed'));
      reader.readAsDataURL(blob);
    });
  }

  function connectLiveSync() {
    const dot = document.getElementById('liveSyncDot');
    try {
      const es = new EventSource('./api/events');
      es.addEventListener('connected', () => {
        if (dot) {
          dot.className = 'inline-block w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399] flex-shrink-0';
          dot.title = 'ローカルDBリアルタイム監視中';
        }
      });
      es.addEventListener('cards-updated', async () => {
        try {
          if (Date.now() < suppressSseUntil) {
            const cards = await fetchDbCards();
            cards.forEach((c) => knownCardIds.add(c.id));
            return;
          }
          const prevIds = new Set(knownCardIds);
          const cards = await fetchDbCards();
          const newCards = cards.filter((c) => !prevIds.has(c.id));
          cards.forEach((c) => knownCardIds.add(c.id));

          const autoFollow = document.getElementById('toggleAutoFollow')?.checked;
          if (newCards.length > 0) {
            const newest = newCards[0];
            if (autoFollow && !hasUnsavedChanges) {
              await loadDbCard(newest, true);
              showToast(`✨ 新カード「${newest.meta?.title || newest.id}」をDBから自動反映しました！`, 4200);
            } else {
              showToast(`✨ 新カード「${newest.meta?.title || newest.id}」がDBに追加されました`, 3800);
            }
          } else if (activeCardId && !hasUnsavedChanges) {
            const updated = cards.find((c) => c.id === activeCardId);
            if (updated) {
              await loadDbCard(updated, false);
              showToast(`「${updated.meta?.title || updated.id}」の変更を反映しました`, 2200);
            }
          }
        } catch (err) {
          console.warn('[live-sync]', err);
        }
      });
      es.onerror = () => {
        if (dot) {
          dot.className = 'inline-block w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_8px_#fbbf24] flex-shrink-0';
          dot.title = 'DB監視へ再接続中...';
        }
      };
    } catch (_) {
      // ignore
    }
  }

  // ==========================================
  // 4. 実写写真 切り抜きマスク合成エンジン（Wikimedia用）
  // ==========================================
  function createCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return [c, c.getContext('2d')];
  }

  function loadCorsImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Image load failed'));
      img.src = url;
    });
  }

  async function fetchWikimediaUrls(fileTitles) {
    const uniqueTitles = [...new Set(fileTitles)].join('|');
    const endpoint = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(uniqueTitles)}&prop=imageinfo&iiprop=url&iiurlwidth=900&format=json&origin=*`;
    const res = await fetch(endpoint);
    if (!res.ok) throw new Error('Wikimedia API error');
    const data = await res.json();
    const pages = data?.query?.pages || {};
    const normMap = {};
    (data?.query?.normalized || []).forEach((n) => {
      normMap[n.to] = n.from;
    });

    const urlMap = {};
    Object.values(pages).forEach((page) => {
      const info = page?.imageinfo?.[0];
      const url = info?.thumburl || info?.url;
      if (url) {
        urlMap[page.title] = url;
        if (normMap[page.title]) urlMap[normMap[page.title]] = url;
      }
    });
    return urlMap;
  }

  async function fetchWikipediaTheme(queryText) {
    const url = `https://ja.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(queryText)}&gsrlimit=1&prop=pageimages|extracts&piprop=thumbnail&pithumbsize=900&exintro=1&explaintext=1&exsentences=3&format=json&origin=*`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Wikipedia search failed');
    const data = await res.json();
    const pages = Object.values(data?.query?.pages || {});
    if (!pages.length) return null;
    const p = pages[0];
    return {
      title: p.title,
      extract: p.extract || `${queryText}の実写ジオラマカード。`,
      imageUrl: p.thumbnail?.source || null
    };
  }

  function drawImageCover(ctx, img, W, H) {
    const scale = Math.max(W / img.width, H / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    const dx = (W - dw) / 2;
    const dy = (H - dh) / 2;
    ctx.drawImage(img, dx, dy, dw, dh);
  }

  function cutPhotoForLayer(img, layerKey) {
    const W = 600, H = 840;
    const [c, ctx] = createCanvas(W, H);

    if (layerKey === 'bg') {
      ctx.filter = 'blur(1.4px) brightness(0.95)';
      drawImageCover(ctx, img, W, H);
      ctx.filter = 'none';
      return c.toDataURL('image/png');
    }

    if (layerKey === 'mid') {
      const [tmpC, tmpCtx] = createCanvas(W, H);
      drawImageCover(tmpCtx, img, W, H);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(28, 0);
      ctx.lineTo(175, 0);
      ctx.quadraticCurveTo(178, H * 0.45, 228, H * 0.68);
      ctx.lineTo(145, H * 0.72);
      ctx.lineTo(0, H * 0.67);
      ctx.lineTo(0, 0);
      ctx.moveTo(W - 125, 0);
      ctx.lineTo(W - 42, 0);
      ctx.quadraticCurveTo(W - 38, H * 0.44, W - 18, H * 0.64);
      ctx.lineTo(W - 148, H * 0.64);
      ctx.quadraticCurveTo(W - 120, H * 0.44, W - 125, 0);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(tmpC, 0, 0);
      ctx.restore();
      return c.toDataURL('image/png');
    }

    if (layerKey === 'log') {
      const [tmpC, tmpCtx] = createCanvas(W, H);
      drawImageCover(tmpCtx, img, W, H);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, H * 0.78);
      ctx.bezierCurveTo(W * 0.28, H * 0.71, W * 0.66, H * 0.56, W, H * 0.41);
      ctx.lineTo(W, H * 0.62);
      ctx.bezierCurveTo(W * 0.66, H * 0.77, W * 0.34, H * 0.91, 145, H);
      ctx.lineTo(0, H);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(tmpC, 0, 0);
      ctx.restore();
      return c.toDataURL('image/png');
    }

    if (layerKey === 'fg') {
      const [tmpC, tmpCtx] = createCanvas(W, H);
      drawImageCover(tmpCtx, img, W, H);
      const drawCornerCluster = (pts) => {
        ctx.save();
        ctx.beginPath();
        pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(tmpC, 0, 0);
        ctx.restore();
      };
      drawCornerCluster([[W * 0.54, 0], [W, 0], [W, H * 0.24], [W * 0.76, H * 0.18], [W * 0.62, H * 0.12]]);
      drawCornerCluster([[0, H * 0.68], [W * 0.28, H * 0.74], [W * 0.32, H * 0.85], [0, H * 0.92]]);
      drawCornerCluster([[W * 0.72, H], [W * 0.78, H * 0.84], [W, H * 0.78], [W, H]]);
      return c.toDataURL('image/png');
    }

    const aspect = img.width / img.height;
    const boxW = Math.round(W * 0.72);
    const boxH = Math.round(boxW / aspect);
    const ox = Math.round((W - boxW) / 2);
    const oy = Math.round(H * 0.54 - boxH / 2);

    ctx.drawImage(img, ox, oy, boxW, boxH);
    const imgData = ctx.getImageData(0, 0, W, H);
    const d = imgData.data;

    const corners = [
      [ox + 6, Math.max(0, oy + 6)],
      [ox + boxW - 6, Math.max(0, oy + 6)],
      [ox + 6, Math.min(H - 1, oy + boxH - 6)],
      [ox + boxW - 6, Math.min(H - 1, oy + boxH - 6)]
    ];
    let bgR = 0, bgG = 0, bgB = 0;
    corners.forEach(([cx, cy]) => {
      const i = (cy * W + cx) * 4;
      bgR += d[i]; bgG += d[i + 1]; bgB += d[i + 2];
    });
    bgR /= 4; bgG /= 4; bgB /= 4;

    const cxMid = W * 0.5;
    const cyMid = H * 0.54;
    const radX = boxW * 0.45;
    const radY = Math.min(H * 0.34, boxH * 0.46);

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        if (d[idx + 3] === 0) continue;

        const nx = (x - cxMid) / radX;
        const ny = (y - cyMid) / radY;
        const dist = Math.sqrt(nx * nx + ny * ny);

        const dr = d[idx] - bgR;
        const dg = d[idx + 1] - bgG;
        const db = d[idx + 2] - bgB;
        const colorDiff = Math.sqrt(dr * dr + dg * dg + db * db);

        let alpha = 255;
        if (dist > 1.05) {
          alpha = 0;
        } else if (dist > 0.72) {
          const edgeFade = Math.max(0, 1 - (dist - 0.72) / 0.33);
          const subjectBoost = Math.min(1, colorDiff / 45);
          alpha = Math.round(255 * Math.min(1, edgeFade * (0.35 + 0.9 * subjectBoost)));
        } else if (dist > 0.56 && colorDiff < 22 && (bgR > 210 && bgG > 210 && bgB > 210)) {
          alpha = 0;
        }
        d[idx + 3] = Math.min(d[idx + 3], alpha);
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return c.toDataURL('image/png');
  }

  function makeFallbackUrl(layerKey, title) {
    const [c, ctx] = createCanvas(480, 672);
    if (layerKey === 'bg') {
      const g = ctx.createLinearGradient(0, 0, 0, 672);
      g.addColorStop(0, '#8ec97c');
      g.addColorStop(0.5, '#20482b');
      g.addColorStop(1, '#0d1e13');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 480, 672);
    } else if (layerKey === 'hero') {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.beginPath();
      ctx.arc(240, 340, 110, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e0f2fe';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(title, 240, 348);
    }
    return c.toDataURL('image/png');
  }

  // ==========================================
  // 5. レイヤー画像適用＆立体厚みスライス生成
  // ==========================================
  function applyLayerImage(key, src, shouldRenderControls = true) {
    const def = layerDefs.find((d) => d.key === key);
    const st = layerState[key];
    if (!def || !st) return;
    st.src = src || '';

    const layerEl = document.getElementById(def.id);
    const imgEl = document.getElementById(def.imgId);
    if (imgEl) {
      imgEl.src = st.src;
    }

    if (layerEl) {
      const stackEl = layerEl.querySelector('.extrude-stack');
      if (stackEl) {
        stackEl.innerHTML = '';
        const count = def.extrude || 0;
        const stepZ = def.sliceStep || 1.0;
        if (count > 0 && st.src) {
          const shadowImg = document.createElement('img');
          shadowImg.className = 'extrude-slice extrude-shadow';
          shadowImg.alt = '';
          shadowImg.src = st.src;
          shadowImg.style.setProperty('--sx', '2px');
          shadowImg.style.setProperty('--sy', '4px');
          shadowImg.style.setProperty('--sz', `${(-count * stepZ - 1.5).toFixed(1)}px`);
          shadowImg.style.setProperty('--sscale', '1.005');
          stackEl.appendChild(shadowImg);

          for (let i = 1; i <= count; i++) {
            const t = i / count;
            const slice = document.createElement('img');
            slice.className = 'extrude-slice';
            slice.alt = '';
            slice.src = st.src;
            slice.style.setProperty('--sx', '0px');
            slice.style.setProperty('--sy', `${(i * 0.22).toFixed(2)}px`);
            slice.style.setProperty('--sz', `${(-i * stepZ).toFixed(2)}px`);
            slice.style.setProperty('--sscale', '1');
            slice.style.setProperty('--sbright', (0.78 - t * 0.42).toFixed(2));
            slice.style.setProperty('--sopacity', (0.96 - t * 0.14).toFixed(2));
            stackEl.appendChild(slice);
          }
        }
      }
    }

    if (shouldRenderControls) renderLayerControls();
  }

  // ==========================================
  // 6. 適応型クロマキー透過（白 / グリーン / マゼンタ対応＋デスピル）
  // ==========================================
  function processUploadedImage(dataUrl, options) {
    const opts = (typeof options === 'boolean')
      ? { autoKey: options, layerKey: null, isAiGenerated: false, chromaHint: 'auto', forceChroma: false }
      : { autoKey: true, layerKey: null, isAiGenerated: false, chromaHint: 'auto', forceChroma: false, ...(options || {}) };

    return new Promise((resolve) => {
      if (!opts.autoKey || opts.chromaHint === 'none') {
        resolve({ url: dataUrl, metrics: null });
        return;
      }
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const maxSide = 1100;
          const ratio = Math.min(1, maxSide / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * ratio));
          const h = Math.max(1, Math.round(img.height * ratio));
          const [c, ctx] = createCanvas(w, h);
          ctx.drawImage(img, 0, 0, w, h);

          const imgData = ctx.getImageData(0, 0, w, h);
          const d = imgData.data;

          let edgeCount = 0;
          let whiteEdgeCount = 0;
          let greenEdgeCount = 0;
          let magentaEdgeCount = 0;
          let transparentEdgeCount = 0;
          let centerWhiteCount = 0;
          let centerSampleCount = 0;

          const sampleEdgePixel = (x, y) => {
            const idx = (y * w + x) * 4;
            const r = d[idx], g = d[idx + 1], b = d[idx + 2], a = d[idx + 3];
            edgeCount++;
            if (a < 40) {
              transparentEdgeCount++;
              return;
            }
            const minC = Math.min(r, g, b);
            const maxC = Math.max(r, g, b);
            if (g >= 75 && (g - r) >= 22 && (g - b) >= 20) {
              greenEdgeCount++;
            } else if (r >= 78 && b >= 78 && (r - g) >= 22 && (b - g) >= 22) {
              magentaEdgeCount++;
            } else if (minC >= 208 && (maxC - minC) <= 38) {
              whiteEdgeCount++;
            }
          };

          for (let x = 0; x < w; x += 2) {
            sampleEdgePixel(x, 0);
            sampleEdgePixel(x, h - 1);
          }
          for (let y = 0; y < h; y += 2) {
            sampleEdgePixel(0, y);
            sampleEdgePixel(w - 1, y);
          }

          for (let y = Math.floor(h * 0.28); y < Math.floor(h * 0.72); y += 8) {
            for (let x = Math.floor(w * 0.28); x < Math.floor(w * 0.72); x += 8) {
              const idx = (y * w + x) * 4;
              centerSampleCount++;
              if (d[idx + 3] > 200 && Math.min(d[idx], d[idx + 1], d[idx + 2]) >= 234 && (Math.max(d[idx], d[idx + 1], d[idx + 2]) - Math.min(d[idx], d[idx + 1], d[idx + 2])) <= 20) {
                centerWhiteCount++;
              }
            }
          }

          let keyMode = 'none';
          const isAlreadyTransparent = transparentEdgeCount > edgeCount * 0.45 && (centerWhiteCount / Math.max(1, centerSampleCount)) < 0.25;
          const hasLargeCenterWhite = (centerWhiteCount / Math.max(1, centerSampleCount)) > 0.35;

          if (!isAlreadyTransparent) {
            if (opts.forceChroma && (opts.chromaHint === 'white' || opts.chromaHint === 'green' || opts.chromaHint === 'magenta')) {
              keyMode = opts.chromaHint;
            } else if (greenEdgeCount > edgeCount * 0.14 && greenEdgeCount >= magentaEdgeCount && (opts.chromaHint === 'green' || greenEdgeCount >= whiteEdgeCount * 0.7)) {
              keyMode = 'green';
            } else if (magentaEdgeCount > edgeCount * 0.14 && magentaEdgeCount >= greenEdgeCount && (opts.chromaHint === 'magenta' || magentaEdgeCount >= whiteEdgeCount * 0.7)) {
              keyMode = 'magenta';
            } else if (opts.isAiGenerated || whiteEdgeCount > edgeCount * 0.12 || hasLargeCenterWhite) {
              keyMode = 'white';
            }
          }

          if (keyMode !== 'none') {
            const visited = new Uint8Array(w * h);
            const queue = new Int32Array(w * h);
            let head = 0, tail = 0;

            const minThresh = opts.isAiGenerated ? 204 : 214;
            const diffThresh = opts.isAiGenerated ? 35 : 28;

            const isBgPixel = (p) => {
              const i = p * 4;
              const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
              if (a < 25) return true;
              const minC = Math.min(r, g, b);
              const maxC = Math.max(r, g, b);
              const diffC = maxC - minC;

              if (keyMode === 'green') {
                return g >= 68 && (g - r) >= 18 && (g - b) >= 16 && (g - minC) >= 22;
              }
              if (keyMode === 'magenta') {
                return r >= 72 && b >= 72 && (r - g) >= 18 && (b - g) >= 18 && (Math.min(r, b) - g) >= 20;
              }
              const lum = 0.299 * r + 0.587 * g + 0.114 * b;
              return (minC >= minThresh && diffC <= diffThresh) || (lum >= 232 && diffC <= 26);
            };

            const isStrongInteriorBg = (p) => {
              const i = p * 4;
              const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
              if (a < 25) return true;
              if (keyMode === 'green') {
                return g >= 105 && (g - r) >= 34 && (g - b) >= 32;
              }
              if (keyMode === 'magenta') {
                return r >= 110 && b >= 110 && (r - g) >= 34 && (b - g) >= 34;
              }
              const minC = Math.min(r, g, b);
              const maxC = Math.max(r, g, b);
              return minC >= 236 && (maxC - minC) <= 18;
            };

            const pushSeed = (x, y, strongOnly = false) => {
              const p = y * w + x;
              if (!visited[p] && (strongOnly ? isStrongInteriorBg(p) : isBgPixel(p))) {
                visited[p] = 1;
                queue[tail++] = p;
              }
            };

            for (let x = 0; x < w; x++) { pushSeed(x, 0); pushSeed(x, h - 1); }
            for (let y = 0; y < h; y++) { pushSeed(0, y); pushSeed(w - 1, y); }

            const allowInteriorSeed =
              keyMode !== 'white' ||
              opts.layerKey === 'fg' ||
              opts.layerKey === 'mid' ||
              opts.layerKey === 'log' ||
              (!opts.layerKey && hasLargeCenterWhite);

            if (allowInteriorSeed) {
              for (let y = Math.floor(h * 0.12); y < Math.floor(h * 0.88); y += 6) {
                for (let x = Math.floor(w * 0.12); x < Math.floor(w * 0.88); x += 6) {
                  pushSeed(x, y, true);
                }
              }
            } else if ((opts.layerKey === 'hero' || opts.layerKey === 'beetle') && opts.isAiGenerated) {
              for (let y = 4; y < h - 4; y += 6) {
                for (let x = 4; x < w - 4; x += 6) {
                  const p = y * w + x;
                  if (visited[p]) continue;
                  const i = p * 4;
                  if (d[i] >= 248 && d[i + 1] >= 248 && d[i + 2] >= 248) {
                    const i2 = (p + 2) * 4;
                    const i3 = (p + w * 2) * 4;
                    if (d[i2] >= 248 && d[i2 + 1] >= 248 && d[i2 + 2] >= 248 &&
                        d[i3] >= 248 && d[i3 + 1] >= 248 && d[i3 + 2] >= 248) {
                      visited[p] = 1;
                      queue[tail++] = p;
                    }
                  }
                }
              }
            }

            while (head < tail) {
              const p = queue[head++];
              d[p * 4 + 3] = 0;
              const px = p % w, py = (p / w) | 0;
              if (px > 0) pushSeed(px - 1, py);
              if (px < w - 1) pushSeed(px + 1, py);
              if (py > 0) pushSeed(px, py - 1);
              if (py < h - 1) pushSeed(px, py + 1);
            }

            let borderMask = visited;
            for (let pass = 0; pass < 2; pass++) {
              const nextMask = new Uint8Array(borderMask);
              for (let y = 1; y < h - 1; y++) {
                for (let x = 1; x < w - 1; x++) {
                  const p = y * w + x;
                  if (borderMask[p]) continue;
                  if (borderMask[p - 1] || borderMask[p + 1] || borderMask[p - w] || borderMask[p + w]) {
                    const i = p * 4;
                    const r = d[i], g = d[i + 1], b = d[i + 2];
                    if (keyMode === 'green') {
                      const maxRB = Math.max(r, b);
                      const excess = g - maxRB;
                      if (excess > 6) {
                        d[i + 1] = Math.round(maxRB + excess * 0.15);
                        if (excess >= 16) {
                          d[i + 3] = Math.round(d[i + 3] * (pass === 0 ? 0.28 : 0.65));
                          nextMask[p] = 1;
                        } else if (pass === 0) {
                          d[i + 3] = Math.round(d[i + 3] * 0.72);
                        }
                      }
                    } else if (keyMode === 'magenta') {
                      const excessR = r - g;
                      const excessB = b - g;
                      if (excessR > 8 && excessB > 8) {
                        d[i] = Math.round(g + excessR * 0.2);
                        d[i + 2] = Math.round(g + excessB * 0.2);
                        if (Math.min(excessR, excessB) >= 16) {
                          d[i + 3] = Math.round(d[i + 3] * (pass === 0 ? 0.28 : 0.65));
                          nextMask[p] = 1;
                        } else if (pass === 0) {
                          d[i + 3] = Math.round(d[i + 3] * 0.72);
                        }
                      }
                    } else {
                      const minC = Math.min(r, g, b);
                      const maxC = Math.max(r, g, b);
                      const diffC = maxC - minC;
                      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
                      if (minC >= 182 && diffC <= 42) {
                        d[i + 3] = Math.round(d[i + 3] * (pass === 0 ? 0.18 : 0.45));
                        nextMask[p] = 1;
                      } else if (lum >= 165 && diffC <= 55 && pass === 0) {
                        d[i + 3] = Math.round(d[i + 3] * 0.62);
                        d[i] = Math.max(0, r - 20);
                        d[i + 1] = Math.max(0, g - 20);
                        d[i + 2] = Math.max(0, b - 20);
                      }
                    }
                  }
                }
              }
              borderMask = nextMask;
            }

            if (opts.layerKey === 'fg') {
              let fgCenterOpaque = 0, fgCenterTotal = 0;
              for (let y = Math.floor(h * 0.3); y < Math.floor(h * 0.7); y += 4) {
                for (let x = Math.floor(w * 0.3); x < Math.floor(w * 0.7); x += 4) {
                  fgCenterTotal++;
                  if (d[(y * w + x) * 4 + 3] > 90) fgCenterOpaque++;
                }
              }
              if (fgCenterOpaque / Math.max(1, fgCenterTotal) > 0.45) {
                const cx = w * 0.5, cy = h * 0.5;
                const rx = w * 0.38, ry = h * 0.36;
                for (let y = 0; y < h; y++) {
                  for (let x = 0; x < w; x++) {
                    const dist = Math.hypot((x - cx) / rx, (y - cy) / ry);
                    if (dist < 1.0) {
                      const idx = (y * w + x) * 4;
                      const fade = Math.max(0, Math.min(1, (dist - 0.65) / 0.35));
                      d[idx + 3] = Math.round(d[idx + 3] * fade);
                    }
                  }
                }
              }
            }

            ctx.putImageData(imgData, 0, 0);
          }

          let opaque = 0, topHalfOpaque = 0, cornerOpaque = 0, bluePixels = 0;
          const step = 4;
          for (let y = 0; y < h; y += step) {
            for (let x = 0; x < w; x += step) {
              const idx = (y * w + x) * 4;
              if (d[idx + 3] > 80) {
                opaque++;
                if (y < h * 0.45) topHalfOpaque++;
                if ((x < w * 0.3 || x > w * 0.7) && (y < h * 0.3 || y > h * 0.7)) cornerOpaque++;
                if (d[idx + 2] - d[idx] > 18) bluePixels++;
              }
            }
          }
          const totalSampled = Math.max(1, Math.ceil(w / step) * Math.ceil(h / step));
          resolve({
            url: c.toDataURL('image/png'),
            metrics: {
              width: img.width,
              height: img.height,
              opaqueRatio: opaque / totalSampled,
              topRatio: topHalfOpaque / Math.max(1, opaque),
              cornerRatio: cornerOpaque / Math.max(1, opaque),
              blueRatio: bluePixels / Math.max(1, opaque)
            }
          });
        } catch (_) {
          resolve({ url: dataUrl, metrics: null });
        }
      };
      img.onerror = () => resolve({ url: dataUrl, metrics: null });
      img.src = dataUrl;
    });
  }

  async function reprocessLayerChroma(key) {
    const st = layerState[key];
    if (!st || !st.rawSrc) return;
    const processed = await processUploadedImage(st.rawSrc, {
      autoKey: st.chroma !== 'none',
      layerKey: key,
      isAiGenerated: true,
      chromaHint: st.chroma,
      forceChroma: st.chroma === 'white' || st.chroma === 'green' || st.chroma === 'magenta'
    });
    applyLayerImage(key, processed.url, true);
  }

  async function handleBatchUpload(fileList) {
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;

    closeModal();
    showToast(`${files.length}枚の写真を解析して3Dレイヤーへ配置中...`);
    const autoKey = document.getElementById('toggleAutoKey').checked;

    const loaded = await Promise.all(files.slice(0, 5).map((file) => {
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = async (ev) => {
          const rawUrl = ev.target.result;
          const processed = await processUploadedImage(rawUrl, autoKey);
          resolve({ rawUrl, url: processed.url, metrics: processed.metrics });
        };
        reader.readAsDataURL(file);
      });
    }));

    viewToken++; // 進行中の別カード読み込みを無効化
    activeCardId = null;
    const firstM = loaded[0].metrics;
    if (firstM && firstM.width > firstM.height * 1.15 && !document.body.classList.contains('ratio-landscape')) {
      document.body.classList.add('ratio-landscape');
      document.getElementById('btnToggleRatio').textContent = '横4:3';
    }

    const assign = (key, item) => {
      const st = layerState[key];
      st.rawSrc = item.rawUrl;
      st.file = '';
      st.chroma = key === 'bg' ? 'none' : (autoKey ? 'auto' : 'none');
      st.x = 0;
      st.y = 0;
      st.scale = 1;
      st.visible = true;
      st.dirtyImage = true;
      updateLayerTransform(key);
      applyLayerImage(key, key === 'bg' ? item.rawUrl : item.url, false);
    };

    if (loaded.length === 5 && loaded.every((item) => item.metrics)) {
      const pool = [...loaded];
      pool.sort((a, b) => b.metrics.opaqueRatio - a.metrics.opaqueRatio);
      const bgItem = pool.shift();

      pool.sort((a, b) => (b.metrics.cornerRatio - b.metrics.opaqueRatio * 0.5) - (a.metrics.cornerRatio - a.metrics.opaqueRatio * 0.5));
      const fgItem = pool.shift();

      pool.sort((a, b) => (b.metrics.blueRatio - b.metrics.opaqueRatio * 0.4) - (a.metrics.blueRatio - a.metrics.opaqueRatio * 0.4));
      const heroItem = pool.shift();

      pool.sort((a, b) => b.metrics.topRatio - a.metrics.topRatio);
      const midItem = pool.shift();
      const logItem = pool.shift();

      assign('bg', bgItem);
      assign('mid', midItem);
      assign('log', logItem);
      assign('hero', heroItem);
      assign('fg', fgItem);
    } else {
      const order = ['bg', 'mid', 'log', 'hero', 'fg'];
      loaded.forEach((item, idx) => {
        if (order[idx]) assign(order[idx], item);
      });
    }

    renderLayerControls();
    renderCollectionList();
    updateActiveFavoriteUI();
    markDirty(true);
    document.getElementById('sourceBadgeText').textContent = '手持ち写真5層を配置中（右上の「新規保存」で登録可能）';
    replayPopAnimation();
    showToast('実写レイヤーの配置が完了しました！');
  }

  // ==========================================
  // 7. レイヤー変形・コントロールパネル・カードテキスト更新
  // ==========================================
  function updateLayerTransform(key) {
    const def = layerDefs.find((d) => d.key === key);
    const st = layerState[key];
    if (!def || !st) return;
    const el = document.getElementById(def.id);
    if (!el) return;
    const wrap = el.querySelector('.layer-visual-wrap');
    if (wrap) {
      wrap.style.setProperty('--lx', `${st.x}px`);
      wrap.style.setProperty('--ly', `${st.y}px`);
      wrap.style.setProperty('--lscale', String(st.scale));
    }
    el.classList.toggle('layer-hidden', !st.visible);
  }

  function renderLayerControls() {
    const list = document.getElementById('layerControlsList');
    if (!list) return;
    list.innerHTML = '';

    layerDefs.forEach((def, idx) => {
      const st = layerState[def.key];
      const card = document.createElement('div');
      card.className = 'bg-black/35 border border-white/10 rounded-xl p-2 space-y-1.5';

      const topRow = document.createElement('div');
      topRow.className = 'flex items-center gap-2';

      const thumb = document.createElement('img');
      thumb.className = 'w-8 h-8 rounded-lg object-cover bg-emerald-950/80 border border-white/15 flex-shrink-0';
      thumb.alt = '';
      if (st.src) thumb.src = st.src;

      const labelWrap = document.createElement('label');
      labelWrap.className = 'flex items-center gap-1.5 flex-1 min-w-0 cursor-pointer';
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = st.visible;
      chk.className = 'accent-sky-400 flex-shrink-0';
      chk.addEventListener('change', () => {
        st.visible = chk.checked;
        updateLayerTransform(def.key);
        markDirty(true);
      });
      const titleSpan = document.createElement('span');
      titleSpan.className = 'text-[11px] text-emerald-100 truncate font-medium';
      titleSpan.textContent = def.label;
      labelWrap.appendChild(chk);
      labelWrap.appendChild(titleSpan);

      const actions = document.createElement('div');
      actions.className = 'flex items-center gap-1 flex-shrink-0';

      const makeSwapBtn = (labelText, targetIdx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = labelText;
        btn.className = 'px-1.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[10px] text-emerald-100 disabled:opacity-30';
        btn.disabled = targetIdx < 0 || targetIdx >= layerDefs.length;
        btn.addEventListener('click', () => {
          const otherKey = layerDefs[targetIdx].key;
          const a = layerState[def.key];
          const b = layerState[otherKey];
          // 画像と一緒に透過設定・プロンプトも入れ替える（保存後の再読込で見た目が変わらないように）
          ['rawSrc', 'src', 'file', 'dirtyImage', 'chroma', 'prompt'].forEach((prop) => {
            const tmp = a[prop];
            a[prop] = b[prop];
            b[prop] = tmp;
          });
          applyLayerImage(def.key, a.src, false);
          applyLayerImage(otherKey, b.src, false);
          renderLayerControls();
          markDirty(true);
          showToast('レイヤー画像を前後に入れ替えました');
        });
        return btn;
      };

      const uploadBtn = document.createElement('button');
      uploadBtn.type = 'button';
      uploadBtn.textContent = '写真';
      uploadBtn.className = 'px-2 py-1 rounded-md bg-sky-500/25 hover:bg-sky-500/40 text-sky-100 border border-sky-400/35 text-[10px] font-semibold';
      uploadBtn.addEventListener('click', () => {
        currentUploadTargetKey = def.key;
        hiddenFileInput.value = '';
        hiddenFileInput.click();
      });

      actions.appendChild(makeSwapBtn('▲', idx - 1));
      actions.appendChild(makeSwapBtn('▼', idx + 1));
      actions.appendChild(uploadBtn);

      topRow.appendChild(thumb);
      topRow.appendChild(labelWrap);
      topRow.appendChild(actions);
      card.appendChild(topRow);

      // クロマキー切替（背景以外のレイヤー）
      if (def.key !== 'bg') {
        const chromaRow = document.createElement('div');
        chromaRow.className = 'flex items-center justify-between gap-2 text-[10px] text-emerald-200/80 pl-1';
        const cLbl = document.createElement('span');
        cLbl.textContent = '透過処理';
        const cSel = document.createElement('select');
        cSel.className = 'rounded-md bg-black/55 border border-white/15 px-1.5 py-0.5 text-[10px] text-sky-100 focus:outline-none focus:border-sky-400';
        [
          ['auto', '自動判定'],
          ['white', '白背景を透過'],
          ['green', '緑(グリーン)透過'],
          ['magenta', 'マゼンタ透過'],
          ['none', '透過なし']
        ].forEach(([val, txt]) => {
          const opt = document.createElement('option');
          opt.value = val;
          opt.textContent = txt;
          if (st.chroma === val) opt.selected = true;
          cSel.appendChild(opt);
        });
        cSel.addEventListener('change', async () => {
          st.chroma = cSel.value;
          markDirty(true);
          await reprocessLayerChroma(def.key);
        });
        chromaRow.appendChild(cLbl);
        chromaRow.appendChild(cSel);
        card.appendChild(chromaRow);
      }

      if (def.canScale) {
        const makeSliderRow = (labelText, min, max, step, value, fmt, onChange) => {
          const row = document.createElement('div');
          row.className = 'flex items-center gap-2 text-[10px] text-emerald-200/80 pl-1';
          const lbl = document.createElement('span');
          lbl.className = 'w-7';
          lbl.textContent = labelText;
          const rng = document.createElement('input');
          rng.type = 'range';
          rng.min = String(min);
          rng.max = String(max);
          rng.step = String(step);
          rng.value = String(value);
          rng.className = 'flex-1';
          const val = document.createElement('span');
          val.className = 'font-mono w-10 text-right text-sky-200';
          val.textContent = fmt(value);
          rng.addEventListener('input', () => {
            const num = parseFloat(rng.value);
            val.textContent = fmt(num);
            onChange(num);
            markDirty(true);
          });
          row.appendChild(lbl);
          row.appendChild(rng);
          row.appendChild(val);
          return row;
        };

        card.appendChild(makeSliderRow('倍率', 0.5, 1.8, 0.02, st.scale, (n) => `${n.toFixed(2)}x`, (n) => {
          st.scale = n;
          updateLayerTransform(def.key);
        }));
        card.appendChild(makeSliderRow('横 X', -110, 110, 2, st.x, (n) => `${Math.round(n)}px`, (n) => {
          st.x = Math.round(n);
          updateLayerTransform(def.key);
        }));
        card.appendChild(makeSliderRow('縦 Y', -110, 110, 2, st.y, (n) => `${Math.round(n)}px`, (n) => {
          st.y = Math.round(n);
          updateLayerTransform(def.key);
        }));
      }

      list.appendChild(card);
    });
  }

  function updateCardTexts(meta) {
    currentMeta = meta;
    const setText = (id, value) => {
      const el = document.getElementById(id);
      if (el && value !== undefined && value !== null) el.textContent = value;
    };

    setText('headerTitle', meta.headerTitle || `${meta.title}の森`);
    setText('topbarCardNo', meta.no || 'No.001');
    if (meta.accent) {
      document.documentElement.style.setProperty('--card-accent', meta.accent);
    }
    setText('cardTypeBadge', meta.badge || '生');
    setText('cardTitleFront', meta.title || '自然ジオラマ');
    setText('cardSubFront', (meta.latin || 'NATURE DIORAMA').toUpperCase());
    setText('cardRarityFront', meta.rarity || '★★★★☆');
    setText('cardSkillTitle', meta.skill || '自然の躍動');
    setText('cardPowerFront', meta.size || '実写5層');
    setText('cardDescFront', meta.desc || '');
    setText('cardSerialFront', meta.serial || 'LOCAL-BIO-001');
    setText('badgeHero', `4. ${meta.title || '主役'}`);
    setText('backTitle', meta.title || '自然ジオラマ');
    setText('backLatin', meta.fullLatin || meta.latin || '');
    setText('backNo', meta.no || 'No.001');
    setText('backRarity', meta.rarity || '★★★★☆');
    setText('backFamily', meta.family || '自然生物');
    setText('backSeason', meta.season || '通年');
    setText('backEcology', meta.ecology || meta.desc || '');
  }

  function updateUiZLabel(z) {
    const lbl = document.getElementById('uiZValLabel');
    if (lbl) lbl.textContent = z >= 165 ? '最前面' : z >= 130 ? '主役の前' : z >= 90 ? '足場の前' : '額縁と同位置';
  }

  // ==========================================
  // 8. 実写写真データベース（Wikimedia）プリセット適用
  // ==========================================
  async function applyRealPhotoPreset(presetKey, customQuery = '') {
    const myToken = ++viewToken;
    const isStale = () => myToken !== viewToken;
    activeCardId = null;
    activeCardSource = 'wikimedia';
    currentPresetKey = PRESETS[presetKey] ? presetKey : 'ruriboshi';
    const base = PRESETS[currentPresetKey];
    let meta = { ...base };
    let customHeroUrl = null;

    document.getElementById('sourceBadgeText').textContent = `「${customQuery || meta.title}」の実写写真を読み込み中...`;

    if (customQuery) {
      meta = {
        ...base,
        title: customQuery,
        headerTitle: `${customQuery}の世界`,
        latin: 'WIKIPEDIA FIELD PHOTO',
        fullLatin: customQuery,
        no: 'WIKI',
        serial: 'FIELD-PHOTO-DB',
        livesInJapan: false,
        defaultMapMode: 'world',
        jpPoints: [],
        worldPoints: [],
        highlightCountryIds: [],
        mapJpLabel: '生息分布データを確認中',
        mapWorldLabel: '生息分布データを確認中'
      };

      const wikiRes = await fetchWikipediaTheme(customQuery).catch(() => null);
      if (wikiRes) {
        meta.title = wikiRes.title || customQuery;
        meta.desc = wikiRes.extract;
        meta.ecology = wikiRes.extract;
        customHeroUrl = wikiRes.imageUrl;
      }
      if (isStale()) return;
    }

    const nextMapMode = (meta.defaultMapMode === 'world' || meta.livesInJapan === false) ? 'world' : 'jp';
    updateCardTexts(meta);
    renderGeoMap(nextMapMode);

    let urlMap = {};
    try {
      urlMap = await fetchWikimediaUrls(Object.values(base.wikiFiles));
    } catch (_) {
      urlMap = {};
    }
    if (isStale()) return;

    const keys = ['bg', 'mid', 'log', 'hero', 'fg'];
    await Promise.all(keys.map(async (key) => {
      try {
        let sourceUrl = null;
        if (key === 'hero' && customHeroUrl) {
          sourceUrl = customHeroUrl;
        } else {
          const title = base.wikiFiles[key];
          sourceUrl = urlMap[title] || null;
        }
        if (!sourceUrl) throw new Error('Image URL not found');
        const img = await loadCorsImage(sourceUrl);
        if (isStale()) return;
        const cutUrl = cutPhotoForLayer(img, key);
        layerState[key].rawSrc = cutUrl;
        layerState[key].file = '';
        layerState[key].chroma = 'none';
        layerState[key].x = 0;
        layerState[key].y = 0;
        layerState[key].scale = 1;
        layerState[key].visible = true;
        layerState[key].dirtyImage = true;
        updateLayerTransform(key);
        applyLayerImage(key, cutUrl, false);
      } catch (_) {
        if (isStale()) return;
        const fb = makeFallbackUrl(key, meta.title);
        layerState[key].rawSrc = fb;
        layerState[key].file = '';
        layerState[key].dirtyImage = true;
        layerState[key].chroma = 'none';
        layerState[key].x = 0;
        layerState[key].y = 0;
        layerState[key].scale = 1;
        layerState[key].visible = true;
        updateLayerTransform(key);
        applyLayerImage(key, fb, false);
      }
    }));
    if (isStale()) return;

    renderLayerControls();
    renderCollectionList();
    updateActiveFavoriteUI();
    markDirty(false);
    document.getElementById('cardSourceTag').textContent = 'WIKIMEDIA PREVIEW';
    document.getElementById('sourceBadgeText').textContent = `標準プリセット「${meta.title}」（右上の「新規保存」でDB登録可）`;
    replayPopAnimation();
  }

  // ==========================================
  // 9. 任意：ブラウザからのGemini APIキー直接生成
  // ==========================================
  let activeImageModelIndex = 0;
  const IMAGE_MODEL_CANDIDATES = [
    { name: 'gemini-3.1-flash-image', type: 'generateContent' },
    { name: 'gemini-2.5-flash-image', type: 'generateContent' },
    { name: 'imagen-3.0-generate-002', type: 'predict' }
  ];

  function getEffectiveApiKey() {
    const manualEl = document.getElementById('manualApiKeyInput');
    return manualEl ? manualEl.value.trim() : '';
  }

  async function callGeminiImageLayer(promptText, aspectRatio) {
    const apiKey = getEffectiveApiKey();
    if (!apiKey) throw new Error('APIキーが未入力です（Antigravityでの生成をおすすめします）');
    let lastErr = null;

    for (let offset = 0; offset < IMAGE_MODEL_CANDIDATES.length; offset++) {
      const idx = (activeImageModelIndex + offset) % IMAGE_MODEL_CANDIDATES.length;
      const candidate = IMAGE_MODEL_CANDIDATES[idx];
      try {
        if (candidate.type === 'predict') {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${candidate.name}:predict?key=${encodeURIComponent(apiKey)}`;
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ instances: [{ prompt: promptText }], parameters: { sampleCount: 1, aspectRatio } })
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const json = await res.json();
          const b64 = json?.predictions?.[0]?.bytesBase64Encoded;
          if (!b64) throw new Error('予測画像データなし');
          activeImageModelIndex = idx;
          return `data:image/png;base64,${b64}`;
        } else {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${candidate.name}:generateContent?key=${encodeURIComponent(apiKey)}`;
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: `${promptText} Aspect ratio: ${aspectRatio}.` }] }],
              generationConfig: { responseModalities: ['IMAGE', 'TEXT'] }
            })
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const result = await res.json();
          const part = result?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
          if (!part) throw new Error('画像データなし');
          activeImageModelIndex = idx;
          const mime = part.inlineData.mimeType || 'image/png';
          return `data:${mime};base64,${part.inlineData.data}`;
        }
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('画像生成に失敗しました');
  }

  function setAiStepState(stepKey, state) {
    const el = document.querySelector(`#aiLayerBadges [data-step="${stepKey}"]`);
    if (!el) return;
    if (state === 'loading') {
      el.className = 'py-1 rounded bg-sky-500/25 text-sky-200 border border-sky-400/60 animate-pulse';
    } else if (state === 'done') {
      el.className = 'py-1 rounded bg-emerald-500/30 text-emerald-100 border border-emerald-400/70 font-bold';
    } else if (state === 'error') {
      el.className = 'py-1 rounded bg-rose-500/25 text-rose-200 border border-rose-400/60';
    } else {
      el.className = 'py-1 rounded bg-white/5 text-emerald-300/60 border border-white/10';
    }
  }

  async function generateWithApiKey(presetKey, customTheme) {
    const basePreset = PRESETS[presetKey] || PRESETS.ruriboshi;
    const themeName = customTheme || basePreset.title;
    const progressBox = document.getElementById('aiProgressBox');
    const progressText = document.getElementById('aiProgressText').querySelector('span:last-child');
    const progressCount = document.getElementById('aiProgressCount');
    const progressBar = document.getElementById('aiProgressBar');
    const errorBox = document.getElementById('aiErrorBox');

    errorBox.classList.add('hidden');
    progressBox.classList.remove('hidden');
    progressBar.style.width = '8%';
    progressCount.textContent = '0/5';
    ['bg', 'mid', 'log', 'hero', 'fg'].forEach((k) => setAiStepState(k, 'idle'));

    try {
      const meta = customTheme ? {
        ...basePreset,
        title: customTheme,
        headerTitle: `${customTheme}の世界`,
        latin: 'WILDLIFE DIORAMA',
        fullLatin: customTheme,
        no: 'AI-DEX',
        desc: `${customTheme}をテーマにした5層リアルジオラマカード。`
      } : { ...basePreset };

      const isWhiteSubject = /白|雪|サギ|タンチョウ|シロ|パンダ|ウサギ|シマエナガ|swan|polar|white|egret|owl/i.test(themeName);
      const heroChroma = isWhiteSubject ? 'green' : 'white';
      const heroBgDesc = isWhiteSubject
        ? 'solid pure bright lime-green chroma key studio background (#00FF00), no green tint on subject'
        : 'pure solid white #FFFFFF background, no shadows on background';

      const aspectRatio = document.body.classList.contains('ratio-landscape') ? '4:3' : '3:4';
      const jobs = [
        { key: 'bg', chroma: 'none', prompt: `Wide photorealistic DSLR photograph of natural habitat forest for ${themeName}, dappled sunlight, soft bokeh, no animals, no text.` },
        { key: 'mid', chroma: 'white', prompt: 'Photorealistic nature cutout layer: two slim vertical tree trunks ONLY on the extreme left and right edges with small ferns at bottom corners, leaving 70% of the center completely empty pure solid white #FFFFFF background, no text.' },
        { key: 'log', chroma: 'white', prompt: 'Photorealistic macro photograph of a diagonal mossy fallen log or natural branch spanning the lower third from bottom-left to middle-right, cleanly isolated on a pure solid white #FFFFFF background, no animals, no text.' },
        { key: 'hero', chroma: heroChroma, prompt: `Ultra-detailed photorealistic macro studio photograph of ${themeName} centered and angled slightly diagonally, sharp focus, cleanly isolated on a ${heroBgDesc}, no text.` },
        { key: 'fg', chroma: 'white', prompt: 'Photorealistic botanical macro cutout: a few small fresh green leaves ONLY at the very tips of the top-right corner and bottom corners (less than 18% of image area), leaving 82% of the center completely empty pure solid white #FFFFFF background, no text.' }
      ];

      progressText.textContent = 'Gemini APIで5層画像を生成中...';
      let completed = 0;

      // 5層すべての生成が成功するまで表示中のカードには反映しない（途中失敗で既存カードを壊さない）
      const results = [];
      for (const job of jobs) {
        setAiStepState(job.key, 'loading');
        let rawUrl;
        let processed;
        try {
          rawUrl = await callGeminiImageLayer(job.prompt, aspectRatio);
          processed = await processUploadedImage(rawUrl, {
            autoKey: job.chroma !== 'none',
            layerKey: job.key,
            isAiGenerated: true,
            chromaHint: job.chroma,
            forceChroma: job.chroma === 'white' || job.chroma === 'green' || job.chroma === 'magenta'
          });
        } catch (err) {
          setAiStepState(job.key, 'error');
          throw err;
        }
        results.push({ job, rawUrl, url: processed.url });
        setAiStepState(job.key, 'done');
        completed++;
        progressCount.textContent = `${completed}/5`;
        progressBar.style.width = `${Math.round((completed / 5) * 100)}%`;
      }

      viewToken++; // 進行中の別カード読み込みを無効化
      activeCardId = null;
      updateCardTexts(meta);
      renderGeoMap(meta.defaultMapMode || 'jp');
      for (const { job, rawUrl, url } of results) {
        const st = layerState[job.key];
        st.rawSrc = rawUrl;
        st.file = '';
        st.chroma = job.chroma;
        st.x = 0;
        st.y = 0;
        st.scale = 1;
        st.visible = true;
        st.prompt = job.prompt;
        st.dirtyImage = true;
        updateLayerTransform(job.key);
        applyLayerImage(job.key, url, false);
      }
      renderLayerControls();
      markDirty(true);
      await saveCurrentCardToDb(true);
      closeModal();
      replayPopAnimation();
    } finally {
      progressBox.classList.add('hidden');
    }
  }

  // ==========================================
  // 10. D3.js＋TopoJSON 分布地図
  // ==========================================
  let cachedWorldAtlas = null;
  let mapRenderToken = 0;

  function normalizeCoordPairs(list) {
    if (!Array.isArray(list)) return [];
    return list
      .map((pt) => (Array.isArray(pt) ? [Number(pt[0]), Number(pt[1])] : [Number(pt?.lon), Number(pt?.lat)]))
      .filter((pt) => Number.isFinite(pt[0]) && Number.isFinite(pt[1]) && Math.abs(pt[0]) <= 180 && Math.abs(pt[1]) <= 90);
  }

  async function renderGeoMap(mode) {
    const myMapToken = ++mapRenderToken;
    currentMapMode = mode;
    const svgEl = document.getElementById('geoMapSvg');
    const labelOverlay = document.getElementById('mapLabelOverlay');
    if (!svgEl) return;

    const meta = currentMeta || PRESETS[currentPresetKey] || PRESETS.ruriboshi;
    const livesInJapan = meta.livesInJapan !== false;
    const highlightSet = new Set(
      (meta.highlightCountryIds || (livesInJapan ? ['392'] : []))
        .map((id) => String(id).replace(/\D/g, '').padStart(3, '0'))
    );
    const jpPts = livesInJapan ? normalizeCoordPairs(meta.jpPoints) : [];
    const worldPts = normalizeCoordPairs(meta.worldPoints);
    const accent = meta.accent || '#38bdf8';

    labelOverlay.textContent = mode === 'jp'
      ? (meta.mapJpLabel || (livesInJapan ? '日本国内に分布' : '日本には自然分布しません（世界地図を表示）'))
      : (meta.mapWorldLabel || '世界の自然生息分布');

    const btnJp = document.getElementById('btnMapJp');
    const btnWorld = document.getElementById('btnMapWorld');
    if (mode === 'jp') {
      btnJp.className = 'px-2 py-0.5 rounded-md bg-sky-500/35 text-sky-100 font-semibold transition';
      btnWorld.className = 'px-2 py-0.5 rounded-md text-emerald-300/75 hover:text-white transition';
    } else {
      btnWorld.className = 'px-2 py-0.5 rounded-md bg-sky-500/35 text-sky-100 font-semibold transition';
      btnJp.className = 'px-2 py-0.5 rounded-md text-emerald-300/75 hover:text-white transition';
    }

    const w = 356, h = 196;
    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svgEl.innerHTML = '';

    const drawFallbackMap = () => {
      const ns = 'http://www.w3.org/2000/svg';
      const bg = document.createElementNS(ns, 'rect');
      bg.setAttribute('width', w);
      bg.setAttribute('height', h);
      bg.setAttribute('fill', '#071711');
      svgEl.appendChild(bg);

      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', mode === 'jp'
        ? 'M182,16 L205,22 L196,42 L176,38 Z M168,48 L178,76 L154,96 L124,96 L108,108 L98,102 L116,86 L146,80 L160,52 Z M88,102 L98,116 L84,122 L78,108 Z'
        : 'M24,26 L70,22 L84,48 L66,64 L54,56 L36,46 Z M66,68 L90,74 L98,96 L82,122 L70,114 L64,84 Z M116,24 L198,20 L226,44 L214,72 L182,68 L154,60 L124,52 Z M118,56 L150,58 L156,88 L138,112 L118,90 Z M196,86 L232,86 L236,112 L202,114 Z');
      path.setAttribute('fill', mode === 'jp' && !livesInJapan ? '#12261e' : '#194333');
      path.setAttribute('stroke', '#34d399');
      path.setAttribute('stroke-width', '0.7');
      svgEl.appendChild(path);

      const pts = mode === 'jp' ? jpPts : worldPts;
      pts.forEach(([lon, lat]) => {
        const cx = mode === 'jp' ? ((lon - 126) / 22) * w : ((lon + 180) / 360) * w;
        const cy = mode === 'jp' ? ((46.5 - lat) / 17.5) * h : ((90 - lat) / 180) * h;
        if (cx >= 0 && cx <= w && cy >= 0 && cy <= h) {
          const halo = document.createElementNS(ns, 'circle');
          halo.setAttribute('cx', cx.toFixed(1));
          halo.setAttribute('cy', cy.toFixed(1));
          halo.setAttribute('r', '7');
          halo.setAttribute('fill', accent);
          halo.setAttribute('opacity', '0.28');
          svgEl.appendChild(halo);

          const c = document.createElementNS(ns, 'circle');
          c.setAttribute('cx', cx.toFixed(1));
          c.setAttribute('cy', cy.toFixed(1));
          c.setAttribute('r', '3.2');
          c.setAttribute('fill', accent);
          c.setAttribute('stroke', '#ffffff');
          c.setAttribute('stroke-width', '0.7');
          svgEl.appendChild(c);
        }
      });
    };

    if (typeof d3 === 'undefined' || typeof topojson === 'undefined') {
      drawFallbackMap();
      return;
    }

    try {
      if (!cachedWorldAtlas) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3500);
        const res = await fetch('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json', { signal: ctrl.signal });
        clearTimeout(timer);
        if (!res.ok) throw new Error('Atlas fetch failed');
        cachedWorldAtlas = await res.json();
      }
      if (myMapToken !== mapRenderToken) return;
      svgEl.innerHTML = '';

      const svg = d3.select(svgEl);
      const countries = topojson.feature(cachedWorldAtlas, cachedWorldAtlas.objects.countries);

      const projection = mode === 'jp'
        ? d3.geoMercator().center([138, 37.5]).scale(530).translate([w / 2, h / 2 - 4])
        : d3.geoNaturalEarth1().scale(64).translate([w / 2, h / 2 + 2]);

      const pathGen = d3.geoPath().projection(projection);

      if (mode === 'world') {
        svg.append('path')
          .datum({ type: 'Sphere' })
          .attr('d', pathGen)
          .attr('fill', '#071813')
          .attr('stroke', 'rgba(110, 231, 183, 0.14)')
          .attr('stroke-width', 0.6);
      }

      svg.append('g')
        .selectAll('path')
        .data(countries.features)
        .join('path')
        .attr('d', pathGen)
        .attr('fill', (d) => {
          const cid = String(d.id).padStart(3, '0');
          if (mode === 'jp') {
            if (cid === '392') return livesInJapan ? '#1f6b4e' : '#152b22';
            return '#0f251d';
          }
          return highlightSet.has(cid) ? '#1f7a58' : '#112c22';
        })
        .attr('stroke', (d) => {
          const cid = String(d.id).padStart(3, '0');
          if (mode === 'jp') {
            if (cid === '392') return livesInJapan ? '#6ee7b7' : '#335c4b';
            return '#1d4233';
          }
          return highlightSet.has(cid) ? '#6ee7b7' : '#1d4435';
        })
        .attr('stroke-width', (d) => {
          const cid = String(d.id).padStart(3, '0');
          return highlightSet.has(cid) ? 0.85 : 0.5;
        });

      const pts = mode === 'jp' ? jpPts : worldPts;
      const projected = pts
        .map((coord) => projection(coord))
        .filter((xy) => Array.isArray(xy) && Number.isFinite(xy[0]) && Number.isFinite(xy[1]));

      svg.append('g')
        .selectAll('circle.halo')
        .data(projected)
        .join('circle')
        .attr('class', 'halo')
        .attr('cx', (d) => d[0])
        .attr('cy', (d) => d[1])
        .attr('r', mode === 'jp' ? 7.5 : 6.8)
        .attr('fill', accent)
        .attr('fill-opacity', 0.25);

      svg.append('g')
        .selectAll('circle.pin')
        .data(projected)
        .join('circle')
        .attr('class', 'pin')
        .attr('cx', (d) => d[0])
        .attr('cy', (d) => d[1])
        .attr('r', mode === 'jp' ? 3.2 : 3.0)
        .attr('fill', accent)
        .attr('fill-opacity', 0.95)
        .attr('stroke', '#ffffff')
        .attr('stroke-width', 0.8);

      if (mode === 'jp' && !livesInJapan) {
        svg.append('text')
          .attr('x', w / 2)
          .attr('y', h / 2 - 4)
          .attr('text-anchor', 'middle')
          .attr('fill', 'rgba(253, 224, 71, 0.9)')
          .attr('font-size', '9.5px')
          .attr('font-weight', '600')
          .text('日本に自然分布なし（世界タブで分布表示）');
      }
    } catch (_) {
      drawFallbackMap();
    }
  }

  // ==========================================
  // 11. パーティクル生成＆3D回転ループ
  // ==========================================
  function applyCardMode(exploded) {
    isExplodedMode = Boolean(exploded);
    document.body.classList.toggle('mode-exploded', isExplodedMode);
    const btn = document.getElementById('btnToggleCardMode');
    if (btn) {
      btn.textContent = isExplodedMode ? '展開表示' : '一体カード';
      btn.className = isExplodedMode
        ? 'bg-sky-500/30 hover:bg-sky-500/45 border border-sky-300/60 text-sky-50 rounded-full py-1 px-2.5 text-[10.5px] font-bold transition whitespace-nowrap'
        : 'bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-300/50 text-emerald-50 rounded-full py-1 px-2.5 text-[10.5px] font-bold transition whitespace-nowrap';
    }
    initParticles();
  }

  function applyWallStyle(styleName) {
    currentWallStyle = styleName === 'solid' ? 'solid' : 'crystal';
    document.body.classList.toggle('wall-solid', currentWallStyle === 'solid');
    const sel = document.getElementById('selectWallStyle');
    if (sel) sel.value = currentWallStyle;
  }

  function initParticles() {
    if (!particlesLayer) return;
    particlesLayer.innerHTML = '';
    for (let i = 0; i < 16; i++) {
      const dot = document.createElement('span');
      dot.className = 'spore';
      const size = 2.5 + Math.random() * 4.5;
      dot.style.width = `${size.toFixed(1)}px`;
      dot.style.height = `${size.toFixed(1)}px`;
      dot.style.left = `${(8 + Math.random() * 84).toFixed(1)}%`;
      dot.style.top = `${(8 + Math.random() * 84).toFixed(1)}%`;
      if (isExplodedMode) {
        dot.style.setProperty('--z', `${Math.round(24 + Math.random() * 145)}px`);
      } else {
        dot.style.setProperty('--z', `calc(${(6 + Math.random() * 46).toFixed(1)}px * var(--depth-scale))`);
      }
      dot.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 20)}px`);
      dot.style.setProperty('--dy', `${Math.round(-8 - Math.random() * 20)}px`);
      dot.style.setProperty('--dur', `${(3.2 + Math.random() * 3.8).toFixed(2)}s`);
      dot.style.animationDelay = `${(-Math.random() * 5).toFixed(2)}s`;
      particlesLayer.appendChild(dot);
    }
  }

  function shortestAngleDelta(current, target) {
    return (((target - current) % 360) + 540) % 360 - 180;
  }

  let hoverTiltX = 0;
  let hoverTiltY = 0;
  const stageFloorShadow = document.getElementById('stageFloorShadow');

  function animateLoop() {
    if (!isDragging) {
      swayTime += 0.018;
      const swayX = Math.sin(swayTime * 0.85) * 2.4;
      const swayY = Math.cos(swayTime * 0.95) * 3.8;
      const desiredX = Math.max(-52, Math.min(52, targetRotX + swayX + hoverTiltX));
      const desiredY = Math.max(-80, Math.min(80, targetRotY + swayY + hoverTiltY));
      rotX += (desiredX - rotX) * 0.095;
      rotY += (desiredY - rotY) * 0.095;
    } else {
      rotX += (targetRotX - rotX) * 0.24;
      rotY += (targetRotY - rotY) * 0.24;
    }

    const centerZ = isExplodedMode
      ? 56 * currentDepthScale
      : (60 * currentDepthScale + 4) * 0.5;
    cardRig.style.transform = `rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateZ(${(-centerZ).toFixed(1)}px)`;

    // 角度に連動した3Dドロップシャドウ＆側面ライティング
    const shX = (-rotY * 0.16 + 2.5).toFixed(1);
    const shY = (rotX * 0.15 + 5.5).toFixed(1);
    document.documentElement.style.setProperty('--shadow-shift-x', `${shX}px`);
    document.documentElement.style.setProperty('--shadow-shift-y', `${shY}px`);

    const normYRatio = Math.max(-1, Math.min(1, rotY / 65));
    const normXRatio = Math.max(-1, Math.min(1, rotX / 45));
    document.documentElement.style.setProperty('--side-light-left', (1.05 + normYRatio * 0.34).toFixed(2));
    document.documentElement.style.setProperty('--side-light-right', (1.05 - normYRatio * 0.34).toFixed(2));
    document.documentElement.style.setProperty('--side-light-top', (1.08 - normXRatio * 0.28).toFixed(2));
    document.documentElement.style.setProperty('--side-light-bottom', (0.86 + normXRatio * 0.24).toFixed(2));

    if (stageFloorShadow) {
      stageFloorShadow.style.transform = `translateX(calc(-50% + ${(-rotY * 0.55).toFixed(1)}px)) scaleX(${(1 - Math.abs(normYRatio) * 0.22).toFixed(2)})`;
    }

    if (holoGlare) {
      const gx = 50 + rotY * 0.75;
      const gy = 50 - rotX * 0.85;
      holoGlare.style.background =
        `radial-gradient(circle at ${gx.toFixed(1)}% ${gy.toFixed(1)}%, rgba(186, 246, 255, 0.22), transparent 56%), ` +
        `linear-gradient(${(115 + rotY * 0.75).toFixed(1)}deg, transparent 22%, rgba(56, 189, 248, 0.12) 41%, rgba(250, 204, 21, 0.09) 50%, rgba(192, 132, 252, 0.11) 59%, transparent 78%)`;
    }

    requestAnimationFrame(animateLoop);
  }

  function replayPopAnimation() {
    cardRig.classList.add('smooth-transition');
    currentDepthScale = 0.02;
    document.documentElement.style.setProperty('--depth-scale', '0.02');
    setTimeout(() => {
      const val = parseFloat(document.getElementById('depthRange').value);
      currentDepthScale = val;
      document.documentElement.style.setProperty('--depth-scale', String(val));
      setTimeout(() => cardRig.classList.remove('smooth-transition'), 800);
    }, 120);
  }

  // ==========================================
  // 12. モーダル & イベント設定
  // ==========================================
  function openModal(modalEl = aiModal) {
    document.body.classList.add('modal-open');
    modalEl.classList.add('is-open');
  }

  function closeModal() {
    aiModal.classList.remove('is-open');
    metaModal.classList.remove('is-open');
    document.body.classList.remove('modal-open');
  }

  function cycleDbCard(delta) {
    if (!dbCards.length) return;
    const idx = dbCards.findIndex((c) => c.id === activeCardId);
    const nextIdx = idx === -1 ? 0 : (idx + delta + dbCards.length) % dbCards.length;
    if (!confirmDiscardChanges()) return;
    loadDbCard(dbCards[nextIdx], true);
  }

  function onPointerDown(e) {
    if (e.target.closest('button, input, select, textarea, label, aside, .app-modal')) return;
    if (activePointerId !== null) return;
    activePointerId = e.pointerId;
    isDragging = true;
    prevX = e.clientX;
    prevY = e.clientY;
    try { sceneContainer.setPointerCapture(e.pointerId); } catch (_) {}
  }

  function onPointerMove(e) {
    if (isDragging && e.pointerId === activePointerId) {
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      targetRotY = Math.max(-78, Math.min(78, targetRotY + dx * 0.45));
      targetRotX = Math.max(-50, Math.min(50, targetRotX - dy * 0.42));
      prevX = e.clientX;
      prevY = e.clientY;
      return;
    }
    // 非ドラッグ時：カーソルにほのかに追従して3D立体感を強調
    const rect = sceneContainer.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      hoverTiltY = nx * 7.5;
      hoverTiltX = -ny * 5.0;
    }
  }

  sceneContainer.addEventListener('pointerleave', () => {
    hoverTiltX = 0;
    hoverTiltY = 0;
  });

  sceneContainer.addEventListener('dblclick', () => {
    targetRotY = 18;
    targetRotX = -10;
  });

  function onPointerEnd(e) {
    if (activePointerId !== null && e && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
    if (activePointerId !== null) {
      try { sceneContainer.releasePointerCapture(activePointerId); } catch (_) {}
    }
    activePointerId = null;
    isDragging = false;
  }

  sceneContainer.addEventListener('pointerdown', onPointerDown);
  sceneContainer.addEventListener('pointermove', onPointerMove);
  sceneContainer.addEventListener('pointerup', onPointerEnd);
  sceneContainer.addEventListener('pointercancel', onPointerEnd);
  window.addEventListener('blur', () => onPointerEnd());

  function setZenMode(enabled) {
    document.body.classList.toggle('zen-mode', Boolean(enabled));
    if (enabled) {
      layerPanel.classList.remove('is-open');
      collectionDrawer.classList.remove('is-open');
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select')) return;
    // コレクション図鑑を開いている間はビューア側のショートカットを無効化
    if (window.CollectionVault?.isOpen?.()) return;
    if (e.key === 'ArrowLeft') cycleDbCard(-1);
    if (e.key === 'ArrowRight') cycleDbCard(1);
    if (e.key === 'h' || e.key === 'H') setZenMode(!document.body.classList.contains('zen-mode'));
    if (e.key === 'Escape') {
      closeModal();
      if (document.body.classList.contains('zen-mode')) setZenMode(false);
    }
  });

  // スライダー・トグル
  document.getElementById('depthRange').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    currentDepthScale = v;
    document.documentElement.style.setProperty('--depth-scale', String(v));
    document.getElementById('depthValLabel').textContent = `${v.toFixed(2)}x`;
    markDirty(true);
  });

  document.getElementById('extrudeRange').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    document.documentElement.style.setProperty('--extrude-scale', String(v));
    document.getElementById('extrudeValLabel').textContent = `${v.toFixed(2)}x`;
    document.querySelectorAll('.extrude-stack').forEach((stack) => {
      stack.style.display = v <= 0.01 ? 'none' : '';
    });
    markDirty(true);
  });

  document.getElementById('uiZRange').addEventListener('input', (e) => {
    const z = parseInt(e.target.value, 10);
    document.documentElement.style.setProperty('--ui-z', `${z}px`);
    updateUiZLabel(z);
    markDirty(true);
  });

  document.getElementById('btnToggleCardMode').addEventListener('click', () => {
    applyCardMode(!isExplodedMode);
    markDirty(true);
    showToast(isExplodedMode ? 'レイヤー展開表示に切り替えました' : '一体型シャドーボックスカードに切り替えました');
  });

  document.getElementById('selectWallStyle').addEventListener('change', (e) => {
    applyWallStyle(e.target.value);
    markDirty(true);
  });

  document.getElementById('btnToggleRatio').addEventListener('click', (e) => {
    const isLand = document.body.classList.toggle('ratio-landscape');
    e.currentTarget.textContent = isLand ? '横4:3' : '縦5:7';
    markDirty(true);
  });

  document.getElementById('btnResetView').addEventListener('click', () => {
    targetRotY = 18;
    targetRotX = -10;
  });

  document.getElementById('btnGuides').addEventListener('click', () => {
    cardRig.classList.toggle('show-guides');
  });

  document.getElementById('btnPopReplay').addEventListener('click', replayPopAnimation);

  // 棚・ドロワー開閉＆鑑賞モード
  document.getElementById('btnToggleCollection').addEventListener('click', () => {
    if (window.innerWidth >= 1024) {
      document.body.classList.toggle('rail-collapsed');
    } else {
      collectionDrawer.classList.toggle('is-open');
    }
  });
  document.getElementById('btnCloseCollection').addEventListener('click', () => {
    collectionDrawer.classList.remove('is-open');
  });
  // コレクション図鑑（バインダー棚）
  if (window.CollectionVault) {
    window.CollectionVault.init({
      beforeSelect: () => confirmDiscardChanges(),
      onSelect: async (card) => {
        await loadDbCard(card, true);
        window.CollectionVault.setActive(card.id);
      },
      onToggleFavorite: (card) => toggleCardFavorite(card),
      onOpenList: () => {
        if (window.innerWidth >= 1024) {
          document.body.classList.remove('rail-collapsed');
        } else {
          collectionDrawer.classList.add('is-open');
        }
        document.getElementById('collectionSearchInput')?.focus();
      }
    });
    document.getElementById('btnOpenVault')?.addEventListener('click', () => {
      window.CollectionVault.setActive(activeCardId);
      window.CollectionVault.open();
    });
  }
  document.getElementById('btnEnterZen').addEventListener('click', () => setZenMode(true));
  document.getElementById('btnExitZen').addEventListener('click', () => setZenMode(false));
  document.getElementById('btnRefreshDb').addEventListener('click', async () => {
    await fetchDbCards();
    showToast('ローカルDBを再読み込みしました');
  });
  document.getElementById('collectionSearchInput').addEventListener('input', renderCollectionList);
  document.getElementById('btnGroupByCategory')?.addEventListener('click', (e) => {
    isGroupByCategory = !isGroupByCategory;
    e.currentTarget.className = isGroupByCategory
      ? 'px-2 py-1.5 rounded-xl bg-amber-500/25 hover:bg-amber-500/35 border border-amber-400/55 text-[10px] font-bold text-amber-100 transition flex-shrink-0 whitespace-nowrap'
      : 'px-2 py-1.5 rounded-xl bg-white/5 hover:bg-white/14 border border-white/12 text-[10px] font-semibold text-emerald-100 transition flex-shrink-0 whitespace-nowrap';
    renderCollectionList();
  });
  document.getElementById('btnTopbarFav')?.addEventListener('click', () => toggleCardFavorite(activeCardId));
  document.getElementById('btnPanelFav')?.addEventListener('click', () => toggleCardFavorite(activeCardId));

  document.getElementById('btnPrevCard').addEventListener('click', () => cycleDbCard(-1));
  document.getElementById('btnNextCard').addEventListener('click', () => cycleDbCard(1));

  // 右パネル（図鑑 / 調整 2タブ）開閉＆切替
  function switchRightTab(tabName) {
    const isStudio = tabName === 'studio';
    document.getElementById('tabBtnEncyclopedia')?.classList.toggle('is-active', !isStudio);
    document.getElementById('tabBtnStudio')?.classList.toggle('is-active', isStudio);
    document.getElementById('tabPaneEncyclopedia')?.classList.toggle('hidden', isStudio);
    document.getElementById('tabPaneStudio')?.classList.toggle('hidden', !isStudio);
    if (!isStudio) renderGeoMap(currentMapMode);
  }

  document.getElementById('tabBtnEncyclopedia')?.addEventListener('click', () => switchRightTab('encyclopedia'));
  document.getElementById('tabBtnStudio')?.addEventListener('click', () => switchRightTab('studio'));

  document.getElementById('btnTogglePanel').addEventListener('click', () => {
    if (window.innerWidth >= 960) {
      document.body.classList.toggle('info-collapsed');
    } else {
      layerPanel.classList.toggle('is-open');
    }
  });
  document.getElementById('btnClosePanel').addEventListener('click', () => {
    if (window.innerWidth >= 960) {
      document.body.classList.add('info-collapsed');
    } else {
      layerPanel.classList.remove('is-open');
    }
  });

  document.getElementById('toggleUiFront').addEventListener('change', (e) => {
    cardUiFront.classList.toggle('layer-hidden', !e.target.checked);
    markDirty(true);
  });
  document.getElementById('toggleFrame').addEventListener('change', (e) => {
    cardFrame.classList.toggle('layer-hidden', !e.target.checked);
    markDirty(true);
  });
  document.getElementById('toggleParticles').addEventListener('change', (e) => {
    particlesLayer.classList.toggle('layer-hidden', !e.target.checked);
    markDirty(true);
  });
  document.getElementById('toggleHolo').addEventListener('change', (e) => {
    holoGlare.classList.toggle('layer-hidden', !e.target.checked);
    markDirty(true);
  });

  document.getElementById('btnSaveToDb').addEventListener('click', () => saveCurrentCardToDb(false));
  document.getElementById('btnPanelSaveDb').addEventListener('click', () => saveCurrentCardToDb(false));
  document.getElementById('btnResetTransforms').addEventListener('click', () => {
    for (const key of ['bg', 'mid', 'log', 'hero', 'fg']) {
      layerState[key].x = 0;
      layerState[key].y = 0;
      layerState[key].scale = 1;
      layerState[key].visible = true;
      updateLayerTransform(key);
    }
    renderLayerControls();
    markDirty(true);
    showToast('位置と倍率を初期値にリセットしました');
  });

  // 地図切替
  document.getElementById('btnMapJp').addEventListener('click', () => renderGeoMap('jp'));
  document.getElementById('btnMapWorld').addEventListener('click', () => renderGeoMap('world'));

  // ファイル読込＆D&D
  multiFileInput.addEventListener('change', (e) => {
    if (e.target.files?.length) handleBatchUpload(e.target.files);
    e.target.value = '';
  });

  hiddenFileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file || !currentUploadTargetKey) return;
    const targetKey = currentUploadTargetKey;
    const autoKey = document.getElementById('toggleAutoKey').checked && targetKey !== 'bg';
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const rawUrl = ev.target.result;
      const st = layerState[targetKey];
      st.rawSrc = rawUrl;
      st.chroma = autoKey ? 'auto' : 'none';
      st.dirtyImage = true;
      const processed = await processUploadedImage(rawUrl, {
        autoKey,
        layerKey: targetKey,
        isAiGenerated: false,
        chromaHint: st.chroma
      });
      applyLayerImage(targetKey, processed.url, true);
      markDirty(true);
      showToast('レイヤー写真を差し替えました（「DB保存」で反映）');
    };
    reader.readAsDataURL(file);
  });

  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    document.body.classList.add('is-dragover');
  });
  window.addEventListener('dragleave', (e) => {
    if (e.relatedTarget === null) document.body.classList.remove('is-dragover');
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    document.body.classList.remove('is-dragover');
    if (e.dataTransfer?.files?.length) handleBatchUpload(e.dataTransfer.files);
  });

  // モーダル（追加・生成）
  document.getElementById('btnOpenAiModal').addEventListener('click', () => openModal(aiModal));
  document.getElementById('btnCloseAiModal').addEventListener('click', closeModal);
  aiModal.addEventListener('click', (e) => { if (e.target === aiModal) closeModal(); });

  document.getElementById('btnCopyAgyPrompt').addEventListener('click', async () => {
    const val = document.getElementById('agyPromptPreview').value;
    try {
      await navigator.clipboard.writeText(val);
      showToast('Antigravity用のプロンプト例をコピーしました');
    } catch (_) {
      showToast('コピーに失敗しました');
    }
  });

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pKey = btn.getAttribute('data-preset');
      document.querySelectorAll('.preset-btn').forEach((b) => {
        b.className = 'preset-btn text-left p-2 rounded-xl bg-white/5 border border-white/15 hover:bg-white/15 transition';
      });
      btn.className = 'preset-btn text-left p-2 rounded-xl bg-sky-500/25 border border-sky-400/60 transition';
      currentPresetKey = pKey;
      document.getElementById('aiPromptInput').value = '';
    });
  });

  document.querySelectorAll('.quick-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pKey = btn.getAttribute('data-quick-preset');
      if (!confirmDiscardChanges()) return;
      applyRealPhotoPreset(pKey);
    });
  });

  document.getElementById('btnRunWikiGen').addEventListener('click', async () => {
    const customText = document.getElementById('aiPromptInput').value.trim();
    if (!confirmDiscardChanges()) return;
    const progressBox = document.getElementById('aiProgressBox');
    const progressText = document.getElementById('aiProgressText').querySelector('span:last-child');
    document.getElementById('aiErrorBox').classList.add('hidden');
    progressBox.classList.remove('hidden');
    progressText.textContent = '実写写真DBから取得中...';
    try {
      await applyRealPhotoPreset(currentPresetKey, customText);
      closeModal();
      showToast(`「${customText || PRESETS[currentPresetKey].title}」の実写ジオラマを表示しました`);
    } finally {
      progressBox.classList.add('hidden');
    }
  });

  document.getElementById('btnRunAiGen').addEventListener('click', async () => {
    const customText = document.getElementById('aiPromptInput').value.trim();
    const errorBox = document.getElementById('aiErrorBox');
    const errorDetail = document.getElementById('aiErrorDetail');
    if (!confirmDiscardChanges()) return;
    try {
      await generateWithApiKey(currentPresetKey, customText);
    } catch (err) {
      errorDetail.textContent = String(err?.message || err);
      errorBox.classList.remove('hidden');
      showToast('API生成エラー（詳細を確認してください）');
    }
  });

  // 図鑑テキスト編集モーダル
  document.getElementById('btnOpenMetaModal').addEventListener('click', () => {
    const m = currentMeta || PRESETS.ruriboshi;
    const form = document.getElementById('metaForm');
    ['title', 'headerTitle', 'latin', 'collection', 'badge', 'rarity', 'skill', 'size', 'no', 'family', 'season', 'desc', 'ecology', 'mapJpLabel', 'mapWorldLabel'].forEach((field) => {
      if (form.elements[field]) form.elements[field].value = m[field] || '';
    });
    if (form.elements.livesInJapan) form.elements.livesInJapan.checked = m.livesInJapan !== false;
    openModal(metaModal);
  });

  document.getElementById('btnCloseMetaModal').addEventListener('click', closeModal);
  document.getElementById('btnCancelMetaModal').addEventListener('click', closeModal);
  metaModal.addEventListener('click', (e) => { if (e.target === metaModal) closeModal(); });

  document.getElementById('metaForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const prevMeta = currentMeta || PRESETS.ruriboshi;
    const nextMeta = { ...prevMeta };
    ['title', 'headerTitle', 'latin', 'collection', 'badge', 'rarity', 'skill', 'size', 'no', 'family', 'season', 'desc', 'ecology', 'mapJpLabel', 'mapWorldLabel'].forEach((field) => {
      if (form.elements[field]) nextMeta[field] = form.elements[field].value.trim();
    });
    // 学名が変わったときだけ fullLatin を更新し、命名者・年（例: "Harold, 1877"）は残す
    const prevLatin = String(prevMeta.latin || '');
    const prevFull = String(prevMeta.fullLatin || '');
    if (nextMeta.latin !== prevLatin) {
      nextMeta.fullLatin = (prevLatin && prevFull.startsWith(prevLatin))
        ? nextMeta.latin + prevFull.slice(prevLatin.length)
        : nextMeta.latin;
    } else if (!prevFull) {
      nextMeta.fullLatin = nextMeta.latin;
    }
    nextMeta.livesInJapan = Boolean(form.elements.livesInJapan?.checked);
    nextMeta.defaultMapMode = nextMeta.livesInJapan ? 'jp' : 'world';

    updateCardTexts(nextMeta);
    renderGeoMap(nextMeta.defaultMapMode);
    closeModal();
    await saveCurrentCardToDb(false);
  });

  // ==========================================
  // 13. 初期化
  // ==========================================
  async function bootApp() {
    if (isInitialized) return;
    isInitialized = true;
    try {
      renderLayerControls();
      initParticles();
      animateLoop();

      const cards = await fetchDbCards();
      cards.forEach((c) => knownCardIds.add(c.id));
      if (!isStaticMode) connectLiveSync();

      if (cards.length > 0) {
        await loadDbCard(cards[0], true);
      } else {
        await applyRealPhotoPreset('ruriboshi');
      }
    } catch (err) {
      showToast('起動エラー: ' + err.message, 4000);
    }
  }

  window.addEventListener('load', bootApp);
  if (document.readyState === 'complete') bootApp();
})();
