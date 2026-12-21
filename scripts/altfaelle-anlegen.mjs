// Einmalig: Platzhalter für Planbesprechungen anlegen, die vor dem Start der Fallliste
// getippt wurden (Standard: ab 01.10.2026). Sie erscheinen in "Heute" unter "Zuordnen",
// gestaffelt höchstens 5 pro Tag und Standort, jeweils mit dem Knopf "Erledigt".
//
// Ein Eintrag mit anzahl > 1 (Sammelnachtrag) ergibt entsprechend viele Platzhalter.
// Mehrfaches Ausführen ist unschädlich: Einträge, zu denen schon Fälle existieren, werden übersprungen.
//
// Aufruf (z. B. im Terminal des Coolify-Containers):
//   DATABASE_URL=... node scripts/altfaelle-anlegen.mjs
// Optional: SEIT=2026-10-01 (erster Tag), BIS=2026-12-31 (letzter Tag), DRY_RUN=1 (nur zählen).

import pg from 'pg';

const { DATABASE_URL, SEIT = '2026-10-01', BIS, DRY_RUN } = process.env;
if (!DATABASE_URL) {
  console.error('DATABASE_URL setzen.');
  process.exit(1);
}
pg.types.setTypeParser(1082, (v) => v);

const pool = new pg.Pool({ connectionString: DATABASE_URL });
const client = await pool.connect();
try {
  await client.query('begin');
  // Starttag der Fallliste: Arzt-Tipps ab diesem Tag haben ihren Platzhalter bereits automatisch.
  const st = await client.query(`select wert from system_status where schluessel = 'fallliste_start'`);
  const bis = BIS || st.rows[0]?.wert;
  if (!bis) throw new Error('Fallliste noch nicht gestartet (system_status.fallliste_start fehlt). BIS setzen.');

  const { rows } = await client.query(
    `select e.id, e.datum, e.standort, e.mitarbeiter, e.anzahl,
            (select count(*)::int from faelle f where f.pb_entry_id = e.id) as vorhanden
     from funnel_entries e
     where e.werttyp = 'planbesprechung' and e.datum >= $1 and e.datum < $2
     order by e.datum, e.uhrzeit`,
    [SEIT, bis]
  );
  const zaehler = {};
  let neu = 0;
  for (const e of rows) {
    const fehlen = Math.max(0, e.anzahl - e.vorhanden);
    for (let i = 0; i < fehlen; i++) {
      if (!DRY_RUN) {
        const ins = await client.query(
          `insert into faelle (standort, pb_entry_id, pb_datum, arzt, altfall) values ($1, $2, $3, $4, true) returning id`,
          [e.standort, e.id, e.datum, e.mitarbeiter]
        );
        await client.query(
          `insert into fall_ereignisse (fall_id, art, knopf) values ($1, 'angelegt', 'altfall_skript')`,
          [ins.rows[0].id]
        );
      }
      zaehler[e.standort] = (zaehler[e.standort] || 0) + 1;
      neu += 1;
    }
  }
  await client.query(DRY_RUN ? 'rollback' : 'commit');
  console.log(`${DRY_RUN ? '[Probelauf] ' : ''}Zeitraum ${SEIT} bis vor ${bis}: ${rows.length} Arzt-Tipps, ${neu} Platzhalter ${DRY_RUN ? 'würden angelegt' : 'angelegt'}.`);
  for (const [s, n] of Object.entries(zaehler)) {
    console.log(`  ${s}: ${n} (bei 5 pro Tag etwa ${Math.ceil(n / 5)} Arbeitstage)`);
  }
} catch (err) {
  await client.query('rollback');
  console.error(err.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
