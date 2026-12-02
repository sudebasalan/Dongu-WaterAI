/**
 * DÖNGÜ — Görevli hikâye modu
 * Projeyi baştan sona anlatır ama kullanıcıyı izleyici olarak bırakmaz: her bölümde
 * 3D evde yapılacak bir görev verir (duşu aç, kaçak koy, onar, Wilo pompasını aç…).
 * Görev yapılana kadar ev "canlı" hızda yaşamaya devam eder. Sunumda "Benim yerime yap"
 * düğmesi görevi otomatik yapar.
 * Sorun → Ölç → Gece → Tanı → Uyar → Kazanç → Arıt → Şehir → Kapanış.
 */
import { WATER_DATA } from '../data/config.js';
import { fmtTime, FIXTURES, LEAKS, MIN_PER_DAY } from '../sim/engine.js';

const nf = (v, d = 0) => Number(v).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Başlangıç senaryosu: 3 kişilik ev, gece kalkan bir sakin. Kaçak ve Wilo
// basınç yönetimi kapalı: onları kullanıcı kendi elleriyle açacak.
const SCENARIO = { seed: 42, nightPerson: true, leakLevel: 0, leakStart: 540, pressureMgmt: false, graywater: false };
const LEAK_KEY = { 1: 'toilet', 2: 'kitchen', 3: 'pipe' };

function chapters(api) {
  const S = () => api.sim;
  const sm = () => api.sim.summary();
  const cur = () => Math.max(0, S().t - 1);
  const returned = () => S().consumed * 0.9 * (WATER_DATA.cityReusePct / 100);
  const pc = WATER_DATA.perCapitaM3;
  const used = (A, fx) => A.some(a => a.type === 'use' && (!fx || a.fixture === fx));

  // Kullanıcının açtığı muslukları YZ nasıl tanıdı?
  const userResults = (from, to) => S().day.events.filter(e => e.manual && e.start >= from && e.start < to).map(e => {
    // Olaya en yakın başlayan tanınmış kullanım (segmentleyici başlangıcı birkaç dk kaydırabilir)
    let seg = null, best = 5;
    for (const s of S().segments) {
      if (s.continuous || !s.pred) continue;
      const d = Math.abs(s.start - e.start);
      if (d < best || (s.start <= e.start && s.end >= e.start)) { best = d; seg = s; }
    }
    const fx = FIXTURES[e.type];
    if (!seg) return `${fx.icon} ${fx.label} → <i>imza okunuyor…</i>`;
    const ok = seg.pred === e.type;
    return `${fx.icon} ${fx.label} → YZ: <b>${FIXTURES[seg.pred].label}</b> %${Math.round(seg.confidence * 100)} ${ok ? '<span class="st-good">✓</span>' : '<span class="st-bad">✗ (iki musluk üst üste açılınca imza karışır)</span>'}`;
  });

  return [
    {
      key: 'Sorun', shot: 'overview', from: 0, to: 30, speed: 12, hold: 8,
      title: 'Su azalıyor, kayıp ise görünmüyor',
      text: () => `Türkiye'de kişi başı su <b>${nf(pc[0].value)} m³</b>'ten (2000) <b>${nf(pc[1].value)} m³</b>'e (2024) düştü; 2050'de <b>${nf(pc[2].value)} m³</b> bekleniyor. Şebekeye verilen suyun <b>%${WATER_DATA.turkeyNetworkLossPct}</b>'si yolda kayboluyor; evlerdeki gizli kaçakları ise ay sonundaki faturaya kadar kimse görmüyor.<br><span class="st-lead">Bu evde DÖNGÜ kurulu. Sadece izlemeyeceksin: evi sen kullanacaksın.</span>`,
    },
    {
      key: 'Ölç', shot: 'sensor', from: 30, hold: 7,
      title: '1 · Ölç: Tek sensör, tüm ev',
      tasks: [
        { text: '📟 Sayacın yanındaki <b>DÖNGÜ sensörüne</b> tıkla', beacons: ['sensor'], cap: 60,
          done: (A) => A.some(a => a.type === 'sensor'), auto: () => api.pick('sensor') },
        { text: '🚿 Banyoya geçtik. <b>Duşa tıkla</b> ve suyu aç', shot: 'bathroom', tool: 'use', beacons: ['shower'], cap: 80,
          done: (A) => used(A, 'shower'), auto: () => api.manualUse('shower'), then: { minutes: 9, speed: 2 } },
      ],
      text: (A) => {
        const e = used(A, 'shower') && S().day.events.find(x => x.manual && x.type === 'shower');
        if (!e) return `Evin su girişine, sayacın yanına küçük bir <b>ESP32 akış ve basınç sensörü</b> takılıyor. Boru kesilmiyor, her musluğa ayrı cihaz gerekmiyor. Sensör <b>saniyede 1 ölçüm</b> alıyor.<br><span class="st-live">Şu an: ${nf(S().flow[cur()], 2)} L/dk · ${nf(S().pressure[cur()] || 3, 2)} bar</span>`;
        let pMin = 3;
        for (let m = Math.floor(e.start); m < Math.min(S().t, e.start + e.dur); m++) pMin = Math.min(pMin, S().pressure[m]);
        return `Duşu açtın: sensör anında <b>${nf(e.rate, 1)} L/dk</b> gördü, basınç <b>${nf(pMin, 2)} bar</b>'a indi. Boru kesilmedi, duşa ayrı cihaz takılmadı: <b>tek sensör tüm evi</b> duyuyor.<br><span class="st-live">Şu an: ${nf(S().flow[cur()], 2)} L/dk · ${nf(S().pressure[cur()] || 3, 2)} bar</span>`;
      },
    },
    {
      key: 'Gece', shot: 'night', from: 120, to: 300, speed: 48, hold: 8,
      title: '2 · Gece: Doğru alarm, sessiz gece',
      tasks: [
        { text: '🌙 Saat 02:00. Bir sakin uyandı: <b>klozete tıkla</b>', tool: 'use', beacons: ['toilet'], cap: 170,
          done: (A) => used(A, 'toilet'), auto: () => api.manualUse('toilet'), then: { minutes: 12, speed: 4 } },
        { text: '⚙️ Şimdi <b>Wilo pompasına</b> tıkla: gece basıncını düşür', shot: 'overview', beacons: ['pump'], cap: 200,
          done: () => api.state.pressureMgmt, auto: () => api.togglePressure(true) },
      ],
      text: (A) => {
        const nr = S().methods.night.alarms[0];
        if (!used(A, 'toilet') && !nr) return 'Gece. Herkes uyuyor, sayaç sıfırda. Klasik <b>"gece sıfır" kuralı</b> 02:00–05:00 arasında <i>herhangi</i> bir akış görürse alarm verir. Bakalım ne olacak…';
        const a = `Klasik <b>gece kuralı</b>: ${nr ? `<span class="st-bad">🔔 ${fmtTime(nr.t)}'de yanlış alarm verdi</span>, oysa sadece biri tuvalete kalkmıştı.` : '<i>izliyor…</i>'} <b>DÖNGÜ</b> bu evin gece rutinini 7 günde öğrendiği için <span class="st-good">sessiz kaldı</span>.`;
        if (!api.state.pressureMgmt) return a;
        return `${a}<br>⚙️ <b>Wilo basınç yönetimi açıldı:</b> gece basıncı 3'ten <b>2 bara</b> indi. Borular daha az zorlanıyor, olası bir kaçak <b>%33 daha yavaş</b> akıyor.`;
      },
    },
    {
      key: 'Tanı', shot: 'bathroom', from: 330, to: 525, speed: 30, hold: 8,
      title: '3 · Tanı: Her musluğun bir imzası var',
      tasks: [
        { text: '🖐 Evde <b>3 farklı</b> şeyi kullan: duş, lavabo, klozet, çamaşır makinesi ya da mutfak (birer birer)', tool: 'use', shot: 'night',
          beacons: ['sink', 'washer', 'kitchen'], cap: 420,
          count: (A) => new Set(A.filter(a => a.type === 'use').map(a => a.fixture)).size, need: 3,
          done: (A) => new Set(A.filter(a => a.type === 'use').map(a => a.fixture)).size >= 3,
          auto: async (A) => {
            const have = new Set(A.filter(a => a.type === 'use').map(a => a.fixture));
            for (const fx of ['sink', 'kitchen', 'washer', 'toilet']) {
              if (have.size >= 3) break;
              if (have.has(fx)) continue;
              api.manualUse(fx); have.add(fx);
              const t = S().t + 4;
              while (S().t < t && api.state.playing) await sleep(120);
            }
          },
          then: { minutes: 7, speed: 2 } },
      ],
      text: () => {
        const r = userResults(330, 525);
        const s = sm();
        const head = 'Yapay zekâ her kullanımı <b>debisinden, süresinden ve vananın kapanırken borularda yarattığı basınç dalgasından</b> tanıyor (HydroSense yaklaşımı).';
        if (!r.length) return `${head}<br>Sen bir şey aç, YZ hangisi olduğunu tahmin etsin.`;
        return `${head}<br>${r.join('<br>')}${S().t > 440 ? `<br><span class="st-live">Sabah koşturması: bugün ${s.nEvents} kullanım tanındı · doğruluk %${s.accuracy == null ? '—' : Math.round(s.accuracy * 100)}</span>` : ''}`;
      },
    },
    {
      key: 'Uyar', shot: 'toilet', from: 525, hold: 9,
      title: '4 · Uyar: Gizli kaçağı sen koy, DÖNGÜ bulsun',
      tasks: [
        { text: '💧 <b>Kaçak koy</b> aracı seçildi. <b>Klozet rezervuarına</b> tıkla', tool: 'leak', beacons: ['toilet'], cap: 570,
          done: (A) => A.some(a => a.type === 'leak'), auto: () => api.placeLeak(1),
          then: { until: () => S().methods.dongu.first != null, speed: 7, max: 180 } },
        { text: '📱 Telefona bildirim geldi! <b>🔧 Onar</b> aracıyla kaçağın olduğu yere tıkla', tool: 'repair',
          beacons: () => [LEAK_KEY[api.state.leakLevel] || 'toilet'], cap: () => S().t + 60,
          done: (A) => A.some(a => a.type === 'repair'), auto: () => api.repairLeak(), then: { minutes: 20, speed: 5 } },
      ],
      text: () => {
        const s = S(), dg = s.methods.dongu.first;
        if (!s.leakInfo) return 'Şimdi gerçek bir sorun yaratalım. Klozet rezervuarındaki bir conta sızdırırsa dakikada yalnızca <b>0,08 litre</b> akar: kimse duymaz, görmez… ama günde <b>115 litre</b>.';
        const st = s.opts.leakStart;
        if (s.repaired) return `<span class="st-good">🔧 Kaçağı onardın.</span> Taban debi yeniden <b>${nf(s.floor[cur()], 3)} L/dk</b>. Toplam kayıp yalnızca <b>~${nf(s.leakLost)} L</b>.${dg != null ? ` DÖNGÜ ${dg - st} dakikada haber vermişti.` : ''}<br><b>Sabit eşik</b> bu kaçağı hiç görmedi: onun 0,5 L/dk eşiğinin çok altında.`;
        if (dg == null) return `Kaçak başladı. Musluklar kapalıyken bile sayaç <b>sıfıra inemiyor</b> (${nf(s.leak[cur()], 2)} L/dk). DÖNGÜ son 30 dakikanın <b>en düşük debisini</b> (taban debi) izliyor: <span class="st-bad">${nf(s.floor[cur()], 3)} L/dk</span>. Bu, öğrendiği <b>0,02 L/dk</b> eşiğini geçip orada kalırsa alarm verecek… <span class="st-live">${Math.max(0, s.t - st)} dk</span>`;
        return `<span class="st-good">🔔 DÖNGÜ kaçağı ${dg - st} dakikada yakaladı</span> ve telefona bildirim gönderdi: <i>"${s.floor[cur()] < 0.15 ? 'Klozet rezervuarını kontrol edin.' : 'Musluk ve boruları kontrol edin.'}"</i>`;
      },
    },
    {
      key: 'Kazanç', shot: 'overview', from: 600, to: 1080, speed: 72, hold: 10,
      title: '5 · Kazanç: Faturada, şebekede, doğada',
      text: () => {
        const s = sm(), c = api.leakMonthlyCost();
        const L = S().leakInfo || LEAKS[1];
        const m3 = c ? c.m3 : L.litersDay * 30 / 1000;
        const lost = S().leakInfo ? `DÖNGÜ ile toplam kayıp yalnızca <span class="st-good">~${nf(S().leakLost)} L</span>.` : '';
        return `Fark edilmeseydi bu kaçak ayda <b>${nf(m3, 1)} m³</b> su${c ? ` ve faturaya <b>+${nf(c.tl)} TL/ay</b>` : ''} demekti. ${lost}<br><span class="st-live">🔔 Sabit eşik: görmedi · 🌙 Gece kuralı: ertesi geceyi beklerdi (~17 saat) · 💧 DÖNGÜ: ${s.dongu.delay != null ? `${s.dongu.delay} dk, ${s.dongu.falseCount} yanlış alarm` : '—'}</span>`;
      },
    },
    {
      key: 'Arıt', shot: 'drain', from: 1080, to: 1300, speed: 36, hold: 8,
      title: '6 · Arıt ve geri kazan: Su kaybolmaz, döner',
      tasks: [
        { text: '🔄 Evden çıkan <b>atık su hattına</b> tıkla: ilçe arıtma döngüsünü aç', beacons: ['drain'], cap: 1110,
          done: () => api.state.graywater, auto: () => api.setGraywater(true) },
      ],
      text: () => api.state.graywater
        ? `Atık su artık <b>ilçe arıtma tesisine</b> akıyor. Arıtılan suyun bir kısmı <b>park sulamada, sokak temizliğinde ve sanayide</b> yeniden kullanılıyor (2030 hedefi %${WATER_DATA.cityReusePct}).<br><span class="st-live">Bu ev bugün ~${nf(returned())} L suyu şehre geri kazandırdı.</span> Su İzim bunu <b>"Döngü Oranı"</b> olarak gösteriyor.`
        : 'Kullandığımız su lavabodan akıp gidince kaybolmuş mu oluyor? Hayır: doğru yönetilirse <b>geri döner</b>.',
    },
    {
      key: 'Şehir', shot: 'city', from: 1300, to: 1380, speed: 14, hold: 10, gw: true, city: true,
      title: '7 · Şehir: Binlerce ev, tek bir resim',
      tasks: [
        { text: '🔴 Haritadaki <b>kırmızı</b> şebeke kaybı işaretine tıkla', beacons: ['cityLeak'], cap: 1330,
          done: (A) => A.some(a => a.type === 'city' && a.key === 'cityLeak'), auto: () => api.pick('cityLeak') },
      ],
      text: () => `Evlerden gelen <b>anonim</b> veri birleşince belediye iki şey kazanıyor:<br>① <b>İlçe ana sayacı − bina sensörlerinin toplamı</b> = sokaktaki şebeke kaybı. %${WATER_DATA.turkeyNetworkLossPct}'lik kayıp artık yerinde görülüyor.<br>② <b>Saatlik su talebi önceden tahmin ediliyor</b>; Wilo pompaları ve arıtma kademeleri bu yüke göre çalışıyor.`,
    },
    {
      key: 'Kapanış', shot: 'overview', from: 1380, to: 1440, speed: 24, hold: 0, gw: true, final: true,
      title: 'DÖNGÜ: Ölç · Tanı · Uyar · Arıt',
      text: () => {
        const s = sm(), S0 = S();
        const leak = S0.leakInfo ? `gizli kaçak <b>${s.dongu.delay ?? '—'} dakikada</b> yakalandı${S0.repaired ? ' ve <b>sen onardın</b>' : ''} (kayıp ~${nf(S0.leakLost)} L) · ` : '';
        return `Bugün bu evde: <b>${s.nEvents} kullanım</b> %${s.accuracy == null ? '—' : Math.round(s.accuracy * 100)} doğrulukla tanındı · ${leak}DÖNGÜ <b>${s.dongu.falseCount} yanlış alarm</b> verdi · <b>~${nf(returned())} L</b> su şehre döndü.<br><span class="st-lead">Şimdi ev tamamen senin: laboratuvarda istediğini dene.</span>`;
      },
    },
  ];
}

export function initStory(api) {
  const twinWrap = document.getElementById('sim-twin');
  const overlay = document.getElementById('sim-twin-overlay');
  const CH = chapters(api);

  // Başlat düğmesi
  const cta = document.createElement('button');
  cta.className = 'story-cta';
  cta.innerHTML = '🎬 Görevli turu başlat';
  overlay.appendChild(cta);

  // Altyazı kartı
  const card = document.createElement('div');
  card.className = 'story-card';
  card.hidden = true;
  card.setAttribute('role', 'region');
  card.setAttribute('aria-label', 'Proje anlatımı');
  card.innerHTML = `
    <div class="st-top">
      <span class="st-step"></span>
      <div class="st-dots"></div>
    </div>
    <h3 class="st-title"></h3>
    <p class="st-text" aria-live="polite"></p>
    <div class="st-task" hidden><span class="st-task-text"></span><span class="st-count"></span><button class="st-auto" data-act="auto">Benim yerime yap</button></div>
    <div class="st-final" hidden>
      <button class="btn btn-primary sim-small" data-act="lab">🧪 Laboratuvar: serbest dene</button>
      <button class="btn btn-outline sim-small" data-act="jury">🎲 Jüri modu</button>
      <button class="btn btn-outline sim-small" data-act="restart">🔁 Baştan</button>
    </div>
    <div class="st-nav">
      <button data-act="prev" aria-label="Önceki bölüm">◀</button>
      <button data-act="pause" aria-label="Duraklat">❚❚</button>
      <button data-act="next" class="st-next">İleri ▶</button>
      <button data-act="exit" class="st-exit">Serbest mod ✕</button>
    </div>
    <div class="st-bar"><i></i></div>`;
  overlay.appendChild(card);

  const $c = (sel) => card.querySelector(sel);
  const dots = $c('.st-dots');
  dots.innerHTML = CH.map((c, i) => `<button data-i="${i}" title="${c.key}" aria-label="${c.key}"></button>`).join('');

  let idx = -1, token = 0, active = false, paused = false, holdLeft = 0, holdTotal = 1;
  let ticker = null;
  let acts = [], chStart = 0;           // kullanıcı eylemleri; bu bölümün başladığı indeks
  let task = null, taskStart = 0, taskDone = false, autoReq = false;

  api.onAction((a) => { if (active) acts.push(a); });
  const chActs = () => acts.slice(chStart);
  const taskActs = () => acts.slice(taskStart);
  const val = (v) => (typeof v === 'function' ? v() : v);

  function render() {
    const c = CH[idx];
    $c('.st-step').textContent = `${idx + 1}/${CH.length} · ${c.key}`;
    $c('.st-title').textContent = c.title;
    const html = c.text(chActs());
    const p = $c('.st-text');
    if (p._last !== html) { p.innerHTML = html; p._last = html; }
    dots.querySelectorAll('button').forEach((b, i) => { b.classList.toggle('on', i === idx); b.classList.toggle('done', i < idx); });
    $c('.st-final').hidden = !c.final;
    $c('[data-act="next"]').hidden = !!c.final;
    $c('[data-act="pause"]').textContent = paused ? '▶' : '❚❚';
    $c('[data-act="pause"]').setAttribute('aria-label', paused ? 'Devam et' : 'Duraklat');

    // Görev kutusu
    const box = $c('.st-task');
    box.hidden = !task;
    if (task) {
      box.classList.toggle('done', taskDone);
      const tt = taskDone ? `✓ ${task.text.replace(/<[^>]+>/g, '')}` : task.text;
      const te = $c('.st-task-text');
      if (te._last !== tt) { te.innerHTML = tt; te._last = tt; }
      $c('.st-count').textContent = task.need && !taskDone ? `${Math.min(task.need, task.count(taskActs()))}/${task.need}` : '';
      $c('.st-auto').hidden = taskDone;
    }

    // Bölüm ilerlemesi
    const sim = api.sim;
    const span = c.to ? Math.max(1, c.to - c.from) : 1;
    const playFrac = c.to ? Math.min(1, Math.max(0, (sim.t - c.from) / span)) : (task ? 0.3 : 1);
    const frac = c.hold ? playFrac * 0.5 + (1 - holdLeft / holdTotal) * 0.5 : playFrac;
    $c('.st-bar i').style.width = `${Math.round(frac * 100)}%`;
  }

  function clearTask() {
    task = null; taskDone = false; autoReq = false;
    api.twin?.setBeacons([]);
    api.nudgeTool(null);
  }

  /** Koşul sağlanana kadar (veya en fazla max dakika) oynat */
  async function playWhileNot(cond, speed, max, my) {
    const end = Math.min(MIN_PER_DAY, api.sim.t + max);
    const p = api.playUntil(end, speed);
    while (!cond()) {
      if (my !== token) return;
      if (api.sim.t >= end) break;
      await sleep(100);
    }
    if (my === token && api.state.playing) api.cancelPlay();
    await p;
  }

  async function runTask(t, my, c) {
    task = t; taskDone = false; autoReq = false;
    taskStart = acts.length;
    if (t.shot) api.twin?.focus(t.shot);
    if (t.tool) { api.setTool(t.tool); }
    api.twin?.setBeacons(val(t.beacons) || []);
    render();
    // Görev beklenirken ev canlı hızda yaşamaya devam eder
    const cap = val(t.cap) ?? c.to ?? api.sim.t + 60;
    if (!paused && api.sim.t < cap) api.playUntil(cap, 1);
    while (!t.done(taskActs())) {
      await sleep(150);
      if (my !== token) return false;
      if (autoReq) { autoReq = false; await t.auto(taskActs()); }
      // İşaret hedefi değişebilir (ör. kaçağın yeri)
      if (typeof t.beacons === 'function') api.twin?.setBeacons(t.beacons());
    }
    taskDone = true;
    api.twin?.setBeacons([]);
    api.nudgeTool(null);
    render();
    if (t.then) {
      if (t.then.until) await playWhileNot(t.then.until, t.then.speed, t.then.max, my);
      else await api.playUntil(Math.min(MIN_PER_DAY, api.sim.t + t.then.minutes), t.then.speed);
    } else {
      api.cancelPlay();
      await sleep(900);
    }
    return my === token;
  }

  async function go(i) {
    if (!active || i < 0 || i >= CH.length) return;
    const my = ++token;
    const forward = i === idx + 1;
    idx = i; paused = false;
    clearTask();
    const c = CH[i];
    holdTotal = Math.max(1, c.hold * 1000); holdLeft = holdTotal;
    api.twin?.focus(c.shot);
    api.twin?.setCity(!!c.city);
    api.cancelPlay();
    api.hidePop();
    if (forward && i > 0) {
      api.seek(Math.max(c.from, api.sim.t));
    } else {
      // Geri dönüş / atlama: senaryoyu bu bölüme uygun hâle getir
      api.setScenario({ ...SCENARIO, pressureMgmt: i > 2 });
      api.seek(c.from);
    }
    if (c.gw !== undefined || !c.tasks) api.setGraywater(!!c.gw);
    else if (i < 6) api.setGraywater(false);
    chStart = acts.length;
    api.setTool('use');
    render();

    for (const t of c.tasks || []) {
      const ok = await runTask(t, my, c);
      if (!ok || my !== token) return;
    }
    task = null; render();
    if (c.to && api.sim.t < c.to) {
      await api.playUntil(c.to, c.speed);
      if (my !== token) return;
    }
    if (c.final) { render(); return; }
    // Okuma süresi (duraklatılabilir)
    while (holdLeft > 0) {
      await sleep(100);
      if (my !== token) return;
      if (!paused) holdLeft -= 100;
    }
    if (my === token) go(i + 1);
  }

  function start(i = 0) {
    active = true;
    idx = -1; acts = [];
    api.setStoryMode(true);
    cta.hidden = true;
    card.hidden = false;
    api.setScenario({ ...SCENARIO });
    clearInterval(ticker);
    ticker = setInterval(() => active && render(), 250);
    go(i);
  }

  function exit() {
    active = false; token++;
    clearInterval(ticker);
    clearTask();
    api.cancelPlay();
    api.setStoryMode(false);
    api.twin?.focus('overview');
    api.twin?.setCity(false);
    card.hidden = true;
    cta.hidden = false;
  }

  function lab() {
    exit();
    api.setScenario({ ...SCENARIO, seed: 7, nightPerson: false, pressureMgmt: true });
    api.setTool('use');
    api.seek(7 * 60);
    api.setSpeed(1);
    api.play();
    api.showPop('<strong>🧪 Laboratuvar</strong>Ev tamamen senin. Sağdaki araçlarla <b>🖐 musluk aç</b>, <b>💧 kaçak koy</b>, <b>🔧 onar</b>; pompaya ve atık su hattına tıkla. Üstteki şeritten hızı ve senaryoyu değiştir.', 10000);
  }

  function togglePause() {
    const c = CH[idx];
    paused = !paused;
    if (paused) api.pause();
    else if (!c.to || api.sim.t < c.to) api.play();
    render();
  }

  cta.addEventListener('click', () => {
    twinWrap.scrollIntoView({ behavior: 'smooth', block: 'center' });
    start(0);
  });
  card.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.i != null) { go(+b.dataset.i); return; }
    switch (b.dataset.act) {
      case 'next': go(idx + 1); break;
      case 'prev': go(Math.max(0, idx - 1)); break;
      case 'pause': togglePause(); break;
      case 'auto': autoReq = true; break;
      case 'exit': exit(); break;
      case 'restart': start(0); break;
      case 'lab': lab(); break;
      case 'jury': exit(); api.startJury(); break;
    }
  });
  // Klavye: ← → boşluk (hikâye açıkken ve ikiz görünürken)
  window.addEventListener('keydown', (e) => {
    if (!active || /input|textarea|select/i.test(e.target.tagName)) return;
    // Sunum modu (F) açıkken oklar slayt değiştirir; çakışmasın
    const hud = document.getElementById('presentation-hud');
    if (hud && hud.style.display === 'flex') return;
    const r = twinWrap.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(Math.min(CH.length - 1, idx + 1)); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(Math.max(0, idx - 1)); }
    else if (e.key === ' ') { e.preventDefault(); togglePause(); }
  });

  return { start, exit, get active() { return active; } };
}
