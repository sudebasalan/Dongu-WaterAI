/**
 * DÖNGÜ — Gelişmiş Three.js 3D Sahnesi
 * Su sayacı + sensör + data paketleri + 3D telefon + Wilo akıllı pompa & filtre arıtma döngüsü
 * Serbest fare (drag / orbit) etkileşimi destekli
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Su soldan sağa akar: sayaç önce, DÖNGÜ sensörü ondan sonra (ev tarafı)
const METER_X = -0.72;
const SENSOR_X = 0.74;

// 4. adımda sırayla gösterilen örnekler (değerler simülasyondaki tipik kullanımlarla aynı)
const AI_EXAMPLES = [
  { icon: '🚿', name: 'Duş', vals: ['9 L/dk', '6 dk', '1,2 sn'] },
  { icon: '🚽', name: 'Tuvalet', vals: ['6,5 L/dk', '55 sn', '4 sn'] },
  { icon: '🧺', name: 'Çamaşır', vals: ['11,5 L/dk', '96 sn', '0,1 sn'] },
  { icon: '🍽️', name: 'Mutfak', vals: ['5,5 L/dk', '84 sn', '0,7 sn'] },
];

// ── Yardımcı: lerp fonksiyonu ──────────────────────────────────────────────
function lerp(a, b, t) { return a + (b - a) * t; }

export class WaterMeterScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.animFrameId = null;
    this.clock = new THREE.Clock();
    this.currentStep = 0;
    this.particles = [];
    this.wifiRings = [];
    this.dataPackets = [];
    this.graywaterParticles = [];
    this.gwBubbles = [];
    this.treatElements = [];
    this.sinkElements = [];
    this.led = null;
    this.ledLight = null;
    this.phone3D = null;
    this.screenPlane = null;
    this._camLookAt = new THREE.Vector3();
    this.targetCameraPos = new THREE.Vector3(3, 1, 5);
    this.targetLookAt = new THREE.Vector3(0, 0, 0);
    this.flowSpeed = 0.3;
    this.userOrbit = { x: 0, y: 0 };
    this.isDragging = false;
    this.isWebGLAvailable = this._checkWebGL();
    this.isMobile = window.innerWidth < 768;
  }

  _checkWebGL() {
    try {
      const c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext &&
        (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch { return false; }
  }

  init() {
    if (!this.isWebGLAvailable) return false;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !this.isMobile,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.isMobile ? 1.5 : 2));
    this.renderer.setSize(this.canvas.clientWidth, this.canvas.clientHeight);
    this.renderer.shadowMap.enabled = !this.isMobile;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.3;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x060f1a, 0.055);
    // Ortam yansıması: metal sayaç ve krom parçalar gerçekçi parlar
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    this.distScale = 1;
    this.visible = true;
    new IntersectionObserver((en) => { this.visible = en.some(e => e.isIntersecting); }, { rootMargin: '150px' }).observe(this.canvas);

    this.camera = new THREE.PerspectiveCamera(
      42, this.canvas.clientWidth / this.canvas.clientHeight, 0.1, 100
    );
    this.camera.position.set(3, 1.5, 6);
    this._camLookAt.set(0, 0, 0);

    this._buildLights();
    this._buildMeter();
    this._buildSensor();
    this._buildParticles();
    this._buildWifiRings();
    this._buildDataPackets();
    this._buildPhone3D();
    this._buildNeuralNet();
    this._buildGraywaterLoop();
    this._buildEnvironment();
    this._initInteraction();
    this._startLoop();

    this._onResizeBound = this._onResize.bind(this);
    window.addEventListener('resize', this._onResizeBound);
    new ResizeObserver(this._onResizeBound).observe(this.canvas);
    this._onResize();
    return true;
  }

  // ── Fare / Dokunmatik İle 360° Serbest Döndürme Etkileşimi ────────────────
  _initInteraction() {
    let prevX = 0, prevY = 0;
    this.canvas.style.cursor = 'grab';

    this.canvas.addEventListener('pointerdown', e => {
      this.isDragging = true;
      prevX = e.clientX;
      prevY = e.clientY;
      this.canvas.style.cursor = 'grabbing';
    });

    window.addEventListener('pointermove', e => {
      if (!this.isDragging) return;
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      prevX = e.clientX;
      prevY = e.clientY;
      this.userOrbit.y += dx * 0.0055;
      this.userOrbit.x = Math.max(-0.45, Math.min(0.45, this.userOrbit.x + dy * 0.005));
    });

    window.addEventListener('pointerup', () => {
      this.isDragging = false;
      this.canvas.style.cursor = 'grab';
    });

    window.addEventListener('pointerleave', () => {
      this.isDragging = false;
      this.canvas.style.cursor = 'grab';
    });
  }

  // ── Işıklandırma ───────────────────────────────────────────────────────────
  _buildLights() {
    this.scene.add(new THREE.AmbientLight(0x0d2f4a, 0.9));

    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(6, 10, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 30;
    sun.shadow.camera.top = 6;
    sun.shadow.camera.bottom = -6;
    sun.shadow.camera.left = -6;
    sun.shadow.camera.right = 6;
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight(0x0FA3B1, 0.6);
    fill.position.set(-5, 2, -4);
    this.scene.add(fill);

    const rim = new THREE.DirectionalLight(0x1a6a8a, 0.4);
    rim.position.set(0, -2, -5);
    this.scene.add(rim);

    this.tealPoint = new THREE.PointLight(0x0FA3B1, 1.2, 10);
    this.tealPoint.position.set(0, 2, 2);
    this.scene.add(this.tealPoint);

    this.ledPointLight = new THREE.PointLight(0x00ff88, 0, 1.5);
    this.scene.add(this.ledPointLight);
  }

  // ── Su Sayacı (Türkiye'de yaygın mekanik tip: pirinç gövde, yukarı bakan kadran, kapak) ──
  _buildMeter() {
    this.meterGroup = new THREE.Group();
    const add = (geo, mat, x, y, z, parent = this.meterGroup) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
      parent.add(m); return m;
    };
    const brass = new THREE.MeshStandardMaterial({ color: 0xC6903A, metalness: 0.85, roughness: 0.3, envMapIntensity: 0.8 });
    const bluePlastic = new THREE.MeshStandardMaterial({ color: 0x1d5fae, metalness: 0.05, roughness: 0.45 });
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x4f93dd, metalness: 0.3, roughness: 0.2, transparent: true, opacity: 0.5, depthWrite: false });

    // Evin ana borusu: şeffaf, içinde akan su görünür
    const pipe = add(new THREE.CylinderGeometry(0.12, 0.12, 3.7, 24, 1, true), pipeMat, 0, 0, 0);
    pipe.rotation.z = Math.PI / 2; pipe.castShadow = false;

    // Sayaç gövdesi
    const g = this.waterMeter = new THREE.Group();
    g.position.x = METER_X;
    this.meterGroup.add(g);
    add(new THREE.CylinderGeometry(0.42, 0.3, 0.2, 40), brass, 0, -0.13, 0, g);
    add(new THREE.CylinderGeometry(0.42, 0.42, 0.2, 40), brass, 0, 0.07, 0, g);
    add(new THREE.CylinderGeometry(0.45, 0.45, 0.07, 40), brass, 0, 0.19, 0, g);
    // Boru bağlantı rekorları
    [-1, 1].forEach(d => {
      const neck = add(new THREE.CylinderGeometry(0.15, 0.15, 0.24, 24), brass, d * 0.47, 0, 0, g); neck.rotation.z = Math.PI / 2;
      const nut = add(new THREE.CylinderGeometry(0.19, 0.19, 0.12, 6), brass, d * 0.58, 0, 0, g); nut.rotation.z = Math.PI / 2;
    });
    // Mavi kadran yuvası + kadran yüzü
    add(new THREE.CylinderGeometry(0.4, 0.42, 0.16, 40), bluePlastic, 0, 0.3, 0, g);
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.35, 48), new THREE.MeshStandardMaterial({ map: this._dialTexture(), roughness: 0.7 }));
    face.rotation.x = -Math.PI / 2; face.position.y = 0.385; g.add(face);
    const rim = add(new THREE.TorusGeometry(0.37, 0.025, 10, 48), bluePlastic, 0, 0.385, 0, g); rim.rotation.x = Math.PI / 2;
    // Kırmızı ibre: su aktıkça döner
    this.needle = new THREE.Group();
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.01, 0.13), new THREE.MeshStandardMaterial({ color: 0xDD2222, emissive: 0x880000, emissiveIntensity: 0.3 }));
    hand.position.z = -0.045; this.needle.add(hand);
    this.needle.position.set(0, 0.395, 0.14); g.add(this.needle);
    // Açık duran kapak
    const lid = new THREE.Group(); lid.position.set(0, 0.39, -0.39); lid.rotation.x = -1.15; g.add(lid);
    add(new THREE.CylinderGeometry(0.38, 0.38, 0.03, 40), bluePlastic, 0, 0, 0.38, lid).rotation.x = 0;

    // Vurgu halkası: adıma göre sayacı ya da sensörü çevreler
    this.meterHighlight = new THREE.Mesh(
      new THREE.TorusGeometry(0.72, 0.02, 8, 64),
      new THREE.MeshStandardMaterial({
        color: 0x0FA3B1, emissive: 0x0FA3B1, emissiveIntensity: 2,
        transparent: true, opacity: 0,
      })
    );
    this.meterHighlight.rotation.x = Math.PI / 2;
    this.meterHighlight.position.y = -0.22;
    this.meterGroup.add(this.meterHighlight);

    this.meterGroup.position.y = -0.1;
    this.scene.add(this.meterGroup);
  }

  _canvasTexture(w, h, draw) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'));
    const tx = new THREE.CanvasTexture(c);
    tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4;
    return tx;
  }

  _dialTexture() {
    return this._canvasTexture(512, 512, (x) => {
      x.fillStyle = '#f7f8f6'; x.fillRect(0, 0, 512, 512);
      x.strokeStyle = '#223'; x.lineWidth = 4;
      // m³ sayacı
      x.font = 'bold 78px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
      [...'00147'].forEach((d, i) => {
        const cx = 104 + i * 66;
        x.fillStyle = '#14181d'; x.fillRect(cx - 30, 130, 60, 92);
        x.fillStyle = '#fff'; x.fillText(d, cx, 179);
      });
      x.fillStyle = '#14181d'; x.font = 'bold 46px Arial'; x.fillText('m³', 440, 180);
      // Alt ibre kadranı
      x.beginPath(); x.arc(256, 358, 92, 0, Math.PI * 2); x.stroke();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        x.beginPath(); x.moveTo(256 + Math.cos(a) * 78, 358 + Math.sin(a) * 78); x.lineTo(256 + Math.cos(a) * 92, 358 + Math.sin(a) * 92); x.stroke();
      }
    });
  }

  // ── DÖNGÜ Sensörü: sayaçtan ayrı, sayaçtan sonra (ev tarafında) boruya bağlı ──
  _buildSensor() {
    const g = this.sensorGroup = new THREE.Group();
    const add = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.castShadow = true; g.add(m); return m;
    };
    const steel = new THREE.MeshStandardMaterial({ color: 0xc9d2da, metalness: 0.9, roughness: 0.25 });
    const shell = new THREE.MeshStandardMaterial({ color: 0xeef4f7, metalness: 0.05, roughness: 0.4 });
    const teal = new THREE.MeshStandardMaterial({ color: 0x0FA3B1, emissive: 0x0FA3B1, emissiveIntensity: 0.35, roughness: 0.4 });

    // Boruya bağlantı somunları
    [-1, 1].forEach(d => {
      const nut = add(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 6), steel, d * 0.41, 0, 0); nut.rotation.z = Math.PI / 2;
    });
    // Gövde
    add(new THREE.BoxGeometry(0.7, 0.42, 0.46), shell, 0, 0.02, 0);
    add(new THREE.BoxGeometry(0.71, 0.035, 0.47), teal, 0, 0.215, 0);
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.24), new THREE.MeshBasicMaterial({
      transparent: true, toneMapped: false,
      map: this._canvasTexture(600, 240, (x) => {
        x.fillStyle = '#0D3461'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.font = '800 118px Inter, Arial'; x.fillText('DÖNGÜ', 300, 92);
        x.fillStyle = '#0b7f8b'; x.font = '600 50px Inter, Arial'; x.fillText('akış + basınç', 300, 190);
      }),
    }));
    label.position.set(0, 0.0, 0.233); g.add(label);

    // Şeffaf kapak altında devre kartı ve işlemci
    const board = add(new THREE.BoxGeometry(0.58, 0.03, 0.36), new THREE.MeshStandardMaterial({ color: 0x1f7a3a, metalness: 0.2, roughness: 0.6 }), 0, 0.25, 0);
    board.receiveShadow = true;
    add(new THREE.BoxGeometry(0.18, 0.04, 0.14), new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.4, roughness: 0.5 }), -0.08, 0.285, 0);
    const cover = add(new THREE.BoxGeometry(0.68, 0.14, 0.44), new THREE.MeshStandardMaterial({ color: 0xbfefff, roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false }), 0, 0.302, 0);
    cover.castShadow = false;

    this.led = add(new THREE.SphereGeometry(0.03, 12, 12), new THREE.MeshStandardMaterial({
      color: 0x00ff88, emissive: 0x00ff88, emissiveIntensity: 3, transparent: true, opacity: 0.95,
    }), 0.18, 0.29, 0.1);
    this.led.castShadow = false;

    // Anten
    add(new THREE.CylinderGeometry(0.014, 0.014, 0.36, 10), steel, 0.27, 0.55, -0.15);
    add(new THREE.SphereGeometry(0.024, 10, 10), steel, 0.27, 0.74, -0.15);

    this.ledPointLight.position.set(0.18, 0.5, 0.2);
    g.add(this.ledPointLight);

    g.position.set(SENSOR_X, 0, 0);
    g.visible = false;
    this.meterGroup.add(g);
  }

  // ── Su Parçacıkları ────────────────────────────────────────────────────────
  _buildParticles() {
    this.particleGroup = new THREE.Group();
    const count = this.isMobile ? 40 : 80;
    const geo = new THREE.SphereGeometry(0.02, 5, 5);

    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x3DC8D6, emissive: 0x0FA3B1, emissiveIntensity: 0.4,
        transparent: true, opacity: 0.75,
      });
      const p = new THREE.Mesh(geo, mat);
      p.userData = {
        t: Math.random(),
        speed: 0.18 + Math.random() * 0.22,
        radOff: (Math.random() - 0.5) * 0.08,
        yOff: (Math.random() - 0.5) * 0.06,
      };
      this.particleGroup.add(p);
      this.particles.push(p);
    }
    this.scene.add(this.particleGroup);
  }

  // ── Wi-Fi Halkaları ───────────────────────────────────────────────────────
  _buildWifiRings() {
    this.wifiGroup = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.09 + i * 0.09, 0.009, 8, 36),
        new THREE.MeshStandardMaterial({
          color: 0x0FA3B1, emissive: 0x0FA3B1, emissiveIntensity: 1,
          transparent: true, opacity: 0,
        })
      );
      ring.rotation.x = Math.PI / 2;
      ring.userData.delay = i * 0.28;
      this.wifiRings.push(ring);
      this.wifiGroup.add(ring);
    }
    this.wifiGroup.position.set(SENSOR_X + 0.27, 0.68, -0.15); // anten ucu
    this.wifiGroup.visible = false;
    this.scene.add(this.wifiGroup);
  }

  // ── Veri Paketleri ────────────────────────────────────────────────────────
  _buildDataPackets() {
    this.dataPacketGroup = new THREE.Group();
    const pkMat = new THREE.MeshStandardMaterial({
      color: 0x0FA3B1, emissive: 0x0FA3B1, emissiveIntensity: 0.8,
      transparent: true, opacity: 0,
    });
    for (let i = 0; i < 8; i++) {
      const pk = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.04), pkMat.clone());
      pk.userData = {
        t: i / 8,
        speed: 0.25 + Math.random() * 0.1,
      };
      this.dataPacketGroup.add(pk);
      this.dataPackets.push(pk);
    }
    this.dataPacketGroup.visible = false;
    this.scene.add(this.dataPacketGroup);
  }

  // ── 3D Telefon ────────────────────────────────────────────────────────────
  _buildPhone3D() {
    this.phoneGroup = new THREE.Group();

    const phoneMat = new THREE.MeshStandardMaterial({
      color: 0x1a1a2e, metalness: 0.7, roughness: 0.25,
    });
    const phoneBody = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.1, 0.055), phoneMat);
    phoneBody.castShadow = true;
    this.phoneGroup.add(phoneBody);

    const edgeMat = new THREE.MeshStandardMaterial({ color: 0x444466, metalness: 0.9, roughness: 0.1 });
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.64, 1.14, 0.065), edgeMat);
    this.phoneGroup.add(edge);

    const phoneFront = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.1, 0.055), phoneMat);
    phoneFront.position.z = 0.004;
    this.phoneGroup.add(phoneFront);

    const screenMat = new THREE.MeshStandardMaterial({
      color: 0x0a1628, emissive: 0x0d1f38, emissiveIntensity: 0.3, roughness: 0.05,
    });
    this.screenMesh = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.95, 0.001), screenMat);
    this.screenMesh.position.z = 0.032;
    this.phoneGroup.add(this.screenMesh);

    const uiColors = [
      { color: 0x0FA3B1, pos: [-0.1, 0.3, 0.034], size: [0.2, 0.06, 0.001] },
      { color: 0x2E9E6B, pos: [0.1, 0.1, 0.034], size: [0.15, 0.08, 0.001] },
      { color: 0x1a4a73, pos: [-0.1, -0.05, 0.034], size: [0.3, 0.05, 0.001] },
      { color: 0xD1495B, pos: [0, -0.25, 0.034], size: [0.42, 0.14, 0.001] },
      { color: 0x0FA3B1, pos: [-0.15, 0.17, 0.034], size: [0.08, 0.04, 0.001] },
      { color: 0x0FA3B1, pos: [-0.05, 0.17, 0.034], size: [0.08, 0.06, 0.001] },
      { color: 0x0FA3B1, pos: [0.05, 0.17, 0.034], size: [0.08, 0.03, 0.001] },
      { color: 0x0FA3B1, pos: [0.15, 0.17, 0.034], size: [0.08, 0.07, 0.001] },
    ];
    this.screenUIElements = [];
    uiColors.forEach(u => {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(...u.size),
        new THREE.MeshStandardMaterial({
          color: u.color, emissive: u.color, emissiveIntensity: 0.5,
          transparent: true, opacity: 0,
        })
      );
      mesh.position.set(...u.pos);
      this.phoneGroup.add(mesh);
      this.screenUIElements.push(mesh);
    });

    this.screenGlow = new THREE.PointLight(0x0FA3B1, 0, 2);
    this.screenGlow.position.set(0, 0, 0.5);
    this.phoneGroup.add(this.screenGlow);

    this.phoneGroup.position.set(2.2, 0, 0);
    this.phoneGroup.rotation.y = -0.4;
    this.phoneGroup.visible = false;
    this.scene.add(this.phoneGroup);
  }

  // ── Yapay zekâ: sensörün ölçtükleri → ağ → tanınan eşya (temsili) ─────────
  _buildNeuralNet() {
    const g = this.neuralGroup = new THREE.Group();
    this.aiIdx = -1; this.aiFade = 0;
    const X = [-0.78, 0, 0.78], rows = [3, 5, 4], gap = [0.62, 0.44, 0.56];
    const yOf = (li, i) => ((rows[li] - 1) / 2 - i) * gap[li];

    // Yazılı kart: draw() ile içeriği değişir
    const card = (w, h, x, y, draw) => {
      const cv = document.createElement('canvas'); cv.width = Math.round(w * 400); cv.height = Math.round(h * 400);
      const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0, toneMapped: false, fog: false, depthWrite: false }));
      m.position.set(x, y, 0.05); g.add(m);
      const paint = (...a) => { const c = cv.getContext('2d'); c.clearRect(0, 0, cv.width, cv.height); draw(c, cv.width, cv.height, ...a); map.needsUpdate = true; };
      return { m, paint };
    };
    const box = (c, w, h, fill, stroke) => {
      c.beginPath(); c.roundRect(6, 6, w - 12, h - 12, 30); c.fillStyle = fill; c.fill();
      c.lineWidth = 6; c.strokeStyle = stroke; c.stroke();
    };
    const F = (px, wt = 700) => `${wt} ${px}px Inter, "Segoe UI", Arial, "Segoe UI Emoji", sans-serif`;

    this.aiCards = [];
    const heading = (t, x) => {
      const k = card(1.25, 0.2, x, 1.32, (c, w, h) => { c.font = F(44); c.fillStyle = '#3DC8D6'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, w / 2, h / 2); });
      k.paint(); this.aiCards.push(k);
    };
    heading('Sensör ölçer', -1.72); heading('Yapay zekâ', 0); heading('Eşyayı tanır', 1.72);

    this.aiInputs = ['Akış', 'Süre', 'Vana kapanışı'].map((name, i) => {
      const k = card(1.15, 0.46, -1.72, yOf(0, i), (c, w, h, val) => {
        box(c, w, h, '#0d3461', 'rgba(61,200,214,0.55)');
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = F(38, 600); c.fillStyle = '#A8C0CF'; c.fillText(name, w / 2, 58);
        c.font = F(58, 800); c.fillStyle = '#fff'; c.fillText(val, w / 2, 124);
      });
      this.aiCards.push(k); return k;
    });
    this.aiOutputs = AI_EXAMPLES.map((e, i) => {
      const k = card(1.15, 0.42, 1.72, yOf(2, i), (c, w, h, on) => {
        box(c, w, h, on ? '#1f8a5b' : '#0b2744', on ? '#7dffc4' : 'rgba(168,192,207,0.3)');
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = F(50, 800); c.fillStyle = on ? '#fff' : '#8fa9ba';
        c.fillText(`${e.icon} ${e.name}${on ? ' ✓' : ''}`, w / 2, h / 2 + 3);
      });
      this.aiCards.push(k); return k;
    });

    // Düğümler ve bağlantılar
    const pos = rows.map((n, li) => Array.from({ length: n }, (_, i) => new THREE.Vector3(X[li], yOf(li, i), 0)));
    this.aiNodes = pos.map(col => col.map(v => {
      const n = new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 16), new THREE.MeshBasicMaterial({ color: 0x3DC8D6, transparent: true, opacity: 0, toneMapped: false, fog: false }));
      n.position.copy(v); g.add(n); return n;
    }));
    this.aiLines = [];
    const link = (a, b, out) => {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: 0x3DC8D6, transparent: true, opacity: 0, fog: false }));
      l.userData.out = out; g.add(l); this.aiLines.push(l);
    };
    pos[0].forEach(a => { link(new THREE.Vector3(-1.14, a.y, 0), a, -1); pos[1].forEach(b => link(a, b, -1)); });
    pos[1].forEach(a => pos[2].forEach((b, o) => link(a, b, o)));
    pos[2].forEach((a, o) => link(a, new THREE.Vector3(1.14, a.y, 0), o));

    // Soldan sağa ilerleyen sinyaller
    this.aiPos = pos;
    this.aiPulses = Array.from({ length: 9 }, (_, i) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 10), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, toneMapped: false, fog: false }));
      m.userData = { from: i % 3, mid: (i * 2) % 5, off: (i % 3) * 0.06 + Math.floor(i / 3) * 0.14 };
      m.position.z = 0.02; g.add(m); return m;
    });

    g.position.y = 0.05;
    g.visible = false;
    this.scene.add(g);
  }

  _updateNeuralNet(t) {
    if (!this.neuralGroup.visible) { this.aiFade = 0; return; }
    this.aiFade = lerp(this.aiFade, 1, 0.06);
    // Her 3,6 saniyede bir yeni kullanım: önce ölçüm, sonra tanıma
    const CYCLE = 3.6, k = Math.floor(t / CYCLE) % AI_EXAMPLES.length, u = (t % CYCLE) / CYCLE;
    const known = u > 0.42;
    const sig = k * 2 + (known ? 1 : 0);
    if (sig !== this.aiIdx) {
      this.aiIdx = sig;
      this.aiInputs.forEach((c, i) => c.paint(AI_EXAMPLES[k].vals[i]));
      this.aiOutputs.forEach((c, i) => c.paint(known && i === k));
    }
    const f = this.aiFade;
    this.aiCards.forEach(c => { c.m.material.opacity = f; });
    this.aiOutputs.forEach((c, i) => c.m.scale.setScalar(lerp(c.m.scale.x, known && i === k ? 1.1 : 1, 0.12)));
    this.aiNodes.forEach((col, li) => col.forEach((n, i) => {
      const on = li === 2 ? known && i === k : u > li * 0.14;
      n.material.opacity = f * (on ? 1 : 0.45);
      n.material.color.setHex(li === 2 && on ? 0x7dffc4 : 0x3DC8D6);
    }));
    this.aiLines.forEach(l => {
      const on = known && l.userData.out === k;
      l.material.opacity = f * (on ? 0.95 : 0.22);
      l.material.color.setHex(on ? 0x7dffc4 : 0x3DC8D6);
    });
    this.aiPulses.forEach(m => {
      const p = (u - m.userData.off) / 0.3;
      if (p <= 0 || p >= 1) { m.material.opacity = 0; return; }
      const a = this.aiPos[0][m.userData.from], b = this.aiPos[1][m.userData.mid], c = this.aiPos[2][k];
      if (p < 0.5) m.position.lerpVectors(a, b, p * 2); else m.position.lerpVectors(b, c, p * 2 - 1);
      m.material.opacity = f;
    });
  }

  // ── Ev → İlçe/Şehir Arıtma Tesisi → Şehre Geri Dönüş (Wilo pompalı) ─────
  _buildGraywaterLoop() {
    this.graywaterGroup = new THREE.Group();

    // 1. Ev (kullanılan su) — Sol
    const sourceGroup = new THREE.Group();
    const sourceMat = new THREE.MeshStandardMaterial({
      color: 0x1a4a6e, metalness: 0.6, roughness: 0.3, transparent: true, opacity: 0
    });
    this.gwSource = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.45, 0.4), sourceMat);
    sourceGroup.add(this.gwSource);

    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.95, roughness: 0.1, transparent: true, opacity: 0 });
    const faucet = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.28, 12), chromeMat);
    faucet.position.set(0, 0.3, 0);
    faucet.rotation.z = -0.3;
    sourceGroup.add(faucet);
    sourceGroup.position.set(-2.2, 0.6, 0);
    this.graywaterGroup.add(sourceGroup);

    // 2. İlçe/Şehir Arıtma Tesisi & Wilo Akıllı Pompa (Merkez)
    const treatGroup = new THREE.Group();

    const glassTankMat = new THREE.MeshStandardMaterial({
      color: 0x44bbaa, metalness: 0.1, roughness: 0.05,
      transparent: true, opacity: 0, depthWrite: false
    });
    this.gwTreat = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.15, 32), glassTankMat);
    treatGroup.add(this.gwTreat);

    const sandMat = new THREE.MeshStandardMaterial({ color: 0xc4a36b, roughness: 0.9, transparent: true, opacity: 0 });
    const sandLayer = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.22, 24), sandMat);
    sandLayer.position.y = -0.36;
    treatGroup.add(sandLayer);

    const carbonMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.8, transparent: true, opacity: 0 });
    const carbonLayer = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.28, 24), carbonMat);
    carbonLayer.position.y = -0.1;
    treatGroup.add(carbonLayer);

    const uvMat = new THREE.MeshStandardMaterial({
      color: 0xa855f7, emissive: 0xa855f7, emissiveIntensity: 2.0, transparent: true, opacity: 0
    });
    this.gwUVCore = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.75, 16), uvMat);
    treatGroup.add(this.gwUVCore);

    this.gwUVLight = new THREE.PointLight(0xa855f7, 0, 2.5);
    treatGroup.add(this.gwUVLight);

    // Yükselen mikro kabarcıklar
    this.gwBubbles = [];
    const bubbleGeo = new THREE.SphereGeometry(0.018, 6, 6);
    const bubbleMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0 });
    for (let i = 0; i < 14; i++) {
      const b = new THREE.Mesh(bubbleGeo, bubbleMat.clone());
      b.position.set((Math.random() - 0.5) * 0.28, -0.35 + Math.random() * 0.7, (Math.random() - 0.5) * 0.28);
      b.userData = { speed: 0.15 + Math.random() * 0.2, minY: -0.35, maxY: 0.4 };
      treatGroup.add(b);
      this.gwBubbles.push(b);
    }

    // Wilo Akıllı Pompa Motoru
    const wiloMat = new THREE.MeshStandardMaterial({ color: 0x0FA3B1, metalness: 0.8, roughness: 0.25, transparent: true, opacity: 0 });
    const pumpMotor = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.38, 20), wiloMat);
    pumpMotor.rotation.z = Math.PI / 2;
    pumpMotor.position.set(0.65, -0.2, 0);
    treatGroup.add(pumpMotor);

    const ctrlMat = new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.5, roughness: 0.5, transparent: true, opacity: 0 });
    const pumpCtrl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.16), ctrlMat);
    pumpCtrl.position.set(0.65, 0.02, 0);
    treatGroup.add(pumpCtrl);

    this.pumpLED = new THREE.Mesh(
      new THREE.SphereGeometry(0.02, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0x2E9E6B, emissive: 0x2E9E6B, emissiveIntensity: 2, transparent: true, opacity: 0 })
    );
    this.pumpLED.position.set(0.65, 0.1, 0.08);
    treatGroup.add(this.pumpLED);

    // Tesisin arka sırasındaki ek arıtma havuzları (malzemeyi ana tankla paylaşır,
    // böylece aynı anda görünür/kaybolur)
    [[-0.95, -0.15, -0.65, 0.8], [0.15, -0.1, -1.05, 0.9], [1.2, -0.15, -0.7, 0.75]].forEach(([x, y, z, sc]) => {
      const tank = this.gwTreat.clone();
      tank.position.set(x, y, z);
      tank.scale.setScalar(sc);
      treatGroup.add(tank);
      const sand = sandLayer.clone();
      sand.position.set(x, y - 0.36 * sc, z);
      sand.scale.setScalar(sc);
      treatGroup.add(sand);
    });

    this.treatElements = [sandLayer, carbonLayer, this.gwUVCore, pumpMotor, pumpCtrl, this.pumpLED];
    treatGroup.position.set(0, -0.7, 0);
    this.graywaterGroup.add(treatGroup);

    // 3. Şehre geri dönüş: park / yeşil alan (Sağ)
    const sinkGroup = new THREE.Group();
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x2E9E6B, metalness: 0.05, roughness: 0.8, transparent: true, opacity: 0 });
    this.gwSink = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.1, 0.7), grassMat);
    this.gwSink.position.y = -0.3;
    sinkGroup.add(this.gwSink);

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5230, roughness: 0.9, transparent: true, opacity: 0 });
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x3fbf7f, roughness: 0.7, transparent: true, opacity: 0 });
    this.sinkElements = [];
    [[-0.25, 0.1], [0.22, -0.12]].forEach(([x, z]) => {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.3, 8), trunkMat);
      trunk.position.set(x, -0.1, z);
      const crown = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.36, 12), crownMat);
      crown.position.set(x, 0.2, z);
      sinkGroup.add(trunk, crown);
      this.sinkElements.push(trunk, crown);
    });

    sinkGroup.position.set(2.2, 0.6, 0);
    this.graywaterGroup.add(sinkGroup);

    // Boru hatları
    const arrowMat = new THREE.LineBasicMaterial({ color: 0x2E9E6B, transparent: true, opacity: 0 });
    const makeLine = (from, to) => {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(...from), new THREE.Vector3(...to)
      ]);
      const line = new THREE.Line(geo, arrowMat.clone());
      this.graywaterGroup.add(line);
      return line;
    };
    this.gwLines = [
      makeLine([-2.2, 0.4, 0], [0, -0.2, 0]),
      makeLine([0.65, -0.2, 0], [2.2, 0.3, 0]),
    ];

    // Su akış parçacıkları (ev → tesis → şehir)
    const gwMat = new THREE.MeshStandardMaterial({
      color: 0x2E9E6B, emissive: 0x1a7a4a, emissiveIntensity: 0.6,
      transparent: true, opacity: 0,
    });
    for (let i = 0; i < 24; i++) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), gwMat.clone());
      p.userData = { t: i / 24, path: i < 12 ? 0 : 1 };
      this.graywaterGroup.add(p);
      this.graywaterParticles.push(p);
    }

    // Döngü halkası
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x2E9E6B, emissive: 0x2E9E6B, emissiveIntensity: 0.5,
      transparent: true, opacity: 0,
    });
    this.gwRing = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.035, 8, 48), ringMat);
    this.gwRing.position.set(0, 0.35, 0.4);
    this.graywaterGroup.add(this.gwRing);

    this.gwGlow = new THREE.PointLight(0x2E9E6B, 0, 4);
    this.gwGlow.position.set(0, 0, 0.5);
    this.graywaterGroup.add(this.gwGlow);

    this.graywaterGroup.scale.setScalar(0.85);
    this.graywaterGroup.visible = false;
    this.scene.add(this.graywaterGroup);
  }

  // ── Zemin ve Ortam ────────────────────────────────────────────────────────
  _buildEnvironment() {
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x060f1a, metalness: 0.3, roughness: 0.8,
    });
    const floor = this.floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.5;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const gridHelper = this.grid = new THREE.GridHelper(20, 20, 0x0FA3B1, 0x0a2a3a);
    gridHelper.position.y = -1.49;
    gridHelper.material.transparent = true;
    gridHelper.material.opacity = 0.2;
    this.scene.add(gridHelper);

    const bgGeo = new THREE.BufferGeometry();
    const bgCount = this.isMobile ? 60 : 150;
    const positions = new Float32Array(bgCount * 3);
    for (let i = 0; i < bgCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 20;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 10;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 10 - 5;
    }
    bgGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.bgParticles = new THREE.Points(bgGeo, new THREE.PointsMaterial({
      color: 0x0FA3B1, size: 0.025, transparent: true, opacity: 0.3,
    }));
    this.scene.add(this.bgParticles);
  }

  // ── Adım Kontrolü ─────────────────────────────────────────────────────────
  setStep(step) {
    this.currentStep = step;

    this.sensorGroup.visible = false;
    this.wifiGroup.visible = false;
    this.dataPacketGroup.visible = false;
    this.neuralGroup.visible = false;
    this.phoneGroup.visible = false;
    this.graywaterGroup.visible = false;
    this.meterGroup.visible = true;

    switch (step) {
      case 0:
        this.targetCameraPos.set(0.9, 2.0, 4.9);
        this.targetLookAt.set(-0.15, 0, 0);
        this.flowSpeed = 0.45;
        this._setMeterHighlight(0.4);
        break;

      case 1:
        this.targetCameraPos.set(0.9, 1.6, 4.1);
        this.targetLookAt.set(0.1, 0.1, 0);
        this.flowSpeed = 0.3;
        this.sensorGroup.visible = true;
        this._setMeterHighlight(0.7);
        break;

      case 2:
        this.targetCameraPos.set(-1.5, 1.2, 4.5);
        this.targetLookAt.set(0, 0.5, 0);
        this.flowSpeed = 0.5;
        this.sensorGroup.visible = true;
        this.wifiGroup.visible = true;
        this.dataPacketGroup.visible = true;
        this._setMeterHighlight(0.3);
        break;

      case 3:
        this.targetCameraPos.set(0, 0.25, 6.9);
        this.targetLookAt.set(0, 0.15, 0);
        this.flowSpeed = 0.2;
        this.meterGroup.visible = false; // sayaç, ağın önüne geçmesin
        this.neuralGroup.visible = true;
        this._setMeterHighlight(0.1);
        break;

      case 4:
        this.targetCameraPos.set(2.5, 0.8, 4.5);
        this.targetLookAt.set(1.8, 0.3, 0);
        this.flowSpeed = 0.3;
        this.sensorGroup.visible = true;
        this.wifiGroup.visible = true;
        this.phoneGroup.visible = true;
        this.dataPacketGroup.visible = true;
        this._setMeterHighlight(0.2);
        break;

      // Telefonun içi: kamera ekrana dalar, üstünde Su İzim sayfaları açılır (appScreens.js)
      case 5: case 6: case 7: case 8:
        this.targetCameraPos.set(2.2 - Math.sin(0.4) * 0.62, 0.02, Math.cos(0.4) * 0.62);
        this.targetLookAt.set(2.2, 0, 0);
        this.flowSpeed = 0.3;
        this.phoneGroup.visible = true;
        this._setMeterHighlight(0);
        break;

      case 9:
        // Ev → ilçe tesisi → şehir: sayaç gizlenir, tüm akış kadraja sığar
        this.targetCameraPos.set(0, 1.6, 9);
        this.targetLookAt.set(0, -0.1, 0);
        this.flowSpeed = 0.25;
        this.meterGroup.visible = false;
        this.graywaterGroup.visible = true;
        this._setMeterHighlight(0.1);
        break;
    }
    this.particleGroup.visible = this.meterGroup.visible;
    this.floor.visible = this.grid.visible = step !== 3; // şema sade zeminde dursun
  }

  _setMeterHighlight(opacity) {
    if (!this.meterHighlight) return;
    this.meterHighlight.material.opacity = opacity;
    this.meterHighlight.position.x = this.sensorGroup.visible ? SENSOR_X : METER_X;
  }

  // ── Render Döngüsü ─────────────────────────────────────────────────────────
  _startLoop() {
    const tick = () => {
      this.animFrameId = requestAnimationFrame(tick);
      // Ekranda değilken çizme: sayfanın geri kalanı (simülasyon, dijital ikiz) akıcı kalır
      if (this.visible) this._update();
    };
    tick();
  }

  _update() {
    const t = this.clock.getElapsedTime();
    const DT = 0.016;

    // Serbest fare döndürmesi & yumuşak kamera takibi
    if (!this.isDragging) {
      this.userOrbit.x = lerp(this.userOrbit.x, 0, 0.025);
      this.userOrbit.y = lerp(this.userOrbit.y, 0, 0.025);
    }

    const dynamicTargetPos = this.targetCameraPos.clone();
    dynamicTargetPos.x += Math.sin(this.userOrbit.y) * 2.2;
    dynamicTargetPos.z += (Math.cos(this.userOrbit.y) - 1) * 2.2;
    dynamicTargetPos.y += this.userOrbit.x * 1.8;
    // Dar/dikey ekranda nesneler kadraja sığsın diye kamerayı geri çek
    const inPhone = this.currentStep >= 5 && this.currentStep <= 8;
    if (this.distScale !== 1 && !inPhone) {
      dynamicTargetPos.sub(this.targetLookAt).multiplyScalar(this.distScale).add(this.targetLookAt);
    }

    this.camera.position.lerp(dynamicTargetPos, 0.035);
    this._camLookAt.lerp(this.targetLookAt, 0.035);
    this.camera.lookAt(this._camLookAt);

    // Sayaç hafif salınımı
    if (this.meterGroup) {
      this.meterGroup.rotation.y = Math.sin(t * 0.25) * 0.04;
    }

    // İbre dönüşü
    if (this.needle) {
      this.needle.rotation.y = -this.flowSpeed * t * 2;
    }

    // Su parçacıkları
    this.particles.forEach(p => {
      p.userData.t = (p.userData.t + this.flowSpeed * DT) % 1;
      const pt = p.userData.t;
      p.position.set(-1.85 + pt * 3.7, -0.1 + p.userData.yOff, p.userData.radOff);
      const inPipe = pt < 0.06 || pt > 0.94;
      p.material.opacity = inPipe ? 0.3 : 0.75;
    });

    // Sensör LED yanıp sönmesi
    if (this.led && this.sensorGroup.visible) {
      const blink = (Math.sin(t * 4) + 1) / 2;
      this.led.material.emissiveIntensity = 2 + blink * 3;
      this.ledPointLight.intensity = blink * 1.0;
    } else if (this.led) {
      this.led.material.emissiveIntensity = 0.5;
      this.ledPointLight.intensity = 0;
    }

    // Wi-Fi halkaları
    if (this.wifiGroup.visible) {
      this.wifiRings.forEach((ring) => {
        const phase = ((t * 0.7 - ring.userData.delay * 0.6) % 1 + 1) % 1;
        ring.material.opacity = Math.max(0, (1 - phase) * 0.65);
        const sc = 1 + phase * 2;
        ring.scale.set(sc, sc, 1);
      });
    }

    // Veri paketleri (sensörden telefona)
    if (this.dataPacketGroup.visible) {
      const phonePos = this.phoneGroup.visible
        ? new THREE.Vector3(2.2, 0.3, 0)
        : new THREE.Vector3(3, 0.5, 0);
      const sensorPos = new THREE.Vector3(SENSOR_X + 0.27, 0.68, -0.15);

      this.dataPackets.forEach(pk => {
        pk.userData.t = (pk.userData.t + 0.3 * DT) % 1;
        const pt = pk.userData.t;
        const mid = new THREE.Vector3(
          (sensorPos.x + phonePos.x) / 2,
          Math.max(sensorPos.y, phonePos.y) + 1.0,
          (sensorPos.z + phonePos.z) / 2
        );
        pk.position.lerpVectors(
          new THREE.Vector3().lerpVectors(sensorPos, mid, pt),
          new THREE.Vector3().lerpVectors(mid, phonePos, pt),
          pt
        );
        pk.material.opacity = Math.sin(pt * Math.PI) * 0.9;
        pk.rotation.y += 0.1;
      });
    }

    // Telefon animasyonu
    if (this.phoneGroup.visible) {
      const sway = inPhone ? 0 : 1;
      this.phoneGroup.rotation.y = -0.4 + Math.sin(t * 0.4) * 0.08 * sway;
      this.phoneGroup.position.y = Math.sin(t * 0.6) * 0.06 * sway;

      this.screenUIElements.forEach((el) => {
        el.material.opacity = lerp(el.material.opacity, 0.75, 0.04);
      });
      this.screenGlow.intensity = 0.5 + Math.sin(t * 2) * 0.15;
      this.screenMesh.material.emissiveIntensity = 0.4 + Math.sin(t * 1.5) * 0.1;
    } else {
      this.screenUIElements.forEach(el => {
        el.material.opacity = lerp(el.material.opacity, 0, 0.1);
      });
    }

    this._updateNeuralNet(t);

    // Arıtma & geri dönüş döngüsü, Wilo pompa animasyonu
    if (this.graywaterGroup.visible) {
      [this.gwSource, this.gwTreat, this.gwSink].forEach((m) => {
        m.material.opacity = lerp(m.material.opacity, 0.75, 0.03);
      });
      this.gwLines.forEach(l => { l.material.opacity = lerp(l.material.opacity, 0.6, 0.03); });
      this.gwRing.material.opacity = lerp(this.gwRing.material.opacity, 0.9, 0.03);
      this.gwRing.rotation.z = t * 0.8;
      this.gwGlow.intensity = lerp(this.gwGlow.intensity, 1.5, 0.03);

      if (this.treatElements) {
        this.treatElements.forEach(el => {
          el.material.opacity = lerp(el.material.opacity, 0.85, 0.04);
        });
      }
      if (this.sinkElements) {
        this.sinkElements.forEach(el => {
          el.material.opacity = lerp(el.material.opacity, 0.85, 0.04);
        });
      }

      // Yükselen mikro kabarcıklar
      this.gwBubbles.forEach(b => {
        b.position.y += b.userData.speed * DT;
        if (b.position.y > b.userData.maxY) b.position.y = b.userData.minY;
        b.material.opacity = lerp(b.material.opacity, 0.65, 0.04);
      });

      // UV lambası yanıp sönmesi
      if (this.gwUVLight) {
        this.gwUVLight.intensity = 1.2 + Math.sin(t * 4) * 0.4;
      }

      // Wilo Pompa LED'i
      if (this.pumpLED) {
        this.pumpLED.material.emissiveIntensity = 1.5 + Math.sin(t * 6) * 0.8;
      }

      // Gri su akış parçacıkları
      this.graywaterParticles.forEach(p => {
        p.userData.t = (p.userData.t + 0.2 * DT) % 1;
        const pt = p.userData.t;
        p.material.opacity = lerp(p.material.opacity, Math.sin(pt * Math.PI) * 0.85, 0.05);

        if (p.userData.path === 0) {
          p.position.set(
            lerp(-2.2, 0, pt),
            lerp(0.5, -0.4, pt),
            0
          );
        } else {
          p.position.set(
            lerp(0.65, 2.2, pt),
            lerp(-0.4, 0.5, pt),
            0
          );
        }
      });
    } else {
      [this.gwSource, this.gwTreat, this.gwSink].forEach(m => {
        m.material.opacity = lerp(m.material.opacity, 0, 0.05);
      });
      this.gwLines.forEach(l => { l.material.opacity = lerp(l.material.opacity, 0, 0.05); });
      this.gwRing.material.opacity = lerp(this.gwRing.material.opacity, 0, 0.05);
      this.gwGlow.intensity = lerp(this.gwGlow.intensity, 0, 0.05);
      this.graywaterParticles.forEach(p => {
        p.material.opacity = lerp(p.material.opacity, 0, 0.05);
      });
      if (this.treatElements) {
        this.treatElements.forEach(el => { el.material.opacity = lerp(el.material.opacity, 0, 0.05); });
      }
      if (this.sinkElements) {
        this.sinkElements.forEach(el => { el.material.opacity = lerp(el.material.opacity, 0, 0.05); });
      }
      this.gwBubbles.forEach(b => { b.material.opacity = lerp(b.material.opacity, 0, 0.05); });
    }

    if (this.tealPoint) {
      this.tealPoint.intensity = 0.8 + Math.sin(t * 1.2) * 0.3;
      this.tealPoint.position.x = Math.sin(t * 0.4) * 2;
    }

    if (this.bgParticles) {
      this.bgParticles.rotation.y = t * 0.015;
    }

    this.renderer.render(this.scene, this.camera);
  }

  _onResize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w === 0 || h === 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.distScale = Math.max(1, Math.pow(1.25 / this.camera.aspect, 0.75));
  }

  destroy() {
    if (this.animFrameId) cancelAnimationFrame(this.animFrameId);
    if (this.renderer) this.renderer.dispose();
    window.removeEventListener('resize', this._onResizeBound);
  }
}
