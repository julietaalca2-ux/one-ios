/* ONE iOS extras: sección "Buscar" (resultados infinitos) + barra de navegación glass */
(function () {
  'use strict';
  try {
    /* ---------- Estilos ---------- */
    var css = `
    .bottom-nav {
      grid-template-columns: repeat(5, 1fr) !important;
      height: 68px !important;
      border-radius: 32px !important;
      background: linear-gradient(180deg, rgba(255,255,255,0.14), rgba(255,255,255,0.05)) !important;
      -webkit-backdrop-filter: blur(28px) saturate(185%);
      backdrop-filter: blur(28px) saturate(185%);
      border: 1px solid rgba(255,255,255,0.24) !important;
      box-shadow:
        inset 0 1px 1px rgba(255,255,255,0.45),
        inset 0 -1px 1px rgba(255,255,255,0.08),
        0 12px 34px rgba(0,0,0,0.5) !important;
      padding: 0 4px;
    }
    .nav-btn { border-radius: 24px; margin: 5px 2px; }
    .nav-btn.active {
      background: linear-gradient(180deg, rgba(255,255,255,0.24), rgba(255,255,255,0.08));
      box-shadow: inset 0 1px 1px rgba(255,255,255,0.5), 0 4px 14px rgba(0,0,0,0.28);
    }
    .nav-btn span { font-size: 0.64rem; }

    #searchView {
      position: fixed; left: 0; right: 0; bottom: 0;
      top: calc(env(safe-area-inset-top, 28px) + 56px);
      z-index: 14; display: none; flex-direction: column;
      background: #050508; overflow-y: auto; -webkit-overflow-scrolling: touch;
      padding: 6px 16px calc(170px + env(safe-area-inset-bottom, 0px));
      pointer-events: auto;
    }
    #searchView.open { display: flex; }
    #searchView .sv-title { font-size: 1.05rem; font-weight: 800; margin: 4px 0 2px; }
    #searchView .sv-sub { font-size: 0.74rem; color: rgba(245,245,250,0.62); margin-bottom: 10px; }
    #searchView .sv-bar { display: flex; gap: 8px; }
    #searchView .sv-bar input {
      flex: 1; min-width: 0; height: 44px; border-radius: 14px; padding: 0 14px;
      background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.14);
      color: #FFF; font-size: 16px; outline: none; -webkit-user-select: text; user-select: text;
    }
    #searchView .sv-bar button {
      height: 44px; padding: 0 16px; border-radius: 14px; border: none;
      background: #7c4dff; color: #FFF; font-weight: 800; font-size: 0.8rem;
    }
    #searchView .sv-chips { display: flex; align-items: center; gap: 10px; margin: 10px 0; }
    #searchView .sv-chip {
      padding: 7px 14px; border-radius: 999px; font-size: 0.72rem; font-weight: 700;
      background: rgba(14,14,24,0.72); border: 1px solid rgba(255,255,255,0.12); color: rgba(245,245,250,0.62);
    }
    #searchView .sv-chip.on { border-color: #00e5ff; color: #00e5ff; background: rgba(0,229,255,0.14); }
    #searchView .sv-count { font-size: 0.7rem; color: rgba(245,245,250,0.55); }
    #svList { display: flex; flex-direction: column; gap: 10px; }
    .sv-item {
      display: flex; gap: 12px; align-items: center; padding: 8px; border-radius: 16px;
      background: rgba(14,14,24,0.72); border: 1px solid rgba(255,255,255,0.1);
    }
    .sv-item:active { transform: scale(0.985); border-color: rgba(0,229,255,0.45); }
    .sv-thumb { width: 118px; height: 66px; border-radius: 11px; object-fit: cover; flex-shrink: 0; background: #0e1020; }
    .sv-info { min-width: 0; flex: 1; }
    .sv-name {
      font-size: 0.8rem; font-weight: 700; line-height: 1.25;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    .sv-chan { font-size: 0.68rem; color: rgba(245,245,250,0.6); margin-top: 3px;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #svMore { text-align: center; padding: 18px 0; font-size: 0.74rem; color: rgba(245,245,250,0.55); min-height: 60px; }
    `;
    var st = document.createElement('style');
    st.id = 'oneIosExtras';
    st.textContent = css;
    document.head.appendChild(st);

    /* ---------- Estado ---------- */
    var S = { q: '', token: '', loading: false, done: false, count: 0, onlyMusic: true, opened: false, seen: {} };

    /* ---------- DOM de la sección ---------- */
    var shell = document.querySelector('.app-shell') || document.body;
    var view = document.createElement('section');
    view.id = 'searchView';
    view.innerHTML =
      '<div class="sv-title">Buscar música</div>' +
      '<div class="sv-sub">Videos musicales de YouTube. Bajá y se cargan más resultados.</div>' +
      '<div class="sv-bar">' +
        '<input id="svInput" type="search" placeholder="Canción, artista o link de YouTube..." enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off">' +
        '<button id="svGo" type="button">Buscar</button>' +
      '</div>' +
      '<div class="sv-chips"><button id="svChip" type="button" class="sv-chip on">Solo música</button><span id="svCount" class="sv-count"></span></div>' +
      '<div id="svList"></div>' +
      '<div id="svMore"></div>';
    shell.appendChild(view);

    var input = view.querySelector('#svInput');
    var list = view.querySelector('#svList');
    var more = view.querySelector('#svMore');
    var countEl = view.querySelector('#svCount');
    var chip = view.querySelector('#svChip');

    /* ---------- Botón en la barra ---------- */
    var navExplore = document.getElementById('nav-explore');
    var btn = document.createElement('button');
    btn.className = 'nav-btn';
    btn.id = 'nav-search';
    btn.innerHTML = '<img class="nav-icon-img" id="icon-search" alt="Buscar"><span>Buscar</span>';
    if (navExplore && navExplore.parentNode) navExplore.parentNode.insertBefore(btn, navExplore.nextSibling);
    else document.getElementById('bottomNav').appendChild(btn);

    function setIcon(active) {
      var img = document.getElementById('icon-search');
      if (img && typeof renderEngineVisualGraphic === 'function') {
        img.src = renderEngineVisualGraphic('MUSIC', { width: 96, height: 96, c1: '#7C4DFF', c2: '#00E5FF', active: active });
      }
    }
    setIcon(false);

    function openSearch() {
      view.classList.add('open');
      S.opened = true;
      document.querySelectorAll('.nav-btn').forEach(function (b) {
        b.classList.remove('active');
        b.style.setProperty('--peek-boost', '0');
      });
      btn.classList.add('active');
      btn.style.setProperty('--peek-boost', '1');
      // repinta los íconos de las otras pestañas como inactivos
      var prev = appState.activeTab;
      appState.activeTab = '__search';
      try { refreshNavigationAndSectionVisuals(null, 0); } catch (e) {}
      appState.activeTab = prev;
      setIcon(true);
    }

    function closeSearch() {
      view.classList.remove('open');
      S.opened = false;
      btn.classList.remove('active');
      btn.style.setProperty('--peek-boost', '0');
      setIcon(false);
    }

    btn.addEventListener('click', openSearch);

    // Al tocar cualquier otra pestaña, se cierra la sección Buscar
    var origSwitch = window.switchTab;
    window.switchTab = function () {
      if (S.opened) closeSearch();
      return origSwitch.apply(this, arguments);
    };

    /* ---------- Reproducción ---------- */
    function playVideo(id, title, artist) {
      try {
        if (!appState.activeRoom) {
          var room = {
            id: 'yt-' + Date.now(), title: 'Música / Cine', host: '', mode: 'MUSIC',
            c1: '#FF2A85', c2: '#00E5FF', iconType: 'MUSIC', useSynth: false, mediaUrl: null,
            users: [{ id: '1', label: 'YO', speaking: false }]
          };
          LIVE_ROOMS.unshift(room);
          appState.roomsCreatedCount++;
          renderHomeRooms();
          renderExplore();
          syncProfileStats(true);
          enterRoom(room.id);
        } else {
          var ov = document.getElementById('roomOverlay');
          if (ov && !ov.classList.contains('active')) expandActiveRoom();
        }
        playYouTubeTrack(id, title, artist);
      } catch (e) {
        console.error('[ONE extras] no se pudo reproducir', e);
      }
    }

    /* ---------- Búsqueda con paginación ---------- */
    function say(msg) { more.textContent = msg; }

    function addItems(items) {
      items.forEach(function (it) {
        var id = it.id && it.id.videoId;
        if (!id || S.seen[id]) return;
        S.seen[id] = true;
        var sn = it.snippet || {};
        var title = typeof decodeHtmlEntities === 'function' ? decodeHtmlEntities(sn.title || '') : (sn.title || '');
        var chan = typeof decodeHtmlEntities === 'function' ? decodeHtmlEntities(sn.channelTitle || '') : (sn.channelTitle || '');

        var row = document.createElement('div');
        row.className = 'sv-item';
        var img = document.createElement('img');
        img.className = 'sv-thumb';
        img.loading = 'lazy';
        img.alt = '';
        img.src = 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg';
        var info = document.createElement('div');
        info.className = 'sv-info';
        var n = document.createElement('div');
        n.className = 'sv-name';
        n.textContent = title || 'Video de YouTube';
        var c = document.createElement('div');
        c.className = 'sv-chan';
        c.textContent = chan;
        info.appendChild(n);
        info.appendChild(c);
        row.appendChild(img);
        row.appendChild(info);
        row.addEventListener('click', function () {
          playVideo(id, title || 'Video de YouTube', (chan ? chan + ' · ' : '') + 'YouTube');
        });
        list.appendChild(row);
        S.count++;
      });
      countEl.textContent = S.count + ' resultados';
    }

    function run(reset) {
      if (reset) {
        var q = input.value.trim();
        if (!q) { say('Escribí una canción o artista'); return; }
        var direct = typeof extractYouTubeId === 'function' ? extractYouTubeId(q) : null;
        if (direct) { playVideo(direct, 'Video de YouTube (' + direct + ')', 'Enlace directo · YouTube'); return; }
        S.q = q; S.token = ''; S.done = false; S.count = 0; S.seen = {};
        list.innerHTML = '';
        countEl.textContent = '';
        view.scrollTop = 0;
        input.blur();
      }
      if (!S.q || S.loading || S.done) return;

      var key = (typeof YOUTUBE_API_KEY === 'string' ? YOUTUBE_API_KEY : '').trim();
      if (!key) { say('Falta la clave de la API de YouTube'); return; }

      S.loading = true;
      say('Buscando...');
      var url = 'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=50' +
        '&q=' + encodeURIComponent(S.q) +
        (S.onlyMusic ? '&videoCategoryId=10' : '') +
        (S.token ? '&pageToken=' + encodeURIComponent(S.token) : '') +
        '&key=' + encodeURIComponent(key);

      fetch(url)
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          S.loading = false;
          if (!res.ok) {
            var msg = (res.j && res.j.error && res.j.error.message) || 'Error de YouTube';
            if (/quota/i.test(msg)) msg = 'Se agotó el límite diario de búsquedas de YouTube. Probá mañana.';
            say(msg);
            return;
          }
          addItems(res.j.items || []);
          S.token = res.j.nextPageToken || '';
          if (!S.token) {
            S.done = true;
            say(S.count ? 'No hay más resultados' : 'Sin resultados');
          } else {
            say('Cargando más...');
            setTimeout(checkSentinel, 150);
          }
        })
        .catch(function () {
          S.loading = false;
          say('No se pudo conectar. Revisá tu internet.');
        });
    }

    function checkSentinel() {
      if (!S.opened || S.loading || S.done || !S.q) return;
      var r = more.getBoundingClientRect();
      if (r.top < window.innerHeight + 400) run(false);
    }

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) checkSentinel();
      }, { root: view, rootMargin: '400px' }).observe(more);
    }
    view.addEventListener('scroll', checkSentinel, { passive: true });

    view.querySelector('#svGo').addEventListener('click', function () { run(true); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); run(true); }
    });
    chip.addEventListener('click', function () {
      S.onlyMusic = !S.onlyMusic;
      chip.classList.toggle('on', S.onlyMusic);
      if (input.value.trim()) run(true);
    });
  } catch (e) {
    console.error('[ONE iOS extras]', e);
  }
})();

/* ==========================================================================
   Parte 2: barra mini funcional (pausa/play reales) + video en mini
   + controles de pantalla de bloqueo para MP3/MP4 locales
   ========================================================================== */
(function () {
  'use strict';
  try {
    function $(id) { return document.getElementById(id); }

    var css = `
    body.one-mini-video #roomOverlay:not(.active) {
      display: block !important;
      background: transparent !important;
      pointer-events: none !important;
      overflow: visible !important;
    }
    body.one-mini-video #roomOverlay:not(.active) > :not(#ytStageBox) { display: none !important; }
    body.one-mini-video #ytStageBox {
      position: fixed !important;
      left: var(--mv-left, 14px) !important;
      top: var(--mv-top, 0px) !important;
      width: 356px !important;
      height: 200px !important;
      margin: 0 !important;
      aspect-ratio: auto !important;
      transform: scale(0.2697) !important;
      transform-origin: 0 0 !important;
      border-radius: 44px !important;
      pointer-events: none !important;
      z-index: 21 !important;
    }
    body.one-mini-video #ytStageBox iframe { width: 100% !important; height: 100% !important; }
    body.one-mini-video .mini-player-bar { min-height: 66px; padding-left: 122px !important; }
    `;
    var st = document.createElement('style');
    st.id = 'oneIosExtras2';
    st.textContent = css;
    document.head.appendChild(st);

    /* ---------- Video en la barra mini ---------- */
    function layoutMini() {
      var mini = $('miniPlayerBar');
      var ov = $('roomOverlay');
      var on = !!(mini && ov && mini.classList.contains('active') &&
                  !ov.classList.contains('active') && appState.activeYouTubeId);
      document.body.classList.toggle('one-mini-video', on);
      if (!on) return;
      var r = mini.getBoundingClientRect();
      var root = document.documentElement.style;
      root.setProperty('--mv-left', (r.left + 14) + 'px');
      root.setProperty('--mv-top', (r.top + (r.height - 54) / 2) + 'px');
    }
    var mini0 = $('miniPlayerBar');
    var ov0 = $('roomOverlay');
    if ('MutationObserver' in window) {
      var mo = new MutationObserver(layoutMini);
      if (mini0) mo.observe(mini0, { attributes: true, attributeFilter: ['class'] });
      if (ov0) mo.observe(ov0, { attributes: true, attributeFilter: ['class'] });
    }
    window.addEventListener('resize', layoutMini);
    setInterval(layoutMini, 700);

    /* ---------- Control real del reproductor de YouTube ---------- */
    function ytCmd(fn) {
      var f = $('ytPlayerFrame');
      try {
        if (f && f.contentWindow) {
          f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: fn, args: [] }), '*');
        }
      } catch (e) {}
    }

    function ytListen() {
      var f = $('ytPlayerFrame');
      try {
        if (f && f.contentWindow && f.src && f.src.indexOf('youtube.com') > -1) {
          f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
        }
      } catch (e) {}
    }
    var frame0 = $('ytPlayerFrame');
    if (frame0) frame0.addEventListener('load', ytListen);

    /* ---------- Segundo plano de YouTube + controles en el bloqueo ---------- */
    window.__oneWantPlay = false;
    window.__oneKeepYtAlive = function (first) {
      try {
        if (first && !window.__oneWantPlay) {
          window.__oneWantPlay = !!(appState.activeYouTubeId && appState.isPlaying);
        }
        if (window.__oneWantPlay) ytCmd('playVideo');
      } catch (e) {}
    };

    function setYtSession() {
      if (!('mediaSession' in navigator)) return;
      try {
        var t = ($('miniTitle') && $('miniTitle').textContent) || 'ONE';
        navigator.mediaSession.metadata = new MediaMetadata({ title: t, artist: 'ONE · YouTube' });
        navigator.mediaSession.setActionHandler('play', function () {
          window.__oneWantPlay = true;
          ytCmd('playVideo'); appState.isPlaying = true; updatePlayButtons();
        });
        navigator.mediaSession.setActionHandler('pause', function () {
          window.__oneWantPlay = false;
          ytCmd('pauseVideo'); appState.isPlaying = false; updatePlayButtons();
        });
      } catch (e) {}
    }

    // El reproductor necesita enablejsapi=1 para aceptar comandos
    function fixSrc() {
      var f = $('ytPlayerFrame');
      if (f && f.src && f.src.indexOf('youtube.com') > -1 && f.src.indexOf('enablejsapi') < 0) {
        f.src = f.src + (f.src.indexOf('?') > -1 ? '&' : '?') + 'enablejsapi=1';
      }
    }
    ['playYouTubeTrack', 'playYouTubeSearchQuery'].forEach(function (name) {
      var orig = window[name];
      if (typeof orig !== 'function') return;
      window[name] = function () {
        var res = orig.apply(this, arguments);
        fixSrc();
        setTimeout(setYtSession, 800);
        return res;
      };
    });

    // Pausa / play reales (barra mini y sala)
    var origToggle = window.togglePlayPause;
    if (typeof origToggle === 'function') {
      window.togglePlayPause = function () {
        var isYt = !!appState.activeYouTubeId;
        var res = origToggle.apply(this, arguments);
        window.__oneWantPlay = false;
        if (isYt) ytCmd(appState.isPlaying ? 'playVideo' : 'pauseVideo');
        return res;
      };
    }

    // Si pausás desde el propio reproductor de YouTube, la barra se actualiza
    window.addEventListener('message', function (e) {
      if (!e.origin || e.origin.indexOf('youtube.com') < 0) return;
      var d = e.data;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch (_) { return; } }
      if (!d || !appState.activeYouTubeId) return;
      var s = null;
      if (d.event === 'onStateChange') s = d.info;
      else if (d.event === 'infoDelivery' && d.info && typeof d.info.playerState === 'number') s = d.info.playerState;
      if (s === null) return;
      if (s === 1 && !appState.isPlaying) {
        appState.isPlaying = true; updatePlayButtons(); startYouTubeEngineBeat();
      } else if ((s === 2 || s === 0) && appState.isPlaying) {
        appState.isPlaying = false; updatePlayButtons(); stopYouTubeEngineBeat();
      }
    });

    /* ---------- Pantalla de bloqueo para MP3/MP4 locales ---------- */
    var origHtml = window.startHtmlMedia;
    if (typeof origHtml === 'function' && 'mediaSession' in navigator) {
      window.startHtmlMedia = function () {
        var res = origHtml.apply(this, arguments);
        try {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: (appState.activeRoom && appState.activeRoom.title) || 'ONE',
            artist: 'ONE'
          });
          navigator.mediaSession.setActionHandler('play', function () {
            if (appState.activeMediaEl) { appState.activeMediaEl.play(); appState.isPlaying = true; updatePlayButtons(); }
          });
          navigator.mediaSession.setActionHandler('pause', function () {
            if (appState.activeMediaEl) { appState.activeMediaEl.pause(); appState.isPlaying = false; updatePlayButtons(); }
          });
        } catch (e) {}
        return res;
      };
    }
  } catch (e) {
    console.error('[ONE iOS extras 2]', e);
  }
})();


/* ONE iOS: fila "Cuenta de Google" para el Centro de cuentas (dentro de Configuración) */
(function () {
  'use strict';
  var G_LOGO =
    '<svg width="22" height="22" viewBox="0 0 48 48" aria-hidden="true">' +
    '<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>' +
    '<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>' +
    '<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>' +
    '<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>' +
    '</svg>';

  function mount(slot) {
    try {
      if (!window.OneGoogle) return;
      if (!slot || document.getElementById('googleLinkBox')) return;

      var box = document.createElement('div');
      box.id = 'googleLinkBox';
      box.className = 'os-account';
      box.innerHTML =
        '<div class="os-account-logo">' + G_LOGO + '</div>' +
        '<div class="os-account-text">' +
          '<div class="os-account-name">Cuenta de Google</div>' +
          '<div class="os-account-mail" id="googleLinkInfo">No conectada</div>' +
        '</div>' +
        '<button type="button" class="os-account-btn" id="googleLinkBtn">Iniciar sesión</button>';
      slot.appendChild(box);

      var info = document.getElementById('googleLinkInfo');
      var btn = document.getElementById('googleLinkBtn');
      var signedIn = false;

      function render(st) {
        signedIn = !!(st && st.signedIn);
        info.textContent = signedIn ? ((st.email || st.name) || 'Conectada') : 'No conectada';
        btn.textContent = signedIn ? 'Cerrar sesión' : 'Iniciar sesión';
        btn.classList.toggle('danger', signedIn);
        btn.disabled = false;
      }

      btn.addEventListener('click', function () {
        btn.disabled = true;
        if (signedIn) {
          window.OneGoogle.signOut().then(function (st) {
            render(st);
            try { localStorage.removeItem('one_login_skipped_v1'); } catch (e) {}
            window.dispatchEvent(new Event('one-google-changed'));
          }).catch(function () { btn.disabled = false; });
          return;
        }
        info.textContent = 'Conectando...';
        window.OneGoogle.signIn().then(function (st) {
          render(st);
          window.dispatchEvent(new Event('one-google-changed'));
        }).catch(function (e) {
          var m = String((e && e.message) || e);
          info.textContent = /error 1|cancel/i.test(m) ? 'Cancelado' : ('Error: ' + m);
          btn.disabled = false;
        });
      });

      window.OneGoogle.status().then(render).catch(function () {});
      window.addEventListener('one-google-changed', function () {
        window.OneGoogle.status().then(render).catch(function () {});
      });
    } catch (e) {}
  }
  window.__oneMountGoogleCard = mount;
})();


/* ONE iOS: pantalla de inicio de sesión con Google */
(function () {
  'use strict';
  if (!window.OneGoogle) return;

  var SKIP_KEY = 'one_login_skipped_v1';
  // El inicio de sesión es obligatorio: ya no se puede saltear.
  function skipped() { return false; }
  function setSkipped(v) { try { localStorage.removeItem(SKIP_KEY); } catch (e) {} }
  setSkipped(false);

  var css = `
  #oneLogin {
    position: fixed; inset: 0; z-index: 99000;
    background: #050508;
    display: flex; flex-direction: column; justify-content: space-between;
    padding: calc(env(safe-area-inset-top, 0px) + 24px) 24px calc(env(safe-area-inset-bottom, 0px) + 28px);
    opacity: 1; transition: opacity 0.35s ease;
    overflow: hidden;
  }
  #oneLogin.hiding { opacity: 0; pointer-events: none; }
  #oneLogin .ol-glow {
    position: absolute; inset: -20%;
    background:
      radial-gradient(circle at 25% 20%, rgba(124,77,255,0.45), transparent 45%),
      radial-gradient(circle at 80% 70%, rgba(0,229,255,0.30), transparent 48%);
    filter: blur(10px); pointer-events: none;
  }
  #oneLogin .ol-center {
    position: relative; flex: 1; display: flex; flex-direction: column;
    align-items: center; justify-content: center; text-align: center;
  }
  #oneLogin .ol-logo {
    font-size: 4.2rem; font-weight: 900; letter-spacing: 0.14em; padding-left: 0.14em;
    background: linear-gradient(90deg, #7c4dff, #00e5ff);
    -webkit-background-clip: text; background-clip: text;
    -webkit-text-fill-color: transparent; color: transparent;
  }
  #oneLogin .ol-tag {
    margin-top: 10px; font-size: 0.95rem; color: rgba(245,245,250,0.72); max-width: 260px;
  }
  #oneLogin .ol-bottom { position: relative; display: flex; flex-direction: column; gap: 12px; }
  #oneLogin .ol-gbtn {
    display: flex; align-items: center; justify-content: center; gap: 12px;
    width: 100%; min-height: 54px; border: 0; border-radius: 28px;
    background: #fff; color: #1f1f1f; font-size: 1rem; font-weight: 700;
    box-shadow: 0 10px 28px rgba(0,0,0,0.45);
  }
  #oneLogin .ol-gbtn:active { transform: scale(0.98); }
  #oneLogin .ol-gbtn:disabled { opacity: 0.6; }
  #oneLogin .ol-skip {
    background: transparent; border: 1px solid rgba(255,255,255,0.22);
    color: rgba(245,245,250,0.9); min-height: 48px; border-radius: 26px; font-size: 0.95rem;
  }
  #oneLogin .ol-msg { min-height: 1.1em; text-align: center; font-size: 0.8rem; color: #ff8a9b; }
  #oneLogin .ol-fine {
    text-align: center; font-size: 0.7rem; line-height: 1.35; color: rgba(245,245,250,0.5);
  }
  `;

  var G_LOGO =
    '<svg width="22" height="22" viewBox="0 0 48 48" aria-hidden="true">' +
    '<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>' +
    '<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>' +
    '<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>' +
    '<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>' +
    '</svg>';

  var el = null;

  function build() {
    if (el) return el;
    var st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);

    el = document.createElement('div');
    el.id = 'oneLogin';
    el.innerHTML =
      '<div class="ol-glow"></div>' +
      '<div class="ol-center">' +
        '<div class="ol-logo">ONE</div>' +
        '<div class="ol-tag">Tu red social con salas de cine y música</div>' +
      '</div>' +
      '<div class="ol-bottom">' +
        '<button type="button" class="ol-gbtn" id="olGoogle">' + G_LOGO + '<span>Continuar con Google</span></button>' +
        '<div class="ol-msg" id="olMsg"></div>' +
        '<div class="ol-fine">Al continuar, ONE ve tu nombre, correo y foto, y puede leer tu cuenta de YouTube. No publica nada en ella.</div>' +
      '</div>';
    document.body.appendChild(el);

    var btn = document.getElementById('olGoogle');
    var msg = document.getElementById('olMsg');
    var label = btn.querySelector('span');

    btn.addEventListener('click', function () {
      btn.disabled = true;
      label.textContent = 'Conectando...';
      msg.textContent = '';
      window.OneGoogle.signIn().then(function (st) {
        setSkipped(false);
        fillProfile(st);
        hide();
        try { showToast('Hola, ' + (st.name || 'bienvenido')); } catch (e) {}
        window.dispatchEvent(new Event('one-google-changed'));
      }).catch(function (e) {
        var m = String((e && e.message) || e);
        msg.textContent = /error 1|cancel/i.test(m) ? 'Inicio de sesión cancelado' : ('No se pudo iniciar: ' + m);
        btn.disabled = false;
        label.textContent = 'Continuar con Google';
      });
    });

    return el;
  }

  function show() {
    build();
    try {
      var b = document.getElementById('olGoogle');
      if (b) {
        b.disabled = false;
        var l = b.querySelector('span');
        if (l) l.textContent = 'Continuar con Google';
      }
      var m = document.getElementById('olMsg');
      if (m) m.textContent = '';
    } catch (e) {}
    el.classList.remove('hiding');
    el.style.display = 'flex';
  }

  function hide() {
    if (!el) return;
    el.classList.add('hiding');
    setTimeout(function () { if (el && el.classList.contains('hiding')) el.style.display = 'none'; }, 400);
  }

  // Si el perfil sigue con los datos por defecto, usa el nombre/foto de Google
  function fillProfile(st) {
    try {
      if (!st || typeof appState === 'undefined' || !appState.profile) return;
      var p = appState.profile, changed = false;
      if (st.name && (!p.name || p.name === 'Mi Perfil')) { p.name = st.name; changed = true; }
      if (st.email && (!p.handle || p.handle === '@usuario')) {
        var h = st.email.split('@')[0].replace(/[^a-zA-Z0-9_.]/g, '').toLowerCase();
        if (h) { p.handle = '@' + h; changed = true; }
      }
      if (st.picture && !p.avatarDataUrl) { p.avatarDataUrl = st.picture; changed = true; }
      if (changed) { persistProfileState(); renderProfileCustomization(); }
    } catch (e) {}
  }

  function check() {
    window.OneGoogle.status().then(function (st) {
      if (st && st.signedIn) hide();
      else if (!skipped()) show();
    }).catch(function () { if (!skipped()) show(); });
  }

  function init() {
    try {
      if (!skipped()) show();      // se muestra ya mismo para que no se vea la app un instante
      check();                     // y si ya hay sesión, se oculta sola
      window.addEventListener('one-google-changed', check);
    } catch (e) {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

/* ONE: deslizador de vidrio en la barra de navegación + foto de perfil por defecto */
(function () {
  'use strict';

  var DEFAULT_AVATAR = 'data:image/jpeg;base64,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';

  function $(id) { return document.getElementById(id); }

  /* ---------- Estilos ---------- */
  try {
    var st = document.createElement('style');
    st.id = 'oneNavPillCss';
    st.textContent = `
    #navGlassPill {
      position: absolute; left: 0; top: 0; width: 0; height: 0;
      border-radius: 24px; pointer-events: none; z-index: 0; opacity: 0;
      background: linear-gradient(180deg, rgba(255,255,255,0.28), rgba(255,255,255,0.09));
      border: 1px solid rgba(255,255,255,0.30);
      box-shadow: inset 0 1px 1px rgba(255,255,255,0.55), 0 4px 14px rgba(0,0,0,0.30);
      will-change: transform, width;
    }
    #navGlassPill.ready {
      transition: transform 0.42s cubic-bezier(0.34, 1.3, 0.5, 1),
                  width 0.42s cubic-bezier(0.34, 1.3, 0.5, 1),
                  opacity 0.2s ease;
    }
    .bottom-nav .nav-btn { z-index: 1; }
    .bottom-nav .nav-btn.active { background: transparent !important; box-shadow: none !important; }
    `;
    document.head.appendChild(st);
  } catch (e) {}

  /* ---------- Deslizador de la barra ---------- */
  var nav = null, pill = null, lastKey = '';

  function placePill() {
    try {
      nav = nav || $('bottomNav');
      if (!nav) return;
      if (!pill) {
        pill = document.createElement('div');
        pill.id = 'navGlassPill';
        nav.insertBefore(pill, nav.firstChild);
      }
      var act = nav.querySelector('.nav-btn.active');
      if (!act || !act.offsetWidth) { pill.style.opacity = '0'; lastKey = ''; return; }
      var x = act.offsetLeft, w = act.offsetWidth, y = act.offsetTop, h = act.offsetHeight;
      var key = [x, w, y, h].join(',');
      if (key === lastKey && pill.style.opacity === '1') return;
      lastKey = key;
      pill.style.top = y + 'px';
      pill.style.height = h + 'px';
      pill.style.width = w + 'px';
      pill.style.transform = 'translateX(' + x + 'px)';
      pill.style.opacity = '1';
      if (!pill.classList.contains('ready')) {
        // la primera vez se coloca sin animación; después ya se desliza
        requestAnimationFrame(function () {
          requestAnimationFrame(function () { pill.classList.add('ready'); });
        });
      }
    } catch (e) {}
  }

  /* ---------- Foto de perfil por defecto ---------- */
  function applyDefaultAvatar() {
    try {
      var img = $('profileAvatarImg');
      var has = !!(appState && appState.profile && appState.profile.avatarDataUrl);
      if (img && !has && img.getAttribute('src') !== DEFAULT_AVATAR) img.src = DEFAULT_AVATAR;
    } catch (e) {}
  }

  function init() {
    try {
      placePill();
      var n = $('bottomNav');
      if (n && 'MutationObserver' in window) {
        new MutationObserver(placePill).observe(n, { attributes: true, attributeFilter: ['class'], subtree: true });
      }
      if (n && 'ResizeObserver' in window) new ResizeObserver(placePill).observe(n);
      window.addEventListener('resize', placePill);
      window.addEventListener('orientationchange', function () { setTimeout(placePill, 250); });
      window.addEventListener('load', placePill);
      setTimeout(placePill, 300);
      setTimeout(placePill, 1200);
      setInterval(placePill, 1000);   // red de seguridad
    } catch (e) {}

    try {
      var orig = window.renderProfileCustomization;
      if (typeof orig === 'function') {
        window.renderProfileCustomization = function () {
          var r = orig.apply(this, arguments);
          applyDefaultAvatar();
          return r;
        };
      }
      applyDefaultAvatar();
    } catch (e) {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

/* ONE iOS: puente con la ventana de YouTube de la app (se usa desde el selector de fuentes de la lupa) */
(function () {
  'use strict';

  // Interruptor: poné false y volvé a compilar para volver al buscador viejo de ONE.
  var YT_SEARCH_WEB = true;

  function bridge() {
    try { return window.webkit.messageHandlers.oneYtSearch; } catch (e) { return null; }
  }

  // La app nativa llama a esto cuando la persona toca un video en la ventana de YouTube
  window.__oneYtPicked = function (id, title) {
    try {
      if (typeof toggleRoomMusicSearch === 'function') toggleRoomMusicSearch(false);
      if (typeof playYouTubeTrack === 'function') playYouTubeTrack(id, title || 'YouTube', '');
    } catch (e) {}
  };

  // Abre la ventana de YouTube de la app (con la búsqueda ya escrita). Devuelve false si no hay puente.
  window.__oneOpenYtSheet = function (q) {
    var b = bridge();
    if (!YT_SEARCH_WEB || !b) return false;
    try { b.postMessage({ action: 'open', q: q || '' }); return true; } catch (e) { return false; }
  };
})();

/* ONE iOS: en Mi Perfil, engranaje moderno de Configuración (Centro de cuentas, versión y créditos) en lugar de Avisos y + Sala */
(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }

  var ICON_GEAR =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>' +
    '<circle cx="12" cy="12" r="3"/></svg>';
  var ICON_BACK =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';
  var ICON_INFO =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2.5" width="14" height="19" rx="3.5"/><path d="M11 18.5h2"/></svg>';

  try {
    var st = document.createElement('style');
    st.textContent = `
    body.one-on-profile .top-actions > :not(#oneGearBtn) { display: none !important; }
    #oneGearBtn {
      display: none; width: 40px; height: 40px; padding: 0; border-radius: 50%;
      align-items: center; justify-content: center; color: #F5F5FA;
      background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.16);
      -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
      box-shadow: 0 0 0 1px rgba(0,229,255,0.10), 0 6px 18px rgba(0,0,0,0.35);
      transition: transform .18s ease, color .2s ease, border-color .2s ease;
    }
    body.one-on-profile #oneGearBtn { display: inline-flex; }
    #oneGearBtn svg { transition: transform .45s cubic-bezier(.2,.8,.2,1); }
    #oneGearBtn:active { transform: scale(0.92); color: #00E5FF; border-color: rgba(0,229,255,0.55); }
    #oneGearBtn:active svg { transform: rotate(60deg); }

    #oneSettings {
      position: fixed; inset: 0; z-index: 80000; display: none; flex-direction: column;
      background: radial-gradient(120% 60% at 50% 0%, rgba(124,77,255,0.16), rgba(5,5,8,0) 60%), #050508;
      color: #F5F5FA;
      padding: calc(env(safe-area-inset-top, 0px) + 14px) 18px calc(env(safe-area-inset-bottom, 0px) + 24px);
      overflow-y: auto; -webkit-overflow-scrolling: touch;
    }
    #oneSettings.open { display: flex; animation: osIn .22s ease-out; }
    @keyframes osIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }

    #oneSettings .os-bar { display: flex; align-items: center; gap: 12px; margin-bottom: 24px; }
    #oneSettings .os-back {
      width: 40px; height: 40px; padding: 0; border-radius: 50%; color: #FFF;
      display: inline-flex; align-items: center; justify-content: center;
      border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.07);
    }
    #oneSettings .os-back:active { transform: scale(0.92); }
    #oneSettings .os-title { font-size: 1.3rem; font-weight: 900; display: flex; align-items: center; gap: 9px; }
    #oneSettings .os-title svg { color: #00E5FF; }

    #oneSettings .os-section {
      font-size: 0.68rem; font-weight: 800; letter-spacing: 1.6px; text-transform: uppercase;
      color: rgba(245,245,250,0.5); margin: 4px 6px 8px;
    }
    #oneSettings .os-card {
      background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.10);
      border-radius: 20px; padding: 6px 16px; margin-bottom: 20px;
    }
    #oneSettings .os-row {
      display: flex; justify-content: space-between; align-items: center; gap: 12px;
      padding: 14px 0; border-bottom: 1px solid rgba(255,255,255,0.08);
    }
    #oneSettings .os-row:last-child { border-bottom: none; }
    #oneSettings .os-row-left { display: flex; align-items: center; gap: 12px; }
    #oneSettings .os-row-left svg { color: #00E5FF; flex: none; }
    #oneSettings .os-label { font-size: 0.92rem; font-weight: 700; }
    #oneSettings .os-value { font-size: 0.92rem; font-weight: 800; color: rgba(245,245,250,0.75); text-align: right; }
    #oneSettings .os-credit { padding: 14px 0; font-size: 0.9rem; line-height: 1.5; color: rgba(245,245,250,0.85); }
    #oneSettings .os-credit b { color: #00E5FF; }

    #oneSettings .os-account { display: flex; align-items: center; gap: 12px; padding: 12px 0; }
    #oneSettings .os-account-logo {
      width: 40px; height: 40px; border-radius: 50%; flex: none; background: #FFF;
      display: flex; align-items: center; justify-content: center;
    }
    #oneSettings .os-account-text { flex: 1; min-width: 0; }
    #oneSettings .os-account-name { font-weight: 800; font-size: 0.92rem; }
    #oneSettings .os-account-mail {
      font-size: 0.76rem; color: rgba(245,245,250,0.6);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    #oneSettings .os-account-btn {
      flex: none; font-size: 0.78rem; font-weight: 800; padding: 8px 14px; border-radius: 999px; color: #FFF;
      border: 1px solid rgba(0,229,255,0.5); background: rgba(0,229,255,0.12);
    }
    #oneSettings .os-account-btn.danger { border-color: rgba(255,82,82,0.55); background: rgba(255,82,82,0.12); color: #FF8A8A; }
    #oneSettings .os-account-btn:active { transform: scale(0.95); }
    #oneSettings .os-account-btn:disabled { opacity: .5; }
    `;
    document.head.appendChild(st);
  } catch (e) {}

  function versionText() {
    var i = window.OneAppInfo || {};
    var v = i.version || '1.0';
    return i.build ? (v + ' (' + i.build + ')') : v;
  }

  var panel = null;

  function build() {
    if (panel) return panel;
    panel = document.createElement('div');
    panel.id = 'oneSettings';
    panel.innerHTML =
      '<div class="os-bar">' +
        '<button type="button" class="os-back" id="osBack" aria-label="Volver">' + ICON_BACK + '</button>' +
        '<div class="os-title">' + ICON_GEAR + '<span>Configuración</span></div>' +
      '</div>' +
      '<div class="os-section">Centro de cuentas</div>' +
      '<div class="os-card" id="osAccountSlot"></div>' +
      '<div class="os-section">Aplicación</div>' +
      '<div class="os-card">' +
        '<div class="os-row">' +
          '<span class="os-row-left">' + ICON_INFO + '<span class="os-label">Versión de la app</span></span>' +
          '<span class="os-value" id="osVersion"></span>' +
        '</div>' +
      '</div>' +
      '<div class="os-card">' +
        '<div class="os-credit">Créditos<br>ONE fue desarrollada por <b>Alcaraz</b>.</div>' +
      '</div>';
    document.body.appendChild(panel);
    $('osBack').addEventListener('click', closePanel);
    try { if (window.__oneMountGoogleCard) window.__oneMountGoogleCard($('osAccountSlot')); } catch (e) {}
    return panel;
  }

  function openPanel() {
    build();
    $('osVersion').textContent = versionText();
    panel.classList.add('open');
  }
  function closePanel() { if (panel) panel.classList.remove('open'); }
  window.addEventListener('one-google-changed', function () {
    if (!window.OneGoogle) return;
    window.OneGoogle.status().then(function (st) { if (!(st && st.signedIn)) closePanel(); }).catch(function () {});
  });

  function addGear() {
    var actions = document.querySelector('.top-actions');
    if (!actions || $('oneGearBtn')) return;
    var b = document.createElement('button');
    b.id = 'oneGearBtn';
    b.type = 'button';
    b.setAttribute('aria-label', 'Configuración');
    b.innerHTML = ICON_GEAR;
    b.addEventListener('click', openPanel);
    actions.appendChild(b);
  }

  function sync() {
    try {
      var p = $('nav-profile');
      document.body.classList.toggle('one-on-profile', !!(p && p.classList.contains('active')));
    } catch (e) {}
  }

  function init() {
    try {
      addGear();
      sync();
      var nav = $('bottomNav');
      if (nav && 'MutationObserver' in window) {
        new MutationObserver(sync).observe(nav, { attributes: true, attributeFilter: ['class'], subtree: true });
      }
      setInterval(sync, 1000);   // red de seguridad
    } catch (e) {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();


/* ONE iOS: NÚCLEO SPOTIFY (un solo reproductor Web Playback SDK compartido por la sala) */
(function () {
  'use strict';
  var core = window.OneSpotifyCore = { player: null, deviceId: null, ready: false, state: null };
  var listeners = [], sdkP = null, ensuring = null;

  function emit(ev, d) { listeners.slice().forEach(function (f) { try { f(ev, d); } catch (e) {} }); }
  function log(m) { emit('log', m); }
  core.on = function (f) { listeners.push(f); };

  core.api = function (path, opts) {
    return window.OneSpotify.getToken().then(function (r) {
      opts = opts || {};
      opts.headers = Object.assign({ 'Authorization': 'Bearer ' + r.accessToken }, opts.headers || {});
      return fetch('https://api.spotify.com' + path, opts);
    });
  };

  core.loadSDK = function () {
    if (sdkP) return sdkP;
    sdkP = new Promise(function (res, rej) {
      if (window.Spotify && window.Spotify.Player) { res(); return; }
      window.onSpotifyWebPlaybackSDKReady = function () { log('SDK cargado.'); res(); };
      var sc = document.createElement('script');
      sc.src = 'https://sdk.scdn.co/spotify-player.js';
      sc.onerror = function () { sdkP = null; rej(new Error('No se pudo descargar el SDK de Spotify')); };
      document.head.appendChild(sc);
      setTimeout(function () {
        if (!(window.Spotify && window.Spotify.Player)) { sdkP = null; rej(new Error('El SDK tardó demasiado en cargar')); }
      }, 15000);
    });
    return sdkP;
  };

  core.activate = function () { try { if (core.player) core.player.activateElement(); } catch (e) {} };

  core.ensure = function () {
    if (core.ready && core.deviceId) return Promise.resolve(core.deviceId);
    if (ensuring) return ensuring;
    ensuring = core.loadSDK().then(function () {
      return new Promise(function (res, rej) {
        var done = false;
        function ok(id) { if (!done) { done = true; res(id); } }
        function bad(e) { if (!done) { done = true; rej(e); } }
        if (core.player) { try { core.player.disconnect(); } catch (e) {} }
        var p = core.player = new window.Spotify.Player({
          name: 'ONE (iPhone)',
          getOAuthToken: function (cb) {
            window.OneSpotify.getToken().then(function (r) { cb(r.accessToken); })
              .catch(function (e) { log('getToken: ' + (e && e.message || e)); });
          },
          volume: 0.8
        });
        p.addListener('ready', function (d) {
          core.deviceId = d.device_id; core.ready = true;
          log('READY  device_id=' + d.device_id.slice(0, 8) + '…');
          emit('ready', d); ok(d.device_id);
        });
        p.addListener('not_ready', function () { core.ready = false; log('not_ready'); emit('not_ready'); });
        ['initialization_error', 'authentication_error', 'account_error', 'playback_error'].forEach(function (ev) {
          p.addListener(ev, function (e) {
            var m = (e && e.message) || '';
            emit('error', { kind: ev.replace('_error', ''), message: m });
            bad(new Error(ev.replace('_error', '') + ': ' + m));
          });
        });
        p.addListener('autoplay_failed', function () { log('autoplay_failed: tocá Reproducir otra vez.'); emit('autoplay_failed'); });
        p.addListener('player_state_changed', function (st) { core.state = st; emit('state', st); });
        core.activate();
        p.connect().then(function (okc) {
          log('connect() → ' + okc);
          if (!okc) bad(new Error('No se pudo conectar el reproductor'));
        });
        setTimeout(function () { bad(new Error('El reproductor tardó demasiado en arrancar (¿sin DRM en este WebView?)')); }, 20000);
      });
    }).then(function (id) { ensuring = null; return id; }, function (e) { ensuring = null; throw e; });
    return ensuring;
  };

  core.play = function (uri) {
    var body = /:track:/.test(uri) ? { uris: [uri] } : { context_uri: uri };
    function go() {
      return core.api('/v1/me/player/play?device_id=' + encodeURIComponent(core.deviceId), {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
    }
    return go().then(function (r) {
      if (r.status === 404) return new Promise(function (x) { setTimeout(x, 800); }).then(go);
      return r;
    }).then(function (r) {
      if (r.ok || r.status === 204) return true;
      return r.text().then(function (t) {
        var m = ''; try { m = JSON.parse(t).error.message; } catch (e) { m = (t || '').slice(0, 120); }
        throw new Error('Spotify ' + r.status + ': ' + m);
      });
    });
  };

  core.toggle = function () { if (core.player) return core.player.togglePlay(); };
  core.pause = function () { try { if (core.player) core.player.pause(); } catch (e) {} };
  core.seek = function (ms) { try { if (core.player) core.player.seek(ms); } catch (e) {} };
  core.disconnect = function () {
    try { if (core.player) core.player.disconnect(); } catch (e) {}
    core.player = null; core.deviceId = null; core.ready = false; core.state = null;
  };
})();


/* ONE iOS: SPOTIFY EN LA SALA (como YouTube): selector de fuente, búsqueda, reproductor y controles */
(function () {
  'use strict';
  var core = window.OneSpotifyCore;
  var source = null;   // ninguna elegida: el panel muestra solo los selectores
  var active = false, switching = false, results = [], origPlaceholder = null;

  function $(id) { return document.getElementById(id); }
  function toast(m) { try { showToast(m); } catch (e) {} }
  function esc(x) { try { return escapeHtml(x == null ? '' : x); } catch (e) { return String(x); } }
  function fmt(ms) { ms = Math.max(0, ms | 0); var t = Math.floor(ms / 1000); return Math.floor(t / 60) + ':' + ('0' + (t % 60)).slice(-2); }

  try {
    var st = document.createElement('style');
    st.textContent = `
    #roomSearchPopover:not(.one-sp) .yt-search-row, #roomSearchPopover:not(.one-sp) #ytResultsList { display: none !important; }
    #oneSrcList { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    #oneSrcList .src-row { display: flex; align-items: center; gap: 8px; padding: 8px; border-radius: 14px; text-align: left; width: 100%; min-width: 0;
      color: #F4F6FF; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); }
    #oneSrcList .src-row:active { transform: scale(0.98); }
    #oneSrcList .src-ico { width: 28px; height: 28px; border-radius: 9px; flex: none; display: flex; align-items: center; justify-content: center; }
    #oneSrcList .src-txt { flex: 1; min-width: 0; }
    #oneSrcList .src-name { font-weight: 800; font-size: 0.78rem; }
    #oneSrcList .src-sub { font-size: 0.6rem; color: rgba(245,245,250,0.6); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #oneSrcList .src-dot { display: none; }
    #oneSrcList .src-row.on { border-color: var(--c); background: color-mix(in srgb, var(--c) 18%, transparent); box-shadow: 0 0 0 1px var(--c) inset; }
    #oneCrCard { position: absolute; inset: 0; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 14px; text-align: center;
      background: radial-gradient(90% 90% at 50% 0%, rgba(244,117,33,0.30), rgba(5,5,8,0.96)); z-index: 2; }
    #oneCrCard.show { display: flex; }
    #oneCrCard .cc-tag { font-size: 0.62rem; font-weight: 800; letter-spacing: 1.4px; color: #F47521; }
    #oneCrCard .cc-title { font-weight: 800; font-size: 0.9rem; max-width: 92%; }
    #oneCrCard .cc-sub { font-size: 0.7rem; color: rgba(245,245,250,0.65); }
    #oneSpotCard { position: absolute; inset: 0; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
      padding: 14px; text-align: center; background: radial-gradient(90% 90% at 50% 0%, rgba(29,185,84,0.28), rgba(5,5,8,0.96)); z-index: 2; }
    #oneSpotCard.show { display: flex; }
    #oneSpotCard img { width: min(46%, 150px); aspect-ratio: 1; object-fit: cover; border-radius: 14px; background: rgba(255,255,255,0.08);
      box-shadow: 0 10px 30px rgba(0,0,0,0.5); }
    #oneSpotCard .sc-title { font-weight: 800; font-size: 0.9rem; max-width: 92%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #oneSpotCard .sc-artist { font-size: 0.74rem; color: rgba(245,245,250,0.65); max-width: 92%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #oneSpotCard .sc-tag { font-size: 0.62rem; font-weight: 800; letter-spacing: 1.4px; color: #1DB954; }
    .one-sp-res img { width: 38px; height: 38px; border-radius: 8px; object-fit: cover; flex: none; background: rgba(255,255,255,0.08); }
    `;
    document.head.appendChild(st);
  } catch (e) {}

  /* ---------- selector de fuentes dentro del buscador (una fila por fuente; para sumar otra, agregala a SOURCES) ---------- */
  var ICON_YT = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="4" fill="#FF2A85"/><path d="M10 9l5 3-5 3z" fill="#fff"/></svg>';
  var ICON_SP = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#1DB954"/><path d="M6.5 9.3c3.6-1 7.6-.7 10.9 1M7 12.6c3-.8 6.2-.5 8.9.9M7.6 15.6c2.4-.6 4.8-.4 6.9.7" stroke="#04130A" stroke-width="1.7" stroke-linecap="round" fill="none"/></svg>';
  var ICON_CR = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#F47521"/><path d="M16.2 9.2a5 5 0 1 0 0 5.6" stroke="#fff" stroke-width="2.2" stroke-linecap="round" fill="none"/><circle cx="14" cy="12" r="1.7" fill="#fff"/></svg>';
  var SOURCES = [
    { id: 'yt', name: 'YouTube', sub: 'Videos y música', color: '#FF2A85', icon: ICON_YT, placeholder: null },
    { id: 'spotify', name: 'Spotify', sub: 'Premium', color: '#1DB954', icon: ICON_SP, placeholder: 'Buscar en Spotify o pegar enlace...' },
    { id: 'cr', name: 'Crunchyroll', sub: 'Con tu cuenta', color: '#F47521', icon: ICON_CR, placeholder: 'Buscar anime o pegar enlace de Crunchyroll...' }
  ];

  function hasYtBridge() {
    try { return !!window.webkit.messageHandlers.oneYtSearch; } catch (e) { return false; }
  }

  function applySourceUI() {
    var list = $('oneSrcList');
    if (list) {
      Array.prototype.forEach.call(list.querySelectorAll('.src-row'), function (row) {
        row.classList.toggle('on', row.getAttribute('data-src') === source);
      });
    }
    // el buscador solo se ve con Spotify (o con YouTube cuando se usa fuera de la app)
    var pop = $('roomSearchPopover');
    if (pop) pop.classList.toggle('one-sp', source === 'spotify' || (source === 'yt' && !hasYtBridge()));
    var inp = $('ytSearchInput');
    if (inp) {
      if (origPlaceholder === null) origPlaceholder = inp.placeholder;
      var cur = SOURCES.filter(function (x) { return x.id === source; })[0];
      inp.placeholder = (cur && cur.placeholder) || origPlaceholder;
    }
  }

  function refreshSpotifySub() {
    var el = document.querySelector('#oneSrcList .src-row[data-src="spotify"] .src-sub');
    if (!el) return;
    ensureSignedIn(false).then(function (ok) {
      el.textContent = ok ? 'Conectado' : 'Premium · conectar';
    });
  }

  function setSource(v) {
    source = v;
    applySourceUI();
    var list = $('ytResultsList');
    if (v === 'spotify') {
      if (list) list.innerHTML = '';
      ensureSignedIn(false).then(function (ok) { if (ok) core.ensure().catch(function () {}); });
      hintSpotify();
    } else if (v === 'yt') {
      try { renderYouTubeResults(MUSIC_CATALOG); } catch (e) {}   // solo se ve fuera de la app
    } else if (list) {
      list.innerHTML = '';
    }
    refreshSpotifySub();
  }

  /* cada vez que se abre o se cierra la lupa, vuelve a quedar solo con los selectores */
  var wasOpen = false;
  function watchOpen() {
    var pop = $('roomSearchPopover'); if (!pop) return;
    var o = pop.classList.contains('open');
    if (o !== wasOpen) { wasOpen = o; setSource(null); }
  }

  function injectToggle() {
    var pop = $('roomSearchPopover');
    if (!pop || $('oneSrcList')) return;
    var box = document.createElement('div');
    box.id = 'oneSrcList';
    box.innerHTML = SOURCES.map(function (x) {
      return '<button type="button" class="src-row" data-src="' + x.id + '" style="--c:' + x.color + '">' +
        '<span class="src-ico" style="background:' + x.color + '22">' + x.icon + '</span>' +
        '<span class="src-txt"><span class="src-name" style="display:block">' + x.name + '</span><span class="src-sub" style="display:block">' + x.sub + '</span></span>' +
        '<span class="src-dot"></span></button>';
    }).join('');
    pop.insertBefore(box, pop.firstChild);
    Array.prototype.forEach.call(box.querySelectorAll('.src-row'), function (row) {
      row.addEventListener('click', function () {
        var id = row.getAttribute('data-src');
        if (id === 'yt') {
          // directo a YouTube: se elige el video y vuelve a la sala
          if (window.__oneOpenYtSheet && window.__oneOpenYtSheet('')) { try { toggleRoomMusicSearch(false); } catch (e) {} }
          else setSource('yt');
        } else if (id === 'cr') {
          crOpen('', null);   // directo a Crunchyroll: elegís anime y episodio y carga en la sala
        } else {
          setSource(id);      // Spotify: aparece su buscador
        }
      });
    });
    applySourceUI();
    refreshSpotifySub();
  }

  /* ---------- Crunchyroll: se elige el anime en una ventana y el episodio carga en la pantalla de la sala ---------- */
  var crActive = false, crSwitching = false, crUrl = null, crSent = '', crTimer = null;

  function post(msg) {
    try { window.webkit.messageHandlers.oneBrowser.postMessage(msg); return true; }
    catch (e) { toast('Esto solo funciona en la app de iPhone'); return false; }
  }
  function parseCR(q) {
    var m = (q || '').match(/https?:\/\/(?:www\.)?crunchyroll\.com\/[^\s]*/i);
    return m ? m[0] : null;
  }
  function isCrWatch(u) { return /crunchyroll\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?watch\/[A-Za-z0-9]+/i.test(u || ''); }

  /* buscar / elegir: abre la ventana de Crunchyroll; al tocar un episodio se cierra sola y vuelve */
  function crOpen(q, link) {
    try { toggleRoomMusicSearch(false); } catch (e) {}
    if (link && isCrWatch(link)) { crPlay(link, ''); return; }
    var url = link || (q ? 'https://www.crunchyroll.com/search?q=' + encodeURIComponent(q) : 'https://www.crunchyroll.com/');
    post({ action: 'pick', url: url, title: 'Elegí un anime' });
  }
  window.__oneOpenCR = function () { crOpen('', null); };

  /* el episodio elegido: lo avisa la app nativa */
  window.__oneCrPicked = function (url, title) { crPlay(url, title); };

  function crCard() {
    var c = $('oneCrCard');
    if (c) return c;
    var box = $('ytStageBox'); if (!box) return null;
    if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
    c = document.createElement('div');
    c.id = 'oneCrCard';
    c.innerHTML = '<span class="cc-tag">CRUNCHYROLL</span><div class="cc-title" id="ccTitle"></div><div class="cc-sub">Cargando con tu cuenta...</div>';
    box.appendChild(c);
    return c;
  }

  function crPlay(url, title) {
    crSwitching = true;
    try { stopAllMedia(); } catch (e) {}
    crSwitching = false;

    var frame = $('ytPlayerFrame'), ph = $('ytPlaceholder');
    if (frame) { frame.src = ''; frame.style.display = 'none'; }
    if (ph) ph.style.display = 'none';

    var name = (title || '').trim() || 'Crunchyroll';
    var c = crCard();
    if (c) { c.classList.add('show'); $('ccTitle').textContent = name; }

    crActive = true;
    crUrl = url;
    crSent = '';
    appState.activeYouTubeId = 'CRUNCHYROLL';
    appState.isPlaying = true;
    try {
      setTextIfExists('roomTrackTitle', name);
      setTextIfExists('roomTrackArtist', 'Crunchyroll');
      setTextIfExists('miniTitle', name);
      setTextIfExists('miniSub', 'Crunchyroll');
      if (appState.activeRoom) appendRoomChat('Reproductor', name + ' (Crunchyroll)');
      updatePlayButtons();
      document.documentElement.style.setProperty('--engine-c1', '#F47521');
      document.documentElement.style.setProperty('--engine-c2', '#00E5FF');
      engineDispatch('MEDIA_SIGNAL', { primary: '#F47521', secondary: '#00E5FF' });
      triggerVisualScreenFx('🎬', 1.0);
    } catch (e) {}
    crSync(true);
    if (!crTimer) crTimer = setInterval(function () { crSync(false); }, 250);
  }

  /* coloca la pantalla nativa justo sobre el recuadro del reproductor; la oculta si la sala está minimizada o la lupa abierta */
  function crSync(first) {
    if (!crActive) return;
    var box = $('ytStageBox'), room = $('roomOverlay');
    if (!box) return;
    var r = box.getBoundingClientRect();
    var visible = !!(room && room.classList.contains('active')) && !appState.musicSearchOpen && r.width > 1 && r.height > 1;
    var key = [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), visible ? 1 : 0, crUrl].join('|');
    if (!first && key === crSent) return;
    crSent = key;
    var msg = { action: 'stage', x: r.left, y: r.top, w: r.width, h: r.height, hidden: !visible, url: crUrl };
    try { window.webkit.messageHandlers.oneBrowser.postMessage(msg); } catch (e) {}
  }

  function crStop() {
    if (!crActive) return;
    crActive = false; crUrl = null; crSent = '';
    if (crTimer) { clearInterval(crTimer); crTimer = null; }
    try { window.webkit.messageHandlers.oneBrowser.postMessage({ action: 'stageClose' }); } catch (e) {}
    var c = $('oneCrCard'); if (c) c.classList.remove('show');
  }

  function showCrHint() {
    var list = $('ytResultsList'); if (!list) return;
    list.innerHTML =
      '<div class="yt-result-item"><div style="min-width:0;flex:1;"><div style="font-weight:700;">Crunchyroll con tu cuenta</div>' +
      '<div style="font-size:0.66rem;color:var(--text-muted);">Escribí un anime, o tocá Elegir. Al tocar un episodio vuelve y carga acá.</div></div>' +
      '<button type="button" class="btn-primary" style="padding:5px 10px;font-size:0.68rem;background:#F47521;color:#1a0a00;border-color:#F47521;" onclick="__oneOpenCR()">Elegir</button></div>';
  }

  /* ---------- estado de la cuenta ---------- */
  function ensureSignedIn(prompt) {
    if (!window.OneSpotify) return Promise.resolve(false);
    return window.OneSpotify.status().then(function (s) {
      if (!s.configured) { if (prompt) toast('Falta el Client ID de Spotify en SpotifyAuth.swift'); return false; }
      if (!s.signedIn) { if (prompt) showConnect(); return false; }
      if (s.product && s.product !== 'premium') { if (prompt) toast('Spotify necesita una cuenta Premium'); return false; }
      return true;
    }).catch(function () { return false; });
  }

  function showConnect() {
    var list = $('ytResultsList'); if (!list) return;
    list.innerHTML =
      '<div class="yt-result-item"><div style="min-width:0;flex:1;"><div style="font-weight:700;">Conectá tu Spotify Premium</div>' +
      '<div style="font-size:0.66rem;color:var(--text-muted);">Para escuchar canciones completas en la sala.</div></div>' +
      '<button type="button" class="btn-primary" style="padding:5px 10px;font-size:0.68rem;" onclick="__oneSpotConnect()">Conectar</button></div>';
  }
  function hintSpotify() {
    ensureSignedIn(false).then(function (ok) { if (!ok) showConnect(); });
  }
  window.__oneSpotConnect = function () {
    window.OneSpotify.signIn().then(function (s) {
      if (s && s.product && s.product !== 'premium') { toast('Spotify necesita una cuenta Premium'); return; }
      toast('Spotify conectado');
      refreshSpotifySub();
      var list = $('ytResultsList'); if (list) list.innerHTML = '';
      core.ensure().catch(function () {});
    }).catch(function (e) {
      var m = String((e && e.message) || e);
      if (!/error 1|cancel/i.test(m)) toast('Spotify: ' + m);
    });
  };

  /* ---------- búsqueda ---------- */
  function parseSpotify(q) {
    var m = (q || '').match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(track|album|playlist)\/([A-Za-z0-9]+)/);
    if (m) return 'spotify:' + m[1] + ':' + m[2];
    m = (q || '').match(/^spotify:(track|album|playlist):([A-Za-z0-9]+)$/);
    return m ? m[0] : null;
  }

  function spotifySearch(q, linkUri) {
    core.activate();
    if (linkUri) {
      toggleRoomMusicSearch(false);
      playSpotify({ uri: linkUri, title: 'Spotify', artist: '', img: '' });
      return;
    }
    if (!q) { hintSpotify(); return; }
    ensureSignedIn(true).then(function (ok) {
      if (!ok) return;
      toast('Buscando en Spotify...');
      core.api('/v1/search?type=track&limit=10&q=' + encodeURIComponent(q)).then(function (r) {
        return r.json().then(function (j) {
          if (!r.ok) throw new Error((j && j.error && j.error.message) || ('HTTP ' + r.status));
          return j;
        });
      }).then(function (j) {
        var items = (j.tracks && j.tracks.items) || [];
        results = items.map(function (t) {
          return {
            uri: t.uri, title: t.name,
            artist: (t.artists || []).map(function (a) { return a.name; }).join(', '),
            img: (t.album && t.album.images && (t.album.images[2] || t.album.images[0]) || {}).url || ''
          };
        });
        renderResults();
      }).catch(function (e) { toast('Spotify: ' + (e && e.message || e)); });
    });
  }

  function renderResults() {
    var list = $('ytResultsList'); if (!list) return;
    if (!results.length) { list.innerHTML = '<div class="yt-result-item"><div style="color:var(--text-muted);">Sin resultados en Spotify</div></div>'; return; }
    list.innerHTML = results.map(function (r, i) {
      return '<div class="yt-result-item one-sp-res" onclick="__oneSpotPick(' + i + ')">' +
        (r.img ? '<img src="' + esc(r.img) + '" alt="">' : '') +
        '<div style="min-width:0;flex:1;"><div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + esc(r.title) + '</div>' +
        '<div style="font-size:0.66rem;color:var(--text-muted);">' + esc(r.artist) + ' · Spotify</div></div>' +
        '<button type="button" class="btn-primary" style="padding:5px 10px;font-size:0.68rem;background:#1DB954;color:#04130A;border-color:#1DB954;">Play</button></div>';
    }).join('');
  }
  window.__oneSpotPick = function (i) {
    var it = results[i]; if (!it) return;
    core.activate();
    toggleRoomMusicSearch(false);
    playSpotify(it);
  };

  /* ---------- tarjeta en la pantalla de la sala ---------- */
  function card() {
    var c = $('oneSpotCard');
    if (c) return c;
    var box = $('ytStageBox'); if (!box) return null;
    if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
    c = document.createElement('div');
    c.id = 'oneSpotCard';
    c.innerHTML = '<span class="sc-tag">SPOTIFY</span><img id="scImg" alt=""><div class="sc-title" id="scTitle"></div><div class="sc-artist" id="scArtist"></div>';
    box.appendChild(c);
    return c;
  }
  function setCard(title, artist, img) {
    var c = card(); if (!c) return;
    c.classList.add('show');
    $('scTitle').textContent = title || 'Spotify';
    $('scArtist').textContent = artist || '';
    var im = $('scImg');
    if (img) { im.src = img; im.style.display = ''; } else { im.removeAttribute('src'); im.style.display = 'none'; }
    try {
      setTextIfExists('roomTrackTitle', title || 'Spotify');
      setTextIfExists('roomTrackArtist', artist || '');
      setTextIfExists('miniTitle', title || 'Spotify');
    } catch (e) {}
  }
  function hideCard() { var c = $('oneSpotCard'); if (c) c.classList.remove('show'); }

  function progress(pos, dur) {
    var cur = $('timeCurrent'), tot = $('timeTotal'), bar = $('mediaSeekBar');
    if (cur) cur.textContent = fmt(pos);
    if (tot) tot.textContent = fmt(dur);
    if (bar && dur) bar.value = String(Math.min(100, (pos / dur) * 100));
  }

  /* ---------- reproducir ---------- */
  function playSpotify(item) {
    ensureSignedIn(true).then(function (ok) {
      if (!ok) return;
      switching = true;
      try { stopAllMedia(); } catch (e) {}
      switching = false;

      var frame = $('ytPlayerFrame'), ph = $('ytPlaceholder');
      if (frame) { frame.src = ''; frame.style.display = 'none'; }
      if (ph) ph.style.display = 'none';

      active = true;
      appState.activeYouTubeId = 'SPOTIFY';
      appState.isPlaying = true;
      setCard(item.title, item.artist, item.img);
      try {
        setTextIfExists('miniSub', appState.activeRoom && appState.activeRoom.mode === 'CINEMA' ? 'Cine' : 'Música');
        if (appState.activeRoom && item.title && item.title !== 'Spotify') appendRoomChat('Reproductor', item.title + ' (Spotify)');
        updatePlayButtons();
        document.documentElement.style.setProperty('--engine-c1', '#1DB954');
        document.documentElement.style.setProperty('--engine-c2', '#00E5FF');
        engineDispatch('MEDIA_SIGNAL', { primary: '#1DB954', secondary: '#00E5FF' });
        engineDispatch('IMPACT_FX', { type: 'BOTH', fromNode: '1', label: '🎶', intensity: 1.1 });
        triggerVisualScreenFx('🎶', 1.05);
        startYouTubeEngineBeat();
      } catch (e) {}

      core.ensure().then(function () { return core.play(item.uri); }).catch(function (e) {
        toast('Spotify: ' + (e && e.message || e));
        active = false; hideCard();
        try { resetYouTubePlayer(); } catch (x) {}
      });
    });
  }

  /* ---------- estado del reproductor → interfaz de la sala ---------- */
  core.on(function (ev, s) {
    if (ev !== 'state' || !active || !s) return;
    var t = s.track_window && s.track_window.current_track;
    if (t) {
      setCard(t.name, (t.artists || []).map(function (a) { return a.name; }).join(', '),
        t.album && t.album.images && t.album.images[0] && t.album.images[0].url);
    }
    var playing = !s.paused;
    if (appState.isPlaying !== playing) {
      appState.isPlaying = playing;
      try { updatePlayButtons(); playing ? startYouTubeEngineBeat() : stopYouTubeEngineBeat(); } catch (e) {}
    }
    progress(s.position, s.duration);
  });
  setInterval(function () {
    if (!active || !appState.isPlaying || !core.player) return;
    try { core.player.getCurrentState().then(function (s) { if (s) progress(s.position, s.duration); }); } catch (e) {}
  }, 1000);

  /* ---------- enganches con las funciones de app.js ---------- */
  function wrap(name, fn) {
    var orig = window[name];
    if (typeof orig !== 'function') return;
    window[name] = function () { return fn(orig, this, arguments); };
  }

  wrap('searchYouTubeMusic', function (orig, ctx, args) {
    var inp = $('ytSearchInput');
    var q = (inp && inp.value || '').trim();
    var crLink = parseCR(q);
    if (crLink || source === 'cr') { crOpen(q, crLink); return; }
    // YouTube: la búsqueda se hace en la ventana de YouTube de la app (si pegaron un enlace, sigue el camino de siempre)
    if (source === 'yt' && !/youtu\.?be|youtube\.com/i.test(q) && window.__oneOpenYtSheet && window.__oneOpenYtSheet(q)) {
      try { toggleRoomMusicSearch(false); } catch (e) {}
      return;
    }
    var link = parseSpotify(q);
    if (link || source === 'spotify') { spotifySearch(q, link); return; }
    return orig.apply(ctx, args);
  });

  wrap('togglePlayPause', function (orig, ctx, args) {
    if (crActive && appState.activeYouTubeId === 'CRUNCHYROLL') {
      toast('Usá los controles del reproductor de Crunchyroll');
      return;
    }
    if (active && appState.activeYouTubeId === 'SPOTIFY') {
      core.toggle();
      appState.isPlaying = !appState.isPlaying;
      try { updatePlayButtons(); appState.isPlaying ? startYouTubeEngineBeat() : stopYouTubeEngineBeat(); } catch (e) {}
      return;
    }
    return orig.apply(ctx, args);
  });

  wrap('seekMedia', function (orig, ctx, args) {
    if (crActive) return;
    if (active && core.state && core.state.duration) {
      core.seek((Number(args[0]) / 100) * core.state.duration);
      return;
    }
    return orig.apply(ctx, args);
  });

  wrap('stopAllMedia', function (orig, ctx, args) {
    var r = orig.apply(ctx, args);
    if (active && !switching) { core.pause(); active = false; hideCard(); }
    if (crActive && !crSwitching) crStop();
    return r;
  });

  wrap('resetYouTubePlayer', function (orig, ctx, args) {
    var r = orig.apply(ctx, args);
    if (active && !switching) { core.pause(); active = false; hideCard(); }
    if (crActive && !crSwitching) crStop();
    return r;
  });

  /* el buscador de la sala se crea al iniciar la app: esperar a que exista */
  setInterval(injectToggle, 700);
  setInterval(watchOpen, 200);
})();
