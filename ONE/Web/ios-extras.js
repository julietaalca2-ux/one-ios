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
        return res;
      };
    });

    // Pausa / play reales (barra mini y sala)
    var origToggle = window.togglePlayPause;
    if (typeof origToggle === 'function') {
      window.togglePlayPause = function () {
        var isYt = !!appState.activeYouTubeId;
        var res = origToggle.apply(this, arguments);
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
