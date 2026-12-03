/**
 * DÖNGÜ — Merkezi Veri ve Konfigürasyon Dosyası
 * Bu dosyada tüm içerik, rakam ve takım bilgisi tutulur.
 * Kolayca güncellemek için buradan değiştirin.
 */

// ─── PROJE ───────────────────────────────────────────────────────────────────
export const PROJECT = {
  name: "DÖNGÜ",
  appName: "Su İzim",
  tagline: "Evini tanıyan, kaçağı yakalayan, suyunu yeniden kullanan akıllı şehir.",
  taglineSub: "Daire sensörü + yapay zekâ + ilçe ve şehir ölçeğinde arıtma ve geri kazanım",
};

// ─── TAKIM ───────────────────────────────────────────────────────────────────
export const TEAM = {
  name: "HydraMind Ekibi",
  event: "Water AI Hackathon 2026",
  organizer: "Wilo Türkiye",
  facilitator: "imece",
  date: "5 Aralık 2026, İstanbul",
  contact: "iletisim@dongu-su.org", // ← İletişim e-postanızı buraya yazabilirsiniz

  members: [
    {
      id: 1,
      name: "Veri & Yapay Zekâ Lideri", // ← Gerçek adınızı buraya yazabilirsiniz
      role: "Veri ve Yapay Zekâ",
      university: "İTÜ / ODTÜ — Bilgisayar / YZ Müh.",
      contribution: "Anomali tespiti, cihaz tanıma ve akış sınıflandırma modellerini tasarladım.",
      photo: "/assets/team/member1.svg",
    },
    {
      id: 2,
      name: "IoT & Donanım Lideri", // ← Gerçek adınızı buraya yazabilirsiniz
      role: "Donanım ve Veri",
      university: "Yıldız Teknik / Boğaziçi — Elektrik-Elektronik",
      contribution: "ESP32 tabanlı sensör devresini kurdum, veri akışını ve arıtma entegrasyonunu yapılandırdım.",
      photo: "/assets/team/member2.svg",
    },
    {
      id: 3,
      name: "Tasarım & Ürün Lideri", // ← Gerçek adınızı buraya yazabilirsiniz
      role: "Arayüz ve Anlatı",
      university: "Mimar Sinan / Marmara — Endüstriyel Tasarım",
      contribution: "Su İzim mobil uygulamasının tasarımını ve projenin kullanıcı deneyimini şekillendirdim.",
      photo: "/assets/team/member3.svg",
    },
  ],
};

// ─── SU VERİLERİ ─────────────────────────────────────────────────────────────
export const WATER_DATA = {
  sourceCapita: "DSİ verilerine dayanan basın ve kurum yayınları (doğrulanacak)",
  sourceEPA: "ABD Çevre Koruma Ajansı (EPA) — WaterSense Program verileri",
  sourceTurkey: "T.C. Çevre, Şehircilik ve İklim Değişikliği Bakanlığı; 2026–2035 Ulusal Su Planı",
  sourceHydroSense: "Froehlich vd. (2009), HydroSense, UbiComp — Washington Üniversitesi",
  sourceGrawater: "İzmir bina çalışması — gri su yeniden kullanımı (literatür; doğrulanacak)",

  perCapitaM3: [
    { year: 2000, value: 1652 },
    { year: 2024, value: 1308 },
    { year: 2050, value: 1069, projected: true },
  ],
  scarcityThreshold: 1000,       // m³/kişi/yıl — FAO/DSİ eşiği
  dailyLitersPerPerson: 130,     // konut sakini günlük ortalama

  // EPA istatistikleri
  epaAnnualLeakGallons: 10000,   // ortalama evde yıllık kaçak (galon)
  epaAnnualLeakLiters: 37854,    // ≈ 38 ton
  epaHomesOver50GalDay: 9,       // % — günde >50 galon kaçak olan evler
  epaBillSavingPct: 10,          // % — kolay kaçak tamiri sonrası tasarruf

  // Türkiye şebeke kayıp oranı
  turkeyNetworkLossPct: 32,      // 2023 ortalaması
  nationalDailyTargetLiters: 120, // 2026-2035 Ulusal Su Planı hedefi (L/kişi/gün)

  // Gri su arıtma
  graywaterSavingPct: 44,        // İzmir bina çalışması — %44 su tasarrufu
  graywaterPaybackYears: 6,      // geri ödeme süresi (yıl)
  cityReusePct: 15,              // ilçe/şehir tesisinde arıtılıp yeniden kullanılan pay — Türkiye 2030 hedefi
  hydrosenseAccuracy: 97.9,      // HydroSense tek nokta doğruluğu (%)
};

// ─── TARİFE VE FİYAT (Örnek — gerçek tarife şehre göre değişir) ─────────────
export const TARIFF = {
  note: "Aşağıdaki rakamlar örnek amaçlıdır; gerçek su tarifesi şehre ve abonelik tipine göre değişir.",
  pricePerM3_TL: 15.5,
  sewerageMultiplier: 0.8,
  fixedMonthlyFee_TL: 20,
  currency: "TL",
};

// ─── SİMÜLASYON PARAMETRELERİ ────────────────────────────────────────────────
export const SIMULATION = {
  baseFlowLPM: 0,
  normalDayProfile: [
    0, 0, 0, 0, 0.1, 0.5,
    2.5, 4.2, 3.1, 1.2, 0.8, 1.0,
    1.5, 1.2, 0.9, 0.7, 0.8, 1.5,
    3.2, 4.0, 3.5, 2.0, 0.8, 0.2,
  ],
  leakTypes: {
    toilet: { lpm: 0.08, label: "Klozet sızıntısı" },
    drip:   { lpm: 0.03, label: "Damlayan musluk" },
    pipe:   { lpm: 0.25, label: "Boru kaçağı" },
  },
  thresholdAlarm_LPM: 0.5,
};

// ─── LOGO DOSYALARI ──────────────────────────────────────────────────────────
export const LOGOS = {
  wilo:  "/assets/logos/wilo-kirpik.png",
  imece: "/assets/logos/imece.png",
};

// ─── DEĞER AKIŞ HARİTASI (4 kişilik örnek daire, L/gün) ─────────────────────
// Varsayımlar: kişi başı 150 L/gün; şebeke kaybı %32; ilçe tesisinde geri
// kazanılan pay %15 (2030 ulusal hedefi). Geri kazanılan su, park/sanayi gibi
// işlerde içme suyunun yerine kullanıldığı için barajdan çekilen su azalır.
export const VALUE_STREAM = {
  current: {
    label: "Mevcut durum",
    dam: 882, networkLoss: 282, home: 600, useful: 540, sewer: 540, sewerVerb: "atılır", leak: 60, returned: 0,
    info: "Aylık sayaç okuma → fatura: kaçak ~30 gün sonra fark edilir",
    leadTime: "~30 gün (fatura dönemi)",
    perCapita: 150, cycleRate: 0, loop: false,
  },
  future: {
    label: "DÖNGÜ ile",
    dam: 688, networkLoss: 245, home: 520, useful: 510, sewer: 510, sewerVerb: "arıtmaya gider", leak: 10, returned: 77,
    info: "Saniyelik sensör → yapay zekâ → Su İzim: kaçak anında bildirilir",
    leadTime: "dakikalar (anlık uyarı)",
    perCapita: 130, cycleRate: 15, loop: true,
  },
};
