/**
 * DÖNGÜ — Simülasyon motoru (veri üretimi)
 * 3 kişilik bir hanenin 24 saatini dakika çözünürlüğünde, gerçekçi su kullanım
 * olaylarıyla (duş, tuvalet, lavabo, mutfak, çamaşır makinesi) üretir.
 * Tamamen sentetiktir; aynı tohum (seed) her zaman aynı günü üretir.
 */

export const MIN_PER_DAY = 1440;

// Wilo basınç yönetimi: gece saatlerinde şebeke/bina basıncı düşürülür.
export const PRESSURE = {
  nominalBar: 3.0,       // gündüz hedef basınç
  nightBar: 2.0,         // basınç yönetimi açıkken gece hedef basınç
  nightFrom: 0,          // 00:00
  nightTo: 5 * 60,       // 05:00
  leakExponent: 1.0,     // FAVAD: kaçak debisi ∝ (P/P0)^N1, N1 ≈ 0,5–1,5 (ortalama ≈ 1)
  dropCoef: 0.006,       // musluk açıldığında boru sürtünmesiyle basınç düşümü (bar per (L/dk)²)
};

export const FIXTURES = {
  toilet:  { label: 'Tuvalet',          icon: '🚽', color: '#7FB3D5' },
  sink:    { label: 'Lavabo',           icon: '🪥', color: '#A3E4D7' },
  shower:  { label: 'Duş',              icon: '🚿', color: '#3DC8D6' },
  kitchen: { label: 'Mutfak musluğu',   icon: '🍽️', color: '#F7DC6F' },
  washer:  { label: 'Çamaşır makinesi', icon: '🧺', color: '#BB8FCE' },
};

export const LEAKS = [
  null,
  { lpm: 0.08, label: 'Küçük',  detail: 'klozet sızıntısı',   litersDay: 115 },
  { lpm: 0.25, label: 'Orta',   detail: 'damlayan musluk / rezervuar', litersDay: 360 },
  { lpm: 0.80, label: 'Büyük',  detail: 'boru çatlağı',       litersDay: 1152 },
];

// ── Tohumlu rastgele sayı üreteci (mulberry32) ─────────────────────────────
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Deterministik gürültü (dakika + tohum → [-1, 1])
export function hashNoise(t, seed) {
  let h = (t * 374761393 + seed * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

const hm = (h, m = 0) => h * 60 + m;

// ── Bir günün olaylarını üret ──────────────────────────────────────────────
export function generateDay(seed, { nightPerson = false, people = 3, extraEvents = [] } = {}) {
  const r = rng(seed);
  const between = (a, b) => a + r() * (b - a);
  const events = [];
  // closeS: vananın kapanma süresi (sn). Basınç dalgasından okunur (HydroSense):
  // şamandıralı rezervuar yavaş, el musluğu hızlı, makine selenoidi anlık kapanır.
  const add = (type, start, rate, dur, closeS) => {
    if (start < 0 || start >= MIN_PER_DAY) return;
    events.push({ type, start, rate, dur, closeS, volume: rate * dur });
  };
  const toilet = (t) => { const rate = between(5.5, 7.5); add('toilet', t, rate, between(5, 7) / rate, between(2.5, 6)); };
  const sink = (t) => add('sink', t, between(3, 5), between(0.3, 0.9), between(0.3, 1.0));
  const shower = (t) => add('shower', t, between(8, 10.5), between(5, 11), between(0.6, 1.8));
  const kitchen = (t) => add('kitchen', t, between(4, 7), between(0.6, 2.2), between(0.3, 1.2));

  for (let p = 0; p < people; p++) {
    // Sabah rutini
    const wake = between(hm(6, 20), hm(8, 30));
    toilet(wake); sink(wake + between(1.5, 3));
    if (r() < 0.6) shower(wake + between(5, 15));
    else shower(between(hm(20), hm(23)));
    // Gün içi tuvalet + lavabo
    const n = 3 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const t = between(hm(9), hm(23, 30));
      toilet(t);
      if (r() < 0.75) sink(t + between(1.2, 2.5));
    }
    // Yatmadan önce
    const bed = between(hm(22, 30), hm(23, 50));
    sink(bed); if (r() < 0.6) toilet(bed + between(2, 4));
  }

  // Mutfak
  for (let i = 0; i < 2; i++) kitchen(between(hm(7), hm(8, 45)));
  for (let i = 0; i < 2; i++) kitchen(between(hm(12), hm(13, 30)));
  for (let i = 0; i < 4; i++) kitchen(between(hm(18, 30), hm(20, 45)));
  for (let i = 0; i < 3; i++) kitchen(between(hm(10), hm(22)));

  // Çamaşır makinesi (günlerin ~yarısı): 4 dolum
  if (r() < 0.55) {
    let t = between(hm(10), hm(19));
    for (let i = 0; i < 4; i++) {
      add('washer', t, between(10, 13), between(1.3, 1.9), between(0.05, 0.15));
      t += between(11, 18);
    }
  }

  // Gece uyanık sakin: 01:00–04:30 arası tuvalet + lavabo, bazen mutfak
  if (nightPerson) {
    const k = 1 + Math.floor(r() * 2);
    for (let i = 0; i < k; i++) {
      const t = between(hm(1), hm(4, 30));
      toilet(t); sink(t + between(1.2, 2));
      if (r() < 0.4) kitchen(t + between(4, 9));
    }
  }

  // Kullanıcının elle açtığı musluklar (laboratuvar / görevli hikâye)
  for (const e of extraEvents) {
    if (e.start < 0 || e.start >= MIN_PER_DAY) continue;
    events.push({ ...e, volume: e.rate * e.dur, manual: true });
  }

  events.sort((a, b) => a.start - b.start);

  // Dakikalık debi (L/dk) — olay hacimleri dakikalara dağıtılır
  const base = new Float32Array(MIN_PER_DAY);
  for (const e of events) {
    const end = e.start + e.dur;
    for (let m = Math.floor(e.start); m < Math.min(MIN_PER_DAY, Math.ceil(end)); m++) {
      const ov = Math.min(m + 1, end) - Math.max(m, e.start);
      if (ov > 0) base[m] += e.rate * ov;
    }
  }
  // Sensör gürültüsü (±0,004 L/dk)
  for (let m = 0; m < MIN_PER_DAY; m++) {
    base[m] = Math.max(0, base[m] + hashNoise(m, seed) * 0.004);
  }

  return { seed, events, base };
}

// Basınç yönetimine göre o dakikadaki hedef basınç
export function setPressureAt(t, pressureMgmt) {
  if (pressureMgmt && t >= PRESSURE.nightFrom && t < PRESSURE.nightTo) return PRESSURE.nightBar;
  return PRESSURE.nominalBar;
}

// Kaçak debisi basınca bağlıdır (FAVAD)
export function leakFlowAt(lpm, setBar) {
  return lpm * Math.pow(setBar / PRESSURE.nominalBar, PRESSURE.leakExponent);
}

// Sensörün okuduğu basınç: hedef basınç − akış kaynaklı düşüm + gürültü
export function measuredPressure(setBar, flow, t, seed) {
  return Math.max(0, setBar - PRESSURE.dropCoef * flow * flow + hashNoise(t, seed + 99) * 0.02);
}

export const fmtTime = (min) => {
  const m = Math.max(0, Math.min(MIN_PER_DAY, Math.round(min)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, '0')}`;
};
