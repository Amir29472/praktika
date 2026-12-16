const express = require('express');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const db = require('./db');
const seed = require('./seed');

/* ============ .ENV (без внешних зависимостей) ============ */
const ENV_FILE = path.join(__dirname, '.env');
function loadEnv(file) {
  try {
    const txt = fs.readFileSync(file, 'utf8');
    for (const raw of txt.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq < 1) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = val;
    }
  } catch {}
}
loadEnv(ENV_FILE);

function ensureEnvVar(key, generator) {
  if (process.env[key] && process.env[key].trim()) return process.env[key].trim();
  const value = generator();
  process.env[key] = value;
  try {
    let txt = '';
    try { txt = fs.readFileSync(ENV_FILE, 'utf8'); } catch {}
    const sep = txt && !txt.endsWith('\n') ? '\n' : '';
    fs.writeFileSync(ENV_FILE, txt + sep + `${key}=${value}\n`, { mode: 0o600 });
    try { fs.chmodSync(ENV_FILE, 0o600); } catch {}
  } catch {}
  return value;
}

const ADMIN_PASSWORD = ensureEnvVar('ADMIN_PASSWORD', () => crypto.randomBytes(18).toString('base64url'));
const SESSION_SECRET = ensureEnvVar('SESSION_SECRET', () => crypto.randomBytes(32).toString('hex'));

const PORT           = Number(process.env.PORT) || 3000;
const SESSION_TTL    = (Number(process.env.SESSION_TTL_MIN)  || 120) * 60000;
const SESSION_IDLE   = (Number(process.env.SESSION_IDLE_MIN) || 30)  * 60000;
const MAX_FAILS      = Number(process.env.LOGIN_MAX_FAILS) || 5;
const LOCK_MS        = (Number(process.env.LOGIN_LOCK_MIN) || 15) * 60000;
const FAIL_WINDOW    = 15 * 60000;
const COOKIE_NAME    = 'bt_admin';
const ADMIN_HEADER   = 'barn-admin';
const DATA_DIR       = path.join(__dirname, 'data');
const LOG_FILE       = path.join(DATA_DIR, 'security.log');

if (ADMIN_PASSWORD.length < 12) {
  console.warn('[security] ADMIN_PASSWORD короче 12 символов — задайте более длинный пароль в .env');
}

seed();

/* ============ ПРИЛОЖЕНИЕ ============ */
const app = express();
app.disable('x-powered-by');
if (String(process.env.TRUST_PROXY || '1') === '1') app.set('trust proxy', 1);

app.use(express.json({ limit: '32kb' }));
app.use(cookieParser(SESSION_SECRET));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; " +
    "script-src 'self'; " +
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src 'self' https://fonts.gstatic.com; " +
    "img-src 'self' data: https://images.unsplash.com; " +
    "connect-src 'self'; " +
    "frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  if (req.path.startsWith('/api/admin') || req.path === '/admin.html') {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

/* ============ УТИЛИТЫ ============ */
function parseDay(s) { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); }
function isValidDay(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
function nightsBetween(a, b) { return Math.round((parseDay(b) - parseDay(a)) / 86400000); }
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function formatRu(iso) {
  const [y, m, d] = iso.split('-');
  const months = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
  return `${Number(d)} ${months[Number(m) - 1]} ${y}`;
}
function clientIp(req) {
  return (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || req.socket.remoteAddress || 'unknown';
}
function safeEqual(a, b) {
  const A = Buffer.from(String(a), 'utf8');
  const B = Buffer.from(String(b), 'utf8');
  if (A.length !== B.length) return false;
  return crypto.timingSafeEqual(A, B);
}
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
function audit(event, ip, extra = '') {
  const line = `${new Date().toISOString()} ${event} ip=${ip}${extra ? ' ' + extra : ''}\n`;
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.appendFileSync(LOG_FILE, line); } catch {}
}

const NAME_RE  = /^[А-Яа-яЁёA-Za-z]+(?:[\s-][А-Яа-яЁёA-Za-z]+)*$/;
const PHONE_RE = /^\+7 \(\d{3}\) \d{3}-\d{2}-\d{2}$/;

/* ============ СЕССИИ (персистентные в SQLite) ============ */
function createSession(req) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare('INSERT INTO sessions (token, created, last_seen, ip, ua) VALUES (?, ?, ?, ?, ?)').run(
    token, now, now, clientIp(req), String(req.headers['user-agent'] || '').slice(0, 200)
  );
  return token;
}
function readSession(token) {
  if (!token || typeof token !== 'string') return null;
  const s = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
  if (!s) return null;
  const now = Date.now();
  if (now - s.created > SESSION_TTL || now - s.last_seen > SESSION_IDLE) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  db.prepare('UPDATE sessions SET last_seen = ? WHERE token = ?').run(now, token);
  return { created: s.created, lastSeen: now, ip: s.ip, ua: s.ua };
}
function destroySession(token) {
  if (token) try { db.prepare('DELETE FROM sessions WHERE token = ?').run(token); } catch {}
}
function cookieOptions(req) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  return { signed: true, httpOnly: true, sameSite: 'strict', secure, maxAge: SESSION_TTL, path: '/' };
}
// Периодическая очистка протухших сессий
setInterval(() => {
  const cutoff = Date.now() - SESSION_TTL;
  try { db.prepare('DELETE FROM sessions WHERE created < ? OR last_seen < ?').run(cutoff, Date.now() - SESSION_IDLE); } catch {}
}, 5 * 60000).unref();

/* ============ ЗАЩИТА ОТ ПОДБОРА + RATE LIMIT ============ */
const attempts = new Map(); // ip -> { fails, first, lockedUntil }
const buckets  = new Map(); // key -> { start, count }

function rateOk(key, max, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now - b.start > windowMs) { b = { start: now, count: 0 }; buckets.set(key, b); }
  b.count++;
  return b.count <= max;
}
function lockState(ip) {
  const a = attempts.get(ip);
  if (!a) return null;
  const now = Date.now();
  if (a.lockedUntil && a.lockedUntil > now) return a;
  if (a.lockedUntil && a.lockedUntil <= now) { attempts.delete(ip); return null; }
  if (now - a.first > FAIL_WINDOW) { attempts.delete(ip); return null; }
  return a;
}
function registerFail(ip) {
  const now = Date.now();
  let a = attempts.get(ip);
  if (!a || now - a.first > FAIL_WINDOW) { a = { fails: 0, first: now, lockedUntil: 0 }; attempts.set(ip, a); }
  a.fails++;
  if (a.fails >= MAX_FAILS) a.lockedUntil = now + LOCK_MS;
  return a;
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, a] of attempts) {
    if (a.lockedUntil && a.lockedUntil <= now) attempts.delete(ip);
    else if (!a.lockedUntil && now - a.first > FAIL_WINDOW) attempts.delete(ip);
  }
  for (const [k, b] of buckets) if (now - b.start > 60 * 60000) buckets.delete(k);
}, 60000).unref();

/* ============ MIDDLEWARE ============ */
function requireAdmin(req, res, next) {
  const token = req.signedCookies[COOKIE_NAME];
  const s = readSession(token);
  if (!s) {
    if (token) res.clearCookie(COOKIE_NAME, { path: '/' });
    return res.status(401).json({ error: 'Требуется авторизация' });
  }
  req.adminSession = s;
  req.adminToken = token;
  res.cookie(COOKIE_NAME, token, cookieOptions(req)); // продление
  next();
}
function requireJson(req, res, next) {
  if (!req.is('application/json')) return res.status(415).json({ error: 'Неверный формат запроса' });
  next();
}
/* CSRF-барьер для админских мутаций: кастомный заголовок не отправляется кросс-сайтово */
function requireAdminHeader(req, res, next) {
  if (req.headers['x-requested-with'] !== ADMIN_HEADER) {
    return res.status(403).json({ error: 'Запрос отклонён' });
  }
  next();
}
function publicLimit(max, windowMs) {
  return (req, res, next) => {
    if (!rateOk('pub:' + clientIp(req) + ':' + req.path, max, windowMs)) {
      return res.status(429).json({ error: 'Слишком много запросов. Подождите минуту.' });
    }
    next();
  };
}

/* ============ ПУБЛИЧНЫЙ API ============ */
app.get('/api/health', (req, res) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({ ok: true, time: new Date().toISOString(), version: '2.1.0' });
  } catch (e) {
    res.status(503).json({ ok: false, error: 'db' });
  }
});

app.get('/api/cabins', (req, res) => {
  const rows = db.prepare('SELECT * FROM cabins ORDER BY id').all();
  res.json(rows.map((c) => ({
    ...c,
    gallery: safeJsonArr(c.gallery),
    features: safeJsonArr(c.features)
  })));
});

function safeJsonArr(v) {
  try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch { return []; }
}
app.get('/api/services', (req, res) => {
  res.json(db.prepare('SELECT * FROM services ORDER BY id').all());
});
app.get('/api/cabins/:id/busy', (req, res) => {
  const cabinId = Number(req.params.id);
  const exists = db.prepare('SELECT 1 FROM cabins WHERE id = ?').get(cabinId);
  if (!exists) return res.status(404).json({ error: 'Домик не найден' });
  const busy = db.prepare(`
    SELECT check_in_date AS "from", check_out_date AS "to"
    FROM bookings WHERE cabin_id = ? AND status = 'active'`).all(cabinId);
  res.json({ cabin_id: cabinId, busy });
});

app.post('/api/bookings', publicLimit(8, 60000), requireJson, (req, res) => {
  const { cabin_id, guest_name, guest_phone, check_in_date, check_out_date, guests } = req.body || {};
  if (!cabin_id || !guest_name || !guest_phone || !check_in_date || !check_out_date) {
    return res.status(400).json({ error: 'Заполните все обязательные поля.' });
  }
  const name = String(guest_name).trim();
  if (name.length < 2 || name.length > 60 || !NAME_RE.test(name)) {
    return res.status(400).json({ error: 'Имя должно содержать только буквы (от 2 до 60 символов).' });
  }
  const phone = String(guest_phone).trim();
  if (!PHONE_RE.test(phone)) {
    return res.status(400).json({ error: 'Неверный формат телефона. Ожидается +7 (XXX) XXX-XX-XX.' });
  }
  if (!isValidDay(check_in_date) || !isValidDay(check_out_date)) {
    return res.status(400).json({ error: 'Неверный формат дат.' });
  }
  if (check_in_date < todayStr()) {
    return res.status(400).json({ error: 'Дата заезда не может быть в прошлом.' });
  }
  if (parseDay(check_out_date) <= parseDay(check_in_date)) {
    return res.status(400).json({ error: 'Дата выезда должна быть позже даты заезда.' });
  }
  const cabin = db.prepare('SELECT * FROM cabins WHERE id = ?').get(Number(cabin_id));
  if (!cabin) return res.status(404).json({ error: 'Домик не найден.' });

  const nights = nightsBetween(check_in_date, check_out_date);
  if (nights < 2) return res.status(400).json({ error: 'Минимальный срок бронирования — 2 ночи.' });

  let guestsNum = Math.max(1, Math.min(cabin.capacity, parseInt(guests, 10) || 2));
  if (guestsNum > cabin.capacity) {
    return res.status(400).json({ error: `Максимум ${cabin.capacity} гостей для этого домика.` });
  }

  const total_price = nights * cabin.price_per_night;

  // Атомарная проверка + вставка (защита от race condition / овербукинга)
  const insertBooking = db.transaction(() => {
    const overlap = db.prepare(`
      SELECT 1 FROM bookings
      WHERE cabin_id = ? AND status = 'active'
        AND check_in_date < ?
        AND check_out_date > ?
      LIMIT 1`).get(cabin.id, check_out_date, check_in_date);
    if (overlap) {
      const err = new Error('OVERLAP');
      err.code = 'OVERLAP';
      throw err;
    }
    const info = db.prepare(`
      INSERT INTO bookings (cabin_id, guest_name, guest_phone, guests, check_in_date, check_out_date, nights, total_price)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
        cabin.id, name, phone, guestsNum, check_in_date, check_out_date, nights, total_price
      );
    return db.prepare('SELECT * FROM bookings WHERE id = ?').get(info.lastInsertRowid);
  });

  try {
    const booking = insertBooking();
    res.status(201).json({
      booking,
      message: `Бронь #${booking.id} подтверждена! Ждём вас ${formatRu(check_in_date)}.`
    });
  } catch (e) {
    if (e.code === 'OVERLAP') {
      return res.status(409).json({
        error: 'К сожалению, выбранные даты для этого домика уже заняты. Пожалуйста, выберите другие даты.'
      });
    }
    console.error(e);
    return res.status(500).json({ error: 'Не удалось создать бронь. Попробуйте ещё раз.' });
  }
});

app.post('/api/service-requests', publicLimit(8, 60000), requireJson, (req, res) => {
  const { service_id, guest_name, guest_phone, comment } = req.body || {};
  const service = db.prepare('SELECT id FROM services WHERE id = ?').get(Number(service_id));
  if (!service) return res.status(404).json({ error: 'Услуга не найдена.' });
  if (!NAME_RE.test(String(guest_name || '').trim())) return res.status(400).json({ error: 'Укажите корректное имя.' });
  if (!PHONE_RE.test(String(guest_phone || '').trim())) return res.status(400).json({ error: 'Неверный формат телефона.' });
  db.prepare(`
    INSERT INTO service_requests (service_id, guest_name, guest_phone, comment)
    VALUES (?, ?, ?, ?)`).run(
      service.id,
      String(guest_name).trim(),
      String(guest_phone).trim(),
      comment ? String(comment).slice(0, 500).trim() : ''
    );
  res.status(201).json({ message: 'Заявка принята! Мы свяжемся с вами.' });
});

/* ============ ВХОД В АДМИНКУ ============ */
app.post('/api/admin/login', requireJson, requireAdminHeader, async (req, res) => {
  const ip = clientIp(req);

  if (!rateOk('login:global', 60, FAIL_WINDOW) || !rateOk('login:' + ip, 12, FAIL_WINDOW)) {
    return res.status(429).json({ error: 'Слишком много запросов на вход. Подождите.', retryAfter: 60 });
  }
  const lock = lockState(ip);
  if (lock && lock.lockedUntil > Date.now()) {
    const retryAfter = Math.ceil((lock.lockedUntil - Date.now()) / 1000);
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(429).json({ error: 'Слишком много неудачных попыток входа.', retryAfter });
  }

  const { password } = req.body || {};
  await delay(450); // замедление перебора

  if (!password || !safeEqual(String(password), ADMIN_PASSWORD)) {
    const a = registerFail(ip);
    const locked = a.lockedUntil > Date.now();
    audit('LOGIN_FAIL', ip, `attempt=${a.fails}/${MAX_FAILS}${locked ? ' LOCKED' : ''}`);
    if (locked) {
      res.setHeader('Retry-After', String(Math.ceil(LOCK_MS / 1000)));
      return res.status(429).json({ error: 'Слишком много неудачных попыток входа.', retryAfter: Math.ceil(LOCK_MS / 1000) });
    }
    return res.status(401).json({ error: 'Неверный пароль', attemptsLeft: Math.max(0, MAX_FAILS - a.fails) });
  }

  attempts.delete(ip);
  const token = createSession(req);
  res.cookie(COOKIE_NAME, token, cookieOptions(req));
  audit('LOGIN_OK', ip);
  res.json({ ok: true, expiresIn: SESSION_TTL });
});

app.post('/api/admin/logout', requireJson, requireAdminHeader, (req, res) => {
  const token = req.signedCookies[COOKIE_NAME];
  destroySession(token);
  res.clearCookie(COOKIE_NAME, { path: '/' });
  audit('LOGOUT', clientIp(req));
  res.json({ ok: true });
});

app.get('/api/admin/me', requireAdmin, (req, res) => {
  const s = req.adminSession;
  res.json({ ok: true, expiresIn: Math.min(SESSION_TTL - (Date.now() - s.created), SESSION_IDLE - (Date.now() - s.lastSeen) + SESSION_IDLE) });
});

/* ============ АДМИН: БРОНИ ============ */
app.get('/api/admin/bookings', requireAdmin, (req, res) => {
  const { cabin_id, status, from, to, q } = req.query;
  let sql = `SELECT b.*, c.name AS cabin_name FROM bookings b JOIN cabins c ON c.id = b.cabin_id WHERE 1=1`;
  const params = [];
  if (cabin_id) { sql += ' AND b.cabin_id = ?';        params.push(Number(cabin_id)); }
  if (status)   { sql += ' AND b.status = ?';          params.push(status); }
  if (from)     { sql += ' AND b.check_out_date >= ?'; params.push(from); }
  if (to)       { sql += ' AND b.check_in_date <= ?';  params.push(to); }
  if (q)        { sql += ' AND (b.guest_name LIKE ? OR b.guest_phone LIKE ?)'; params.push(`%${q}%`, `%${q}%`); }
  sql += ' ORDER BY b.created_at DESC LIMIT 1000';
  res.json(db.prepare(sql).all(...params));
});

app.patch('/api/admin/bookings/:id', requireAdmin, requireJson, requireAdminHeader, (req, res) => {
  const { status } = req.body || {};
  if (!['active', 'cancelled'].includes(status)) return res.status(400).json({ error: 'Недопустимый статус' });
  const info = db.prepare('UPDATE bookings SET status = ? WHERE id = ?').run(status, Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Бронь не найдена' });
  res.json({ ok: true });
});

app.delete('/api/admin/bookings/:id', requireAdmin, requireAdminHeader, (req, res) => {
  const info = db.prepare('DELETE FROM bookings WHERE id = ?').run(Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Бронь не найдена' });
  audit('BOOKING_DELETE', clientIp(req), `id=${req.params.id}`);
  res.json({ ok: true });
});

/* ============ АДМИН: ЗАЯВКИ ============ */
app.get('/api/admin/service-requests', requireAdmin, (req, res) => {
  const { status } = req.query;
  let sql = `SELECT r.*, s.name AS service_name FROM service_requests r JOIN services s ON s.id = r.service_id WHERE 1=1`;
  const params = [];
  if (status) { sql += ' AND r.status = ?'; params.push(status); }
  sql += ' ORDER BY r.created_at DESC LIMIT 1000';
  res.json(db.prepare(sql).all(...params));
});

app.patch('/api/admin/service-requests/:id', requireAdmin, requireJson, requireAdminHeader, (req, res) => {
  const { status } = req.body || {};
  if (!['new', 'processed'].includes(status)) return res.status(400).json({ error: 'Недопустимый статус' });
  const info = db.prepare('UPDATE service_requests SET status = ? WHERE id = ?').run(status, Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Заявка не найдена' });
  res.json({ ok: true });
});

/* ============ АДМИН: УСЛУГИ (цены и описание) ============ */
app.patch('/api/admin/services/:id', requireAdmin, requireJson, requireAdminHeader, (req, res) => {
  const id = Number(req.params.id);
  const svc = db.prepare('SELECT * FROM services WHERE id = ?').get(id);
  if (!svc) return res.status(404).json({ error: 'Услуга не найдена' });
  const { price, price_unit, name, description } = req.body || {};

  if (price !== undefined) {
    if (!Number.isInteger(price) || price <= 0 || price > 1000000) {
      return res.status(400).json({ error: 'Некорректная цена' });
    }
  }
  if (price_unit !== undefined && (typeof price_unit !== 'string' || !price_unit.trim() || price_unit.length > 40)) {
    return res.status(400).json({ error: 'Некорректная единица измерения' });
  }
  if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 120)) {
    return res.status(400).json({ error: 'Некорректное название' });
  }
  if (description !== undefined && (typeof description !== 'string' || description.length > 2000)) {
    return res.status(400).json({ error: 'Некорректное описание' });
  }

  db.prepare(`
    UPDATE services SET
      price       = COALESCE(?, price),
      price_unit  = COALESCE(?, price_unit),
      name        = COALESCE(?, name),
      description = COALESCE(?, description)
    WHERE id = ?`).run(
      price !== undefined ? price : null,
      price_unit !== undefined ? price_unit.trim() : null,
      name !== undefined ? name.trim() : null,
      description !== undefined ? description : null,
      id
  );
  audit('SERVICE_UPDATE', clientIp(req), `id=${id}`);
  res.json({ ok: true });
});

/* ============ АДМИН: УДАЛЕНИЕ ЗАЯВКИ ============ */
app.delete('/api/admin/service-requests/:id', requireAdmin, requireAdminHeader, (req, res) => {
  const info = db.prepare('DELETE FROM service_requests WHERE id = ?').run(Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Заявка не найдена' });
  res.json({ ok: true });
});

/* ============ АДМИН: СТАТИСТИКА ============ */
app.get('/api/admin/bookings/export', requireAdmin, (req, res) => {
  const rows = db.prepare(`
    SELECT b.id, c.name AS cabin, b.guest_name, b.guest_phone, b.guests,
           b.check_in_date, b.check_out_date, b.nights, b.total_price, b.status, b.created_at
    FROM bookings b JOIN cabins c ON c.id = b.cabin_id
    ORDER BY b.created_at DESC`).all();
  const header = ['ID','Домик','Гость','Телефон','Гостей','Заезд','Выезд','Ночей','Сумма','Статус','Создано'];
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [header.join(';')];
  for (const r of rows) {
    lines.push([r.id, r.cabin, r.guest_name, r.guest_phone, r.guests, r.check_in_date, r.check_out_date, r.nights, r.total_price, r.status, r.created_at].map(esc).join(';'));
  }
  const bom = '\uFEFF';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="bookings.csv"');
  res.send(bom + lines.join('\n'));
});

app.get('/api/admin/stats', requireAdmin, (req, res) => {
  const today = todayStr();
  const activeBookings   = db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE status = 'active'").get().n;
  const upcomingBookings = db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE status = 'active' AND check_in_date >= ?").get(today).n;
  const revenue          = db.prepare("SELECT COALESCE(SUM(total_price), 0) AS s FROM bookings WHERE status = 'active'").get().s;
  const newRequests      = db.prepare("SELECT COUNT(*) AS n FROM service_requests WHERE status = 'new'").get().n;
  const byCabin = db.prepare(`
    SELECT c.id, c.name, COUNT(b.id) AS count, COALESCE(SUM(b.total_price), 0) AS revenue
    FROM cabins c LEFT JOIN bookings b ON b.cabin_id = c.id AND b.status = 'active'
    GROUP BY c.id, c.name ORDER BY c.id`).all();
  res.json({ activeBookings, upcomingBookings, revenue, newRequests, byCabin });
});

/* ============ АДМИН: ЦЕНА ДОМИКА ============ */
app.patch('/api/admin/cabins/:id', requireAdmin, requireJson, requireAdminHeader, (req, res) => {
  const { price_per_night } = req.body || {};
  if (!Number.isInteger(price_per_night) || price_per_night <= 0 || price_per_night > 1000000) {
    return res.status(400).json({ error: 'Некорректная цена' });
  }
  const info = db.prepare('UPDATE cabins SET price_per_night = ? WHERE id = ?').run(price_per_night, Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Домик не найден' });
  res.json({ ok: true });
});

/* ============ 404 / ОШИБКИ ============ */
app.use('/api', (req, res) => res.status(404).json({ error: 'Не найдено' }));
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Слишком большой запрос' });
  if (err instanceof SyntaxError && 'body' in err) return res.status(400).json({ error: 'Некорректный JSON' });
  console.error(err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

/* ============ СТАРТ (с автоподбором свободного порта) ============ */
// Если основной порт занят (например, порт 3000 часто занимает Grafana),
// сервер автоматически поднимается на следующем свободном порту.
const PORT_CANDIDATES = [...new Set([
  PORT || 3000, 3001, 3002, 8080, 8081, 8888, 5000
])];

function autoOpenBrowser(url) {
  if (String(process.env.AUTO_OPEN || '1') === '0') return; // AUTO_OPEN=0 — отключить
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
    }
  } catch {}
}

function getLanIps() {
  const ips = [];
  try {
    const ifaces = os.networkInterfaces();
    for (const name of Object.keys(ifaces)) {
      for (const net of ifaces[name] || []) {
        // только IPv4-адреса локальной сети (не внутренний 127.0.0.1)
        if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
      }
    }
  } catch {}
  return [...new Set(ips)];
}

function printBanner(port, fallback) {
  const lanIps = getLanIps();
  console.log('──────────────────────────────────────────────');
  if (fallback) {
    console.log(`ВНИМАНИЕ: порт ${PORT || 3000} занят другим приложением`);
    console.log('(часто это Grafana — у неё тоже порт 3000).');
    console.log(`Сайт автоматически поднялся на свободном порту ${port}.`);
    console.log('──────────────────────────────────────────────');
  }
  console.log(`Barn Terskol:  http://localhost:${port}`);
  console.log(`Админка:       http://localhost:${port}/admin.html`);
  if (lanIps.length) {
    console.log('──────────────────────────────────────────────');
    console.log('Открыть с телефона / других ПК этой же Wi-Fi сети:');
    for (const ip of lanIps) {
      console.log(`               http://${ip}:${port}`);
    }
    console.log('Если не открывается — запустите open-firewall.bat от имени администратора');
    console.log('(или разрешите Node.js в брандмауэре Windows при первом запуске).');
  }
  console.log('──────────────────────────────────────────────');
  console.log(`Пароль админки: ${ADMIN_PASSWORD}`);
  console.log('Хранится в .env (ADMIN_PASSWORD). Файл .env в .gitignore.');
  console.log(`Защита: ${MAX_FAILS} попыток → блокировка ${LOCK_MS / 60000} мин · сессия ${SESSION_TTL / 60000} мин · простой ${SESSION_IDLE / 60000} мин`);
  console.log('Журнал безопасности: data/security.log');
  console.log('──────────────────────────────────────────────');
  autoOpenBrowser(`http://localhost:${port}`);
}

function startServer(index) {
  if (index >= PORT_CANDIDATES.length) {
    console.error('Не найден свободный порт. Укажите свой порт в файле .env: PORT=9000');
    process.exit(1);
  }
  const port = PORT_CANDIDATES[index];
  // слушаем на всех интерфейсах — сайт доступен с других ПК локальной сети
  const srv = app.listen(port, '0.0.0.0', () => printBanner(port, index > 0));
  srv.on('error', (err) => {
    if (err && err.code === 'EADDRINUSE') {
      console.log(`Порт ${port} занят — пробую следующий...`);
      startServer(index + 1);
    } else {
      console.error(err);
      process.exit(1);
    }
  });
}
startServer(0);