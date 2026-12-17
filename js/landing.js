/* Barn Terskol — interactions: reveal, scene dim, terskol (parallax/snow/counters), stars, dynamic data */

// ---------- 0a. Мобильное меню (бургер) ----------
const burger = document.getElementById('navBurger');
const mMenu = document.getElementById('mMenu');
if (burger && mMenu) {
  const menuOpen = (on) => {
    mMenu.hidden = !on;
    burger.classList.toggle('is-open', on);
    burger.setAttribute('aria-expanded', String(on));
    document.body.style.overflow = on ? 'hidden' : '';
  };
  burger.addEventListener('click', () => menuOpen(mMenu.hidden));
  mMenu.addEventListener('click', (e) => {
    if (e.target.closest('[data-mm-close]') || e.target.closest('a')) menuOpen(false);
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !mMenu.hidden) menuOpen(false); });
}

// ---------- 0b. Навигация: стекло при скролле + подсветка активной секции ----------
const siteNav = document.getElementById('siteNav');
if (siteNav) {
  const navScrolled = () => siteNav.classList.toggle('is-scrolled', scrollY > 40);
  addEventListener('scroll', navScrolled, { passive: true });
  navScrolled();

  // янтарная линия прогресса чтения по нижней кромке деки
  const navProgress = document.getElementById('navProgress');
  if (navProgress) {
    const paintProgress = () => {
      const max = document.documentElement.scrollHeight - innerHeight;
      const p = max > 0 ? Math.min(scrollY / max, 1) : 0;
      navProgress.style.transform = `scaleX(${p})`;
    };
    addEventListener('scroll', paintProgress, { passive: true });
    addEventListener('resize', paintProgress, { passive: true });
    paintProgress();
  }

  const navLinks = Array.from(document.querySelectorAll('.nav-links a[data-spy]'));
  if (navLinks.length) {
    const spySections = navLinks
      .map((a) => document.getElementById(a.dataset.spy))
      .filter(Boolean);
    const setActive = (id) => navLinks.forEach((a) => a.classList.toggle('is-active', a.dataset.spy === id));
    const nspy = new IntersectionObserver((entries) => {
      const visible = entries.filter((e) => e.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (visible) setActive(visible.target.id);
    }, { rootMargin: '-40% 0px -50% 0px', threshold: [0, 0.25, 0.6] });
    spySections.forEach((s) => nspy.observe(s));
  }
}

// ---------- 0. Форматирование ----------
const fmtRub = (n) => n.toLocaleString('ru-RU') + ' ₽';

// ---------- 1. Появление при скролле (fade-in + slide-up, каскад через --d) ----------
const io = new IntersectionObserver((entries) => {
  entries.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add('on'); io.unobserve(e.target); }
  });
}, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
document.querySelectorAll('.reveal').forEach((el) => io.observe(el));

// ---------- 2. Затемнение сцены при наведении на карточку домика ----------
const grid = document.getElementById('cabinGrid');
if (grid) {
  grid.addEventListener('mouseover', (e) => { if (e.target.closest('.cabin-card')) grid.classList.add('dimmed'); });
  grid.addEventListener('mouseout',  (e) => { if (e.target.closest('.cabin-card')) grid.classList.remove('dimmed'); });
}

// ---------- 3. Терскол: параллакс панорамы ----------
const tsImg = document.getElementById('tsImg');
if (tsImg && matchMedia('(prefers-reduced-motion: no-preference)').matches) {
  const par = tsImg.closest('.ts-par');
  let ticking = false;
  const update = () => {
    const r = par.getBoundingClientRect();
    const progress = Math.min(Math.max((innerHeight - r.top) / (innerHeight + r.height), 0), 1);
    tsImg.style.transform = `translateY(${(progress - 0.5) * 90}px) scale(1.02)`;
    ticking = false;
  };
  addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
  update();
}

// ---------- 4. Терскол: падающий снег на canvas (только десктоп, на телефоне убран) ----------
const tsSnow = document.getElementById('tsSnow');
const isMobileViewport = matchMedia('(max-width: 768px)').matches;
if (tsSnow && !isMobileViewport && matchMedia('(prefers-reduced-motion: no-preference)').matches) {
  const ctx = tsSnow.getContext('2d');
  let W = 0, H = 0, flakes = [];
  const resize = () => {
    W = tsSnow.width = tsSnow.offsetWidth;
    H = tsSnow.height = tsSnow.offsetHeight;
  };
  resize();
  addEventListener('resize', resize);
  const N = Math.min(70, Math.round(innerWidth / 22));
  for (let i = 0; i < N; i++) {
    flakes.push({
      x: Math.random() * 1,            // доля ширины
      y: Math.random(),                // доля высоты
      r: 0.8 + Math.random() * 2.4,
      sp: 0.35 + Math.random() * 0.75, // скорость падения
      dx: -0.3 + Math.random() * 0.6,  // снос ветром
      ph: Math.random() * Math.PI * 2  // фаза покачивания
    });
  }
  let t = 0;
  (function snowLoop() {
    t += 0.016;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(220, 233, 247, 0.75)';
    for (const f of flakes) {
      f.y += f.sp / 900;
      if (f.y > 1.04) { f.y = -0.04; f.x = Math.random(); }
      const x = f.x * W + Math.sin(t * 0.9 + f.ph) * 18;
      const y = f.y * H;
      ctx.globalAlpha = 0.30 + 0.45 * (f.r / 3.2);
      ctx.beginPath();
      ctx.arc(x, y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(snowLoop);
  })();
}

// ---------- 5. Терскол: счётчики высот ----------
function animateCounters() {
  document.querySelectorAll('.ts-counter b[data-count]').forEach((el) => {
    const target = Number(el.dataset.count);
    const dur = 1900;
    const t0 = performance.now();
    const ease = (x) => 1 - Math.pow(1 - x, 3);
    const tick = (now) => {
      const p = Math.min((now - t0) / dur, 1);
      const v = Math.round(target * ease(p));
      el.innerHTML = v.toLocaleString('ru-RU') + (target >= 100 ? '<small>м</small>' : '');
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
const tsCounterHost = document.querySelector('.ts-counters');
if (tsCounterHost) {
  const cio = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) { animateCounters(); cio.disconnect(); }
    });
  }, { threshold: 0.4 });
  cio.observe(tsCounterHost);
}

// ---------- 6. Звёздное небо в финальном блоке ----------
const stars = document.getElementById('stars');
if (stars) {
  const N = 110;
  for (let i = 0; i < N; i++) {
    const s = document.createElement('i');
    const size = Math.random() < 0.85 ? 1.6 : 2.8;
    s.style.cssText =
      `left:${Math.random() * 100}%;top:${Math.random() * 62}%;` +
      `width:${size}px;height:${size}px;` +
      `animation-delay:${(Math.random() * 3.5).toFixed(2)}s;` +
      `animation-duration:${(2.2 + Math.random() * 3).toFixed(2)}s;`;
    stars.appendChild(s);
  }
}

// ---------- 7. Лёгкий параллакс фона hero ----------
const heroImg = document.querySelector('.hero-bg img');
if (heroImg && matchMedia('(prefers-reduced-motion: no-preference)').matches) {
  addEventListener('scroll', () => {
    const y = Math.min(scrollY, innerHeight);
    heroImg.style.transform = `scale(1.06) translateY(${y * 0.12}px)`;
  }, { passive: true });
}

/* ============================================================
   8. ДИНАМИЧЕСКИЕ ДАННЫЕ: барны + услуги из API
   ============================================================ */

async function renderCabins() {
  const grid = document.getElementById('cabinGrid');
  if (!grid) return;
  let cabins = [];
  try {
    cabins = await (await fetch('/api/cabins')).json();
  } catch {
    cabins = (window.BT_DEFAULTS && window.BT_DEFAULTS.cabins) || [];
    if (!cabins.length) return;
  }
  cabins.forEach((c) => {
    c.image_url = String(c.image_url || '').replace(/^\//, '');
    c.gallery = (c.gallery || []).map((g) => String(g).replace(/^\//, ''));
  });

  grid.innerHTML = cabins.map((c, i) => `
    <a class="cabin-card reveal" href="barn.html?id=${c.id}" style="--d:${(i * 0.12).toFixed(2)}s" data-id="${c.id}" aria-label="${c.name} — подробнее">
      <div class="cabin-photo">
        <span class="sticker sticker-price">${fmtRub(c.price_per_night)} / ночь</span>
        <span class="sticker sticker-cap">до ${c.capacity} гостей</span>
        <img src="${c.image_url}" alt="${c.name}" loading="lazy">
        <div class="cabin-info">
          <h3>${c.name}</h3>
          <span class="type">${c.type}</span>
          <div class="meta">${c.area} м² · комфорт ${c.capacity_comfort} чел.</div>
          <div class="cabin-price-line">
            <span class="cabin-price">${fmtRub(c.price_per_night)}<small> / ночь</small></span>
            <span class="meta">до ${c.capacity} гостей</span>
          </div>
        </div>
        <span class="cabin-more">Смотреть домик
          <svg viewBox="0 0 24 24" fill="none" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
        </span>
      </div>
    </a>`).join('');

  grid.querySelectorAll('.reveal').forEach((el) => io.observe(el));
  window.barnData = window.barnData || {};
  window.barnData.cabins = cabins;
  document.dispatchEvent(new CustomEvent('cabins-loaded'));
}

async function renderServices() {
  const wrap = document.getElementById('expGrid');
  if (!wrap) return;
  let services = [];
  try {
    services = await (await fetch('/api/services')).json();
  } catch {
    services = (window.BT_DEFAULTS && window.BT_DEFAULTS.services) || [];
    if (!services.length) return;
  }
  services.forEach((s) => { s.image_url = String(s.image_url || '').replace(/^\//, ''); });

  wrap.innerHTML = services.map((s, i) => `
    <article class="exp-card glass reveal" style="--d:${(i * 0.14).toFixed(2)}s">
      <div class="exp-photo">
        <img src="${s.image_url}" alt="${s.name}" loading="lazy">
        <span class="exp-price">${fmtRub(s.price)}<small> · ${s.price_unit}</small></span>
      </div>
      <div class="exp-body">
        <h3>${s.name}</h3>
        <p>${s.description}</p>
        <button class="exp-cta" data-service="${s.id}" data-name="${s.name}" data-price="${fmtRub(s.price)}" data-unit="${s.price_unit}">
          Заказать
          <svg viewBox="0 0 24 24" fill="none" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
        </button>
      </div>
    </article>`).join('');

  wrap.querySelectorAll('.reveal').forEach((el) => io.observe(el));
  window.barnData = window.barnData || {};
  window.barnData.services = services;
  document.dispatchEvent(new CustomEvent('services-loaded'));

  // Модалка заявки на услугу
  const modal = document.getElementById('srvModal');
  if (!modal) return;
  const mTitle = document.getElementById('srvTitle');
  const mPrice = document.getElementById('srvPrice');
  const mUnit  = document.getElementById('srvUnit');
  const mName  = document.getElementById('srvName');
  const mPhone = document.getElementById('srvPhone');
  const mComment = document.getElementById('srvComment');
  const mMsg = document.getElementById('srvMsg');
  let currentServiceId = null;

  // маска телефона +7 (XXX) XXX-XX-XX
  mPhone.addEventListener('input', () => {
    let d = mPhone.value.replace(/\D/g, '');
    if (d.startsWith('8')) d = '7' + d.slice(1);
    if (!d.startsWith('7')) d = '7' + d;
    d = d.slice(0, 11);
    let out = '+7';
    if (d.length > 1) out += ' (' + d.slice(1, 4);
    if (d.length >= 4) out += ') ' + d.slice(4, 7);
    if (d.length >= 7) out += '-' + d.slice(7, 9);
    if (d.length >= 9) out += '-' + d.slice(9, 11);
    mPhone.value = out;
  });

  wrap.addEventListener('click', (e) => {
    const btn = e.target.closest('.exp-cta');
    if (!btn) return;
    currentServiceId = Number(btn.dataset.service);
    mTitle.textContent = btn.dataset.name;
    mPrice.textContent = btn.dataset.price;
    mUnit.textContent = ' · ' + btn.dataset.unit;
    mMsg.hidden = true;
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    setTimeout(() => mName.focus(), 60);
  });

  modal.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) {
      modal.hidden = true;
      document.body.style.overflow = '';
    }
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.hidden) { modal.hidden = true; document.body.style.overflow = ''; }
  });

  document.getElementById('srvSubmit').addEventListener('click', async () => {
    const btn = document.getElementById('srvSubmit');
    btn.disabled = true;
    try {
      const r = await fetch('/api/service-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service_id: currentServiceId,
          guest_name: mName.value.trim(),
          guest_phone: mPhone.value.trim(),
          comment: mComment.value.trim()
        })
      });
      const data = await r.json();
      mMsg.hidden = false;
      mMsg.className = 'bk-msg ' + (r.ok ? 'ok' : 'err');
      mMsg.textContent = data.message || data.error;
      if (r.ok) {
        mName.value = mPhone.value = mComment.value = '';
        setTimeout(() => { modal.hidden = true; document.body.style.overflow = ''; }, 2200);
      }
    } catch {
      mMsg.hidden = false;
      mMsg.className = 'bk-msg err';
      mMsg.textContent = 'Не получилось отправить онлайн. Позвоните +7 999 889-15-01 или напишите в Telegram @tau_elbrus_barnterskol — ответим сразу.';
    } finally {
      btn.disabled = false;
    }
  });
}

renderCabins();
renderServices();
