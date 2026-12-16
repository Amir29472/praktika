/* Barn Terskol — админ-панель: логин, обзор, брони, заявки, цены */
(() => {
  const el = (id) => document.getElementById(id);
  const fmtRub = (n) => Number(n).toLocaleString('ru-RU') + ' ₽';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const H = 'x-requested-with';

  // ---------- API-обёртка ----------
  async function api(path, opts = {}) {
    const headers = opts.body ? { 'Content-Type': 'application/json', [H]: 'barn-admin' } : { [H]: 'barn-admin' };
    const r = await fetch(path, { ...opts, headers, credentials: 'same-origin' });
    let data = null;
    try { data = await r.json(); } catch {}
    if (r.status === 401) { showLogin(); throw new Error(data?.error || 'Требуется авторизация'); }
    if (!r.ok) throw new Error(data?.error || 'Ошибка запроса');
    return data;
  }

  // ---------- переключение экранов ----------
  function showLogin() { el('loginScreen').hidden = false; el('app').hidden = true; }
  function showApp()   { el('loginScreen').hidden = true; el('app').hidden = false; refreshAll(); }

  // ---------- тост ----------
  let toastTimer;
  function toast(text, isErr = false) {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = text;
    t.classList.toggle('err', isErr);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  // ---------- вкладки ----------
  el('adTabs').addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (!tab) return;
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('is-on', t === tab));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('is-on', p.id === 'panel-' + tab.dataset.tab));
  });

  // ---------- вход ----------
  async function tryLogin() {
    const btn = el('loginBtn'), msg = el('loginMsg');
    btn.disabled = true;
    msg.hidden = true;
    try {
      const r = await fetch('/api/admin/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', [H]: 'barn-admin' },
        body: JSON.stringify({ password: el('loginPass').value })
      });
      const data = await r.json();
      if (r.ok) { el('loginPass').value = ''; showApp(); }
      else {
        msg.hidden = false; msg.className = 'ad-msg err';
        msg.textContent = data.error + (data.attemptsLeft != null ? ` · осталось попыток: ${data.attemptsLeft}` : '');
      }
    } catch {
      msg.hidden = false; msg.className = 'ad-msg err'; msg.textContent = 'Сервер недоступен.';
    } finally { btn.disabled = false; }
  }
  el('loginBtn').addEventListener('click', tryLogin);
  el('loginPass').addEventListener('keydown', (e) => { if (e.key === 'Enter') tryLogin(); });

  el('logoutBtn').addEventListener('click', async () => {
    try { await api('/api/admin/logout', { method: 'POST', body: '{}' }); } catch {}
    showLogin();
  });
  el('exportBtn').addEventListener('click', () => { location.href = '/api/admin/bookings/export'; });

  // ---------- обзор ----------
  async function renderStats() {
    const s = await api('/api/admin/stats');
    const money = (n) => fmtRub(n);
    el('statGrid').innerHTML = `
      <div class="stat glass"><span>Активных броней</span><b>${s.activeBookings}</b></div>
      <div class="stat stat-ice glass"><span>Предстоящих заездов</span><b>${s.upcomingBookings}</b></div>
      <div class="stat glass"><span>Выручка (активные)</span><b>${money(s.revenue)}</b></div>
      <div class="stat stat-ice glass"><span>Новых заявок</span><b>${s.newRequests}</b></div>`;
    el('byCabinTable').innerHTML = `
      <thead><tr><th>Домик</th><th>Броней</th><th>Выручка</th></tr></thead>
      <tbody>${s.byCabin.map((c) => `
        <tr><td class="cell-main">${esc(c.name)}</td><td>${c.count}</td><td class="money">${fmtRub(c.revenue)}</td></tr>`).join('')}
      </tbody>`;
  }

  // ---------- брони ----------
  async function renderBookings() {
    const params = new URLSearchParams();
    if (el('fCabin').value) params.set('cabin_id', el('fCabin').value);
    if (el('fStatus').value) params.set('status', el('fStatus').value);
    if (el('fQuery').value.trim()) params.set('q', el('fQuery').value.trim());
    const rows = await api('/api/admin/bookings?' + params.toString());

    el('bookingsTable').innerHTML = `
      <thead><tr><th>#</th><th>Домик</th><th>Гость</th><th>Даты</th><th>Гостей</th><th>Сумма</th><th>Статус</th><th></th></tr></thead>
      <tbody>${rows.length ? rows.map((b) => `
        <tr>
          <td>${b.id}</td>
          <td class="cell-main">${esc(b.cabin_name)}</td>
          <td><span class="cell-main">${esc(b.guest_name)}</span><span class="cell-sub">${esc(b.guest_phone)}</span></td>
          <td class="cell-sub">${b.check_in_date} → ${b.check_out_date}<br>${b.nights} ноч. · ${b.guests} чел.</td>
          <td class="money">${fmtRub(b.total_price)}</td>
          <td><span class="badge ${b.status}">${b.status === 'active' ? 'активна' : 'отменена'}</span></td>
          <td><div class="row-actions">
            ${b.status === 'active'
              ? `<button class="btn-sm danger" data-cancel="${b.id}">Отменить</button>`
              : `<button class="btn-sm ok" data-restore="${b.id}">Вернуть</button>`}
            <button class="btn-sm danger" data-del="${b.id}">Удалить</button>
          </div></td>
        </tr>`).join('') : '<tr><td colspan="8" class="empty">Броней не найдено</td></tr>'}
      </tbody>`;
  }

  el('bookingsTable').addEventListener('click', async (e) => {
    const cancel = e.target.closest('[data-cancel]');
    const restore = e.target.closest('[data-restore]');
    const del = e.target.closest('[data-del]');
    try {
      if (cancel) { await api(`/api/admin/bookings/${cancel.dataset.cancel}`, { method: 'PATCH', body: JSON.stringify({ status: 'cancelled' }) }); toast('Бронь отменена'); }
      else if (restore) { await api(`/api/admin/bookings/${restore.dataset.restore}`, { method: 'PATCH', body: JSON.stringify({ status: 'active' }) }); toast('Бронь восстановлена'); }
      else if (del && confirm('Удалить бронь безвозвратно?')) { await api(`/api/admin/bookings/${del.dataset.del}`, { method: 'DELETE' }); toast('Бронь удалена'); }
      else return;
      renderBookings(); renderStats();
    } catch (err) { toast(err.message, true); }
  });
  el('applyFilters').addEventListener('click', () => renderBookings().catch((e) => toast(e.message, true)));
  el('fQuery').addEventListener('keydown', (e) => { if (e.key === 'Enter') renderBookings().catch((x) => toast(x.message, true)); });

  // ---------- заявки ----------
  async function renderRequests() {
    const rows = await api('/api/admin/service-requests');
    el('requestsTable').innerHTML = `
      <thead><tr><th>#</th><th>Услуга</th><th>Клиент</th><th>Комментарий</th><th>Статус</th><th></th></tr></thead>
      <tbody>${rows.length ? rows.map((r) => `
        <tr>
          <td>${r.id}</td>
          <td class="cell-main">${esc(r.service_name)}</td>
          <td><span class="cell-main">${esc(r.guest_name)}</span><span class="cell-sub">${esc(r.guest_phone)}</span></td>
          <td class="cell-sub">${esc(r.comment || '—')}</td>
          <td><span class="badge ${r.status}">${r.status === 'new' ? 'новая' : 'обработана'}</span></td>
          <td><div class="row-actions">
            ${r.status === 'new'
              ? `<button class="btn-sm ok" data-process="${r.id}">Обработана</button>`
              : `<button class="btn-sm" data-reopen="${r.id}">Вернуть в новые</button>`}
            <button class="btn-sm danger" data-delreq="${r.id}">Удалить</button>
          </div></td>
        </tr>`).join('') : '<tr><td colspan="6" class="empty">Заявок нет</td></tr>'}
      </tbody>`;
  }

  el('requestsTable').addEventListener('click', async (e) => {
    const p = e.target.closest('[data-process]');
    const r = e.target.closest('[data-reopen]');
    const d = e.target.closest('[data-delreq]');
    try {
      if (p) { await api(`/api/admin/service-requests/${p.dataset.process}`, { method: 'PATCH', body: JSON.stringify({ status: 'processed' }) }); toast('Заявка обработана'); }
      else if (r) { await api(`/api/admin/service-requests/${r.dataset.reopen}`, { method: 'PATCH', body: JSON.stringify({ status: 'new' }) }); toast('Заявка возвращена в новые'); }
      else if (d && confirm('Удалить заявку?')) { await api(`/api/admin/service-requests/${d.dataset.delreq}`, { method: 'DELETE' }); toast('Заявка удалена'); }
      else return;
      renderRequests(); renderStats();
    } catch (err) { toast(err.message, true); }
  });

  // ---------- цены барнов ----------
  async function renderCabinPrices() {
    const cabins = await api('/api/cabins');
    el('cabinPriceList').innerHTML = cabins.map((c) => `
      <div class="price-row">
        <div><span class="pr-name">${esc(c.name)}</span><span class="pr-sub">${c.type} · ${c.area} м² · до ${c.capacity} гостей</span></div>
        <input type="number" min="1" step="100" value="${c.price_per_night}" id="cabin-price-${c.id}">
        <span class="pr-cur">₽ / ночь</span>
        <button class="btn-amber btn-save" data-cabin="${c.id}">Сохранить</button>
      </div>`).join('');
  }

  el('cabinPriceList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-cabin]');
    if (!btn) return;
    const id = btn.dataset.cabin;
    const val = Number(el(`cabin-price-${id}`).value);
    btn.disabled = true;
    try {
      await api(`/api/admin/cabins/${id}`, { method: 'PATCH', body: JSON.stringify({ price_per_night: val }) });
      toast('Цена обновлена — на сайте уже новая');
    } catch (err) { toast(err.message, true); }
    finally { btn.disabled = false; }
  });

  // ---------- услуги ----------
  async function renderServicePrices() {
    const services = await api('/api/services');
    el('servicePriceList').innerHTML = services.map((s) => `
      <div class="price-row" style="grid-template-columns:1.5fr 1fr auto auto;">
        <div><span class="pr-name">${esc(s.name)}</span><span class="pr-sub">${esc(s.description).slice(0, 90)}…</span></div>
        <input type="number" min="1" step="100" value="${s.price}" id="svc-price-${s.id}">
        <input type="text" value="${esc(s.price_unit)}" id="svc-unit-${s.id}" title="Единица измерения">
        <button class="btn-amber btn-save" data-service="${s.id}">Сохранить</button>
      </div>`).join('');
  }

  el('servicePriceList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-service]');
    if (!btn) return;
    const id = btn.dataset.service;
    const price = Number(el(`svc-price-${id}`).value);
    const price_unit = el(`svc-unit-${id}`).value.trim();
    btn.disabled = true;
    try {
      await api(`/api/admin/services/${id}`, { method: 'PATCH', body: JSON.stringify({ price, price_unit }) });
      toast('Услуга обновлена');
    } catch (err) { toast(err.message, true); }
    finally { btn.disabled = false; }
  });

  // ---------- фильтры: домики ----------
  async function fillCabinFilter() {
    const cabins = await api('/api/cabins');
    el('fCabin').innerHTML = '<option value="">Все домики</option>' +
      cabins.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  }

  // ---------- общий рефреш ----------
  function refreshAll() {
    renderStats().catch((e) => toast(e.message, true));
    fillCabinFilter().then(() => renderBookings()).catch((e) => toast(e.message, true));
    renderRequests().catch((e) => toast(e.message, true));
    renderCabinPrices().catch((e) => toast(e.message, true));
    renderServicePrices().catch((e) => toast(e.message, true));
  }

  // автопроверка сессии при загрузке
  fetch('/api/admin/me', { headers: { [H]: 'barn-admin' }, credentials: 'same-origin' })
    .then((r) => { if (r.ok) showApp(); else showLogin(); })
    .catch(() => showLogin());
})();
