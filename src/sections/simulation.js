/**
 * DÖNGÜ — Canlı 24 saat simülasyonu
 * Bir hanenin gününü dakika dakika oynatır. Üç kaçak tespit yöntemi (Sabit eşik,
 * Gece sıfır kuralı, DÖNGÜ öğrenen model) aynı veri üzerinde canlı yarışır.
 * Sentetik veri: tüm rakamlar simülasyon ve analiz amaçlıdır.
 */
import { Chart } from 'chart.js/auto';
import { TARIFF, WATER_DATA } from '../data/config.js';
import { Simulator, FIXED_THRESHOLD, NIGHT_RULE } from '../sim/model.js';
import { MIN_PER_DAY, FIXTURES, PRESSURE, setPressureAt, leakFlowAt, fmtTime } from '../sim/engine.js';
import { HouseTwin } from '../three/house.js';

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
    seed: 42, leakLevel: 0, leakStart: 540,
    nightPerson: false, pressureMgmt: false, graywater: false,
    playing: false, speed: 24, pos: 0,
    jury: false, revealed: false,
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
        { label: 'Debi (L/dk)', data: flowPts, borderColor: COLORS.flow, backgroundColor: 'rgba(15,163,177,0.18)', borderWidth: 1.4, fill: 'origin', yAxisID: 'y' },
        { label: 'Kaçak katkısı (L/dk)', data: leakPts, borderColor: COLORS.leak, backgroundColor: 'rgba(209,73,91,0.35)', borderWidth: 1.6, fill: 'origin', yAxisID: 'y' },
        { label: 'Basınç (bar)', data: presPts, borderColor: 'rgba(168,192,207,0.6)', borderWidth: 1, borderDash: [3, 3], fill: false, yAxisID: 'y2' },
      ],
    },
    options: {
      ...baseOpts,
      plugins: {
        legend: { labels: { color: COLORS.tick, boxWidth: 12, font: { size: 11 } } },
        tooltip: { ...tooltip, filter: (c) => c.raw.y != null, callbacks: { ...tooltip.callbacks, label: (c) => `${c.dataset.label}: ${nf(c.raw.y, 2)}` } },
        simOverlay: { top: true },
      },
      scales: {
        x: xScale,
        y: { min: 0, suggestedMax: 14, grid: { color: COLORS.grid }, ticks: { color: COLORS.tick, font: { size: 10.5 } }, title: { display: true, text: 'Debi (L/dk)', color: '#6B8A9A' } },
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
    if (sim.leakInfo && !juryHidden) {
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
    state.pos = Math.min(MIN_PER_DAY, state.pos + dt * state.speed);
    const before = sim.log.length;
    sim.runTo(Math.floor(state.pos));
    for (let i = before; i < sim.log.length; i++) {
      const e = sim.log[i];
      if (e.kind === 'alarm' && e.method === 'dongu') toast(e);
    }
    if (sim.done) {
      state.playing = false;
      if (state.jury) reveal();
      renderAll(true);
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

  // ── Jüri modu ────────────────────────────────────────────────────────────
  function startJury() {
    const r = Math.random();
    state.jury = true; state.revealed = false;
    state.seed = 1000 + Math.floor(Math.random() * 9000);
    state.leakLevel = r < 0.15 ? 0 : r < 0.55 ? 1 : r < 0.85 ? 2 : 3;
    state.leakStart = 360 + Math.floor(Math.random() * 840);
    state.nightPerson = Math.random() < 0.5;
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
    state.seed += 1; rebuild(0); play();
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
    state.leakLevel = +b.dataset.leak; syncControls(); rebuild();
  });
  $('sim-leakstart').addEventListener('input', (e) => {
    state.leakStart = +e.target.value; syncControls(); rebuild();
  });
  $('night-person').addEventListener('change', (e) => { state.nightPerson = e.target.checked; rebuild(); });
  $('sim-pressure').addEventListener('change', (e) => { state.pressureMgmt = e.target.checked; rebuild(); });
  $('graywater-toggle').addEventListener('change', (e) => { state.graywater = e.target.checked; renderAll(true); });
  $('sim-leaknow').addEventListener('click', () => {
    if (state.jury) return;
    if (!state.leakLevel) state.leakLevel = 1;
    state.leakStart = Math.min(sim.t, MIN_PER_DAY - 1);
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
  const twinWrap = $('sim-twin');
  if (twinWrap) {
    if (HouseTwin.supported()) {
      try {
        const twin = new HouseTwin($('sim-twin-canvas'), $('sim-twin-overlay'));
        twin.init();
        twin.attach(() => ({ sim, state }));
      } catch (err) {
        console.warn('3D dijital ikiz başlatılamadı:', err);
        twinWrap.hidden = true;
      }
    } else {
      twinWrap.hidden = true;
    }
  }

  // Bölüm ilk kez görününce kendiliğinden oynat
  const io = new IntersectionObserver((entries) => {
    if (entries.some(en => en.isIntersecting) && !state.playing && sim.t === 0) play();
    if (entries.some(en => en.isIntersecting)) io.disconnect();
  }, { threshold: 0.35 });
  io.observe(canvasTop);
}
