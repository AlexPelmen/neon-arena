'use strict';

/* =====================================================================
   NEON ARENA — быстрый неоновый 3D-шутер на Three.js r128
   Управление: WASD — движение, мышь — обзор, ЛКМ — огонь,
   Shift — спринт, Пробел — прыжок, R — перезарядка, Esc — пауза.
   ===================================================================== */

/* --------------------------- настройки --------------------------- */

const CFG = {
  arenaHalf: 30,        // половина размера арены
  playerSpeed: 11,      // скорость бега
  sprintMult: 1.55,     // множитель спринта
  jumpSpeed: 8.6,       // скорость прыжка
  doubleJumpSpeed: 8.0, // скорость двойного прыжка (в воздухе)
  gravity: 24,          // гравитация
  eyeHeight: 1.7,       // высота глаз
  playerRadius: 0.5,    // радиус игрока для столкновений
  mouseSens: 0.0022,    // чувствительность мыши
  maxHp: 100,
  regenDelay: 4,        // сек без урона до начала регенерации
  regenRate: 6,         // HP в секунду
  comboWindow: 3,       // окно комбо (сек)
  maxCombo: 8,
  orbChance: 0.18,      // шанс дропнуть сферу здоровья
  orbHeal: 25,
  orbLife: 12,
  lowHpThreshold: 30,
};

const ENEMY_TYPES = {
  runner: { hp: 45,  speed: 8.5, radius: 0.65, dmg: 8,  score: 100, color: 0xff2255 },
  chaser: { hp: 80,  speed: 6.0, radius: 0.85, dmg: 14, score: 150, color: 0xff9500 },
  tank:   { hp: 240, speed: 3.6, radius: 1.5,  dmg: 26, score: 400, color: 0xa24bff },
};

const ENEMY_GEO = {
  runner: new THREE.OctahedronGeometry(0.65, 0),
  chaser: new THREE.BoxGeometry(1.3, 1.3, 1.3),
  tank:   new THREE.IcosahedronGeometry(1.5, 0),
};

const WEAPONS = [
  { name: 'ШТУРМ', dmg: 25,  interval: 0.105, mag: 30, reload: 1.35, spread: 0.014, pellets: 1, auto: true,  recoil: 1.0, shake: 0,    color: 0x00e5ff, snd: 'rifle' },
  { name: 'ДРОБЬ', dmg: 14,  interval: 0.8,   mag: 6,  reload: 2.1,  spread: 0.085, pellets: 8, auto: false, recoil: 2.2, shake: 0.28, color: 0xff9500, snd: 'shotgun' },
  { name: 'СНАЙП', dmg: 130, interval: 1.05,  mag: 5,  reload: 1.9,  spread: 0.002, pellets: 1, auto: false, recoil: 2.6, shake: 0.4,  color: 0xa24bff, snd: 'sniper' },
];

const BOSS = { hp: 1500, speed: 4.2, radius: 2.6, dmg: 30, score: 3000, color: 0xff1744 };
const BOSS_GEO = new THREE.IcosahedronGeometry(BOSS.radius, 1);
const BOSS_EDGE_GEO = new THREE.EdgesGeometry(BOSS_GEO);
const BOSS_EDGE_MAT = new THREE.LineBasicMaterial({ color: 0xff6d00 });

/* --------------------------- состояние --------------------------- */

let state = 'menu'; // menu | playing | paused | gameover

// игрок
let yaw = 0, pitch = 0;
const player = { x: 0, y: 0, z: 10, vy: 0, onGround: true, airJumps: 0 };

// бой
let hp = CFG.maxHp;
let weaponIdx = 0, switchT = 0, firedThisPress = false;
const mags = WEAPONS.map(w => w.mag);
let mag = mags[0];
let reloading = false, reloadT = 0;
let firing = false, fireT = 0, recoil = 0;
let muzzleFlashT = 0;
let walkT = 0;

// прогресс
let score = 0, kills = 0, wave = 0, elapsed = 0;
let combo = 0, comboT = 0;
let timeSinceDamage = 99;

// волны
let waveActive = false, waveBreakT = 0, toSpawn = 0, spawnT = 0;

// эффекты
let shake = 0, dmgFlash = 0, hitmarkerT = 0, lastVigOp = -1;

// сущности
const enemies = [];
const enemyMeshes = [];
const orbs = [];
const particles = [];
const tracers = [];
const projectiles = [];
let bossRef = null;

// ввод
const keys = {};
let menuAngle = 0;
let lastTime = performance.now();

/* --------------------------- DOM --------------------------- */

const container = document.getElementById('game-container');
const scoreEl = document.getElementById('score-value');
const comboEl = document.getElementById('combo-value');
const waveEl = document.getElementById('wave-value');
const enemiesEl = document.getElementById('enemies-value');
const bannerEl = document.getElementById('wave-banner');
const healthBarEl = document.getElementById('health-bar');
const healthValueEl = document.getElementById('health-value');
const ammoEl = document.getElementById('ammo-value');
const reloadWrapEl = document.getElementById('reload-wrap');
const reloadBarEl = document.getElementById('reload-bar');
const damageVigEl = document.getElementById('damage-vignette');
const lowhpVigEl = document.getElementById('lowhp-vignette');
const popupsEl = document.getElementById('score-popups');
const hitmarkerEl = document.getElementById('hitmarker');
const startScreen = document.getElementById('start-screen');
const startBtn = document.getElementById('start-btn');
const pauseScreen = document.getElementById('pause-screen');
const pauseHint = document.getElementById('pause-hint');
const gameoverScreen = document.getElementById('gameover-screen');
const finalScore = document.getElementById('final-score');
const finalWave = document.getElementById('final-wave');
const finalKills = document.getElementById('final-kills');
const finalTime = document.getElementById('final-time');
const restartBtn = document.getElementById('restart-btn');
const weaponSlotEls = Array.prototype.slice.call(document.querySelectorAll('.weapon-slot'));
const bossHudEl = document.getElementById('boss-hud');
const bossBarEl = document.getElementById('boss-bar');

const hudCache = { score: -1, wave: -1, enemies: -1, combo: -1, hp: -1, ammo: -1, low: null, boss: -1 };

/* --------------------------- звук (WebAudio, без ассетов) --------------------------- */

const Snd = {
  ctx: null,
  noiseBuf: null,

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const len = Math.floor(this.ctx.sampleRate); // 1 секунда шума
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  },

  tone(type, f0, f1, dur, vol, delay) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + (delay || 0);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, f0), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  },

  noise(dur, vol, f0, f1, filterType, delay) {
    if (!this.ctx || !this.noiseBuf) return;
    const t = this.ctx.currentTime + (delay || 0);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filt = this.ctx.createBiquadFilter();
    filt.type = filterType || 'bandpass';
    filt.frequency.setValueAtTime(Math.max(20, f0), t);
    filt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    filt.Q.value = 0.8;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filt);
    filt.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.05);
  },

  shoot()       { this.tone('square', 480, 90, 0.09, 0.10); this.noise(0.05, 0.08, 4000, 500, 'highpass'); },
  hit()         { this.tone('triangle', 950, 480, 0.06, 0.09); },
  kill()        { this.tone('sawtooth', 320, 45, 0.22, 0.14); this.noise(0.18, 0.10, 1600, 120, 'lowpass'); },
  hurt()        { this.tone('sawtooth', 150, 55, 0.24, 0.16); },
  reloadStart() { this.tone('square', 240, 170, 0.07, 0.07); },
  reloadEnd()   { this.tone('square', 480, 760, 0.08, 0.09); },
  orb()         { this.tone('sine', 620, 1240, 0.14, 0.10); },
  waveStart()   { this.tone('sine', 180, 720, 0.35, 0.10); this.tone('sine', 240, 960, 0.35, 0.07, 0.08); },
  waveClear()   { this.tone('sine', 520, 1040, 0.3, 0.12); this.tone('sine', 780, 1560, 0.3, 0.08, 0.1); },
  shootShotgun() { this.tone('square', 260, 55, 0.18, 0.16); this.noise(0.16, 0.14, 2500, 300, 'lowpass'); },
  shootSniper()  { this.tone('sawtooth', 900, 60, 0.25, 0.15); this.noise(0.2, 0.12, 6000, 400, 'highpass'); },
  weaponSwitch() { this.tone('square', 340, 520, 0.06, 0.06); this.tone('square', 520, 340, 0.06, 0.05, 0.06); },
  bossAlarm()    { this.tone('sawtooth', 110, 220, 0.4, 0.14); this.tone('sawtooth', 165, 330, 0.4, 0.10, 0.15); this.noise(0.5, 0.06, 400, 900, 'bandpass'); },
  bossCharge()   { this.tone('sawtooth', 90, 320, 0.3, 0.12); },
  bossShot()     { this.tone('square', 500, 140, 0.12, 0.10); this.noise(0.1, 0.06, 3000, 600, 'bandpass'); },
  bossDie()      { this.tone('sawtooth', 220, 30, 0.7, 0.2); this.noise(0.6, 0.16, 2000, 80, 'lowpass'); this.tone('sine', 60, 25, 0.8, 0.15, 0.1); },
};

/* --------------------------- музыка: процедурный метал (WebAudio) --------------------------- */

const Music = {
  playing: false,
  muted: false,
  bpm: 148,
  step: 0,
  nextTime: 0,
  timer: null,
  master: null,
  guitarBus: null,

  // два риффа по 32 шага (полутоны от E2 = 82.41 Гц)
  riffA: [0,0,0,0,0,0,0,0, 3,3,3,3,3,3,3,2, 2,2,0,0,0,0,0,0, 5,5,5,5,5,4,4,3],
  riffB: [0,0,0,0,0,0,0,0, 10,10,10,10,10,10,10,10, 7,7,7,7,7,7,7,7, 5,5,5,5,5,5,5,5],

  freq(note) { return 82.41 * Math.pow(2, note / 12); },

  start() {
    if (!Snd.ctx || !Snd.noiseBuf) return; // нет AudioContext — игра без музыки
    this.stop();
    const ctx = Snd.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.38;
    this.master.connect(ctx.destination);

    // гитарный автобус: дисторшн -> низкий фильтр
    this.guitarBus = ctx.createGain();
    this.guitarBus.gain.value = 0.5;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 6);
    }
    shaper.curve = curve;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2800;
    this.guitarBus.connect(shaper);
    shaper.connect(lp);
    lp.connect(this.master);

    this.step = 0;
    this.nextTime = ctx.currentTime + 0.06;
    this.timer = setInterval(() => this.schedule(), 25);
    this.playing = true;
  },

  schedule() {
    const ctx = Snd.ctx;
    if (!ctx) return;
    if (this.nextTime < ctx.currentTime) this.nextTime = ctx.currentTime + 0.02;
    while (this.nextTime < ctx.currentTime + 0.15) {
      this.playStep(this.step, this.nextTime);
      this.step = (this.step + 1) % 64;
      this.nextTime += 60 / this.bpm / 4; // 16-е ноты
    }
  },

  playStep(s, t) {
    const ctx = Snd.ctx;
    const bar = Math.floor(s / 16);
    const beat = s % 16;
    const riff = (bar === 1 || bar === 2) ? this.riffB : this.riffA;

    // гитара: power chord (кивка + квинта)
    const note = riff[s % 32];
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.15, t);
    g.gain.exponentialRampToValueAtTime(0.02, t + 0.14);
    g.connect(this.guitarBus);
    for (const half of [0, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = this.freq(note + half);
      osc.detune.value = half === 0 ? -6 : 6;
      osc.connect(g);
      osc.start(t);
      osc.stop(t + 0.16);
    }

    // бочка — каждая чётная 16-я
    if (beat % 2 === 0) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(150, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.5, t);
      g2.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(g2);
      g2.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.14);
    }

    // малый барабан — биты 4 и 12 + добивка в конце 4-го такта
    const snare = beat === 4 || beat === 12 || (bar === 3 && (beat === 13 || beat === 15));
    if (snare) {
      const src = ctx.createBufferSource();
      src.buffer = Snd.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1900;
      bp.Q.value = 0.7;
      const g3 = ctx.createGain();
      g3.gain.setValueAtTime(0.3, t);
      g3.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      src.connect(bp);
      bp.connect(g3);
      g3.connect(this.master);
      src.start(t);
      src.stop(t + 0.18);
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210, t);
      osc.frequency.exponentialRampToValueAtTime(110, t + 0.08);
      const g4 = ctx.createGain();
      g4.gain.setValueAtTime(0.2, t);
      g4.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(g4);
      g4.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.1);
    }

    // хэт — все 16-х, акцент на сильных долях
    const src = ctx.createBufferSource();
    src.buffer = Snd.noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 8000;
    const g5 = ctx.createGain();
    const vol = beat % 4 === 0 ? 0.12 : 0.05;
    g5.gain.setValueAtTime(vol, t);
    g5.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
    src.connect(hp);
    hp.connect(g5);
    g5.connect(this.master);
    src.start(t);
    src.stop(t + 0.05);
  },

  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.master) { this.master.disconnect(); this.master = null; }
    this.guitarBus = null;
    this.playing = false;
  },

  pause() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  },

  resume() {
    if (this.timer || !this.playing || !Snd.ctx) return;
    this.nextTime = Snd.ctx.currentTime + 0.06;
    this.timer = setInterval(() => this.schedule(), 25);
  },

  setIntensity(w) { this.bpm = 148 + Math.min(w * 2, 34); },

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.38;
    return !this.muted;
  },
};

/* --------------------------- Three.js: сцена --------------------------- */

let scene, camera, renderer;
let guns = [], muzzleMarker = null, muzzleLight = null;
const GUN_POS = { x: 0.22, y: -0.2, z: -0.45 };

const obstacleMeshes = []; // стены, ящики, пол — для лучей
const crateAABBs = [];     // AABB ящиков для столкновений игрока
let floorMesh = null;

const tmpV1 = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpV3 = new THREE.Vector3();
const tmpV4 = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const camDir = new THREE.Vector3(); // базовое направление pellets (tmpV4 занят worldToScreen)

const clamp = (v, a, b) => (v < a ? a : (v > b ? b : v));

function initThree() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05060a);
  scene.fog = new THREE.Fog(0x05060a, 35, 95);

  camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 300);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  container.appendChild(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0x3d4a63, 0x05060a, 0.75));
  const l1 = new THREE.PointLight(0x00e5ff, 1.0, 90);
  l1.position.set(18, 14, 18);
  scene.add(l1);
  const l2 = new THREE.PointLight(0xff2d95, 0.8, 90);
  l2.position.set(-18, 12, -18);
  scene.add(l2);
}

function buildArena() {
  const H = CFG.arenaHalf;

  // пол
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x0a0d16, roughness: 0.85, metalness: 0.25 });
  floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(H * 2, H * 2), floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  scene.add(floorMesh);
  obstacleMeshes.push(floorMesh);

  // неоновая сетка
  const grid = new THREE.GridHelper(H * 2, 30, 0x00e5ff, 0x0d3b46);
  grid.material.transparent = true;
  grid.material.opacity = 0.35;
  grid.position.y = 0.02;
  scene.add(grid);

  // стены с неоновыми кромками
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x0c101c, roughness: 0.7, metalness: 0.35 });
  const wallEdgeMat = new THREE.LineBasicMaterial({ color: 0x00e5ff });
  const wallDefs = [
    { w: H * 2 + 1.2, d: 0.6, x: 0, z: -H },
    { w: H * 2 + 1.2, d: 0.6, x: 0, z: H },
    { w: 0.6, d: H * 2 + 1.2, x: -H, z: 0 },
    { w: 0.6, d: H * 2 + 1.2, x: H, z: 0 },
  ];
  for (const def of wallDefs) {
    const geo = new THREE.BoxGeometry(def.w, 6, def.d);
    const wall = new THREE.Mesh(geo, wallMat);
    wall.position.set(def.x, 3, def.z);
    wall.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), wallEdgeMat));
    scene.add(wall);
    obstacleMeshes.push(wall);
  }

  // ящики-укрытия с розовыми кромками
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x131726, roughness: 0.6, metalness: 0.4 });
  const crateEdgeMat = new THREE.LineBasicMaterial({ color: 0xff2d95 });
  const CRATE_DEFS = [
    { x: -12, z: -12, s: 2.6 }, { x: 13, z: -10, s: 3.0 },
    { x: -14, z: 9, s: 2.2 },   { x: 11, z: 13, s: 2.8 },
    { x: 0, z: -18, s: 3.2 },   { x: -20, z: 0, s: 2.4 },
    { x: 20, z: 4, s: 2.4 },    { x: 4, z: 18, s: 2.6 },
  ];
  for (const def of CRATE_DEFS) {
    const geo = new THREE.BoxGeometry(def.s, def.s, def.s);
    const crate = new THREE.Mesh(geo, crateMat);
    crate.position.set(def.x, def.s / 2, def.z);
    crate.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), crateEdgeMat));
    scene.add(crate);
    obstacleMeshes.push(crate);
    crateAABBs.push({
      minX: def.x - def.s / 2, maxX: def.x + def.s / 2,
      minZ: def.z - def.s / 2, maxZ: def.z + def.s / 2,
    });
  }
}

function buildGun() {
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a2030, roughness: 0.45, metalness: 0.6 });

  function addGunParts(group, mx, my, mz) {
    const muzzle = new THREE.Object3D();
    muzzle.position.set(mx, my, mz);
    group.add(muzzle);
    const light = new THREE.PointLight(0xffffff, 0, 7);
    light.position.set(mx, my, mz);
    group.add(light);
    group.userData.muzzle = muzzle;
    group.userData.light = light;
    group.position.set(GUN_POS.x, GUN_POS.y, GUN_POS.z);
    group.visible = false;
    camera.add(group);
    guns.push(group);
  }

  // ШТУРМ — импульсная винтовка
  const rifle = new THREE.Group();
  const neon = new THREE.MeshStandardMaterial({ color: 0x06222b, emissive: 0x00e5ff, emissiveIntensity: 0.9, roughness: 0.3 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.13, 0.46), dark);
  body.position.set(0, 0, -0.08);
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.34), dark);
  barrel.position.set(0, 0.035, -0.4);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.09), dark);
  grip.position.set(0, -0.12, 0.08);
  grip.rotation.x = 0.3;
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.096, 0.02, 0.3), neon);
  strip.position.set(0, 0.05, -0.1);
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.02), neon);
  sight.position.set(0, 0.095, -0.26);
  rifle.add(body, barrel, grip, strip, sight);
  addGunParts(rifle, 0, 0.035, -0.58);

  // ДРОБЬ — помповый, оранжевый насос
  const shotgun = new THREE.Group();
  const pumpMat = new THREE.MeshStandardMaterial({ color: 0x2b1606, emissive: 0xff9500, emissiveIntensity: 0.8, roughness: 0.35 });
  const sb = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.5), dark);
  sb.position.set(0, 0, -0.12);
  const sBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.42, 10), dark);
  sBarrel.position.set(0, 0.045, -0.55);
  sBarrel.rotation.x = Math.PI / 2;
  const sPump = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.16), pumpMat);
  sPump.position.set(0, -0.02, -0.5);
  const sGrip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.15, 0.09), dark);
  sGrip.position.set(0, -0.12, 0.1);
  sGrip.rotation.x = 0.3;
  shotgun.add(sb, sBarrel, sPump, sGrip);
  addGunParts(shotgun, 0, 0.04, -0.72);

  // СНАЙП — длинный тонкий ствол, фиолетовый прицел
  const sniper = new THREE.Group();
  const violet = new THREE.MeshStandardMaterial({ color: 0x1c0a2b, emissive: 0xa24bff, emissiveIntensity: 0.9, roughness: 0.3 });
  const nb = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.44), dark);
  nb.position.set(0, 0, -0.05);
  const nBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.55, 10), dark);
  nBarrel.position.set(0, 0.03, -0.55);
  nBarrel.rotation.x = Math.PI / 2;
  const scope = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.2), violet);
  scope.position.set(0, 0.09, -0.2);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.012, 8, 16), violet);
  ring.position.set(0, 0.03, -0.8);
  const nGrip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.15, 0.09), dark);
  nGrip.position.set(0, -0.11, 0.08);
  nGrip.rotation.x = 0.3;
  sniper.add(nb, nBarrel, scope, ring, nGrip);
  addGunParts(sniper, 0, 0.03, -0.85);

  applyGunVisual();
}

function applyGunVisual() {
  for (let i = 0; i < guns.length; i++) guns[i].visible = i === weaponIdx && state !== 'menu';
  muzzleMarker = guns[weaponIdx].userData.muzzle;
  muzzleLight = guns[weaponIdx].userData.light;
  muzzleLight.color.setHex(WEAPONS[weaponIdx].color);
}

function switchWeapon(idx) {
  if (idx === weaponIdx || state !== 'playing') return;
  mags[weaponIdx] = mag;
  weaponIdx = idx;
  mag = mags[idx];
  reloading = false;
  reloadT = 0;
  reloadWrapEl.classList.add('hidden');
  reloadBarEl.style.width = '0%';
  firedThisPress = false;
  switchT = 0.22;
  applyGunVisual();
  updateWeaponSlots();
  hudCache.ammo = -1;
  Snd.weaponSwitch();
}

function updateWeaponSlots() {
  weaponSlotEls.forEach((el, i) => el.classList.toggle('active', i === weaponIdx));
}

/* --------------------------- частицы --------------------------- */

const partGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
const partMatCache = {};

function getPartMat(hex) {
  let m = partMatCache[hex];
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    partMatCache[hex] = m;
  }
  return m;
}

function initParticles() {
  for (let i = 0; i < 240; i++) {
    const mesh = new THREE.Mesh(partGeo, getPartMat(0xffffff));
    mesh.visible = false;
    scene.add(mesh);
    particles.push({ mesh, vel: new THREE.Vector3(), life: 0, maxLife: 1, size: 1, active: false });
  }
}

function burst(pos, hex, count, speed) {
  let spawned = 0;
  for (const p of particles) {
    if (spawned >= count) break;
    if (p.active) continue;
    p.active = true;
    spawned++;
    p.mesh.material = getPartMat(hex);
    p.mesh.position.copy(pos);
    p.mesh.visible = true;
    const a = Math.random() * Math.PI * 2;
    const b = (Math.random() - 0.5) * Math.PI;
    const s = speed * (0.35 + Math.random() * 0.75);
    p.vel.set(Math.cos(a) * Math.cos(b) * s, Math.sin(b) * s + speed * 0.25, Math.sin(a) * Math.cos(b) * s);
    p.maxLife = p.life = 0.45 + Math.random() * 0.4;
    p.size = 0.7 + Math.random() * 0.9;
    p.mesh.scale.setScalar(p.size);
  }
}

function updateParticles(dt) {
  for (const p of particles) {
    if (!p.active) continue;
    p.life -= dt;
    if (p.life <= 0) {
      p.active = false;
      p.mesh.visible = false;
      continue;
    }
    p.vel.y -= 12 * dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.scale.setScalar(p.size * (p.life / p.maxLife));
  }
}

/* --------------------------- трассеры --------------------------- */

const tracerGeo = new THREE.BoxGeometry(1, 1, 1);
const tracerMatBase = new THREE.MeshBasicMaterial({ color: 0x7df9ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
const TRACER_LIFE = 0.07;

function spawnTracer(from, to) {
  const len = from.distanceTo(to);
  if (len < 0.01) return;
  let t = null;
  for (const c of tracers) if (!c.active) { t = c; break; }
  if (!t) {
    if (tracers.length >= 24) return;
    const mesh = new THREE.Mesh(tracerGeo, tracerMatBase.clone());
    scene.add(mesh);
    t = { mesh, active: false, life: 0 };
    tracers.push(t);
  }
  t.mesh.position.copy(from).lerp(to, 0.5);
  t.mesh.scale.set(0.025, 0.025, len);
  t.mesh.lookAt(to);
  t.mesh.material.opacity = 0.9;
  t.mesh.visible = true;
  t.active = true;
  t.life = TRACER_LIFE;
}

function updateTracers(dt) {
  for (const t of tracers) {
    if (!t.active) continue;
    t.life -= dt;
    if (t.life <= 0) {
      t.active = false;
      t.mesh.visible = false;
      continue;
    }
    t.mesh.material.opacity = 0.9 * (t.life / TRACER_LIFE);
  }
}

/* --------------------------- сферы здоровья --------------------------- */

const orbGeo = new THREE.SphereGeometry(0.32, 12, 12);
const orbMat = new THREE.MeshStandardMaterial({ color: 0x39ff88, emissive: 0x39ff88, emissiveIntensity: 0.8, roughness: 0.3 });

function spawnOrb(pos) {
  const mesh = new THREE.Mesh(orbGeo, orbMat);
  const baseY = Math.max(0.7, pos.y);
  mesh.position.set(pos.x, baseY, pos.z);
  scene.add(mesh);
  orbs.push({ mesh, baseY, life: CFG.orbLife, phase: Math.random() * Math.PI * 2 });
}

function updateOrbs(dt) {
  const px = player.x, py = player.y + 1.0, pz = player.z;
  for (let i = orbs.length - 1; i >= 0; i--) {
    const o = orbs[i];
    o.life -= dt;
    if (o.life <= 0) {
      scene.remove(o.mesh);
      orbs.splice(i, 1);
      continue;
    }
    o.phase += dt * 2.5;
    o.mesh.rotation.y += dt * 2;
    o.mesh.position.y = o.baseY + Math.sin(o.phase) * 0.15;
    // мерцание перед исчезновением
    o.mesh.visible = o.life >= 2 || Math.floor(o.life * 8) % 2 === 0;
    const dx = o.mesh.position.x - px;
    const dy = o.mesh.position.y - py;
    const dz = o.mesh.position.z - pz;
    if (dx * dx + dy * dy + dz * dz < 1.6) {
      hp = Math.min(CFG.maxHp, hp + CFG.orbHeal);
      Snd.orb();
      const sp = worldToScreen(o.mesh.position);
      spawnPopup('+' + CFG.orbHeal + ' HP', sp.x, sp.y, '#39ff88');
      scene.remove(o.mesh);
      orbs.splice(i, 1);
    }
  }
}

/* --------------------------- HUD и всплывашки --------------------------- */

function fmtTime(s) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return m + ':' + String(sec).padStart(2, '0');
}

let bannerTimer = null;
function showBanner(text) {
  bannerEl.classList.add('hidden');
  void bannerEl.offsetWidth; // перезапуск CSS-анимации
  bannerEl.textContent = text;
  bannerEl.classList.remove('hidden');
  if (bannerTimer) clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => bannerEl.classList.add('hidden'), 2200);
}

function worldToScreen(pos) {
  tmpV4.copy(pos).project(camera);
  const behind = tmpV4.z > 1;
  return {
    x: behind ? window.innerWidth / 2 : (tmpV4.x * 0.5 + 0.5) * window.innerWidth,
    y: behind ? window.innerHeight * 0.4 : (-tmpV4.y * 0.5 + 0.5) * window.innerHeight,
  };
}

function spawnPopup(text, x, y, color) {
  const el = document.createElement('div');
  el.className = 'score-pop';
  el.textContent = text;
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  el.style.color = color;
  popupsEl.appendChild(el);
  setTimeout(() => el.remove(), 900);
}

function updateHud(dt) {
  if (score !== hudCache.score) { scoreEl.textContent = score; hudCache.score = score; }
  if (wave !== hudCache.wave) { waveEl.textContent = wave; hudCache.wave = wave; }
  const remaining = toSpawn + enemies.length;
  if (remaining !== hudCache.enemies) { enemiesEl.textContent = remaining; hudCache.enemies = remaining; }
  const mult = Math.min(Math.max(combo, 1), CFG.maxCombo);
  if (mult !== hudCache.combo) { comboEl.textContent = '×' + mult; hudCache.combo = mult; }
  const hpInt = Math.max(0, Math.ceil(hp));
  if (hpInt !== hudCache.hp) {
    healthValueEl.textContent = hpInt;
    healthBarEl.style.width = hpInt + '%';
    hudCache.hp = hpInt;
  }
  const low = hp <= CFG.lowHpThreshold;
  if (low !== hudCache.low) {
    hudCache.low = low;
    healthBarEl.classList.toggle('low', low);
    lowhpVigEl.classList.toggle('hidden', !low);
  }
  if (mag !== hudCache.ammo) { ammoEl.textContent = mag; hudCache.ammo = mag; }
  if (bossRef) {
    const pct = Math.round(Math.max(0, bossRef.hp / bossRef.maxHp) * 100);
    if (pct !== hudCache.boss) { bossBarEl.style.width = pct + '%'; hudCache.boss = pct; }
  } else if (hudCache.boss !== -1) { hudCache.boss = -1; }

  if (hitmarkerT > 0) {
    hitmarkerT -= dt;
    if (hitmarkerT <= 0) hitmarkerEl.classList.add('hidden');
  }

  let op = 0;
  if (dmgFlash > 0) {
    dmgFlash -= dt;
    op = Math.max(0, dmgFlash / 0.4) * 0.9;
  }
  if (op !== lastVigOp) {
    damageVigEl.style.opacity = String(op);
    lastVigOp = op;
  }
}

/* --------------------------- враги --------------------------- */

function pickType() {
  const r = Math.random();
  if (wave >= 3 && r < 0.10 + wave * 0.012) return 'tank';
  if (wave >= 2 && r < 0.45) return 'chaser';
  return 'runner';
}

function spawnEnemy() {
  const type = pickType();
  const t = ENEMY_TYPES[type];

  // спавн у края арены, подальше от игрока
  let x = 0, z = 0;
  for (let tries = 0; tries < 12; tries++) {
    const edge = Math.floor(Math.random() * 4);
    const along = (Math.random() * 2 - 1) * 27;
    const e = 28.5;
    if (edge === 0) { x = along; z = -e; }
    else if (edge === 1) { x = along; z = e; }
    else if (edge === 2) { x = -e; z = along; }
    else { x = e; z = along; }
    const dx = x - player.x, dz = z - player.z;
    if (dx * dx + dz * dz > 14 * 14) break;
  }

  const mat = new THREE.MeshStandardMaterial({
    color: t.color,
    emissive: t.color,
    emissiveIntensity: 0.55,
    roughness: 0.35,
    metalness: 0.15,
  });
  const mesh = new THREE.Mesh(ENEMY_GEO[type], mat);
  const enemy = {
    mesh, mat, type, color: t.color,
    hp: t.hp * (1 + wave * 0.05),
    speed: t.speed * Math.min(1 + wave * 0.04, 1.5),
    radius: t.radius,
    dmg: t.dmg,
    score: t.score,
    hoverY: t.radius + 0.55,
    bobPhase: Math.random() * Math.PI * 2,
    hitCd: 0,
    flashT: 0,
    spawnT: 0,
    roll: 0,
    spin: (Math.random() < 0.5 ? -1 : 1) * (0.8 + Math.random() * 1.6),
  };
  mesh.position.set(x, enemy.hoverY, z);
  mesh.scale.setScalar(0.01);
  mesh.userData.enemy = enemy;
  scene.add(mesh);
  enemies.push(enemy);
  enemyMeshes.push(mesh);
  burst(mesh.position, t.color, 10, 6);
}

function updateEnemies(dt) {
  const px = player.x, pz = player.z;
  const chestY = player.y + 1.1;

  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];

    // появление: увеличение масштаба за 0.4 сек
    if (e.spawnT < 0.4) {
      e.spawnT += dt;
      e.mesh.scale.setScalar(Math.min(1, e.spawnT / 0.4));
    }

    // вспышка при попадании
    if (e.flashT > 0) {
      e.flashT -= dt;
      if (e.flashT <= 0) {
        e.mat.emissive.setHex(e.color);
        e.mat.emissiveIntensity = e.isBoss ? 0.6 : 0.55;
      }
    }

    // движение к игроку (дроны игнорируют препятствия)
    let dx = px - e.mesh.position.x;
    let dz = pz - e.mesh.position.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.001) { dx /= d; dz /= d; }
    let spd = e.speed;
    if (e.isBoss) {
      e.chargeCd -= dt;
      if (e.chargeCd <= 0 && d < 14) {
        e.chargeT = 0.55; e.chargeCd = 2.8;
        e.dashX = dx; e.dashZ = dz;
        Snd.bossCharge();
      }
      if (e.chargeT > 0) { e.chargeT -= dt; spd = e.speed * 2.4; dx = e.dashX; dz = e.dashZ; }
      e.volleyT -= dt;
      if (e.volleyT <= 0 && d < 26) { e.volleyT = 1.6; fireBossVolley(e); }
    }
    e.mesh.position.x += dx * spd * dt;
    e.mesh.position.z += dz * spd * dt;
    e.mesh.position.x = clamp(e.mesh.position.x, -28.5, 28.5);
    e.mesh.position.z = clamp(e.mesh.position.z, -28.5, 28.5);

    // парение
    e.bobPhase += dt * 3;
    e.mesh.position.y = e.hoverY + Math.sin(e.bobPhase) * 0.22;

    // взгляд на игрока + continual крен
    e.mesh.lookAt(camera.position);
    e.roll += e.spin * dt;
    e.mesh.rotation.z = e.roll;

    // контактный урон
    e.hitCd -= dt;
    const cdx = e.mesh.position.x - px;
    const cdz = e.mesh.position.z - pz;
    const cdy = e.mesh.position.y - chestY;
    const dist = Math.sqrt(cdx * cdx + cdz * cdz + cdy * cdy);
    if (dist < e.radius + 0.7 && e.hitCd <= 0) {
      e.hitCd = e.isBoss ? 1.0 : 0.85;
      damagePlayer(e.dmg);
      if (state !== 'playing') return; // игрок погиб
    }
  }

  // расталкивание врагов друг от друга
  for (let i = 0; i < enemies.length; i++) {
    const a = enemies[i];
    for (let j = i + 1; j < enemies.length; j++) {
      const b = enemies[j];
      const dx = a.mesh.position.x - b.mesh.position.x;
      const dz = a.mesh.position.z - b.mesh.position.z;
      const minD = a.radius + b.radius + 0.1;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const push = (minD - d) * 0.5;
        const nx = dx / d, nz = dz / d;
        a.mesh.position.x += nx * push;
        a.mesh.position.z += nz * push;
        b.mesh.position.x -= nx * push;
        b.mesh.position.z -= nz * push;
      }
    }
  }
}

/* --------------------------- босс и снаряды --------------------------- */

const PROJ_GEO = new THREE.IcosahedronGeometry(0.28, 1);
const PROJ_MAT = new THREE.MeshBasicMaterial({ color: 0xff1744 });

function spawnBoss(level) {
  const hp = BOSS.hp * (1 + (level - 1) * 0.5);
  const mesh = new THREE.Mesh(BOSS_GEO, new THREE.MeshStandardMaterial({
    color: 0x1a0208, emissive: BOSS.color, emissiveIntensity: 0.6, roughness: 0.3, metalness: 0.2 }));
  mesh.add(new THREE.LineSegments(BOSS_EDGE_GEO, BOSS_EDGE_MAT));
  const enemy = {
    mesh, mat: mesh.material, color: BOSS.color, hp, maxHp: hp,
    speed: BOSS.speed * Math.min(1 + (level - 1) * 0.06, 1.4),
    radius: BOSS.radius, dmg: BOSS.dmg + (level - 1) * 4, score: BOSS.score,
    hoverY: BOSS.radius + 0.9, bobPhase: Math.random() * Math.PI * 2,
    hitCd: 0, flashT: 0, spawnT: 0, roll: 0, spin: 0.35, isBoss: true,
    volleyT: 2.5, chargeCd: 3, chargeT: 0, dashX: 0, dashZ: 0,
  };
  mesh.position.set(0, enemy.hoverY, -20);
  mesh.scale.setScalar(0.01);
  mesh.userData.enemy = enemy;
  scene.add(mesh); enemies.push(enemy); enemyMeshes.push(mesh); bossRef = enemy;
  burst(mesh.position, BOSS.color, 30, 12);
  Snd.bossAlarm();
  bossHudEl.classList.remove('hidden');
  bossBarEl.style.width = '100%'; hudCache.boss = 100;
}

function fireBossVolley(e) {
  Snd.bossShot();
  tmpV1.set(player.x, player.y + 1.1, player.z).sub(e.mesh.position).normalize();
  for (let i = -1.5; i <= 1.5; i += 1) {
    tmpV2.copy(tmpV1).applyAxisAngle(tmpV3.set(0, 1, 0), i * 0.16);
    spawnProjectile(e.mesh.position, tmpV2, e.dmg * 0.4);
  }
}

function spawnProjectile(pos, dir, dmg) {
  const mesh = new THREE.Mesh(PROJ_GEO, PROJ_MAT);
  mesh.position.copy(pos);
  mesh.position.y = Math.max(pos.y, 0.8);
  scene.add(mesh);
  projectiles.push({ mesh, vel: dir.clone().multiplyScalar(13), dmg, life: 4 });
}

function updateProjectiles(dt) {
  const px = player.x, py = player.y + 1.1, pz = player.z;
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.life -= dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.rotation.x += dt * 9; p.mesh.rotation.y += dt * 7;
    let remove = false;
    const dx = p.mesh.position.x - px, dy = p.mesh.position.y - py, dz = p.mesh.position.z - pz;
    if (dx * dx + dy * dy + dz * dz < 0.81) { damagePlayer(p.dmg); burst(p.mesh.position, BOSS.color, 8, 7); remove = true; }
    if (p.life <= 0 || Math.abs(p.mesh.position.x) > 30 || Math.abs(p.mesh.position.z) > 30 || p.mesh.position.y < 0.15) remove = true;
    if (remove) { scene.remove(p.mesh); projectiles.splice(i, 1); }
  }
}

/* --------------------------- волны --------------------------- */

function startWave(n) {
  wave = n;
  waveActive = true;
  toSpawn = Math.min(6 + n * 3, 34);
  spawnT = 0.5;
  Music.setIntensity(n);
  if (n % 10 === 0) {
    showBanner('⚠ БОСС ⚠');
    spawnBoss(n / 10);
  } else {
    showBanner('ВОЛНА ' + n);
    Snd.waveStart();
  }
}

function updateWave(dt) {
  if (waveActive) {
    if (toSpawn > 0) {
      spawnT -= dt;
      if (spawnT <= 0) {
        spawnEnemy();
        toSpawn--;
        spawnT = Math.max(0.35, 1.35 - wave * 0.08);
      }
    } else if (enemies.length === 0) {
      // волна зачищена
      waveActive = false;
      const bonus = wave * 250;
      score += bonus;
      showBanner('ВОЛНА ' + wave + ' ЗАЧИЩЕНА');
      spawnPopup('+' + bonus, window.innerWidth / 2, window.innerHeight * 0.4, '#39ff88');
      Snd.waveClear();
      waveBreakT = 2.2;
    }
  } else {
    waveBreakT -= dt;
    if (waveBreakT <= 0) startWave(wave + 1);
  }
}

/* --------------------------- бой --------------------------- */

function startReload() {
  if (state !== 'playing' || reloading || mag >= WEAPONS[weaponIdx].mag) return;
  reloading = true;
  reloadT = WEAPONS[weaponIdx].reload;
  reloadWrapEl.classList.remove('hidden');
  Snd.reloadStart();
}

function shoot() {
  const w = WEAPONS[weaponIdx];
  mag--;
  fireT = 0;
  recoil = w.recoil;
  pitch += 0.005 * w.recoil;
  yaw += (Math.random() - 0.5) * 0.004 * w.recoil;
  shake = Math.min(shake + w.shake, 1.3);
  muzzleFlashT = 0.05;
  if (w.snd === 'shotgun') Snd.shootShotgun();
  else if (w.snd === 'sniper') Snd.shootSniper();
  else Snd.shoot();

  // pellets из камеры с разбросом текущего оружия
  camera.getWorldDirection(camDir);
  muzzleMarker.getWorldPosition(tmpV2);

  const targets = enemyMeshes.concat(obstacleMeshes);
  for (let p = 0; p < w.pellets; p++) {
    tmpV1.copy(camDir);
    tmpV1.x += (Math.random() - 0.5) * w.spread * 2;
    tmpV1.y += (Math.random() - 0.5) * w.spread * 2;
    tmpV1.normalize();
    raycaster.set(camera.position, tmpV1);
    raycaster.far = 250;
    const hits = raycaster.intersectObjects(targets, false);

    let point;
    if (hits.length > 0) {
      point = hits[0].point;
      const enemy = hits[0].object.userData.enemy;
      if (enemy) {
        damageEnemy(enemy, w.dmg, point);
      } else {
        burst(point, 0x9fd8ff, 4, 5); // искры по препятствию
      }
    } else {
      point = tmpV3.copy(camera.position).addScaledVector(tmpV1, 150);
    }
    spawnTracer(tmpV2, point);
  }

  if (mag === 0) startReload();
}

function damageEnemy(enemy, dmg, point) {
  enemy.hp -= dmg;
  enemy.flashT = 0.08;
  enemy.mat.emissive.setHex(0xffffff);
  enemy.mat.emissiveIntensity = 1.5;
  hitmarkerT = 0.12;
  hitmarkerEl.classList.remove('hidden');
  Snd.hit();
  burst(point, enemy.color, 5, 6);
  if (enemy.hp <= 0) killEnemy(enemy);
}

function killEnemy(enemy) {
  const idx = enemies.indexOf(enemy);
  if (idx === -1) return;
  enemies.splice(idx, 1);
  const mi = enemyMeshes.indexOf(enemy.mesh);
  if (mi !== -1) enemyMeshes.splice(mi, 1);
  scene.remove(enemy.mesh);
  enemy.mat.dispose();
  kills++;

  combo++;
  comboT = CFG.comboWindow;
  const mult = Math.min(combo, CFG.maxCombo);
  const pts = enemy.score * mult;
  score += pts;

  if (enemy.isBoss) {
    burst(enemy.mesh.position, 0xffffff, 40, 16);
    burst(enemy.mesh.position, enemy.color, 50, 12);
    shake = Math.min(shake + 0.5, 1.3);
    showBanner('БОСС ПОВЕРЖЕН');
    bossRef = null;
    bossHudEl.classList.add('hidden');
    Snd.bossDie();
  } else {
    burst(enemy.mesh.position, enemy.color, 24, 11);
    shake = Math.min(shake + 0.12, 1.3);
    Snd.kill();
  }

  const sp = worldToScreen(enemy.mesh.position);
  spawnPopup('+' + pts, sp.x, sp.y, mult >= 4 ? '#ff2d95' : '#00e5ff');

  if (enemy.isBoss || Math.random() < CFG.orbChance) spawnOrb(enemy.mesh.position);
}

function damagePlayer(amount) {
  if (state !== 'playing') return;
  hp -= amount;
  timeSinceDamage = 0;
  dmgFlash = 0.4;
  shake = Math.min(shake + amount * 0.03, 1.4);
  Snd.hurt();
  if (hp <= 0) {
    hp = 0;
    gameOver();
  }
}

/* --------------------------- игрок --------------------------- */

function collideCrates() {
  const r = CFG.playerRadius;
  for (const c of crateAABBs) {
    const cx = clamp(player.x, c.minX, c.maxX);
    const cz = clamp(player.z, c.minZ, c.maxZ);
    const dx = player.x - cx;
    const dz = player.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-6) {
      const d = Math.sqrt(d2);
      player.x = cx + (dx / d) * r;
      player.z = cz + (dz / d) * r;
    } else {
      // центр внутри AABB — выталкиваем по ближайшей грани
      const left = player.x - c.minX;
      const right = c.maxX - player.x;
      const back = player.z - c.minZ;
      const front = c.maxZ - player.z;
      const m = Math.min(left, right, back, front);
      if (m === left) player.x = c.minX - r;
      else if (m === right) player.x = c.maxX + r;
      else if (m === back) player.z = c.minZ - r;
      else player.z = c.maxZ + r;
    }
  }
}

// двойной прыжок: срабатывает только на свежее нажатие пробела в воздухе
function tryAirJump() {
  if (state !== 'playing') return;
  if (!player.onGround && player.airJumps > 0) {
    player.vy = CFG.doubleJumpSpeed;
    player.airJumps--;
  }
}

function updatePlayer(dt) {
  // движение относительно взгляда
  let mx = 0, mz = 0;
  if (keys['KeyW']) mz += 1;
  if (keys['KeyS']) mz -= 1;
  if (keys['KeyD']) mx += 1;
  if (keys['KeyA']) mx -= 1;
  const sprint = !!(keys['ShiftLeft'] || keys['ShiftRight']);
  const moving = mx !== 0 || mz !== 0;
  const speed = CFG.playerSpeed * (sprint ? CFG.sprintMult : 1);

  if (moving) {
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    let dx = -sin * mz + cos * mx;
    let dz = -cos * mz - sin * mx;
    const inv = 1 / Math.hypot(dx, dz);
    dx *= inv;
    dz *= inv;
    player.x += dx * speed * dt;
    player.z += dz * speed * dt;
  }

  // прыжок и гравитация
  if (keys['Space'] && player.onGround) {
    player.vy = CFG.jumpSpeed;
    player.onGround = false;
    player.airJumps = 1; // разрешён один прыжок в воздухе
  }
  player.vy -= CFG.gravity * dt;
  player.y += player.vy * dt;
  if (player.y <= 0) {
    player.y = 0;
    player.vy = 0;
    player.onGround = true;
    player.airJumps = 0;
  }

  // стены
  const lim = CFG.arenaHalf - 0.8;
  player.x = clamp(player.x, -lim, lim);
  player.z = clamp(player.z, -lim, lim);

  // ящики
  collideCrates();

  // регенерация
  timeSinceDamage += dt;
  if (timeSinceDamage > CFG.regenDelay && hp < CFG.maxHp) {
    hp = Math.min(CFG.maxHp, hp + CFG.regenRate * dt);
  }

  // тряска камеры
  shake *= Math.exp(-6 * dt);
  if (shake < 0.001) shake = 0;

  camera.position.set(
    player.x + (Math.random() - 0.5) * shake * 0.3,
    player.y + CFG.eyeHeight + (Math.random() - 0.5) * shake * 0.3,
    player.z + (Math.random() - 0.5) * shake * 0.3
  );
  camera.rotation.set(pitch, yaw, 0);

  // FOV-кик при спринте
  const targetFov = (sprint && moving) ? 85 : 75;
  if (Math.abs(camera.fov - targetFov) > 0.1) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, 8 * dt);
    camera.updateProjectionMatrix();
  }
}

function updateWeapon(dt) {
  const w = WEAPONS[weaponIdx];
  fireT += dt;

  // вспышка дула
  if (muzzleFlashT > 0) {
    muzzleFlashT -= dt;
    muzzleLight.intensity = muzzleFlashT > 0 ? 3.2 * (muzzleFlashT / 0.05) : 0;
  }

  // перезарядка
  if (reloading) {
    reloadT -= dt;
    const pr = 1 - Math.max(0, reloadT) / w.reload;
    reloadBarEl.style.width = (pr * 100).toFixed(1) + '%';
    if (reloadT <= 0) {
      reloading = false;
      mag = w.mag;
      reloadWrapEl.classList.add('hidden');
      Snd.reloadEnd();
    }
  } else if (firing && mag > 0 && fireT >= w.interval && (w.auto || !firedThisPress)) {
    shoot();
    firedThisPress = true;
  }

  // отдача, покачивание при ходьбе, кивок при перезарядке
  recoil = Math.max(0, recoil - dt * 6);
  let gx = GUN_POS.x, gy = GUN_POS.y, gz = GUN_POS.z + recoil * 0.07;

  const moving = (keys['KeyW'] || keys['KeyA'] || keys['KeyS'] || keys['KeyD']) && player.onGround;
  if (moving) {
    walkT += dt * 9;
    gx += Math.sin(walkT) * 0.012;
    gy += Math.abs(Math.cos(walkT)) * 0.01 - 0.005;
  }
  if (reloading) {
    const pr = 1 - Math.max(0, reloadT) / w.reload;
    gy -= Math.sin(pr * Math.PI) * 0.16;
  }
  if (switchT > 0) {
    gy -= Math.sin(Math.max(0, switchT) / 0.22 * Math.PI) * 0.14;
    switchT -= dt;
  }
  guns[weaponIdx].position.set(gx, gy, gz);
}

/* --------------------------- состояния и экраны --------------------------- */

function startGame() {
  // очистка сущностей
  for (const e of enemies) { scene.remove(e.mesh); e.mat.dispose(); }
  enemies.length = 0;
  enemyMeshes.length = 0;
  for (const o of orbs) scene.remove(o.mesh);
  orbs.length = 0;
  for (const p of particles) { p.active = false; p.mesh.visible = false; }
  for (const t of tracers) { t.active = false; t.mesh.visible = false; }
  for (const p of projectiles) scene.remove(p.mesh);
  projectiles.length = 0;
  bossRef = null;
  popupsEl.innerHTML = '';

  score = 0; kills = 0; wave = 0; elapsed = 0;
  hp = CFG.maxHp;
  for (let i = 0; i < mags.length; i++) mags[i] = WEAPONS[i].mag;
  weaponIdx = 0; mag = mags[0];
  combo = 0; comboT = 0; timeSinceDamage = 99;
  reloading = false; reloadT = 0; fireT = 0; firing = false; recoil = 0;
  yaw = 0; pitch = 0;
  player.x = 0; player.y = 0; player.z = 10; player.vy = 0; player.onGround = true; player.airJumps = 0;
  shake = 0; dmgFlash = 0; hitmarkerT = 0; lastVigOp = -1;
  waveActive = false; waveBreakT = 0; toSpawn = 0; spawnT = 0;

  startScreen.classList.add('hidden');
  pauseScreen.classList.add('hidden');
  gameoverScreen.classList.add('hidden');
  reloadWrapEl.classList.add('hidden');
  reloadBarEl.style.width = '0%';
  damageVigEl.style.opacity = '0';
  hitmarkerEl.classList.add('hidden');
  bossHudEl.classList.add('hidden');
  updateWeaponSlots();

  hudCache.score = -1; hudCache.wave = -1; hudCache.enemies = -1;
  hudCache.combo = -1; hudCache.hp = -1; hudCache.ammo = -1; hudCache.low = null;

  state = 'playing';
  applyGunVisual();
  Music.stop();
  Music.start();
  startWave(1);
  updateHud(0);
}

function pauseGame() {
  if (state !== 'playing') return;
  state = 'paused';
  firing = false;
  Music.pause();
  pauseHint.textContent = 'Esc — снова пауза';
  pauseScreen.classList.remove('hidden');
}

function resumeGame() {
  if (state !== 'paused') return;
  pauseScreen.classList.add('hidden');
  state = 'playing';
  Music.resume();
  lastTime = performance.now();
}

function gameOver() {
  state = 'gameover';
  firing = false;
  Music.stop();
  if (document.pointerLockElement) document.exitPointerLock();
  finalScore.textContent = score;
  finalWave.textContent = wave;
  finalKills.textContent = kills;
  finalTime.textContent = fmtTime(elapsed);
  gameoverScreen.classList.remove('hidden');
}

/* --------------------------- ввод --------------------------- */

function requestLock() {
  try {
    const p = container.requestPointerLock();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (err) {
    // Chrome может отклонить запрос сразу после Esc — игрок кликнет ещё раз
  }
}

window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) tryAirJump(); }
  if (e.code === 'KeyR') startReload();
  if (e.code === 'Digit1') switchWeapon(0);
  if (e.code === 'Digit2') switchWeapon(1);
  if (e.code === 'Digit3') switchWeapon(2);
  if (e.code === 'KeyM') {
    const on = Music.toggleMute();
    spawnPopup(on ? '♪ МУЗЫКА ВКЛ' : '♪ МУЗЫКА ВЫКЛ', window.innerWidth / 2, window.innerHeight * 0.3, '#00e5ff');
  }
  if (e.code === 'Escape' && state === 'playing') {
    pauseGame();
    if (document.pointerLockElement) document.exitPointerLock();
  }
});

window.addEventListener('keyup', (e) => { keys[e.code] = false; });

window.addEventListener('blur', () => {
  for (const k in keys) keys[k] = false;
  firing = false;
  if (state === 'playing') pauseGame();
});

document.addEventListener('mousemove', (e) => {
  if (state !== 'playing' || document.pointerLockElement !== container) return;
  yaw -= e.movementX * CFG.mouseSens;
  pitch -= e.movementY * CFG.mouseSens;
  const lim = Math.PI / 2 - 0.05;
  pitch = clamp(pitch, -lim, lim);
});

document.addEventListener('mousedown', (e) => { if (e.button === 0) { firing = true; firedThisPress = false; } });
document.addEventListener('mouseup', (e) => { if (e.button === 0) firing = false; });
document.addEventListener('contextmenu', (e) => e.preventDefault());

document.addEventListener('wheel', (e) => {
  if (state !== 'playing') return;
  switchWeapon((weaponIdx + (e.deltaY > 0 ? 1 : -1) + WEAPONS.length) % WEAPONS.length);
}, { passive: true });

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === container;
  if (locked) {
    if (state === 'menu' || state === 'gameover') startGame();
    else if (state === 'paused') resumeGame();
  } else if (state === 'playing') {
    pauseGame();
  }
});

document.addEventListener('pointerlockerror', () => {
  if (state === 'paused') {
    pauseHint.textContent = 'Браузер не дал захватить курсор — кликни ещё раз';
  }
});

startBtn.addEventListener('click', () => {
  Snd.init();
  requestLock();
  // запасной вариант, если захват курсора не удался
  setTimeout(() => { if (state === 'menu') startGame(); }, 400);
});

restartBtn.addEventListener('click', () => {
  Snd.init();
  requestLock();
  setTimeout(() => { if (state === 'gameover') startGame(); }, 400);
});

pauseScreen.addEventListener('click', () => {
  if (state === 'paused') requestLock();
});

/* --------------------------- главный цикл --------------------------- */

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - lastTime) / 1000;
  lastTime = now;
  if (dt > 0.05) dt = 0.05;
  if (dt < 0) dt = 0;

  if (state === 'playing') {
    elapsed += dt;
    if (comboT > 0) {
      comboT -= dt;
      if (comboT <= 0) combo = 0;
    }
    updatePlayer(dt);
    updateWeapon(dt);
    updateEnemies(dt);
    updateProjectiles(dt);
    updateWave(dt);
    updateOrbs(dt);
    updateParticles(dt);
    updateTracers(dt);
    updateHud(dt);
  } else if (state === 'menu') {
    // медленный облёт арены за меню
    menuAngle += dt * 0.12;
    camera.position.set(Math.sin(menuAngle) * 26, 11, Math.cos(menuAngle) * 26);
    camera.lookAt(0, 1.5, 0);
    updateParticles(dt);
    updateTracers(dt);
  }

  renderer.render(scene, camera);
}

/* --------------------------- запуск --------------------------- */

initThree();
buildArena();
buildGun();
initParticles();
window.addEventListener('resize', onResize);
requestAnimationFrame(frame);