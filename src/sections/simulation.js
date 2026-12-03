/**
 * DÖNGÜ — Canlı 24 saat simülasyonu
 * Bir hanenin gününü dakika dakika oynatır. Üç kaçak tespit yöntemi (Sabit eşik,
 * Gece sıfır kuralı, DÖNGÜ öğrenen model) aynı veri üzerinde canlı yarışır.
 * Sentetik veri: tüm rakamlar simülasyon ve analiz amaçlıdır.
 */
import { Chart } from 'chart.js/auto';
import { TARIFF, WATER_DATA } from '../data/config.js';
import { Simulator, FIXED_THRESHOLD, NIGHT_RULE, DONGU_CONFIRM } from '../sim/model.js';
import { MIN_PER_DAY, FIXTURES, LEAKS, PRESSURE, setPressureAt, leakFlowAt, fmtTime } from '../sim/engine.js';
import { HouseTwin, LEAK_SPOT, LEAK_KEY, leakSpotOf } from '../three/house.js';
import { initStory } from './story.js';

const PEOPLE = 3;
const COLORS = {
  threshold: '#EDAE49', night: '#D1495B', dongu: '#2E9E6B',
  flow: '#0FA3B1', leak: '#D1495B', grid: 'rgba(255,255,255,0.06)', tick: '#A8C0CF',
};
const METHOD = {
  threshold: { name: 'Sabit eşik', icon: '🔔', statusId: 'threshold-status', metricsId: 'threshold-metrics' },
  night:     { name: 'Gece kuralı', icon: '🌙', statusId: 'night-rule-status', metricsId: 'night-rule-metrics' },
  dongu:     { name: 'DÖNGÜ', icon: '💧', statusId: 'sunabzi-status', metricsId: 'sunabzi-metrics' },
};

const nf = (v, d = 0) => Number(v).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
const $ = (id) => document.getElementById(id);
const fmtDelay = (m) => m < 60 ? `${Math.round(m)} dk` : `${Math.floor(m / 60)} sa ${Math.round(m % 60)} dk`;

function monthlyBill(litersPerDay) {
  const m3 = litersPerDay * 30 / 1000;
  return Math.round(TARIFF.fixedMonthlyFee_TL + m3 * TARIFF.pricePerM3_TL * (1 + TARIFF.sewerageMultiplier));
}

export function initSimulation() {
  const canvasTop = $('simChart');
  const canvasFloor = $('simFloorChart');
  if (!canvasTop || !canvasFloor) return;

  const state = {
    seed: 42, leakLevel: 0, leakSpot: null, leakStart: 540,
    nightPerson: false, pressureMgmt: false, graywater: false,
    playing: false, speed: 24, pos: 0,
    jury: false, revealed: false,
    extraEvents: [], leakEnd: null, tool: 'use',
  };
  let sim = null;
  let renderedT = 0;
  let logRendered = 0;
  let lastChartDraw = 0;

  // ── Grafik verisi (önceden ayrılmış nokta dizileri) ──────────────────────
  const mk = () => Array.from({ length: MIN_PER_DAY }, (_, x) => ({ x, y: null }));
  const flowPts = mk(), leakPts = mk(), presPts = mk(), floorPts = mk();

  const showLeak = () => !state.jury || state.revealed;

  // ── Üst üste çizim eklentisi: gece penceresi, basınç yönetimi, alarmlar, imleç, ikonlar
  const overlay = {
    id: 'simOverlay',
    afterDatasetsDraw(chart, _args, opts) {
      if (!sim) return;
      const { ctx, chartArea: a, scales: { x } } = chart;
      const X = (m) => x.getPixelForValue(m);
      ctx.save();

      // Gece kuralı penceresi
      ctx.fillStyle = 'rgba(209,73,91,0.07)';
      ctx.fillRect(X(NIGHT_RULE.from), a.top, X(NIGHT_RULE.to) - X(NIGHT_RULE.from), a.bottom - a.top);
      // Basınç yönetimi penceresi
      if (state.pressureMgmt && opts.top) {
        ctx.fillStyle = 'rgba(15,163,177,0.10)';
        ctx.fillRect(X(PRESSURE.nightFrom), a.top, X(PRESSURE.nightTo) - X(PRESSURE.nightFrom), 14);
        ctx.fillStyle = '#3DC8D6';
        ctx.font = '600 10px Inter, sans-serif';
        ctx.fillText(`⚙️ Wilo: ${nf(PRESSURE.nightBar, 1)} bar`, X(PRESSURE.nightFrom) + 4, a.top + 10);
      }
      if (opts.top) {
        ctx.fillStyle = 'rgba(209,73,91,0.75)';
        ctx.font = '600 10px Inter, sans-serif';
        ctx.fillText('Gece kuralı', X(NIGHT_RULE.from) + 4, a.bottom - 6);
      }

      // Kaçak başlangıcı
      if (sim.leakInfo && showLeak() && sim.t > sim.opts.leakStart) {
        const lx = X(sim.opts.leakStart);
        ctx.strokeStyle = 'rgba(209,73,91,0.9)';
        ctx.setLineDash([3, 3]); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(lx, a.top); ctx.lineTo(lx, a.bottom); ctx.stroke();
        ctx.setLineDash([]);
        if (opts.top) {
          ctx.fillStyle = '#ff8a9a'; ctx.font = '700 10px Inter, sans-serif';
          ctx.fillText('💧 Kaçak başladı', lx + 4, a.top + (state.pressureMgmt && lx < X(PRESSURE.nightTo) ? 26 : 12));
        }
      }

      // Kaçak onarıldı
      if (sim.leakInfo && showLeak() && sim.opts.leakEnd != null && sim.t > sim.opts.leakEnd && sim.opts.leakEnd > sim.opts.leakStart) {
        const rx = X(sim.opts.leakEnd);
        ctx.strokeStyle = 'rgba(79,224,160,0.9)';
        ctx.setLineDash([3, 3]); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(rx, a.top); ctx.lineTo(rx, a.bottom); ctx.stroke();
        ctx.setLineDash([]);
        if (opts.top) { ctx.fillStyle = '#7ff0bb'; ctx.font = '700 10px Inter, sans-serif'; ctx.fillText('🔧 Onarıldı', rx + 4, a.bottom - 20); }
      }

      // Alarmlar
      const order = ['threshold', 'night', 'dongu'];
      order.forEach((k, i) => {
        for (const al of sim.methods[k].alarms) {
          const ax = X(al.t);
          ctx.strokeStyle = COLORS[k]; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(ax, a.top); ctx.lineTo(ax, a.bottom); ctx.stroke();
          if (opts.top) {
            const label = `${METHOD[k].icon} ${METHOD[k].name}${al.correct ? '' : ' ✗'}`;
            ctx.font = '700 10.5px Inter, sans-serif';
            const w = ctx.measureText(label).width + 10;
            const y = a.top + 30 + i * 18;
            const bx = Math.min(ax + 3, a.right - w);
            ctx.fillStyle = COLORS[k];
            ctx.beginPath(); ctx.roundRect(bx, y - 11, w, 15, 4); ctx.fill();
            ctx.fillStyle = '#06121f';
            ctx.fillText(label, bx + 5, y);
          }
        }
      });

      // YZ etiketleri (olay ikonları)
      if (opts.top) {
        const y = chart.scales.y;
        ctx.font = '12px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.textAlign = 'center';
        for (const s of sim.segments) {
          if (s.continuous || !s.pred) continue;
          let peak = 0;
          for (let i = s.start; i <= s.end; i++) peak = Math.max(peak, sim.flow[i]);
          const cx = X((s.start + s.end + 1) / 2);
          const cy = Math.max(a.top + 10, y.getPixelForValue(peak) - 6);
          ctx.fillText(FIXTURES[s.pred].icon, cx, cy);
        }
        ctx.textAlign = 'left';
      }

      // İmleç
      if (sim.t > 0 && sim.t < MIN_PER_DAY) {
        const cx = X(sim.t);
        ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx, a.top); ctx.lineTo(cx, a.bottom); ctx.stroke();
      }
      ctx.restore();
    },
  };

  const xScale = {
    type: 'linear', min: 0, max: MIN_PER_DAY,
    grid: { color: COLORS.grid },
    ticks: { color: COLORS.tick, stepSize: 120, callback: (v) => fmtTime(v), maxRotation: 0, font: { size: 10.5 } },
  };
  const baseOpts = {
    responsive: true, maintainAspectRatio: false, animation: false,
    parsing: false, normalized: true,
    interaction: { intersect: false, mode: 'nearest', axis: 'x' },
    elements: { point: { radius: 0, hoverRadius: 3 }, line: { tension: 0 } },
  };
  const tooltip = {
    backgroundColor: '#0D3461', borderColor: '#0FA3B1', borderWidth: 1,
    titleColor: '#fff', bodyColor: '#A8C0CF',
    callbacks: { title: (items) => items.length ? fmtTime(items[0].parsed.x) : '' },
  };

  const chartTop = new Chart(canvasTop, {
    type: 'line',
    data: {
      datasets: [
        { label: 'Akan su (L/dk)', data: flowPts, borderColor: COLORS.flow, backgroundColor: 'rgba(15,163,177,0.18)', borderWidth: 1.4, fill: 'origin', yAxisID: 'y' },
        { label: 'Kaçaktan gelen (L/dk)', data: leakPts, borderColor: COLORS.leak, backgroundColor: 'rgba(209,73,91,0.35)', borderWidth: 1.6, fill: 'origin', yAxisID: 'y' },
        { label: 'Basınç (bar)', data: presPts, borderColor: 'rgba(168,192,207,0.6)', borderWidth: 1, borderDash: [3, 3], fill: false, yAxisID: 'y2' },
      ],
    },
    options: {
      ...baseOpts,
      plugins: {
        legend: { labels: { color: COLORS.tick, boxWidth: 12, font: { size: 11 }, filter: (it) => it.datasetIndex !== 2 || state.view === 'expert' } },
        tooltip: { ...tooltip, filter: (c) => c.raw.y != null, callbacks: { ...tooltip.callbacks, label: (c) => `${c.dataset.label}: ${nf(c.raw.y, 2)}` } },
        simOverlay: { top: true },
      },
      scales: {
        x: xScale,
        y: { min: 0, suggestedMax: 14, grid: { color: COLORS.grid }, ticks: { color: COLORS.tick, font: { size: 10.5 } }, title: { display: true, text: 'Litre / dakika', color: '#6B8A9A' } },
        y2: { position: 'right', min: 0, max: 4, grid: { display: false }, ticks: { color: '#6B8A9A', font: { size: 10 }, stepSize: 1 }, title: { display: true, text: 'Basınç (bar)', color: '#6B8A9A' } },
      },
    },
    plugins: [overlay],
  });

  const thrPts = [{ x: 0, y: 0.02 }, { x: MIN_PER_DAY, y: 0.02 }];
  const chartFloor = new Chart(canvasFloor, {
    type: 'line',
    data: {
      datasets: [
        { label: 'Taban debi', data: floorPts, borderColor: COLORS.flow, backgroundColor: 'rgba(15,163,177,0.15)', borderWidth: 1.6, fill: 'start' },
        { label: 'DÖNGÜ öğrenilen eşik', data: thrPts, borderColor: COLORS.dongu, borderWidth: 1.5, borderDash: [6, 4], fill: false },
        { label: `Sabit eşik (${nf(FIXED_THRESHOLD, 1)} L/dk)`, data: [{ x: 0, y: FIXED_THRESHOLD }, { x: MIN_PER_DAY, y: FIXED_THRESHOLD }], borderColor: COLORS.threshold, borderWidth: 1.5, borderDash: [6, 4], fill: false },
      ],
    },
    options: {
      ...baseOpts,
      plugins: {
        legend: { labels: { color: COLORS.tick, boxWidth: 12, font: { size: 11 } } },
        tooltip: { ...tooltip, filter: (c) => c.datasetIndex === 0, callbacks: { ...tooltip.callbacks, label: (c) => `Taban debi: ${nf(c.raw.y <= 0.005 ? 0 : c.raw.y, 3)} L/dk` } },
        simOverlay: { top: false },
      },
      scales: {
        x: xScale,
        y: {
          type: 'logarithmic', min: 0.005, max: 2,
          grid: { color: COLORS.grid },
          ticks: { color: COLORS.tick, font: { size: 10 }, callback: (v) => [0.01, 0.02, 0.05, 0.1, 0.5, 1].includes(+v.toFixed(3)) ? nf(v, v < 0.1 ? 2 : 1) : '' },
          title: { display: true, text: 'L/dk (log)', color: '#6B8A9A' },
        },
      },
    },
    plugins: [overlay],
  });

  // ── Simülatörü kur / yeniden kur ─────────────────────────────────────────
  function rebuild(keepT = sim ? sim.t : 0) {
    sim = new Simulator({
      seed: state.seed, nightPerson: state.nightPerson,
      leakLevel: state.leakLevel, leakStart: state.leakStart, pressureMgmt: state.pressureMgmt,
      leakEnd: state.leakEnd, extraEvents: state.extraEvents,
    });
    sim.runTo(keepT);
    state.pos = sim.t;
    renderedT = 0;
    logRendered = 0;
    $('sim-log').innerHTML = '';
    thrPts.forEach(p => { p.y = sim.model.floorThreshold; });
    chartTop.data.datasets[1].hidden = !showLeak();
    renderModelCard();
    renderAll(true);
  }

  // ── Çizim ────────────────────────────────────────────────────────────────
  function syncChartData() {
    const from = Math.min(renderedT, sim.t);
    const to = Math.max(renderedT, sim.t);
    for (let i = from; i < to; i++) {
      const has = i < sim.t;
      flowPts[i].y = has ? sim.flow[i] : null;
      leakPts[i].y = has && sim.leak[i] > 0 ? sim.leak[i] : null;
      presPts[i].y = has ? sim.pressure[i] : null;
      floorPts[i].y = has ? Math.max(0.005, sim.floor[i]) : null;
    }
    if (renderedT > sim.t || renderedT === 0) {
      for (let i = sim.t; i < MIN_PER_DAY; i++) flowPts[i].y = leakPts[i].y = presPts[i].y = floorPts[i].y = null;
    }
    renderedT = sim.t;
    chartTop.update('none');
    chartFloor.update('none');
  }

  function renderReadout() {
    const t = Math.max(0, sim.t - 1);
    const f = sim.t ? sim.flow[t] : 0;
    const fl = sim.t ? sim.floor[t] : 0;
    $('sim-clock').textContent = fmtTime(sim.t);
    $('sim-progress').value = sim.t;
    $('ro-flow').textContent = nf(f, 2);
    $('ro-pressure').textContent = nf(sim.t ? sim.pressure[t] : setPressureAt(0, state.pressureMgmt), 2);
    const floorEl = $('ro-floor');
    floorEl.textContent = nf(fl, 3);
    floorEl.classList.toggle('alert', fl > sim.model.floorThreshold);

    let now = 'Akış yok';
    const lastEv = [...sim.log].reverse().find(e => e.kind === 'event');
    if (lastEv && sim.t - lastEv.t <= 4 && f > fl + 0.35) now = `${lastEv.icon} ${lastEv.title} · %${Math.round(lastEv.confidence * 100)}`;
    else if (f > fl + 0.35) now = '💧 Akış var, imza okunuyor…';
    else if (lastEv && sim.t - lastEv.t <= 4) now = `${lastEv.icon} ${lastEv.title} · %${Math.round(lastEv.confidence * 100)}`;
    else if (fl > sim.model.floorThreshold) now = '⚠️ Kalıcı akış: musluklar kapalı ama su akıyor';
    $('ro-now').textContent = now;

    const play = $('sim-play');
    play.textContent = state.playing ? '❚❚' : (sim.done ? '↻' : '▶');
    play.setAttribute('aria-label', state.playing ? 'Duraklat' : 'Oynat');
    renderStatus(f, fl);
  }

  // ── "Şu an ne oluyor?" — grafikleri sade Türkçe tek cümleye çevirir ──────
  const USE_VERB = {
    shower: 'Evde biri duş alıyor', toilet: 'Evde biri sifonu çekti', sink: 'Evde biri lavaboyu kullanıyor',
    kitchen: 'Mutfakta su kullanılıyor', washer: 'Çamaşır makinesi su alıyor',
  };
  let statusLast = '';
  function renderStatus(f, fl) {
    const T = sim.t, th = sim.model.floorThreshold;
    const hideLeak = state.jury && !state.revealed;
    const dg = sim.methods.dongu.alarms[0];
    const active = sim.day.events.filter(e => e.start <= T && e.start + e.dur > T - 1);
    const seg = [...sim.segments].reverse().find(s => !s.continuous && s.pred);
    let cls = 'ok', icon = '✅', title = 'Her şey normal', text = 'Evde şu an su kullanılmıyor ve sayaç sıfırda: kaçak yok.';
    if (!T) {
      cls = ''; icon = '▶'; title = 'Gün başlamadı'; text = "Oynat'a bas ya da 3D evdeki bir eşyaya tıkla.";
    } else if (dg && hideLeak) {
      cls = 'alarm'; icon = '🔔'; title = `DÖNGÜ ${fmtTime(dg.t)}'de alarm verdi`;
      text = 'Jüri modu: Gerçekten bir kaçak var mı? Gün bitince açıklanacak.';
    } else if (dg && dg.correct && !sim.repaired) {
      cls = 'alarm'; icon = '🔔'; title = `DÖNGÜ gizli bir kaçak buldu (${fmtTime(dg.t)})`;
      text = `Musluklar kapalıyken bile su akıyor: dakikada ${nf(fl, 2)} L, yani günde yaklaşık ${nf(fl * MIN_PER_DAY)} litre. Telefona bildirim gitti. 👉 Sağdaki <b>🔧 Onar</b> ile kaçağın yerine tıkla.`;
    } else if (sim.repaired && !hideLeak && T - sim.opts.leakEnd < 20 && !active.some(x => x.manual)) {
      cls = 'fixed'; icon = '🔧'; title = 'Kaçak onarıldı';
      text = `Sayaç yeniden sıfıra iniyor. Toplam kayıp yalnızca ~${nf(sim.leakLost)} litre.${dg ? ` DÖNGÜ ${dg.t - sim.opts.leakStart} dakikada haber vermişti.` : ''}`;
    } else if (active.length) {
      const e = active.find(x => x.manual) || active[active.length - 1];
      const fx = FIXTURES[e.type];
      cls = 'use'; icon = fx.icon;
      title = e.manual ? `${fx.label} açık (sen açtın)` : USE_VERB[e.type];
      text = `Sayaç şu an dakikada <b>${nf(f, 1)} litre</b> gösteriyor. Su kapanınca yapay zekâ bunun ne olduğunu akışın ve basıncın bıraktığı izden tahmin edecek.`;
    } else if (seg && T - seg.end <= 8) {
      const fx = FIXTURES[seg.pred];
      cls = 'use'; icon = '🧠'; title = `Yapay zekâ tanıdı: ${fx.label} (%${Math.round(seg.confidence * 100)} emin)`;
      text = !seg.truth ? `${nf(seg.volume)} litre su kullanıldı.`
        : seg.correct ? `Doğru tahmin: gerçekten ${fx.label.toLowerCase()} kullanılmıştı. Bu kullanımda ${nf(seg.volume)} litre su gitti. Evde ayrı ayrı sayaç yok; hepsi tek sensörden.`
          : `Bu sefer yanıldı: aslında ${FIXTURES[seg.truth].label.toLowerCase()} kullanılmıştı. İki kullanım üst üste binince iz karışabiliyor.`;
    } else if (sim.repaired && !hideLeak && T - sim.opts.leakEnd < 120) {
      cls = 'fixed'; icon = '🔧'; title = 'Kaçak onarıldı';
      text = `Sayaç yeniden sıfıra iniyor. Toplam kayıp yalnızca ~${nf(sim.leakLost)} litre.${dg ? ` DÖNGÜ ${dg.t - sim.opts.leakStart} dakikada haber vermişti.` : ''}`;
    } else if (fl > th) {
      cls = 'watch'; icon = '⚠️'; title = 'Kimse su kullanmıyor ama sayaç dönüyor';
      const left = fl > 0.3 ? 1 : Math.max(1, DONGU_CONFIRM - (sim._donguCount || 0));
      text = `Son 30 dakikada akış bir kez bile sıfıra inmedi (${nf(fl, 2)} L/dk). DÖNGÜ bunun gerçekten kaçak olduğunu doğruluyor: alarm için ~${left} dk.`;
    } else if (f > 0.03) {
      cls = 'watch'; icon = '🔎'; title = 'Sayaç çok yavaş dönüyor';
      text = `Dakikada ${nf(f, 2)} litre: bir musluk açık kalmış ya da gizli bir kaçak olabilir. DÖNGÜ, 30 dakika boyunca hiç sıfıra inmezse şüphelenecek.`;
    }
    const key = cls + icon + title + text;
    if (key !== statusLast) {
      statusLast = key;
      $('sim-status').className = `sim-status ${cls}`;
      $('ss-icon').textContent = icon;
      $('ss-title').textContent = title;
      $('ss-text').innerHTML = text;
    }

    // Gizli kaçak dedektörü (log ölçekli çubuk)
    const pos = Math.max(0, Math.min(1, Math.log(Math.max(0.005, fl) / 0.005) / Math.log(400)));
    $('lg-mark').style.left = `${(T ? pos : 0) * 100}%`;
    const lg = !T || fl <= th
      ? `<b>${nf(fl, 3)} L/dk</b> → ✅ Normal. Musluklar kapanınca akış sıfıra iniyor.`
      : fl < FIXED_THRESHOLD
        ? `<b>${nf(fl, 2)} L/dk</b> → ⚠️ DÖNGÜ eşiğinin üstünde: musluklar kapalıyken bile su kaçıyor. <b>Sabit eşik bunu göremez</b>, çünkü 0,5'in altında.`
        : `<b>${nf(fl, 2)} L/dk</b> → 🔴 Büyük kaçak: bu kadarını sabit eşik de görür.`;
    const lgEl = $('lg-text');
    if (lgEl._l !== lg) { lgEl.innerHTML = lg; lgEl._l = lg; }
    qsTick();
  }


  function renderLog() {
    const list = $('sim-log');
    const sorted = sim.log.slice(logRendered);
    logRendered = sim.log.length;
    // Günlük kronolojik değil, eklenme sırasıyla gelir; her yenisini en üste ekle
    for (const e of sorted) {
      const li = document.createElement('li');
      li.className = `log-item lv-${e.level} k-${e.kind}`;
      let tag = '';
      if (e.kind === 'event') {
        tag = e.correct
          ? `<span class="log-tag ok">YZ %${Math.round(e.confidence * 100)} ✓</span>`
          : `<span class="log-tag bad">✗ gerçek: ${FIXTURES[e.truth]?.label || '?'}</span>`;
      } else if (e.kind === 'alarm') {
        tag = `<span class="log-tag ${e.correct ? 'ok' : 'bad'}" style="--c:${COLORS[e.method]}">${METHOD[e.method].name}${e.correct ? '' : ' · yanlış alarm'}</span>`;
      }
      li.innerHTML = `<time>${fmtTime(e.t)}</time><span class="log-icon">${e.icon}</span><div class="log-body"><strong>${e.title}</strong> ${tag}<small>${e.detail}</small></div>`;
      list.prepend(li);
    }
    while (list.children.length > 120) list.lastChild.remove();

    const sm = sim.summary();
    $('sim-acc').textContent = sm.accuracy == null ? 'İmza doğruluğu: —' : `İmza doğruluğu: %${Math.round(sm.accuracy * 100)} (${sm.nEvents} olay)`;
    return sm;
  }

  function renderModelCard() {
    const m = sim.model;
    const rows = Object.entries(m.centroids).map(([k, c]) => {
      const fx = FIXTURES[k];
      return `<tr><td>${fx.icon} ${fx.label}</td><td>${nf(Math.exp(c.mu[0]), 1)}</td><td>${nf(Math.exp(c.mu[1]), 0)}</td><td>${nf(Math.exp(c.mu[2]), 1)}</td></tr>`;
    }).join('');
    $('sim-model-card').innerHTML = `
      <div class="smc-head">🧠 Model bu evi ${m.days} günde öğrendi</div>
      <ul class="smc-facts">
        <li><span>Eğitimdeki olay</span><strong>${m.nEvents}</strong></li>
        <li><span>Taban debi eşiği</span><strong>${nf(m.floorThreshold, 3)} L/dk</strong></li>
        <li><span>Gece rutini</span><strong>${m.nightRoutine ? `var · ${nf(m.nightEventsPerDay, 1)}/gece` : 'yok'}</strong></li>
        <li><span>İmza doğruluğu (eğitim)</span><strong>%${Math.round(m.trainAccuracy * 100)}</strong></li>
      </ul>
      <table class="smc-table" aria-label="Öğrenilen cihaz imzaları">
        <thead><tr><th>Öğrenilen imza</th><th>L/dk</th><th>sn</th><th>kapanma sn</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="smc-note">Sensör saniyede 1 ölçüm alır. Debi platosu, süre ve vananın kapanırken yarattığı basınç dalgası her cihaza özgü bir imza oluşturur (HydroSense yaklaşımı).</p>`;
  }

  function methodView(key, r) {
    const juryHidden = state.jury && !state.revealed;
    const m = sim.methods[key];
    if (juryHidden) {
      return m.alarms.length
        ? { cls: 'status-warn', text: `🔔 Alarm verdi (${fmtTime(m.alarms[0].t)})` }
        : { cls: 'status-ok', text: '… Sessiz' };
    }
    switch (r.state) {
      case 'detected': return { cls: 'status-ok', text: `✓ Kaçağı yakaladı · ${fmtDelay(r.delay)}` };
      case 'missed':   return { cls: 'status-miss', text: '✗ Kaçağı fark etmedi' };
      case 'late':     return { cls: 'status-miss', text: `⏳ Ancak ertesi gece 02:00'de (+${fmtDelay(r.delay)})` };
      case 'waiting':  return { cls: 'status-miss', text: '… Kaçak sürüyor, henüz fark edilmedi' };
      case 'false':    return { cls: 'status-warn', text: `✗ Yanlış alarm (${fmtTime(r.firstAlarm)})` };
      default:         return { cls: 'status-ok', text: sim.t ? '✓ Alarm yok' : 'Bekliyor' };
    }
  }

  function renderMethods(sm) {
    const juryHidden = state.jury && !state.revealed;
    for (const key of Object.keys(METHOD)) {
      const r = sm[key];
      const v = methodView(key, r);
      const st = $(METHOD[key].statusId);
      st.className = `method-status ${v.cls}`;
      st.textContent = v.text;
      const rows = [];
      if (!juryHidden && sim.leakInfo && sim.t > sim.opts.leakStart) {
        rows.push(['Tespit süresi', r.delay != null ? fmtDelay(r.delay) : (r.state === 'missed' ? '—' : '…')]);
        rows.push(['Kaybolan su', r.lost != null ? `${nf(r.lost, 0)} L` : '—']);
      }
      rows.push(['Yanlış alarm', String(r.falseCount)]);
      $(METHOD[key].metricsId).innerHTML = rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
    }
  }

  function renderBill(sm) {
    const billEl = $('sim-bill');
    const noteEl = $('sim-bill-note');
    const baseDaily = sim.day.base.reduce((s, v) => s + v, 0);
    const consumed = sim.consumed;
    const perPerson = consumed / PEOPLE;
    const target = WATER_DATA.nationalDailyTargetLiters || 120;
    const lines = [];
    lines.push(`Bugün şu ana kadar <strong>${nf(consumed, 0)} L</strong> çekildi · kişi başı <strong>${nf(perPerson, 0)} L</strong> <span class="muted">(hedef ${target} L)</span>`);

    const juryHidden = state.jury && !state.revealed;
    if (sim.leakInfo && !juryHidden && sim.repaired) {
      billEl.textContent = `~${nf(monthlyBill(baseDaily))} TL`;
      billEl.className = 'sim-bill-amount';
      lines.push(`<span class="c-green">🔧 Kaçak ${fmtTime(sim.opts.leakEnd)}'de onarıldı. Toplam kayıp ~${nf(sim.leakLost, 0)} L; fatura normale döndü.${sm.dongu.state === 'detected' ? ` DÖNGÜ ${fmtTime(sim.methods.dongu.first)}'de haber vermişti.` : ''}</span>`);
    } else if (sim.leakInfo && !juryHidden) {
      let leakDaily = 0;
      for (let i = 0; i < MIN_PER_DAY; i++) leakDaily += leakFlowAt(sim.leakInfo.lpm, setPressureAt(i, state.pressureMgmt));
      const withLeak = monthlyBill(baseDaily + leakDaily);
      const normal = monthlyBill(baseDaily);
      billEl.textContent = `~${nf(withLeak)} TL`;
      billEl.className = 'sim-bill-amount elevated';
      lines.push(`<span class="c-red">Kaçak fark edilmezse fatura ayda <strong>+${nf(withLeak - normal)} TL</strong> artar ve ayda ${nf(leakDaily * 30 / 1000, 1)} m³ su boşa gider.</span>`);
      if (sm.dongu.state === 'detected') {
        lines.push(`<span class="c-green">DÖNGÜ kaçağı ${fmtTime(sim.methods.dongu.first)}'de bildirdi; kaybolan su yalnızca ~${nf(sm.dongu.lost, 0)} L.</span>`);
      }
    } else {
      billEl.textContent = `~${nf(monthlyBill(baseDaily))} TL`;
      billEl.className = 'sim-bill-amount';
    }
    if (state.pressureMgmt && !juryHidden) {
      const cut = Math.round((1 - Math.pow(PRESSURE.nightBar / PRESSURE.nominalBar, PRESSURE.leakExponent)) * 100);
      let pmText;
      if (!sim.leakInfo) pmText = `⚙️ Wilo gece basınç yönetimi aktif: 00:00–05:00 arası basınç ${nf(PRESSURE.nightBar, 1)} bar. Bir kaçak açın ve gece kaybının nasıl azaldığını görün.`;
      else if (sm.pmSaved >= 0.5) pmText = `⚙️ Wilo gece basınç yönetimi (${nf(PRESSURE.nominalBar, 1)}→${nf(PRESSURE.nightBar, 1)} bar) kaçağın gece debisini %${cut} azalttı: bugün ~${nf(sm.pmSaved, 1)} L tasarruf. Şebeke ölçeğinde gece kayıpları da aynı oranda düşer.`;
      else pmText = `⚙️ Kaçak 05:00'ten sonra başladığı için bu gece etkisi henüz yok. Basınç yönetimi her gece 00:00–05:00 arasında kaçak debisini %${cut} azaltır.`;
      lines.push(`<span class="c-teal">${pmText}</span>`);
    }
    if (state.graywater) {
      const returned = consumed * 0.9 * (WATER_DATA.cityReusePct / 100);
      lines.push(`<span class="c-green">🔄 Kullandığınız suyun ~${nf(returned, 0)} litresi ilçe tesisinde arıtılıp şehre (park sulaması, sokak temizliği, sanayi) geri döndü. Su İzim'de "Döngü Oranı" olarak görünür.</span>`);
    }
    noteEl.innerHTML = lines.join('<br>');
  }

  function renderAll(force = false) {
    const now = performance.now();
    if (force || now - lastChartDraw > 70) { syncChartData(); lastChartDraw = now; }
    renderReadout();
    const sm = renderLog();
    renderMethods(sm);
    renderBill(sm);
  }

  // ── Telefon bildirimi ────────────────────────────────────────────────────
  let toastTimer = null;
  function toast(e) {
    const el = $('sim-toast');
    el.innerHTML = `<div class="toast-app">📱 Su İzim · ${fmtTime(e.t)}</div><strong>${e.icon} ${e.title}</strong><p>${e.detail}</p>`;
    el.hidden = false;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.classList.remove('show'); el.hidden = true; }, 6500);
  }

  // ── Oynatma döngüsü ──────────────────────────────────────────────────────
  let lastFrame = 0;
  function frame(ts) {
    if (!state.playing) return;
    // Zaman tabanlı ilerleme: yavaş cihazda kare sayısı düşse de gün aynı sürede akar
    const dt = Math.min(1, (ts - (lastFrame || ts)) / 1000);
    lastFrame = ts;
    state.pos = Math.min(stopAt ?? MIN_PER_DAY, state.pos + dt * state.speed);
    const before = sim.log.length;
    sim.runTo(Math.floor(state.pos));
    for (let i = before; i < sim.log.length; i++) {
      const e = sim.log[i];
      if (e.kind === 'alarm' && e.method === 'dongu') {
        toast(e);
        if (e.correct && !storyMode && !state.jury) { nudgeTool('repair'); setSpeed(1); }
      }
    }
    // Hikâye modu: istenen saate gelince dur
    if (stopAt != null && sim.t >= stopAt) {
      state.playing = false;
      renderAll(true);
      finishStop(true);
      return;
    }
    if (sim.done) {
      state.playing = false;
      if (state.jury) reveal();
      renderAll(true);
      finishStop(true);
      return;
    }
    renderAll();
    requestAnimationFrame(frame);
  }

  function play() {
    if (sim.done) { rebuild(0); }
    state.playing = true;
    lastFrame = 0;
    requestAnimationFrame(frame);
    renderReadout();
  }
  function pause() { state.playing = false; renderAll(true); }

  // ── Dışarıdan kontrol (hikâye modu) ──────────────────────────────────────
  let stopAt = null, stopResolve = null;
  function finishStop(ok) {
    const r = stopResolve;
    stopAt = null; stopResolve = null;
    if (r) r(ok);
  }
  function seek(v) {
    v = Math.max(0, Math.min(MIN_PER_DAY, Math.round(v)));
    if (v < sim.t) rebuild(v); else { sim.runTo(v); state.pos = v; renderAll(true); }
  }
  /** t dakikasına kadar verilen hızda oynat; varınca çözülen bir Promise döner */
  function playUntil(t, speed) {
    finishStop(false);
    setSpeed(speed);
    return new Promise((resolve) => {
      if (sim.t >= t) { resolve(true); return; }
      stopAt = t; stopResolve = resolve;
      if (!state.playing) { state.playing = true; lastFrame = 0; requestAnimationFrame(frame); }
    });
  }

  // ── Jüri modu ────────────────────────────────────────────────────────────
  function startJury() {
    const r = Math.random();
    state.jury = true; state.revealed = false;
    state.seed = 1000 + Math.floor(Math.random() * 9000);
    state.leakLevel = r < 0.15 ? 0 : r < 0.55 ? 1 : r < 0.85 ? 2 : 3;
    state.leakSpot = null;
    state.leakStart = 360 + Math.floor(Math.random() * 840);
    state.nightPerson = Math.random() < 0.5;
    state.extraEvents = []; state.leakEnd = null; hidePop();
    twin?.setBeacons([]); nudgeTool(null);
    $('sim-shell').classList.add('jury');
    $('sim-jury-banner').hidden = false;
    $('sim-jury-banner').innerHTML = '🎲 <strong>Jüri modu:</strong> Senaryo gizli. Bir kaçak olabilir ya da olmayabilir; hangi yöntemin bulacağını izleyin. Gün bitince gerçek açıklanır.';
    setSpeed(72);
    rebuild(0);
    play();
  }

  function reveal() {
    state.revealed = true;
    chartTop.data.datasets[1].hidden = false;
    const sm = sim.summary();
    const L = sim.leakInfo;
    const parts = [];
    parts.push(L
      ? `<strong>${L.label} kaçak</strong> (${L.detail}, ${nf(L.lpm, 2)} L/dk) <strong>${fmtTime(sim.opts.leakStart)}</strong>'de başladı.`
      : '<strong>Bu evde kaçak yoktu.</strong>');
    parts.push(`Gece uyanık sakin: <strong>${state.nightPerson ? 'vardı' : 'yoktu'}</strong>.`);
    const res = Object.keys(METHOD).map(k => {
      const r = sm[k];
      const v = L
        ? (r.state === 'detected' ? `${fmtDelay(r.delay)}'da buldu` : r.state === 'late' ? 'ertesi geceye kaldı' : 'kaçırdı')
        : 'kaçak yok';
      return `${METHOD[k].icon} ${METHOD[k].name}: ${v}${r.falseCount ? `, ${r.falseCount} yanlış alarm` : ''}`;
    }).join(' · ');
    $('sim-jury-banner').innerHTML = `🎯 <strong>Gerçek senaryo:</strong> ${parts.join(' ')}<br><span class="jury-res">${res}</span>
      <div class="jury-actions"><button class="btn btn-primary sim-small" id="sim-jury-again">🎲 Yeni gizli senaryo</button><button class="btn btn-outline sim-small" id="sim-jury-exit">Jüri modundan çık</button></div>`;
    $('sim-jury-again').onclick = startJury;
    $('sim-jury-exit').onclick = exitJury;
    renderAll(true);
  }

  function exitJury() {
    state.jury = false; state.revealed = false;
    $('sim-shell').classList.remove('jury');
    $('sim-jury-banner').hidden = true;
    syncControls();
    rebuild(sim.t);
    qsApply(true);
  }

  // ── Kontroller ───────────────────────────────────────────────────────────
  function setPressed(groupId, attr, val) {
    $(groupId).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset[attr] === String(val))));
  }
  function setSpeed(v) { state.speed = v; setPressed('sim-speed', 'speed', v); }

  function syncControls() {
    setPressed('sim-leak', 'leak', state.leakLevel);
    $('sim-leakstart').value = state.leakStart;
    $('sim-leakstart-val').textContent = fmtTime(state.leakStart);
    $('sim-leakstart-field').classList.toggle('disabled', state.leakLevel === 0);
    $('night-person').checked = state.nightPerson;
    $('sim-pressure').checked = state.pressureMgmt;
    $('graywater-toggle').checked = state.graywater;
  }

  $('sim-play').addEventListener('click', () => (state.playing ? pause() : play()));
  $('sim-skip').addEventListener('click', () => {
    sim.runTo(MIN_PER_DAY); state.pos = MIN_PER_DAY; state.playing = false;
    if (state.jury && !state.revealed) reveal();
    renderAll(true);
  });
  $('sim-newday').addEventListener('click', () => {
    if (state.jury) { startJury(); return; }
    state.seed += 1; state.extraEvents = []; state.leakEnd = null; hidePop(); rebuild(0); play();
  });
  $('sim-speed').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (b) setSpeed(+b.dataset.speed);
  });
  $('sim-progress').addEventListener('input', (e) => {
    const v = +e.target.value;
    if (v < sim.t) rebuild(v); else { sim.runTo(v); state.pos = v; renderAll(true); }
    if (sim.done && state.jury && !state.revealed) reveal();
  });
  $('sim-leak').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || state.jury) return;
    state.leakLevel = +b.dataset.leak; state.leakSpot = null; state.leakEnd = null; syncControls(); rebuild();
  });
  $('sim-leakstart').addEventListener('input', (e) => {
    state.leakStart = +e.target.value; state.leakEnd = null; syncControls(); rebuild();
  });
  $('night-person').addEventListener('change', (e) => { state.nightPerson = e.target.checked; rebuild(); });
  $('sim-pressure').addEventListener('change', (e) => togglePressure(e.target.checked));
  $('graywater-toggle').addEventListener('change', (e) => setGraywater(e.target.checked));
  $('sim-leaknow').addEventListener('click', () => {
    if (state.jury) return;
    if (!state.leakLevel) state.leakLevel = 1;
    state.leakStart = Math.min(sim.t, MIN_PER_DAY - 1);
    state.leakEnd = null;
    syncControls(); rebuild();
    if (!state.playing) play();
  });
  $('sim-jury').addEventListener('click', startJury);
  $('sim-help-btn').addEventListener('click', (e) => {
    const t = $('sim-help-text'); t.hidden = !t.hidden;
    e.currentTarget.setAttribute('aria-expanded', String(!t.hidden));
  });

  // İlk kurulum
  syncControls();
  rebuild(0);

  // 3D dijital ikiz ev: aynı simülatörden canlı beslenir
  let twin = null;
  const twinWrap = $('sim-twin');
  if (twinWrap) {
    if (HouseTwin.supported()) {
      try {
        twin = new HouseTwin($('sim-twin-canvas'), $('sim-twin-overlay'));
        twin.init();
        twin.attach(() => ({ sim, state }));
      } catch (err) {
        console.warn('3D dijital ikiz başlatılamadı:', err);
        twinWrap.hidden = true;
        twin = null;
      }
    } else {
      twinWrap.hidden = true;
    }
  }

  // ── Elle işlem: kullanıcı evde musluk açar, kaçak koyar, onarır ──────────
  // Her armatürün tipik kullanımı (eğitim verisindeki imzalarla uyumlu)
  const PRESETS = {
    shower:  { rate: 9.0, dur: 6,    closeS: 1.2 },
    sink:    { rate: 4.0, dur: 0.6,  closeS: 0.6 },
    toilet:  { rate: 6.5, dur: 0.92, closeS: 4.0 },
    kitchen: { rate: 5.5, dur: 1.4,  closeS: 0.7 },
    washer:  { rate: 11.5, dur: 1.6, closeS: 0.1 },
  };
  const actionFns = new Set();
  let storyMode = false;

  function emit(a) { a.t = sim.t; for (const f of actionFns) f(a); }
  const jit = (v) => v * (0.94 + Math.random() * 0.12);

  // Bilgi kutusu (sensör, şehir işaretleri, uyarılar)
  let popEl = null, popTimer = null;
  function showPop(html, ms = 7000) {
    if (!popEl) return;
    popEl.innerHTML = `${html}<button type="button" class="pop-close">Kapat</button>`;
    popEl.hidden = false;
    popEl.querySelector('.pop-close').onclick = hidePop;
    clearTimeout(popTimer);
    if (ms) popTimer = setTimeout(hidePop, ms);
  }
  function hidePop() { if (popEl) popEl.hidden = true; clearTimeout(popTimer); }

  function nudgeTool(tool) {
    const box = $('twin-tools'); if (!box) return;
    box.querySelectorAll('button').forEach(b => b.classList.toggle('nudge', b.dataset.tool === tool));
  }
  function setTool(tool) {
    state.tool = tool;
    const box = $('twin-tools'); if (!box) return;
    box.querySelectorAll('button').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
      if (b.dataset.tool === tool) b.classList.remove('nudge');
    });
    showMarks();
  }

  // Elle işlemden sonra (serbest modda) gün duruyorsa canlı hızda başlat
  function autoRun(minSpeed = 0, burst = 0) {
    if (storyMode) {
      if (burst && !state.playing) playUntil(Math.min(MIN_PER_DAY, sim.t + burst), 2);
      return;
    }
    if (!state.playing) { setSpeed(Math.max(minSpeed, 1)); play(); }
    else if (state.speed < minSpeed) setSpeed(minSpeed);
  }
  function dayOver() {
    if (!sim.done) return false;
    showPop('<strong>🌙 Gün bitti</strong>Yeni bir günde denemeye devam et.<br><button type="button" id="pop-newday">🔄 Yeni gün başlat</button>', 0);
    $('pop-newday').onclick = () => { hidePop(); $('sim-newday').click(); };
    return true;
  }

  function manualUse(type) {
    if (state.jury || !PRESETS[type] || dayOver()) return false;
    const p = PRESETS[type];
    const rate = jit(p.rate), dur = jit(p.dur);
    state.extraEvents = [...state.extraEvents, { type, start: sim.t + 0.05, rate, dur, closeS: jit(p.closeS) }];
    rebuild(sim.t);
    // Serbest modda yavaşla: kullanıcı açtığı suyu gözüyle görsün
    if (!storyMode && state.playing && state.speed > 1) setSpeed(1);
    autoRun(0, Math.ceil(dur) + 2);
    emit({ type: 'use', fixture: type, liters: rate * dur });
    return true;
  }

  function placeLeak(level, spot = LEAK_KEY[level]) {
    if (state.jury || !level || dayOver()) return false;
    state.leakLevel = level; state.leakSpot = spot;
    state.leakStart = Math.min(sim.t, MIN_PER_DAY - 1);
    state.leakEnd = null;
    syncControls();
    rebuild(sim.t);
    autoRun(24);
    nudgeTool(null);
    if (!storyMode) setTool('use');   // kaçak kondu: işaretler kalksın, ev izlensin
    emit({ type: 'leak', level, spot });
    return true;
  }

  function repairLeak() {
    if (state.jury || !sim.leakActiveAt(sim.t)) return false;
    state.leakEnd = sim.t;
    rebuild(sim.t);
    nudgeTool(null);
    if (!storyMode) setTool('use');
    emit({ type: 'repair', level: state.leakLevel, lost: sim.leakLost });
    return true;
  }

  function togglePressure(on = !state.pressureMgmt) {
    if (state.jury) return;
    state.pressureMgmt = on;
    syncControls(); rebuild(sim.t);
    emit({ type: 'pressure', on });
  }
  function setGraywater(on) {
    state.graywater = !!on; syncControls(); renderAll(true);
    emit({ type: 'graywater', on: state.graywater });
  }

  function sensorPop() {
    const t = Math.max(0, sim.t - 1);
    const fl = sim.t ? sim.floor[t] : 0;
    const th = sim.model.floorThreshold;
    const verdict = sim.methods.dongu.alarms.length
      ? '🔔 Kaçak alarmı verildi, bildirim telefona gitti.'
      : fl > th ? '⚠️ Taban debi eşiğin üstünde: 15 dk sürerse alarm verilecek.' : '🟢 Taban debi sıfırda: evde gizli akış yok.';
    showPop(`<strong>📟 DÖNGÜ sensörü şu an</strong>
      Debi <b>${nf(sim.t ? sim.flow[t] : 0, 2)} L/dk</b> · basınç <b>${nf(sim.t ? sim.pressure[t] : 3, 2)} bar</b><br>
      Taban debi (30 dk en düşük) <b>${nf(fl, 3)} L/dk</b> · öğrenilen eşik ${nf(th, 2)}<br>${verdict}`);
    emit({ type: 'sensor' });
  }

  const CITY_INFO = {
    cityLeak: '<strong>🔴 Şebekede kayıp</strong>İlçe ana sayacı ile binalardaki DÖNGÜ sensörlerinin toplamı arasındaki fark, sokak altındaki borudaki kaybı gösterir. Ekip doğrudan bu sokağa gönderilir.',
    cityHome: '<strong>🟠 DÖNGÜ bu binada kaçak buldu</strong>Bina sensörü taban debinin sıfıra inmediğini gördü; sakinlere bildirim gitti. Şehir genelinde gizli kaçaklar haritada toplanır.',
    cityPlant: '<strong>🏭 İlçe arıtma tesisi</strong>Evlerden gelen atık su burada arıtılır; Wilo pompaları gelen yüke göre hız ayarlar. Arıtılan su parka ve sokak temizliğine döner.',
  };

  function onPick(key) {
    hidePop();
    if (CITY_INFO[key]) { showPop(CITY_INFO[key]); emit({ type: 'city', key }); return; }
    if (key === 'sensor') { sensorPop(); return; }
    if (state.jury) return;
    if (key === 'pump') { togglePressure(); return; }
    if (key === 'drain') { setGraywater(!state.graywater); return; }
    const tool = state.tool;
    if (tool === 'use') { if (PRESETS[key]) manualUse(key); return; }
    if (!LEAK_SPOT[key]) return;
    if (tool === 'leak') { placeLeak(LEAK_SPOT[key].level, key); return; }
    if (tool === 'repair') {
      if (!sim.leakActiveAt(sim.t)) { showPop('<strong>🔧 Onarılacak kaçak yok</strong>Önce <b>💧 Kaçak koy</b> ile bir kaçak oluştur.', 4000); return; }
      if (key === leakSpotOf(state)) { repairLeak(); return; }
      const fl = sim.floor[Math.max(0, sim.t - 1)];
      showPop(`<strong>Kaçak burada değil</strong>Sensör ipucu: taban debi ${nf(fl, 2)} L/dk. ${fl < 0.15 ? 'Bu kadar küçük akış klozetten, duştan, lavabodan ya da makine hortumundan gelebilir.' : fl < 0.5 ? 'Damlayan bir musluk olabilir.' : 'Bu büyüklükte akış boru çatlağına işaret eder.'}`, 5000);
      emit({ type: 'wrongRepair', key });
    }
  }

  // Turda yalnızca turun anlattığı üç nokta, serbest kullanımda hepsi
  const canLeak = (key) => !!LEAK_SPOT[key] && (!storyMode || LEAK_KEY[LEAK_SPOT[key].level] === key);

  // Seçili araç neyin tıklanabildiğini belirler; null = tıklanamaz
  function tipFor(key) {
    if (CITY_INFO[key]) return { cityLeak: '🔴 Şebeke kaybı<small>Tıkla: ayrıntı</small>', cityHome: '🟠 Kaçak bulunan bina<small>Tıkla: ayrıntı</small>', cityPlant: '🏭 Arıtma tesisi<small>Tıkla: ayrıntı</small>' }[key];
    if (key === 'sensor') return '📟 Sayaç + DÖNGÜ sensörü<small>Tıkla: sensör şu an ne görüyor?</small>';
    if (state.jury) return null;
    // Pompa ve atık su hattı üstteki senaryo kutularından yönetilir; 3D'de yalnızca tur görevi isteyince tıklanır
    if (key === 'pump') return twin.beacons.has(key) ? '⚙️ Wilo pompası<small>Tıkla: gece basınç yönetimini aç</small>' : null;
    if (key === 'drain') return twin.beacons.has(key) ? '🔄 Atık su hattı<small>Tıkla: ilçe arıtma döngüsünü aç</small>' : null;
    if (state.tool === 'use') {
      const p = PRESETS[key], fx = FIXTURES[key];
      return p ? `${fx.icon} ${fx.label}<small>Tıkla: suyu aç (~${nf(p.rate * p.dur, 0)} L)</small>` : null;
    }
    if (!canLeak(key)) return null;
    const spot = LEAK_SPOT[key], L = LEAKS[spot.level];
    if (state.tool === 'leak') return `💧 ${spot.name}<small>Tıkla: gizli kaçak başlat (${L.label.toLocaleLowerCase('tr')}, ${nf(L.lpm, 2)} L/dk)</small>`;
    return alarmNow() && key === leakSpotOf(state) ? `🔧 ${spot.name}<small>Tıkla: kaçağı onar</small>` : `${spot.name}<small>Kaçak burada mı? Tıkla ve gör</small>`;
  }

  if (twin) {
    twin.onPick(onPick);
    twin.setTipFn(tipFor);
    popEl = document.createElement('div');
    popEl.className = 'twin-pop'; popEl.hidden = true;
    $('sim-twin-overlay').appendChild(popEl);
    $('twin-tools')?.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (b) setTool(b.dataset.tool);
    });
  } else {
    $('twin-tools')?.setAttribute('hidden', '');
  }

  // ── Hızlı başlangıç: ilk kez gelen biri 3 adımda sistemin özünü görsün ──
  const alarmNow = () => sim.methods.dongu.first != null && sim.leakActiveAt(sim.t);
  const QS = [
    { title: 'Bir musluğu aç', hint: () => '3D evde duşa ya da mutfak musluğuna tıkla.', done: (a) => a.type === 'use' },
    { title: 'Gizli bir kaçak koy', hint: () => '<b>💧 Kaçak koy</b> seçildi: evdeki işaretlerden birine tıkla. Örneğin klozet: dakikada 0,08 L, kimse fark etmez.', done: (a) => a.type === 'leak' },
    { title: 'DÖNGÜ bulsun, sen onar',
      hint: () => !sim.leakInfo ? 'Önce bir kaçak koy.' : alarmNow() ? '🔔 Alarm geldi! <b>🔧 Onar</b> işaretine tıkla.' : 'DÖNGÜ kaçağı arıyor… birkaç saniye bekle.',
      done: (a) => a.type === 'repair' },
  ];
  const qsDone = new Set();
  var qsOn = false;
  const qsCur = () => QS.findIndex((_, i) => !qsDone.has(i));
  const qsActive = () => qsOn && !storyMode && !state.jury;

  function qsRender() {
    const box = $('sim-qs'); if (!box) return;
    box.hidden = !qsOn;
    if (!qsOn) return;
    const cur = qsCur();
    let html;
    if (cur < 0) {
      html = `<div class="qs-head"><strong>🎉 Tamamdır</strong><button class="qs-x" data-qs="close">Gizle ✕</button></div>
        <p class="qs-done"><strong>DÖNGÜ'nün özünü gördün:</strong> musluklar kapalıyken bile su akıyorsa bir yerde kaçak vardır. DÖNGÜ bunu sen fark etmeden bulur. Şimdi istediğini dene ya da projenin tamamını adım adım gör.</p>
        <div class="qs-actions"><button class="pri" data-qs="tour">🎬 Görevli tur (tüm proje)</button><button data-qs="expert">🔬 Uzman görünümü</button><button data-qs="close">Serbest dene</button></div>`;
    } else {
      html = `<div class="qs-head"><strong>Hızlı başla · 3 adım</strong><button class="qs-x" data-qs="close">Gizle ✕</button></div>
        <ol class="qs-steps">${QS.map((s, i) => `<li class="${qsDone.has(i) ? 'done' : i === cur ? 'on' : ''}"><b>${qsDone.has(i) ? '✓' : i + 1}</b><span>${s.title}<small>${i === cur ? s.hint() : qsDone.has(i) ? 'Yapıldı' : ''}</small></span></li>`).join('')}</ol>`;
    }
    if (box._h !== html) { box.innerHTML = html; box._h = html; }
  }

  // Araç ne zaman kendiliğinden seçilir: hızlı başlangıç adımı değişince ve alarm gelince/bitince.
  // (var: rebuild() bu satırlardan önce de çağrılıyor)
  var autoSig = '', markSig = '', twinReady = false;
  const freeMode = () => twinReady && !storyMode && !state.jury;

  function qsApply(force = false) {
    if (!freeMode()) { autoSig = ''; return; }
    const cur = qsOn ? qsCur() : -1, al = alarmNow();
    const sig = `${cur}|${al}`;
    if (force || sig !== autoSig) {
      autoSig = sig;
      const tool = al ? 'repair' : cur === 0 ? 'use' : cur === 1 ? 'leak' : state.tool === 'repair' ? 'use' : null;
      if (tool) setTool(tool);
      nudgeTool(al || cur === 0 || cur === 1 ? tool : null);
    }
    showMarks();
  }

  // 3D işaretleri seçili araca göre: kaçak noktaları, onarılacak yer ya da ilk adımın muslukları
  function showMarks() {
    if (!freeMode()) { markSig = ''; return; }
    let list = [];
    if (state.tool === 'leak') list = Object.entries(LEAK_SPOT).map(([key, s]) => ({ key, text: twin.isMobile ? s.short : `${s.short} · ${LEAKS[s.level].label.toLocaleLowerCase('tr')}`, cls: `spot lv${s.level}` }));
    else if (state.tool === 'repair') { if (alarmNow()) { const key = leakSpotOf(state); list = [{ key, text: '🔧 Onar', pos: LEAK_SPOT[key].label }]; } }
    else if (qsOn && qsCur() === 0) list = ['shower', 'kitchen'];
    const sig = JSON.stringify(list);
    if (sig === markSig) return;
    markSig = sig;
    twin.setBeacons(list);
  }
  function qsTick() { if (!twinReady) return; qsApply(); if (qsOn) qsRender(); }

  function qsStart() { if (!twin) return; qsOn = true; qsApply(true); qsRender(); }
  function qsStop() { qsOn = false; nudgeTool(null); showMarks(); qsRender(); }

  actionFns.add((a) => {
    if (!qsActive()) return;
    QS.forEach((s, i) => { if (s.done(a)) qsDone.add(i); });
    // Kaçak koymadan onar adımı tamamlanmasın; sırayla ilerlesin
    if (qsDone.has(2) && !qsDone.has(1)) qsDone.delete(2);
    qsApply(true); qsRender();
    if (qsCur() < 0) { nudgeTool(null); setTool('use'); }
  });
  $('sim-qs')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-qs]'); if (!b) return;
    if (b.dataset.qs === 'close') qsStop();
    else if (b.dataset.qs === 'expert') { setView('expert'); qsStop(); $('sim-twin').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else if (b.dataset.qs === 'tour') { qsStop(); story?.start(); }
  });

  // ── Basit / Uzman görünüm ───────────────────────────────────────────────
  function setView(v) {
    state.view = v;
    const expert = v === 'expert';
    $('simulation')?.classList.toggle('sim-expert', expert);
    setPressed('sim-view', 'view', v);
    chartTop.data.datasets[2].hidden = !expert;
    chartTop.options.scales.y2.display = expert;
    chartTop.update('none');
  }
  $('sim-view')?.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (b) setView(b.dataset.view);
  });
  setView('simple');

  // Hikâye modunun kullandığı kontrol arayüzü
  const api = {
    get sim() { return sim; },
    state, twin,
    seek, playUntil, pause, play,
    cancelPlay() { finishStop(false); pause(); },
    setScenario(s) {
      if (state.jury) { state.jury = false; state.revealed = false; $('sim-shell').classList.remove('jury'); $('sim-jury-banner').hidden = true; }
      Object.assign(state, { extraEvents: [], leakEnd: null, leakSpot: null }, s);
      hidePop();
      syncControls();
      rebuild(0);
    },
    setGraywater,
    setStoryMode(on) { storyMode = !!on; $('sim-shell').classList.toggle('story', storyMode); if (!storyMode) qsApply(true); },
    manualUse, placeLeak, repairLeak, togglePressure, setTool, nudgeTool, showPop, hidePop, setSpeed,
    pick: onPick,
    onAction(fn) { actionFns.add(fn); return () => actionFns.delete(fn); },
    startJury,
    leakMonthlyCost() {
      if (!sim.leakInfo) return 0;
      const baseDaily = sim.day.base.reduce((a, v) => a + v, 0);
      let leakDaily = 0;
      for (let i = 0; i < MIN_PER_DAY; i++) leakDaily += leakFlowAt(sim.leakInfo.lpm, setPressureAt(i, state.pressureMgmt));
      return { tl: monthlyBill(baseDaily + leakDaily) - monthlyBill(baseDaily), m3: leakDaily * 30 / 1000, liters: leakDaily };
    },
  };

  const story = twin ? initStory(api) : null;
  twinReady = !!twin;

  // Bölüm ilk kez görününce günü oynat. Görevli tur kendiliğinden açılmaz (görünüm
  // aniden değişmesin); kullanıcı "Görevli turu başlat" ile kendisi açar.
  const io = new IntersectionObserver((entries) => {
    if (!entries.some(en => en.isIntersecting)) return;
    io.disconnect();
    if (state.playing || sim.t !== 0 || state.jury || story?.active) return;
    // 10:00'dan, canlı hızda: sabah koşturması bitmiş, ev sakin ve aydınlık
    seek(10 * 60);
    setSpeed(1);
    play();
    qsStart();
  }, { threshold: 0.35 });
  io.observe(twin ? $('sim-twin') : canvasTop);
}
