/* ============================================================
   BARN TERSKOL — Offline retention module
   Плохой интернет → красивое удержание вместо ухода с сайта.
   - Определяет обрыв: событие offline + периодический пинг /api/health
   - Показывает оверлей «Связь пропала где-то на склоне»
   - Автосохраняет данные форм (имя/телефон/гости/комментарий)
     в localStorage и возвращает их после обрыва
   - Плашка «Нет связи» если гость свернул оверлей
   - Тост «Связь вернулась» при восстановлении
   ============================================================ */
(function () {
  'use strict';
  if (window.BTNet) return;

  // На статичном хостинге (GitHub Pages, file://) нет бэкенда — пинг /api/health
  // там всегда «падает», поэтому модуль проверки связи не запускаем.
  if (/(^|\.)github\.io$/.test(location.hostname) || location.protocol === 'file:') {
    window.BTNet = {
      ping: function () { return Promise.resolve(true); },
      evaluate: function () { return Promise.resolve(); },
      retryNow: function () {},
      state: function () { return { netDown: false, overlayOpen: false, fails: 0 }; },
      down: function () {}, up: function () {}, open: function () {}, collapse: function () {}
    };
    return;
  }

  var LS_KEY = 'bt_form_backup';
  var PING_MS = 6000;          // период фоновой проверки связи
  var TIMEOUT_MS = 4500;       // «интернет есть, но очень плохой»
  var DOWN_AFTER = 2;          // сколько неудачных пингов подряд = обрыв

  var FIELDS = ['bkName', 'bkPhone', 'bkGuests', 'srvName', 'srvPhone', 'srvComment'];

  var overlay, statusEl, noteEl, retryBtn, pill, pillLabel, toast;
  var netDown = false;          // связь реально потеряна
  var overlayOpen = false;      // оверлей сейчас показан
  var fails = 0;
  var wasDownOnce = false;      // показывать ли тост при возврате
  var saveTimer = null;
  var publicApi = {};

  /* ---------- DOM ---------- */
  function buildDom() {
    var mark =
      '<svg class="net-mark" viewBox="0 0 40 40" fill="none" aria-hidden="true">' +
      '<path d="M4 32 L16 10 L23 22 L27 15 L36 32 Z" stroke="#F5A94B" stroke-width="2" fill="rgba(245,169,75,.14)" stroke-linejoin="round"/>' +
      '<circle cx="30" cy="9" r="3.2" stroke="#A8C8E8" stroke-width="1.6"/>' +
      '</svg>';

    overlay = document.createElement('div');
    overlay.className = 'net-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'alert');
    overlay.setAttribute('aria-live', 'assertive');
    overlay.innerHTML =
      '<div class="net-card glass grain">' +
      '  <div class="net-visual">' + mark +
      '    <span class="net-ring"></span><span class="net-ring net-ring-2"></span>' +
      '  </div>' +
      '  <span class="net-kicker">Слабый сигнал</span>' +
      '  <h2 class="net-title">Связь пропала где-то на склоне</h2>' +
      '  <p class="net-text">Не уходите — ваш домик ещё ждёт. Как только связь вернётся, всё продолжится ровно с того места, где вы остановились. <b>Выбранные даты и введённые данные никуда не денутся.</b></p>' +
      '  <div class="net-status"><span class="net-dots"><i></i><i></i><i></i></span><span data-net-label>Проверяем соединение…</span></div>' +
      '  <button class="cta-oval net-retry" id="netRetry" type="button">Проверить связь</button>' +
      '  <p class="net-note" data-net-note></p>' +
      '  <button class="net-collapse" id="netCollapse" type="button">Смотреть страницу без связи</button>' +
      '</div>';
    document.body.appendChild(overlay);

    statusEl = overlay.querySelector('.net-status');
    noteEl = overlay.querySelector('[data-net-note]');
    retryBtn = overlay.querySelector('#netRetry');

    pill = document.createElement('button');
    pill.className = 'net-pill';
    pill.hidden = true;
    pill.type = 'button';
    pill.innerHTML = '<span class="net-dot"></span><span data-pill-label>Нет связи — проверяем…</span>';
    document.body.appendChild(pill);
    pillLabel = pill.querySelector('[data-pill-label]');

    toast = document.createElement('div');
    toast.className = 'net-toast';
    toast.hidden = true;
    toast.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4 12 14.01l-3-3"/></svg>' +
      '<span data-toast-label>Связь вернулась — продолжим знакомство с Терсколом</span>';
    document.body.appendChild(toast);

    retryBtn.addEventListener('click', retryNow);
    overlay.querySelector('#netCollapse').addEventListener('click', collapseOverlay);
    pill.addEventListener('click', function () { openOverlay(); });
  }

  /* ---------- автосохранение форм ---------- */
  function readBackup() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); }
    catch (e) { return {}; }
  }
  function hasSavedData() {
    var b = readBackup();
    return FIELDS.some(function (id) { return b[id] && String(b[id]).trim(); });
  }
  function saveNow() {
    var b = readBackup();
    FIELDS.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) b[id] = el.value || '';
    });
    try { localStorage.setItem(LS_KEY, JSON.stringify(b)); } catch (e) { /* приватный режим */ }
    updateNote();
  }
  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
  }
  function restoreForms() {
    var b = readBackup();
    FIELDS.forEach(function (id) {
      var el = document.getElementById(id);
      if (el && b[id] && String(b[id]).trim()) el.value = b[id];
    });
  }
  function updateNote() {
    if (!noteEl) return;
    var shield =
      '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>';
    noteEl.innerHTML = hasSavedData()
      ? shield + 'Имя, телефон и другие данные уже сохранены — при возврате связи всё останется на месте.'
      : shield + 'Всё, что вы введёте, сохраняется автоматически и не пропадёт при обрыве связи.';
  }

  /* ---------- оверлей / плашка / тост ---------- */
  function openOverlay() {
    overlayOpen = true;
    pill.hidden = true;
    overlay.hidden = false;
    document.documentElement.classList.add('net-lock');
    requestAnimationFrame(function () { overlay.classList.add('is-on'); });
    updateNote();
  }
  function closeOverlay(keepPill) {
    overlay.classList.remove('is-on');
    overlayOpen = false;
    document.documentElement.classList.remove('net-lock');
    setTimeout(function () { overlay.hidden = true; }, 300);
    pill.hidden = !keepPill;
    if (keepPill) pillLabel.textContent = 'Нет связи — проверяем…';
  }
  function collapseOverlay() { closeOverlay(true); }

  var toastTimer = null;
  function fireToast() {
    toast.hidden = false;
    requestAnimationFrame(function () { toast.classList.add('is-on'); });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove('is-on');
      setTimeout(function () { toast.hidden = true; }, 400);
    }, 4200);
  }

  /* ---------- проверка связи ---------- */
  function setStatus(text, cls) {
    statusEl.querySelector('[data-net-label]').textContent = text;
    statusEl.classList.remove('is-bad', 'is-good');
    if (cls) statusEl.classList.add(cls);
  }

  function ping() {
    if (document.hidden) return Promise.resolve('hidden');
    var done = false;
    return new Promise(function (resolve) {
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var t = setTimeout(function () {
        if (ctrl) ctrl.abort(); else if (!done) { done = true; resolve(false); }
      }, TIMEOUT_MS);
      fetch('/api/health?_=' + Date.now(), { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) {
          clearTimeout(t); done = true; resolve(r.ok);
        })
        .catch(function () {
          clearTimeout(t); done = true; resolve(false);
        });
    });
  }

  function goDown(reason) {
    if (!netDown) {
      netDown = true;
      wasDownOnce = true;
      openOverlay();
      if (reason === 'event') setStatus('Соединение потеряно…', 'is-bad');
    }
    pillLabel.textContent = 'Нет связи — проверяем…';
  }

  function goUp() {
    fails = 0;
    if (!netDown) return;
    netDown = false;
    closeOverlay(false);
    fireToast();
    saveNow();
  }

  function evaluate() {
    return ping().then(function (ok) {
      if (ok === 'hidden') return;
      if (ok) {
        if (netDown) { setStatus('Связь вернулась', 'is-good'); setTimeout(goUp, 400); }
        else goUp();
      } else {
        fails++;
        if (navigator.onLine === false || fails >= DOWN_AFTER) {
          goDown('ping');
          setStatus(fails >= DOWN_AFTER ? 'Пока не удаётся достучаться. Проверяем ещё раз…' : 'Проверяем соединение…', 'is-bad');
        }
      }
    });
  }

  function retryNow() {
    if (!overlayOpen) openOverlay();
    retryBtn.classList.add('is-busy');
    setStatus('Проверяем связь…', null);
    ping().then(function (ok) {
      retryBtn.classList.remove('is-busy');
      if (ok) { setStatus('Связь вернулась', 'is-good'); setTimeout(goUp, 500); }
      else {
        fails = DOWN_AFTER;
        setStatus('Пока без связи. Попробуем ещё через несколько секунд…', 'is-bad');
      }
    });
  }

  /* ---------- запуск ---------- */
  function startLoop() {
    setInterval(evaluate, PING_MS);
  }

  function init() {
    buildDom();
    restoreForms();
    updateNote();

    FIELDS.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('input', scheduleSave);
    });

    window.addEventListener('offline', function () { fails = DOWN_AFTER; goDown('event'); });
    window.addEventListener('online', function () { evaluate(); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) evaluate(); });

    startLoop();
    saveNow();

    // отладочные хуки (используются для тестирования)
    publicApi = {
      ping: ping,
      evaluate: evaluate,
      retryNow: retryNow,
      state: function () { return { netDown: netDown, overlayOpen: overlayOpen, fails: fails }; },
      down: function () { fails = DOWN_AFTER; goDown('event'); },
      up: function () { goUp(); },
      open: function () { openOverlay(); },
      collapse: function () { collapseOverlay(); }
    };
    window.BTNet = publicApi;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
