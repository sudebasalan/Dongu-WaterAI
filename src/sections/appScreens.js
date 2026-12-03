/**
 * DÖNGÜ — 3D bölümünde telefonun içine girince görünen Su İzim ekranları
 * (Evim, Analiz, Rapor, Döngü). Rakamlar örnek bir hane içindir ve birbirinden hesaplanır.
 */
import { TARIFF, WATER_DATA } from '../data/config.js';

const nf = (v, d = 0) => Number(v).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
const costOf = (m3) => m3 * TARIFF.pricePerM3_TL * (1 + TARIFF.sewerageMultiplier);

// ── Örnek hane: 3 kişi ─────────────────────────────────────────────────────
const TARGET = WATER_DATA.nationalDailyTargetLiters;
const USES = [
  { icon: '🚿', name: 'Duş', pct: 42, color: '#3DC8D6' },
  { icon: '🚽', name: 'Tuvalet', pct: 28, color: '#4fe0a0' },
  { icon: '🍽️', name: 'Mutfak', pct: 18, color: '#EDAE49' },
  { icon: '🧺', name: 'Çamaşır', pct: 12, color: '#BB8FCE' },
];
const HOME = { people: 3, perPerson: 110 };
HOME.day = HOME.people * HOME.perPerson;                       // 330 L
HOME.monthM3 = HOME.day * 30 / 1000;                           // 9,9 m³
HOME.bill = TARIFF.fixedMonthlyFee_TL + costOf(HOME.monthM3);
HOME.reuseDay = HOME.day * 0.9 * WATER_DATA.cityReusePct / 100;
HOME.reuseMonth = HOME.reuseDay * 30;
const LEAK = { lpm: 0.08, foundMin: 43 };
LEAK.monthTL = costOf(LEAK.lpm * 1440 * 30 / 1000);
const HOURS = [0, 0, 0, 0, 0, 0, 22, 58, 24, 6, 5, 8, 14, 7, 6, 8, 10, 22, 36, 28, 22, 54, 0, 0];
const WEEK = [['Pzt', 118], ['Sal', 124], ['Çar', 112], ['Per', 109], ['Cum', 131], ['Cmt', 115], ['Bug', HOME.perPerson]];

export const APP_SUMMARY = { ...HOME, leakMonthTL: LEAK.monthTL };

const ring = (pct, color, big, small) => `
  <div class="sa-ring">
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="60" cy="60" r="50" class="bg"/>
      <circle cx="60" cy="60" r="50" class="fg" pathLength="100" style="stroke:${color}; --p:${pct}"/>
    </svg>
    <div><b>${big}</b><small>${small}</small></div>
  </div>`;

const PAGES = [
  {
    key: 'evim', icon: '🏠', tab: 'Evim', title: 'Merhaba Ayşe 👋',
    html: () => `
      <div class="sa-card ok"><span class="sa-dot"></span><div><b>Evde kaçak yok</b><small>Musluklar kapalı · akış 0,00 L/dk · sensör bağlı</small></div></div>
      <div class="sa-card sa-today">
        ${ring(Math.round(HOME.perPerson / TARGET * 100), '#3DC8D6', HOME.perPerson, 'L / kişi')}
        <div><small>Bugün</small><b class="sa-big">${nf(HOME.day)} L</b><span class="sa-good">✓ ${TARGET} L hedefinin altında</span></div>
      </div>
      <h5>Ev halkı</h5>
      <div class="sa-card sa-people">
        <div><i style="background:#ffd166">A</i><span><b>Ayşe</b><small>Gündüz işte</small></span><em>06:40</em></div>
        <div><i style="background:#8fd6ff">M</i><span><b>Murat</b><small>Gece vardiyası</small></span><em>15:00</em></div>
        <div><i style="background:#ffb3c1">E</i><span><b>Ece</b><small>Okulda</small></span><em>07:10</em></div>
      </div>
      <div class="sa-card sa-row"><span>🗓️</span><div><b>Hafta sonu 2 misafir</b><small>Takvime eklendi, artış normal sayılır</small></div></div>`,
  },
  {
    key: 'analiz', icon: '📊', tab: 'Analiz', title: 'Su nereye gitti?',
    html: () => `
      <div class="sa-card">
        <div class="sa-head"><b>Bugün saat saat</b><small>En yoğun: 07:00</small></div>
        <div class="sa-hours">${HOURS.map(h => `<i class="${h === Math.max(...HOURS) ? 'top' : ''}" style="--h:${Math.max(2, h / Math.max(...HOURS) * 100)}%"></i>`).join('')}</div>
        <div class="sa-axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
      </div>
      <div class="sa-card">
        <div class="sa-head"><b>Yapay zekâ ayrımı</b><small>tek sensörden</small></div>
        ${USES.map(u => `<div class="sa-use"><span>${u.icon} ${u.name}</span><div><i style="--w:${u.pct / 42 * 100}%; background:${u.color}"></i></div><b>${nf(HOME.day * u.pct / 100)} L</b></div>`).join('')}
      </div>
      <h5>Son tanınanlar</h5>
      <div class="sa-card sa-feed">
        <div><time>21:14</time><b>🚿 Duş</b><small>9 L/dk · 6 dk</small></div>
        <div><time>20:52</time><b>🚽 Tuvalet</b><small>6,5 L/dk · 55 sn</small></div>
      </div>`,
  },
  {
    key: 'rapor', icon: '🧾', tab: 'Rapor', title: 'Aylık raporun',
    html: () => `
      <div class="sa-two">
        <div class="sa-card"><small>Ay sonu tahmini</small><b class="sa-big">${nf(HOME.monthM3, 1)} m³</b></div>
        <div class="sa-card"><small>Tahmini fatura</small><b class="sa-big">~${nf(HOME.bill)} TL</b></div>
      </div>
      <div class="sa-card">
        <div class="sa-head"><b>Bu hafta</b><small>L / kişi · çizgi: ${TARGET} L hedef</small></div>
        <div class="sa-week" style="--t:${TARGET / 140 * 100}%">${WEEK.map(([d, v]) => `<div><i class="${v > TARGET ? 'over' : ''}" style="--h:${v / 140 * 100}%"></i></div>`).join('')}</div>
        <div class="sa-days">${WEEK.map(([d]) => `<span>${d}</span>`).join('')}</div>
      </div>
      <h5>Kaçak günlüğü</h5>
      <div class="sa-card sa-leak"><div class="sa-head"><b>🔧 Klozet sızıntısı</b><span class="sa-tag">Onarıldı</span></div>
        <small>0,08 L/dk · DÖNGÜ ${LEAK.foundMin} dakikada haber verdi<br>Fark edilmeseydi: ayda <b>+${nf(LEAK.monthTL)} TL</b></small></div>
      <div class="sa-card sa-row"><span>💡</span><div><b>Duşları 1 dk kısalt</b><small>Ayda yaklaşık ${nf(HOME.day * 0.42 / 6 * 30)} L tasarruf</small></div></div>`,
  },
  {
    key: 'dongu', icon: '🔄', tab: 'Döngü', title: 'Suyun ikinci hayatı',
    html: () => `
      <div class="sa-card sa-today">
        ${ring(WATER_DATA.cityReusePct, '#4fe0a0', `%${WATER_DATA.cityReusePct}`, 'Döngü Oranı')}
        <div><small>Bu ay şehre dönen</small><b class="sa-big sa-green">${nf(HOME.reuseMonth)} L</b><small>2030 hedefi olan %${WATER_DATA.cityReusePct} oranıyla</small></div>
      </div>
      <h5>Suyunun yolu</h5>
      <div class="sa-card sa-path">
        <div><i>🏠</i><span><b>Evin</b><small>Bugün ${nf(HOME.day)} L kullandın</small></span></div>
        <div><i>🏭</i><span><b>İlçe arıtma tesisi</b><small>Çöktürme · biyolojik arıtma · filtre · UV</small></span></div>
        <div><i>🌳</i><span><b>Park ve yeşil alan</b><small>Bugün ~${nf(HOME.reuseDay)} L sulamaya döndü</small></span></div>
      </div>
      <div class="sa-card sa-row"><span>ℹ️</span><div><b>İçme suyu değil</b><small>Sulama, sokak temizliği ve sanayide kullanılır</small></div></div>`,
  },
];

/**
 * @param {(page:number)=>void} onTab  Alt menüden sayfa seçilince çağrılır
 * @returns {(page:number|null)=>void} Gösterilecek sayfa (null = uygulama kapalı)
 */
export function initAppStage(onTab) {
  const stage = document.getElementById('app-stage');
  const sticky = document.querySelector('.solution-sticky');
  if (!stage || !sticky) return () => {};
  stage.innerHTML = `
    <div class="sa-phone">
      <div class="sa-screen">
        <div class="sa-status"><span>21:20</span><span>Wi-Fi ▮▮▮</span></div>
        <div class="sa-pages">${PAGES.map(p => `
          <section class="sa-page" data-key="${p.key}" aria-label="${p.tab}">
            <header><img src="/assets/logos/hm-light.svg" alt=""><div><small>Su İzim</small><h4>${p.title}</h4></div></header>
            ${p.html()}
          </section>`).join('')}</div>
        <nav class="sa-tabs" aria-label="Su İzim menüsü">${PAGES.map((p, i) => `<button type="button" data-i="${i}"><span>${p.icon}</span>${p.tab}</button>`).join('')}</nav>
      </div>
    </div>`;
  const pages = [...stage.querySelectorAll('.sa-page')];
  const tabs = [...stage.querySelectorAll('.sa-tabs button')];
  tabs.forEach((b, i) => b.addEventListener('click', () => onTab(i)));

  // Telefon her ekranda (projektör, dizüstü, mobil) alana sığsın
  const fit = () => {
    const s = Math.min((stage.clientHeight - 24) / 724, (stage.clientWidth - 24) / 364);
    if (s > 0) stage.style.setProperty('--s', s.toFixed(3));
  };
  new ResizeObserver(fit).observe(stage);
  fit();

  return (page) => {
    const open = page != null;
    stage.classList.toggle('open', open);
    stage.inert = !open;
    sticky.classList.toggle('in-app', open);
    if (!open) return;
    pages.forEach((el, i) => { el.classList.toggle('on', i === page); el.classList.toggle('before', i < page); });
    tabs.forEach((b, i) => b.setAttribute('aria-current', i === page ? 'page' : 'false'));
  };
}
