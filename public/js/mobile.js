/* ============================================================
   BARN TERSKOL — мобильная версия «как приложение»
   Подключается последним на index.html и barn.html.
   Строит нижний таб-бар, scroll-spy, свайп-карусели с точками
   (домики, преимущества, услуги), app-блок бронирования:
   sticky-бар с суммой + bottom-sheet «Оформление брони»,
   свайп месяцев календаря. На десктопе всё скрыто через CSS.
   ============================================================ */
(() => {
  'use strict';
  const page = document.body.dataset.page || 'home';
  const el = (id) => document.getElementById(id);
  const isPhone = () => matchMedia('(max-width: 760px)').matches;

  /* ---------- иконки (inline SVG) ---------- */
  const ICONS = {
    cabins: '<path d="M4 20 L12 4 L20 20 Z"/><path d="M9.5 20v-5h5v5"/>',
    services: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5 13.4 13.4 8.5 15.5l2.1-4.9z"/>',
    booking: '<rect x="3.5" y="5" width="17" height="16" rx="3.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    contact: '<path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L4 21l1.6-4.2A8.5 8.5 0 1 1 21 12z"/>',
    menu: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.13.96.36 1.9.7 2.8a2 2 0 0 1-.45 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.45c.9.34 1.84.57 2.8.7A2 2 0 0 1 22 16.9z"/>'
  };

  const fmtRub = (n) => n.toLocaleString('ru-RU') + ' ₽';
  const plural = (n, forms) => forms[n % 10 === 1 && n % 100 !== 11 ? 0 : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? 1 : 2];
  const MONTHS_GEN = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
  const shortDate = (isoStr) => {
    if (!isoStr) return '';
    const [y, m, d] = isoStr.split('-').map(Number);
    return `${d} ${MONTHS_GEN[m - 1]}`;
  };

  /* ============================================================
     1. Иконка телефона в шапке (круглая кнопка-звонок)
     ============================================================ */
  const navPhone = document.querySelector('.nav-phone');
  if (navPhone && !navPhone.querySelector('svg')) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = ICONS.phone;
    navPhone.appendChild(s);
  }

  /* ============================================================
     2. Нижний таб-бар
     ============================================================ */
  const TABS_HOME = [
    { href: '#cabins',   id: 'cabins',   label: 'Домики', icon: 'cabins' },
    { href: '#services', id: 'services', label: 'Услуги', icon: 'services' },
    { href: '#booking',  id: 'booking',  label: 'Бронь',  icon: 'booking', cta: true },
    { href: '#contact',  id: 'contact',  label: 'Связь',  icon: 'contact' },
    { menu: true,        id: 'menu',     label: 'Ещё',    icon: 'menu' }
  ];
  const TABS_BARN = [
    { href: '/',       id: 'home',    label: 'Домики', icon: 'cabins' },
    { href: '#book',   id: 'book',    label: 'Бронь',  icon: 'booking', cta: true },
    { href: '#foot',   id: 'contact', label: 'Связь',  icon: 'contact' },
    { menu: true,      id: 'menu',    label: 'Ещё',    icon: 'menu' }
  ];

  function buildTabbar() {
    const bar = document.createElement('nav');
    bar.className = 'app-tabbar';
    bar.id = 'appTabbar';
    bar.setAttribute('aria-label', 'Навигация по сайту');

    (page === 'barn' ? TABS_BARN : TABS_HOME).forEach((t) => {
      const a = document.createElement(t.menu ? 'button' : 'a');
      if (!t.menu) a.href = t.href;
      a.className = 'app-tab' + (t.cta ? ' app-tab--cta' : '');
      a.dataset.tab = t.id;
      a.type = 'button';
      a.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[t.icon]}</svg><span>${t.label}</span>`;
      if (t.menu) {
        a.setAttribute('aria-label', 'Полное меню');
        a.addEventListener('click', () => {
          const burger = el('navBurger');
          if (burger) burger.click(); // логика меню целиком в landing.js
        });
      }
      bar.appendChild(a);
    });
    document.body.appendChild(bar);
    return bar;
  }
  const tabbar = buildTabbar();

  /* ============================================================
     3. Универсальные точки-индикаторы для свайп-каруселей
        (домики, преимущества, услуги)
     ============================================================ */
  function carouselDots(container) {
    if (!container || container.dataset.dotsBound) return;
    const cards = Array.from(container.children);
    if (cards.length < 2) return;
    container.dataset.dotsBound = '1';

    const dots = document.createElement('div');
    dots.className = 'app-dots';
    dots.setAttribute('aria-hidden', 'true');
    cards.forEach((_, i) => {
      const d = document.createElement('i');
      d.dataset.i = i;
      dots.appendChild(d);
    });
    container.after(dots);

    const dotEls = Array.from(dots.children);
    const goTo = (i) => {
      const c = cards[i];
      if (c) container.scrollTo({ left: c.offsetLeft - (container.clientWidth - c.clientWidth) / 2, behavior: 'smooth' });
    };
    dots.addEventListener('click', (e) => {
      const d = e.target.closest('i');
      if (d) goTo(Number(d.dataset.i));
    });

    const nearest = () => {
      const center = container.scrollLeft + container.clientWidth / 2;
      let best = 0, dist = Infinity;
      cards.forEach((c, i) => {
        const cc = c.offsetLeft + c.clientWidth / 2;
        const d = Math.abs(cc - center);
        if (d < dist) { dist = d; best = i; }
      });
      return best;
    };
    let raf = null;
    container.addEventListener('scroll', () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = null;
        const i = nearest();
        dotEls.forEach((d, j) => d.classList.toggle('is-on', j === i));
      });
    }, { passive: true });
    dotEls[0].classList.add('is-on');
  }

  /* домики — после загрузки из API */
  const cabinGrid = el('cabinGrid');
  if (cabinGrid) document.addEventListener('cabins-loaded', () => carouselDots(cabinGrid));
  /* преимущества — статичная разметка */
  carouselDots(document.querySelector('.adv-grid'));
  /* услуги — после загрузки из API */
  document.addEventListener('services-loaded', () => carouselDots(el('expGrid')));

  /* ============================================================
     4. Скрытие таб-бара при скролле вниз + scroll-spy
     ============================================================ */
  let lastY = 0, ticking = false;
  function onScroll() {
    const y = scrollY;
    if (Math.abs(y - lastY) > 8) {
      const menuOpen = document.getElementById('mMenu');
      const blocked = menuOpen && !menuOpen.hidden;
      const down = !blocked && y > 520 && y > lastY;
      tabbar.classList.toggle('is-hidden', down);
      if (bkBar) bkBar.classList.toggle('is-down', down); // sticky-бар уезжает вместе с таб-баром
      lastY = y;
    }
    ticking = false;
  }
  addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(onScroll); }
  }, { passive: true });

  /* scroll-spy: активная вкладка по секции в кадре */
  if (page === 'home') {
    const sections = ['cabins', 'services', 'booking', 'contact']
      .map((id) => el(id)).filter(Boolean);
    const setActive = (id) => {
      tabbar.querySelectorAll('.app-tab').forEach((t) => {
        t.classList.toggle('is-on', t.dataset.tab === id);
      });
    };
    const spy = new IntersectionObserver((entries) => {
      const visible = entries.filter((e) => e.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (visible) setActive(visible.target.id);
    }, { rootMargin: '-38% 0px -46% 0px', threshold: [0, 0.2, 0.6] });
    sections.forEach((s) => spy.observe(s));
    setActive('');
  } else {
    const setActive = (id) => {
      tabbar.querySelectorAll('.app-tab').forEach((t) => {
        t.classList.toggle('is-on', t.dataset.tab === id);
      });
    };
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) setActive(e.target.id); });
    }, { rootMargin: '-30% 0px -50% 0px' });
    ['book'].map((id) => el(id)).filter(Boolean).forEach((s) => spy.observe(s));
  }

  /* ============================================================
     5. Bottom-sheet панели: ручка + свайп вниз для закрытия
     ============================================================ */
  function makeSheet(panel, closeFn) {
    if (!panel || panel.querySelector('.sheet-grab')) return;
    const grab = document.createElement('div');
    grab.className = 'sheet-grab';
    grab.setAttribute('aria-hidden', 'true');
    panel.prepend(grab);

    let y0 = 0, dy = 0, dragging = false;
    grab.addEventListener('pointerdown', (e) => {
      dragging = true; y0 = e.clientY; dy = 0;
      panel.style.transition = 'none';
      grab.setPointerCapture(e.pointerId);
    });
    grab.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      dy = Math.max(0, e.clientY - y0);
      panel.style.transform = `translateY(${dy}px)`;
    });
    const release = () => {
      if (!dragging) return;
      dragging = false;
      panel.style.transition = '';
      panel.style.transform = '';
      if (dy > 110) closeFn();
    };
    grab.addEventListener('pointerup', release);
    grab.addEventListener('pointercancel', release);
  }

  const mMenu = el('mMenu');
  const burger = el('navBurger');
  if (mMenu && burger) {
    makeSheet(mMenu.querySelector('.m-menu-panel'), () => burger.click());
  }
  const srvModal = el('srvModal');
  if (srvModal) {
    makeSheet(srvModal.querySelector('.modal-card'), () => {
      srvModal.hidden = true;
      document.body.style.overflow = '';
    });
  }

  /* ============================================================
     6. БРОНИРОВАНИЕ «как в приложении»:
        sticky-бар с датами и суммой + bottom-sheet «Оформление»
     ============================================================ */
  const bkSection = document.querySelector('#booking, #book');
  const bkRight = document.querySelector('.bk-right');
  let bkBar = null, bkSheet = null, bkPanel = null;
  let bkState = null, bkPinned = false, bkInView = false, bkSheetOpen = false;
  let bkRightHome = null, bkRightNext = null;

  function overlayOpen() {
    const mm = el('mMenu'), sm = el('srvModal');
    return (mm && !mm.hidden) || (sm && !sm.hidden) || bkSheetOpen;
  }

  function updateBarVisibility() {
    if (!bkBar) return;
    bkBar.hidden = !(isPhone() && (bkInView || bkPinned) && !overlayOpen());
  }

  function renderBar(warn) {
    if (!bkBar) return;
    const t = el('bkBarTitle'), s = el('bkBarSub'), btn = el('bkBarBtn');
    const info = bkBar.querySelector('.bk-bar-info');
    info.classList.toggle('is-warn', !!warn);

    if (warn) {
      t.textContent = warn;
      s.textContent = 'свободные даты отмечены в календаре';
      btn.textContent = 'К датам';
      return;
    }
    if (bkState && bkState.checkIn && bkState.checkOut) {
      const n = bkState.nights;
      t.textContent = `${n} ${plural(n, ['ночь', 'ночи', 'ночей'])} · ${fmtRub(n * bkState.rate)}`;
      s.textContent = `${bkState.cabinName} · ${shortDate(bkState.checkIn)} → ${shortDate(bkState.checkOut)}`;
      btn.textContent = 'Оформить';
    } else if (bkState && bkState.checkIn) {
      t.textContent = `Заезд: ${shortDate(bkState.checkIn)}`;
      s.textContent = 'теперь выберите дату выезда';
      btn.textContent = 'К датам';
    } else {
      t.textContent = 'Выберите даты';
      s.textContent = 'заезд и выезд — в календаре ниже';
      btn.textContent = 'К датам';
    }
  }

  let warnTimer = null;
  function flashBarWarn(text) {
    renderBar(text || 'Сначала выберите даты');
    clearTimeout(warnTimer);
    warnTimer = setTimeout(() => renderBar(), 2400);
  }

  function openBkSheet() {
    if (!bkSheet || bkSheetOpen) return;
    bkSheet.hidden = false;
    bkSheetOpen = true;
    document.body.style.overflow = 'hidden';
    tabbar.classList.add('is-hidden');
    updateBarVisibility();
  }
  function closeBkSheet() {
    if (!bkSheet || !bkSheetOpen) return;
    bkSheet.hidden = true;
    bkSheetOpen = false;
    document.body.style.overflow = '';
    updateBarVisibility();
  }

  if (bkSection && bkRight) {
    bkRightHome = bkRight.parentNode;
    bkRightNext = bkRight.nextSibling;

    /* ----- bottom-sheet «Оформление брони» ----- */
    bkSheet = document.createElement('div');
    bkSheet.className = 'bk-sheet';
    bkSheet.id = 'bkSheet';
    bkSheet.hidden = true;
    bkSheet.innerHTML = `
      <div class="bk-sheet-backdrop" data-bks-close></div>
      <div class="bk-sheet-panel glass grain">
        <div class="bk-sheet-head">
          <b>Оформление брони</b>
          <button type="button" class="bk-sheet-x" data-bks-close aria-label="Закрыть">
            <svg viewBox="0 0 24 24" fill="none" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </div>
      </div>`;
    document.body.appendChild(bkSheet);
    bkPanel = bkSheet.querySelector('.bk-sheet-panel');
    makeSheet(bkPanel, closeBkSheet);
    bkSheet.addEventListener('click', (e) => {
      if (e.target.closest('[data-bks-close]')) closeBkSheet();
    });
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && bkSheetOpen) closeBkSheet();
    });

    /* ----- sticky-бар ----- */
    bkBar = document.createElement('div');
    bkBar.className = 'bk-bar';
    bkBar.id = 'bkBar';
    bkBar.hidden = true;
    bkBar.innerHTML = `
      <div class="bk-bar-info">
        <b id="bkBarTitle">Выберите даты</b>
        <span id="bkBarSub">заезд и выезд — в календаре ниже</span>
      </div>
      <button type="button" class="bk-bar-btn" id="bkBarBtn">К датам</button>`;
    document.body.appendChild(bkBar);

    el('bkBarBtn').addEventListener('click', () => {
      if (bkState && bkState.checkIn && bkState.checkOut) { openBkSheet(); return; }
      const cal = document.querySelector('.bk-left');
      if (cal) cal.scrollIntoView({ behavior: 'smooth', block: 'center' });
      flashBarWarn(bkState && bkState.checkIn ? 'Теперь выберите выезд' : 'Сначала выберите даты заезда');
    });

    /* бар виден, пока секция бронирования в кадре или даты уже выбраны */
    const barSpy = new IntersectionObserver((entries) => {
      entries.forEach((e) => { bkInView = e.isIntersecting; });
      updateBarVisibility();
    }, { rootMargin: '-12% 0px -12% 0px', threshold: [0, 0.15, 0.5] });
    barSpy.observe(bkSection);

    /* ----- синхронизация с booking.js ----- */
    document.addEventListener('bk-update', (e) => {
      bkState = e.detail || null;
      bkPinned = !!(bkState && bkState.checkIn && bkState.checkOut);
      // реальное состояние важнее предупреждения — сбрасываем подсветку
      clearTimeout(warnTimer);
      warnTimer = null;
      renderBar();
      updateBarVisibility();
    });
    document.addEventListener('bk-booked', () => {
      bkPinned = false;
      clearTimeout(warnTimer);
      warnTimer = null;
      renderBar();
      updateBarVisibility();
      setTimeout(() => closeBkSheet(), 2600); // дать прочитать подтверждение
    });

    /* ----- раскладка: на телефоне форма уезжает в bottom-sheet ----- */
    function layoutBooking() {
      if (!bkRight || !bkPanel || !bkRightHome) return;
      if (isPhone()) {
        if (bkRight.parentElement !== bkPanel) {
          bkPanel.appendChild(bkRight);
          bkRight.classList.add('on'); // reveal внутри скрытого sheet — показать сразу
        }
      } else {
        if (bkRight.parentElement !== bkRightHome) {
          bkRightHome.insertBefore(bkRight, bkRightNext);
        }
        closeBkSheet();
      }
      updateBarVisibility();
    }
    layoutBooking();

    let rsTimer = null;
    addEventListener('resize', () => {
      clearTimeout(rsTimer);
      rsTimer = setTimeout(layoutBooking, 180);
    });
  }

  /* ============================================================
     7. Свайп месяцев календаря (влево/вправо)
     ============================================================ */
  const bkMonths = el('bkMonths');
  if (bkMonths) {
    let sx = 0, sy = 0;
    bkMonths.addEventListener('touchstart', (e) => {
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
    }, { passive: true });
    bkMonths.addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        const target = dx < 0 ? el('bkNext') : el('bkPrev');
        if (target) target.click();
      }
    }, { passive: true });
  }
})();
