/* ONE iOS 路 Firebase: mensajes directos + salas sincronizadas.
   Se carga DESPU脡S de app.js e ios-extras.js y envuelve sus funciones (no las reemplaza). */
(function () {
  'use strict';
  if (!window.OneSocial) return;

  var S = window.OneSocial;
  var me = null;            // perfil de Firebase { uid, name, username, ... }
  var starting = null;
  var fbRoom = null;        // sala conectada { code, room }
  var remoteUntil = 0;      // hasta esta hora ignoro eventos del reproductor (los provoc贸 otro)
  var pendingLocal = {};    // textos de chat de sala que envi茅 yo (para no duplicarlos)
  var yt = { time: 0, at: 0, state: -1, last: 1 };
  var found = {};           // resultados de b煤squeda de usuarios
  var pushTimer = null;

  var PALETTE = [
    ['#7C4DFF', '#00E5FF'], ['#FF2A85', '#7C4DFF'],
    ['#00E5FF', '#00E676'], ['#FFB300', '#FF2A85']
  ];

  function $(id) { return document.getElementById(id); }
  function toast(m) { try { showToast(m); } catch (e) {} }
  function errMsg(e) { return (e && e.message) ? e.message : String(e); }
  function esc(s) { try { return escapeHtml(s); } catch (e) { return String(s); } }
  function paletteFor(uid) {
    var h = 0;
    for (var i = 0; i < uid.length; i++) h = (h * 31 + uid.charCodeAt(i)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }
  function findContact(id) {
    for (var i = 0; i < DM_CONTACTS.length; i++) if (DM_CONTACTS[i].id === id) return DM_CONTACTS[i];
    return null;
  }
  function findRoom(id) {
    for (var i = 0; i < LIVE_ROOMS.length; i++) if (LIVE_ROOMS[i].id === id) return LIVE_ROOMS[i];
    return null;
  }
  function needLogin(e) {
    var m = errMsg(e);
    if (/sesi[o贸]n de Google/i.test(m)) toast('Inicia sesi贸n con Google para usar mensajes y salas');
    else toast('Firebase: ' + m);
  }

  /* ---------------- Sesi贸n ---------------- */
  function start() {
    if (starting) return starting;
    starting = S.call('start').then(function (p) {
      me = p; starting = null; return p;
    }, function (e) { starting = null; throw e; });
    return starting;
  }
  function ensure() { return me ? Promise.resolve(me) : start(); }

  function resetSocialState() {
    me = null; fbRoom = null;
    for (var i = DM_CONTACTS.length - 1; i >= 0; i--) if (DM_CONTACTS[i]._fb) DM_CONTACTS.splice(i, 1);
    refreshUi();
  }

  if (window.OneGoogle) {
    var gIn = window.OneGoogle.signIn, gOut = window.OneGoogle.signOut;
    window.OneGoogle.signIn = function () {
      return gIn.apply(this, arguments).then(function (st) {
        start().catch(function () {}); return st;
      });
    };
    window.OneGoogle.signOut = function () {
      return gOut.apply(this, arguments).then(function (st) {
        S.call('stop').catch(function () {}); resetSocialState(); return st;
      });
    };
    window.OneGoogle.status().then(function (st) {
      if (st && st.signedIn) start().catch(function () {});
    }).catch(function () {});
  }

  /* ---------------- Contactos / chats ---------------- */
  function upsertContact(u) {
    if (!u || !u.uid) return null;
    var c = findContact(u.uid);
    var name = u.name || u.username || 'Usuario';
    if (!c) {
      var pal = paletteFor(u.uid);
      c = { id: u.uid, name: name, initials: name.slice(0, 2).toUpperCase(), c1: pal[0], c2: pal[1],
            status: '', messages: [], _fb: true, _ts: 0, _loaded: false };
      DM_CONTACTS.push(c);
    }
    c.name = name;
    c.initials = name.slice(0, 2).toUpperCase();
    c.status = u.username ? '@' + u.username : '';
    return c;
  }
  function sortContacts() { DM_CONTACTS.sort(function (a, b) { return (b._ts || 0) - (a._ts || 0); }); }
  function refreshUi() { try { renderDmContacts(); syncProfileStats(false); } catch (e) {} }

  function notifyIncoming(c, d) {
    try {
      if (d.lastRoomId) {
        pushRealtimeNotification({
          type: 'ROOM_INVITE', title: c.name + ' te invit贸 a una sala', text: 'Toca para unirte',
          roomId: 'fb-' + d.lastRoomId, c1: c.c1, c2: c.c2
        });
      } else {
        pushRealtimeNotification({
          type: 'MESSAGE', title: c.name, text: d.lastMessage, messageText: d.lastMessage,
          contactId: c.id, senderName: c.name, c1: c.c1, c2: c.c2
        });
      }
    } catch (e) {}
  }

  S.on('chatUpdate', function (d) {
    if (!d || !d.otherUser) return;
    var c = upsertContact(d.otherUser);
    if (!c) return;
    var mine = d.lastSenderId === d.myUid;
    c._ts = d.updatedAt || 0;
    var viewing = appState.activeTab === 'messages' && appState.activeDmId === c.id;
    if (!d.initial && !mine && d.lastSenderId && !viewing) notifyIncoming(c, d);
    if (!c._loaded) {
      c.messages = d.lastMessage ? [{ from: mine ? 'mine' : 'peer', text: d.lastMessage }] : [];
    }
    sortContacts();
    refreshUi();
  });

  S.on('messages', function (d) {
    var c = d && findContact(d.otherUid);
    if (!c) return;
    c._loaded = true;
    c.messages = (d.messages || []).map(function (m) {
      var invite = m.roomId && !m.text;
      return {
        from: m.isMine ? 'mine' : 'peer',
        text: invite ? '馃帶 Sala ' + m.roomId + ' 路 toca para unirte' : m.text,
        roomId: m.roomId || null
      };
    });
    if (appState.activeDmId === c.id) renderDmMessages(c); else refreshUi();
  });

  var origOpen = window.openDmThread;
  window.openDmThread = function (id) {
    var c = findContact(id);
    var res = origOpen.apply(this, arguments);
    if (c && c._fb) {
      c._loaded = false;
      S.call('openChat', { otherUid: c.id }).catch(needLogin);
    }
    return res;
  };

  var origClose = window.closeDmThread;
  window.closeDmThread = function () {
    var c = findContact(appState.activeDmId);
    var res = origClose.apply(this, arguments);
    if (c && c._fb) { c._loaded = false; S.call('closeChat').catch(function () {}); }
    return res;
  };

  var origSend = window.sendDmMessage;
  window.sendDmMessage = function () {
    var c = findContact(appState.activeDmId);
    if (!c || !c._fb) return origSend.apply(this, arguments);
    var input = $('dmInput');
    var text = input ? input.value.trim() : '';
    if (!text) return;
    input.value = '';
    S.call('sendMessage', { toUid: c.id, text: text }).catch(function (e) {
      if (input) input.value = text;
      needLogin(e);
    });
  };

  var origInvite = window.invitePeerToRoom;
  window.invitePeerToRoom = function () {
    var c = findContact(appState.activeDmId);
    if (!c || !c._fb) return origInvite.apply(this, arguments);
    if (!fbRoom) { toast('Entra o crea una sala (con sesi贸n iniciada) para invitar'); return; }
    S.call('sendMessage', { toUid: c.id, text: '', roomId: fbRoom.code })
      .then(function () { toast('Invitaci贸n enviada a ' + c.name); })
      .catch(needLogin);
  };

  var origRender = window.renderDmMessages;
  window.renderDmMessages = function (contact) {
    var res = origRender.apply(this, arguments);
    try {
      var box = $('dmMessagesBox');
      if (box && contact && contact._fb) {
        Array.prototype.forEach.call(box.children, function (el, i) {
          var m = contact.messages[i];
          if (m && m.roomId) {
            el.style.cursor = 'pointer';
            el.onclick = function () { joinByCode(m.roomId); };
          }
        });
      }
    } catch (e) {}
    return res;
  };

  /* ---------------- Salas ---------------- */
  function roomObjFor(code, title) {
    var id = 'fb-' + code;
    var r = findRoom(id);
    if (!r) {
      r = {
        id: id, title: title || ('Sala ' + code), host: 'C贸digo ' + code, mode: 'MUSIC',
        c1: '#FF2A85', c2: '#00E5FF', iconType: 'MUSIC', useSynth: false, mediaUrl: null,
        users: [{ id: '1', label: 'YO', speaking: false }], fbCode: code
      };
      LIVE_ROOMS.unshift(r);
      try { renderHomeRooms(); renderExplore(); } catch (e) {}
    }
    return r;
  }

  function joinFb(r) {
    if (fbRoom && fbRoom.code === r.fbCode) return;
    ensure().then(function () {
      return S.call('joinRoom', { roomId: r.fbCode });
    }).then(function () {
      fbRoom = { code: r.fbCode, room: r };
      appendRoomChat('ONE', 'Conectado a la sala ' + r.fbCode);
    }).catch(needLogin);
  }

  function joinByCode(code) {
    code = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) { toast('Escribe el c贸digo de la sala'); return; }
    ensure().then(function () {
      var r = roomObjFor(code);
      enterRoom(r.id);
    }).catch(needLogin);
  }

  var origEnter = window.enterRoom;
  window.enterRoom = function (roomId) {
    var id = String(roomId || '');
    if (id.indexOf('fb-') === 0 && !findRoom(id)) roomObjFor(id.slice(3));
    var r = findRoom(id);
    var res = origEnter.apply(this, arguments);
    if (r && r.fbCode && appState.activeRoom === r) joinFb(r);
    return res;
  };

  var origCreate = window.createEmptySynthRoom;
  window.createEmptySynthRoom = function () {
    var before = LIVE_ROOMS[0];
    var res = origCreate.apply(this, arguments);
    var r = LIVE_ROOMS[0];
    if (r && r !== before) {
      ensure().then(function () {
        return S.call('createRoom', { videoId: '', title: '' });
      }).then(function (info) {
        r.fbCode = info.roomId;
        r.host = 'C贸digo ' + info.roomId;
        fbRoom = { code: info.roomId, room: r };
        try { renderHomeRooms(); renderExplore(); } catch (e) {}
        appendRoomChat('ONE', 'C贸digo de sala: ' + info.roomId + ' 路 invita desde Mensajes');
      }).catch(needLogin);
    }
    return res;
  };

  var origLeave = window.leaveRoom;
  window.leaveRoom = function () {
    var res = origLeave.apply(this, arguments);
    if (fbRoom) { fbRoom = null; S.call('leaveRoom').catch(function () {}); }
    return res;
  };

  /* ---- Chat de la sala ---- */
  var origChat = window.sendRoomChat;
  window.sendRoomChat = function () {
    var input = $('roomChatInput');
    var text = input ? input.value.trim() : '';
    var res = origChat.apply(this, arguments);
    if (fbRoom && text) {
      pendingLocal[text] = (pendingLocal[text] || 0) + 1;
      S.call('sendRoomChat', { text: text }).catch(function (e) {
        pendingLocal[text] = Math.max(0, (pendingLocal[text] || 1) - 1);
        toast('No se envi贸: ' + errMsg(e));
      });
    }
    return res;
  };

  S.on('roomChat', function (d) {
    if (!fbRoom || d.roomId !== fbRoom.code) return;
    if (d.isMine) {
      if (pendingLocal[d.text] > 0) { pendingLocal[d.text]--; return; }
      appendRoomChat('Yo', d.text);
      return;
    }
    appendRoomChat(d.name || 'Usuario', d.text);
    try {
      var em = extractFirstEmoji(d.text);
      if (em) engineDispatch('IMPACT_FX', { type: 'BOTH', fromNode: '1', label: em, intensity: 1.0 });
    } catch (e) {}
  });

  S.on('roomMembers', function (d) {
    if (!fbRoom || d.roomId !== fbRoom.code) return;
    var list = d.members || [];
    var users = [{ id: '1', label: 'YO', speaking: false }];
    list.forEach(function (m) {
      if (me && m.uid === me.uid) return;
      users.push({ id: m.uid, label: String(m.name || 'U').slice(0, 2).toUpperCase(), speaking: false });
    });
    fbRoom.room.users = users;
    try {
      setTextIfExists('roomLiveBadge', 'EN VIVO 路 ' + Math.max(1, list.length));
      engineDispatch('ROOM_NODES', users);
    } catch (e) {}
  });

  /* ---- Reproductor sincronizado (play / pausa / seek / video) ---- */
  // DIAGNÓSTICO TEMPORAL: muestra en el chat de la sala qué pasa con la sincronización
  function dbg(t) { try { appendRoomChat('Debug', t); } catch (e) {} }
  var ytAlive = false;
  var ref = null;      // posición del que manda: { t, at, playing }
  var curRate = 1;
  function setRate(r) { if (r !== curRate) { curRate = r; ytSend('setPlaybackRate', [r]); } }
  var leader = false; // quien hizo el último cambio es el que marca el ritmo

  function frame() { return $('ytPlayerFrame'); }
  function ytSend(fn, args) {
    var f = frame();
    try {
      if (f && f.contentWindow) {
        f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: fn, args: args || [] }), '*');
      }
    } catch (e) {}
  }
  // Avisa a YouTube que escuchamos sus eventos (necesario para detectar play/pausa)
  function hookFrame() {
    var f = frame();
    if (!f || f.__oneHooked) return;
    f.__oneHooked = true;
    f.addEventListener('load', function () {
      var n = 0;
      var t = setInterval(function () {
        try {
          f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
        } catch (e) {}
        if (ytAlive) { clearInterval(t); return; }
        if (++n >= 40) {
          clearInterval(t);
          dbg('YouTube no responde a los controles (no se podr\u00e1 detectar pausa)');
        }
      }, 750);
    });
  }
  hookFrame();

  function currentVid() {
    var v = appState.activeYouTubeId;
    return (v && v !== 'SEARCH') ? v : '';
  }
  function trackTitle() { var t = $('roomTrackTitle'); return t ? t.textContent : ''; }
  function estTime() { return yt.state === 1 ? yt.time + (Date.now() - yt.at) / 1000 : yt.time; }

  function push(videoId) {
    if (!fbRoom) return;
    var vid = videoId || currentVid();
    if (!vid) return;
    leader = true;
    var playing = yt.state === 1 ? true : (yt.state === 2 ? false : !!appState.isPlaying);
    S.call('syncPlayer', {
      videoId: vid, isPlaying: playing, currentTime: estTime(), title: trackTitle()
    }).catch(function (e) { dbg('NO se pudo enviar: ' + errMsg(e)); });
  }
  function schedulePush() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { if (Date.now() > remoteUntil) push(); }, 200);
  }

  // Alcanzar al líder como en Rave: si voy atrasado acelero, si voy adelantado frenado,
  // y si la diferencia es grande salto directo al punto exacto.
  function catchUp() {
    if (!fbRoom || leader || !ref || !ref.playing) { if (curRate !== 1) setRate(1); return; }
    if (yt.state !== 1 || !currentVid()) return;
    var now = Date.now();
    var exp = ref.t + (now - ref.at) / 1000;
    var diff = exp - estTime();
    if (Math.abs(diff) > 3) {
      remoteUntil = now + 1500;
      setRate(1);
      ytSend('seekTo', [exp, true]);
      yt.time = exp; yt.at = now;
    } else if (diff > 0.4) {
      setRate(diff > 1.5 ? 2 : 1.25);
    } else if (diff < -0.4) {
      setRate(0.75);
    } else if (Math.abs(diff) < 0.15) {
      setRate(1);
    }
  }
  setInterval(catchUp, 400);

  // VIBRACIÓN AL RITMO: golpes fuertes del compás (1 y 3), solo con la sala sonando y la app visible.
  // Se apaga con OneHaptics.enable(false) y se recuerda en este teléfono.
  var hapticOn = true;
  try { if (localStorage.getItem('one_haptics') === '0') hapticOn = false; } catch (e) {}
  window.OneHaptics = {
    enable: function (v) { hapticOn = !!v; try { localStorage.setItem('one_haptics', hapticOn ? '1' : '0'); } catch (e) {} },
    enabled: function () { return hapticOn; }
  };
  function hapticTick(level) {
    try {
      if (window.OneHaptic && window.OneHaptic.tick) window.OneHaptic.tick(level);
      else if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.oneHaptic) {
        window.webkit.messageHandlers.oneHaptic.postMessage({ l: level });
      }
    } catch (e) {}
  }
  var hapticHooked = false;
  var hapticTimer = setInterval(function () {
    var eng = window.OneEngine;
    if (!eng || typeof eng.on !== 'function') return;
    clearInterval(hapticTimer);
    if (hapticHooked) return;
    hapticHooked = true;
    eng.on('beat', function (b) {
      if (!hapticOn || document.hidden) return;
      var r = eng._res;
      if (!r || !r.active || !r.playing) return;
      var st = b && typeof b.bass === 'number' ? b.bass : 0;
      if (st >= 0.99) hapticTick(2);        // tiempo 1 del compás
      else if (st >= 0.9) hapticTick(1);    // tiempo 3
    });
  }, 500);

  // RESONANCIA: el motor visual dibuja según (video, segundo). Mismo video y mismo segundo => mismo efecto
  var resOn = false;
  setInterval(function () {
    var eng = window.OneEngine;
    if (!eng || typeof eng.dispatch !== 'function') return;
    var vid = fbRoom ? currentVid() : null;
    if (!vid) {
      if (resOn) { resOn = false; try { eng.dispatch('RESONANCE', { active: false }); } catch (e) {} }
      return;
    }
    resOn = true;
    var playing = yt.state === 1 || (yt.state === -1 && !!appState.isPlaying);
    try { eng.dispatch('RESONANCE', { active: true, videoId: vid, time: estTime(), playing: playing }); } catch (e) {}
  }, 500);

  // Latido: mientras suena, el líder reenvía su posición cada 4 s para que el otro se corrija
  setInterval(function () {
    if (!fbRoom || !leader || !currentVid()) return;
    if (!appState.isPlaying || yt.state !== 1) return;
    if (Date.now() < remoteUntil) return;
    push();
  }, 2000);

  var origPlay = window.playYouTubeTrack;
  window.playYouTubeTrack = function (videoId) {
    var res = origPlay.apply(this, arguments);
    hookFrame();
    ytAlive = false;
    curRate = 1;
    yt = { time: 0, at: Date.now(), state: -1, last: 1 };
    if (fbRoom && Date.now() > remoteUntil) setTimeout(function () { push(videoId); }, 60);
    return res;
  };

  var origToggle = window.togglePlayPause;
  window.togglePlayPause = function () {
    var t = estTime();
    var res = origToggle.apply(this, arguments);
    if (fbRoom && currentVid()) {
      yt.time = t; yt.at = Date.now();
      yt.state = appState.isPlaying ? 1 : 2;
      yt.last = yt.state;
      setTimeout(function () { push(); }, 60);
    }
    return res;
  };

  // Cambios hechos por otra persona de la sala
  S.on('roomSync', function (d) {
    if (!fbRoom || d.roomId !== fbRoom.code || !d.videoId) return;
    leader = false;
    var t = Math.max(0, d.targetTime || 0);
    var changed = d.videoId !== appState.activeYouTubeId || !!d.isPlaying !== !!appState.isPlaying;
    if (changed) remoteUntil = Date.now() + 2500;

    if (d.videoId !== appState.activeYouTubeId) {
      playYouTubeTrack(d.videoId, d.title || 'M煤sica / Cine', '');
      var f = frame();
      if (f && t > 1) f.src = f.src + (f.src.indexOf('?') > -1 ? '&' : '?') + 'start=' + Math.floor(t);
      yt = { time: t, at: Date.now(), state: d.isPlaying ? 1 : 2, last: d.isPlaying ? 1 : 2 };
      ref = { t: t, at: Date.now(), playing: !!d.isPlaying };
      curRate = 1;
      if (!d.isPlaying) {
        appState.isPlaying = false;
        try { updatePlayButtons(); } catch (e) {}
        setTimeout(function () { ytSend('pauseVideo'); }, 3500);
      }
      return;
    }

    if (!!d.isPlaying !== !!appState.isPlaying) {
      appState.isPlaying = !!d.isPlaying;
      window.__oneWantPlay = false;
      try {
        updatePlayButtons();
        if (d.isPlaying) startYouTubeEngineBeat(); else stopYouTubeEngineBeat();
      } catch (e) {}
      ytSend(d.isPlaying ? 'playVideo' : 'pauseVideo');
    }
    var now2 = Date.now();
    ref = { t: t, at: now2, playing: !!d.isPlaying };
    if (!d.isPlaying) {
      if (Math.abs(yt.time - t) > 0.8) {
        remoteUntil = now2 + 1500;
        ytSend('seekTo', [t, true]);
        yt.time = t;
      }
      setRate(1);
    }
    yt.at = now2;
    yt.state = d.isPlaying ? 1 : 2; yt.last = yt.state;
  });

  // Cambios hechos por m铆 dentro del propio reproductor de YouTube (pausa, play, adelantar)
  window.addEventListener('message', function (e) {
    if (!fbRoom || !appState.activeYouTubeId) return;
    if (!e.origin || e.origin.indexOf('youtube.com') < 0) return;
    var d = e.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (_) { return; } }
    if (!d) return;
    ytAlive = true;
    var st = null, tm = null;
    if (d.event === 'onStateChange') st = d.info;
    else if (d.event === 'infoDelivery' && d.info) {
      if (typeof d.info.playerState === 'number') st = d.info.playerState;
      if (typeof d.info.currentTime === 'number') tm = d.info.currentTime;
    } else return;

    var now = Date.now();
    var mineNow = now > remoteUntil;
    if (tm !== null) {
      var expected = yt.state === 1 ? yt.time + (now - yt.at) / 1000 : yt.time;
      var jumped = yt.state !== -1 && curRate === 1 && Math.abs(tm - expected) > 1.5;
      yt.time = tm; yt.at = now;
      if (jumped && mineNow) schedulePush();
    }
    if (st !== null) {
      yt.state = st;
      if ((st === 1 || st === 2) && st !== yt.last) {
        yt.last = st;
        if (mineNow) {
          appState.isPlaying = (st === 1);
          try { updatePlayButtons(); } catch (_) {}
          schedulePush();
        }
      }
    }
  });

  /* ---------------- Interfaz: buscar personas + unirse con c贸digo ---------------- */
  function doSearch() {
    var q = $('oneUserQ'), res = $('oneUserRes');
    if (!q || !res) return;
    var text = q.value.trim();
    if (!text) { res.innerHTML = ''; return; }
    res.innerHTML = '<div style="color:var(--text-muted);font-size:0.76rem;padding:6px 2px;">Buscando鈥�</div>';
    ensure().then(function () {
      return S.call('searchUsers', { q: text });
    }).then(function (users) {
      found = {};
      if (!users || !users.length) {
        res.innerHTML = '<div style="color:var(--text-muted);font-size:0.76rem;padding:6px 2px;">Sin resultados</div>';
        return;
      }
      res.innerHTML = users.map(function (u) {
        found[u.uid] = u;
        var pal = paletteFor(u.uid);
        var nm = u.name || u.username || 'Usuario';
        var src = '';
        try {
          src = renderEngineVisualGraphic('AVATAR', {
            width: 96, height: 96, c1: pal[0], c2: pal[1], active: true, label: nm.slice(0, 2).toUpperCase()
          });
        } catch (e) {}
        return '<div class="dm-item" data-uid="' + esc(u.uid) + '">' +
          '<img class="avatar-img" src="' + src + '" alt="">' +
          '<div style="flex:1;min-width:0;">' +
          '<div style="font-size:0.88rem;font-weight:700;">' + esc(nm) + '</div>' +
          '<div style="font-size:0.72rem;color:var(--one-secondary);">' + (u.username ? '@' + esc(u.username) : '') + '</div>' +
          '</div></div>';
      }).join('');
      Array.prototype.forEach.call(res.querySelectorAll('.dm-item'), function (el) {
        el.onclick = function () {
          var u = found[el.getAttribute('data-uid')];
          if (!u) return;
          var c = upsertContact(u);
          q.value = ''; res.innerHTML = '';
          refreshUi();
          if (c) openDmThread(c.id);
        };
      });
    }).catch(function (e) { res.innerHTML = ''; needLogin(e); });
  }

  function injectUi() {
    var list = $('dmContactsList');
    if (!list || $('oneSocialBar')) return;
    var field = 'flex:1;min-width:0;background:rgba(255,255,255,0.08);border:1px solid var(--border-subtle);' +
      'border-radius:12px;padding:10px 12px;color:#fff;font-size:0.85rem;outline:none;';
    var bar = document.createElement('div');
    bar.id = 'oneSocialBar';
    bar.innerHTML =
      '<div class="section-heading">Buscar personas</div>' +
      '<div style="display:flex;gap:8px;margin-bottom:8px;">' +
        '<input type="text" id="oneUserQ" placeholder="@usuario o nombre" autocapitalize="none" autocorrect="off" style="' + field + '">' +
        '<button class="btn-primary" type="button" id="oneUserGo">Buscar</button>' +
      '</div>' +
      '<div id="oneUserRes" style="margin-bottom:10px;"></div>' +
      '<div class="section-heading">Unirse a una sala</div>' +
      '<div style="display:flex;gap:8px;margin-bottom:12px;">' +
        '<input type="text" id="oneJoinCode" placeholder="C贸digo de sala" maxlength="12" autocapitalize="characters" autocorrect="off" style="' + field + '">' +
        '<button class="btn-primary" type="button" id="oneJoinGo">Unirme</button>' +
      '</div>';
    var heading = list.previousElementSibling;
    list.parentNode.insertBefore(bar, heading || list);
    $('oneUserGo').onclick = doSearch;
    $('oneUserQ').addEventListener('keydown', function (e) { if (e.key === 'Enter') doSearch(); });
    $('oneJoinGo').onclick = function () { joinByCode($('oneJoinCode').value); $('oneJoinCode').value = ''; };
    $('oneJoinCode').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { joinByCode(this.value); this.value = ''; }
    });
  }

  injectUi();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectUi);
})();
