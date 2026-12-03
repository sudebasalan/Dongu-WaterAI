/**
 * DÖNGÜ — İçerik render fonksiyonları — config.js'ten veri okur ve DOM'a yazar
 */
import { APP_SUMMARY } from './appScreens.js';
import { TEAM, LOGOS, PROJECT, WATER_DATA, TARIFF } from '../data/config.js';

// ── LOGOLAR ────────────────────────────────────────────────────────────────
function logoItem(src, name) {
  const div = document.createElement('div');
  div.className = 'logo-item';
  const img = new Image();
  img.src = src;
  img.alt = name + ' logosu';
  img.onload = () => div.appendChild(img);
  img.onerror = () => {
    const ph = document.createElement('div');
    ph.className = 'logo-placeholder';
    ph.textContent = name;
    div.appendChild(ph);
  };
  return div;
}

export function renderLogos(containerId) {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = '';
  el.appendChild(logoItem(LOGOS.wilo, 'Wilo Türkiye'));
  el.appendChild(logoItem(LOGOS.imece, 'imece'));
}

// ── TAKIM ──────────────────────────────────────────────────────────────────
export function renderTeam() {
  const grid = document.getElementById('team-grid');
  if (!grid) return;
  grid.innerHTML = '';

  const avatarEmojis = ['🧑‍💻', '⚙️', '🎨'];

  TEAM.members.forEach((m, i) => {
    const card = document.createElement('div');
    card.className = 'team-card fade-up';
    card.setAttribute('tabindex', '0');
    card.setAttribute('role', 'article');
    card.setAttribute('aria-label', `${m.name} — ${m.role}`);

    const photoHTML = `
      <div class="team-photo" aria-hidden="true">
        <img src="${m.photo}" alt="${m.name} fotoğrafı" onerror="this.style.display='none'; this.parentElement.innerHTML='${avatarEmojis[i]}';" />
      </div>`;

    card.innerHTML = `
      <div class="team-card-inner">
        ${photoHTML}
        <div class="team-name">${m.name}</div>
        <div class="team-role">${m.role}</div>
        <div class="team-uni">${m.university}</div>
        <p class="team-contribution">${m.contribution}</p>
      </div>`;
    grid.appendChild(card);
  });
}

// ── PROBLEM İSTATİSTİKLERİ ──────────────────────────────────────────────────
export function renderProblemStats() {
  const container = document.getElementById('problem-stats-cards');
  if (!container) return;

  container.innerHTML = `
    <div class="problem-stat fade-up">
      <div>
        <div class="stat-number">38 <span style="font-size:1.5rem">Ton</span></div>
        <div class="stat-unit">/ev/yıl kaçak israfı</div>
      </div>
      <div>
        <p style="font-size:0.9rem; color:var(--gray-300);">Ortalama bir evde sızıntı ve kaçakların yıllık su israfı (~10.000 galon).</p>
        <span class="source-label">${WATER_DATA.sourceEPA}</span>
      </div>
    </div>

    <div class="problem-stat fade-up">
      <div>
        <div class="stat-number">%32</div>
        <div class="stat-unit">şebeke su kaybı</div>
      </div>
      <div>
        <p style="font-size:0.9rem; color:var(--gray-300);">Türkiye genelinde şebekede kaybolan su oranı (2023). Su hem şebekede hem evde kayboluyor.</p>
        <span class="source-label">${WATER_DATA.sourceTurkey}</span>
      </div>
    </div>

    <div class="problem-stat fade-up">
      <div>
        <div class="stat-number">120 <span style="font-size:1.5rem">L</span></div>
        <div class="stat-unit">kişi/gün ulusal hedef</div>
      </div>
      <div>
        <p style="font-size:0.9rem; color:var(--gray-300);">2026–2035 Ulusal Su Planı 2030 hedefi. Şu anki tüketim ortalama 130 L. Ölçmediğimizi azaltamayız.</p>
        <span class="source-label">${WATER_DATA.sourceTurkey}</span>
      </div>
    </div>
  `;
}

// ── NEDEN KARTLARI ─────────────────────────────────────────────────────────
const WHY_ITEMS = [
  {
    icon: '📊',
    title: 'Fatura Neden Harcadığımızı Söylemez',
    text: 'Fatura yalnızca ne kadar harcadığımızı söyler. Mutfakta mı, duşta mı, yoksa görünmeyen bir sızıntıda mı kaybolduğunu bilemeyiz.',
  },
  {
    icon: '🚽',
    title: 'Görünmeyen Gizli Kaçaklar',
    text: 'Klozet rezervuarı sessizce akar, musluk saniyede bir damlar. Evlerin %9\'unda günde 190 litreyi aşan gizli kaçak vardır.',
  },
  {
    icon: '🔄',
    title: 'Kullanılan Suyun Kaybolması',
    text: 'Kullanılan su kanalizasyona gidip çoğu zaman tek kullanımda kaybolur. Oysa ilçe ya da şehir ölçeğinde arıtılıp parklarda, sokak temizliğinde ve sanayide yeniden kullanılabilir.',
  },
  {
    icon: '🔔',
    title: 'Basit Yöntemlerin Yetersizliği',
    text: 'Sabit eşikler küçük sızıntıları yakalayamaz; gece sıfır kuralı hidroforlu veya vardiyalı binalarda sürekli yanlış alarm üretir.',
  },
];

export function renderWhy() {
  const grid = document.getElementById('why-grid');
  if (!grid) return;
  grid.innerHTML = '';
  WHY_ITEMS.forEach((item, i) => {
    const card = document.createElement('div');
    card.className = 'why-card fade-up';
    card.innerHTML = `
      <div class="why-icon" aria-hidden="true">${item.icon}</div>
      <div class="why-number" aria-hidden="true">${String(i + 1).padStart(2, '0')}</div>
      <h4>${item.title}</h4>
      <p>${item.text}</p>`;
    grid.appendChild(card);
  });
}

// ── SINIRLAR VE MAHREMİYET ──────────────────────────────────────────────────
const LIMITS = [
  {
    icon: '🔒',
    title: 'Mahremiyet ve Veri Güvenliği (KVKK)',
    text: 'Literatür araştırmaları, su sensörü verisinden evdeki aktivitelerin (duş, tıraş, yemek) %82,69 doğrulukla tahmin edilebildiğini göstermektedir. Bu nedenle ham dakika verisi uç cihazda (ESP32) özetlenir; sunucuya veya belediyeye yalnızca anonim, toplu veriler iletilir. "Evde yokum" bilgisi asla dışarıya açılmaz.',
  },
  {
    icon: '🏢',
    title: 'Tek Ev Değil, Bina Ölçeği Arıtma',
    text: 'Gri su arıtma ünitesi tek bir daire için yüksek kurulum ve bakım maliyetlidir. Bu nedenle sistem apartman/site ölçeğinde ortak bodrum ünitesi (kompakt filtre + UV) veya bahçeli sitelerde bitkili filtre yatakları ile çözülür.',
  },
  {
    icon: '📡',
    title: 'Mekanik ve Akıllı Sayaç Uyumu',
    text: 'Türkiye genelinde mekanik sayaçlar yaygındır. DÖNGÜ sensörü sayaca takılmaz: sayaçtan sonra, ev tarafındaki ana boruya bağlanan ayrı bir akış ve basınç cihazı olarak tasarlanmıştır. Bu sayede sayacın markası ya da yaşı fark etmez.',
  },
  {
    icon: '⚡',
    title: 'Sensör Maliyeti ve Hedef Fiyat',
    text: 'Washington Üniversitesi HydroSense benzeri tek nokta ölçüm mimarisi tercih edilerek her musluğa ayrı sayaç koyma maliyetinden kaçınılmıştır. Rakamlar ticari kesinlikte değil, hackathon Ar-Ge hedef maliyetidir.',
  },
  {
    icon: '📊',
    title: 'Doğrulama ve Sentetik Veri',
    text: 'Algoritma simülasyonları ve kaçak sınıflandırması sentetik veri üzerinde test edilmiştir. Gerçek bina tesisatında pilot uygulama ile saha doğrulamasının yapılması planlanmaktadır.',
  },
  {
    icon: '🔔',
    title: 'Yanlış Alarm Yönetimi',
    text: 'Otomatik ana vana kesme özelliği isteğe bağlıdır; kritik durumlarda kullanıcının onayına öncelik verilir. 3 seviyeli bildirim mimarisi gereksiz panik oluşturmayı önler.',
  },
];

export function renderLimits() {
  const grid = document.getElementById('limits-grid');
  if (!grid) return;
  grid.innerHTML = '';
  LIMITS.forEach(item => {
    const card = document.createElement('div');
    card.className = 'limit-card fade-up';
    card.innerHTML = `
      <div class="limit-icon" aria-hidden="true">${item.icon}</div>
      <div>
        <h4>${item.title}</h4>
        <p>${item.text}</p>
      </div>`;
    grid.appendChild(card);
  });
}

// ── VİZYON KARTLARI (ŞEHİRLER ODAĞI) ────────────────────────────────────────
const VISION_ITEMS = [
  { icon: '🏠', title: '1. Daire Ölçeği', text: 'Kaçak uyarısı, armatür bazlı tüketim haritası ve kişiselleştirilmiş Su İzim tasarruf koçluğu.' },
  { icon: '🏢', title: '2. Bina Ölçeği', text: 'Kolon ve ortak tesisat kaçak tespiti; bina yönetimine ortak hattaki kaybın bildirilmesi.' },
  { icon: '🏭', title: '3. İlçe Ölçeği', text: 'İlçe arıtma tesisi: tesise gelecek yükün tahmini, arıtılan suyun parklara ve sanayiye geri kazandırılması, şebeke kaçaklarının yerinin bulunması.' },
  { icon: '🌆', title: '4. Şehir Ölçeği', text: 'Belediyelere ve su idarelerine dinamik saatlik su talep haritası; akıllı şehir kuraklık erken uyarı sistemi.' },
];

export function renderVision() {
  const grid = document.getElementById('vision-grid');
  if (!grid) return;
  grid.innerHTML = '';
  VISION_ITEMS.forEach(item => {
    const card = document.createElement('div');
    card.className = 'vision-card fade-up';
    card.innerHTML = `
      <div class="vision-icon" aria-hidden="true">${item.icon}</div>
      <h4>${item.title}</h4>
      <p>${item.text}</p>`;
    grid.appendChild(card);
  });
}

// ── AKILLI ŞEHİR SU KAYIP & TALEP HARİTASI (SCADA PANELİ) ─────────────────
const DISTRICTS_DATA = [
  {
    id: 'caddebostan',
    name: 'Caddebostan · Hat-4B',
    status: 'critical',
    statusLabel: '🔴 Kritik Şebeke Kaçağı',
    lossRate: '%41 Kayıp',
    buildings: '340 Bina',
    savedM3: '4.200 m³/ay',
    lossLitersHour: '34.000 L/saat',
    desc: 'Ana dağıtım sayacı debisi ile bina giriş sensörleri toplamı arasında 34 m³/saat fark tespit edildi! Şebekedeki %32\'lik kaybın kaynağı sokak düzeyinde bulundu.',
    action: '⚡ Belediye ekipleri Bağdat Cad. 142 önüne yönlendirildi. Tahmini kurtarma: 24.500 m³/ay.',
  },
  {
    id: 'moda',
    name: 'Moda · Hat-1A',
    status: 'good',
    statusLabel: '🟢 Normal Dağıtım',
    lossRate: '%9 Kayıp (İdeal)',
    buildings: '520 Bina',
    savedM3: '8.400 m³/ay',
    lossLitersHour: '1.200 L/saat',
    desc: 'Şebeke basıncı dengeli, anormal gece akışı yok. İlçe tesisine gelen yük tahminle uyumlu.',
    action: 'Dengeli şebeke; Wilo terfi pompaları eko modda çalışıyor.',
  },
  {
    id: 'fenerbahce',
    name: 'Fenerbahçe · Hat-2C',
    status: 'good',
    statusLabel: '🟢 Yüksek Geri Kazanım',
    lossRate: '%11 Kayıp',
    buildings: '480 Bina',
    savedM3: '11.800 m³/ay',
    lossLitersHour: '2.100 L/saat',
    desc: 'İlçe arıtma tesisinde arıtılan suyun önemli bir kısmı park sulaması ve sokak temizliğinde yeniden kullanılıyor.',
    action: 'Bölgesel şebeke su talebi %38 oranında düşürüldü.',
  },
  {
    id: 'goztepe',
    name: 'Göztepe · Hat-3A',
    status: 'warning',
    statusLabel: '🟡 Sabah Tepe Talep Uyarısı',
    lossRate: '%18 Kayıp',
    buildings: '500 Bina',
    savedM3: '5.600 m³/ay',
    lossLitersHour: '4.500 L/saat',
    desc: '07:30–08:45 arası eş zamanlı duş talebi pik yaptı. Tesisat basıncı sınırda.',
    action: 'Belediye hidroforları debi talebini otomatik dengeledi.',
  },
];

export function initCityHeatmap() {
  const container = document.getElementById('city-heatmap-container');
  if (!container) return;

  let activeIndex = 0; // Varsayılan olarak Caddebostan (kritik kaçak)

  function render() {
    const active = DISTRICTS_DATA[activeIndex];

    container.innerHTML = `
      <div class="card fade-up" style="background:rgba(11,42,74,0.7); border:1px solid rgba(15,163,177,0.3); padding:2rem; backdrop-filter:blur(12px); box-shadow:var(--shadow-lg);">
        
        <!-- Header -->
        <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:1rem; margin-bottom:1.75rem; border-bottom:1px solid rgba(255,255,255,0.08); padding-bottom:1.25rem;">
          <div>
            <div style="display:flex; align-items:center; gap:0.5rem; margin-bottom:0.3rem;">
              <span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:#2E9E6B; box-shadow:0 0 8px #2E9E6B;"></span>
              <span style="font-size:0.75rem; font-weight:700; color:var(--teal); text-transform:uppercase; letter-spacing:0.1em;">
                Akıllı Şehir Paneli &middot; Temsili Senaryo
              </span>
            </div>
            <h3 style="font-size:1.35rem; color:var(--white);">Mahalle Şebeke Kayıp & Talep Haritası</h3>
            <p style="font-size:0.85rem; color:var(--gray-300);">Binalardan gelen anonim su sensörü toplamları ile belediye ana sayaçları karşılaştırılır.</p>
            <p style="font-size:0.75rem; color:var(--amber); margin-top:0.35rem;">Bu panel bir tasarım örneğidir; mahalle adları ve rakamlar gerçek ölçüm değil, temsili senaryodur.</p>
          </div>

          <div style="display:flex; gap:1rem; flex-wrap:wrap;">
            <div style="background:rgba(255,255,255,0.05); padding:0.5rem 1rem; border-radius:var(--radius-md); border:1px solid rgba(255,255,255,0.1); text-align:center;">
              <div style="font-size:0.68rem; color:var(--gray-300);">Pilot Binalar</div>
              <strong style="color:var(--teal); font-size:1.1rem;">1.840</strong>
            </div>
            <div style="background:rgba(255,255,255,0.05); padding:0.5rem 1rem; border-radius:var(--radius-md); border:1px solid rgba(255,255,255,0.1); text-align:center;">
              <div style="font-size:0.68rem; color:var(--gray-300);">Aylık Kurtarılan Su</div>
              <strong style="color:var(--green); font-size:1.1rem;">29.800 m³</strong>
            </div>
            <div style="background:rgba(209,73,91,0.15); padding:0.5rem 1rem; border-radius:var(--radius-md); border:1px solid rgba(209,73,91,0.4); text-align:center;">
              <div style="font-size:0.68rem; color:var(--red);">Aktif Şebeke Kaçağı</div>
              <strong style="color:var(--red); font-size:1.1rem;">1 Kritik Hat</strong>
            </div>
          </div>
        </div>

        <!-- 4 Mahalle Butonları Grid -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:1rem; margin-bottom:1.5rem;">
          ${DISTRICTS_DATA.map((d, i) => `
            <button class="district-btn" data-index="${i}" style="
              text-align:left;
              background:${i === activeIndex ? 'rgba(15,163,177,0.18)' : 'rgba(255,255,255,0.03)'};
              border:1px solid ${i === activeIndex ? 'var(--teal)' : 'rgba(255,255,255,0.08)'};
              border-radius:var(--radius-md);
              padding:1rem;
              cursor:pointer;
              transition:all 0.25s ease;
              color:var(--white);
              position:relative;
              overflow:hidden;
            ">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.4rem;">
                <span style="font-weight:700; font-size:0.9rem;">${d.name}</span>
                <span style="font-size:0.7rem; font-weight:700; padding:0.2em 0.6em; border-radius:var(--radius-full); background:${d.status === 'critical' ? 'rgba(209,73,91,0.2)' : d.status === 'warning' ? 'rgba(237,174,73,0.2)' : 'rgba(46,158,107,0.2)'}; color:${d.status === 'critical' ? 'var(--red)' : d.status === 'warning' ? 'var(--amber)' : 'var(--green)'};">
                  ${d.lossRate}
                </span>
              </div>
              <div style="font-size:0.78rem; color:var(--gray-300);">${d.buildings} &middot; ${d.savedM3}</div>
              ${i === activeIndex ? '<div style="position:absolute; bottom:0; left:0; right:0; height:3px; background:var(--teal);"></div>' : ''}
            </button>
          `).join('')}
        </div>

        <!-- Seçilen Mahalle Detay Kartı -->
        <div style="background:rgba(0,0,0,0.3); border-radius:var(--radius-md); padding:1.5rem; border:1px solid rgba(255,255,255,0.08);">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.75rem;">
            <div style="font-size:1.05rem; font-weight:700; color:var(--white);">
              ${active.statusLabel} &mdash; <span style="color:var(--teal);">${active.name}</span>
            </div>
            <div style="font-size:0.8rem; color:var(--gray-300);">
              Şebekeden Kaçan Debi: <strong style="color:${active.status === 'critical' ? 'var(--red)' : 'var(--white)'};">${active.lossLitersHour}</strong>
            </div>
          </div>

          <p style="font-size:0.9rem; color:var(--gray-100); margin-bottom:1rem; line-height:1.6;">
            ${active.desc}
          </p>

          <div style="background:rgba(255,255,255,0.04); border-left:3px solid ${active.status === 'critical' ? 'var(--red)' : 'var(--teal)'}; padding:0.75rem 1rem; border-radius:0 var(--radius-sm) var(--radius-sm) 0; font-size:0.85rem; color:var(--gray-300);">
            <strong>Belediye Eylem Protokolü:</strong> ${active.action}
          </div>
        </div>

      </div>
    `;

    // Buton tıklamaları
    container.querySelectorAll('.district-btn').forEach(btn => {
      btn.addEventListener('click', e => {
        const idx = parseInt(btn.getAttribute('data-index'), 10);
        if (idx !== activeIndex) {
          activeIndex = idx;
          render();
        }
      });
    });
  }

  render();
}

// ── KAPANIŞ ────────────────────────────────────────────────────────────────
export function renderClosing() {
  const teamEl = document.getElementById('closing-team');
  if (teamEl) {
    teamEl.textContent = `${TEAM.name} · ${TEAM.members.map(m => m.name).join(' · ')}`;
  }
  const emailEl = document.getElementById('closing-email');
  const emailText = document.getElementById('email-text');
  if (emailEl && TEAM.contact) {
    emailEl.href = `mailto:${TEAM.contact}`;
    if (emailText) emailText.textContent = TEAM.contact;
  }
  const heroLabel = document.getElementById('hero-team-label');
  if (heroLabel && TEAM.name !== '[TAKIM ADI]') {
    heroLabel.textContent = `${TEAM.name} · ${TEAM.event}`;
  }
}

// ── TELEFON MOCKUP (SU İZİM UYGULAMASI) ─────────────────────────────────────

export function renderPhoneMockup() {
  const A = APP_SUMMARY, n = (v, d = 0) => v.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const screen = document.getElementById('phone-screen');
  if (!screen) return;

  screen.innerHTML = `
    <div class="phone-header" style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(255,255,255,0.08); padding-bottom:0.4rem; margin-bottom:0.5rem;">
      <span style="font-weight:700; color:var(--teal);">💧 Su İzim</span>
      <span style="font-size:0.6rem; color:var(--gray-300);">Canlı · Wi-Fi</span>
    </div>
    <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:0.4rem;">
      <span style="font-size:0.75rem; font-weight:700;">Bugün: ${A.perPerson} L/kişi</span>
      <span style="font-size:0.62rem; color:var(--green); font-weight:600;">✓ Hedef 120 L</span>
    </div>

    <!-- Döngü Oranı Rozeti -->
    <div style="background:rgba(46,158,107,0.15); border:1px solid rgba(46,158,107,0.3); border-radius:8px; padding:0.4rem; margin-bottom:0.5rem; display:flex; justify-content:space-between; align-items:center;">
      <span style="font-size:0.65rem; color:var(--white);">🔄 Arıtılıp geri dönen</span>
      <strong style="color:var(--green); font-size:0.85rem;">%15 · ${n(A.reuseDay)} L</strong>
    </div>

    <!-- Tüketim Dağılımı Mini Bar -->
    <div style="margin-bottom:0.5rem;">
      <div style="display:flex; justify-content:space-between; font-size:0.6rem; color:var(--gray-300); margin-bottom:0.2rem;">
        <span>🚿 Duş %42</span>
        <span>🚽 Tuvalet %28</span>
        <span>🚰 Mutfak %18</span>
        <span>🧺 Çamaşır %12</span>
      </div>
      <div style="display:flex; height:5px; border-radius:3px; overflow:hidden; background:rgba(255,255,255,0.1);">
        <div style="width:42%; background:var(--teal);"></div>
        <div style="width:28%; background:var(--green);"></div>
        <div style="width:18%; background:var(--amber);"></div>
        <div style="width:12%; background:var(--gray-500);"></div>
      </div>
    </div>

    <div class="phone-stat-row">
      <span class="phone-stat-label">Ay Sonu Tahmini</span>
      <span class="phone-stat-value">${n(A.monthM3, 1)} m³</span>
    </div>
    <div class="phone-stat-row">
      <span class="phone-stat-label">Tahmini Fatura</span>
      <span class="phone-stat-value">~${n(A.bill)} TL</span>
    </div>

    <!-- 3 Seviyeli Uyarı Kartı Önizlemesi -->
    <div class="phone-alert" style="background:rgba(237,174,73,0.12); border-color:rgba(237,174,73,0.35); color:var(--amber);">
      <strong>🟡 Gizli kaçak şüphesi</strong>
      0,08 L/dk akış hiç durmuyor. Önce klozeti, sonra muslukları ve duşu kontrol et. Fark edilmezse ~${n(A.leakMonthTL)} TL/ay.
    </div>
    <div style="font-size:0.58rem; color:var(--gray-500); margin-top:0.35rem; text-align:center;">
      Örnek hane: 3 kişi
    </div>
  `;

  const mockup = document.getElementById('phone-mockup');
  if (mockup) {
    setTimeout(() => {
      mockup.classList.add('phone-vibrating');
      setTimeout(() => mockup.classList.remove('phone-vibrating'), 1500);
    }, 800);
  }
}
