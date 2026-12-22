// KFO Funnel Tracker – API-Server + Auslieferung des Frontends.
// Läuft als ein Container auf Coolify, Daten in eigenem Postgres.

import express from 'express';
import pg from 'pg';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPin, verifyPin, isValidPin } from './pin.mjs';
import { registerFaelle, platzhalterAnlegen, vorEintragLoeschen, automatikStarten, normNummer, Antwort } from './faelle.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DATABASE_URL = process.env.DATABASE_URL;
const SESSION_HOURS = Number(process.env.SESSION_HOURS || 12);
const COOKIE_SECURE = process.env.COOKIE_SECURE !== 'false';
const TZ = 'Europe/Berlin';
const PAGE_MAX = 1000;
const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;

if (!DATABASE_URL) {
  console.error('DATABASE_URL fehlt.');
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 10 });
// date/time als Strings liefern (kein Zeitzonen-Umrechnen durch node-pg).
pg.types.setTypeParser(1082, (v) => v); // date
pg.types.setTypeParser(1083, (v) => v); // time

const STANDORTE = ['Stadttheater', 'Wiehre'];
const BEREICHE = ['Empfang', 'Planbesprechungszimmer'];
const WERTTYPEN = [
  'online_termin', 'telefonische_anfrage', 'sonstiger_kontakt', 'neuaufnahme',
  'wiedervorstellung', 'planbesprechung', 'unterschriebene_unterlagen', 'kv_abgegeben',
];
const ROLLEN = ['erfassung', 'leitung'];

// ---------- Hilfen ----------

function berlinNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('de-DE', {
      timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    }).formatToParts(new Date()).map((p) => [p.type, p.value])
  );
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return {
    datum: `${parts.year}-${parts.month}-${parts.day}`,
    uhrzeit: `${hour}:${parts.minute}:${parts.second}`,
  };
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function parseCookies(header) {
  const out = {};
  for (const part of (header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function sessionCookie(token, maxAgeSec) {
  return [
    `kfo_session=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict',
    `Max-Age=${maxAgeSec}`, COOKIE_SECURE ? 'Secure' : null,
  ].filter(Boolean).join('; ');
}

const publicUser = (u) => ({ id: u.id, name: u.name, rolle: u.rolle, aktiv: u.aktiv, hat_pin: !!u.pin_hash });

// ---------- Live-Updates (Server-Sent Events) ----------

const sseClients = new Set();
function broadcast(event) {
  for (const res of sseClients) res.write(`event: ${event}\ndata: {}\n\n`);
}
setInterval(() => { for (const res of sseClients) res.write(': ping\n\n'); }, 25000).unref();

// ---------- Login-Bremse je IP ----------

const ipAttempts = new Map();
function ipLimited(ip) {
  const now = Date.now();
  const rec = ipAttempts.get(ip) || { count: 0, since: now };
  if (now - rec.since > 15 * 60 * 1000) { rec.count = 0; rec.since = now; }
  rec.count += 1;
  ipAttempts.set(ip, rec);
  return rec.count > 30;
}

// ---------- App ----------

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '20kb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

app.get('/api/health', async (_req, res) => {
  try { await pool.query('select 1'); res.json({ ok: true }); }
  catch { res.status(503).json({ ok: false }); }
});

// Session laden
app.use('/api', async (req, _res, next) => {
  const token = parseCookies(req.headers.cookie).kfo_session;
  req.user = null;
  if (token) {
    const { rows } = await pool.query(
      `select u.* from sessions s join users u on u.id = s.user_id
       where s.token_hash = $1 and s.expires_at > now() and u.aktiv`,
      [sha256(token)]
    );
    req.user = rows[0] || null;
  }
  next();
});

const requireLogin = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Nicht angemeldet' }));
const requireLeitung = (req, res, next) =>
  req.user?.rolle === 'leitung' ? next() : res.status(403).json({ error: 'Nur für Praxisleitung' });

// CSRF-Schutz: schreibende Anfragen nur von derselben Herkunft.
app.use('/api', (req, res, next) => {
  if (req.method === 'GET') return next();
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host) return res.status(403).json({ error: 'Ungültige Herkunft' });
  next();
});

// --- Auth ---

app.post('/api/login', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const pin = String(req.body?.pin || '');
  if (ipLimited(req.ip)) return res.status(429).json({ error: 'Zu viele Versuche. Bitte später erneut.' });
  const { rows } = await pool.query('select * from users where lower(name) = lower($1) and aktiv', [name]);
  const u = rows[0];
  const fail = () => res.status(401).json({ error: 'Name oder PIN falsch' });
  if (!u || !u.pin_hash) return fail();
  if (u.gesperrt_bis && new Date(u.gesperrt_bis) > new Date()) {
    return res.status(423).json({ error: `Zu viele Fehlversuche. Gesperrt bis ${new Date(u.gesperrt_bis).toLocaleTimeString('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })} Uhr.` });
  }
  if (!(await verifyPin(pin, u.pin_hash))) {
    const versuche = u.fehlversuche + 1;
    if (versuche >= LOCK_AFTER) {
      await pool.query(
        'update users set fehlversuche = 0, gesperrt_bis = now() + make_interval(mins => $2) where id = $1',
        [u.id, LOCK_MINUTES]
      );
    } else {
      await pool.query('update users set fehlversuche = $2 where id = $1', [u.id, versuche]);
    }
    return fail();
  }
  await pool.query('update users set fehlversuche = 0, gesperrt_bis = null where id = $1', [u.id]);
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query(
    `insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(hours => $3))`,
    [sha256(token), u.id, SESSION_HOURS]
  );
  await pool.query('delete from sessions where expires_at < now()');
  res.setHeader('Set-Cookie', sessionCookie(token, SESSION_HOURS * 3600));
  res.json(publicUser(u));
});

app.post('/api/logout', async (req, res) => {
  const token = parseCookies(req.headers.cookie).kfo_session;
  if (token) await pool.query('delete from sessions where token_hash = $1', [sha256(token)]);
  res.setHeader('Set-Cookie', sessionCookie('', 0));
  res.json({ ok: true });
});

app.get('/api/me', requireLogin, (req, res) => res.json(publicUser(req.user)));

// --- Einträge ---

// Seitenweise, neueste zuerst. Cursor = letzter Eintrag der vorigen Seite (datum|uhrzeit|id).
app.get('/api/entries', requireLogin, async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || PAGE_MAX, PAGE_MAX);
  const params = [limit];
  let where = '';
  if (req.query.cursor) {
    const [d, t, id] = String(req.query.cursor).split('|');
    params.push(d, t, id);
    where = 'where (datum, uhrzeit, id) < ($2::date, $3::time, $4::uuid)';
  }
  const { rows } = await pool.query(
    `select id, to_char(datum, 'YYYY-MM-DD') as datum, to_char(uhrzeit, 'HH24:MI:SS') as uhrzeit,
            standort, bereich, mitarbeiter, werttyp, anzahl, erstellt_am, geaendert_am,
            standort_quelle, benutzer_quelle
     from funnel_entries ${where}
     order by datum desc, uhrzeit desc, id desc
     limit $1`,
    params
  );
  const last = rows[rows.length - 1];
  res.json({
    entries: rows,
    nextCursor: rows.length === limit && last ? `${last.datum}|${last.uhrzeit}|${last.id}` : null,
  });
});

app.post('/api/entries', requireLogin, async (req, res) => {
  const { standort, bereich, werttyp, standort_quelle, benutzer_quelle, patientennummer, kostentraeger, bestehend } = req.body || {};
  if (!STANDORTE.includes(standort) || !BEREICHE.includes(bereich) || !WERTTYPEN.includes(werttyp)) {
    return res.status(400).json({ error: 'Ungültige Angaben' });
  }
  // Optional: Pat.-Nr. direkt vom Arzt (nur beim Tipp "Planbesprechung").
  if (patientennummer && (werttyp !== 'planbesprechung' || !normNummer(patientennummer))) {
    return res.status(400).json({ error: 'Patientennummer: bis zu 8 Ziffern' });
  }
  const { datum, uhrzeit } = berlinNow();
  const client = await pool.connect();
  let id;
  try {
    await client.query('begin');
    const { rows } = await client.query(
      `insert into funnel_entries (datum, uhrzeit, standort, bereich, mitarbeiter, werttyp, anzahl,
         standort_quelle, benutzer_quelle, erstellt_von)
       values ($1, $2, $3, $4, $5, $6, 1, $7, $8, $9) returning id`,
      [datum, uhrzeit, standort, bereich, req.user.name, werttyp,
       String(standort_quelle || 'unbekannt').slice(0, 40), String(benutzer_quelle || 'login').slice(0, 40), req.user.id]
    );
    id = rows[0].id;
    // Fallliste: jeder Arzt-Tipp "Planbesprechung" legt einen Platzhalter an.
    if (werttyp === 'planbesprechung') {
      await platzhalterAnlegen(client, { id, standort, datum, mitarbeiter: req.user.name }, req.user.id, { patientennummer, kostentraeger, bestehend });
    }
    await client.query('commit');
  } catch (err) {
    await client.query('rollback');
    if (err instanceof Antwort) return res.status(err.status).json({ error: err.message, konflikt: err.konflikt });
    throw err;
  } finally {
    client.release();
  }
  broadcast('entries');
  if (werttyp === 'planbesprechung') broadcast('faelle');
  res.status(201).json({ id });
});

// Löschen: Erfassung nur Einträge von heute, Leitung alle. Jede Löschung wird protokolliert.
app.delete('/api/entries/:id', requireLogin, async (req, res) => {
  const { rows } = await pool.query('select * from funnel_entries where id = $1', [req.params.id]).catch(() => ({ rows: [] }));
  const e = rows[0];
  if (!e) return res.status(404).json({ error: 'Nicht gefunden' });
  const datum = typeof e.datum === 'string' ? e.datum : e.datum.toISOString().slice(0, 10);
  if (req.user.rolle !== 'leitung' && datum !== berlinNow().datum) {
    return res.status(403).json({ error: 'Ältere Einträge kann nur die Praxisleitung löschen' });
  }
  const client = await pool.connect();
  try {
    await client.query('begin');
    await vorEintragLoeschen(client, e, req.user.id);
    await client.query('insert into entry_deletions (entry, geloescht_von) values ($1, $2)', [JSON.stringify(e), req.user.id]);
    await client.query('delete from funnel_entries where id = $1', [e.id]);
    await client.query('commit');
  } catch (err) {
    await client.query('rollback');
    throw err;
  } finally {
    client.release();
  }
  broadcast('entries');
  if (e.werttyp === 'planbesprechung' || e.werttyp === 'unterschriebene_unterlagen') broadcast('faelle');
  res.json({ ok: true });
});

app.get('/api/events', requireLogin, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('event: hello\ndata: {}\n\n');
  sseClients.add(res);
  req.on('close', () => sseClients.delete(res));
});

// --- Benutzer ---

app.get('/api/users', requireLogin, async (req, res) => {
  const { rows } = await pool.query('select * from users order by aktiv desc, name');
  res.json(rows.map(publicUser));
});

app.post('/api/users', requireLogin, requireLeitung, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const rolle = ROLLEN.includes(req.body?.rolle) ? req.body.rolle : 'erfassung';
  const pin = req.body?.pin ? String(req.body.pin) : null;
  if (!name || name.length > 60) return res.status(400).json({ error: 'Name fehlt' });
  if (pin && !isValidPin(pin)) return res.status(400).json({ error: 'PIN muss 6 bis 12 Ziffern haben' });
  try {
    const { rows } = await pool.query(
      'insert into users (name, rolle, pin_hash) values ($1, $2, $3) returning *',
      [name, rolle, pin ? await hashPin(pin) : null]
    );
    res.status(201).json(publicUser(rows[0]));
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Name existiert bereits' });
    throw err;
  }
});

app.patch('/api/users/:id', requireLogin, requireLeitung, async (req, res) => {
  const { rows } = await pool.query('select * from users where id = $1', [req.params.id]).catch(() => ({ rows: [] }));
  const u = rows[0];
  if (!u) return res.status(404).json({ error: 'Nicht gefunden' });
  const b = req.body || {};
  const name = b.name !== undefined ? String(b.name).trim() : u.name;
  const rolle = b.rolle !== undefined ? b.rolle : u.rolle;
  const aktiv = b.aktiv !== undefined ? !!b.aktiv : u.aktiv;
  if (!name || name.length > 60) return res.status(400).json({ error: 'Name fehlt' });
  if (!ROLLEN.includes(rolle)) return res.status(400).json({ error: 'Ungültige Rolle' });
  if (b.pin !== undefined && !isValidPin(String(b.pin))) return res.status(400).json({ error: 'PIN muss 6 bis 12 Ziffern haben' });
  if (u.id === req.user.id && (rolle !== 'leitung' || !aktiv)) {
    return res.status(400).json({ error: 'Eigene Leitungsrolle kann nicht entzogen werden' });
  }
  const pinHash = b.pin !== undefined ? await hashPin(String(b.pin)) : u.pin_hash;
  try {
    const client = await pool.connect();
    try {
      await client.query('begin');
      const r = await client.query(
        `update users set name = $2, rolle = $3, aktiv = $4, pin_hash = $5,
           fehlversuche = case when $6 then 0 else fehlversuche end,
           gesperrt_bis = case when $6 then null else gesperrt_bis end
         where id = $1 returning *`,
        [u.id, name, rolle, aktiv, pinHash, b.pin !== undefined]
      );
      // Umbenennen: bisherige Einträge mitziehen, damit Auswertungen je Person stimmen.
      if (name !== u.name) await client.query('update funnel_entries set mitarbeiter = $2 where mitarbeiter = $1', [u.name, name]);
      // Deaktivieren oder neue PIN: offene Sitzungen beenden.
      if (!aktiv || b.pin !== undefined) await client.query('delete from sessions where user_id = $1 and user_id <> $2', [u.id, req.user.id]);
      await client.query('commit');
      res.json(publicUser(r.rows[0]));
    } catch (err) {
      await client.query('rollback');
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Name existiert bereits' });
    throw err;
  }
});

// --- Fallliste ---
registerFaelle(app, { pool, broadcast, requireLogin, berlinNow, standorte: STANDORTE });

// Fehler einheitlich behandeln
app.use('/api', (err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Serverfehler' });
});

// --- Frontend ---
const distDir = path.resolve(__dirname, '..', 'dist');
app.use(express.static(distDir, { index: false, maxAge: '1h' }));
app.get(/^(?!\/api\/).*/, (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(distDir, 'index.html'));
});

// ---------- Start ----------

async function bootstrap() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(sql);
  // Erste Leitung anlegen, falls noch keine existiert.
  // Fallliste: Starttag merken (Unterschrift-Tipps ab hier erscheinen unter "Klären").
  // Standard: Start der neuen Tracker-Adresse. Davor nachmigrierte Unterschrift-Tipps landen so nicht unter "Klären".
  await pool.query(
    `insert into system_status (schluessel, wert) values ('fallliste_start', $1) on conflict (schluessel) do nothing`,
    [process.env.FALLLISTE_START || '2027-01-01']
  );
  const { rows } = await pool.query(`select count(*)::int as n from users where rolle = 'leitung' and aktiv and pin_hash is not null`);
  if (rows[0].n === 0) {
    const name = process.env.ADMIN_NAME;
    const pin = process.env.ADMIN_PIN;
    if (name && pin && isValidPin(pin)) {
      await pool.query(
        `insert into users (name, rolle, pin_hash) values ($1, 'leitung', $2)
         on conflict (name) do update set rolle = 'leitung', pin_hash = excluded.pin_hash, aktiv = true`,
        [name, await hashPin(pin)]
      );
      console.log(`Leitung "${name}" angelegt.`);
    } else {
      console.warn('Keine Leitung mit PIN vorhanden. ADMIN_NAME und ADMIN_PIN (6–12 Ziffern) setzen.');
    }
  }
}

bootstrap()
  .then(() => {
    automatikStarten(pool, berlinNow, broadcast);
    app.listen(PORT, () => console.log(`Funnel Tracker läuft auf Port ${PORT}`));
  })
  .catch((err) => { console.error(err); process.exit(1); });
