// Einmaliger Datenumzug Supabase -> eigenes Postgres (Coolify).
//
// Liest funnel_entries und users seitenweise (je 1000) aus Supabase, legt eine
// JSON-Sicherung ab und schreibt alles mit unveränderten IDs ins neue Postgres.
// Mehrfaches Ausführen ist unschädlich (vorhandene IDs werden übersprungen).
// Am Ende werden Anzahl und Summen je Werttyp auf beiden Seiten verglichen.
//
// Aufruf (z. B. im Terminal des Coolify-Containers):
//   SUPABASE_URL=... SUPABASE_KEY=... DATABASE_URL=... node scripts/migrate-from-supabase.mjs
// Optional: DRY_RUN=1 liest nur und vergleicht, ohne zu schreiben.

import pg from 'pg';
import fs from 'node:fs';

const { SUPABASE_URL, SUPABASE_KEY, DATABASE_URL, DRY_RUN, BACKUP_DIR = '.' } = process.env;
if (!SUPABASE_URL || !SUPABASE_KEY || !DATABASE_URL) {
  console.error('SUPABASE_URL, SUPABASE_KEY und DATABASE_URL setzen.');
  process.exit(1);
}

pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(1083, (v) => v);

async function fetchAll(table) {
  const all = [];
  for (let offset = 0; ; offset += 1000) {
    const url = `${SUPABASE_URL}/rest/v1/${table}?select=*&order=id.asc&limit=1000&offset=${offset}`;
    const res = await fetch(url, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } });
    if (!res.ok) throw new Error(`${table}: HTTP ${res.status} ${await res.text()}`);
    const page = await res.json();
    all.push(...page);
    if (page.length === 0) break;
  }
  return all;
}

function summary(rows) {
  const s = {};
  for (const r of rows) {
    const k = `${r.standort}/${r.werttyp}`;
    s[k] = (s[k] || 0) + Number(r.anzahl);
  }
  return s;
}

const entries = await fetchAll('funnel_entries');
const users = await fetchAll('users');
console.log(`Supabase: ${entries.length} Einträge, ${users.length} Benutzer`);

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backup = `${BACKUP_DIR}/supabase-backup-${stamp}.json`;
fs.writeFileSync(backup, JSON.stringify({ exportiert_am: new Date().toISOString(), users, funnel_entries: entries }, null, 1));
console.log(`Sicherung geschrieben: ${backup}`);

const pool = new pg.Pool({ connectionString: DATABASE_URL });

if (!DRY_RUN) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    for (const u of users) {
      await client.query(
        `insert into users (id, name) values ($1, $2) on conflict do nothing`,
        [u.id, u.name]
      );
    }
    let neu = 0;
    for (const e of entries) {
      const r = await client.query(
        `insert into funnel_entries (id, datum, uhrzeit, standort, bereich, mitarbeiter, werttyp, anzahl,
           erstellt_am, geaendert_am, standort_quelle, benutzer_quelle)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) on conflict (id) do nothing`,
        [e.id, e.datum, e.uhrzeit, e.standort, e.bereich, e.mitarbeiter, e.werttyp, e.anzahl ?? 1,
         e.erstellt_am, e.geaendert_am, e.standort_quelle ?? null, e.benutzer_quelle ?? null]
      );
      neu += r.rowCount;
    }
    await client.query('commit');
    console.log(`Neu übernommen: ${neu} Einträge`);
  } catch (err) {
    await client.query('rollback');
    throw err;
  } finally {
    client.release();
  }
}

// Abgleich: jeder Supabase-Eintrag muss im Ziel existieren, Summen müssen stimmen.
const ids = entries.map((e) => e.id);
const { rows: target } = await pool.query(
  'select id, standort, werttyp, anzahl from funnel_entries where id = any($1::uuid[])',
  [ids]
);
const a = summary(entries);
const b = summary(target);
let ok = target.length === entries.length;
for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
  const mark = a[k] === b[k] ? 'ok' : 'ABWEICHUNG';
  if (a[k] !== b[k]) ok = false;
  console.log(`${k.padEnd(45)} Supabase ${String(a[k] ?? 0).padStart(5)}  Neu ${String(b[k] ?? 0).padStart(5)}  ${mark}`);
}
const { rows: [{ n }] } = await pool.query('select count(*)::int as n from funnel_entries');
console.log(`Ziel gesamt: ${n} Einträge (davon aus Supabase gefunden: ${target.length})`);
console.log(ok ? 'ABGLEICH OK' : (DRY_RUN ? 'Trockenlauf: Ziel noch nicht befüllt.' : 'ABGLEICH FEHLGESCHLAGEN'));
await pool.end();
process.exit(ok || DRY_RUN ? 0 : 2);
