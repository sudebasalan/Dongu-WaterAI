/**
 * DÖNGÜ — Ana Giriş Noktası
 * Tüm bölümleri başlatır, scroll animasyonlarını, 3D sahneyi ve jüri sunum modunu yönetir.
 */
import './styles/main.css';
import './styles/sections.css';

import { initHeroCanvas } from './sections/hero.js';
import { renderLogos } from './sections/content.js';
import { initAppStage } from './sections/appScreens.js';
import { WaterMeterScene } from './three/scene.js';

// ── Render ─────────────────────────────────────────────────────────────────
renderLogos('hero-logos');

// 3D bölümünün girişine takım imzası
const sign = document.createElement('div');
sign.className = 'team-sign';
sign.innerHTML = '<img src="/assets/logos/hm-light.svg" alt="" aria-hidden="true"><span>HydraMind Ekibi</span>';
document.querySelector('.solution-intro')?.appendChild(sign);

// ── Hero canvas ─────────────────────────────────────────────────────────────
initHeroCanvas();

// ── Navbar scroll ──────────────────────────────────────────────────────────
const navbar = document.getElementById('navbar');
window.addEventListener('scroll', () => {
  navbar?.classList.toggle('scrolled', window.scrollY > 60);
}, { passive: true });

// ── Fade-up gözlemcisi ─────────────────────────────────────────────────────
const fadeObserver = new IntersectionObserver(entries => {
  entries.forEach(e => {
    if (e.isIntersecting) {
      e.target.classList.add('is-visible');
      fadeObserver.unobserve(e.target);
    }
  });
}, { threshold: 0.15 });

function observeFadeUps() {
  document.querySelectorAll('.fade-up').forEach(el => fadeObserver.observe(el));
}
observeFadeUps();

// ── Three.js Çözüm bölümü ─────────────────────────────────────────────────
const threeCanvas = document.getElementById('three-canvas');
const threeFallback = document.getElementById('three-fallback');
let threeScene = null;

if (threeCanvas) {
  threeScene = new WaterMeterScene(threeCanvas);
  const ok = threeScene.init();
  if (!ok && threeFallback) {
    threeCanvas.style.display = 'none';
    threeFallback.style.display = 'flex';
    threeFallback.style.alignItems = 'center';
    threeFallback.style.justifyContent = 'center';
    threeFallback.style.height = '100%';
  }
}

// ── Scroll-driven 3D adımlar (6 adım; 5. adımda 4 uygulama ekranı yan yana) ──
const solutionWrapper = document.getElementById('solution-wrapper');
const steps = document.querySelectorAll('.solution-step');
const TOTAL_STEPS = 6;
const APP_STEP = 4;   // Evim, Analiz, Rapor, Döngü yan yana


function getScrollStep() {
  if (!solutionWrapper) return 0;
  const rect = solutionWrapper.getBoundingClientRect();
  const scrolled = -rect.top;
  const totalHeight = rect.height - window.innerHeight;
  if (scrolled <= 0) return 0;
  if (scrolled >= totalHeight) return TOTAL_STEPS - 1;
  return Math.min(TOTAL_STEPS - 1, Math.floor((scrolled / totalHeight) * TOTAL_STEPS));
}

const setAppOpen = initAppStage();
const showApp = (step) => setAppOpen(step === APP_STEP);

let currentStep = -1;
let slideGliding = false;   // sunum modu 3D slaytına kayarken adımı slayt belirler, kaydırma değil
function updateStep() {
  if (slideGliding) return;
  const step = getScrollStep();
  if (step === currentStep) return;
  currentStep = step;
  showApp(step);

  steps.forEach((s, i) => {
    s.classList.toggle('active', i === step);
  });

  if (threeScene) threeScene.setStep(step);
}

window.addEventListener('scroll', updateStep, { passive: true });
updateStep();

// Three.js canvas boyut yönetimi
function resizeThreeCanvas() {
  if (!threeCanvas) return;
  const wrap = document.getElementById('solution-canvas-wrap');
  if (!wrap) return;
  threeCanvas.style.width = '100%';
  threeCanvas.style.height = '100%';
}
window.addEventListener('resize', resizeThreeCanvas);
resizeThreeCanvas();

// Yeni fade-up elemanları için MutationObserver
const mutObs = new MutationObserver(observeFadeUps);
mutObs.observe(document.body, { childList: true, subtree: true });

// ── JÜRİ SUNUM MODU (KLAVYE VE TAM EKRAN SLAYT GEZİNTİSİ) ─────────────────
function initPresentationMode() {
  const btn = document.getElementById('btn-presentation-mode');
  const hud = document.getElementById('presentation-hud');
  const hudTitle = document.getElementById('hud-title');
  const hudPrev = document.getElementById('hud-prev');
  const hudNext = document.getElementById('hud-next');
  const hudExit = document.getElementById('hud-exit');

  const slides = [
    { id: 'hero', title: 'Kapak' },
    { id: 'solution', title: 'Nasıl Ölçüyoruz?' },
    { id: 'solution', step: 0, title: '3D · 1/6 Geleneksel Sistemler' },
    { id: 'solution', step: 1, title: '3D · 2/6 Basınç ve Debi Sensörü' },
    { id: 'solution', step: 2, title: '3D · 3/6 Veri Yola Çıkar' },
    { id: 'solution', step: 3, title: '3D · 4/6 Su İmzası Çözülür' },
    { id: 'solution', step: 4, title: '3D · 5/6 Su İzim Uygulaması' },
    { id: 'solution', step: 5, title: '3D · 6/6 Arıtma & Geri Dönüş' },
    { id: 'try', title: 'Telefonunda Dene' },
  ];

  let currentSlide = 0;
  let isPresentationActive = false;

  // Tarayıcının yumuşak kaydırması, kare çizimi duraksadığında başlamayabiliyor;
  // kaydırmayı kendimiz yapıyoruz ki slayt her zaman hedefte bitsin.
  let scrollRun = 0;
  function glideTo(getTop) {
    const run = ++scrollRun, from = window.scrollY, t0 = performance.now(), ms = 600;
    const frame = () => {
      if (run !== scrollRun) return;
      const p = Math.min(1, (performance.now() - t0) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      window.scrollTo({ top: from + (getTop() - from) * e, behavior: 'instant' });
      if (p < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    // Kare çizimi gecikirse bile slayt yerine otursun
    setTimeout(() => {
      if (run !== scrollRun) return;
      window.scrollTo({ top: getTop(), behavior: 'instant' });
      slideGliding = false;
      updateStep();
    }, ms + 60);
  }

  function goToSlide(index) {
    if (index < 0) index = 0;
    if (index >= slides.length) index = slides.length - 1;
    currentSlide = index;
    const s = slides[currentSlide];
    slideGliding = s.step !== undefined && !!solutionWrapper;

    if (s.step !== undefined) {
      // 3D Deneyim adımı — solution-wrapper içinde hassas kaydırma yap
      const solutionWrap = document.getElementById('solution-wrapper');
      if (solutionWrap) {
        glideTo(() => {
          const wrapperTop = window.scrollY + solutionWrap.getBoundingClientRect().top;
          const totalHeight = solutionWrap.offsetHeight - window.innerHeight;
          return wrapperTop + (s.step / TOTAL_STEPS) * totalHeight + 15;
        });

        // Gecikmesiz 3D sahne güncellemesi
        currentStep = s.step;
        steps.forEach((el, i) => el.classList.toggle('active', i === s.step));
        if (threeScene) threeScene.setStep(s.step);
        showApp(s.step);
      }
    } else {
      // Normal sayfa bölümü
      const el = document.getElementById(s.id);
      if (el) {
        glideTo(() => window.scrollY + el.getBoundingClientRect().top);
      }
    }

    if (hudTitle) {
      hudTitle.textContent = `${currentSlide + 1}/${slides.length} · ${s.title}`;
    }
  }

  function toggleMode(activate) {
    isPresentationActive = activate !== undefined ? activate : !isPresentationActive;
    if (hud) hud.style.display = isPresentationActive ? 'flex' : 'none';
    if (btn) {
      btn.style.background = isPresentationActive ? 'rgba(15,163,177,0.35)' : 'transparent';
      btn.textContent = isPresentationActive ? '🖥️ Çık (Esc)' : '🖥️ Sunum Modu (F)';
    }
    if (isPresentationActive) {
      goToSlide(currentSlide);
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } else {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
  }

  btn?.addEventListener('click', () => toggleMode());
  hudExit?.addEventListener('click', () => toggleMode(false));
  hudPrev?.addEventListener('click', () => goToSlide(currentSlide - 1));
  hudNext?.addEventListener('click', () => goToSlide(currentSlide + 1));

  window.addEventListener('keydown', e => {
    // F tuşu: sunum modunu aç/kapat
    if (e.key === 'f' || e.key === 'F') {
      if (document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault();
        toggleMode();
      }
    } else if (isPresentationActive || e.key === 'PageDown' || e.key === 'PageUp') {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        goToSlide(currentSlide + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        goToSlide(currentSlide - 1);
      } else if (e.key === 'Escape') {
        toggleMode(false);
      }
    }
  });
}
initPresentationMode();
