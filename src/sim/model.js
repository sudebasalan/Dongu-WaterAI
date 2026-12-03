/**
 * DÖNGÜ — Öğrenen model ve üç tespit yöntemi
 *
 *  1) Sabit Eşik     : Debi 30 dk boyunca hiç 0,5 L/dk altına inmezse alarm.
 *  2) Gece Sıfır     : 02:00–05:00 arasında herhangi bir akış görülürse alarm.
 *  3) DÖNGÜ (YZ)     : Evin 7 günlük verisinden "taban debi" gürültüsünü, gece
 *                      rutinini ve cihaz imzalarını öğrenir. Taban debi (son 30 dk'nın
 *                      en düşük debisi) öğrenilen eşiğin üstünde kalırsa kaçak der.
 *                      Ayrıca her kullanımı (duş, tuvalet…) imzasından sınıflandırır.
 */
import {
  MIN_PER_DAY, LEAKS, FIXTURES, PRESSURE,
  generateDay, hashNoise, setPressureAt, leakFlowAt, measuredPressure, fmtTime,
} from './engine.js';

export const WINDOW = 30;               // taban debi penceresi (dk)
export const FIXED_THRESHOLD = 0.5;     // sabit eşik (L/dk)
export const NIGHT_RULE = { from: 120, to: 300, flow: 0.03 }; // 02:00–05:00
const SEG_ON = 0.35;                    // olay başlangıcı için tabanın üstünde gereken debi
export const DONGU_CONFIRM = 15;               // küçük kaçakta onay süresi (dk)
const TRAIN_DAYS = 7;

const CLASSES = Object.keys(FIXTURES);
// İmza öznitelikleri: plato debisi, süre (sn), vana kapanma süresi (sn).
// Sensör saniyede 1 ölçüm aldığı için bunlar ham sinyalden okunur; grafik dakikalık özettir.
const feat = (s) => [Math.log(s.sig.rate), Math.log(s.sig.durS), Math.log(s.sig.closeS)];

// Segmentin baskın olayından sensörün göreceği imza (±%10 ölçüm gürültüsü)
function signatureOf(seg, events, seed) {
  let best = null, bv = 0;
  const a = seg.start, b = seg.end + 1;
  for (const e of events) {
    const ov = Math.min(b, e.start + e.dur) - Math.max(a, e.start);
    if (ov > 0 && ov * e.rate > bv) { bv = ov * e.rate; best = e; }
  }
  if (!best) return { rate: seg.peak, durS: (seg.end - seg.start + 1) * 60, closeS: 1 };
  const n = (k) => 1 + hashNoise(seg.start * 7 + k, seed) * 0.1;
  return { rate: best.rate * n(1), durS: best.dur * 60 * n(2), closeS: best.closeS * n(3) };
}

// ── Akış dizisinden olay (segment) çıkarma ─────────────────────────────────
function makeSegmenter(onSegment) {
  let open = null;
  return {
    push(t, flow, floorRef) {
      const excess = flow - floorRef;
      if (excess > SEG_ON) {
        if (!open) open = { start: t, end: t, volume: 0, peak: 0 };
        open.end = t;
        open.volume += excess;
        open.peak = Math.max(open.peak, excess);
      } else if (open) {
        onSegment(open);
        open = null;
      }
    },
    flush() { if (open) { onSegment(open); open = null; } },
  };
}

function rollingMin(arr, t) {
  if (t < WINDOW - 1) return 0;
  let m = Infinity;
  for (let i = t - WINDOW + 1; i <= t; i++) if (arr[i] < m) m = arr[i];
  return m;
}

// Gerçek etiket: segmente en çok hacim katan olay türü
function truthOf(seg, events) {
  const acc = {};
  const a = seg.start, b = seg.end + 1;
  for (const e of events) {
    const ov = Math.min(b, e.start + e.dur) - Math.max(a, e.start);
    if (ov > 0) acc[e.type] = (acc[e.type] || 0) + ov * e.rate;
  }
  let best = null, bv = 0;
  for (const k in acc) if (acc[k] > bv) { bv = acc[k]; best = k; }
  return best;
}

const isContinuous = (s) => (s.end - s.start + 1) >= 20 && s.peak < 2.5;

// ── Eğitim: 7 günlük geçmişten öğren ───────────────────────────────────────
const trainCache = new Map();

export function trainModel(seed, nightPerson) {
  const key = `${seed}|${nightPerson}`;
  if (trainCache.has(key)) return trainCache.get(key);

  const samples = [];
  let maxFloor = 0;
  let nightEvents = 0;

  for (let d = 1; d <= TRAIN_DAYS; d++) {
    const day = generateDay(seed * 31 + d * 7919, { nightPerson });
    const seg = makeSegmenter((s) => {
      if (isContinuous(s)) return;
      s.sig = signatureOf(s, day.events, day.seed);
      const y = truthOf(s, day.events);
      if (y) samples.push({ x: feat(s), y });
      if (s.start >= 60 && s.start < PRESSURE.nightTo) nightEvents++;
    });
    let prevFloor = 0;
    for (let t = 0; t < MIN_PER_DAY; t++) {
      seg.push(t, day.base[t], prevFloor);
      prevFloor = rollingMin(day.base, t);
      if (t >= WINDOW - 1) maxFloor = Math.max(maxFloor, prevFloor);
    }
    seg.flush();
  }

  // Sınıf merkezleri (ortalama + standart sapma)
  const centroids = {};
  for (const c of CLASSES) {
    const xs = samples.filter(s => s.y === c).map(s => s.x);
    if (!xs.length) continue;
    const dims = xs[0].map((_, j) => j);
    const mu = dims.map(j => xs.reduce((a, x) => a + x[j], 0) / xs.length);
    const sd = dims.map(j => Math.max(0.08, Math.sqrt(xs.reduce((a, x) => a + (x[j] - mu[j]) ** 2, 0) / xs.length)));
    centroids[c] = { mu, sd, n: xs.length };
  }

  const model = {
    days: TRAIN_DAYS,
    nEvents: samples.length,
    centroids,
    maxFloor,
    floorThreshold: Math.max(0.02, maxFloor * 2 + 0.01),
    nightRoutine: nightEvents >= 2,
    nightEventsPerDay: nightEvents / TRAIN_DAYS,
    trainAccuracy: 0,
  };
  const correct = samples.filter(s => classify(model, s.x).type === s.y).length;
  model.trainAccuracy = samples.length ? correct / samples.length : 0;

  trainCache.set(key, model);
  return model;
}

export function classify(model, x) {
  const scores = [];
  for (const c in model.centroids) {
    const { mu, sd } = model.centroids[c];
    const d2 = x.reduce((a, v, j) => a + ((v - mu[j]) / sd[j]) ** 2, 0);
    scores.push({ c, d2, s: Math.exp(-d2 / 2) });
  }
  scores.sort((a, b) => a.d2 - b.d2);
  const total = scores.reduce((a, s) => a + s.s, 0) || 1;
  const top = scores[0];
  return { type: top.c, confidence: top.s / total, unknown: top.d2 > 40 };
}

// ── Akışa göre kaçak türü tahmini (uygulamadaki tavsiye için) ───────────────
function leakHint(floor) {
  if (floor < 0.15) return 'Sürekli küçük bir akış var. Önce klozeti, sonra muslukları ve duşu kontrol edin.';
  if (floor < 0.5) return 'Sürekli bir akış var. Muslukları ve klozet rezervuarını kontrol edin.';
  return 'Büyük bir akış var, boru çatlamış olabilir. Ana vanayı kapatın.';
}

// ── Simülatör ──────────────────────────────────────────────────────────────
export class Simulator {
  /**
   * opts: { seed, nightPerson, leakLevel (0–3), leakStart (dk), pressureMgmt }
   */
  constructor(opts) {
    this.opts = { ...opts };
    this.model = trainModel(opts.seed, opts.nightPerson);
    this.day = generateDay(opts.seed, { nightPerson: opts.nightPerson, extraEvents: opts.extraEvents || [] });

    this.t = 0;
    this.flow = new Float32Array(MIN_PER_DAY);
    this.pressure = new Float32Array(MIN_PER_DAY);
    this.floor = new Float32Array(MIN_PER_DAY);
    this.leak = new Float32Array(MIN_PER_DAY);
    this.leakNoPM = 0;           // basınç yönetimi olmasaydı kaçacak su (karşılaştırma)
    this.consumed = 0;           // şebekeden çekilen toplam (L)
    this.leakLost = 0;           // kaçaktan kaybolan (L)

    this.segments = [];
    this.log = [];
    this._prevFloor = 0;
    this._donguCount = 0;
    this._nightInfoLogged = false;

    this.methods = {
      threshold: { alarms: [], first: null, falseCount: 0 },
      night:     { alarms: [], first: null, falseCount: 0 },
      dongu:     { alarms: [], first: null, falseCount: 0 },
    };

    this._seg = makeSegmenter((s) => this._onSegment(s));
  }

  get leakInfo() { return LEAKS[this.opts.leakLevel] || null; }
  get done() { return this.t >= MIN_PER_DAY; }
  leakActiveAt(t) {
    const { leakStart, leakEnd } = this.opts;
    return !!this.leakInfo && t >= leakStart && (leakEnd == null || t < leakEnd);
  }
  get repaired() { return this.opts.leakEnd != null && this.t >= this.opts.leakEnd; }

  runTo(target) { while (this.t < Math.min(target, MIN_PER_DAY)) this.step(); }

  step() {
    if (this.done) return false;
    const t = this.t;
    const { pressureMgmt, seed } = this.opts;
    const setBar = setPressureAt(t, pressureMgmt);

    let leak = 0;
    if (this.leakActiveAt(t)) {
      leak = leakFlowAt(this.leakInfo.lpm, setBar);
      this.leakNoPM += this.leakInfo.lpm;
    }
    const f = this.day.base[t] + leak;
    this.leak[t] = leak;
    this.flow[t] = f;
    this.pressure[t] = measuredPressure(setBar, f, t, seed);
    this.consumed += f;
    this.leakLost += leak;

    this._seg.push(t, f, this._prevFloor);
    const floor = rollingMin(this.flow, t);
    this.floor[t] = floor;
    this._prevFloor = floor;

    this._detect(t, f, floor);
    this.t++;
    if (this.done) this._seg.flush();
    return true;
  }

  _alarm(key, t, entry) {
    const m = this.methods[key];
    const correct = this.leakActiveAt(t);
    m.alarms.push({ t, correct });
    if (correct && m.first === null) m.first = t;
    if (!correct) m.falseCount++;
    this.log.push({ t, kind: 'alarm', method: key, correct, ...entry });
  }

  _detect(t, f, floor) {
    // 1) Sabit eşik
    const th = this.methods.threshold;
    if (!th.alarms.length && t >= WINDOW - 1 && floor > FIXED_THRESHOLD) {
      this._alarm('threshold', t, { level: 'danger', icon: '🔔', title: 'Sabit eşik alarmı', detail: `Debi 30 dk boyunca ${FIXED_THRESHOLD} L/dk üstünde kaldı.` });
    }

    // 2) Gece sıfır kuralı (gecede bir kez)
    const nr = this.methods.night;
    if (!nr.alarms.length && t >= NIGHT_RULE.from && t < NIGHT_RULE.to && f > NIGHT_RULE.flow) {
      this._alarm('night', t, { level: 'danger', icon: '🌙', title: 'Gece sıfır alarmı', detail: `Gece ${fmtTime(t)}'de ${f.toFixed(2)} L/dk akış görüldü.` });
    }

    // 3) DÖNGÜ — öğrenilmiş taban eşiği + onay süresi
    const dg = this.methods.dongu;
    if (floor > this.model.floorThreshold) this._donguCount++;
    else this._donguCount = 0;
    const need = floor > 0.3 ? 1 : DONGU_CONFIRM;
    if (!dg.alarms.length && this._donguCount >= need) {
      const urgent = floor > 0.5;
      this._alarm('dongu', t, {
        level: urgent ? 'danger' : 'warn',
        icon: urgent ? '🔴' : '🟡',
        title: urgent ? 'Acil: büyük kaçak' : 'Gizli kaçak şüphesi',
        detail: `Taban debi ${floor.toFixed(2)} L/dk — ${WINDOW + need - 1} dk boyunca sıfıra inmedi. ${leakHint(floor)}`,
        floor,
      });
    }
  }

  _onSegment(s) {
    s.truth = truthOf(s, this.day.events);
    if (isContinuous(s)) {
      s.continuous = true;
      this.segments.push(s);
      this.log.push({ t: s.start, kind: 'info', level: 'warn', icon: '〰️', title: 'Sürekli akış', detail: `${s.end - s.start + 1} dk boyunca kesilmeyen akış — imza tanınmadı.` });
      return;
    }
    s.sig = signatureOf(s, this.day.events, this.opts.seed);
    const pred = classify(this.model, feat(s));
    Object.assign(s, { pred: pred.type, confidence: pred.confidence, unknown: pred.unknown });
    s.correct = !!s.truth && s.truth === pred.type;
    this.segments.push(s);

    const fx = FIXTURES[pred.type];
    this.log.push({
      t: s.start, kind: 'event', level: 'ok', icon: fx.icon,
      title: fx.label, detail: `${Math.round(s.volume)} L · ${s.end - s.start + 1} dk`,
      confidence: pred.confidence, correct: s.correct, truth: s.truth,
    });

    // Gece kullanımı: DÖNGÜ rutini biliyor mu?
    if (!this._nightInfoLogged && s.start >= 60 && s.start < PRESSURE.nightTo) {
      this._nightInfoLogged = true;
      this.log.push(this.model.nightRoutine
        ? { t: s.start, kind: 'info', method: 'dongu', level: 'ok', icon: '🟢', title: 'Gece kullanımı — tanıdık rutin', detail: `Model bu evde gece ortalama ${this.model.nightEventsPerDay.toFixed(1)} kullanım öğrendi. Alarm yok.` }
        : { t: s.start, kind: 'info', method: 'dongu', level: 'info', icon: '🟢', title: 'Olağandışı gece kullanımı', detail: 'Kullanım kısa sürdü ve taban debi sıfıra döndü: kaçak değil, bilgi notu.' });
    }
  }

  // ── Özet metrikler ──────────────────────────────────────────────────────
  lostBetween(a, b) {
    let s = 0;
    for (let i = Math.max(0, a); i < Math.min(b, this.t); i++) s += this.leak[i];
    return s;
  }

  summary() {
    const out = {};
    const leakOn = !!this.leakInfo;
    const start = this.opts.leakStart;
    for (const key of Object.keys(this.methods)) {
      const m = this.methods[key];
      const r = { falseCount: m.falseCount, firstAlarm: m.alarms[0]?.t ?? null };
      if (!leakOn) {
        r.state = m.falseCount ? 'false' : 'ok';
      } else if (this.t <= start) {
        r.state = m.falseCount ? 'false' : 'ok';
      } else if (m.first !== null) {
        r.state = 'detected';
        r.delay = m.first - start;
        r.lost = this.lostBetween(start, m.first + 1);
      } else if (this.repaired) {
        // Kaçak, bu yöntem fark etmeden onarıldı
        r.state = 'missed';
        r.lost = this.leakLost;
      } else if (this.done) {
        r.state = 'missed';
        r.lost = this.leakLost;
        if (key === 'night') {
          // Ertesi gece 02:00'de yakalanır
          let extra = 0;
          for (let i = 0; i <= NIGHT_RULE.from; i++) extra += leakFlowAt(this.leakInfo.lpm, setPressureAt(i, this.opts.pressureMgmt));
          r.state = 'late';
          r.delay = MIN_PER_DAY + NIGHT_RULE.from - start;
          r.lost = this.leakLost + extra;
        }
      } else {
        r.state = 'waiting';
        r.lost = this.leakLost;
      }
      out[key] = r;
    }
    const classified = this.segments.filter(s => !s.continuous && s.truth);
    out.accuracy = classified.length ? classified.filter(s => s.correct).length / classified.length : null;
    out.nEvents = classified.length;
    out.pmSaved = Math.max(0, this.leakNoPM - this.leakLost);
    return out;
  }
}
