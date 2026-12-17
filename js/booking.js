/* Barn Terskol — календарь занятости + бронирование */
(() => {
  const CABIN_ID_DEFAULT = 1;
  const MIN_NIGHTS = 2;

  const el = (id) => document.getElementById(id);
  // Режим страницы домика: на /barn.html календарь только для барна из ?id=N
  const FIXED_CABIN = location.pathname.endsWith('/barn.html')
    ? (Number(new URLSearchParams(location.search).get('id')) || 1)
    : (document.body.dataset.cabinId ? Number(document.body.dataset.cabinId) : null);
  const bkCabins = el('bkCabins'), bkMonths = el('bkMonths');
  const bkIn = el('bkIn'), bkOut = el('bkOut'), bkGuests = el('bkGuests');
  const bkName = el('bkName'), bkPhone = el('bkPhone');
  const bkNights = el('bkNights'), bkRate = el('bkRate'), bkSum = el('bkSum');
  const bkSubmit = el('bkSubmit'), bkMsg = el('bkMsg');
  const bkSteps = el('bkSteps');
  const bkStepName = el('bkStepName');

  const MONTHS_SHORT = ['янв','фев','мар','апр','мая','июн','июл','авг','сен','окт','ноя','дек'];
  const shortDate = (s) => {
    if (!s) return '';
    const [y, m, d] = s.split('-').map(Number);
    return `${d} ${MONTHS_SHORT[m - 1]}`;
  };

  const fmtRub = (n) => n.toLocaleString('ru-RU') + ' ₽';
  const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  const WD = ['пн','вт','ср','чт','пт','сб','вс'];

  const state = {
    cabins: [],
    cabinId: FIXED_CABIN || CABIN_ID_DEFAULT,
    busy: new Set(),          // 'YYYY-MM-DD' — занятые ночи
    viewYear: 0, viewMonth: 0, // месяц слева
    checkIn: null, checkOut: null,
    loadingBusy: false
  };

  // ---------- утилиты дат (локальное время) ----------
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const nightsBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
  const todayIso = () => iso(new Date());

  function formatRu(isoStr) {
    if (!isoStr) return '—';
    const d = parse(isoStr);
    const months = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
  }

  // ---------- данные ----------
  async function loadCabins() {
    let cabins = (window.barnData && window.barnData.cabins) || [];
    if (!cabins.length) {
      try { cabins = await (await fetch('/api/cabins')).json(); }
      catch { cabins = (window.BT_DEFAULTS && window.BT_DEFAULTS.cabins) || []; }
      if (!cabins.length) { bkCabins.innerHTML = '<span class="bk-err">Не удалось загрузить домики</span>'; return; }
    }
    state.cabins = cabins;
    if (bkCabins) {
      bkCabins.innerHTML = cabins.map((c) => `
        <button type="button" class="bk-cabin glass${c.id === state.cabinId ? ' is-on' : ''}" data-id="${c.id}">
          <img src="${String(c.image_url || '').replace(/^\//, '')}" alt="" loading="lazy">
          <b>${c.name.replace(/^Барн\s*/, '')}</b>
          <span>${fmtRub(c.price_per_night)} / ночь · до ${c.capacity} чел.</span>
        </button>`).join('');
    }
    updateCabinDependent();
    updateSteps();
  }

  async function loadBusy() {
    state.loadingBusy = true;
    try {
      const r = await fetch(`/api/cabins/${state.cabinId}/busy`);
      const data = await r.json();
      state.busy = new Set();
      for (const { from, to } of data.busy) {
        // ночь from занята до ночи to-1 (выездной день свободен)
        let d = parse(from);
        const end = parse(to);
        while (d < end) { state.busy.add(iso(d)); d = addDays(d, 1); }
      }
    } catch { /* при ошибке считаем всё свободным — сервер повторно проверит */ }
    state.loadingBusy = false;
    renderCalendar();
    recalc();
  }

  // ---------- выбор домика ----------
  function updateCabinDependent() {
    const c = state.cabins.find((x) => x.id === state.cabinId);
    if (!c) return;
    bkRate.textContent = fmtRub(c.price_per_night);
    const prev = bkGuests.value ? Number(bkGuests.value) : Math.min(2, c.capacity);
    bkGuests.innerHTML = '';
    for (let i = 1; i <= c.capacity; i++) {
      const o = document.createElement('option');
      o.value = i; o.textContent = i + (i === c.capacity_comfort ? ' (комфорт)' : '');
      bkGuests.appendChild(o);
    }
    bkGuests.value = String(Math.min(prev, c.capacity) || 1);
    recalc();
  }

  if (bkCabins) bkCabins.addEventListener('click', (e) => {
    const btn = e.target.closest('.bk-cabin');
    if (!btn || Number(btn.dataset.id) === state.cabinId) return;
    state.cabinId = Number(btn.dataset.id);
    bkCabins.querySelectorAll('.bk-cabin').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.id) === state.cabinId));
    // смена домика сбрасывает выбор дат
    state.checkIn = state.checkOut = null;
    updateCabinDependent();
    loadBusy();
  });

  // ---------- шаги конструктора 01-Домик → 02-Даты → 03-Гости ----------
  function updateSteps() {
    if (!bkSteps) return;
    const c = state.cabins.find((x) => x.id === state.cabinId);
    const cabinEl = el('bkStepCabin');
    if (c && cabinEl) cabinEl.textContent = `${c.name.replace(/^Барн\s*/, '')} · ${fmtRub(c.price_per_night)}/ночь`;

    const s1 = bkSteps.querySelector('[data-step="1"]');
    const s2 = bkSteps.querySelector('[data-step="2"]');
    const s3 = bkSteps.querySelector('[data-step="3"]');
    if (s1) s1.classList.add('is-done');

    const both = !!(state.checkIn && state.checkOut);
    if (s2) s2.classList.toggle('is-done', both);
    if (s2) s2.classList.toggle('is-on', !!state.checkIn && !state.checkOut);
    const dEl = el('bkStepDates');
    if (dEl) {
      dEl.textContent = both
        ? `${shortDate(state.checkIn)} → ${shortDate(state.checkOut)}`
        : (state.checkIn ? `заезд ${shortDate(state.checkIn)} — выберите выезд` : 'выберите заезд и выезд');
    }

    const guests = Number(bkGuests.value) || 0;
    const formOk = bkName.value.trim().length >= 2 && /^\+7 \(\d{3}\) \d{3}-\d{2}-\d{2}$/.test(bkPhone.value.trim());
    if (s3) s3.classList.toggle('is-on', both);
    if (s3) s3.classList.toggle('is-done', both && formOk);
    const gEl = el('bkStepGuests');
    if (gEl) gEl.textContent = both
      ? `${guests} ${plural(guests, ['гость', 'гостя', 'гостей'])} · ${bkName.value.trim() || 'укажите имя'}`
      : 'кто едет';

    if (bkStepName) {
      bkStepName.textContent = c
        ? `${c.name.replace(/^Барн\s*/, '')} · ${both ? shortDate(state.checkIn) + ' → ' + shortDate(state.checkOut) : 'даты не выбраны'}`
        : 'заполните — и бронь ваша';
    }
  }

  // клик по шагу — плавный переход к нужной части конструктора
  if (bkSteps) bkSteps.addEventListener('click', (e) => {
    const st = e.target.closest('.bk-step');
    if (!st) return;
    const step = st.dataset.step;
    if (step === '1') bkCabins.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (step === '2') bkMonths.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (step === '3') {
      if (!state.checkIn || !state.checkOut) {
        showMsg('err', 'Сначала выберите даты заезда и выезда.', 3200);
        bkMonths.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      bkName.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => bkName.focus({ preventScroll: true }), 450);
    }
  });

  // ---------- календарь ----------
  function monthDays(y, m) { return new Date(y, m + 1, 0).getDate(); }

  function monthCard(y, m) {
    const card = document.createElement('div');
    card.className = 'bk-month';
    const label = document.createElement('div');
    label.className = 'bk-month-name';
    label.textContent = `${MONTHS[m]} ${y}`;
    card.appendChild(label);

    const grid = document.createElement('div');
    grid.className = 'bk-grid';
    for (const w of WD) {
      const c = document.createElement('span');
      c.className = 'bk-wd'; c.textContent = w;
      grid.appendChild(c);
    }
    const first = new Date(y, m, 1);
    let shift = (first.getDay() + 6) % 7; // Пн = 0
    for (let i = 0; i < shift; i++) grid.appendChild(document.createElement('i'));

    const tIso = todayIso();
    for (let day = 1; day <= monthDays(y, m); day++) {
      const dIso = iso(new Date(y, m, day));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bk-day';
      btn.textContent = day;
      btn.dataset.date = dIso;

      const past = dIso < tIso;
      const busy = state.busy.has(dIso);
      if (past) btn.classList.add('is-past');
      else if (busy) btn.classList.add('is-busy');
      if (state.checkIn === dIso || state.checkOut === dIso) btn.classList.add('is-edge');
      if (state.checkIn && state.checkOut && dIso > state.checkIn && dIso < state.checkOut) btn.classList.add('is-range');
      if (dIso === tIso) btn.classList.add('is-today');
      if (!past && !busy) btn.classList.add('is-free');

      grid.appendChild(btn);
    }
    card.appendChild(grid);
    return card;
  }

  function renderCalendar() {
    if (!state.viewYear) {
      const n = new Date();
      state.viewYear = n.getFullYear(); state.viewMonth = n.getMonth();
    }
    const y = state.viewYear, m = state.viewMonth;
    const m2 = (m + 1) % 12, y2 = y + (m + 1 === 12 ? 1 : 0);
    bkMonths.innerHTML = '';
    bkMonths.appendChild(monthCard(y, m));
    if (window.innerWidth > 860) bkMonths.appendChild(monthCard(y2, m2));
  }

  function shiftMonth(delta) {
    let m = state.viewMonth + delta, y = state.viewYear;
    if (m < 0) { m = 11; y--; }
    if (m > 11) { m = 0; y++; }
    state.viewMonth = m; state.viewYear = y;
    renderCalendar();
  }
  el('bkPrev').addEventListener('click', () => shiftMonth(-1));
  el('bkNext').addEventListener('click', () => shiftMonth(1));
  addEventListener('resize', () => renderCalendar());

  // ---------- клик по дате ----------
  bkMonths.addEventListener('click', (e) => {
    const btn = e.target.closest('.bk-day');
    if (!btn) return;
    const dIso = btn.dataset.date;
    const past = dIso < todayIso();
    const busy = state.busy.has(dIso);

    if (past) return;

    // повторный клик по заезду — сброс
    if (state.checkIn === dIso) { state.checkIn = state.checkOut = null; renderCalendar(); recalc(); return; }

    if (!state.checkIn || (state.checkIn && state.checkOut)) {
      // начинаем новый выбор
      if (busy) return flashBusy(btn);
      state.checkIn = dIso; state.checkOut = null;
      renderCalendar(); recalc();
      return;
    }

    // выбран второй конец диапазона
    if (dIso <= state.checkIn) { state.checkIn = busy ? state.checkIn : dIso; state.checkOut = null; renderCalendar(); recalc(); return; }
    if (busy) return flashBusy(btn);

    // все ночи между заездом и выездом должны быть свободны
    let d = parse(state.checkIn);
    let ok = true;
    while (d < parse(dIso)) { if (state.busy.has(iso(d))) { ok = false; break; } d = addDays(d, 1); }
    const n = nightsBetween(state.checkIn, dIso);
    if (!ok) {
      flashBusy(btn, 'В этом диапазоне есть занятые ночи — выберите другой выезд.');
      state.checkIn = dIso; state.checkOut = null;
      renderCalendar(); recalc();
      return;
    }
    if (n < MIN_NIGHTS) { flashBusy(btn, `Минимум ${MIN_NIGHTS} ночи — выберите более поздний выезд.`); return; }

    state.checkOut = dIso;
    renderCalendar(); recalc();
  });

  let flashTimer = null;
  function flashBusy(btn, text) {
    document.querySelectorAll('.bk-flash').forEach((b) => b.classList.remove('bk-flash'));
    btn.classList.add('bk-flash');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => btn.classList.remove('bk-flash'), 900);
    if (text) showMsg('err', text, 3200);
  }

  // ---------- расчёт ----------
  function recalc() {
    bkIn.textContent = formatRu(state.checkIn);
    bkOut.textContent = formatRu(state.checkOut);
    const c = state.cabins.find((x) => x.id === state.cabinId);
    if (!c) return;
    if (state.checkIn && state.checkOut) {
      const n = nightsBetween(state.checkIn, state.checkOut);
      bkNights.textContent = n + ' ' + plural(n, ['ночь', 'ночи', 'ночей']);
      bkSum.textContent = fmtRub(n * c.price_per_night);
    } else {
      bkNights.textContent = state.checkIn ? 'выберите выезд' : '0 ночей';
      bkSum.textContent = '—';
    }
    // событие для мобильного «app-режима» бронирования (sticky-бар + bottom-sheet)
    updateSteps();
    document.dispatchEvent(new CustomEvent('bk-update', { detail: {
      cabinId: state.cabinId,
      cabinName: c.name.replace(/^Барн\s*/, ''),
      rate: c.price_per_night,
      checkIn: state.checkIn,
      checkOut: state.checkOut,
      nights: state.checkIn && state.checkOut ? nightsBetween(state.checkIn, state.checkOut) : 0
    }}));
  }
  const plural = (n, forms) => forms[n % 10 === 1 && n % 100 !== 11 ? 0 : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? 1 : 2];

  // ---------- маска телефона +7 (XXX) XXX-XX-XX ----------
  function maskPhone(input) {
    input.addEventListener('input', () => {
      let d = input.value.replace(/\D/g, '');
      if (d.startsWith('8')) d = '7' + d.slice(1);
      if (!d.startsWith('7')) d = '7' + d;
      d = d.slice(0, 11);
      let out = '+7';
      if (d.length > 1) out += ' (' + d.slice(1, 4);
      if (d.length >= 4) out += ') ' + d.slice(4, 7);
      if (d.length >= 7) out += '-' + d.slice(7, 9);
      if (d.length >= 9) out += '-' + d.slice(9, 11);
      input.value = out;
    });
  }
  maskPhone(bkPhone);
  bkName.addEventListener('input', updateSteps);
  bkPhone.addEventListener('input', updateSteps);
  bkGuests.addEventListener('change', updateSteps);

  // ---------- отправка ----------
  function showMsg(type, text, hideAfter) {
    bkMsg.hidden = false;
    bkMsg.className = 'bk-msg ' + type;
    bkMsg.textContent = text;
    if (hideAfter) setTimeout(() => { bkMsg.hidden = true; }, hideAfter);
  }

  bkSubmit.addEventListener('click', async () => {
    if (!state.checkIn || !state.checkOut) return showMsg('err', 'Сначала выберите даты заезда и выезда в календаре.', 4000);
    const name = bkName.value.trim();
    if (name.length < 2) return showMsg('err', 'Укажите имя.', 4000);
    const phone = bkPhone.value.trim();
    if (!/^\+7 \(\d{3}\) \d{3}-\d{2}-\d{2}$/.test(phone)) return showMsg('err', 'Введите телефон полностью: +7 (999) 123-45-67.', 4000);

    bkSubmit.disabled = true;
    showMsg('ok', 'Отправляем бронь…');
    try {
      const r = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cabin_id: state.cabinId,
          guest_name: name,
          guest_phone: phone,
          guests: Number(bkGuests.value),
          check_in_date: state.checkIn,
          check_out_date: state.checkOut
        })
      });
      const data = await r.json();
      if (r.ok) {
        showMsg('ok', data.message + ' Мы свяжемся с вами для подтверждения.');
        state.checkIn = state.checkOut = null;
        bkName.value = bkPhone.value = '';
        renderCalendar(); recalc();
        loadBusy(); // обновить занятость
        document.dispatchEvent(new CustomEvent('bk-booked'));
      } else {
        showMsg('err', data.error || 'Не удалось создать бронь.');
        if (r.status === 409) loadBusy();
      }
    } catch {
      showMsg('err', 'Не получилось отправить онлайн. Позвоните +7 999 889-15-01 или напишите в Telegram @tau_elbrus_barnterskol — подтвердим бронь сразу.');
    } finally {
      bkSubmit.disabled = false;
    }
  });

  // ---------- старт ----------
  document.addEventListener('cabins-loaded', () => { loadCabins(); }, { once: true });
  loadCabins();
  loadBusy();
})();
