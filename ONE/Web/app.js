/* ==========================================================================
   ONE APP — Versión corregida (initApp resistente a errores)
   ========================================================================== */

/* --- Visor de errores en pantalla (borralo cuando todo funcione) --- */
window.addEventListener('error', function (e) {
  try {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#b00020;color:#fff;font:12px monospace;padding:8px;';
    d.textContent = 'JS: ' + e.message + ' (línea ' + e.lineno + ')';
    (document.body || document.documentElement).appendChild(d);
  } catch (_) {}
});

const videoEl = document.getElementById('realVideoEl');
const audioEl = document.getElementById('realAudioEl');

const TAB_ORDER = ['home', 'explore', 'messages', 'profile'];
const PROFILE_STORAGE_KEY = 'one_custom_profile_v1';
const POSTS_STORAGE_KEY = 'one_profile_posts_v1';
const BIO_MAX_CHARS = 2500;

// Clave de Google Cloud (YouTube Data API v3)
// IMPORTANTE: regenerala en Google Cloud y restringila por paquete + SHA-1.
const YOUTUBE_API_KEY = 'AIzaSyAIKbVDNGWkDXr_JF9o6BstT-f1SafwD6Q';

const LIVE_ROOMS = [];
const DM_CONTACTS = [];

const MUSIC_CATALOG = [
  { id: 'jfKfPfyJRdk', title: 'Lofi Hip Hop Radio — Beats to Relax/Study', artist: 'Lofi Girl · YouTube' },
  { id: '5qap5aO4i9A', title: 'Chill Synth & Night Vibes Mix', artist: 'Synthwave Radio · YouTube' },
  { id: '4xDzrJKXOOY', title: 'Synthwave Radio — Beats to Chill/Game', artist: 'Lofi Girl · YouTube' },
  { id: 'DWcJFNfaw9c', title: 'Deep Focus & Ambient Electronic Mix', artist: 'Ambient Lab · YouTube' },
  { id: 'kJQP7kiw5Fk', title: 'Latin Pop & Dance Hits Session', artist: 'Global Hits · YouTube' },
  { id: 'RgKAFK5djSk', title: 'Acoustic & Pop Anthems Live Mix', artist: 'Live Session · YouTube' }
];

/* ==========================================================================
   HELPERS SEGUROS
   ========================================================================== */
function $(id) {
  return document.getElementById(id);
}

function setImgSrc(id, src) {
  const el = $(id);
  if (el) el.src = src;
}

function safeStep(name, fn) {
  try {
    fn();
  } catch (e) {
    console.error('[ONE] Falló ' + name + ':', e);
    window.__oneErrors = window.__oneErrors || [];
    window.__oneErrors.push(name + ': ' + (e && e.message));
  }
}

/* ==========================================================================
   PERFILES EXACTOS DEL MOTOR ONE ENGINE (30 FPS / 30 FPS+MEJORAS / 60 FPS)
   ========================================================================== */
const ENGINE_TIER_PROFILES = {
  ENTRY: {
    code: 'ENTRY',
    label: 'Gama Entrada',
    targetFps: 30,
    beatIntervalMs: 850,
    enableAura: false,
    enableRipples: false,
    sparkCount: 0,
    uiFrameSkip: 2
  },
  LOW: {
    code: 'LOW',
    label: 'Gama Baja',
    targetFps: 30,
    beatIntervalMs: 700,
    enableAura: true,
    enableRipples: true,
    sparkCount: 1,
    uiFrameSkip: 2
  },
  MID: {
    code: 'MID',
    label: 'Gama Media',
    targetFps: 30,
    beatIntervalMs: 560,
    enableAura: true,
    enableRipples: true,
    sparkCount: 2,
    uiFrameSkip: 2
  },
  MID_HIGH: {
    code: 'MID_HIGH',
    label: 'Gama Media-Alta',
    targetFps: 30,
    beatIntervalMs: 460,
    enableAura: true,
    enableRipples: true,
    sparkCount: 3,
    uiFrameSkip: 1
  },
  HIGH: {
    code: 'HIGH',
    label: 'Gama Alta',
    targetFps: 60,
    beatIntervalMs: 400,
    enableAura: true,
    enableRipples: true,
    sparkCount: 3,
    uiFrameSkip: 1
  }
};

function detectFallbackTier() {
  const ram = Number(navigator.deviceMemory) || 4;
  const cores = Number(navigator.hardwareConcurrency) || 4;
  if (ram <= 2 || cores <= 2) return ENGINE_TIER_PROFILES.ENTRY;
  if (ram <= 3 || cores <= 4) return ENGINE_TIER_PROFILES.LOW;
  if (ram <= 4) return ENGINE_TIER_PROFILES.MID;
  if (ram <= 6) return ENGINE_TIER_PROFILES.MID_HIGH;
  return ENGINE_TIER_PROFILES.HIGH;
}

function resolveTierFromEngine(rawTier, reportedTargetFps) {
  const t = String(rawTier || '').toUpperCase().trim();
  if (t === 'ENTRY' || t.includes('ENTRADA')) return ENGINE_TIER_PROFILES.ENTRY;
  if (t === 'LOW' || t.includes('BAJA')) return ENGINE_TIER_PROFILES.LOW;
  if (t === 'UPPER_MID' || t === 'UPPER-MID' || t.includes('UPPER')) return ENGINE_TIER_PROFILES.MID_HIGH;
  if (t === 'MID_HIGH' || t === 'MID-HIGH' || t.includes('MEDIA_ALTA') || t.includes('MEDIA-ALTA')) {
    return ENGINE_TIER_PROFILES.MID_HIGH;
  }
  if (t === 'MID' || t.includes('MEDIA')) return ENGINE_TIER_PROFILES.MID;
  if (t === 'HIGH' || t.includes('ALTA')) return ENGINE_TIER_PROFILES.HIGH;

  const target = Number(reportedTargetFps) || 0;
  if (target >= 55) return ENGINE_TIER_PROFILES.HIGH;
  return null;
}

function loadStoredProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      return Object.assign({
        name: 'Mi Perfil',
        handle: '@usuario',
        bio: '',
        discordUrl: '',
        instagramUrl: '',
        avatarDataUrl: '',
        coverDataUrl: ''
      }, JSON.parse(raw));
    }
  } catch (e) {}
  return {
    name: 'Mi Perfil',
    handle: '@usuario',
    bio: '',
    discordUrl: '',
    instagramUrl: '',
    avatarDataUrl: '',
    coverDataUrl: ''
  };
}

function loadStoredPosts() {
  try {
    const raw = localStorage.getItem(POSTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {}
  return [];
}

const initialTier = detectFallbackTier();

let appState = {
  engineMounted: false,
  activeTab: 'home',
  exploreFilter: 'ALL',
  activeRoom: null,
  activeMediaEl: null,
  activeYouTubeId: null,
  lastSearchResults: [],
  musicSearchOpen: false,
  isPlaying: false,
  myMicOn: false,
  roomsCreatedCount: 0,
  reactionsSent: 0,
  activeDmId: null,
  synthCtx: null,
  synthTimer: null,
  synthActive: false,
  ytBeatTimer: null,
  visualArtCache: {},
  enginePulse: 1,
  engineEnergy: 0.25,
  deviceProfile: initialTier,
  engineTier: initialTier.code,
  measuredFps: initialTier.targetFps,
  frameCounter: 0,
  lastPulseDispatch: 0,
  notifications: [],
  currentBannerNotif: null,
  bannerTimer: null,
  profile: loadStoredProfile(),
  posts: loadStoredPosts(),
  pendingPostPhotoDataUrl: '',
  swipe: {
    active: false,
    lockedAxis: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    deltaX: 0
  }
};

/* ==========================================================================
   ESTILOS DE SALA (SOLO #roomOverlay / #roomOverlay.active)
   ========================================================================== */
function injectEngineReactiveStyles() {
  if (document.getElementById('oneEngineLiveCss')) return;
  const style = document.createElement('style');
  style.id = 'oneEngineLiveCss';
  style.textContent = `
    :root {
      --engine-pulse: 1;
      --engine-energy: 0.25;
      --engine-c1: #7C4DFF;
      --engine-c2: #00E5FF;
    }

    #roomOverlay.active {
      position: fixed !important;
      inset: 0 !important;
      width: 100% !important;
      height: 100% !important;
      background:
        radial-gradient(circle at 50% 14%, rgba(124, 77, 255, 0.16), transparent 52%),
        linear-gradient(180deg, #090A14 0%, #070811 100%) !important;
      z-index: 80 !important;
      overflow: hidden !important;
      box-sizing: border-box !important;
      display: flex !important;
      flex-direction: column !important;
      justify-content: space-between !important;
      padding: 10px 10px 12px !important;
      gap: 8px !important;
    }

    #roomOverlay.active canvas {
      pointer-events: none !important;
    }

    #roomOverlay.active #ytPlayerFrame,
    #roomOverlay.active .yt-player-wrap,
    #roomOverlay.active .video-stage,
    #roomOverlay.active .media-card {
      pointer-events: auto !important;
      touch-action: manipulation !important;
      transform: none !important;
      position: relative;
      z-index: 20 !important;
    }

    #roomOverlay.active .room-top-bar,
    #roomOverlay.active #roomTopBarCustom {
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      width: 100% !important;
      padding: 2px 0 !important;
      gap: 8px !important;
      position: relative;
      z-index: 40;
      flex-shrink: 0 !important;
    }

    #roomOverlay.active .room-top-left-group {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    #roomOverlay.active .room-top-right-group {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-left: auto;
      padding-right: 0;
    }

    #roomOverlay.active .room-mini-modern-btn {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.06);
      color: #F4F6FF;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
      flex-shrink: 0;
    }

    #roomOverlay.active .room-search-icon-btn {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(124, 77, 255, 0.28);
      color: #FFFFFF;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
      flex-shrink: 0;
    }

    #roomOverlay.active .room-search-icon-btn.active {
      border-color: var(--engine-c2);
      background: #7C4DFF;
    }

    #roomSearchPopover {
      position: fixed;
      top: 54px;
      right: 8px;
      left: 8px;
      max-width: 440px;
      margin-left: auto;
      background: #0E0F1C;
      border: 1px solid rgba(124, 77, 255, 0.45);
      border-radius: 18px;
      padding: 10px;
      z-index: 95;
      display: none;
      flex-direction: column;
      gap: 8px;
    }

    #roomSearchPopover.open {
      display: flex;
    }

    #roomSearchPopover .yt-search-row {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    #roomSearchPopover #ytResultsList {
      max-height: 220px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    #roomOverlay .reactions-row,
    #roomOverlay .room-reactions-row,
    #roomOverlay #roomReactionsBar,
    #roomOverlay #roomPlayBtn,
    #roomOverlay #mediaSeekBar,
    #roomOverlay #timeCurrent,
    #roomOverlay #timeTotal,
    #roomOverlay .seek-row,
    #roomOverlay .media-progress-row,
    #roomOverlay #roomTrackTitle,
    #roomOverlay #roomTrackArtist {
      display: none !important;
    }

    #roomOverlay.active .room-mode-header-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
    }

    #roomOverlay.active #roomMicBtn.modern-mic-btn {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 7px 13px;
      border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.08);
      color: #F3F5FF;
      font-size: 0.75rem;
      font-weight: 700;
      cursor: pointer;
    }

    #roomOverlay.active #roomMicBtn.modern-mic-btn.live {
      border-color: var(--engine-c2);
      background: rgba(124, 77, 255, 0.42);
      color: #FFFFFF;
    }

    #roomOverlay.active #roomChatFeed {
      flex: 1 1 auto !important;
      min-height: 160px !important;
      max-height: none !important;
      overflow-y: auto !important;
      display: flex !important;
      flex-direction: column !important;
      gap: 6px !important;
      padding: 6px 4px !important;
    }

    #roomOverlay.active .room-bottom-bar,
    #roomOverlay.active .room-controls-card {
      padding: 10px !important;
      gap: 8px !important;
      flex-shrink: 0 !important;
      background: #0F101E !important;
    }

    #roomOverlay.active {
      padding-top: 6px !important;
    }

    #roomOverlay.active #roomTopBarCustom {
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      width: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
      gap: 8px !important;
      flex-shrink: 0 !important;
      position: relative;
      z-index: 60;
    }

    #roomOverlay.active #roomTopBarCustom .room-top-right-group {
      margin-left: auto !important;
      gap: 8px !important;
    }

    #roomOverlay.active .room-mini-modern-btn,
    #roomOverlay.active .room-search-icon-btn {
      width: 40px !important;
      height: 40px !important;
      border-radius: 14px !important;
      border: 1px solid rgba(255, 255, 255, 0.16) !important;
      background: linear-gradient(145deg, rgba(255, 255, 255, 0.12), rgba(255, 255, 255, 0.04)) !important;
      -webkit-backdrop-filter: blur(10px);
      backdrop-filter: blur(10px);
      color: #FFFFFF !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      padding: 0 !important;
      margin: 0 !important;
      font-size: 0 !important;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
      transition: transform 0.15s ease, background 0.15s ease;
    }

    #roomOverlay.active .room-search-icon-btn {
      background: linear-gradient(145deg, #7C4DFF, #5B33D6) !important;
      border-color: rgba(255, 255, 255, 0.28) !important;
      box-shadow: 0 4px 16px rgba(124, 77, 255, 0.55);
    }

    #roomOverlay.active .room-search-icon-btn.active {
      background: linear-gradient(145deg, #00E5FF, #7C4DFF) !important;
    }

    #roomOverlay.active .room-mini-modern-btn:active,
    #roomOverlay.active .room-search-icon-btn:active {
      transform: scale(0.92);
    }

    #roomOverlay.active .room-leave-modern-btn {
      height: 40px !important;
      padding: 0 16px !important;
      border-radius: 14px !important;
      border: 1px solid rgba(255, 90, 120, 0.4) !important;
      background: rgba(255, 60, 100, 0.14) !important;
      color: #FF8AA3 !important;
      font-size: 0.8rem !important;
      font-weight: 700 !important;
      cursor: pointer;
      margin: 0 !important;
    }

    #roomSearchPopover {
      position: fixed !important;
      top: 56px !important;
      right: 8px !important;
      left: 8px !important;
      max-width: 460px;
      margin-left: auto;
      background: rgba(14, 15, 28, 0.97) !important;
      border: 1px solid rgba(124, 77, 255, 0.5) !important;
      border-radius: 20px !important;
      padding: 10px !important;
      z-index: 95 !important;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.6);
    }

    #roomSearchPopover #ytSearchInput {
      width: 100%;
      box-sizing: border-box;
      height: 42px;
      border-radius: 14px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.06);
      color: #F4F6FF;
      padding: 0 14px;
      font-size: 16px;
      outline: none;
    }

    #roomSearchPopover .room-search-go-btn {
      width: 42px;
      height: 42px;
      flex-shrink: 0;
      border-radius: 14px;
      border: none;
      background: linear-gradient(145deg, #7C4DFF, #00B8D4);
      color: #FFFFFF;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      cursor: pointer;
    }

    #roomOverlay.active {
      justify-content: flex-start !important;
      gap: 6px !important;
    }

    #roomOverlay.active .room-stage-fix {
      flex: 0 0 auto !important;
      height: auto !important;
      min-height: 0 !important;
      margin: 2px 0 0 !important;
      align-self: stretch !important;
      justify-content: flex-start !important;
      align-items: stretch !important;
    }

    #roomOverlay.active #roomChatFeed {
      flex: 1 1 0 !important;
      min-height: 0 !important;
    }

    #roomOverlay.active .room-chat-fix {
      flex: 1 1 0 !important;
      min-height: 0 !important;
      height: auto !important;
      display: flex !important;
      flex-direction: column !important;
      overflow: hidden !important;
      margin: 0 !important;
      padding: 0 !important;
    }

    #roomOverlay.active #roomChatFeed {
      flex: 1 1 0 !important;
      min-height: 0 !important;
      height: auto !important;
      overflow-y: auto !important;
      -webkit-overflow-scrolling: touch;
      display: flex !important;
      flex-direction: column !important;
      gap: 6px !important;
      padding: 6px 2px !important;
    }

    #roomOverlay.active #roomChatFeed > :first-child {
      margin-top: auto !important;
    }

    #roomOverlay.active #roomChatFeed .room-chat-line {
      align-self: flex-start;
      max-width: 88%;
      word-break: break-word;
      overflow-wrap: anywhere;
      flex-shrink: 0;
    }

    #roomOverlay.active .room-controls-fix {
      flex: 0 0 auto !important;
      margin-top: auto !important;
      margin-bottom: 0 !important;
      padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px)) !important;
    }

    .one-visual-ripple {
      position: fixed;
      left: 50%;
      top: 32%;
      width: 38px;
      height: 38px;
      margin-left: -19px;
      margin-top: -19px;
      border-radius: 50%;
      border: 2px solid var(--engine-c2);
      pointer-events: none !important;
      z-index: 9999;
      animation: oneRippleExpand 0.72s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }

    .one-floating-spark {
      position: fixed;
      font-size: 1.55rem;
      pointer-events: none !important;
      z-index: 10000;
      animation: oneSparkFloat 0.98s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }

    @keyframes oneRippleExpand {
      0% {
        opacity: 0.9;
        transform: scale(0.45);
      }
      100% {
        opacity: 0;
        transform: scale(8.8);
      }
    }

    @keyframes oneSparkFloat {
      0% {
        opacity: 0;
        transform: translate3d(0, 12px, 0) scale(0.65);
      }
      20% {
        opacity: 1;
        transform: translate3d(0, -10px, 0) scale(1.14);
      }
      100% {
        opacity: 0;
        transform: translate3d(var(--dx, 0px), -125px, 0) scale(0.95);
      }
    }
  `;
  document.head.appendChild(style);
}

function renderModernMicContent(isLive) {
  return `
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <rect x="9" y="2" width="6" height="12" rx="3"></rect>
      <path d="M5 10v1a7 7 0 0 0 14 0v-1"></path>
      <line x1="12" y1="18" x2="12" y2="22"></line>
      <line x1="8" y1="22" x2="16" y2="22"></line>
    </svg>
    <span>${isLive ? 'Mic ON' : 'Mic'}</span>
  `;
}

/* ==========================================================================
   REORGANIZACIÓN DEL DOM DE LA SALA
   ========================================================================== */
function setupCleanRoomLayout() {
  const roomOverlay = document.getElementById('roomOverlay');
  if (!roomOverlay || roomOverlay.dataset.cleanLayoutReady === '1') return;
  roomOverlay.dataset.cleanLayoutReady = '1';

  const ICON_SEARCH = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="10.5" cy="10.5" r="6.5"></circle>
      <line x1="15.5" y1="15.5" x2="21" y2="21"></line>
    </svg>`;
  const ICON_MINIMIZE = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="6 9 12 15 18 9"></polyline>
    </svg>`;

  /* 1. Limpiar reacciones, barra de progreso y tiempos */
  safeStep('room-clean', () => {
    roomOverlay.querySelectorAll('button').forEach(btn => {
      const oc = btn.getAttribute('onclick') || '';
      if (oc.includes('sendRoomReaction')) {
        const row = btn.parentElement;
        if (row && row !== roomOverlay) row.remove(); else btn.remove();
      }
    });
    const seekBar = document.getElementById('mediaSeekBar');
    if (seekBar) {
      const seekRow = seekBar.parentElement;
      if (seekRow && seekRow !== roomOverlay) seekRow.remove(); else seekBar.remove();
    }
    ['timeCurrent', 'timeTotal'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.remove();
    });
    const playBtn = document.getElementById('roomPlayBtn');
    if (playBtn) playBtn.style.display = 'none';
  });

  /* 2. Mic + modos */
  safeStep('room-mic', () => {
    const micBtn = document.getElementById('roomMicBtn');
    const modeMusicBtn = document.getElementById('btnModeMusic');
    if (micBtn) {
      micBtn.className = 'modern-mic-btn';
      micBtn.innerHTML = renderModernMicContent(false);
    }
    if (modeMusicBtn && modeMusicBtn.parentElement) {
      const modeGroup = modeMusicBtn.parentElement;
      const modeParent = modeGroup.parentElement;
      if (modeParent && modeParent !== roomOverlay) {
        const controlsRow = document.createElement('div');
        controlsRow.className = 'room-mode-header-row';
        if (micBtn) controlsRow.appendChild(micBtn);
        controlsRow.appendChild(modeGroup);
        modeParent.insertBefore(controlsRow, modeParent.firstChild);
      }
    }
  });

  /* 3. Barra superior nueva: [minimizar][EN VIVO] ........ [Salir][lupa] */
  safeStep('room-topbar', () => {
    const allBtns = Array.from(roomOverlay.querySelectorAll('button'));
    const miniBtn = allBtns.find(b =>
      (b.getAttribute('onclick') || '').includes('minimizeRoom') ||
      /mini/i.test(b.textContent || ''));
    const leaveBtn = allBtns.find(b =>
      (b.getAttribute('onclick') || '').includes('leaveRoom') ||
      (b.textContent || '').trim() === 'Salir');
    const liveBadge = document.getElementById('roomLiveBadge');

    const oldBars = new Set();
    [miniBtn, leaveBtn, liveBadge].forEach(el => {
      if (el && el.parentElement && el.parentElement !== roomOverlay) oldBars.add(el.parentElement);
    });

    const bar = document.createElement('div');
    bar.id = 'roomTopBarCustom';

    const left = document.createElement('div');
    left.className = 'room-top-left-group';
    const right = document.createElement('div');
    right.className = 'room-top-right-group';

    if (miniBtn) {
      miniBtn.className = 'room-mini-modern-btn';
      miniBtn.setAttribute('aria-label', 'Minimizar sala');
      miniBtn.removeAttribute('style');
      miniBtn.innerHTML = ICON_MINIMIZE;
      left.appendChild(miniBtn);
    }
    if (liveBadge) left.appendChild(liveBadge);

    if (leaveBtn) {
      leaveBtn.className = 'room-leave-modern-btn';
      leaveBtn.removeAttribute('style');
      right.appendChild(leaveBtn);
    }

    const searchBtn = document.createElement('button');
    searchBtn.type = 'button';
    searchBtn.id = 'roomTopSearchBtn';
    searchBtn.className = 'room-search-icon-btn';
    searchBtn.setAttribute('aria-label', 'Buscar música o video');
    searchBtn.innerHTML = ICON_SEARCH;
    searchBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleRoomMusicSearch();
    });
    right.appendChild(searchBtn);

    bar.appendChild(left);
    bar.appendChild(right);
    roomOverlay.insertBefore(bar, roomOverlay.firstChild);

    // ocultar contenedores viejos que quedaron vacíos
    oldBars.forEach(el => {
      if (!el.querySelector('button, input, iframe, canvas, #roomChatFeed')) {
        el.style.display = 'none';
      }
    });
  });

  /* 4. Buscador: sale de la pantalla y pasa a un panel que se abre con la lupa */
  safeStep('room-search', () => {
    const searchInput = document.getElementById('ytSearchInput');
    const resultsList = document.getElementById('ytResultsList');
    if (!searchInput) return;

    const playerFrame = document.getElementById('ytPlayerFrame');
    const chatFeed = document.getElementById('roomChatFeed');

    // tarjeta vieja = el ancestro más alto que NO contiene reproductor ni chat
    let card = searchInput;
    while (
      card.parentElement &&
      card.parentElement !== roomOverlay &&
      !(playerFrame && card.parentElement.contains(playerFrame)) &&
      !(chatFeed && card.parentElement.contains(chatFeed))
    ) {
      card = card.parentElement;
    }

    const popover = document.createElement('div');
    popover.id = 'roomSearchPopover';

    const row = document.createElement('div');
    row.className = 'yt-search-row';

    searchInput.placeholder = 'Buscar canción, artista o link...';
    searchInput.style.flex = '1';
    searchInput.style.minWidth = '0';
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        searchYouTubeMusic();
      }
    });

    const runBtn = document.createElement('button');
    runBtn.type = 'button';
    runBtn.className = 'room-search-go-btn';
    runBtn.setAttribute('aria-label', 'Buscar');
    runBtn.innerHTML = ICON_SEARCH;
    runBtn.addEventListener('click', () => searchYouTubeMusic());

    row.appendChild(searchInput);
    row.appendChild(runBtn);
    popover.appendChild(row);
    if (resultsList) popover.appendChild(resultsList);

    roomOverlay.appendChild(popover);

    // ocultar (no borrar) la tarjeta vieja para liberar espacio al chat
    if (card && card !== roomOverlay && !card.contains(popover)) {
      card.style.display = 'none';
    }
  });

  /* 5. Chat: Enter envía */
  safeStep('room-chat', () => {
    const chatInput = document.getElementById('roomChatInput');
    if (chatInput) {
      chatInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          sendRoomChat();
        }
      });
    }
  });

  /* 5b. Subir el reproductor: pegado bajo la barra, el chat se queda el resto */
  safeStep('room-stage', () => {
    const frame = document.getElementById('ytPlayerFrame');
    const placeholder = document.getElementById('ytPlaceholder');
    const chat = document.getElementById('roomChatFeed');
    const anchor = frame || placeholder;
    if (!anchor) return;
    let el = anchor;
    while (el.parentElement && el.parentElement !== roomOverlay) el = el.parentElement;
    if (el && el !== roomOverlay && !(chat && el.contains(chat))) {
      el.classList.add('room-stage-fix');
    }
  });

  /* 5c. Chat ocupa el espacio libre; controles (mic/modos/escribir) abajo del todo */
  safeStep('room-chat-layout', () => {
    const chat = document.getElementById('roomChatFeed');
    const input = document.getElementById('roomChatInput');
    const topOf = (node) => {
      let el = node;
      while (el && el.parentElement && el.parentElement !== roomOverlay) el = el.parentElement;
      return (el && el.parentElement === roomOverlay) ? el : null;
    };
    const chatTop = chat ? topOf(chat) : null;
    const ctrlTop = input ? topOf(input) : null;
    if (chatTop) chatTop.classList.add('room-chat-fix');
    if (ctrlTop && ctrlTop !== chatTop) {
      ctrlTop.classList.add('room-controls-fix');
      roomOverlay.appendChild(ctrlTop); // siempre el último = abajo del todo
    }
    const pop = document.getElementById('roomSearchPopover');
    if (pop) roomOverlay.appendChild(pop);
  });

  /* 6. Cerrar el buscador al tocar afuera */
  roomOverlay.addEventListener('click', (e) => {
    if (!appState.musicSearchOpen) return;
    const pop = document.getElementById('roomSearchPopover');
    const btn = document.getElementById('roomTopSearchBtn');
    if (pop && !pop.contains(e.target) && btn && !btn.contains(e.target)) {
      toggleRoomMusicSearch(false);
    }
  });
}

function toggleRoomMusicSearch(forceState = null) {
  const pop = document.getElementById('roomSearchPopover');
  const btn = document.getElementById('roomTopSearchBtn');
  if (!pop) return;

  const willOpen = typeof forceState === 'boolean' ? forceState : !appState.musicSearchOpen;
  appState.musicSearchOpen = willOpen;
  pop.classList.toggle('open', willOpen);
  if (btn) btn.classList.toggle('active', willOpen);

  if (willOpen) {
    const input = document.getElementById('ytSearchInput');
    if (input) {
      setTimeout(() => input.focus(), 60);
    }
  }
}

function applyDeviceTierProfile(tierObj) {
  if (!tierObj) return;
  const changed = appState.deviceProfile.code !== tierObj.code;
  appState.deviceProfile = tierObj;
  appState.engineTier = tierObj.code;

  document.body.classList.remove('tier-entry', 'tier-low', 'tier-mid', 'tier-mid_high', 'tier-high');
  document.body.classList.add(`tier-${tierObj.code.toLowerCase()}`);

  if (changed && appState.activeRoom && appState.isPlaying && appState.activeYouTubeId) {
    startYouTubeEngineBeat();
  }
}

function triggerVisualScreenFx(emoji = null, intensity = 1) {
  const tier = appState.deviceProfile;
  if (tier.enableRipples) {
    const ripple = document.createElement('div');
    ripple.className = 'one-visual-ripple';
    document.body.appendChild(ripple);
    setTimeout(() => ripple.remove(), 760);
  }

  if (emoji && tier.sparkCount > 0) {
    const count = Math.min(tier.sparkCount, intensity > 1 ? tier.sparkCount : 1);
    for (let i = 0; i < count; i++) {
      const spark = document.createElement('div');
      spark.className = 'one-floating-spark';
      spark.textContent = emoji;
      const offsetX = (Math.random() - 0.5) * 130;
      spark.style.left = `calc(50% + ${(Math.random() - 0.5) * 76}px)`;
      spark.style.top = '54%';
      spark.style.setProperty('--dx', `${offsetX.toFixed(0)}px`);
      document.body.appendChild(spark);
      setTimeout(() => spark.remove(), 1020);
    }
  }
}

/* ==========================================================================
   PULSO RÍTMICO ADAPTADO AL TIER DE ONE ENGINE
   ========================================================================== */
function startYouTubeEngineBeat() {
  stopYouTubeEngineBeat();
  const tier = appState.deviceProfile;
  let beatStep = 0;

  appState.ytBeatTimer = setInterval(() => {
    if (!appState.activeRoom || !appState.isPlaying) return;
    beatStep++;
    const isStrongBeat = beatStep % 2 === 0;
    const intensity = isStrongBeat ? 0.9 : 0.52;

    appState.engineEnergy = intensity;
    document.documentElement.style.setProperty('--engine-energy', intensity.toFixed(3));

    engineDispatch('IMPACT_FX', {
      type: 'RIPPLE',
      fromNode: '1',
      intensity
    });

    if (beatStep % 8 === 0) {
      const palettes = [
        { primary: '#7C4DFF', secondary: '#00E5FF' },
        { primary: '#FF2A85', secondary: '#00E5FF' },
        { primary: '#651FFF', secondary: '#18FFFF' }
      ];
      const pal = palettes[(beatStep / 8) % palettes.length];
      document.documentElement.style.setProperty('--engine-c1', pal.primary);
      document.documentElement.style.setProperty('--engine-c2', pal.secondary);
      engineDispatch('MEDIA_SIGNAL', pal);
    }
  }, tier.beatIntervalMs);
}

function stopYouTubeEngineBeat() {
  if (appState.ytBeatTimer) {
    clearInterval(appState.ytBeatTimer);
    appState.ytBeatTimer = null;
  }
}

function persistProfileState() {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(appState.profile));
  } catch (e) {
    showToast('No se pudo guardar en almacenamiento local');
  }
}

function persistPostsState() {
  try {
    localStorage.setItem(POSTS_STORAGE_KEY, JSON.stringify(appState.posts));
  } catch (e) {
    showToast('La imagen es muy pesada para guardar localmente');
  }
}

/* ==========================================================================
   BUSCADOR DE MÚSICA (GOOGLE CLOUD YOUTUBE DATA API V3) + REPRODUCTOR
   ========================================================================== */
function extractYouTubeId(input) {
  if (!input) return null;
  const trimmed = input.trim();
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/,
    /^([A-Za-z0-9_-]{11})$/
  ];
  for (const re of patterns) {
    const m = trimmed.match(re);
    if (m && m[1]) return m[1];
  }
  return null;
}

function decodeHtmlEntities(str) {
  const txt = document.createElement('textarea');
  txt.innerHTML = String(str || '');
  return txt.value;
}

async function fetchEmbeddableFlags(videoIds, apiKey) {
  const allowedSet = new Set(videoIds);
  if (!videoIds.length) return allowedSet;

  try {
    const detailsUrl =
      `https://www.googleapis.com/youtube/v3/videos` +
      `?part=status&id=${encodeURIComponent(videoIds.join(','))}` +
      `&key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(detailsUrl);
    if (!res.ok) return allowedSet;

    const data = await res.json();
    if (!Array.isArray(data.items) || !data.items.length) return allowedSet;

    const embeddableIds = new Set();
    data.items.forEach(item => {
      if (item && item.id && item.status && item.status.embeddable !== false) {
        embeddableIds.add(item.id);
      }
    });
    return embeddableIds.size ? embeddableIds : allowedSet;
  } catch (e) {
    return allowedSet;
  }
}

async function fetchYouTubeVideosFromGoogleCloud(query) {
  const cleanKey = (YOUTUBE_API_KEY || '').trim();
  if (!cleanKey) {
    return null;
  }

  const searchUrl =
    `https://www.googleapis.com/youtube/v3/search` +
    `?part=snippet&type=video&videoEmbeddable=true&maxResults=8` +
    `&q=${encodeURIComponent(query)}` +
    `&key=${encodeURIComponent(cleanKey)}`;

  const res = await fetch(searchUrl);
  if (!res.ok) {
    let reason = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson && errJson.error && errJson.error.message) {
        reason = errJson.error.message;
      }
    } catch (e) {}
    throw new Error(reason);
  }

  const data = await res.json();
  if (!Array.isArray(data.items)) return [];

  const rawItems = data.items
    .filter(item => item.id && item.id.videoId)
    .map(item => ({
      id: item.id.videoId,
      title: (item.snippet && item.snippet.title) ? decodeHtmlEntities(item.snippet.title) : 'Video de YouTube',
      artist: (item.snippet && item.snippet.channelTitle)
        ? `${decodeHtmlEntities(item.snippet.channelTitle)} · YouTube`
        : 'YouTube'
    }));

  const embeddableIds = await fetchEmbeddableFlags(rawItems.map(i => i.id), cleanKey);
  return rawItems.filter(i => embeddableIds.has(i.id));
}

async function searchYouTubeMusic() {
  const input = document.getElementById('ytSearchInput');
  const query = (input ? input.value : '').trim();
  if (!query) {
    renderYouTubeResults(MUSIC_CATALOG);
    return;
  }

  const directId = extractYouTubeId(query);
  if (directId) {
    playYouTubeTrack(directId, `Video de YouTube (${directId})`, 'Enlace directo · YouTube');
    toggleRoomMusicSearch(false);
    return;
  }

  const customSearchItem = {
    id: null,
    query: query,
    title: `Reproducir búsqueda directa: "${query}"`,
    artist: 'YouTube Embed Search'
  };

  if (YOUTUBE_API_KEY && YOUTUBE_API_KEY.trim()) {
    showToast('Buscando en YouTube...');
    try {
      const apiItems = await fetchYouTubeVideosFromGoogleCloud(query);
      renderYouTubeResults(apiItems && apiItems.length ? [...apiItems, customSearchItem] : [customSearchItem]);
      engineDispatch('IMPACT_FX', { type: 'RIPPLE', fromNode: '1', intensity: 0.75 });
      triggerVisualScreenFx(null, 0.7);
      return;
    } catch (err) {
      showToast('No se pudo consultar la API de YouTube; usando búsqueda local');
    }
  }

  const qLower = query.toLowerCase();
  const matches = MUSIC_CATALOG.filter(item =>
    item.title.toLowerCase().includes(qLower) || item.artist.toLowerCase().includes(qLower)
  );

  renderYouTubeResults([customSearchItem, ...matches]);
  engineDispatch('IMPACT_FX', { type: 'RIPPLE', fromNode: '1', intensity: 0.75 });
}

function selectYouTubeResult(index) {
  const item = appState.lastSearchResults[index];
  if (!item) return;
  toggleRoomMusicSearch(false);
  if (item.id) {
    playYouTubeTrack(item.id, item.title, item.artist);
  } else if (item.query) {
    playYouTubeSearchQuery(item.query);
  }
}

function renderYouTubeResults(items) {
  const list = document.getElementById('ytResultsList');
  if (!list) return;
  appState.lastSearchResults = Array.isArray(items) ? items : [];

  list.innerHTML = appState.lastSearchResults.map((item, idx) => {
    const safeTitle = escapeHtml(item.title);
    const safeArtist = escapeHtml(item.artist);
    if (item.id) {
      return `
        <div class="yt-result-item" onclick="selectYouTubeResult(${idx})">
          <div style="min-width:0;flex:1;">
            <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${safeTitle}</div>
            <div style="font-size:0.66rem;color:var(--text-muted);">${safeArtist}</div>
          </div>
          <button type="button" class="btn-primary" style="padding:5px 10px;font-size:0.68rem;">Ver</button>
        </div>
      `;
    }
    return `
      <div class="yt-result-item" onclick="selectYouTubeResult(${idx})">
        <div style="min-width:0;flex:1;">
          <div style="font-weight:700;color:var(--one-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${safeTitle}</div>
          <div style="font-size:0.66rem;color:var(--text-muted);">${safeArtist}</div>
        </div>
        <button type="button" class="btn-primary" style="padding:5px 10px;font-size:0.68rem;">Abrir</button>
      </div>
    `;
  }).join('');
}

function setTextIfExists(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function playYouTubeTrack(videoId, title, artist) {
  if (!videoId) return;
  stopAllMedia();
  appState.activeYouTubeId = videoId;
  appState.isPlaying = true;

  const placeholder = document.getElementById('ytPlaceholder');
  const frame = document.getElementById('ytPlayerFrame');
  if (placeholder) placeholder.style.display = 'none';
  if (frame) {
    frame.style.display = 'block';
    frame.style.pointerEvents = 'auto';
    const originParam = encodeURIComponent(window.location.origin);
    frame.src = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?autoplay=1&playsinline=1&controls=1&fs=1&rel=0&origin=${originParam}`;
  }

  setTextIfExists('roomTrackTitle', title || 'Música / Cine');
  setTextIfExists('roomTrackArtist', '');
  setTextIfExists('miniTitle', title || 'Música / Cine');
  setTextIfExists('miniSub', appState.activeRoom && appState.activeRoom.mode === 'CINEMA' ? 'Cine' : 'Música');

  if (appState.activeRoom && title) {
    appendRoomChat('Reproductor', title);
  }

  updatePlayButtons();
  document.documentElement.style.setProperty('--engine-c1', '#FF2A85');
  document.documentElement.style.setProperty('--engine-c2', '#00E5FF');
  engineDispatch('MEDIA_SIGNAL', { primary: '#FF2A85', secondary: '#00E5FF' });
  engineDispatch('IMPACT_FX', { type: 'BOTH', fromNode: '1', label: '🎶', intensity: 1.1 });
  triggerVisualScreenFx('🎶', 1.05);
  startYouTubeEngineBeat();
}

function playYouTubeSearchQuery(query) {
  stopAllMedia();
  appState.activeYouTubeId = 'SEARCH';
  appState.isPlaying = true;

  const placeholder = document.getElementById('ytPlaceholder');
  const frame = document.getElementById('ytPlayerFrame');
  if (placeholder) placeholder.style.display = 'none';
  if (frame) {
    frame.style.display = 'block';
    frame.style.pointerEvents = 'auto';
    const originParam = encodeURIComponent(window.location.origin);
    frame.src = `https://www.youtube.com/embed?listType=search&list=${encodeURIComponent(query)}&autoplay=1&playsinline=1&controls=1&fs=1&origin=${originParam}`;
  }

  const label = query;
  setTextIfExists('roomTrackTitle', label);
  setTextIfExists('roomTrackArtist', '');
  setTextIfExists('miniTitle', label);
  setTextIfExists('miniSub', appState.activeRoom && appState.activeRoom.mode === 'CINEMA' ? 'Cine' : 'Música');

  if (appState.activeRoom && query) {
    appendRoomChat('Reproductor', query);
  }

  updatePlayButtons();
  document.documentElement.style.setProperty('--engine-c1', '#7C4DFF');
  document.documentElement.style.setProperty('--engine-c2', '#00E5FF');
  engineDispatch('MEDIA_SIGNAL', { primary: '#7C4DFF', secondary: '#00E5FF' });
  engineDispatch('IMPACT_FX', { type: 'BOTH', fromNode: '1', label: '🎶', intensity: 1.05 });
  triggerVisualScreenFx('🎶', 1.0);
  startYouTubeEngineBeat();
}

function resetYouTubePlayer() {
  stopYouTubeEngineBeat();
  appState.activeYouTubeId = null;
  const frame = document.getElementById('ytPlayerFrame');
  const placeholder = document.getElementById('ytPlaceholder');
  if (frame) {
    frame.src = '';
    frame.style.display = 'none';
  }
  if (placeholder) {
    placeholder.style.display = 'flex';
  }
}

/* ==========================================================================
   ESTADÍSTICAS EN TIEMPO REAL (SALAS, AMIGOS, DESTELLOS)
   ========================================================================== */
function syncProfileStats(pulseOnChange = false) {
  const roomsCount = Math.max(LIVE_ROOMS.length, appState.roomsCreatedCount, 0);
  const friendsCount = Math.max(DM_CONTACTS.length, 0);
  const reactionsCount = Math.max(appState.reactionsSent, 0);

  const roomsEl = document.getElementById('statRooms');
  const friendsEl = document.getElementById('statFriends');
  const reactionsEl = document.getElementById('statReactions');

  if (roomsEl) roomsEl.textContent = String(roomsCount);
  if (friendsEl) friendsEl.textContent = String(friendsCount);
  if (reactionsEl) reactionsEl.textContent = String(reactionsCount);

  if (pulseOnChange) {
    engineDispatch('IMPACT_FX', {
      type: 'RIPPLE',
      fromNode: '1',
      intensity: 0.75
    });
  }
}

function addFriendContact(contact) {
  if (!contact || !contact.name) return;
  const newContact = {
    id: contact.id || ('friend-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5)),
    name: contact.name,
    initials: contact.initials || contact.name.slice(0, 2).toUpperCase(),
    c1: contact.c1 || '#7C4DFF',
    c2: contact.c2 || '#00E5FF',
    status: contact.status || 'En línea',
    messages: Array.isArray(contact.messages) ? contact.messages : []
  };
  DM_CONTACTS.push(newContact);
  renderDmContacts();
  syncProfileStats(true);
  return newContact;
}

/* ==========================================================================
   PERFIL PERSONALIZABLE: PORTADA AL LADO, CÍRCULO, BIO >1000, REDES
   ========================================================================== */
function normalizeSocialUrl(rawValue, platform) {
  const val = (rawValue || '').trim();
  if (!val) return '';
  if (/^https?:\/\//i.test(val)) return val;

  const cleanHandle = val.replace(/^@+/, '');
  if (platform === 'instagram') {
    return `https://instagram.com/${cleanHandle}`;
  }
  if (platform === 'discord') {
    if (cleanHandle.startsWith('discord.gg/') || cleanHandle.startsWith('discord.com/')) {
      return `https://${cleanHandle}`;
    }
    return `https://discord.com/users/${cleanHandle}`;
  }
  return `https://${val}`;
}

function renderProfileCustomization() {
  const p = appState.profile;
  const nameEl = document.getElementById('profileDisplayName');
  const handleEl = document.getElementById('profileDisplayHandle');
  const bioEl = document.getElementById('profileBioDisplay');
  const avatarImg = document.getElementById('profileAvatarImg');
  const coverImg = document.getElementById('profileCoverImg');
  const discordBtn = document.getElementById('discordLinkBtn');
  const instaBtn = document.getElementById('instagramLinkBtn');

  if (nameEl) nameEl.textContent = p.name || 'Mi Perfil';
  if (handleEl) {
    const h = (p.handle || '@usuario').trim();
    handleEl.textContent = h.startsWith('@') ? h : `@${h}`;
  }

  if (bioEl) {
    bioEl.textContent = p.bio && p.bio.length > 0
      ? p.bio
      : 'Sin descripción todavía. Tocá "Editar perfil" para escribir, saltear líneas y agregar más de 1000 caracteres.';
  }

  if (avatarImg) {
    avatarImg.src = p.avatarDataUrl || renderEngineVisualGraphic('AVATAR', {
      width: 180, height: 180, c1: '#7C4DFF', c2: '#00E5FF', active: true, label: p.name || 'ON'
    });
  }

  if (coverImg) {
    coverImg.src = p.coverDataUrl || renderEngineVisualGraphic('BANNER', {
      width: 512, height: 180, c1: '#4A25B5', c2: '#00E5FF', active: true
    });
  }

  const dUrl = normalizeSocialUrl(p.discordUrl, 'discord');
  const iUrl = normalizeSocialUrl(p.instagramUrl, 'instagram');

  if (discordBtn) {
    discordBtn.classList.toggle('disabled', !dUrl);
    discordBtn.textContent = dUrl ? 'Discord ↗' : 'Discord (sin enlace)';
  }
  if (instaBtn) {
    instaBtn.classList.toggle('disabled', !iUrl);
    instaBtn.textContent = iUrl ? 'Instagram ↗' : 'Instagram (sin enlace)';
  }
}

function toggleProfileEditor(forceState = null) {
  const panel = document.getElementById('profileEditPanel');
  if (!panel) return;
  const willOpen = typeof forceState === 'boolean' ? forceState : !panel.classList.contains('open');

  if (willOpen) {
    const p = appState.profile;
    document.getElementById('editDisplayName').value = p.name || '';
    document.getElementById('editDisplayHandle').value = p.handle || '';
    document.getElementById('editDiscordUrl').value = p.discordUrl || '';
    document.getElementById('editInstagramUrl').value = p.instagramUrl || '';
    document.getElementById('editBioTextarea').value = p.bio || '';
    updateBioCharCounter();
  }

  panel.classList.toggle('open', willOpen);
}

function updateBioCharCounter() {
  const ta = document.getElementById('editBioTextarea');
  const counter = document.getElementById('bioCharCounter');
  if (!ta || !counter) return;
  const len = ta.value.length;
  counter.textContent = `${len} / ${BIO_MAX_CHARS} caracteres`;
}

function saveProfileCustomization() {
  const nameVal = document.getElementById('editDisplayName').value.trim();
  const handleVal = document.getElementById('editDisplayHandle').value.trim();
  const discordVal = document.getElementById('editDiscordUrl').value.trim();
  const instaVal = document.getElementById('editInstagramUrl').value.trim();
  const bioVal = document.getElementById('editBioTextarea').value;

  appState.profile.name = nameVal || 'Mi Perfil';
  appState.profile.handle = handleVal || '@usuario';
  appState.profile.discordUrl = discordVal;
  appState.profile.instagramUrl = instaVal;
  appState.profile.bio = bioVal.slice(0, BIO_MAX_CHARS);

  persistProfileState();
  renderProfileCustomization();
  toggleProfileEditor(false);
  showToast('Perfil guardado');
  engineDispatch('IMPACT_FX', { type: 'RIPPLE', fromNode: '1', intensity: 0.8 });
  triggerVisualScreenFx(null, 0.8);
}

function handleProfileImagePicked(event, targetKind) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result !== 'string') return;
    if (targetKind === 'avatar') {
      appState.profile.avatarDataUrl = reader.result;
      showToast('Foto de perfil actualizada');
    } else if (targetKind === 'cover') {
      appState.profile.coverDataUrl = reader.result;
      showToast('Portada actualizada');
    }
    persistProfileState();
    renderProfileCustomization();
    engineDispatch('IMPACT_FX', { type: 'BOTH', fromNode: '1', label: '✨', intensity: 0.95 });
    triggerVisualScreenFx('✨', 0.95);
  };
  reader.readAsDataURL(file);
  event.target.value = '';
}

function handleSocialLinkClick(event, platform) {
  event.preventDefault();
  const raw = platform === 'discord' ? appState.profile.discordUrl : appState.profile.instagramUrl;
  const targetUrl = normalizeSocialUrl(raw, platform);
  if (!targetUrl) {
    showToast(`Agregá tu enlace de ${platform === 'discord' ? 'Discord' : 'Instagram'} en Editar perfil`);
    return;
  }
  window.open(targetUrl, '_blank', 'noopener,noreferrer');
}

/* ==========================================================================
   FOTOS DE PUBLICACIÓN CON ME GUSTA Y COMENTARIOS
   ========================================================================== */
function openPostModal() {
  appState.pendingPostPhotoDataUrl = '';
  document.getElementById('postPhotoPickLabel').textContent = 'Elegir foto desde tu galería';
  document.getElementById('postCaptionInput').value = '';
  document.getElementById('postModal').classList.add('active');
}

function closePostModal() {
  document.getElementById('postModal').classList.remove('active');
}

function handlePostPhotoPicked(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === 'string') {
      appState.pendingPostPhotoDataUrl = reader.result;
      document.getElementById('postPhotoPickLabel').textContent = `Foto lista: ${file.name}`;
    }
  };
  reader.readAsDataURL(file);
  event.target.value = '';
}

function publishProfilePhoto() {
  if (!appState.pendingPostPhotoDataUrl) {
    showToast('Primero seleccioná una foto');
    return;
  }

  const caption = document.getElementById('postCaptionInput').value;
  const newPost = {
    id: 'post-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    photoDataUrl: appState.pendingPostPhotoDataUrl,
    caption: caption,
    likes: 0,
    liked: false,
    comments: []
  };

  appState.posts.unshift(newPost);
  persistPostsState();
  closePostModal();
  renderProfilePosts();
  showToast('Foto publicada en tu perfil');
  engineDispatch('IMPACT_FX', { type: 'BOTH', fromNode: '1', label: '📷', intensity: 1.0 });
  triggerVisualScreenFx('📷', 1.0);
}

function togglePostLike(postId) {
  const post = appState.posts.find(p => p.id === postId);
  if (!post) return;

  post.liked = !post.liked;
  post.likes = Math.max(0, (post.likes || 0) + (post.liked ? 1 : -1));

  if (post.liked) {
    appState.reactionsSent++;
    syncProfileStats(true);
    engineDispatch('IMPACT_FX', { type: 'BOTH', fromNode: '1', label: '❤️', intensity: 1.0 });
    triggerVisualScreenFx('❤️', 1.0);
  } else {
    appState.reactionsSent = Math.max(0, appState.reactionsSent - 1);
    syncProfileStats(false);
  }

  persistPostsState();
  renderProfilePosts();
}

function addPostComment(postId) {
  const input = document.getElementById(`comment-input-${postId}`);
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;

  const post = appState.posts.find(p => p.id === postId);
  if (!post) return;

  if (!Array.isArray(post.comments)) post.comments = [];
  const author = appState.profile.name || 'Yo';
  post.comments.push({ author, text });

  input.value = '';
  persistPostsState();
  renderProfilePosts();
  engineDispatch('IMPACT_FX', { type: 'RIPPLE', fromNode: '1', intensity: 0.7 });
}

function renderProfilePosts() {
  const list = document.getElementById('profilePostsList');
  if (!list) return;

  if (!appState.posts.length) {
    list.innerHTML = `<div style="text-align:center;color:var(--text-muted);padding:20px;font-size:0.78rem;background:var(--bg-card);border:1px solid var(--border-subtle);border-radius:18px;">Todavía no hay fotos publicadas. Tocá "+ Subir foto" para agregar una.</div>`;
    return;
  }

  list.innerHTML = appState.posts.map(post => {
    const commentsHtml = (post.comments || []).map(c =>
      `<div class="post-comment-item"><b>${escapeHtml(c.author || 'Usuario')}:</b> ${escapeHtml(c.text)}</div>`
    ).join('');

    return `
      <div class="post-card">
        <div class="post-photo-wrap">
          <img class="post-photo-img" src="${post.photoDataUrl}" alt="Publicación">
        </div>
        <div class="post-body">
          ${post.caption ? `<div class="post-caption">${escapeHtml(post.caption)}</div>` : ''}
          <div class="post-actions-bar">
            <button class="post-action-btn ${post.liked ? 'liked' : ''}" onclick="togglePostLike('${post.id}')">
              ${post.liked ? '♥' : '♡'} Me gusta (${post.likes || 0})
            </button>
            <button class="post-action-btn" onclick="document.getElementById('comment-input-${post.id}').focus()">
              💬 Comentarios (${(post.comments || []).length})
            </button>
          </div>
          <div class="post-comments-box">
            ${commentsHtml}
            <div class="post-comment-form">
              <input type="text" id="comment-input-${post.id}" placeholder="Escribí un comentario...">
              <button class="btn-primary" style="padding:7px 12px;font-size:0.72rem;" onclick="addPostComment('${post.id}')">Comentar</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

/* ==========================================================================
   NOTIFICACIÓN EXTERNA DEL SISTEMA CON SONIDO + IMPULSO DEL MOTOR
   ========================================================================== */
function triggerExternalSystemAlert(title, text, kind = 'NAV_MESSAGES', c1 = '#7C4DFF', c2 = '#00E5FF') {
  const iconDataUrl = renderEngineVisualGraphic(kind, {
    width: 128, height: 128, c1, c2, active: true
  });

  if (window.OneNativeNotif && typeof window.OneNativeNotif.showSystemNotification === 'function') {
    window.OneNativeNotif.showSystemNotification(title, text, iconDataUrl);
  }

  document.documentElement.style.setProperty('--engine-c1', c1);
  document.documentElement.style.setProperty('--engine-c2', c2);
  engineDispatch('MEDIA_SIGNAL', { primary: c1, secondary: c2 });
  engineDispatch('IMPACT_FX', {
    type: 'BOTH',
    fromNode: '1',
    label: kind === 'MUSIC' ? '🎧' : '✉',
    intensity: 1.0
  });
  triggerVisualScreenFx(kind === 'MUSIC' ? '🎧' : '✉', 1.0);
}

function pushRealtimeNotification(notif) {
  const entry = {
    id: 'notif-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    type: notif.type || 'MESSAGE',
    title: notif.title || 'Nuevo aviso',
    text: notif.text || '',
    contactId: notif.contactId || null,
    roomId: notif.roomId || null,
    c1: notif.c1 || '#7C4DFF',
    c2: notif.c2 || '#00E5FF',
    unread: true,
    timeLabel: 'Ahora'
  };

  appState.notifications.unshift(entry);
  if (appState.notifications.length > 30) {
    appState.notifications.pop();
  }

  if (entry.type === 'MESSAGE' && entry.contactId && notif.messageText) {
    let contact = DM_CONTACTS.find(c => c.id === entry.contactId);
    if (!contact && notif.senderName) {
      contact = addFriendContact({
        id: entry.contactId,
        name: notif.senderName,
        c1: entry.c1,
        c2: entry.c2
      });
    }
    if (contact) {
      contact.messages.push({ from: 'peer', text: notif.messageText });
      if (appState.activeTab === 'messages' && appState.activeDmId === contact.id) {
        renderDmMessages(contact);
      } else if (appState.activeTab === 'messages') {
        renderDmContacts();
      }
    }
  }

  renderNotifBadges();
  renderNotifHistory();
  showFloatingLiveNotif(entry);

  triggerExternalSystemAlert(
    entry.title,
    entry.text,
    entry.type === 'ROOM_INVITE' ? 'MUSIC' : 'NAV_MESSAGES',
    entry.c1,
    entry.c2
  );
}

window.OneRealtimeEvents = {
  onFriendAdded: (payload) => {
    addFriendContact(payload);
  },
  onMessageReceived: (payload) => {
    pushRealtimeNotification({
      type: 'MESSAGE',
      title: payload.title || 'Nuevo mensaje',
      text: payload.text || '',
      messageText: payload.text || '',
      contactId: payload.contactId || null,
      senderName: payload.senderName || null,
      c1: payload.c1 || '#7C4DFF',
      c2: payload.c2 || '#00E5FF'
    });
  },
  onRoomInviteReceived: (payload) => {
    pushRealtimeNotification({
      type: 'ROOM_INVITE',
      title: payload.title || 'Te invitaron a una sala',
      text: payload.text || 'Toca para unirte',
      roomId: payload.roomId || null,
      c1: payload.c1 || '#00E5FF',
      c2: payload.c2 || '#7C4DFF'
    });
  }
};

function showFloatingLiveNotif(entry) {
  appState.currentBannerNotif = entry;
  const card = document.getElementById('liveNotifCard');
  const icon = document.getElementById('liveNotifIcon');
  const title = document.getElementById('liveNotifTitle');
  const text = document.getElementById('liveNotifText');
  const actionBtn = document.getElementById('liveNotifActionBtn');
  if (!card) return;

  if (icon) {
    icon.src = renderEngineVisualGraphic(
      entry.type === 'ROOM_INVITE' ? 'MUSIC' : 'NAV_MESSAGES',
      { width: 88, height: 88, c1: entry.c1, c2: entry.c2, active: true }
    );
  }
  if (title) title.textContent = entry.title;
  if (text) text.textContent = entry.text;
  if (actionBtn) actionBtn.textContent = entry.type === 'ROOM_INVITE' ? 'Unirme' : 'Abrir';

  card.classList.add('show');
  clearTimeout(appState.bannerTimer);
  appState.bannerTimer = setTimeout(() => {
    card.classList.remove('show');
  }, 4500);
}

function dismissLiveNotif() {
  clearTimeout(appState.bannerTimer);
  const card = document.getElementById('liveNotifCard');
  if (card) card.classList.remove('show');
}

function handleLiveNotifPrimaryAction(specificId = null) {
  const entry = specificId
    ? appState.notifications.find(n => n.id === specificId)
    : appState.currentBannerNotif;

  if (!entry) return;
  entry.unread = false;
  dismissLiveNotif();
  const drawer = document.getElementById('notifDrawer');
  if (drawer) drawer.classList.remove('open');
  renderNotifBadges();
  renderNotifHistory();

  if (entry.type === 'ROOM_INVITE' && entry.roomId) {
    enterRoom(entry.roomId);
  } else if (entry.type === 'MESSAGE' && entry.contactId) {
    switchTab('messages');
    openDmThread(entry.contactId);
  }
}

function toggleNotifDrawer() {
  const drawer = document.getElementById('notifDrawer');
  if (!drawer) return;
  const willOpen = !drawer.classList.contains('open');
  drawer.classList.toggle('open', willOpen);
  if (willOpen) {
    appState.notifications.forEach(n => { n.unread = false; });
    renderNotifBadges();
    renderNotifHistory();
  }
}

function clearAllNotifications() {
  appState.notifications = [];
  renderNotifBadges();
  renderNotifHistory();
}

function renderNotifBadges() {
  const unreadCount = appState.notifications.filter(n => n.unread).length;
  const badge = document.getElementById('notifUnreadBadge');
  const msgDot = document.getElementById('navMessagesDot');

  if (unreadCount > 0) {
    if (badge) {
      badge.style.display = 'inline-flex';
      badge.textContent = String(unreadCount);
    }
    if (msgDot) msgDot.style.display = 'block';
  } else {
    if (badge) badge.style.display = 'none';
    if (msgDot) msgDot.style.display = 'none';
  }
}

function renderNotifHistory() {
  const list = document.getElementById('notifHistoryList');
  if (!list) return;
  if (!appState.notifications.length) {
    list.innerHTML = `<div style="text-align:center;color:var(--text-muted);padding:16px;font-size:0.76rem;">Sin avisos recientes</div>`;
    return;
  }

  list.innerHTML = appState.notifications.map(n => {
    const iconSrc = renderEngineVisualGraphic(
      n.type === 'ROOM_INVITE' ? 'MUSIC' : 'NAV_MESSAGES',
      { width: 76, height: 76, c1: n.c1, c2: n.c2, active: true }
    );
    return `
      <div class="notif-history-item ${n.unread ? 'unread' : ''}" onclick="handleLiveNotifPrimaryAction('${n.id}')">
        <img class="live-notif-icon" src="${iconSrc}" alt="Aviso">
        <div class="live-notif-body">
          <div class="live-notif-title">${escapeHtml(n.title)}</div>
          <div class="live-notif-text">${escapeHtml(n.text)}</div>
        </div>
        <span style="font-size:0.64rem;color:var(--one-secondary);font-weight:700;">${n.timeLabel}</span>
      </div>
    `;
  }).join('');
}

/* ==========================================================================
   LECTURA DIRECTA DE TELEMETRÍA REAL DE ONE ENGINE (30 FPS / 60 FPS MÁX)
   ========================================================================== */
function syncEngineDrivenAnimations() {
  appState.frameCounter++;
  const skip = appState.deviceProfile.uiFrameSkip || 1;
  if (appState.frameCounter % skip !== 0) return;

  let pulse = 1;
  let energy = appState.activeRoom && appState.isPlaying ? 0.55 : 0.22;

  if (window.OneEngine && typeof window.OneEngine.getTelemetry === 'function') {
    const t = window.OneEngine.getTelemetry() || {};
    const rawFps = Number(t.fps) || appState.measuredFps;
    const rawTarget = Number(t.targetFps) || appState.deviceProfile.targetFps;
    const clampedTarget = Math.min(60, Math.max(30, rawTarget));
    const fps = Math.min(60, rawFps);
    appState.measuredFps = fps;

    const engineReportedTier = resolveTierFromEngine(t.tier, clampedTarget);
    if (engineReportedTier && engineReportedTier.code !== appState.deviceProfile.code) {
      applyDeviceTierProfile(engineReportedTier);
    }

    const ratio = Math.max(0.5, Math.min(1.0, fps / clampedTarget));
    const phase = (performance.now() * 0.0045 * ratio) % (Math.PI * 2);
    const wave = (Math.sin(phase) + 1) * 0.5;
    pulse = 0.85 + wave * 0.35;
    if (appState.activeRoom && appState.isPlaying) {
      energy = 0.42 + wave * 0.48;
    } else {
      energy = 0.16 + wave * 0.18;
    }
  } else {
    const phase = (performance.now() * 0.0035) % (Math.PI * 2);
    const wave = (Math.sin(phase) + 1) * 0.5;
    pulse = 0.9 + wave * 0.2;
    energy = (appState.activeRoom && appState.isPlaying ? 0.4 : 0.16) + wave * 0.3;
  }

  appState.enginePulse = pulse;
  appState.engineEnergy = energy;
  const root = document.documentElement;
  root.style.setProperty('--engine-pulse', pulse.toFixed(3));
  root.style.setProperty('--engine-energy', energy.toFixed(3));
  root.style.setProperty('--anim-speed', (appState.engineTier === 'ENTRY' || appState.engineTier === 'LOW') ? '0.20s' : '0.28s');
}

function startEngineAnimationLoop() {
  if (window.__oneAnimTimer) return;
  window.__oneAnimTimer = setInterval(() => {
    if (document.hidden) return;
    try {
      syncEngineDrivenAnimations();
    } catch (e) {
      console.error('[ONE] Error en loop:', e);
    }
  }, 50);
}

function renderEngineVisualGraphic(kind, opts = {}) {
  const w = opts.width || 96;
  const h = opts.height || 96;
  const c1 = opts.c1 || '#7C4DFF';
  const c2 = opts.c2 || '#00E5FF';
  const active = Boolean(opts.active);
  const label = opts.label || '';

  const key = `${kind}|${w}x${h}|${c1}|${c2}|${active ? 1 : 0}|${label}`;
  if (appState.visualArtCache[key]) {
    return appState.visualArtCache[key];
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, active ? c2 : c1);
  grad.addColorStop(1, active ? c1 : '#141528');
  ctx.fillStyle = grad;

  const r = Math.min(w, h) * (kind === 'AVATAR' || kind === 'BRAND' ? 0.5 : 0.24);
  roundRectPath(ctx, 0, 0, w, h, r);
  ctx.fill();

  ctx.save();
  if (active) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.lineWidth = Math.max(2, w * 0.045);
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, Math.min(w, h) * 0.34, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = Math.max(1.5, w * 0.025);
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, Math.min(w, h) * 0.32, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = active ? '#FFFFFF' : 'rgba(245, 245, 250, 0.78)';
  ctx.strokeStyle = active ? '#FFFFFF' : 'rgba(245, 245, 250, 0.78)';
  ctx.lineWidth = Math.max(2.5, w * 0.055);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const cx = w * 0.5;
  const cy = h * 0.5;
  const s = Math.min(w, h);

  if (kind === 'NAV_HOME') {
    ctx.beginPath();
    ctx.moveTo(cx, cy - s * 0.22);
    ctx.lineTo(cx + s * 0.24, cy - s * 0.02);
    ctx.lineTo(cx + s * 0.18, cy - s * 0.02);
    ctx.lineTo(cx + s * 0.18, cy + s * 0.22);
    ctx.lineTo(cx - s * 0.18, cy + s * 0.22);
    ctx.lineTo(cx - s * 0.18, cy - s * 0.02);
    ctx.lineTo(cx - s * 0.24, cy - s * 0.02);
    ctx.closePath();
    ctx.stroke();
  } else if (kind === 'NAV_EXPLORE') {
    ctx.beginPath();
    ctx.arc(cx - s * 0.04, cy - s * 0.04, s * 0.15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + s * 0.07, cy + s * 0.07);
    ctx.lineTo(cx + s * 0.22, cy + s * 0.22);
    ctx.stroke();
  } else if (kind === 'NAV_MESSAGES') {
    roundRectPath(ctx, cx - s * 0.22, cy - s * 0.17, s * 0.44, s * 0.30, s * 0.07);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.10, cy + s * 0.13);
    ctx.lineTo(cx - s * 0.18, cy + s * 0.23);
    ctx.lineTo(cx + s * 0.02, cy + s * 0.13);
    ctx.stroke();
  } else if (kind === 'NAV_PROFILE') {
    ctx.beginPath();
    ctx.arc(cx, cy - s * 0.08, s * 0.10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy + s * 0.21, s * 0.18, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
  } else if (kind === 'BRAND') {
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.22, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'MUSIC' || kind === 'WAVE') {
    const bars = [-0.18, -0.06, 0.06, 0.18];
    const heights = [0.16, 0.28, 0.22, 0.14];
    bars.forEach((bx, idx) => {
      const bh = s * heights[idx];
      roundRectPath(ctx, cx + s * bx - s * 0.03, cy - bh * 0.5, s * 0.06, bh, s * 0.025);
      ctx.fill();
    });
  } else if (kind === 'CINEMA') {
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.11, cy - s * 0.16);
    ctx.lineTo(cx + s * 0.18, cy);
    ctx.lineTo(cx - s * 0.11, cy + s * 0.16);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'BANNER') {
    for (let i = 0; i < 3; i++) {
      ctx.globalAlpha = 0.22 - i * 0.05;
      ctx.beginPath();
      ctx.arc(w * (0.25 + i * 0.28), h * 0.5, h * (0.45 + i * 0.18), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'AVATAR') {
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(s * 0.36)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((label || 'ON').slice(0, 2).toUpperCase(), cx, cy + 1);
  }

  ctx.restore();

  const url = canvas.toDataURL('image/png');
  appState.visualArtCache[key] = url;
  return url;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function refreshNavigationAndSectionVisuals(peekTab = null, peekAmount = 0) {
  const active = appState.activeTab;

  setImgSrc('brandEmblemImg', renderEngineVisualGraphic('BRAND', {
    width: 64, height: 64, c1: '#7C4DFF', c2: '#00E5FF', active: true
  }));

  const navMap = [
    { id: 'icon-home', btnId: 'nav-home', tab: 'home', kind: 'NAV_HOME', c1: '#7C4DFF', c2: '#00E5FF' },
    { id: 'icon-explore', btnId: 'nav-explore', tab: 'explore', kind: 'NAV_EXPLORE', c1: '#7C4DFF', c2: '#00E5FF' },
    { id: 'icon-messages', btnId: 'nav-messages', tab: 'messages', kind: 'NAV_MESSAGES', c1: '#7C4DFF', c2: '#00E5FF' },
    { id: 'icon-profile', btnId: 'nav-profile', tab: 'profile', kind: 'NAV_PROFILE', c1: '#7C4DFF', c2: '#00E5FF' }
  ];

  navMap.forEach(item => {
    const el = document.getElementById(item.id);
    const btn = document.getElementById(item.btnId);
    const isCurrent = active === item.tab;
    const isPeeking = peekTab === item.tab && peekAmount > 0.02;

    if (el) {
      el.src = renderEngineVisualGraphic(item.kind, {
        width: 96,
        height: 96,
        c1: item.c1,
        c2: item.c2,
        active: isCurrent || isPeeking
      });
    }
    if (btn) {
      if (isPeeking) {
        btn.style.setProperty('--peek-boost', Math.min(1, peekAmount).toFixed(3));
      } else if (isCurrent) {
        btn.style.setProperty('--peek-boost', '1');
      } else {
        btn.style.setProperty('--peek-boost', '0');
      }
    }
  });

  setImgSrc('bannerHomeImg', renderEngineVisualGraphic('BANNER', {
    width: 480, height: 180, c1: '#4A25B5', c2: '#008BA3', active: true
  }));
  setImgSrc('bannerExploreImg', renderEngineVisualGraphic('BANNER', {
    width: 480, height: 140, c1: '#2A1D6E', c2: '#00B8D4', active: false
  }));
  setImgSrc('bannerMessagesImg', renderEngineVisualGraphic('BANNER', {
    width: 480, height: 140, c1: '#5E248C', c2: '#00A8CC', active: false
  }));
  setImgSrc('bannerProfileImg', renderEngineVisualGraphic('BANNER', {
    width: 480, height: 140, c1: '#1E2761', c2: '#7C4DFF', active: false
  }));
}

/* ==========================================================================
   DESLIZAMIENTO HORIZONTAL EN TIEMPO REAL ALIMENTADO POR EL MOTOR
   ========================================================================== */
function ensureViewsTrack() {
  const container = document.querySelector('.views-container');
  let track = document.getElementById('viewsTrack');
  if (!track && container) {
    track = document.createElement('div');
    track.id = 'viewsTrack';
    track.className = 'views-track';
    TAB_ORDER.forEach(tab => {
      const page = document.getElementById(`view-${tab}`);
      if (page) {
        page.classList.add('active');
        track.appendChild(page);
      }
    });
    container.appendChild(track);
  }
  return track;
}

function setTrackPosition(index, extraPx = 0, instant = false) {
  const track = ensureViewsTrack();
  if (!track) return;
  const clampedIdx = Math.max(0, Math.min(TAB_ORDER.length - 1, index));
  const width = track.parentElement ? track.parentElement.clientWidth || window.innerWidth : window.innerWidth;
  const basePercent = -clampedIdx * 25;
  const extraPercent = width > 0 ? (extraPx / (width * 4)) * 100 : 0;

  if (instant) {
    track.classList.add('dragging');
  } else {
    track.classList.remove('dragging');
  }
  track.style.transform = `translate3d(${basePercent + extraPercent}%, 0, 0)`;
}

function setupSwipeNavigation() {
  const container = document.querySelector('.views-container');
  if (!container) return;

  container.addEventListener('touchstart', (e) => {
    if (!e.touches || e.touches.length !== 1) return;
    if (appState.activeRoom) return;
    if (appState.activeTab === 'messages' && appState.activeDmId) return;
    if (e.target && e.target.closest('input, textarea, select, iframe, .filter-row, .profile-card, .profile-posts-section')) return;

    const t = e.touches[0];
    appState.swipe.active = true;
    appState.swipe.lockedAxis = null;
    appState.swipe.startX = t.clientX;
    appState.swipe.startY = t.clientY;
    appState.swipe.lastX = t.clientX;
    appState.swipe.lastTime = Date.now();
    appState.swipe.deltaX = 0;
  }, { passive: true });

  container.addEventListener('touchmove', (e) => {
    if (!appState.swipe.active || !e.touches || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - appState.swipe.startX;
    const dy = t.clientY - appState.swipe.startY;

    if (!appState.swipe.lockedAxis) {
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
        appState.swipe.lockedAxis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
    }

    if (appState.swipe.lockedAxis !== 'x') return;

    const currentIdx = TAB_ORDER.indexOf(appState.activeTab);
    let adjustedDx = dx;
    if ((currentIdx === 0 && dx > 0) || (currentIdx === TAB_ORDER.length - 1 && dx < 0)) {
      adjustedDx = dx * 0.25;
    }

    appState.swipe.deltaX = adjustedDx;
    appState.swipe.lastX = t.clientX;
    appState.swipe.lastTime = Date.now();
    setTrackPosition(currentIdx, adjustedDx, true);

    const width = container.clientWidth || window.innerWidth;
    const progress = width > 0 ? Math.min(1, Math.abs(adjustedDx) / width) : 0;
    const peekIdx = adjustedDx < 0
      ? Math.min(TAB_ORDER.length - 1, currentIdx + 1)
      : adjustedDx > 0
        ? Math.max(0, currentIdx - 1)
        : currentIdx;
    const peekTab = peekIdx !== currentIdx ? TAB_ORDER[peekIdx] : null;

    refreshNavigationAndSectionVisuals(peekTab, progress);

    const now = Date.now();
    if (progress > 0.12 && now - appState.lastPulseDispatch > 160) {
      appState.lastPulseDispatch = now;
      engineDispatch('IMPACT_FX', {
        type: 'RIPPLE',
        fromNode: '1',
        intensity: Math.min(1, 0.25 + progress * 0.65)
      });
    }
  }, { passive: true });

  const finishSwipe = () => {
    if (!appState.swipe.active) return;
    const wasHorizontal = appState.swipe.lockedAxis === 'x';
    const dx = appState.swipe.deltaX;
    const dt = Math.max(1, Date.now() - appState.swipe.lastTime);
    const velocity = Math.abs(dx) / dt;
    const width = container.clientWidth || window.innerWidth;
    const currentIdx = TAB_ORDER.indexOf(appState.activeTab);

    appState.swipe.active = false;
    appState.swipe.lockedAxis = null;
    appState.swipe.deltaX = 0;

    if (!wasHorizontal) {
      setTrackPosition(currentIdx, 0, false);
      refreshNavigationAndSectionVisuals(null, 0);
      return;
    }

    const threshold = width * 0.24;
    let targetIdx = currentIdx;
    if (dx < -threshold || (dx < -35 && velocity > 0.45)) {
      targetIdx = Math.min(TAB_ORDER.length - 1, currentIdx + 1);
    } else if (dx > threshold || (dx > 35 && velocity > 0.45)) {
      targetIdx = Math.max(0, currentIdx - 1);
    }

    switchTab(TAB_ORDER[targetIdx]);
  };

  container.addEventListener('touchend', finishSwipe, { passive: true });
  container.addEventListener('touchcancel', finishSwipe, { passive: true });
}

function mountEngineWhenReady(retries = 40) {
  if (window.OneEngine && typeof window.OneEngine.dispatch === 'function') {
    if (!window.OneEngine.hudCanvas && typeof window.OneEngine.mount === 'function' && document.getElementById('oneCanvas')) {
      safeStep('engine-mount', () => window.OneEngine.mount('oneCanvas'));
      safeStep('engine-gate', () => setEngineActive(Boolean(appState.activeRoom)));
    }
    if (typeof window.OneEngine.getTelemetry === 'function') {
      const t = window.OneEngine.getTelemetry() || {};
      const detected = resolveTierFromEngine(t.tier, t.targetFps);
      if (detected) applyDeviceTierProfile(detected);
    }

    window.OneEngine.dispatch('MEDIA_SIGNAL', { primary: '#7C4DFF', secondary: '#00E5FF' });

    if (appState.activeRoom) {
      window.OneEngine.dispatch('ROOM_NODES', appState.activeRoom.users);
      window.OneEngine.dispatch('SCENE_MODE', appState.activeRoom.mode);
    } else {
      window.OneEngine.dispatch('SCENE_MODE', 'IDLE');
    }

    if (!appState.engineMounted) {
      appState.engineMounted = true;

      if (typeof window.OneEngine.on === 'function') {
        window.OneEngine.on('nodeTap', (node) => {
          if (!appState.activeRoom) return;
          showToast(`Destello enviado a ${node.label}`);
          window.OneEngine.dispatch('IMPACT_FX', {
            type: 'BOTH',
            fromNode: node.id,
            label: '⚡',
            intensity: 1.1
          });
          triggerVisualScreenFx('⚡', 1.1);
        });

        window.OneEngine.on('scene', ({ mode }) => {
          if (!appState.activeRoom) return;
          if (mode === 'MINI') {
            document.getElementById('roomOverlay').classList.remove('active');
            document.getElementById('miniPlayerBar').classList.add('active');
          } else if (mode === 'MUSIC' || mode === 'CINEMA') {
            document.getElementById('roomOverlay').classList.add('active');
            document.getElementById('miniPlayerBar').classList.remove('active');
            syncModeButtons(mode);
          }
        });
      }
    }

    return;
  }

  if (retries > 0) {
    setTimeout(() => mountEngineWhenReady(retries - 1), 150);
  }
}

function engineDispatch(event, payload) {
  if (window.OneEngine && typeof window.OneEngine.dispatch === 'function') {
    try {
      window.OneEngine.dispatch(event, payload);
    } catch (e) {
      console.error('[ONE] engineDispatch falló:', e);
    }
  }
}

/* ==========================================================================
   INICIO — cada paso aislado: si uno falla, el resto igual corre
   ========================================================================== */

/* ==========================================================================
   INTEGRACIÓN CON ONE ENGINE (canvas, pausa y botón atrás)
   ========================================================================== */

// 1 = sala opaca como antes (el motor no se ve).  0.6 = el motor se ve detrás de la sala.
const ROOM_OVERLAY_ALPHA = 0.6;

function injectEngineCanvasStyles() {
  if (document.getElementById('oneEngineCanvasCss')) return;
  const a = Math.max(0.2, Math.min(1, ROOM_OVERLAY_ALPHA));
  const a2 = Math.min(1, a + 0.12);
  const style = document.createElement('style');
  style.id = 'oneEngineCanvasCss';
  style.textContent = `
    #oneCanvas {
      position: fixed !important;
      inset: 0 !important;
      width: 100% !important;
      height: 100% !important;
      pointer-events: none !important;
      z-index: 1;
    }
    body:not(.engine-on) #oneCanvas { display: none !important; }

    body.engine-ambient .app-shell { visibility: hidden; }
    body.engine-ambient #roomOverlay.active {
      background:
        radial-gradient(circle at 50% 14%, rgba(124, 77, 255, 0.10), transparent 52%),
        linear-gradient(180deg, rgba(9, 10, 20, ${a}) 0%, rgba(7, 8, 17, ${a2}) 100%) !important;
    }
  `;
  document.head.appendChild(style);
}

function setEngineActive(on) {
  const eng = window.OneEngine;
  const wantOn = Boolean(on) && ROOM_OVERLAY_ALPHA < 1;
  document.body.classList.toggle('engine-on', wantOn);
  document.body.classList.toggle('engine-ambient', wantOn);
  if (!eng) return;

  if (eng.glCanvas) eng.glCanvas.style.display = wantOn ? 'block' : 'none';

  if (wantOn) {
    // reiniciar contadores: si no, el motor mide "0 FPS" por el tiempo pausado y baja de gama solo
    const now = performance.now();
    eng._lastRenderTs = now;
    eng._lastFpsTime = now;
    eng._fpsFrames = 0;
    eng.lowFpsStreak = 0;
    eng.suspended = false;
  } else {
    eng.suspended = true;
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    safeStep('engine-visibility', () => {
      const ov = document.getElementById('roomOverlay');
      setEngineActive(Boolean(appState.activeRoom && ov && ov.classList.contains('active')));
    });
  }
});

// Botón "atrás" de Android: lo llama MainActivity. Devuelve true si la app lo manejó.
window.OneAppBack = function () {
  const overlay = document.getElementById('roomOverlay');
  if (appState.musicSearchOpen) { toggleRoomMusicSearch(false); return true; }
  if (overlay && overlay.classList.contains('active')) { minimizeRoom(); return true; }
  const modals = ['createModal', 'postModal'];
  for (const id of modals) {
    const m = document.getElementById(id);
    if (m && m.classList.contains('active')) { m.classList.remove('active'); return true; }
  }
  const drawer = document.getElementById('notifDrawer');
  if (drawer && drawer.classList.contains('open')) { drawer.classList.remove('open'); return true; }
  const panel = document.getElementById('profileEditPanel');
  if (panel && panel.classList.contains('open')) { toggleProfileEditor(false); return true; }
  if (appState.activeTab === 'messages' && appState.activeDmId) { closeDmThread(); return true; }
  if (appState.activeTab !== 'home') { switchTab('home'); return true; }
  return false;
};

function initApp() {
  safeStep('styles', injectEngineReactiveStyles);
  safeStep('canvasStyles', injectEngineCanvasStyles);
  safeStep('views', ensureViewsTrack);
  safeStep('swipe', setupSwipeNavigation);
  safeStep('visuals', () => refreshNavigationAndSectionVisuals(null, 0));
  safeStep('profile', renderProfileCustomization);
  safeStep('posts', renderProfilePosts);
  safeStep('home', renderHomeRooms);
  safeStep('explore', renderExplore);
  safeStep('dm', renderDmContacts);
  safeStep('notifs', () => { renderNotifBadges(); renderNotifHistory(); });
  safeStep('stats', () => syncProfileStats(false));
  safeStep('track', () => setTrackPosition(TAB_ORDER.indexOf(appState.activeTab), 0, true));
  safeStep('tier', () => applyDeviceTierProfile(appState.deviceProfile));
  safeStep('results', () => renderYouTubeResults(MUSIC_CATALOG));
  safeStep('roomLayout', setupCleanRoomLayout); // al final: si falla, no tumba lo demás
  safeStep('loop', startEngineAnimationLoop);
  safeStep('engine', mountEngineWhenReady);
}

function showToast(msg) {
  const el = document.getElementById('toastBanner');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2200);
}

function switchTab(tab) {
  const idx = TAB_ORDER.indexOf(tab);
  if (idx === -1) return;
  appState.activeTab = tab;

  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  const navBtn = document.getElementById(`nav-${tab}`);
  if (navBtn) navBtn.classList.add('active');

  if (tab === 'messages') {
    appState.notifications.forEach(n => {
      if (n.type === 'MESSAGE') n.unread = false;
    });
    renderNotifBadges();
    renderNotifHistory();
  }

  setTrackPosition(idx, 0, false);
  refreshNavigationAndSectionVisuals(null, 0);
  engineDispatch('IMPACT_FX', { type: 'RIPPLE', fromNode: '1', intensity: 0.7 });
  triggerVisualScreenFx(null, 0.7);
}

function buildRoomCardHtml(room) {
  const thumbSrc = renderEngineVisualGraphic(room.iconType || room.mode, {
    width: 112, height: 112, c1: room.c1, c2: room.c2, active: true
  });
  return `
    <div class="room-card" onclick="enterRoom('${room.id}')">
      <div class="room-thumb">
        <img class="room-thumb-img" src="${thumbSrc}" alt="${room.mode}">
        <span class="room-badge-type">${room.mode}</span>
      </div>
      <div class="room-info">
        <div class="room-title">${escapeHtml(room.title)}</div>
        <div class="room-sub">${escapeHtml(room.host)}</div>
        <div class="room-meta">● En vivo · Unirse ahora</div>
      </div>
    </div>
  `;
}

function renderHomeRooms() {
  const box = document.getElementById('homeRoomsList');
  if (!box) return;
  box.innerHTML = LIVE_ROOMS.length
    ? LIVE_ROOMS.map(buildRoomCardHtml).join('')
    : `<div style="text-align:center;color:var(--text-muted);padding:24px;font-size:0.8rem;">No hay salas activas. Tocá "+ Sala" para crear una.</div>`;
}

function setExploreFilter(filter, btn) {
  appState.exploreFilter = filter;
  document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
  if (btn) btn.classList.add('active');
  renderExplore();
  engineDispatch('IMPACT_FX', { type: 'RIPPLE', fromNode: '1', intensity: 0.45 });
}

function renderExplore() {
  const searchEl = document.getElementById('exploreSearch');
  const listEl = document.getElementById('exploreRoomsList');
  if (!listEl) return;
  const q = ((searchEl ? searchEl.value : '') || '').toLowerCase().trim();
  const filtered = LIVE_ROOMS.filter(r => {
    const matchType = appState.exploreFilter === 'ALL' || r.mode === appState.exploreFilter;
    const matchText = !q || r.title.toLowerCase().includes(q) || r.host.toLowerCase().includes(q);
    return matchType && matchText;
  });
  listEl.innerHTML = filtered.length
    ? filtered.map(buildRoomCardHtml).join('')
    : `<div style="text-align:center;color:var(--text-muted);padding:24px;font-size:0.8rem;">No hay salas disponibles</div>`;
}

function enterRoom(roomId) {
  safeStep('roomLayout', setupCleanRoomLayout);
  const room = LIVE_ROOMS.find(r => r.id === roomId);
  if (!room) return;

  stopAllMedia();
  toggleRoomMusicSearch(false);
  appState.activeRoom = room;
  appState.myMicOn = false;

  const micBtn = document.getElementById('roomMicBtn');
  if (micBtn) {
    micBtn.classList.remove('live');
    micBtn.innerHTML = renderModernMicContent(false);
  }

  const drawer = document.getElementById('notifDrawer');
  if (drawer) drawer.classList.remove('open');

  setTextIfExists('roomTrackTitle', room.title);
  setTextIfExists('roomTrackArtist', '');
  setTextIfExists('roomLiveBadge', `EN VIVO · ${room.users.length}`);
  setTextIfExists('miniTitle', room.title);
  setTextIfExists('miniSub', room.mode === 'CINEMA' ? 'Cine' : 'Música');

  document.documentElement.style.setProperty('--engine-c1', room.c1);
  document.documentElement.style.setProperty('--engine-c2', room.c2);
  engineDispatch('MEDIA_SIGNAL', { primary: room.c1, secondary: room.c2 });
  engineDispatch('ROOM_NODES', room.users);
  engineDispatch('SCENE_MODE', room.mode);
  syncModeButtons(room.mode);

  const feed = document.getElementById('roomChatFeed');
  if (feed) feed.innerHTML = '';

  const overlay = document.getElementById('roomOverlay');
  const mini = document.getElementById('miniPlayerBar');
  if (overlay) overlay.classList.add('active');
  if (mini) mini.classList.remove('active');
  safeStep('engine-on', () => setEngineActive(true));
  triggerVisualScreenFx('✨', 1.0);

  if (room.mediaUrl) {
    startHtmlMedia(room.mediaUrl, room.mode === 'CINEMA');
  } else if (room.useSynth) {
    startSynthEngine();
  }
}

function minimizeRoom() {
  if (!appState.activeRoom) return;
  toggleRoomMusicSearch(false);
  engineDispatch('SCENE_MODE', 'MINI');
  const overlay = document.getElementById('roomOverlay');
  const mini = document.getElementById('miniPlayerBar');
  if (overlay) overlay.classList.remove('active');
  if (mini) mini.classList.add('active');
  safeStep('engine-off', () => setEngineActive(false));
}

function expandActiveRoom() {
  if (!appState.activeRoom) return;
  engineDispatch('SCENE_MODE', appState.activeRoom.mode);
  const overlay = document.getElementById('roomOverlay');
  const mini = document.getElementById('miniPlayerBar');
  if (mini) mini.classList.remove('active');
  if (overlay) overlay.classList.add('active');
  safeStep('engine-on', () => setEngineActive(true));
}

function leaveRoom() {
  stopAllMedia();
  resetYouTubePlayer();
  toggleRoomMusicSearch(false);
  appState.activeRoom = null;
  engineDispatch('ROOM_NODES', []);
  engineDispatch('SCENE_MODE', 'IDLE');
  const overlay = document.getElementById('roomOverlay');
  const mini = document.getElementById('miniPlayerBar');
  if (overlay) overlay.classList.remove('active');
  if (mini) mini.classList.remove('active');
  safeStep('engine-off', () => setEngineActive(false));
  showToast('Saliste');
}

function switchRoomVisualMode(mode) {
  if (!appState.activeRoom) return;
  appState.activeRoom.mode = mode;
  engineDispatch('SCENE_MODE', mode);
  engineDispatch('IMPACT_FX', { type: 'RIPPLE', fromNode: '1', intensity: 0.9 });
  triggerVisualScreenFx(mode === 'CINEMA' ? '🎬' : '🎵', 0.9);
  syncModeButtons(mode);
}

function syncModeButtons(mode) {
  const bm = document.getElementById('btnModeMusic');
  const bc = document.getElementById('btnModeCinema');
  if (bm) bm.classList.toggle('active', mode === 'MUSIC');
  if (bc) bc.classList.toggle('active', mode === 'CINEMA');
}

function startHtmlMedia(url, isVideo) {
  resetYouTubePlayer();
  const el = isVideo ? videoEl : audioEl;
  if (!el) return;
  appState.activeMediaEl = el;
  el.src = url;
  el.load();

  if (window.OneEngine && typeof window.OneEngine.attachMedia === 'function') {
    window.OneEngine.attachMedia(el);
  }

  el.play().then(() => {
    appState.isPlaying = true;
    updatePlayButtons();
  }).catch(() => {
    appState.isPlaying = false;
    updatePlayButtons();
  });
}

function togglePlayPause() {
  if (appState.activeYouTubeId) {
    appState.isPlaying = !appState.isPlaying;
    updatePlayButtons();
    if (appState.isPlaying) {
      startYouTubeEngineBeat();
    } else {
      stopYouTubeEngineBeat();
    }
    return;
  }

  if (appState.activeMediaEl) {
    if (appState.activeMediaEl.paused) {
      appState.activeMediaEl.play();
      appState.isPlaying = true;
    } else {
      appState.activeMediaEl.pause();
      appState.isPlaying = false;
    }
    updatePlayButtons();
    return;
  }

  if (appState.synthActive) {
    stopSynthEngine();
    appState.isPlaying = false;
  } else {
    startSynthEngine();
    appState.isPlaying = true;
  }
  updatePlayButtons();
}

function seekMedia(val) {
  if (!appState.activeMediaEl || !appState.activeMediaEl.duration) return;
  appState.activeMediaEl.currentTime = (val / 100) * appState.activeMediaEl.duration;
}

function updatePlayButtons() {
  const roomBtn = document.getElementById('roomPlayBtn');
  if (roomBtn) {
    roomBtn.textContent = appState.isPlaying ? '❚❚ En vivo' : '▶ Reproducir';
  }
  const miniBtn = document.getElementById('miniPlayBtn');
  if (miniBtn) {
    miniBtn.textContent = appState.isPlaying ? 'Pausa' : 'Play';
  }
}

function stopAllMedia() {
  stopSynthEngine();
  stopYouTubeEngineBeat();
  if (videoEl) {
    videoEl.pause();
    videoEl.removeAttribute('src');
  }
  if (audioEl) {
    audioEl.pause();
    audioEl.removeAttribute('src');
  }
  if (window.OneEngine && typeof window.OneEngine.attachMedia === 'function') {
    window.OneEngine.attachMedia(null);
  }
  appState.activeMediaEl = null;
  appState.isPlaying = false;
}

function startSynthEngine() {
  if (appState.synthActive) return;
  if (!appState.synthCtx) {
    appState.synthCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (appState.synthCtx.state === 'suspended') appState.synthCtx.resume();

  const master = appState.synthCtx.createGain();
  master.gain.value = 0.24;
  master.connect(appState.synthCtx.destination);
  if (window.OneEngine && typeof window.OneEngine.connectAudio === 'function') {
    window.OneEngine.connectAudio(master, appState.synthCtx);
  }

  const scale = [110, 130.81, 146.83, 164.81, 196.00];
  let step = 0;
  appState.synthActive = true;
  appState.isPlaying = true;
  updatePlayButtons();

  appState.synthTimer = setInterval(() => {
    const now = appState.synthCtx.currentTime;
    if (step % 2 === 0) {
      const kick = appState.synthCtx.createOscillator();
      const kg = appState.synthCtx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(140, now);
      kick.frequency.exponentialRampToValueAtTime(38, now + 0.16);
      kg.gain.setValueAtTime(0.9, now);
      kg.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
      kick.connect(kg);
      kg.connect(master);
      kick.start(now);
      kick.stop(now + 0.22);
    }
    const lead = appState.synthCtx.createOscillator();
    const lg = appState.synthCtx.createGain();
    lead.type = 'triangle';
    lead.frequency.setValueAtTime(scale[step % scale.length] * 2, now);
    lg.gain.setValueAtTime(0.22, now);
    lg.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
    lead.connect(lg);
    lg.connect(master);
    lead.start(now);
    lead.stop(now + 0.24);
    step++;
  }, 270);
}

function stopSynthEngine() {
  if (appState.synthTimer) clearInterval(appState.synthTimer);
  appState.synthActive = false;
  if (window.OneEngine && typeof window.OneEngine.disconnectAudio === 'function') {
    window.OneEngine.disconnectAudio();
  }
}

function openCreateModal() {
  document.getElementById('createModal').classList.add('active');
}

function closeCreateModal() {
  document.getElementById('createModal').classList.remove('active');
}

function triggerQuickLocalFile() {
  document.getElementById('localMediaInput').click();
}

function handleLocalMediaSelected(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  closeCreateModal();
  const isVideo = file.type.startsWith('video/');
  const objectUrl = URL.createObjectURL(file);

  const customRoom = {
    id: 'local-' + Date.now(),
    title: 'Música / Cine',
    host: '',
    mode: isVideo ? 'CINEMA' : 'MUSIC',
    c1: '#7C4DFF',
    c2: '#00E5FF',
    iconType: isVideo ? 'CINEMA' : 'MUSIC',
    useSynth: false,
    mediaUrl: objectUrl,
    users: [{ id: '1', label: 'YO', speaking: false }]
  };

  LIVE_ROOMS.unshift(customRoom);
  appState.roomsCreatedCount++;
  renderHomeRooms();
  renderExplore();
  syncProfileStats(true);
  enterRoom(customRoom.id);
  event.target.value = '';
}

function createEmptySynthRoom() {
  const typeEl = document.getElementById('newRoomType');
  const mode = (typeEl && typeEl.value) || 'MUSIC';
  closeCreateModal();

  const newRoom = {
    id: 'custom-' + Date.now(),
    title: 'Música / Cine',
    host: '',
    mode,
    c1: '#FF2A85',
    c2: '#00E5FF',
    iconType: mode === 'CINEMA' ? 'CINEMA' : 'MUSIC',
    useSynth: true,
    mediaUrl: null,
    users: [{ id: '1', label: 'YO', speaking: false }]
  };

  LIVE_ROOMS.unshift(newRoom);
  appState.roomsCreatedCount++;
  renderHomeRooms();
  renderExplore();
  syncProfileStats(true);
  enterRoom(newRoom.id);
}

function sendRoomReaction(emoji) {
  if (!appState.activeRoom) return;
  appState.reactionsSent++;
  syncProfileStats(false);

  appState.engineEnergy = 1.0;
  document.documentElement.style.setProperty('--engine-energy', '1');

  engineDispatch('IMPACT_FX', {
    type: 'BOTH',
    fromNode: '1',
    label: emoji,
    intensity: 1.25
  });
  triggerVisualScreenFx(emoji, 1.25);
}

function toggleMyMic() {
  if (!appState.activeRoom) return;
  appState.myMicOn = !appState.myMicOn;
  const micBtn = document.getElementById('roomMicBtn');
  if (micBtn) {
    micBtn.classList.toggle('live', appState.myMicOn);
    micBtn.innerHTML = renderModernMicContent(appState.myMicOn);
  }

  const me = appState.activeRoom.users.find(u => u.id === '1');
  if (me) me.speaking = appState.myMicOn;
  engineDispatch('ROOM_NODES', appState.activeRoom.users);
  if (appState.myMicOn) {
    engineDispatch('IMPACT_FX', { type: 'RIPPLE', fromNode: '1', intensity: 0.9 });
    triggerVisualScreenFx('🎙️', 0.9);
  }
  showToast(appState.myMicOn ? 'Micrófono encendido' : 'Micrófono apagado');
}

function extractFirstEmoji(text) {
  const match = String(text || '').match(/\p{Extended_Pictographic}/u);
  return match ? match[0] : null;
}

function sendRoomChat() {
  const input = document.getElementById('roomChatInput');
  if (!input) return;
  const text = input.value.trim();
  if (!text || !appState.activeRoom) return;

  appendRoomChat('Yo', text);
  input.value = '';

  const typedEmoji = extractFirstEmoji(text);
  if (typedEmoji) {
    appState.reactionsSent++;
    syncProfileStats(false);
    engineDispatch('IMPACT_FX', {
      type: 'BOTH',
      fromNode: '1',
      label: typedEmoji,
      intensity: 1.15
    });
    triggerVisualScreenFx(typedEmoji, 1.15);
  } else {
    engineDispatch('IMPACT_FX', { type: 'RIPPLE', fromNode: '1', intensity: 0.85 });
    triggerVisualScreenFx(null, 0.85);
  }
}

function appendRoomChat(author, text) {
  const feed = document.getElementById('roomChatFeed');
  if (!feed) return;
  const line = document.createElement('div');
  line.className = 'room-chat-line';
  line.innerHTML = `<b>${escapeHtml(author)}:</b>${escapeHtml(text)}`;
  feed.appendChild(line);
  feed.scrollTop = feed.scrollHeight;
}

function renderDmContacts() {
  const box = document.getElementById('dmContactsList');
  if (!box) return;
  if (!DM_CONTACTS.length) {
    box.innerHTML = `<div style="text-align:center;color:var(--text-muted);padding:24px;font-size:0.8rem;">No hay chats directos todavía</div>`;
    return;
  }

  box.innerHTML = DM_CONTACTS.map(c => {
    const last = c.messages[c.messages.length - 1];
    const avatarSrc = renderEngineVisualGraphic('AVATAR', {
      width: 96, height: 96, c1: c.c1, c2: c.c2, active: true, label: c.initials
    });
    return `
      <div class="dm-item" onclick="openDmThread('${c.id}')">
        <img class="avatar-img" src="${avatarSrc}" alt="${escapeHtml(c.name)}">
        <div style="flex:1;min-width:0;">
          <div style="font-size:0.88rem;font-weight:700;">${escapeHtml(c.name)}</div>
          <div style="font-size:0.72rem;color:var(--one-secondary);">${escapeHtml(c.status || '')}</div>
          <div style="font-size:0.74rem;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
            ${last ? escapeHtml(last.text) : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function openDmThread(contactId) {
  const contact = DM_CONTACTS.find(c => c.id === contactId);
  if (!contact) return;
  appState.activeDmId = contactId;

  document.getElementById('dmListContainer').style.display = 'none';
  document.getElementById('dmThreadContainer').classList.add('active');
  document.getElementById('dmPeerName').textContent = contact.name;
  renderDmMessages(contact);
}

function closeDmThread() {
  appState.activeDmId = null;
  document.getElementById('dmThreadContainer').classList.remove('active');
  document.getElementById('dmListContainer').style.display = 'block';
  renderDmContacts();
}

function renderDmMessages(contact) {
  const box = document.getElementById('dmMessagesBox');
  if (!box) return;
  box.innerHTML = contact.messages.map(m =>
    `<div class="msg-bubble ${m.from === 'mine' ? 'mine' : ''}">${escapeHtml(m.text)}</div>`
  ).join('');
  box.scrollTop = box.scrollHeight;
}

function sendDmMessage() {
  const input = document.getElementById('dmInput');
  if (!input) return;
  const text = input.value.trim();
  const contact = DM_CONTACTS.find(c => c.id === appState.activeDmId);
  if (!text || !contact) return;

  contact.messages.push({ from: 'mine', text });
  input.value = '';
  renderDmMessages(contact);
}

function invitePeerToRoom() {
  const contact = DM_CONTACTS.find(c => c.id === appState.activeDmId);
  if (!contact) return;
  const room = appState.activeRoom || LIVE_ROOMS[0];
  const roomTitle = room ? room.title : 'Música / Cine';
  contact.messages.push({ from: 'mine', text: `Invitación enviada a "${roomTitle}"` });
  renderDmMessages(contact);
  triggerExternalSystemAlert(
    `Invitación a ${contact.name}`,
    `Sala: ${roomTitle}`,
    'MUSIC',
    room ? room.c1 : '#7C4DFF',
    room ? room.c2 : '#00E5FF'
  );
}

function formatTime(sec) {
  const s = Math.floor(sec || 0);
  const m = Math.floor(s / 60);
  const rem = String(s % 60).padStart(2, '0');
  return `${m}:${rem}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

initApp();
