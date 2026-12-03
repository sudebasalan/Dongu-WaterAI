/**
 * DÖNGÜ — 3D Dijital İkiz Ev
 * Kesit (cutaway) bir daire: banyo, mutfak, salon, sayaç + DÖNGÜ sensörü, Wilo basınç
 * yönetimi ve ilçe arıtmaya giden hat. Simülasyon motorundan (src/sim) canlı beslenir:
 * hangi musluk açıksa o borudan su akar, gizli kaçak kırmızı akar ve damlar, sensör her
 * kullanımda basınç dalgası yayar, gün ışığı simülasyon saatine göre değişir.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { FIXTURES, PRESSURE, MIN_PER_DAY, fmtTime } from '../sim/engine.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const PIPE_Y = 0.12;

// ── Boru ağı (düğümler) ────────────────────────────────────────────────────
const N = {
  street: V(-8.2, PIPE_Y, 2.2), pump: V(-6.9, PIPE_Y, 2.2), meter: V(-5.6, PIPE_Y, 2.2),
  sensor: V(-4.7, PIPE_Y, 2.2), entry: V(-3.85, PIPE_Y, 2.2),
  b: V(-3.85, PIPE_Y, -0.6), c: V(-3.85, PIPE_Y, -2.45), d: V(-3.85, PIPE_Y, -2.85),
  e: V(-2.35, PIPE_Y, -2.85), f: V(-1.35, PIPE_Y, -2.85), crack: V(0.2, PIPE_Y, -2.85), g: V(1.6, PIPE_Y, -2.85),
};
const TRUNK = [N.street, N.pump, N.meter, N.sensor, N.entry];

// Her armatürün boru yolu, su çıkış noktası ve etiket konumu
const FIX = {
  sink:    { path: [...TRUNK, N.b, V(-3.85, 0.85, -0.6), V(-3.55, 0.85, -0.6)], outlet: V(-3.5, 0.82, -0.6), fall: 0.18, label: V(-3.4, 1.45, -0.6) },
  shower:  { path: [...TRUNK, N.b, N.c, V(-3.85, 2.05, -2.45), V(-3.5, 2.05, -2.45)], outlet: V(-3.45, 2.0, -2.45), fall: 1.95, spread: 0.18, label: V(-3.45, 2.5, -2.45) },
  toilet:  { path: [...TRUNK, N.b, N.c, N.d, N.e, V(-2.35, 0.62, -2.85)], outlet: V(-2.35, 0.62, -2.75), fall: 0, label: V(-2.35, 1.25, -2.6) },
  washer:  { path: [...TRUNK, N.b, N.c, N.d, N.e, N.f, V(-1.35, 0.8, -2.85)], outlet: V(-1.35, 0.8, -2.7), fall: 0, label: V(-1.35, 1.35, -2.55) },
  kitchen: { path: [...TRUNK, N.b, N.c, N.d, N.e, N.f, N.crack, N.g, V(1.6, 1.2, -2.85), V(1.6, 1.2, -2.6)], outlet: V(1.6, 1.15, -2.55), fall: 0.3, label: V(1.6, 1.75, -2.55) },
};
// Kaçak konabilen noktalar. Büyüklük noktaya bağlıdır (level → engine.js LEAKS)
export const LEAK_SPOT = {
  toilet:  { level: 1, path: FIX.toilet.path, at: V(-2.35, 0.5, -2.62), drip: 0.32, label: V(-2.35, 0.95, -2.3), name: 'Klozet rezervuarı', short: 'Klozet' },
  shower:  { level: 1, path: FIX.shower.path, at: V(-3.45, 1.98, -2.45), drip: 1.85, label: V(-3.45, 2.5, -2.45), name: 'Duş başlığı', short: 'Duş' },
  sink:    { level: 1, path: FIX.sink.path, at: V(-3.5, 0.98, -0.6), drip: 0.16, label: V(-3.4, 1.45, -0.6), name: 'Lavabo musluğu', short: 'Lavabo' },
  washer:  { level: 1, path: FIX.washer.path, at: V(-1.4, 0.4, -2.25), drip: 0.36, label: V(-1.35, 1.35, -2.55), name: 'Çamaşır makinesi hortumu', short: 'Çamaşır mak.' },
  kitchen: { level: 2, path: FIX.kitchen.path, at: V(1.6, 1.1, -2.55), drip: 0.25, label: V(1.95, 1.5, -2.3), name: 'Mutfak musluğu', short: 'Mutfak' },
  pipe:    { level: 3, path: [...TRUNK, V(-3.85, PIPE_Y, 1.4)], at: V(-3.8, PIPE_Y, 1.4), drip: 0, label: V(-2.85, 0.85, 1.4), name: 'Boru hattı', short: 'Boru' },
};
/** Seviye seçilip nokta seçilmediğinde (senaryo düğmeleri, tur, jüri) kullanılan yer */
export const LEAK_KEY = { 1: 'toilet', 2: 'kitchen', 3: 'pipe' };
/** Etkin kaçak noktası: seçilen nokta seviyeye uymuyorsa seviyenin varsayılanı */
export const leakSpotOf = (state) => (LEAK_SPOT[state.leakSpot]?.level === state.leakLevel ? state.leakSpot : LEAK_KEY[state.leakLevel]);
const DRAIN = [V(-3.2, 0.04, -1.8), V(-3.2, 0.04, 3.3), V(-3.2, 0.04, 5.2), V(-1.0, 0.04, 6.4)];

// ── Kamera planları (hikâye modu bunlar arasında yumuşak geçiş yapar) ──────
export const SHOTS = {
  overview: { t: V(-1.6, 0.55, -0.4), r: 12.2, az: 0.62, el: 0.56 },
  sensor:   { t: V(-5.4, 0.35, 2.2),  r: 5.2,  az: -0.75, el: 0.38 },
  night:    { t: V(-2.4, 0.8, -1.3),  r: 8.4,  az: 0.72, el: 0.62 },
  bathroom: { t: V(-2.7, 0.9, -1.7),  r: 6.6,  az: 0.5,  el: 0.5 },
  toilet:   { t: V(-2.35, 0.55, -2.4), r: 4.4, az: 0.45, el: 0.42 },
  drain:    { t: V(-2.0, 0.2, 2.6),   r: 11,   az: 0.95, el: 0.6 },
  city:     { t: V(6, 0, -6),         r: 74,   az: 0.62, el: 0.86 },
};

// ── Şehir ölçeği (mahalle, şebeke, ilçe arıtma tesisi) ─────────────────────
const CITY = {
  plant: V(22, 0, -30), park: V(31.5, 0, 2), district: V(-40.5, 0, -4.5),
  netLeaks: [V(-22.5, 0.4, 13.5), V(13.5, 0.4, -13.5), V(-31.5, 0.4, -22.5)],
  toPlant: [V(-1, 0.3, 6.4), V(4.5, 0.3, 6.4), V(4.5, 0.3, -22.5), V(18, 0.3, -22.5), V(21, 0.3, -26)],
  toPark: [V(24, 0.3, -27), V(31.5, 0.3, -22.5), V(31.5, 0.3, -4)],
};

function polyCurve(points) {
  const cp = new THREE.CurvePath();
  for (let i = 0; i < points.length - 1; i++) cp.add(new THREE.LineCurve3(points[i], points[i + 1]));
  return cp;
}

export class HouseTwin {
  constructor(canvas, overlay) {
    this.canvas = canvas;
    this.overlay = overlay;
    this.source = null;
    this.visible = true;
    this.isMobile = window.innerWidth < 768;
    this.userAz = 0; this.userEl = 0;
    const o = SHOTS.overview;
    this.cam = { t: o.t.clone(), r: o.r, az: o.az, el: o.el };
    this.shot = o;
    this.rScale = 1;
    this.cityLevel = 0; this.cityOn = false;
    this.fixState = {};
    this.lastSim = null; this.lastT = 0; this.logSeen = 0;
    this.pulses = [];
    this.pickCb = null; this.tipFn = null;
    this.hoverKey = null; this.beacons = new Set();
  }

  static supported() {
    try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
  }

  init() {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !this.isMobile, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, this.isMobile ? 1.5 : 2));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = !this.isMobile;
    r.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a1a2c);
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;

    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 400);

    this._buildLights();
    this._buildHouse();
    this._buildFixtures();
    this._buildPipes();
    this._buildUtility();
    this._buildCity();
    this._buildParticles();
    this._buildLabels();
    this._buildHits();
    this._initInteraction();

    this._resize();
    new ResizeObserver(() => this._resize()).observe(this.canvas);
    new IntersectionObserver((en) => { this.visible = en.some(e => e.isIntersecting); }, { rootMargin: '100px' }).observe(this.canvas);

    this.clock = new THREE.Clock();
    const loop = () => { requestAnimationFrame(loop); if (this.visible) this._frame(); };
    loop();
    return true;
  }

  attach(source) { this.source = source; }

  // ── Işık ──────────────────────────────────────────────────────────────────
  _buildLights() {
    this.hemi = new THREE.HemisphereLight(0xbfdcff, 0x1a2633, 0.6);
    this.scene.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xfff1d6, 1.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536, 1536);
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
    sun.shadow.bias = -0.0008;
    this.scene.add(sun, sun.target);
    // Odalardaki lambalar (akşam yanar)
    this.lamps = [V(-2.5, 2.3, -1.3), V(1.5, 2.3, -1.6), V(1.6, 2.3, 1.6)].map(p => {
      const l = new THREE.PointLight(0xffc27a, 0, 7, 1.6);
      l.position.copy(p); this.scene.add(l); return l;
    });
  }

  // ── Ev gövdesi ────────────────────────────────────────────────────────────
  _buildHouse() {
    const box = (w, h, d, mat, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
      this.scene.add(m); return m;
    };
    const wall = new THREE.MeshStandardMaterial({ color: 0xe6edf2, roughness: 0.92 });
    const wallCut = new THREE.MeshStandardMaterial({ color: 0x9fb4c4, roughness: 0.9 });
    const tile = new THREE.MeshStandardMaterial({ color: 0xb9d3df, roughness: 0.55 });
    const wood = new THREE.MeshStandardMaterial({ color: 0xa07a55, roughness: 0.75 });
    const ground = new THREE.MeshStandardMaterial({ color: 0x0f2436, roughness: 1 });

    const g = new THREE.Mesh(new THREE.CircleGeometry(16, 48), ground);
    g.rotation.x = -Math.PI / 2; g.position.y = -0.16; g.receiveShadow = true;
    this.scene.add(g);

    box(8.3, 0.16, 6.3, wallCut, 0, -0.08, 0);                     // döşeme kesiti
    box(3.0, 0.02, 3.2, tile, -2.5, 0.01, -1.4);                   // banyo karosu
    box(5.0, 0.02, 6.0, wood, 1.5, 0.01, 0);                       // salon/mutfak parke
    box(3.0, 0.02, 2.8, wood, -2.5, 0.01, 1.6);

    // Duvarlar: arka ve sol tam boy, iç bölmeler kesik
    box(8.3, 2.7, 0.14, wall, 0, 1.35, -3.08);
    box(0.14, 2.7, 6.3, wall, -4.08, 1.35, 0);
    box(0.12, 1.25, 3.2, wallCut, -1.0, 0.62, -1.42);              // banyo | mutfak
    box(2.0, 1.25, 0.12, wallCut, -3.0, 0.62, 0.2);                // banyo | antre (kapı boşluğu)
    box(8.3, 0.3, 0.12, wallCut, 0, 0.15, 3.1);                    // ön kesik
    box(0.12, 0.3, 6.3, wallCut, 4.1, 0.15, 0);                    // sağ kesik

    // Pencere (gündüz gök ışığı, gece koyu)
    this.windowMat = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, emissive: 0x9fd8ff, emissiveIntensity: 0.8, roughness: 0.2 });
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.0), this.windowMat);
    win.position.set(1.6, 1.85, -3.0); this.scene.add(win);
    const win2 = win.clone(); win2.rotation.y = Math.PI / 2; win2.position.set(-4.0, 1.75, 1.6); this.scene.add(win2);

    // Salon eşyaları
    const sofa = new THREE.MeshStandardMaterial({ color: 0x2c5d7c, roughness: 0.85 });
    box(2.2, 0.45, 0.9, sofa, 1.8, 0.25, 2.2); box(2.2, 0.5, 0.22, sofa, 1.8, 0.7, 2.6);
    box(0.25, 0.35, 0.9, sofa, 0.8, 0.45, 2.2); box(0.25, 0.35, 0.9, sofa, 2.8, 0.45, 2.2);
    const rug = new THREE.Mesh(new THREE.CircleGeometry(1.0, 40), new THREE.MeshStandardMaterial({ color: 0x0fa3b1, roughness: 1, transparent: true, opacity: 0.35 }));
    rug.rotation.x = -Math.PI / 2; rug.position.set(1.8, 0.03, 0.9); this.scene.add(rug);
    box(0.9, 0.06, 0.55, wood, 1.8, 0.42, 0.9);
    box(0.7, 1.9, 0.7, new THREE.MeshStandardMaterial({ color: 0xdfe6ea, roughness: 0.4, metalness: 0.2 }), 3.6, 0.95, -2.6); // buzdolabı
    // Mutfak tezgahı
    box(3.4, 0.9, 0.62, new THREE.MeshStandardMaterial({ color: 0x41586b, roughness: 0.7 }), 1.5, 0.45, -2.7);
    box(3.5, 0.05, 0.66, new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.35 }), 1.5, 0.92, -2.7);
  }

  // ── Armatürler ────────────────────────────────────────────────────────────
  _buildFixtures() {
    const ceramic = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.18, metalness: 0.0 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 1, roughness: 0.15 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xbfe9ff, roughness: 0.05, transmission: 0.6, transparent: true, opacity: 0.25, depthWrite: false });
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; this.scene.add(m); return m; };

    // Duş
    add(new THREE.BoxGeometry(1.05, 0.08, 1.05), ceramic, -3.45, 0.06, -2.45);
    const gp1 = add(new THREE.BoxGeometry(0.02, 2.0, 1.05), glass, -2.92, 1.08, -2.45); gp1.castShadow = false;
    const gp2 = add(new THREE.BoxGeometry(1.05, 2.0, 0.02), glass, -3.45, 1.08, -1.92); gp2.castShadow = false;
    add(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 20), chrome, -3.45, 2.02, -2.45);
    // Lavabo
    add(new THREE.BoxGeometry(0.55, 0.75, 0.8), new THREE.MeshStandardMaterial({ color: 0x6b8aa0, roughness: 0.6 }), -3.7, 0.38, -0.6);
    add(new THREE.CylinderGeometry(0.24, 0.18, 0.12, 24), ceramic, -3.6, 0.82, -0.6);
    add(new THREE.BoxGeometry(0.06, 0.06, 0.2), chrome, -3.62, 0.92, -0.6);
    add(new THREE.BoxGeometry(0.04, 0.7, 0.6), new THREE.MeshStandardMaterial({ color: 0xcfe8f5, metalness: 0.9, roughness: 0.05 }), -4.0, 1.55, -0.6); // ayna
    // Klozet
    add(new THREE.CylinderGeometry(0.2, 0.16, 0.4, 22), ceramic, -2.35, 0.2, -2.45);
    add(new THREE.CylinderGeometry(0.23, 0.23, 0.06, 22), ceramic, -2.35, 0.43, -2.45);
    add(new THREE.BoxGeometry(0.5, 0.42, 0.2), ceramic, -2.35, 0.62, -2.88);
    // Çamaşır makinesi
    add(new THREE.BoxGeometry(0.62, 0.85, 0.6), new THREE.MeshStandardMaterial({ color: 0xf5f7f8, roughness: 0.35 }), -1.4, 0.43, -2.65);
    this.washerDrum = add(new THREE.TorusGeometry(0.18, 0.04, 10, 28), chrome, -1.4, 0.45, -2.34);
    add(new THREE.CircleGeometry(0.17, 28), new THREE.MeshStandardMaterial({ color: 0x1b3d57, metalness: 0.3, roughness: 0.1 }), -1.4, 0.45, -2.345);
    // Mutfak evyesi + musluk
    add(new THREE.BoxGeometry(0.7, 0.04, 0.45), chrome, 1.6, 0.95, -2.62);
    add(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 12), chrome, 1.6, 1.08, -2.85);
    add(new THREE.BoxGeometry(0.04, 0.04, 0.3), chrome, 1.6, 1.22, -2.72);

    // Armatür zemin halkaları (aktifken parlar)
    this.rings = {};
    const ringPos = { shower: V(-3.45, 0.12, -2.45), sink: V(-3.6, 0.04, -0.6), toilet: V(-2.35, 0.04, -2.5), washer: V(-1.4, 0.04, -2.55), kitchen: V(1.6, 0.04, -2.45) };
    for (const k in ringPos) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 40), new THREE.MeshBasicMaterial({ color: 0x3dc8d6, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.copy(ringPos[k]); this.scene.add(m); this.rings[k] = m;
    }
  }

  // ── Borular ───────────────────────────────────────────────────────────────
  _buildPipes() {
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x7fb7d6, metalness: 0.3, roughness: 0.25, transparent: true, opacity: 0.45, depthWrite: false });
    const seen = new Set();
    const key = (a, b) => [a, b].map(p => p.toArray().map(v => v.toFixed(2)).join(',')).sort().join('|');
    const paths = Object.values(FIX).map(f => f.path);
    for (const p of paths) {
      for (let i = 0; i < p.length - 1; i++) {
        const k = key(p[i], p[i + 1]); if (seen.has(k)) continue; seen.add(k);
        const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(p[i], p[i + 1]), 1, 0.055, 10, false), pipeMat);
        this.scene.add(tube);
        const joint = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), pipeMat); joint.position.copy(p[i + 1]); this.scene.add(joint);
      }
    }
    // Arıtmaya giden atık su hattı
    this.drainMat = new THREE.MeshStandardMaterial({ color: 0x2e9e6b, transparent: true, opacity: 0.18, roughness: 0.4, depthWrite: false });
    this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(polyCurve(DRAIN), 40, 0.07, 10, false), this.drainMat));

    // Büyük kaçak su birikintisi
    this.puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshStandardMaterial({ color: 0x3a8fd6, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.55, depthWrite: false }));
    this.puddle.rotation.x = -Math.PI / 2; this.puddle.position.set(-2.95, 0.035, 1.5); this.puddle.scale.setScalar(0.001);
    this.scene.add(this.puddle);
    this.leakGlow = new THREE.PointLight(0xff3355, 0, 2.5, 2);
    this.scene.add(this.leakGlow);
  }

  // ── Sayaç, sensör, Wilo basınç yönetimi ──────────────────────────────────
  _buildUtility() {
    const brass = new THREE.MeshStandardMaterial({ color: 0xc6903a, metalness: 0.9, roughness: 0.28 });
    const meter = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.34, 28), brass);
    meter.position.set(N.meter.x, PIPE_Y + 0.12, N.meter.z); meter.castShadow = true; this.scene.add(meter);
    this.dial = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 28), new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.4 }));
    this.dial.position.set(N.meter.x, PIPE_Y + 0.3, N.meter.z); this.scene.add(this.dial);
    const needle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.17), new THREE.MeshBasicMaterial({ color: 0xd1495b }));
    needle.position.z = 0.07; this.dial.add(needle);

    // DÖNGÜ sensörü (ESP32 kutusu)
    const sensor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 0.34), new THREE.MeshStandardMaterial({ color: 0x0b2a4a, roughness: 0.4, metalness: 0.3 }));
    sensor.position.set(N.sensor.x, PIPE_Y + 0.2, N.sensor.z); sensor.castShadow = true; this.scene.add(sensor);
    this.ledMat = new THREE.MeshBasicMaterial({ color: 0x2ee6a0 });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), this.ledMat);
    led.position.set(N.sensor.x, PIPE_Y + 0.35, N.sensor.z + 0.12); this.scene.add(led);
    this.ledLight = new THREE.PointLight(0x2ee6a0, 0.6, 1.6); this.ledLight.position.copy(led.position); this.scene.add(this.ledLight);
    this.sensorPos = V(N.sensor.x, PIPE_Y + 0.15, N.sensor.z);

    // Wilo basınç yönetimi pompası (yeşil gövde)
    const pump = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.5, 24), new THREE.MeshStandardMaterial({ color: 0x009c82, metalness: 0.4, roughness: 0.35 }));
    body.position.y = 0.32; pump.add(body);
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.32, 20), new THREE.MeshStandardMaterial({ color: 0x1d2a33, metalness: 0.6, roughness: 0.4 }));
    motor.position.y = 0.72; pump.add(motor);
    this.pumpRing = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.025, 8, 36), new THREE.MeshBasicMaterial({ color: 0x3dc8d6, transparent: true, opacity: 0 }));
    this.pumpRing.rotation.x = Math.PI / 2; this.pumpRing.position.y = 0.32; pump.add(this.pumpRing);
    pump.position.set(N.pump.x, 0, N.pump.z); pump.traverse(o => { o.castShadow = true; });
    this.scene.add(pump);

    // Basınç dalgası halkaları
    this.pulseGeo = new THREE.RingGeometry(0.9, 1, 48);
  }

  // ── Su parçacıkları (tek InstancedMesh) ───────────────────────────────────
  _buildParticles() {
    const per = this.isMobile ? 26 : 44;
    this.streams = [];
    const mkStream = (name, opts) => {
      const s = { name, n: opts.n || per, level: 0, speed: 0, ...opts, parts: [] };
      for (let i = 0; i < s.n; i++) s.parts.push({ u: Math.random(), j: V((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)) });
      this.streams.push(s); return s;
    };
    this.flowStreams = {};
    this.fallStreams = {};
    for (const k in FIX) {
      const curve = polyCurve(FIX[k].path);
      this.flowStreams[k] = mkStream(k, { kind: 'path', curve, len: curve.getLength(), color: new THREE.Color(0x46d6ff) });
      if (FIX[k].fall > 0) this.fallStreams[k] = mkStream(k + '-fall', { kind: 'fall', origin: FIX[k].outlet, height: FIX[k].fall, spread: FIX[k].spread || 0.025, n: k === 'shower' ? per : Math.round(per / 2), color: new THREE.Color(0x8fe9ff) });
    }
    this.leakStreams = {};
    for (const lv in LEAK_SPOT) {
      const curve = polyCurve(LEAK_SPOT[lv].path);
      this.leakStreams[lv] = {
        flow: mkStream('leak' + lv, { kind: 'path', curve, len: curve.getLength(), color: new THREE.Color(0xff4d6a), n: Math.round(per * 0.7) }),
        drip: mkStream('leakdrip' + lv, { kind: lv === 'pipe' ? 'spray' : 'fall', origin: LEAK_SPOT[lv].at, height: LEAK_SPOT[lv].drip || 0.5, spread: 0.01, color: new THREE.Color(0xff6b81), n: lv === 'pipe' ? per : 8 }),
      };
    }
    const dc = polyCurve(DRAIN);
    this.drainStream = mkStream('drain', { kind: 'path', curve: dc, len: dc.getLength(), color: new THREE.Color(0x4fe0a0) });
    // Şehir ölçeği akışları (büyük parçacıklar)
    const cp = polyCurve(CITY.toPlant), cr = polyCurve(CITY.toPark);
    this.cityDrain = mkStream('cityDrain', { kind: 'path', curve: cp, len: cp.getLength(), color: new THREE.Color(0x4fe0a0), size: 9 });
    this.cityReuse = mkStream('cityReuse', { kind: 'path', curve: cr, len: cr.getLength(), color: new THREE.Color(0x9ff5cb), size: 9 });

    const total = this.streams.reduce((a, s) => a + s.n, 0);
    this.inst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), total);
    this.inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    let idx = 0;
    for (const s of this.streams) { s.offset = idx; for (let i = 0; i < s.n; i++) this.inst.setColorAt(idx++, s.color); }
    this.inst.frustumCulled = false;
    this.scene.add(this.inst);
    this._m = new THREE.Matrix4(); this._p = new THREE.Vector3(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3();
  }

  // ── HTML etiketleri ───────────────────────────────────────────────────────
  _buildLabels() {
    this.labels = {};
    const mk = (key, pos, cls = '') => {
      const el = document.createElement('div');
      el.className = `twin-label ${cls}`; el.hidden = true;
      this.overlay.appendChild(el);
      this.labels[key] = { el, pos, until: 0, html: '', city: cls.includes('city') };
    };
    // Şehir görünümü etiketleri
    const up = (p, y) => p.clone().add(V(0, y, 0));
    mk('cPlant', up(CITY.plant, 5), 'city drain');
    mk('cPark', up(CITY.park, 5), 'city drain');
    mk('cNet', up(CITY.netLeaks[0], 3), 'city leak');
    mk('cDistrict', up(CITY.district, 4), 'city meter');
    mk('cHome', up(this.cityHomes[17], 2.5), 'city pump');
    mk('cOurs', V(0, 5, 0), 'city meter');
    for (const k in FIX) mk(k, FIX[k].label);
    mk('leak', V(0, 0, 0), 'leak');
    mk('meter', V(N.sensor.x - 0.4, 0.95, N.sensor.z), 'meter');
    mk('pump', V(N.pump.x, 1.3, N.pump.z), 'pump');
    mk('drain', DRAIN[2].clone().add(V(0, 0.5, 0)), 'drain');
  }

  _setLabel(key, html, show, flash = false) {
    const L = this.labels[key]; if (!L) return;
    L.show = show;
    if (html !== L.html) { L.el.innerHTML = html; L.html = html; }
    L.el.classList.toggle('flash', flash);
  }

  // ── Tıklanabilir bölgeler (görünmez kutular; üzerine gelince parlar) ──────
  _buildHits() {
    this.hits = [];
    const hitMat = () => new THREE.MeshBasicMaterial({ color: 0x46d6ff, transparent: true, opacity: 0.14, depthWrite: false, toneMapped: false });
    const box = (key, w, h, d, x, y, z, top, city = false) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), hitMat());
      m.position.set(x, y, z); m.visible = false;
      m.userData = { key, city, top: top || V(x, y + h / 2 + 0.15, z) };
      this.scene.add(m); this.hits.push(m); return m;
    };
    box('shower', 1.05, 2.0, 1.05, -3.45, 1.0, -2.45);
    box('sink', 0.6, 1.0, 0.85, -3.65, 0.5, -0.6, V(-3.6, 1.15, -0.6));
    box('toilet', 0.6, 0.9, 0.75, -2.35, 0.45, -2.6);
    box('washer', 0.7, 0.9, 0.7, -1.4, 0.45, -2.6);
    box('kitchen', 1.0, 0.6, 0.7, 1.6, 1.1, -2.65);
    box('pipe', 0.6, 0.5, 2.2, -3.75, 0.22, 1.4, V(-3.65, 0.65, 1.4)); // antrede, sol duvar dibinde görünen boru
    box('pump', 0.65, 1.05, 0.65, N.pump.x, 0.48, N.pump.z);
    box('sensor', 1.25, 0.6, 0.7, (N.meter.x + N.sensor.x) / 2, 0.3, N.sensor.z, V(N.sensor.x - 0.4, 0.75, N.sensor.z));
    // Atık su hattı (birkaç parça)
    for (let i = 0; i < DRAIN.length - 1; i++) {
      const a = DRAIN[i], b = DRAIN[i + 1];
      const c = a.clone().add(b).multiplyScalar(0.5);
      box('drain', Math.abs(b.x - a.x) + 0.45, 0.35, Math.abs(b.z - a.z) + 0.45, c.x, 0.12, c.z, DRAIN[2].clone().add(V(0, 0.45, 0)));
    }
    // Şehir: arıtma tesisi ve kaçak işaretleri
    box('cityPlant', 18, 4, 17, CITY.plant.x + 2.5, 1.5, CITY.plant.z + 0.7, CITY.plant.clone().add(V(0, 6, 0)), true);
    this.cityMarkers.forEach((mk, i) => {
      const key = i < CITY.netLeaks.length ? 'cityLeak' : 'cityHome';
      box(key, 3.2, 3.2, 3.2, mk.position.x, mk.position.y, mk.position.z, mk.position.clone().add(V(0, 2.2, 0)), true);
    });
    this.raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();

    // İmleç ipucu
    this.tipEl = document.createElement('div');
    this.tipEl.className = 'twin-tip'; this.tipEl.hidden = true;
    this.overlay.appendChild(this.tipEl);
    // Görev işaretleri ("buraya tıkla")
    this.beaconEls = {};
  }

  /** Tıklama geri çağrısı: cb(key) */
  onPick(cb) { this.pickCb = cb; }
  /** İpucu metni üreticisi: fn(key) → string | null (null = tıklanamaz) */
  setTipFn(fn) { this.tipFn = fn; }
  /** Görev işaretleri: ['shower'] veya [{key, text, cls, pos}]. İşaretin kendisi de tıklanır. */
  setBeacons(list = []) {
    const texts = {}, cls = {}; this.beaconPos = {};
    for (const b of list) { if (typeof b === 'string') texts[b] = '👆 Tıkla'; else { texts[b.key] = b.text || '👆 Tıkla'; cls[b.key] = b.cls || ''; this.beaconPos[b.key] = b.pos; } }
    this.beacons = new Set(Object.keys(texts));
    for (const k in this.beaconEls) if (!this.beacons.has(k)) { this.beaconEls[k].remove(); delete this.beaconEls[k]; }
    for (const k of this.beacons) {
      let el = this.beaconEls[k];
      if (!el) {
        el = this.beaconEls[k] = document.createElement('button');
        el.type = 'button'; el.hidden = true;
        el.addEventListener('click', () => this._pick(k));
        this.overlay.appendChild(el);
      }
      const cn = `twin-beacon ${cls[k] || ''}`;
      if (el.className !== cn) el.className = cn;
      if (el.textContent !== texts[k]) el.textContent = texts[k];
    }
  }

  _pickable(key) { return !this.tipFn || this.tipFn(key) != null; }

  _pick(key) {
    if (!this.pickCb || !this._pickable(key)) return;
    this.flashKey = key; this.flashAt = performance.now();
    this.pickCb(key);
  }

  _hitAt(e) {
    const r = this.canvas.getBoundingClientRect();
    this._ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this._ndc, this.camera);
    const city = this.cityLevel > 0.5;
    const cands = this.hits.filter(h => h.userData.city === city);
    for (const h of cands) h.updateMatrixWorld();
    // Seçili araçla tıklanamayanlar, arkalarındaki eşyayı kapatmasın
    const hit = this.raycaster.intersectObjects(cands, false).find(h => this._pickable(h.object.userData.key));
    return hit ? hit.object.userData.key : null;
  }

  _setHover(key, e) {
    this.hoverKey = key;
    if (key && this.tipFn) {
      const r = this.canvas.getBoundingClientRect();
      const txt = this.tipFn(key);
      if (this.tipEl._t !== txt) { this.tipEl.innerHTML = txt; this.tipEl._t = txt; }
      this.tipEl.hidden = false;
      const x = Math.min(e.clientX - r.left + 14, r.width - (this.tipEl.offsetWidth || 160) - 6);
      this.tipEl.style.transform = `translate(${x}px, ${e.clientY - r.top + 14}px)`;
    } else this.tipEl.hidden = true;
    this.canvas.style.cursor = key ? 'pointer' : 'grab';
  }

  // ── Etkileşim (sürükle-döndür + tıkla) ────────────────────────────────────
  _initInteraction() {
    let drag = false, px = 0, py = 0, sx = 0, sy = 0;
    this.canvas.style.cursor = 'grab';
    this.canvas.style.touchAction = 'pan-y';
    this.canvas.addEventListener('pointerdown', (e) => { drag = true; px = sx = e.clientX; py = sy = e.clientY; this.canvas.style.cursor = 'grabbing'; });
    window.addEventListener('pointermove', (e) => {
      if (!drag) {
        if (e.target === this.canvas && e.pointerType === 'mouse') this._setHover(this._hitAt(e), e);
        else if (this.hoverKey) this._setHover(null, e);
        return;
      }
      this.userAz = Math.max(-1.1, Math.min(0.9, this.userAz - (e.clientX - px) * 0.006));
      this.userEl = Math.max(-0.35, Math.min(0.5, this.userEl + (e.clientY - py) * 0.004));
      px = e.clientX; py = e.clientY;
    });
    window.addEventListener('pointerup', (e) => {
      if (!drag) return;
      drag = false; this.canvas.style.cursor = 'grab';
      if (Math.hypot(e.clientX - sx, e.clientY - sy) < 6 && e.target === this.canvas) {
        const key = this._hitAt(e);
        if (key) this._pick(key);
        if (e.pointerType === 'mouse') this._setHover(this._hitAt(e), e);
      }
    });
    this.canvas.addEventListener('pointerleave', (e) => { if (!drag) this._setHover(null, e); });
  }

  _updateHits(time) {
    const now = performance.now();
    const city = this.cityLevel > 0.5;
    for (const h of this.hits) {
      const k = h.userData.key;
      const flash = this.flashKey === k && now - this.flashAt < 500;
      h.visible = h.userData.city === city && (flash || this.beacons.has(k) || this.hoverKey === k);
      if (!h.visible) continue;
      h.material.color.setHex(flash ? 0x2ee6a0 : 0x46d6ff);
      h.material.opacity = flash ? 0.1 + 0.3 * (1 - (now - this.flashAt) / 500)
        : this.hoverKey === k ? 0.2 : 0.07 + 0.13 * (0.5 + 0.5 * Math.sin(time * 5));
    }
  }

  _labelBoxes() {
    return Object.values(this.labels).filter(L => !L.el.hidden && L.box).map(L => L.box);
  }

  _placeBeacons() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const v = new THREE.Vector3();
    const city = this.cityLevel > 0.5;
    const taken = this._labelBoxes();
    for (const k in this.beaconEls) {
      const el = this.beaconEls[k];
      const hit = this.hits.find(x => x.userData.key === k);
      if (!hit || hit.userData.city !== city) { el.hidden = true; continue; }
      v.copy(this.beaconPos[k] || hit.userData.top).project(this.camera);
      if (v.z > 1) { el.hidden = true; continue; }
      el.hidden = false;
      const half = (el.offsetWidth || 0) / 2 + 6;
      const x = Math.max(half, Math.min(w - half, ((v.x + 1) / 2) * w));
      const eh = el.offsetHeight || 0;
      let y = Math.max(eh + 6, Math.min(h - 6, ((1 - v.y) / 2) * h));
      // Bir bilgi etiketine ya da başka işarete denk gelirse üstüne, yer yoksa altına kay
      for (const b of taken.sort((p, q) => q.bottom - p.bottom)) {
        if (x + half < b.left || x - half > b.right || y + 8 < b.top || y - eh > b.bottom) continue;
        y = b.top - 8 - eh > 4 ? b.top - 8 : b.bottom + eh + 6;
      }
      taken.push({ left: x - half, right: x + half, top: y - eh, bottom: y });
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    }
  }

  _resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // Dar ekranda evi kadraja sığdırmak için uzaklaş
    this.rScale = Math.max(1, Math.pow(1.7 / this.camera.aspect, 0.85));
  }

  /** Kamerayı bir plana yumuşakça götür (SHOTS anahtarı) */
  focus(name) {
    this.shot = SHOTS[name] || SHOTS.overview;
    this.userAz = 0; this.userEl = 0;
  }

  /** Şehir ölçeği görünümünü aç/kapat */
  setCity(on) { this.cityOn = !!on; }

  // ── Şehir: mahalle blokları, sokak altı şebeke, ilçe arıtma tesisi, park ──
  _buildCity() {
    const g = this.cityGroup = new THREE.Group();
    g.visible = false;
    const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();

    const ground = new THREE.Mesh(new THREE.CircleGeometry(80, 64), new THREE.MeshStandardMaterial({ color: 0x0d2032, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.2; g.add(ground);

    // Bloklar (apartmanlar)
    const spots = [];
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
      if (Math.abs(i) <= 1 && Math.abs(j) <= 1) continue;          // ortada bizim ev
      if (i >= 2 && i <= 3 && j >= -4 && j <= -2) continue;         // arıtma tesisi alanı
      if (i >= 3 && j >= -1 && j <= 1) continue;                    // park
      spots.push([i * 9, j * 9]);
    }
    const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
    const blocks = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), spots.length);
    const m = new THREE.Matrix4(), c = new THREE.Color();
    this.cityHomes = [];
    spots.forEach(([x, z], k) => {
      const w = 3.5 + rnd() * 3, d = 3.5 + rnd() * 2.5, h = 1.5 + rnd() * 7;
      m.compose(V(x, 0, z), new THREE.Quaternion(), V(w, h, d));
      blocks.setMatrixAt(k, m);
      blocks.setColorAt(k, c.setHSL(0.57 + rnd() * 0.05, 0.25, 0.55 + rnd() * 0.25));
      this.cityHomes.push(V(x, h + 0.6, z));
    });
    g.add(blocks);

    // Sokak altı su şebekesi
    const net = new THREE.GridHelper(81, 9, 0x3dc8d6, 0x3dc8d6);
    net.material.transparent = true; net.material.opacity = 0.55; net.position.y = 0.05;
    g.add(net);

    // İlçe ana sayacı
    const dm = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 1.6, 24), new THREE.MeshStandardMaterial({ color: 0xc6903a, metalness: 0.8, roughness: 0.3 }));
    dm.position.copy(CITY.district).setY(0.8); g.add(dm);

    // Arıtma tesisi: havuzlar + Wilo pompa binası
    const water = new THREE.MeshStandardMaterial({ color: 0x2bb3a3, roughness: 0.1, metalness: 0.2, emissive: 0x0b4f48, emissiveIntensity: 0.6 });
    const concrete = new THREE.MeshStandardMaterial({ color: 0x9aa8b2, roughness: 0.9 });
    [[-4, -3], [4, -3], [-4, 4.5], [4, 4.5]].forEach(([dx, dz]) => {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 1.4, 32, 1, true), concrete);
      tank.position.set(CITY.plant.x + dx, 0.7, CITY.plant.z + dz); g.add(tank);
      const top = new THREE.Mesh(new THREE.CircleGeometry(3.15, 32), water);
      top.rotation.x = -Math.PI / 2; top.position.set(CITY.plant.x + dx, 1.25, CITY.plant.z + dz); g.add(top);
    });
    const ph = new THREE.Mesh(new THREE.BoxGeometry(4, 2.4, 3), new THREE.MeshStandardMaterial({ color: 0x009c82, roughness: 0.5 }));
    ph.position.set(CITY.plant.x + 9.5, 1.2, CITY.plant.z); g.add(ph);

    // Park (geri kazanılan suyla sulanan)
    const park = new THREE.Mesh(new THREE.CircleGeometry(9, 40), new THREE.MeshStandardMaterial({ color: 0x2e9e6b, roughness: 1 }));
    park.rotation.x = -Math.PI / 2; park.position.copy(CITY.park).setY(0.04); g.add(park);
    const tree = new THREE.ConeGeometry(1, 2.6, 8);
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x1f7a4f, roughness: 0.9 });
    for (let k = 0; k < 14; k++) {
      const a = rnd() * Math.PI * 2, r = 2 + rnd() * 6;
      const t = new THREE.Mesh(tree, treeMat);
      t.position.set(CITY.park.x + Math.cos(a) * r, 1.3, CITY.park.z + Math.sin(a) * r); g.add(t);
    }

    // Kaçak işaretleri: şebekede (kırmızı) ve evlerde DÖNGÜ'nün bulduğu (turuncu)
    this.cityMarkers = [];
    const mk = (pos, color, size) => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(size, 16, 12), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, toneMapped: false }));
      s.position.copy(pos); g.add(s); this.cityMarkers.push(s);
    };
    CITY.netLeaks.forEach(p => mk(p, 0xff3355, 1.1));
    [5, 17, 26, 38, 49].forEach(k => this.cityHomes[k] && mk(this.cityHomes[k], 0xffb020, 0.7));

    this.scene.add(g);
  }

  _updateCity(dt, time) {
    if (!this.cityDrain) return;
    this.cityLevel = lerp(this.cityLevel, this.cityOn ? 1 : 0, Math.min(1, dt * 1.6));
    const g = this.cityGroup;
    g.visible = this.cityLevel > 0.01;
    g.scale.set(1, Math.max(0.001, this.cityLevel), 1);
    this.cityMarkers.forEach((s, i) => s.scale.setScalar(this.cityLevel * (1 + 0.35 * Math.sin(time * 4 + i))));
    const show = this.cityLevel > 0.6;
    this.cityDrain.level = show ? 0.9 : 0; this.cityDrain.speed = 9;
    this.cityReuse.level = show ? 0.9 : 0; this.cityReuse.speed = 9;
    this._setLabel('cPlant', '🏭 İlçe arıtma tesisi<br><small>Wilo pompaları gelen yüke göre çalışır</small>', show);
    this._setLabel('cPark', '🌳 Park sulama · sokak temizliği<br><small>arıtılmış su şehre döner</small>', show);
    this._setLabel('cNet', '🔴 Şebeke kaybı bulundu<br><small>ana sayaç − bina sensörleri = sokaktaki kayıp</small>', show);
    this._setLabel('cDistrict', '📟 İlçe ana sayacı', show);
    this._setLabel('cHome', '🟠 DÖNGÜ evlerde gizli kaçak buldu', show);
    this._setLabel('cOurs', '🏠 Bizim ev', show);
  }

  // ── Her kare ──────────────────────────────────────────────────────────────
  _frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const time = this.clock.elapsedTime;
    const src = this.source && this.source();
    if (src && src.sim) this._sync(src, dt);

    // Kamera: hedef plana yumuşak geçiş
    const k = 1 - Math.exp(-dt * 1.8);
    const c = this.cam, s = this.shot;
    c.t.lerp(s.t, k); c.r = lerp(c.r, s.r, k); c.az = lerp(c.az, s.az, k); c.el = lerp(c.el, s.el, k);
    const az = c.az + this.userAz + Math.sin(time * 0.12) * 0.04;
    const el = Math.min(1.35, c.el + this.userEl);
    const R = c.r * this.rScale;
    this.camera.position.set(
      c.t.x + R * Math.sin(az) * Math.cos(el),
      c.t.y + R * Math.sin(el),
      c.t.z + R * Math.cos(az) * Math.cos(el),
    );
    this.camera.lookAt(c.t);

    this._updateCity(dt, time);
    this._updateParticles(dt, time);
    this._updatePulses(dt);
    this._updateHits(time);
    this.renderer.render(this.scene, this.camera);
    this._placeLabels();
    this._placeBeacons();
  }

  _sync({ sim, state }, dt) {
    const showLeak = !state.jury || state.revealed;
    const t = sim.t;
    const now = performance.now();

    // Simülatör yeniden kurulduysa veya geri sarıldıysa durumu sıfırla
    if (sim !== this.lastSim || t < this.lastT) {
      // Elle işlemde simülatör aynı saatte yeniden kurulur: akan musluklar sürsün
      if (t < this.lastT || t - this.lastT > 40) this.fixState = {};
      this.lastSim = sim; this.lastT = t; this.logSeen = sim.log.length;
    }
    // Yeni başlayan olaylar → armatürü gerçek zamanda en az ~1,4 sn göster
    if (t - this.lastT < 40) {
      for (const e of sim.day.events) {
        if (e.start >= this.lastT && e.start < t) {
          const realDur = Math.max(1.4, e.dur / Math.max(1, state.speed));
          const fs = this.fixState[e.type] || (this.fixState[e.type] = {});
          fs.until = Math.max(fs.until || 0, now + realDur * 1000);
          fs.rate = e.rate;
          this._pulse();
        }
      }
    }
    this.lastT = t;

    // YZ sınıflandırmaları → etiket flaşı
    for (let i = this.logSeen; i < sim.log.length; i++) {
      const e = sim.log[i];
      if (e.kind === 'event' && e.truth) {
        const fs = this.fixState[e.truth] || (this.fixState[e.truth] = {});
        fs.ai = { title: e.title, conf: e.confidence, ok: e.correct };
        fs.aiUntil = now + 2600;
      }
      if (e.kind === 'alarm' && e.method === 'dongu') this.alarmAt = now;
    }
    this.logSeen = sim.log.length;

    const cur = Math.max(0, t - 1);
    // Armatür akışları
    for (const k in FIX) {
      const fs = this.fixState[k] || {};
      const coverNow = sim.day.events.some(e => e.type === k && e.start <= t && e.start + e.dur > cur);
      const active = (fs.until || 0) > now || (coverNow && !state.playing && t > 0);
      const target = active ? clamp01((fs.rate || 6) / 10) * 0.85 + 0.15 : 0;
      this.flowStreams[k].level = lerp(this.flowStreams[k].level, target, Math.min(1, dt * 6));
      this.flowStreams[k].speed = 1.2 + (fs.rate || 6) * 0.25;
      if (this.fallStreams[k]) { this.fallStreams[k].level = this.flowStreams[k].level; this.fallStreams[k].speed = 2.4; }
      this.rings[k].material.opacity = this.flowStreams[k].level * 0.85;
      if (k === 'washer') this.washerDrum.rotation.z += dt * this.flowStreams[k].level * 8;

      const ai = (fs.aiUntil || 0) > now ? fs.ai : null;
      if (ai) this._setLabel(k, `<b>YZ:</b> ${ai.title} %${Math.round(ai.conf * 100)} ${ai.ok ? '✓' : '✗'}`, true, true);
      else if (active) this._setLabel(k, `${FIXTURES[k].icon} ${FIXTURES[k].label} · ${(fs.rate || 0).toFixed(1).replace('.', ',')} L/dk`, true);
      else this._setLabel(k, '', false);
    }

    // Kaçak
    const lvl = sim.opts.leakLevel;
    const spotKey = leakSpotOf(state);
    const leakNow = sim.leakInfo && t > sim.opts.leakStart ? sim.leak[cur] : 0;
    for (const lv in this.leakStreams) {
      const on = showLeak && lv === spotKey && leakNow > 0;
      const ls = this.leakStreams[lv];
      const target = on ? 0.35 + clamp01(leakNow / 0.8) * 0.65 : 0;
      ls.flow.level = lerp(ls.flow.level, target, Math.min(1, dt * 4));
      ls.flow.speed = 0.5 + leakNow * 2;
      ls.drip.level = ls.flow.level;
      ls.drip.speed = lv === 'pipe' ? 1.6 : 1.1;
    }
    const spot = LEAK_SPOT[spotKey];
    if (spot && showLeak && leakNow > 0) {
      this.leakGlow.position.copy(spot.at).add(V(0, 0.3, 0.2));
      this.leakGlow.intensity = 1.2 + Math.sin(performance.now() / 180) * 0.6;
      this.labels.leak.pos = spot.label;
      this._setLabel('leak', `💧 Gizli kaçak · ${spot.name}<br><small>${leakNow.toFixed(2).replace('.', ',')} L/dk · bugün ${Math.round(sim.leakLost)} L</small>`, true);
    } else {
      this.leakGlow.intensity = 0;
      this._setLabel('leak', '', false);
    }
    const puddleTarget = lvl === 3 && showLeak && leakNow > 0 ? Math.min(1.0, 0.2 + Math.sqrt(sim.leakLost) * 0.05) : 0.001;
    this.puddle.scale.setScalar(lerp(this.puddle.scale.x, puddleTarget, Math.min(1, dt * 2)));

    // Sensör LED'i: DÖNGÜ durumu
    const dg = sim.repaired ? null : sim.methods.dongu.alarms[0];
    const floorHigh = t > 0 && sim.floor[cur] > sim.model.floorThreshold;
    const col = dg ? (sim.floor[cur] > 0.5 ? 0xff3355 : 0xffb020) : floorHigh ? 0xffe066 : 0x2ee6a0;
    this.ledMat.color.setHex(col); this.ledLight.color.setHex(col);
    this.ledLight.intensity = 0.6 + (dg ? Math.abs(Math.sin(now / 200)) * 1.4 : 0);
    const flowNow = t ? sim.flow[cur] : 0;
    this.dial.rotation.y -= dt * flowNow * 0.9;
    this._setLabel('meter', `<b>Sayaç + DÖNGÜ sensörü</b><br>${flowNow.toFixed(2).replace('.', ',')} L/dk · ${(t ? sim.pressure[cur] : 3).toFixed(2).replace('.', ',')} bar`, true, (this.alarmAt || 0) > now - 3000);

    // Wilo basınç yönetimi
    const pmActive = state.pressureMgmt && cur >= PRESSURE.nightFrom && cur < PRESSURE.nightTo;
    this.pumpRing.material.opacity = lerp(this.pumpRing.material.opacity, state.pressureMgmt ? (pmActive ? 0.95 : 0.35) : 0, dt * 4);
    this.pumpRing.rotation.z += dt * (pmActive ? 2 : 0.5);
    this._setLabel('pump', pmActive ? `⚙️ Wilo basınç yönetimi<br><small>gece modu · ${PRESSURE.nightBar.toFixed(1).replace('.', ',')} bar</small>` : '⚙️ Wilo basınç yönetimi<br><small>gündüz · 3,0 bar</small>', state.pressureMgmt);

    // Arıtmaya giden hat
    const used = t ? sim.flow[cur] : 0;
    this.drainStream.level = lerp(this.drainStream.level, state.graywater ? clamp01(0.25 + used / 10) : 0, dt * 3);
    this.drainStream.speed = 1.1;
    this.drainMat.opacity = state.graywater ? 0.45 : 0.15;
    this._setLabel('drain', '🔄 İlçe arıtma tesisine', state.graywater);

    // Gün ışığı
    this._daylight(t);

    // HUD
    this.hud = { t, alarm: !!dg, floorHigh, showLeak };
    this._updateHud(sim, state, dg);
  }

  _daylight(t) {
    const rise = 6 * 60, set = 19.5 * 60;
    const p = (t - rise) / (set - rise);
    const d = p > 0 && p < 1 ? Math.sin(p * Math.PI) : 0;
    const twilight = clamp01(1 - Math.min(Math.abs(t - rise), Math.abs(t - set)) / 50) * 0.35;
    const day = Math.max(d, twilight);
    const ang = lerp(-0.3, Math.PI + 0.3, clamp01(p));
    this.sun.position.set(Math.cos(ang) * 12, 3 + Math.sin(Math.max(0.05, Math.min(Math.PI - 0.05, ang))) * 11, 7);
    this.sun.intensity = 0.1 + day * 1.9;
    this.sun.color.setHSL(lerp(0.6, 0.1, day), 0.6, 0.6 + day * 0.35); // gece mavimsi ay ışığı
    this.hemi.intensity = 0.14 + day * 0.7;
    this.scene.background.setRGB(lerp(0.02, 0.07, day), lerp(0.045, 0.17, day), lerp(0.085, 0.27, day));
    this.windowMat.emissive.setRGB(lerp(0.05, 0.62, day), lerp(0.08, 0.85, day), lerp(0.16, 1, day));
    this.scene.environmentIntensity = 0.1 + day * 0.55;
    const awake = (t > 6 * 60 && t < 8 * 60) || (t > 17.5 * 60 && t < 23.7 * 60);
    const lampOn = awake && day < 0.45 ? 1 : 0;
    for (const l of this.lamps) l.intensity = lerp(l.intensity, lampOn * 6, 0.08);
    this.isNight = day < 0.15;
  }

  _updateHud(sim, state, dg) {
    const h = this.overlay.querySelector('.twin-hud');
    if (!h) return;
    const t = sim.t;
    const status = dg
      ? `<span class="tw-chip ${sim.floor[Math.max(0, t - 1)] > 0.5 ? 'red' : 'amber'}">${dg.correct ? '🔔' : '⚠'} DÖNGÜ: kaçak alarmı (${fmtTime(dg.t)})</span>`
      : (this.hud.floorHigh ? '<span class="tw-chip yellow">DÖNGÜ: kalıcı akış izleniyor…</span>'
        : sim.repaired && this.hud.showLeak ? `<span class="tw-chip green">🔧 Kaçak ${fmtTime(sim.opts.leakEnd)}'de onarıldı · DÖNGÜ normal</span>`
        : '<span class="tw-chip green">DÖNGÜ: normal</span>');
    const html = `<span class="tw-time">${this.isNight ? '🌙' : '☀️'} ${fmtTime(t)}</span>${status}`;
    if (h._last !== html) { h.innerHTML = html; h._last = html; }
  }

  _pulse() {
    if (this.pulses.length > 6) return;
    const m = new THREE.Mesh(this.pulseGeo, new THREE.MeshBasicMaterial({ color: 0x3dc8d6, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.copy(this.sensorPos).setY(0.05); m.scale.setScalar(0.2);
    this.scene.add(m);
    this.pulses.push({ m, age: 0 });
  }

  _updatePulses(dt) {
    for (const p of this.pulses) {
      p.age += dt;
      p.m.scale.setScalar(0.2 + p.age * 2.6);
      p.m.material.opacity = Math.max(0, 0.8 - p.age * 0.9);
    }
    this.pulses = this.pulses.filter(p => {
      if (p.age < 0.9) return true;
      this.scene.remove(p.m); p.m.material.dispose(); return false;
    });
  }

  _updateParticles(dt, time) {
    const { _m: m, _p: p, _q: q, _s: s } = this;
    for (const st of this.streams) {
      const visibleCount = Math.round(st.level * st.n);
      for (let i = 0; i < st.n; i++) {
        const part = st.parts[i];
        const idx = st.offset + i;
        if (i >= visibleCount || st.level < 0.02) {
          s.setScalar(0); m.compose(p.set(0, -50, 0), q, s); this.inst.setMatrixAt(idx, m); continue;
        }
        let scale = 1;
        if (st.kind === 'path') {
          part.u = (part.u + (st.speed * dt) / st.len) % 1;
          st.curve.getPointAt(part.u, p);
          p.x += part.j.x * 0.03; p.y += part.j.y * 0.03; p.z += part.j.z * 0.03;
        } else if (st.kind === 'fall') {
          part.u = (part.u + st.speed * dt / Math.max(0.3, st.height)) % 1;
          const y = st.origin.y - part.u * part.u * st.height;
          p.set(st.origin.x + part.j.x * st.spread * (0.5 + part.u), y, st.origin.z + part.j.z * st.spread * (0.5 + part.u));
          scale = 0.75;
        } else { // spray (boru çatlağı)
          part.u = (part.u + st.speed * dt) % 1;
          const a = part.j.x * 2.2, r = part.u * 0.7;
          p.set(st.origin.x + Math.abs(Math.cos(a)) * r, st.origin.y + Math.sin(part.u * Math.PI) * (0.35 + part.j.y * 0.15), st.origin.z + Math.sin(a) * r * 0.6);
          scale = 0.7;
        }
        s.setScalar(scale * (st.size || 1) * (0.85 + 0.25 * Math.sin(time * 6 + i)));
        m.compose(p, q, s);
        this.inst.setMatrixAt(idx, m);
      }
    }
    this.inst.instanceMatrix.needsUpdate = true;
  }

  _placeLabels() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const v = new THREE.Vector3();
    for (const k in this.labels) {
      const L = this.labels[k];
      // Şehir görünümünde yalnızca şehir etiketleri, ev görünümünde yalnızca ev etiketleri
      const wrongMode = (this.cityLevel > 0.5) !== L.city;
      if (!L.show || wrongMode) { if (!L.el.hidden) L.el.hidden = true; continue; }
      v.copy(L.pos).project(this.camera);
      if (v.z > 1) { L.el.hidden = true; continue; }
      L.el.hidden = false;
      // Etiket kutunun dışına taşmasın
      const half = (L.el.offsetWidth || 0) / 2 + 6;
      const x = Math.max(half, Math.min(w - half, ((v.x + 1) / 2) * w));
      const y = Math.max((L.el.offsetHeight || 0) + 6, ((1 - v.y) / 2) * h);
      L.box = { left: x - half, right: x + half, top: y - L.el.offsetHeight, bottom: y };
      L.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    }
  }
}
