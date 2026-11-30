/* ==========================================================================
   ONE ENGINE v5.8 — RESONANCIA DE SALA + partículas en GPU
   (v5.7) iPhone bien detectado y a resolución Retina completa, color amplio P3 y brillo extra en gama alta
   (v5.6) Rendimiento: resolución dinámica, timestep fijo, lotes de dibujo
   + Estabilidad v5.5 (WebGL seguro, context-lost, boot guard)
   + Audio por Hz, Espectro Log, Flujo Espectral & BPM (v5.4)
   Locked Hardware Tiering, Media Cover, Anti-CORS & Physics
   Independiente de UI · Un solo código para Android (APK) e iOS (IPA)
   ========================================================================== */

const ONE_TIER_ORDER = Object.freeze(['LOW', 'MID', 'UPPER_MID', 'HIGH']);

const ONE_TIER_PRESETS = Object.freeze({
  LOW: Object.freeze({
    id: 'LOW',
    label: 'Gama Baja',
    targetFps: 30,
    glScale: 0.42,
    dprCap: 1.0,
    particles: 26,
    fftBands: 32,
    shaderLevel: 1,
    harmonicLayers: 1,
    particleGlow: false,
    dualSpectrum: false,
    stringGlow: false,
    filaments: false
  }),
  MID: Object.freeze({
    id: 'MID',
    label: 'Gama Media',
    targetFps: 30,
    glScale: 0.58,
    dprCap: 1.35,
    particles: 38,
    fftBands: 40,
    shaderLevel: 2,
    harmonicLayers: 2,
    particleGlow: false,
    dualSpectrum: false,
    stringGlow: true,
    filaments: true
  }),
  UPPER_MID: Object.freeze({
    id: 'UPPER_MID',
    label: 'Media Alta',
    targetFps: 60,
    glScale: 0.75,
    dprCap: 1.65,
    particles: 52,
    fftBands: 48,
    shaderLevel: 3,
    harmonicLayers: 3,
    particleGlow: true,
    dualSpectrum: false,
    stringGlow: true,
    filaments: true
  }),
  HIGH: Object.freeze({
    id: 'HIGH',
    label: 'Gama Alta',
    targetFps: 60,
    glScale: 1.0,
    dprCap: 2.0,
    particles: 68,
    fftBands: 64,
    shaderLevel: 4,
    harmonicLayers: 3,
    particleGlow: true,
    dualSpectrum: true,
    stringGlow: true,
    filaments: true
  })
});

class OneEngineCore {
  constructor() {
    this.hudCanvas = null;
    this.ctx = null;
    this.glCanvas = null;
    this.gl = null;
    this.glProgram = null;
    this.uniforms = {};
    this._glLost = false;
    this._bootVerified = false;
    this._bootGuardBound = false;
    this.renderMode = 'webgl';

    // Candado privado de gama (imposible de forzar hacia arriba)
    let lockedPreset = ONE_TIER_PRESETS.LOW;
    let maxTierIdx = 0;
    let detectedIdx = 0;

    Object.defineProperty(this, 'tier', {
      get: () => lockedPreset,
      enumerable: true,
      configurable: false
    });

    const applyLockedTier = (tierKey, shouldResize = true) => {
      const requestedIdx = ONE_TIER_ORDER.indexOf(tierKey);
      const safeIdx = requestedIdx === -1 ? 0 : Math.min(requestedIdx, maxTierIdx);
      lockedPreset = ONE_TIER_PRESETS[ONE_TIER_ORDER[safeIdx]] || ONE_TIER_PRESETS.LOW;

      // iPhone/iPad (pantalla Retina x3 y chip Apple): se aprovecha más resolución y detalle.
      // Si el equipo no lo aguanta, la protección de cuadros baja la gama sola.
      if (this.isIOS && lockedPreset.id === 'HIGH') {
        lockedPreset = Object.freeze(Object.assign({}, lockedPreset, { dprCap: 3.0, particles: 90 }));
      } else if (this.isIOS && lockedPreset.id === 'UPPER_MID') {
        lockedPreset = Object.freeze(Object.assign({}, lockedPreset, { dprCap: 2.5, particles: 60 }));
      }

      this._gpuCount = ({ LOW: 300, MID: 700, UPPER_MID: 1500,
                          HIGH: this.isIOS ? 3600 : 2600 })[lockedPreset.id] || 700;
      if (this._ptBuf) this._buildGpuParticles(this._gpuCount);

      this.frameInterval = 1000 / lockedPreset.targetFps;
      this.lowFpsStreak = 0;
      this.drsScale = 1;
      this._goodWindows = 0;
      this._stableWindows = 0;
      this._initParticles(lockedPreset.particles);
      this._buildBandMap();
      if (shouldResize) this.resize();

      this._emit('tier', {
        tier: lockedPreset.id,
        label: lockedPreset.label,
        targetFps: lockedPreset.targetFps,
        locked: true
      });
    };

    this._initHardwareLock = (detectedKey) => {
      detectedIdx = Math.max(0, ONE_TIER_ORDER.indexOf(detectedKey));
      maxTierIdx = detectedIdx;
      applyLockedTier(detectedKey, false);
    };

    // Recuperación térmica: solo sube de a una gama y nunca por encima de la detectada
    this._upgradeTier = () => {
      const currIdx = ONE_TIER_ORDER.indexOf(lockedPreset.id);
      if (currIdx < detectedIdx) {
        maxTierIdx = currIdx + 1;
        applyLockedTier(ONE_TIER_ORDER[maxTierIdx], true);
        return true;
      }
      return false;
    };

    this._downgradeTier = () => {
      const currIdx = ONE_TIER_ORDER.indexOf(lockedPreset.id);
      if (currIdx > 0) {
        this._downgrades++;
        maxTierIdx = currIdx - 1;
        applyLockedTier(ONE_TIER_ORDER[maxTierIdx], true);
      }
    };

    this.gpuRenderer = 'Unknown GPU';
    this.frameInterval = 1000 / 30;
    this.lowFpsStreak = 0;

    // v5.6: resolución dinámica, recuperación de gama y timestep fijo
    this.drsScale = 1;
    this._drsMin = 0.6;
    this._goodWindows = 0;
    this._stableWindows = 0;
    this._downgrades = 0;
    this._physAcc = 0;
    this._cosB = new Float32Array(64);
    this._sinB = new Float32Array(64);

    // Buffer offscreen para extracción de color (20x20 px)
    this.sampleCanvas = document.createElement('canvas');
    this.sampleCanvas.width = 20;
    this.sampleCanvas.height = 20;
    this.sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true });
    this.visualSource = null;
    this.frameCount = 0;

    // Buffer offscreen pre-recortado para carátula (0% sobrecarga por frame)
    this.coverCache = document.createElement('canvas');
    this.coverCache.width = 180;
    this.coverCache.height = 180;
    this.coverCtx = this.coverCache.getContext('2d');
    this.hasCover = false;
    this.coverAlpha = 0;

    // Conector multimedia y respaldo anti-CORS
    this._mediaAudioCtx = null;
    this._mediaSourceMap = new WeakMap();
    this._attachedMedia = null;
    this._corsFallbackActive = false;
    this._silentFrames = 0;

    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.running = false;
    this.suspended = false;
    this.time = 0;
    this._lastRenderTs = 0;

    // Telemetría y eventos hacia la App (Tramo 2)
    this.fps = 30;
    this._lastFpsTime = performance.now();
    this._fpsFrames = 0;
    this.listeners = { beat: [], color: [], scene: [], tier: [], nodeTap: [] };

    // 1. ESTADO DE ESCENA CON FÍSICA DE RESORTES
    this.mode = 'MUSIC';
    this.lastExpandedMode = 'MUSIC';
    this.springs = {
      focusY:    { val: 0.44, vel: 0, target: 0.44 },
      intensity: { val: 1.00, vel: 0, target: 1.00 },
      musicVis:  { val: 1.00, vel: 0, target: 1.00 },
      cinemaVis: { val: 0.00, vel: 0, target: 0.00 },
      miniVis:   { val: 0.00, vel: 0, target: 0.00 },
      beatKick:  { val: 0.00, vel: 0, target: 0.00 },
      coverPop:  { val: 1.00, vel: 0, target: 1.00 }
    };

    // 2. PALETA AMBILIGHT DE 3 CANALES
    this.primary = { r: 124, g: 77, b: 255 };
    this.targetPrimary = { r: 124, g: 77, b: 255 };
    this.secondary = { r: 0, g: 229, b: 255 };
    this.targetSecondary = { r: 0, g: 229, b: 255 };
    this.tertiary = { r: 255, g: 64, b: 129 };
    this.targetTertiary = { r: 255, g: 64, b: 129 };

    // 3. AUDIO FFT + PEAK-HOLD + DETECTOR ADAPTATIVO DE BEATS
    this.analyser = null;
    this.freqData = null;
    this.externalSignal = false;
    this.bass = 0.2;
    this.mid = 0.15;
    this.treble = 0.1;
    this.spectrum = new Float32Array(64);
    this.spectrumPeaks = new Float32Array(64);
    this.beatHistory = new Float32Array(20);
    this.beatIdx = 0;
    this.beatCooldown = 0;
    this.beatPulse = 0;

    // v5.4: bandas por Hz, flujo espectral y BPM
    this._sampleRate = 44100;
    this._fftSize = 1024;
    this._bandRanges = null;
    this._bandCount = 0;
    this._binLo = null;
    this._binHi = null;
    this._binPos = null;
    this._prevSpec = new Float32Array(64);
    this._fluxHistory = new Float32Array(32);
    this._fluxIdx = 0;
    this._analyserSrc = null;
    this._beatTimes = [];
    this._lastBeatTs = 0;
    this._phaseTs = 0;
    this.beatPhase = 0;
    this.bpm = 0;

    // v5.8 RESONANCIA: ritmo, color y partículas calculados desde (videoId, posición del video).
    // Todos los celulares de una sala ven EXACTAMENTE lo mismo al mismo tiempo, sin leer el audio.
    this._res = { active: false, playing: false, videoId: '', base: 0, at: 0,
                  bpm: 100, hue: 0, sa: 1, sb: 0, sc: 0, lastBeat: -1, lastPal: -1 };
    this._ptProg = null;
    this._ptN = 0;
    this._gpuCount = 800;

    // 4. FÍSICA: CUERDA DE HOOKE (52 nodos acoplados)
    this.stringCount = 52;
    this.stringNodes = Array.from({ length: this.stringCount }, () => ({ y: 0, vy: 0 }));
    this._leftDeltas = new Float32Array(this.stringCount);
    this._rightDeltas = new Float32Array(this.stringCount);

    // 5. FÍSICA: PARALAJE 3D POR GIROSCOPIO
    this.tilt = { x: 0, y: 0, targetX: 0, targetY: 0 };
    this._gyroBound = false;

    // 6. FÍSICA: TACTO, VÓRTICE E INERCIA DE GESTO VERTICAL
    this.touch = { x: 0.5, y: 0.5, px: 0, py: 0, force: 0, active: false };
    this.gesture = {
      startX: 0,
      startY: 0,
      lastY: 0,
      lastTime: 0,
      vy: 0,
      dragging: false,
      progress: 0
    };

    // 7. ENTIDADES FÍSICAS Y TRANSICIONES
    this.roomNodes = [];
    this.particles = [];
    this.ripples = [];
    this.bursts = [];
    this.beams = [];
    this.sweeps = [];
  }

  /* ========================================================================
     MONTAJE, GUARDIA DE BATERÍA Y DETECCIÓN DE HARDWARE
     ======================================================================== */
  mount(canvasId) {
    this.hudCanvas = document.getElementById(canvasId);
    // Color amplio (Display P3) en pantallas que lo soportan (iPhone, Android OLED); si no, sRGB normal
    try {
      this._wideGamut = !!(window.matchMedia && window.matchMedia('(color-gamut: p3)').matches);
    } catch (e) { this._wideGamut = false; }
    this.ctx = this.hudCanvas.getContext('2d', this._wideGamut ? { colorSpace: 'display-p3' } : undefined)
      || this.hudCanvas.getContext('2d');

    this.glCanvas = document.createElement('canvas');
    this.glCanvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:0;';
    this.hudCanvas.style.zIndex = '1';
    this.hudCanvas.parentNode.insertBefore(this.glCanvas, this.hudCanvas);

    this._bindBootGuard();

    // Android puede destruir el contexto WebGL al volver de segundo plano
    this.glCanvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this._glLost = true;
      this.glProgram = null;
    });
    this.glCanvas.addEventListener('webglcontextrestored', () => {
      this._glLost = false;
      this._initWebGL();
      this.resize();
    });

    this._initWebGL();

    const detected = this._detectHardwareTier();
    this._initHardwareLock(detected);

    this.resize();
    this._bindSensors();
    this._bindPointerPhysics();
    this._bindLifecycleGuard();

    window.addEventListener('resize', () => this.resize());

    if (!this.running) {
      this.running = true;
      this._lastRenderTs = performance.now();
      requestAnimationFrame((ts) => this._loop(ts));
    }
    return this;
  }

  _bindLifecycleGuard() {
    if (this._lifecycleBound || typeof document === 'undefined') return;
    this._lifecycleBound = true;

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.suspended = true;
      } else {
        this.suspended = false;
        const now = performance.now();
        this._lastRenderTs = now;
        this._lastFpsTime = now;
        this._fpsFrames = 0;
      }
    });
  }

  _detectHardwareTier() {
    let score = 0;

    let renderer = '';
    if (this.gl) {
      const dbg = this.gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        renderer = String(this.gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      }
      if (!renderer) {
        renderer = String(this.gl.getParameter(this.gl.RENDERER) || '');
      }
    }
    this.gpuRenderer = renderer || 'Generic GPU';
    const gpu = renderer.toLowerCase();

    if (/immortalis|adreno\s*\(tm\)\s*(7[3-9]\d|8\d\d)|adreno\s*(7[3-9]\d|8\d\d)|mali-g71[05]|apple\s*a1[5-9]|apple\s*m[1-9]/.test(gpu)) {
      score += 5;
    } else if (/adreno\s*\(tm\)\s*(6[4-9]\d|7[0-2]\d)|adreno\s*(6[4-9]\d|7[0-2]\d)|mali-g7[78]|mali-g610|apple\s*a1[34]/.test(gpu)) {
      score += 4;
    } else if (/adreno\s*\(tm\)\s*(61[89]|62\d|63\d)|adreno\s*(61[89]|62\d|63\d)|mali-g68|mali-g76|apple\s*a1[12]/.test(gpu)) {
      score += 2;
    } else if (/mali-g57|mali-g52|powervr|adreno\s*\(tm\)\s*(5\d\d|61[0-6])|adreno\s*(5\d\d|61[0-6])|mali-t/.test(gpu)) {
      score += 0;
    } else {
      score += 2;
    }

    // iPhone/iPad: Safari oculta el modelo de la GPU ("Apple GPU") y no expone la RAM.
    // Todo iPhone con WebGL actual rinde como gama alta de Android, así que se le suma puntaje.
    const ua = navigator.userAgent || '';
    const isIOS = /iPhone|iPad|iPod/.test(ua) ||
      (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
    this.isIOS = isIOS;
    if (isIOS && /apple/.test(gpu)) {
      score += 2;                                     // se suma a los 2 del "GPU desconocida"
      if ((navigator.hardwareConcurrency || 0) >= 6) score += 1;
    }

    const ram = navigator.deviceMemory || 0;
    if (ram > 0) {
      if (ram <= 4) score -= 1;
      else if (ram <= 6) score += 1;
      else if (ram <= 8) score += 2;
      else score += 3;
    }

    const cores = navigator.hardwareConcurrency || 4;
    if (cores <= 4) score -= 1;
    else if (cores >= 8 && ram >= 6) score += 1;

    // 3 corridas cortas y se toma la mejor (descarta el ruido de JIT en frío y de la CPU subiendo de frecuencia)
    let acc = 0;
    let bestMs = Infinity;
    for (let rep = 0; rep < 3; rep++) {
      const t0 = performance.now();
      for (let i = 1; i <= 15000; i++) {
        acc += Math.sin(i * 0.01) * Math.cos(i * 0.02);
      }
      const ms = performance.now() - t0;
      if (ms < bestMs) bestMs = ms;
    }
    const benchMs = bestMs * 3 + (acc === 999999 ? 0 : 0);
    if (benchMs > 5.5) score -= 1;
    else if (benchMs < 1.8) score += 1;

    if (score <= 1) return 'LOW';
    if (score <= 3) return 'MID';
    if (score <= 5) return 'UPPER_MID';
    return 'HIGH';
  }

  /* ========================================================================
     GIROSCOPIO 3D
     ======================================================================== */
  _bindSensors() {
    if (this._gyroBound) return;
    this._gyroBound = true;

    const handleOrientation = (e) => {
      if (e.gamma === null || e.beta === null) return;
      const clampedGamma = Math.max(-32, Math.min(32, e.gamma));
      const clampedBeta = Math.max(-32, Math.min(32, e.beta - 45));
      this.tilt.targetX = clampedGamma / 32;
      this.tilt.targetY = clampedBeta / 32;
    };

    if (typeof window !== 'undefined' && 'DeviceOrientationEvent' in window) {
      if (typeof DeviceOrientationEvent.requestPermission !== 'function') {
        window.addEventListener('deviceorientation', handleOrientation, true);
      }
    }
    this._orientationHandler = handleOrientation;
  }

  _unlockGyroIOS() {
    if (typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function' &&
        !this._iosGyroAsked) {
      this._iosGyroAsked = true;
      DeviceOrientationEvent.requestPermission()
        .then((res) => {
          if (res === 'granted' && this._orientationHandler) {
            window.addEventListener('deviceorientation', this._orientationHandler, true);
          }
        })
        .catch(() => {});
    }
  }

  /* ========================================================================
     TACTO, TOQUE EN NODOS DE SALA, CUERDA E INERCIA DE GESTO
     ======================================================================== */
  _bindPointerPhysics() {
    this.hudCanvas.addEventListener('pointerdown', (e) => {
      this._unlockGyroIOS();

      const now = performance.now();
      const x = e.clientX;
      const y = e.clientY;
      const nx = x / Math.max(this.width, 1);
      const ny = y / Math.max(this.height, 1);

      // Hit-test directo sobre los Nodos de Sala flotantes
      if (this.roomNodes.length > 0 && this.springs.miniVis.val < 0.5) {
        for (let i = 0; i < this.roomNodes.length; i++) {
          const node = this.roomNodes[i];
          if (Math.hypot(x - node.x, y - node.y) <= 28) {
            node.scale = 1.42;
            node.vy -= 4.2;
            this._pluckStringAt(nx, 16);
            this.dispatch('IMPACT_FX', {
              type: 'RIPPLE',
              x: node.x / Math.max(this.width, 1),
              y: node.y / Math.max(this.height, 1),
              intensity: 0.75
            });
            this._emit('nodeTap', {
              id: node.id,
              label: node.label,
              speaking: node.speaking
            });
            return;
          }
        }
      }

      this.touch.x = nx;
      this.touch.y = ny;
      this.touch.px = x;
      this.touch.py = y;
      this.touch.force = 1.0;
      this.touch.active = true;

      this.gesture.startX = x;
      this.gesture.startY = y;
      this.gesture.lastY = y;
      this.gesture.lastTime = now;
      this.gesture.vy = 0;
      this.gesture.dragging = false;

      this._pluckStringAt(nx, 18);
      this.dispatch('IMPACT_FX', { type: 'RIPPLE', x: nx, y: ny, intensity: 0.85 });
    });

    this.hudCanvas.addEventListener('pointermove', (e) => {
      if (!this.touch.active) return;

      const now = performance.now();
      const nx = e.clientX / Math.max(this.width, 1);
      const ny = e.clientY / Math.max(this.height, 1);
      const moveDy = e.clientY - this.touch.py;

      this.touch.x = nx;
      this.touch.y = ny;
      this.touch.px = e.clientX;
      this.touch.py = e.clientY;
      this.touch.force = Math.min(1.25, this.touch.force + 0.08);

      const stringY = this.springs.focusY.val * this.height;
      if (Math.abs(e.clientY - stringY) < 42) {
        this._pluckStringAt(nx, Math.max(-24, Math.min(24, moveDy * 0.85)));
      }

      const totalDx = e.clientX - this.gesture.startX;
      const totalDy = e.clientY - this.gesture.startY;
      const dt = Math.max(8, now - this.gesture.lastTime);
      this.gesture.vy = (e.clientY - this.gesture.lastY) / dt;
      this.gesture.lastY = e.clientY;
      this.gesture.lastTime = now;

      if (!this.gesture.dragging && Math.abs(totalDy) > 24 && Math.abs(totalDy) > Math.abs(totalDx) * 1.25) {
        this.gesture.dragging = true;
      }

      if (this.gesture.dragging) {
        const baseP = this.mode === 'MINI' ? 1.0 : 0.0;
        const deltaP = totalDy / Math.max(this.height * 0.42, 180);
        const p = Math.max(0, Math.min(1, baseP + deltaP));
        this.gesture.progress = p;

        const expFocus = this.lastExpandedMode === 'CINEMA' ? 0.28 : 0.44;
        this.springs.focusY.target    = expFocus + (0.80 - expFocus) * p;
        this.springs.intensity.target = 1.0 - 0.45 * p;
        this.springs.musicVis.target  = this.lastExpandedMode === 'MUSIC' ? (1 - p) : 0;
        this.springs.cinemaVis.target = this.lastExpandedMode === 'CINEMA' ? (1 - p) : 0;
        this.springs.miniVis.target   = p;
      }
    });

    const endPointer = () => {
      if (!this.touch.active) return;
      this.touch.active = false;

      if (this.gesture.dragging) {
        const p = this.gesture.progress;
        const vy = this.gesture.vy;

        if (this.mode !== 'MINI' && (vy > 0.42 || p > 0.36)) {
          this.dispatch('SCENE_MODE', 'MINI');
        } else if (this.mode === 'MINI' && (vy < -0.42 || p < 0.64)) {
          this.dispatch('SCENE_MODE', this.lastExpandedMode);
        } else {
          this.dispatch('SCENE_MODE', this.mode);
        }
        this.gesture.dragging = false;
      }
    };

    this.hudCanvas.addEventListener('pointerup', endPointer);
    this.hudCanvas.addEventListener('pointercancel', endPointer);
  }

  _pluckStringAt(nx, impulse) {
    const idx = Math.floor(Math.max(0.04, Math.min(0.96, nx)) * (this.stringCount - 1));
    for (let i = -3; i <= 3; i++) {
      const target = idx + i;
      if (target > 0 && target < this.stringCount - 1) {
        const falloff = Math.cos((i / 4) * (Math.PI / 2));
        this.stringNodes[target].vy += impulse * falloff;
      }
    }
  }

  _triggerTrackSweep() {
    this.sweeps.push({
      r: 18,
      maxR: Math.hypot(this.width || 400, this.height || 800) * 0.95,
      alpha: 0.92
    });
    this.springs.coverPop.val = 0.72;
    this.springs.coverPop.vel = 0.14;
    this.springs.beatKick.vel = 0.22;

    // Onda armónica que recorre toda la cuerda física
    for (let i = 1; i < this.stringCount - 1; i++) {
      const phase = (i / this.stringCount) * Math.PI * 2;
      this.stringNodes[i].vy += Math.sin(phase) * 14;
    }
  }

  on(event, callback) {
    if (this.listeners[event] && typeof callback === 'function') {
      this.listeners[event].push(callback);
    }
  }

  _emit(event, data) {
    const list = this.listeners[event];
    if (!list) return;
    for (let i = 0; i < list.length; i++) list[i](data);
  }

  getTelemetry() {
    return {
      fps: this.fps,
      targetFps: this.tier.targetFps,
      tier: this.tier.id,
      tierLabel: this.tier.label,
      locked: true,
      gpu: this.gpuRenderer,
      mode: this.mode,
      hasCover: this.hasCover,
      corsFallback: this._corsFallbackActive,
      renderMode: this.renderMode,
      glScale: Number((this.tier.glScale * this.drsScale).toFixed(2)),
      downgrades: this._downgrades,
      bass: Number(this.bass.toFixed(2)),
      beat: this.beatPulse > 0.4,
      bpm: Math.round(this.bpm),
      primaryHex: this._rgbToHex(this.primary),
      secondaryHex: this._rgbToHex(this.secondary)
    };
  }

  /* ========================================================================
     CONECTOR MULTIMEDIA INTELIGENTE CON RESPALDO ANTI-CORS
     ======================================================================== */
  attachMedia(mediaEl) {
    if (!mediaEl) {
      this._attachedMedia = null;
      this._corsFallbackActive = false;
      this.disconnectAudio();
      this.dispatch('ATTACH_VISUAL', null);
      return;
    }

    this._attachedMedia = mediaEl;
    this._corsFallbackActive = false;
    this._silentFrames = 0;

    if (mediaEl.tagName === 'VIDEO') {
      this.dispatch('ATTACH_VISUAL', mediaEl);
      this.dispatch('SCENE_MODE', 'CINEMA');
    }

    try {
      if (!this._mediaAudioCtx) {
        this._mediaAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (this._mediaAudioCtx.state === 'suspended') {
        this._mediaAudioCtx.resume();
      }

      let srcNode = this._mediaSourceMap.get(mediaEl);
      if (!srcNode) {
        srcNode = this._mediaAudioCtx.createMediaElementSource(mediaEl);
        srcNode.connect(this._mediaAudioCtx.destination);
        this._mediaSourceMap.set(mediaEl, srcNode);
      }
      this.connectAudio(srcNode, this._mediaAudioCtx);
    } catch (_) {
      this._corsFallbackActive = true;
    }
  }

  /* ========================================================================
     PRE-CACHEO DE CARÁTULA EN LÍNEA O CANVAS (0% SOBRECARGA EN RENDER)
     ======================================================================== */
  _setCoverSource(source) {
    if (!source) {
      this.hasCover = false;
      return;
    }

    const paintToCache = (drawable) => {
      const size = 180;
      const half = size * 0.5;
      const ctx = this.coverCtx;
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.beginPath();
      ctx.arc(half, half, half - 2, 0, Math.PI * 2);
      ctx.clip();

      const sw = drawable.videoWidth || drawable.naturalWidth || drawable.width || size;
      const sh = drawable.videoHeight || drawable.naturalHeight || drawable.height || size;
      const scale = Math.max(size / sw, size / sh);
      const dw = sw * scale;
      const dh = sh * scale;
      ctx.drawImage(drawable, (size - dw) * 0.5, (size - dh) * 0.5, dw, dh);
      ctx.restore();

      this.hasCover = true;
      this.coverAlpha = 0.05;
      this._triggerTrackSweep();
      this._sampleBufferCanvas(this.coverCache);
    };

    if (typeof source === 'string') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => paintToCache(img);
      img.onerror = () => {
        // Reintento sin crossOrigin si el servidor no envía cabeceras CORS
        const fallbackImg = new Image();
        fallbackImg.onload = () => paintToCache(fallbackImg);
        fallbackImg.src = source;
      };
      img.src = source;
    } else {
      paintToCache(source);
    }
  }

  /* ========================================================================
     CONECTOR UNIVERSAL
     ======================================================================== */
  dispatch(channel, payload = {}) {
    switch (channel) {
      case 'SCENE_MODE': {
        const m = String(payload).toUpperCase();
        if (!['IDLE', 'MUSIC', 'CINEMA', 'MINI'].includes(m)) return;
        if (m === 'MUSIC' || m === 'CINEMA') {
          this.lastExpandedMode = m;
        }
        const changed = this.mode !== m;
        this.mode = m;
        this.springs.focusY.target    = m === 'CINEMA' ? 0.28 : (m === 'MINI' ? 0.80 : 0.44);
        this.springs.intensity.target = m === 'IDLE' ? 0.42 : (m === 'MINI' ? 0.55 : 1.0);
        this.springs.musicVis.target  = m === 'MUSIC' ? 1.0 : 0.0;
        this.springs.cinemaVis.target = m === 'CINEMA' ? 1.0 : 0.0;
        this.springs.miniVis.target   = m === 'MINI' ? 1.0 : 0.0;
        if (changed) this._emit('scene', { mode: m });
        break;
      }

      case 'MEDIA_COVER': {
        this._setCoverSource(payload);
        break;
      }

      case 'TRACK_SWEEP': {
        if (payload && payload.primary) {
          this.dispatch('MEDIA_SIGNAL', payload);
        }
        this._triggerTrackSweep();
        break;
      }

      case 'RESONANCE': {
        this._resUpdate(payload || {});
        break;
      }

      case 'MEDIA_SIGNAL': {
        // En resonancia, la paleta la decide el video (igual para todos); solo manda 'force'
        if (this._res.active && !payload.force && typeof payload.bass !== 'number' && !Array.isArray(payload.bins)) {
          this._syncCssVariables();
          break;
        }
        if (payload.primary) {
          this.targetPrimary = this._hexToRgb(payload.primary);
          if (!payload.tertiary) {
            this.targetTertiary = {
              r: Math.min(255, this.targetPrimary.r * 0.6 + 90),
              g: Math.max(0, this.targetPrimary.g * 0.4),
              b: Math.min(255, this.targetPrimary.b * 0.7 + 70)
            };
          }
        }
        if (payload.secondary) this.targetSecondary = this._hexToRgb(payload.secondary);
        if (payload.tertiary) this.targetTertiary = this._hexToRgb(payload.tertiary);

        if (typeof payload.bass === 'number') {
          this.externalSignal = true;
          this.bass = payload.bass;
          this.mid = payload.mid ?? this.mid;
          this.treble = payload.treble ?? this.treble;
          this._evaluateBeat(this.bass);
        }
        if (Array.isArray(payload.bins)) {
          this.externalSignal = true;
          for (let i = 0; i < this.spectrum.length; i++) {
            this.spectrum[i] = payload.bins[i % payload.bins.length] || 0;
          }
        }
        this._syncCssVariables();
        break;
      }

      case 'ATTACH_VISUAL': {
        this.visualSource = payload || null;
        if (this.visualSource) this._sampleBufferCanvas(this.visualSource);
        break;
      }

      case 'ROOM_NODES': {
        if (Array.isArray(payload)) {
          const prevMap = new Map(this.roomNodes.map(n => [n.id, n]));
          this.roomNodes = payload.map((u, idx) => {
            const old = prevMap.get(u.id || idx);
            return {
              id: u.id || idx,
              label: (u.label || '•').slice(0, 3).toUpperCase(),
              speaking: Boolean(u.speaking),
              pulse: old ? old.pulse : (u.speaking ? 1.0 : 0.0),
              scale: old ? old.scale : 0.05,
              x: old ? old.x : this.width * 0.5 + (Math.random() - 0.5) * 40,
              y: old ? old.y : this.height * 0.65,
              vx: old ? old.vx : 0,
              vy: old ? old.vy : -2.5
            };
          });
        }
        break;
      }

      case 'IMPACT_FX': {
        const type = payload.type || 'RIPPLE';
        // Los pulsos del temporizador local de la app se reemplazan por los de la resonancia
        if (this._res.active && type === 'RIPPLE' && payload.fromNode === '1' && !payload.force) break;
        let nx = payload.x ?? 0.5;
        let ny = payload.y ?? this.springs.focusY.val;

        if (payload.fromNode !== undefined) {
          const sender = this.roomNodes.find(n => n.id === payload.fromNode);
          if (sender) {
            nx = sender.x / Math.max(this.width, 1);
            ny = sender.y / Math.max(this.height, 1);
            sender.vy -= 4.5;
            this.beams.push({
              x1: sender.x,
              y1: sender.y,
              x2: this.width * 0.5,
              y2: this.springs.focusY.val * this.height,
              progress: 0,
              alpha: 1.0
            });
          }
        }

        this._pluckStringAt(nx, 22 * (payload.intensity || 1));

        if (type === 'RIPPLE' || type === 'BOTH') {
          this.ripples.push({
            x: nx * this.width,
            y: ny * this.height,
            r: 10,
            maxR: Math.max(this.width, this.height) * 0.48 * (payload.intensity || 1),
            alpha: 0.85
          });
        }
        if (type === 'BURST' || type === 'BOTH') {
          this.bursts.push({
            label: payload.label || '✦',
            x: nx * this.width + (Math.random() - 0.5) * 44,
            y: ny * this.height,
            vy: -(1.8 + Math.random() * 1.2),
            alpha: 1.0,
            scale: 0.9 + Math.random() * 0.35
          });
        }
        break;
      }
    }
  }

  connectAudio(sourceNode, audioCtx) {
    if (!audioCtx || !sourceNode) return;
    if (audioCtx.state === 'suspended') audioCtx.resume();

    // Evita analysers huérfanos al reconectar
    if (this.analyser && this._analyserSrc) {
      try { this._analyserSrc.disconnect(this.analyser); } catch (_) {}
    }

    this.analyser = audioCtx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.55;
    this.analyser.minDecibels = -85;
    this.analyser.maxDecibels = -20;
    sourceNode.connect(this.analyser);
    this._analyserSrc = sourceNode;
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

    this._sampleRate = audioCtx.sampleRate || 44100;
    this._fftSize = this.analyser.fftSize;
    this._buildBandMap();
    this.externalSignal = false;
  }

  disconnectAudio() {
    if (this.analyser && this._analyserSrc) {
      try { this._analyserSrc.disconnect(this.analyser); } catch (_) {}
    }
    this.analyser = null;
    this.freqData = null;
    this._analyserSrc = null;
    this.bpm = 0;
    this._beatTimes.length = 0;
  }

  /* ========================================================================
     EXTRACTOR AUTOMÁTICO DE COLOR (20x20 px)
     ======================================================================== */
  _sampleBufferCanvas(source) {
    if (!source) return;
    try {
      this.sampleCtx.drawImage(source, 0, 0, 20, 20);
      const data = this.sampleCtx.getImageData(0, 0, 20, 20).data;

      let best1 = { score: -1, r: 124, g: 77, b: 255 };
      let best2 = { score: -1, r: 0, g: 229, b: 255 };

      for (let i = 0; i < data.length; i += 16) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        const lum = (max + min) / 510;
        const sat = max === 0 ? 0 : (max - min) / max;
        if (lum < 0.12 || lum > 0.92) continue;
        const score = sat * (0.45 + lum * 0.55);
        if (score > best1.score) best1 = { score, r, g, b };
      }

      for (let i = 0; i < data.length; i += 16) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        const lum = (max + min) / 510;
        const sat = max === 0 ? 0 : (max - min) / max;
        if (lum < 0.15 || lum > 0.92) continue;
        const dist = Math.abs(r - best1.r) + Math.abs(g - best1.g) + Math.abs(b - best1.b);
        const score = sat * (dist / 765);
        if (score > best2.score && dist > 110) best2 = { score, r, g, b };
      }

      if (best1.score > 0) {
        this.targetPrimary = { r: best1.r, g: best1.g, b: best1.b };
        if (best2.score > 0) this.targetSecondary = { r: best2.r, g: best2.g, b: best2.b };
        this.targetTertiary = {
          r: Math.round((this.targetPrimary.r + this.targetSecondary.r) * 0.5),
          g: Math.min(255, Math.round(this.targetSecondary.g * 0.8 + 40)),
          b: Math.min(255, Math.round(this.targetPrimary.b * 0.8 + 40))
        };
        this._syncCssVariables();
      }
    } catch (_) {}
  }

  _syncCssVariables() {
    const pHex = this._rgbToHex(this.targetPrimary);
    const sHex = this._rgbToHex(this.targetSecondary);
    document.documentElement.style.setProperty('--one-primary', pHex);
    document.documentElement.style.setProperty('--one-secondary', sHex);
    this._emit('color', { primary: pHex, secondary: sHex });
  }

  _evaluateBeat(currentBass) {
    let avg = 0;
    for (let i = 0; i < this.beatHistory.length; i++) avg += this.beatHistory[i];
    avg /= this.beatHistory.length;

    this.beatHistory[this.beatIdx] = currentBass;
    this.beatIdx = (this.beatIdx + 1) % this.beatHistory.length;

    if (this.beatCooldown > 0) this.beatCooldown--;

    if (currentBass > 0.42 && currentBass > avg * 1.28 && this.beatCooldown === 0) {
      this.beatCooldown = this.tier.targetFps === 60 ? 10 : 6;
      this._registerBeat(currentBass, performance.now());
    }
  }

  /* ========================================================================
     SHADER WEBGL ESCALABLE POR GAMA (u_quality: 1..4)
     ======================================================================== */
  /* ========================================================================
     v5.8 RESONANCIA: señal determinista a partir del video y su posición
     ======================================================================== */
  _hslToRgb(h, sat, lig) {
    h = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * lig - 1)) * sat;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = lig - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
  }

  _resTime(now) {
    const r = this._res;
    return r.base + (r.playing ? (now - r.at) / 1000 : 0);
  }

  _resUpdate(p) {
    const r = this._res;
    if (p.active === false) { r.active = false; r.playing = false; return; }
    const now = performance.now();
    const vid = String(p.videoId || '');
    if (vid && vid !== r.videoId) {
      // FNV-1a: misma entrada => mismos números en cualquier celular
      let h = 2166136261;
      for (let i = 0; i < vid.length; i++) { h ^= vid.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
      r.videoId = vid;
      r.bpm = 78 + (h % 58);
      r.hue = (h >>> 8) % 360;
      r.sa = 0.8 + ((h >>> 3) % 100) / 100;
      r.sb = ((h >>> 11) % 628) / 100;
      r.sc = ((h >>> 5) % 100) / 100;
      r.lastBeat = -1;
      r.lastPal = -1;
      r.base = 0;
      r.at = now;
    }
    const t = Math.max(0, Number(p.time) || 0);
    const playing = !!p.playing;
    const cur = this._resTime(now);
    if (!r.active || playing !== r.playing || Math.abs(cur - t) > 1.0) r.base = t;
    else r.base = cur + (t - cur) * 0.25;   // corrección suave, sin saltos
    r.at = now;
    r.playing = playing;
    r.active = true;
  }

  // Valores del ritmo en la posición `pos` (segundos). Es una función pura.
  _resSample(pos) {
    const r = this._res;
    const per = 60 / r.bpm;
    const bp = pos / per;
    const idx = Math.floor(bp);
    const ph = bp - idx;
    const bar = ((idx % 4) + 4) % 4;
    const accent = bar === 0 ? 1 : (bar === 2 ? 0.82 : 0.66);
    const kick = Math.exp(-ph * 5.2) * accent;
    const hat = Math.exp(-(((bp * 2) % 1)) * 9);
    const swell = 0.5 + 0.5 * Math.sin(pos * 0.35 * r.sa + r.sb);
    return {
      idx, ph, bar, accent, kick, hat, swell,
      bass: 0.18 + 0.72 * kick,
      mid: 0.16 + 0.28 * swell + 0.12 * kick,
      treble: 0.12 + 0.22 * hat + 0.16 * Math.abs(Math.sin(pos * (1.3 + r.sc)))
    };
  }

  _resApplyPalette(idx) {
    const r = this._res;
    const step = Math.floor(idx / 32);
    if (step === r.lastPal) return;
    r.lastPal = step;
    const hue = r.hue + step * 28;
    this.targetPrimary = this._hslToRgb(hue, 0.85, 0.60);
    this.targetSecondary = this._hslToRgb(hue + 140, 0.90, 0.58);
    this.targetTertiary = this._hslToRgb(hue + 65, 0.80, 0.62);
    this._syncCssVariables();
  }

  _stepResonance(now) {
    const r = this._res;
    const pos = this._resTime(now);
    const v = this._resSample(pos);
    this.bass = v.bass;
    this.mid = v.mid;
    this.treble = v.treble;

    const n = this.spectrum.length;
    for (let i = 0; i < n; i++) {
      const body = 0.10 + 0.50 * (0.5 + 0.5 * Math.sin(pos * (1.7 + 0.13 * i) + i * (0.6 + r.sc)));
      const band = body * (0.35 + 0.65 * (i < n * 0.3 ? v.kick : v.hat * 0.6 + v.swell * 0.4));
      this.spectrum[i] += (band - this.spectrum[i]) * 0.3;
    }

    this._resApplyPalette(v.idx);

    if (v.idx !== r.lastBeat) {
      const consecutive = r.lastBeat >= 0 && v.idx - r.lastBeat <= 2;
      r.lastBeat = v.idx;
      if (consecutive) {
        this._registerBeat(0.55 + 0.45 * v.accent, now);
        if (v.bar === 0) {
          this.ripples.push({
            x: this.width * 0.5,
            y: this.springs.focusY.val * this.height,
            r: 10,
            maxR: Math.max(this.width, this.height) * 0.42,
            alpha: 0.55
          });
        }
      }
    }
  }

  /* ========================================================================
     v5.8 PARTÍCULAS EN GPU (sin estado: la posición sale de semilla + tiempo)
     ======================================================================== */
  _buildGpuParticles(n) {
    const gl = this.gl;
    if (!gl || !this._ptBuf) return;
    // Generador con semilla fija: la partícula #i está en el mismo lugar en todos los celulares
    let a = 0x0E1F2A3B;
    const rnd = () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const data = new Float32Array(n * 4);
    for (let i = 0; i < data.length; i++) data[i] = rnd();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._ptBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    this._ptN = n;
    if (this._quadBuf) gl.bindBuffer(gl.ARRAY_BUFFER, this._quadBuf);
  }

  _initGpuParticles(gl, prec) {
    this._ptProg = null;
    this._ptN = 0;
    try {
      const vs = `
        attribute vec4 a_seed;
        uniform float u_time;
        uniform vec2 u_res;
        uniform float u_bass;
        uniform float u_beat;
        uniform float u_focusY;
        uniform float u_intensity;
        uniform vec2 u_tilt;
        uniform vec3 u_c1;
        uniform vec3 u_c2;
        uniform vec3 u_c3;
        uniform float u_size;
        uniform vec4 u_rip;
        varying vec3 v_col;
        varying float v_a;
        void main() {
          float asp = u_res.x / max(u_res.y, 1.0);
          float z = 0.25 + 0.75 * a_seed.z;
          float y = fract(a_seed.y + u_time * (0.012 + 0.035 * z));
          float x = fract(a_seed.x + 0.06 * sin(u_time * 0.3 * z + a_seed.w * 6.2831) + 0.03 * sin(u_time * 0.17 + y * 6.0));
          vec2 p = vec2(x, y);
          vec2 c = vec2(0.5, 1.0 - u_focusY);
          vec2 d = p - c;
          d.x *= asp;
          float r = length(d);
          vec2 dir = d / max(r, 0.0001);
          float push = (u_beat * 0.05 + u_bass * 0.03) / (0.25 + r);
          p += vec2(dir.x / asp, dir.y) * push;
          float ring = 0.0;
          if (u_rip.w > 0.0) {
            vec2 rd = p - u_rip.xy;
            rd.x *= asp;
            float rl = length(rd);
            ring = smoothstep(0.09, 0.0, abs(rl - u_rip.z)) * u_rip.w;
            vec2 rdir = rd / max(rl, 0.0001);
            p += vec2(rdir.x / asp, rdir.y) * ring * 0.035;
          }
          p += vec2(u_tilt.x, -u_tilt.y) * 0.03 * z;
          gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
          float tw = 0.6 + 0.4 * sin(u_time * (1.0 + a_seed.w * 2.0) + a_seed.x * 40.0);
          v_a = (tw * (0.22 + 0.78 * z) + ring * 0.8) * smoothstep(0.0, 0.08, y) * smoothstep(1.0, 0.92, y) * u_intensity;
          float m = a_seed.w;
          v_col = m < 0.5 ? mix(u_c1, u_c2, m * 2.0) : mix(u_c2, u_c3, (m - 0.5) * 2.0);
          gl_PointSize = (1.4 + 3.6 * z) * u_size * (1.0 + u_beat * 0.6 + ring * 0.8);
        }
      `;
      const fs = `
        precision mediump float;
        varying vec3 v_col;
        varying float v_a;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          float a = smoothstep(0.5, 0.0, d);
          a *= a;
          gl_FragColor = vec4(v_col * a * v_a, a * v_a);
        }
      `;
      const mk = (type, src) => {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
          console.error('ONE particulas: ' + (gl.getShaderInfoLog(sh) || 'error'));
          return null;
        }
        return sh;
      };
      const v = mk(gl.VERTEX_SHADER, vs);
      const f = mk(gl.FRAGMENT_SHADER, fs);
      if (!v || !f) return;
      const prog = gl.createProgram();
      gl.attachShader(prog, v);
      gl.attachShader(prog, f);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        console.error('ONE particulas enlace: ' + (gl.getProgramInfoLog(prog) || 'error'));
        return;
      }
      const U = (n) => gl.getUniformLocation(prog, n);
      this._ptU = {
        time: U('u_time'), res: U('u_res'), bass: U('u_bass'), beat: U('u_beat'),
        focusY: U('u_focusY'), intensity: U('u_intensity'), tilt: U('u_tilt'),
        c1: U('u_c1'), c2: U('u_c2'), c3: U('u_c3'), size: U('u_size'), rip: U('u_rip')
      };
      this._ptSeedLoc = gl.getAttribLocation(prog, 'a_seed');
      this._ptBuf = gl.createBuffer();
      this._ptProg = prog;
      this._buildGpuParticles(this._gpuCount || 800);
    } catch (e) {
      this._ptProg = null;
      this._ptN = 0;
    }
  }

  _ptTime(now) {
    const r = this._res;
    if (!r.active) return this.time;
    if (r.playing) return this._resTime(now);
    return r.base + (now - r.at) / 1000 * 0.12;
  }

  _renderGpuParticles(gl) {
    const U = this._ptU;
    const now = performance.now();
    const sc = this.tier.glScale * this.drsScale;
    gl.useProgram(this._ptProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._ptBuf);
    gl.enableVertexAttribArray(this._ptSeedLoc);
    gl.vertexAttribPointer(this._ptSeedLoc, 4, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    gl.uniform1f(U.time, this._ptTime(now));
    gl.uniform2f(U.res, this.glCanvas.width, this.glCanvas.height);
    gl.uniform1f(U.bass, this.bass);
    gl.uniform1f(U.beat, this.beatPulse);
    gl.uniform1f(U.focusY, this.springs.focusY.val);
    gl.uniform1f(U.intensity, this.springs.intensity.val);
    gl.uniform2f(U.tilt, this.tilt.x, this.tilt.y);
    gl.uniform3f(U.c1, this.primary.r / 255, this.primary.g / 255, this.primary.b / 255);
    gl.uniform3f(U.c2, this.secondary.r / 255, this.secondary.g / 255, this.secondary.b / 255);
    gl.uniform3f(U.c3, this.tertiary.r / 255, this.tertiary.g / 255, this.tertiary.b / 255);
    gl.uniform1f(U.size, Math.max(0.7, sc * 1.6));

    const rp = this.ripples.length ? this.ripples[this.ripples.length - 1] : null;
    if (rp && this.height > 0) {
      gl.uniform4f(U.rip, rp.x / Math.max(this.width, 1), 1 - rp.y / Math.max(this.height, 1),
        rp.r / Math.max(this.height, 1), Math.max(0, Math.min(1, rp.alpha)));
    } else {
      gl.uniform4f(U.rip, 0.5, 0.5, 0, 0);
    }

    gl.drawArrays(gl.POINTS, 0, this._ptN);

    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(this._ptSeedLoc);
    gl.useProgram(this.glProgram);
    if (this._quadBuf) gl.bindBuffer(gl.ARRAY_BUFFER, this._quadBuf);
  }

  _glReady() {
    return !!(this.gl && this.glProgram && !this._glLost && !this.gl.isContextLost());
  }

  _initWebGL() {
    const gl = this.gl || this.glCanvas.getContext('webgl', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'default'
    });
    if (!gl) {
      this.renderMode = 'canvas2d';
      return false;
    }
    this.gl = gl;
    try {
      if (this._wideGamut && 'drawingBufferColorSpace' in gl) gl.drawingBufferColorSpace = 'display-p3';
    } catch (e) {}
    if (gl.isContextLost()) {
      this._glLost = true;
      return false;
    }

    // highp si la GPU lo soporta (evita artefactos del grano en mediump)
    const hp = gl.getShaderPrecisionFormat
      ? gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)
      : null;
    const prec = hp && hp.precision > 0 ? 'highp' : 'mediump';

    const vsSource = `
      attribute vec2 a_pos;
      void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
    `;

    const fsSource = `
      precision ${prec} float;
      uniform float u_time;
      uniform vec2 u_res;
      uniform vec3 u_c1;
      uniform vec3 u_c2;
      uniform vec3 u_c3;
      uniform float u_bass;
      uniform float u_mid;
      uniform float u_treble;
      uniform float u_beat;
      uniform float u_focusY;
      uniform float u_intensity;
      uniform vec2 u_touch;
      uniform float u_touchForce;
      uniform vec2 u_tilt;
      uniform float u_quality;
      uniform float u_sat;

      void main() {
        vec2 uv = gl_FragCoord.xy / u_res.xy;
        float aspect = u_res.x / max(u_res.y, 1.0);
        vec2 p = vec2((uv.x - 0.5) * aspect - u_tilt.x * 0.06, (1.0 - uv.y) - u_focusY - u_tilt.y * 0.06);

        vec2 tp = vec2((u_touch.x - 0.5) * aspect, u_touch.y - u_focusY);
        float tDist = length(p - tp);
        float touchGlow = exp(-tDist * 4.5) * u_touchForce;

        float t = u_time * 0.55;
        vec2 q = vec2(
          sin(p.x * 2.6 + t + u_bass * 1.8),
          cos(p.y * 2.4 - t * 0.9)
        );

        vec2 flow = q * 0.11;

        if (u_quality >= 1.5) {
          vec2 r = vec2(
            cos((p.x + q.y) * 3.4 - t * 1.1 + u_mid * 2.0),
            sin((p.y + q.x) * 3.2 + t * 0.8)
          );
          flow += r * 0.08;
        }

        if (u_quality >= 3.5) {
          vec2 s = vec2(
            sin((p.y - q.x) * 5.2 + t * 1.4),
            cos((p.x - q.y) * 4.8 - t * 1.3)
          );
          flow += s * 0.035;
        }

        float d = length(p + flow * (0.65 + u_bass * 0.95));
        float aura = smoothstep(0.90 + u_bass * 0.28, 0.02, d);
        float core = smoothstep(0.38 + u_beat * 0.16, 0.0, d);

        float shock = 0.0;
        if (u_quality >= 1.5) {
          float ringRadius = 0.14 + (1.0 - u_beat) * 0.52;
          shock = smoothstep(0.055, 0.0, abs(d - ringRadius)) * u_beat * 0.5;
        }

        float m1 = clamp(0.5 + 0.5 * sin(p.x * 2.2 + q.x * 2.5 + t), 0.0, 1.0);
        float m2 = clamp(0.5 + 0.5 * cos(p.y * 2.5 + q.y * 2.2 - t * 0.7), 0.0, 1.0);

        vec3 col = mix(u_c1, u_c2, m1);
        col = mix(col, u_c3, m2 * 0.42 + u_treble * 0.25);

        if (u_quality >= 3.5) {
          float edgeGlow = smoothstep(0.55, 0.12, abs(d - 0.42)) * (0.14 + u_treble * 0.22);
          col += u_c3 * edgeGlow;
        }

        vec3 bg = vec3(0.020, 0.020, 0.032);
        vec3 finalCol = bg
          + col * (aura * 0.54 + core * 0.36 + shock) * u_intensity
          + u_c2 * touchGlow * 0.45;

        if (u_quality >= 3.5) {
          // Halo suave tipo "bloom" en gama alta
          float halo = smoothstep(1.25, 0.15, d) * (0.10 + u_bass * 0.12);
          finalCol += col * halo * u_intensity;
        }

        if (u_quality >= 2.5) {
          float grain = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.008;
          finalCol = max(vec3(0.0), finalCol + grain);
        }

        float lum = dot(finalCol, vec3(0.299, 0.587, 0.114));
        finalCol = max(vec3(0.0), mix(vec3(lum), finalCol, u_sat));

        gl_FragColor = vec4(finalCol, 1.0);
      }
    `;

    const compile = (type, src) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.error('ONE shader: ' + (gl.getShaderInfoLog(sh) || 'error de compilación'));
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, vsSource);
    const fs = compile(gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) {
      this.glProgram = null;
      this.renderMode = 'canvas2d';
      return false;
    }

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('ONE shader link: ' + (gl.getProgramInfoLog(prog) || 'error de enlace'));
      gl.deleteProgram(prog);
      this.glProgram = null;
      this.renderMode = 'canvas2d';
      return false;
    }
    gl.useProgram(prog);
    this.glProgram = prog;
    this.renderMode = 'webgl';

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);

    const posLoc = gl.getAttribLocation(prog, 'a_pos');
    this._quadBuf = buf;
    this._posLoc = posLoc;
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    this.uniforms = {
      time: gl.getUniformLocation(prog, 'u_time'),
      res: gl.getUniformLocation(prog, 'u_res'),
      c1: gl.getUniformLocation(prog, 'u_c1'),
      c2: gl.getUniformLocation(prog, 'u_c2'),
      c3: gl.getUniformLocation(prog, 'u_c3'),
      bass: gl.getUniformLocation(prog, 'u_bass'),
      mid: gl.getUniformLocation(prog, 'u_mid'),
      treble: gl.getUniformLocation(prog, 'u_treble'),
      beat: gl.getUniformLocation(prog, 'u_beat'),
      focusY: gl.getUniformLocation(prog, 'u_focusY'),
      intensity: gl.getUniformLocation(prog, 'u_intensity'),
      touch: gl.getUniformLocation(prog, 'u_touch'),
      touchForce: gl.getUniformLocation(prog, 'u_touchForce'),
      tilt: gl.getUniformLocation(prog, 'u_tilt'),
      quality: gl.getUniformLocation(prog, 'u_quality'),
      sat: gl.getUniformLocation(prog, 'u_sat')
    };
    this._initGpuParticles(gl, prec);
    return true;
  }

  resize() {
    if (!this.hudCanvas) return;
    const prevW = this.width || window.innerWidth;
    const prevH = this.height || window.innerHeight;

    this.dpr = Math.min(window.devicePixelRatio || 1, this.tier.dprCap);
    this.width = window.innerWidth;
    this.height = window.innerHeight;

    for (let i = 0; i < this.particles.length; i++) {
      this.particles[i].x = (this.particles[i].x / prevW) * this.width;
      this.particles[i].y = (this.particles[i].y / prevH) * this.height;
    }

    this.hudCanvas.width = Math.round(this.width * this.dpr);
    this.hudCanvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this._applyGlScale();
  }

  _initParticles(count) {
    this.particles = Array.from({ length: count }, () => {
      const z = 0.25 + Math.random() * 0.75;
      return {
        x: Math.random() * (this.width || 360),
        y: Math.random() * (this.height || 800),
        vx: (Math.random() - 0.5) * 0.5,
        vy: -(0.3 + Math.random() * 0.6) * z,
        z,
        size: 1.1 + z * 2.1
      };
    });
  }

  _stepSpring(s, dtScale) {
    const k = this.tier.targetFps === 60 ? 0.09 : 0.14;
    const d = this.tier.targetFps === 60 ? 0.75 : 0.72;
    const force = (s.target - s.val) * k;
    s.vel = (s.vel + force) * d;
    s.val += s.vel * (this.tier.targetFps === 60 ? dtScale : 1);
  }

  _roundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  _hexToRgb(hex) {
    const num = parseInt(hex.replace('#', ''), 16);
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  _rgbToHex(c) {
    const toH = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return `#${toH(c.r)}${toH(c.g)}${toH(c.b)}`;
  }

  _lerpRgb(c, t, k) {
    c.r += (t.r - c.r) * k;
    c.g += (t.g - c.g) * k;
    c.b += (t.b - c.b) * k;
  }

  _rgba(c, a) {
    return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${a})`;
  }

  /* ========================================================================
     ACTUALIZACIÓN FÍSICA
     ======================================================================== */
  _updatePhysics(dtScale) {
    const w = this.width;
    const h = this.height;
    const cx = w * 0.5;
    const cy = this.springs.focusY.val * h;
    const musicVis = this.springs.musicVis.val;
    const kick = this.springs.beatKick.val;

    this.tilt.x += (this.tilt.targetX - this.tilt.x) * 0.1;
    this.tilt.y += (this.tilt.targetY - this.tilt.y) * 0.1;

    if (this.hasCover && this.coverAlpha < 1) {
      this.coverAlpha = Math.min(1, this.coverAlpha + 0.08 * dtScale);
    }

    const tx = this.touch.x * w;
    const ty = this.touch.y * h;

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.vy -= 0.016 * p.z * (1 + this.bass * 1.5) * dtScale;

      if (musicVis > 0.05) {
        const dx = cx - p.x;
        const dy = cy - p.y;
        const dist = Math.hypot(dx, dy) + 1;
        const nx = dx / dist;
        const ny = dy / dist;

        const targetOrbit = 95 + p.z * 95;
        const radialPull = (dist - targetOrbit) * 0.00025 * musicVis * dtScale;
        const swirl = (0.045 + this.mid * 0.08) * p.z * musicVis * dtScale;

        p.vx += (nx * radialPull - ny * swirl);
        p.vy += (ny * radialPull + nx * swirl);

        if (kick > 0.04 && dist < 260) {
          const blast = (1 - dist / 260) * kick * 2.8 * p.z;
          p.vx -= nx * blast;
          p.vy -= ny * blast;
        }
      }

      if (this.touch.force > 0.04) {
        const tdx = tx - p.x;
        const tdy = ty - p.y;
        const tdist = Math.hypot(tdx, tdy) + 1;
        if (tdist < 210) {
          const falloff = (1 - tdist / 210) * this.touch.force;
          const tnx = tdx / tdist;
          const tny = tdy / tdist;
          p.vx += (-tny * 0.6 + tnx * 0.12) * falloff;
          p.vy += (tnx * 0.6 + tny * 0.12) * falloff;
        }
      }

      p.vx *= 0.935;
      p.vy *= 0.935;
      p.x += p.vx * dtScale;
      p.y += p.vy * dtScale;

      if (p.y < -16) { p.y = h + 16; p.x = Math.random() * w; }
      if (p.y > h + 16) { p.y = -16; p.x = Math.random() * w; }
      if (p.x < -16) p.x = w + 16;
      if (p.x > w + 16) p.x = -16;
    }

    // Cuerda Física de Hooke
    const k = 0.05;
    const damp = 0.95;
    const spread = 0.24;

    for (let i = 1; i < this.stringCount - 1; i++) {
      const node = this.stringNodes[i];
      const specEnergy = (this.spectrum[i % this.tier.fftBands] || 0) * this.bass;
      const drive = Math.sin(i * 0.35 + this.time * 3.0) * specEnergy * 0.5;
      const ay = -k * node.y + drive;
      node.vy = (node.vy + ay) * damp;
      node.y += node.vy;
    }

    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < this.stringCount - 1; i++) {
        this._leftDeltas[i] = spread * (this.stringNodes[i].y - this.stringNodes[i - 1].y);
        this._rightDeltas[i] = spread * (this.stringNodes[i].y - this.stringNodes[i + 1].y);
      }
      for (let i = 1; i < this.stringCount - 1; i++) {
        this.stringNodes[i - 1].vy += this._leftDeltas[i];
        this.stringNodes[i + 1].vy += this._rightDeltas[i];
        this.stringNodes[i - 1].y += this._leftDeltas[i] * 0.5;
        this.stringNodes[i + 1].y += this._rightDeltas[i] * 0.5;
      }
    }
    this.stringNodes[0].y = 0;
    this.stringNodes[this.stringCount - 1].y = 0;

    // Nodos de Sala con repulsión blanda
    const count = this.roomNodes.length;
    if (count > 0) {
      const nodeYBase = this.mode === 'CINEMA' ? cy + (w - 32) * 0.36 : cy + 128;

      for (let i = 0; i < count; i++) {
        const n = this.roomNodes[i];
        const offset = (i - (count - 1) / 2) * 60;
        const arcY = Math.abs(i - (count - 1) / 2) * 6;
        const anchorX = cx + offset + this.tilt.x * 16;
        const anchorY = nodeYBase + arcY + Math.sin(this.time * 1.7 + i) * 3.5 + this.tilt.y * 16;

        n.vx += (anchorX - n.x) * 0.08;
        n.vy += (anchorY - n.y) * 0.08;

        if (this.touch.force > 0.1) {
          const tdx = n.x - tx;
          const tdy = n.y - ty;
          const tdist = Math.hypot(tdx, tdy) || 1;
          if (tdist < 72) {
            const push = (72 - tdist) * 0.07 * this.touch.force;
            n.vx += (tdx / tdist) * push;
            n.vy += (tdy / tdist) * push;
          }
        }
      }

      for (let i = 0; i < count; i++) {
        for (let j = i + 1; j < count; j++) {
          const a = this.roomNodes[i];
          const b = this.roomNodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 1;
          const minDist = 50;
          if (dist < minDist) {
            const force = (minDist - dist) * 0.16;
            const rx = (dx / dist) * force;
            const ry = (dy / dist) * force;
            a.vx -= rx; a.vy -= ry;
            b.vx += rx; b.vy += ry;
          }
        }
      }

      for (let i = 0; i < count; i++) {
        const n = this.roomNodes[i];
        n.vx *= 0.78;
        n.vy *= 0.78;
        n.x += n.vx;
        n.y += n.vy;
        n.scale += (1.0 - n.scale) * 0.18;
        n.pulse += ((n.speaking ? 1 : 0) - n.pulse) * 0.2;
      }
    }
  }

  _update(now, dtScale) {
    this.time += 0.032 * dtScale;
    this.frameCount++;

    // Protección térmica automática (solo puede descender por seguridad)
    this._fpsFrames++;
    if (now - this._lastFpsTime >= 650) {
      this.fps = Math.min(this.tier.targetFps, Math.round((this._fpsFrames * 1000) / (now - this._lastFpsTime)));
      this._fpsFrames = 0;
      this._lastFpsTime = now;

      const minAcceptable = this.tier.targetFps === 60 ? 46 : 24;
      const healthy = this.fps >= this.tier.targetFps * 0.95;

      if (this.fps < minAcceptable) {
        this._goodWindows = 0;
        this._stableWindows = 0;
        if (this.drsScale > this._drsMin + 0.001) {
          // 1º baja la resolución del shader (suave); 2º, si no alcanza, baja de gama
          this.drsScale = Math.max(this._drsMin, this.drsScale - 0.08);
          this._applyGlScale();
          this.lowFpsStreak = 0;
        } else {
          this.lowFpsStreak++;
          if (this.lowFpsStreak >= 3) {
            this._downgradeTier();
          }
        }
      } else {
        this.lowFpsStreak = 0;
        if (healthy) {
          this._goodWindows++;
          this._stableWindows++;
          if (this.drsScale < 1 && this._goodWindows >= 8) {
            this.drsScale = Math.min(1, this.drsScale + 0.04);
            this._applyGlScale();
            this._goodWindows = 0;
          }
          // Recuperación de gama con histéresis creciente (se rinde tras 4 bajadas)
          if (this.drsScale >= 1 && this._downgrades > 0 && this._downgrades < 4 &&
              this._stableWindows >= 30 * (1 + this._downgrades)) {
            this._stableWindows = 0;
            this._upgradeTier();
          }
        } else {
          this._goodWindows = 0;
        }
      }
    }

    if (this.visualSource && this.frameCount % 8 === 0) {
      this._sampleBufferCanvas(this.visualSource);
    }

    const colorSpeed = this.tier.targetFps === 60 ? 0.06 : 0.1;
    this._lerpRgb(this.primary, this.targetPrimary, colorSpeed);
    this._lerpRgb(this.secondary, this.targetSecondary, colorSpeed);
    this._lerpRgb(this.tertiary, this.targetTertiary, colorSpeed);

    for (const key in this.springs) {
      this._stepSpring(this.springs[key], dtScale);
    }

    this.beatPulse *= this.tier.targetFps === 60 ? 0.89 : 0.83;
    if (!this.touch.active) this.touch.force *= this.tier.targetFps === 60 ? 0.92 : 0.87;

    // Reloj de beat (mantiene el pulso si el detector se pierde un momento)
    this._stepBeatClock(now);

    // Procesamiento de audio FFT o respaldo procedural anti-CORS
    const mediaPlaying = this._attachedMedia &&
      !this._attachedMedia.paused &&
      !this._attachedMedia.ended &&
      this._attachedMedia.currentTime > 0;

    if (this._res.active && this._res.playing) {
      this._stepResonance(now);
    } else if (this.analyser && this.freqData && !this._corsFallbackActive) {
      this.analyser.getByteFrequencyData(this.freqData);
      const d = this.freqData;
      const r = this._bandRanges;
      const bE = this._rangeEnergy(d, r.bass);
      const mE = this._rangeEnergy(d, r.mid) * 1.5;
      const tE = this._rangeEnergy(d, r.treble) * 2.2;

      if (mediaPlaying && (bE + mE + tE) === 0) {
        this._silentFrames++;
        if (this._silentFrames > 25) {
          this._corsFallbackActive = true;
        }
      } else {
        this._silentFrames = 0;
      }

      this.bass = Math.min(1, bE);
      this.mid = Math.min(1, mE);
      this.treble = Math.min(1, tE);

      const flux = this._fillLogSpectrum(d);
      this._detectOnset(flux, now);
    } else if (this._corsFallbackActive && mediaPlaying) {
      const mt = this._attachedMedia.currentTime;
      const beatWave = Math.pow(Math.max(0, Math.sin(mt * 6.8)), 3);
      this.bass = 0.22 + beatWave * 0.62;
      this.mid = 0.18 + Math.abs(Math.sin(mt * 4.2)) * 0.45;
      this.treble = 0.14 + Math.abs(Math.cos(mt * 9.5)) * 0.38;
      this._evaluateBeat(this.bass);

      for (let i = 0; i < this.spectrum.length; i++) {
        const band = 0.12 + Math.abs(Math.sin(mt * 5.2 + i * 0.42)) * (0.35 + beatWave * 0.45);
        this.spectrum[i] += (band - this.spectrum[i]) * 0.25;
      }
    } else if (!this.externalSignal) {
      const idleWave = 0.13 + 0.07 * Math.sin(this.time * 1.1);
      this.bass += (idleWave - this.bass) * 0.1;
      this.mid += (idleWave * 0.8 - this.mid) * 0.1;
      this.treble += (idleWave * 0.6 - this.treble) * 0.1;
      for (let i = 0; i < this.spectrum.length; i++) {
        const target = 0.05 + 0.05 * Math.sin(i * 0.35 + this.time * 1.4);
        this.spectrum[i] += (target - this.spectrum[i]) * 0.12;
      }
    }

    // Actualización suave de Peak-Hold en espectro
    const peakDecay = this.tier.targetFps === 60 ? 0.014 : 0.026;
    for (let i = 0; i < this.tier.fftBands; i++) {
      if (this.spectrum[i] >= this.spectrumPeaks[i]) {
        this.spectrumPeaks[i] = this.spectrum[i];
      } else {
        this.spectrumPeaks[i] = Math.max(0, this.spectrumPeaks[i] - peakDecay);
      }
    }

    // Física con paso fijo (~60 Hz): misma sensación en 30 y 60 FPS
    this._physAcc += dtScale;
    let steps = 0;
    while (this._physAcc >= 0.85 && steps < 4) {
      this._updatePhysics(1);
      this._physAcc -= 1;
      steps++;
    }
    if (steps >= 4) this._physAcc = 0;
    this._markBootOkIfStable();
  }

  /* ===== AUDIO v5.4: bandas por Hz, espectro logarítmico, flujo espectral y BPM ===== */

  _buildBandMap() {
    const sr = this._sampleRate || 44100;
    const fft = this._fftSize || 1024;
    const binHz = sr / fft;
    const nBins = fft / 2;
    const toBin = (hz) => Math.max(1, Math.min(nBins - 1, Math.round(hz / binHz)));

    this._bandRanges = {
      bass: [toBin(40), toBin(200)],
      mid: [toBin(200), toBin(4000)],
      treble: [toBin(4000), toBin(14000)]
    };

    const n = this.tier.fftBands;
    const fMin = 50;
    const fMax = Math.min(16000, sr / 2 - binHz);
    const ratio = fMax / fMin;
    this._bandCount = n;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this._cosB[i] = Math.cos(a);
      this._sinB[i] = Math.sin(a);
    }
    this._binLo = new Int16Array(n);
    this._binHi = new Int16Array(n);
    this._binPos = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const f0 = fMin * Math.pow(ratio, i / n);
      const f1 = fMin * Math.pow(ratio, (i + 1) / n);
      const b0 = Math.max(1, Math.floor(f0 / binHz));
      const b1 = Math.min(nBins, Math.max(b0 + 1, Math.ceil(f1 / binHz)));
      this._binLo[i] = b0;
      this._binHi[i] = b1;
      this._binPos[i] = Math.sqrt(f0 * f1) / binHz;
    }
  }

  _rangeEnergy(d, range) {
    const lo = range[0], hi = range[1];
    let s = 0;
    for (let b = lo; b <= hi; b++) s += d[b];
    return s / ((hi - lo + 1) * 255);
  }

  // Llena this.spectrum en escala log y devuelve el flujo espectral (0..~1)
  _fillLogSpectrum(d) {
    const n = this._bandCount;
    const lo = this._binLo, hi = this._binHi, pos = this._binPos;
    const last = d.length - 1;
    let flux = 0;
    for (let i = 0; i < n; i++) {
      let v;
      if (hi[i] - lo[i] <= 1) {
        const p = pos[i];
        const i0 = Math.min(last, p | 0);
        const fr = p - i0;
        v = (d[i0] * (1 - fr) + d[Math.min(last, i0 + 1)] * fr) / 255;
      } else {
        let s = 0;
        for (let b = lo[i]; b < hi[i]; b++) s += d[b];
        v = s / ((hi[i] - lo[i]) * 255);
      }
      v = Math.min(1, v * (0.85 + 0.55 * i / n));

      const diff = v - this._prevSpec[i];
      if (diff > 0) flux += diff * (1 - 0.7 * i / n);
      this._prevSpec[i] = v;

      // Ataque rápido, caída lenta (visual)
      const cur = this.spectrum[i];
      this.spectrum[i] = cur + (v - cur) * (v > cur ? 0.6 : 0.25);
    }
    return flux / n;
  }

  _detectOnset(flux, now) {
    const h = this._fluxHistory;
    let mean = 0;
    for (let i = 0; i < h.length; i++) mean += h[i];
    mean /= h.length;
    h[this._fluxIdx] = flux;
    this._fluxIdx = (this._fluxIdx + 1) % h.length;

    if (flux > mean * 1.6 + 0.012 && this.bass > 0.2 && now - this._lastBeatTs > 230) {
      this._registerBeat(Math.min(1, this.bass + flux * 2), now);
    }
  }

  _registerBeat(strength, now) {
    this.beatPulse = 1.0;
    this.springs.beatKick.vel = 0.24;
    this._pluckStringAt(0.5, 14 * strength);
    for (let i = 0; i < this.roomNodes.length; i++) {
      this.roomNodes[i].vy -= 1.6 * strength;
    }
    this._trackBpm(now);
    this._emit('beat', { bass: strength, bpm: Math.round(this.bpm) });
  }

  _trackBpm(now) {
    const t = this._beatTimes;
    t.push(now);
    if (t.length > 16) t.shift();
    this._lastBeatTs = now;

    // Corrección de fase del reloj interno
    let p = this.beatPhase > 0.5 ? this.beatPhase - 1 : this.beatPhase;
    p *= 0.6;
    this.beatPhase = p < 0 ? p + 1 : p;

    if (t.length < 6) return;
    const iv = [];
    for (let i = 1; i < t.length; i++) {
      const dt = t[i] - t[i - 1];
      if (dt >= 250 && dt <= 1500) iv.push(dt);
    }
    if (iv.length < 4) return;
    iv.sort((a, b) => a - b);
    let bpm = 60000 / iv[iv.length >> 1];
    while (bpm < 70) bpm *= 2;
    while (bpm > 180) bpm /= 2;
    this.bpm = this.bpm ? this.bpm * 0.8 + bpm * 0.2 : bpm;
  }

  // Reloj de beat: mantiene el pulso si el detector se pierde un momento
  _stepBeatClock(now) {
    if (this.bpm > 0 && now - this._lastBeatTs > 3000) {
      this.bpm = 0;
      this._beatTimes.length = 0;
    }
    if (this.bpm <= 0) { this._phaseTs = now; return; }

    const beatMs = 60000 / this.bpm;
    const dt = this._phaseTs ? now - this._phaseTs : 0;
    this._phaseTs = now;
    this.beatPhase += dt / beatMs;
    if (this.beatPhase >= 1) {
      this.beatPhase -= 1;
      const gap = now - this._lastBeatTs;
      if (gap > beatMs * 1.5 && gap < 3000) {
        this.beatPulse = Math.max(this.beatPulse, 0.55);
        this.springs.beatKick.vel = Math.max(this.springs.beatKick.vel, 0.12);
      }
    }
  }

  /* ========================================================================
     ESTABILIDAD v5.5: guardia de arranque (OTA) y fondo de respaldo
     ======================================================================== */
  _bindBootGuard() {
    if (this._bootGuardBound || typeof window === 'undefined') return;
    this._bootGuardBound = true;

    const fail = (msg) => {
      if (this._bootVerified) return;
      try {
        if (window.OneEngineBridge && window.OneEngineBridge.reportBootFailure) {
          window.OneEngineBridge.reportBootFailure(String(msg || 'error').slice(0, 200));
        }
      } catch (_) {}
    };
    window.addEventListener('error', (e) => fail(e && e.message));
    window.addEventListener('unhandledrejection', (e) => fail(e && e.reason));
  }

  // Tras ~90 frames sin errores, avisa a Java que este motor (OTA) es estable
  _markBootOkIfStable() {
    if (this._bootVerified || this.frameCount < 90) return;
    this._bootVerified = true;
    try {
      if (window.OneEngineBridge && window.OneEngineBridge.markBootOk) {
        window.OneEngineBridge.markBootOk();
      }
    } catch (_) {}
  }

  // Si no hay WebGL (o el shader falló), el fondo se pinta en canvas 2D
  _renderFallbackBackground(ctx, w, h, fy) {
    ctx.fillStyle = '#050508';
    ctx.fillRect(0, 0, w, h);
    const k = this.springs.intensity.val;
    const r = Math.max(w, h) * (0.55 + this.bass * 0.25);
    const g = ctx.createRadialGradient(w * 0.5, fy, 0, w * 0.5, fy, r);
    g.addColorStop(0, this._rgba(this.primary, 0.38 * k));
    g.addColorStop(0.5, this._rgba(this.secondary, 0.12 * k));
    g.addColorStop(1, 'rgba(5, 5, 8, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // Resolución del shader = escala de la gama x escala dinámica
  _applyGlScale() {
    if (!this.glCanvas) return;
    const sc = this.tier.glScale * this.drsScale;
    this.glCanvas.width = Math.max(120, Math.round(this.width * sc));
    this.glCanvas.height = Math.max(200, Math.round(this.height * sc));
    if (this.gl && !this._glLost) this.gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
  }

  // Partículas agrupadas por color/opacidad: 1 fill por lote en vez de 1-2 por partícula
  _renderParticles(ctx, c1, c2) {
    if (this._ptProg && this._ptN > 0 && this._glReady()) return;
    const parts = this.particles;
    const n = parts.length;
    const tiltX = this.tilt.x * 26;
    const tiltY = this.tilt.y * 26;
    const rm = 0.85 + this.treble * 0.7;
    const TWO_PI = Math.PI * 2;

    if (this.tier.particleGlow) {
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = parts[i];
        if (p.z <= 0.62) continue;
        const px = p.x + tiltX * p.z;
        const py = p.y + tiltY * p.z;
        const r = p.size * rm * 2.4;
        ctx.moveTo(px + r, py);
        ctx.arc(px, py, r, 0, TWO_PI);
      }
      ctx.fillStyle = this._rgba(c2, 0.14);
      ctx.fill();
    }

    const edges = [0, 0.45, 0.55, 0.7, 1.01];
    for (let b = 0; b < 4; b++) {
      const zLo = edges[b];
      const zHi = edges[b + 1];
      let any = false;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = parts[i];
        if (p.z < zLo || p.z >= zHi) continue;
        const px = p.x + tiltX * p.z;
        const py = p.y + tiltY * p.z;
        const r = p.size * rm;
        ctx.moveTo(px + r, py);
        ctx.arc(px, py, r, 0, TWO_PI);
        any = true;
      }
      if (!any) continue;
      const zMid = (Math.max(zLo, 0.25) + Math.min(zHi, 1)) * 0.5;
      ctx.fillStyle = this._rgba(zMid > 0.55 ? c2 : c1, 0.22 + zMid * 0.5);
      ctx.fill();
    }
  }

  _renderWebGL() {
    if (!this._glReady()) return;
    const gl = this.gl;

    gl.uniform1f(this.uniforms.time, this.time);
    gl.uniform2f(this.uniforms.res, this.glCanvas.width, this.glCanvas.height);
    gl.uniform3f(this.uniforms.c1, this.primary.r / 255, this.primary.g / 255, this.primary.b / 255);
    gl.uniform3f(this.uniforms.c2, this.secondary.r / 255, this.secondary.g / 255, this.secondary.b / 255);
    gl.uniform3f(this.uniforms.c3, this.tertiary.r / 255, this.tertiary.g / 255, this.tertiary.b / 255);
    gl.uniform1f(this.uniforms.bass, this.bass);
    gl.uniform1f(this.uniforms.mid, this.mid);
    gl.uniform1f(this.uniforms.treble, this.treble);
    gl.uniform1f(this.uniforms.beat, this.beatPulse);
    gl.uniform1f(this.uniforms.focusY, this.springs.focusY.val);
    gl.uniform1f(this.uniforms.intensity, this.springs.intensity.val);
    gl.uniform2f(this.uniforms.touch, this.touch.x, this.touch.y);
    gl.uniform1f(this.uniforms.touchForce, this.touch.force);
    gl.uniform2f(this.uniforms.tilt, this.tilt.x, this.tilt.y);
    gl.uniform1f(this.uniforms.quality, this.tier.shaderLevel);
    gl.uniform1f(this.uniforms.sat, this._wideGamut ? 1.16 : 1.06);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._quadBuf);
    gl.enableVertexAttribArray(this._posLoc);
    gl.vertexAttribPointer(this._posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (this._ptProg && this._ptN > 0) this._renderGpuParticles(gl);
  }

  _renderPhysicalString(ctx, w, baseY, c1, c2, alpha) {
    if (alpha <= 0.02) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    const stepX = w / (this.stringCount - 1);

    if (this.tier.stringGlow) {
      ctx.beginPath();
      ctx.strokeStyle = this._rgba(c1, 0.25);
      ctx.lineWidth = 6;
      for (let i = 0; i < this.stringCount; i++) {
        const x = i * stepX;
        const y = baseY + this.stringNodes[i].y;
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    if (this.tier.harmonicLayers >= 3) {
      ctx.beginPath();
      ctx.strokeStyle = this._rgba(c1, 0.35);
      ctx.lineWidth = 1.3;
      for (let i = 0; i < this.stringCount; i++) {
        const x = i * stepX;
        const y = baseY - this.stringNodes[i].y * 0.55;
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.strokeStyle = this._rgba(c2, 0.88);
    ctx.lineWidth = 2.2;
    for (let i = 0; i < this.stringCount; i++) {
      const x = i * stepX;
      const y = baseY + this.stringNodes[i].y;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  _renderVectorLayer(dtScale = 1) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const c1 = this.primary;
    const c2 = this.secondary;
    const c3 = this.tertiary;
    const fy = this.springs.focusY.val * h;
    const kick = this.springs.beatKick.val;

    ctx.clearRect(0, 0, w, h);
    if (!this._glReady()) this._renderFallbackBackground(ctx, w, h, fy);

    // 1. Partículas Magnéticas (en lotes: pocos fills por frame)
    this._renderParticles(ctx, c1, c2);

    // 2. Onda de Transición Cromática (Track Sweep)
    for (let i = this.sweeps.length - 1; i >= 0; i--) {
      const sw = this.sweeps[i];
      sw.r += 16 * dtScale;
      sw.alpha *= Math.pow(0.93, dtScale);
      if (sw.alpha < 0.02 || sw.r > sw.maxR) {
        this.sweeps.splice(i, 1);
        continue;
      }
      ctx.beginPath();
      ctx.arc(w * 0.5, fy, sw.r, 0, Math.PI * 2);
      ctx.strokeStyle = this._rgba(c2, sw.alpha * 0.65);
      ctx.lineWidth = 3.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(w * 0.5, fy, Math.max(4, sw.r - 14), 0, Math.PI * 2);
      ctx.strokeStyle = this._rgba(c1, sw.alpha * 0.45);
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 3. Cuerda Física de Hooke
    const stringAlpha = Math.max(this.springs.musicVis.val, this.springs.miniVis.val);
    this._renderPhysicalString(ctx, w, fy + this.tilt.y * 8, c1, c2, stringAlpha);

    // 4. MODO MUSIC: Núcleo + Carátula Física + Espectro + Peak-Hold
    const mAlpha = this.springs.musicVis.val;
    if (mAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, mAlpha));

      const floatX = Math.sin(this.time * 0.8) * 3.5;
      const floatY = Math.cos(this.time * 1.1) * 3.5;
      const coreX = w * 0.5 + this.tilt.x * 11 + floatX;
      const coreY = fy + this.tilt.y * 11 + floatY;
      const baseR = 56 + this.bass * 22 + kick * 24;

      if (this.tier.shaderLevel >= 2) {
        ctx.beginPath();
        ctx.arc(coreX, coreY, baseR + 14 + this.mid * 12, 0, Math.PI * 2);
        ctx.strokeStyle = this._rgba(c1, 0.24);
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // Disco base interior
      const innerR = baseR - 6;
      ctx.beginPath();
      ctx.arc(coreX, coreY, innerR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10, 10, 18, 0.58)';
      ctx.fill();

      // Carátula circular pre-cacheada con reacción elástica al beat
      if (this.hasCover) {
        const popScale = this.springs.coverPop.val + kick * 0.08;
        const drawR = (innerR - 3) * popScale;
        ctx.save();
        ctx.globalAlpha *= this.coverAlpha;
        ctx.drawImage(
          this.coverCache,
          coreX - drawR + this.tilt.x * 4,
          coreY - drawR + this.tilt.y * 4,
          drawR * 2,
          drawR * 2
        );
        ctx.restore();
      }

      // Aro de cristal exterior sobre la portada
      ctx.beginPath();
      ctx.arc(coreX, coreY, innerR, 0, Math.PI * 2);
      ctx.strokeStyle = this._rgba(c2, 0.52 + this.beatPulse * 0.42);
      ctx.lineWidth = 1.8;
      ctx.stroke();

      const bands = this.tier.fftBands;
      const rotOffset = this.time * 0.18;
      const cB = this._cosB, sB = this._sinB;
      const cR = Math.cos(rotOffset), sR = Math.sin(rotOffset);
      const cI = Math.cos(rotOffset * 1.4), sI = Math.sin(rotOffset * 1.4);
      ctx.lineWidth = bands >= 48 ? 2.1 : 2.5;
      ctx.lineCap = 'round';

      // Lote 1: Bandas pares
      ctx.beginPath();
      for (let i = 0; i < bands; i += 2) {
        const barLen = 4 + this.spectrum[i] * 44;
        const cosA = cB[i] * cR - sB[i] * sR;
        const sinA = sB[i] * cR + cB[i] * sR;
        ctx.moveTo(coreX + cosA * baseR, coreY + sinA * baseR);
        ctx.lineTo(coreX + cosA * (baseR + barLen), coreY + sinA * (baseR + barLen));
      }
      ctx.strokeStyle = this._rgba(c2, 0.88);
      ctx.stroke();

      // Lote 2: Bandas impares
      ctx.beginPath();
      for (let i = 1; i < bands; i += 2) {
        const barLen = 4 + this.spectrum[i] * 44;
        const cosA = cB[i] * cR - sB[i] * sR;
        const sinA = sB[i] * cR + cB[i] * sR;
        ctx.moveTo(coreX + cosA * baseR, coreY + sinA * baseR);
        ctx.lineTo(coreX + cosA * (baseR + barLen), coreY + sinA * (baseR + barLen));
      }
      ctx.strokeStyle = this._rgba(c1, 0.78);
      ctx.stroke();

      // Lote 3: Marcadores Peak-Hold flotantes (1 sola llamada agrupada)
      ctx.beginPath();
      for (let i = 0; i < bands; i++) {
        const peakVal = this.spectrumPeaks[i];
        if (peakVal < 0.08) continue;
        const peakR = baseR + 7 + peakVal * 44;
        const cosA = cB[i] * cR - sB[i] * sR;
        const sinA = sB[i] * cR + cB[i] * sR;
        ctx.moveTo(coreX + cosA * peakR, coreY + sinA * peakR);
        ctx.lineTo(coreX + cosA * (peakR + 2.2), coreY + sinA * (peakR + 2.2));
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Lote 4: Corona interior inversa (Solo Gama Alta)
      if (this.tier.dualSpectrum) {
        ctx.beginPath();
        for (let i = 0; i < bands; i += 2) {
          const inLen = 3 + this.spectrum[i] * 18;
          const cosA = cB[i] * cI + sB[i] * sI;
          const sinA = sB[i] * cI - cB[i] * sI;
          ctx.moveTo(coreX + cosA * (baseR - 10), coreY + sinA * (baseR - 10));
          ctx.lineTo(coreX + cosA * (baseR - 10 - inLen), coreY + sinA * (baseR - 10 - inLen));
        }
        ctx.strokeStyle = this._rgba(c3, 0.72);
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      ctx.restore();
    }

    // 5. MODO MINI: Orbe compacto orbital sobre la cuerda
    const miniAlpha = this.springs.miniVis.val;
    if (miniAlpha > 0.04) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, miniAlpha));
      const miniX = 44;
      const miniY = fy + this.tilt.y * 6;
      const miniR = 20 + this.bass * 5 + kick * 5;

      ctx.beginPath();
      ctx.arc(miniX, miniY, miniR + 4, 0, Math.PI * 2);
      ctx.strokeStyle = this._rgba(c1, 0.4);
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(miniX, miniY, miniR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10, 10, 18, 0.85)';
      ctx.fill();

      if (this.hasCover) {
        const cr = miniR - 2;
        ctx.drawImage(this.coverCache, miniX - cr, miniY - cr, cr * 2, cr * 2);
      }

      ctx.beginPath();
      ctx.arc(miniX, miniY, miniR, 0, Math.PI * 2);
      ctx.strokeStyle = this._rgba(c2, 0.85);
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    // 6. MODO CINEMA: Marco 16:9 con proyección Ambilight
    const cAlpha = this.springs.cinemaVis.val;
    if (cAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, cAlpha));
      const frameW = w - 32;
      const frameH = frameW * (9 / 16);
      const fx = 16 + this.tilt.x * 11;
      const topY = fy - frameH * 0.44 + this.tilt.y * 11;

      if (this.visualSource) {
        ctx.save();
        this._roundRect(ctx, fx, topY, frameW, frameH, 18);
        ctx.clip();
        ctx.drawImage(this.visualSource, fx, topY, frameW, frameH);
        ctx.restore();
      }

      if (this.tier.shaderLevel >= 2) {
        ctx.strokeStyle = this._rgba(c1, 0.32 + this.bass * 0.25);
        ctx.lineWidth = 7;
        this._roundRect(ctx, fx - 2, topY - 2, frameW + 4, frameH + 4, 20);
        ctx.stroke();
      }

      ctx.strokeStyle = this._rgba(c2, 0.85);
      ctx.lineWidth = 2;
      this._roundRect(ctx, fx, topY, frameW, frameH, 18);
      ctx.stroke();
      ctx.restore();
    }

    // 7. Nodos de Sala + Filamentos de Voz hacia el núcleo
    if (this.roomNodes.length > 0 && this.springs.miniVis.val < 0.65) {
      const nodeAlpha = 1 - this.springs.miniVis.val * 1.4;
      const targetCoreX = w * 0.5 + this.tilt.x * 10;
      const targetCoreY = fy + this.tilt.y * 10;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, nodeAlpha));

      for (let i = 0; i < this.roomNodes.length; i++) {
        const node = this.roomNodes[i];

        // Filamento luminoso entre quien habla y el reproductor central (MID en adelante)
        if (this.tier.filaments && node.pulse > 0.08) {
          const midX = (node.x + targetCoreX) * 0.5 + Math.sin(this.time * 5 + i) * 18;
          const midY = (node.y + targetCoreY) * 0.5;
          ctx.beginPath();
          ctx.moveTo(node.x, node.y);
          ctx.quadraticCurveTo(midX, midY, targetCoreX, targetCoreY);
          ctx.strokeStyle = this._rgba(c2, node.pulse * 0.42);
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }

        ctx.save();
        ctx.translate(node.x, node.y);
        ctx.scale(node.scale, node.scale);

        if (node.pulse > 0.05) {
          ctx.beginPath();
          ctx.arc(0, 0, 21 + Math.sin(this.time * 7) * 4 * node.pulse, 0, Math.PI * 2);
          ctx.strokeStyle = this._rgba(c2, node.pulse * 0.9);
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(0, 0, 16, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(12, 12, 20, 0.88)';
        ctx.fill();
        ctx.strokeStyle = node.speaking ? this._rgba(c2, 0.95) : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.fillStyle = '#F5F5FA';
        ctx.font = '700 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(node.label, 0, 0);
        ctx.restore();
      }
      ctx.restore();
    }

    // 8. Haces de reacción
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const bm = this.beams[i];
      bm.progress = Math.min(1, bm.progress + 0.12 * dtScale);
      bm.alpha -= 0.04 * dtScale;
      if (bm.alpha <= 0) {
        this.beams.splice(i, 1);
        continue;
      }
      const cx = bm.x1 + (bm.x2 - bm.x1) * bm.progress;
      const cy = bm.y1 + (bm.y2 - bm.y1) * bm.progress;
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(cx, cy);
      ctx.strokeStyle = this._rgba(c2, bm.alpha * 0.75);
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // 9. Ondas expansivas dobles
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.r += 7.5 * dtScale;
      r.alpha *= Math.pow(0.92, dtScale);
      if (r.alpha < 0.02 || r.r > r.maxR) {
        this.ripples.splice(i, 1);
        continue;
      }
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.strokeStyle = this._rgba(c2, r.alpha);
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 10. Ráfagas flotantes
    ctx.textAlign = 'center';
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.y += b.vy * 1.3 * dtScale;
      b.x += Math.sin(this.time * 2.5 + i) * 0.85 * dtScale;
      b.alpha -= 0.02 * dtScale;
      if (b.alpha <= 0) {
        this.bursts.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = b.alpha;
      ctx.font = `${Math.round(22 * b.scale)}px sans-serif`;
      ctx.fillText(b.label, b.x, b.y);
      ctx.restore();
    }
  }

  _loop(now) {
    requestAnimationFrame((ts) => this._loop(ts));

    if (this.suspended) return;

    const elapsed = now - this._lastRenderTs;
    if (elapsed < this.frameInterval - 1.5) return;

    const dtScale = Math.min(2.2, elapsed / 16.666);
    this._lastRenderTs = now - (elapsed % this.frameInterval);

    this._update(now, dtScale);
    this._renderWebGL();
    this._renderVectorLayer(dtScale);
  }
}

window.OneEngine = new OneEngineCore();
