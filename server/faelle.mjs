// Fallliste (hagar.convert): Nachverfolgung offener Behandlungspläne nach der Planbesprechung.
//
// Grundsätze:
// - Ein Fall entsteht automatisch aus dem Arzt-Tipp "Planbesprechung" (Platzhalter).
// - Der Empfang ordnet Patientennummer und Kostenträger zu und arbeitet die Ansicht "Heute" ab.
// - Gespeichert werden nur Patientennummer, Kostenträger, Daten und Knopfdrücke: keine Namen,
//   keine Diagnosen, keine Beträge. Nichts verlässt den eigenen Server.
// - Es werden keine Nachrichten an Patienten verschickt.

import { plusWerktage, naechsterWerktag, plusTage } from './werktage.mjs';

export const OFFENE_STATUS = ['offen', 'unterschrieben', 'start_gebucht'];
const ENDSTATUS = ['begonnen', 'abgelehnt', 'ruhend', 'gesperrt', 'verworfen'];
const ABLEHNUNGSGRUENDE = ['kosten', 'zeitpunkt', 'andere_praxis', 'keine_behandlung', 'versicherung_lehnt_ab', 'sonstiges'];
const BEHANDLUNGSARTEN = ['aligner', 'festsitzend', 'herausnehmbar'];
const ALTFAELLE_PRO_TAG = 5;
const NICHT_ERREICHT_MAX = 3;
const RUHEND_NACH_TAGEN = 90;
const LOESCHEN_NACH_MONATEN = 24;

// Wiedervorlage in Werktagen
const WV = {
  privat: 7,
  gkv: 21,
  ueberlegt: 10,
  finanzierung: 5,
  zweitmeinung: 15,
  spaeter_vorlauf: 15,
  nicht_erreicht: 2,
  rueckruf: 2,
  versicherung: 15,
  arzt_anrufen: 2,
  start_nach_unterschrift: 3,
};

export class Antwort extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const istDatum = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const istMonat = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const spaetestens = (a, b) => (a > b ? a : b);

// Patientennummer: nur Ziffern, auf 8 Stellen mit führenden Nullen aufgefüllt (wie in iVoris).
export function normNummer(v) {
  const s = String(v ?? '').replace(/\s/g, '');
  if (!/^[0-9]{1,8}$/.test(s)) return null;
  return s.padStart(8, '0');
}

async function tx(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const r = await fn(client);
    await client.query('commit');
    return r;
  } catch (err) {
    await client.query('rollback');
    throw err;
  } finally {
    client.release();
  }
}

// Ändert erlaubte Felder eines Falls und protokolliert Vorher/Nachher.
async function aendern(client, fall, changes, { knopf, userId, art = 'knopf' }) {
  const keys = Object.keys(changes);
  const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
  const { rows } = await client.query(
    `update faelle set ${sets}, geaendert_am = now() where id = $1 returning *`,
    [fall.id, ...keys.map((k) => changes[k])]
  );
  const vorher = Object.fromEntries(keys.map((k) => [k, fall[k] ?? null]));
  await client.query(
    'insert into fall_ereignisse (fall_id, art, knopf, vorher, nachher, user_id) values ($1, $2, $3, $4, $5, $6)',
    [fall.id, art, knopf, JSON.stringify(vorher), JSON.stringify(changes), userId ?? null]
  );
  return rows[0];
}

async function ereignis(client, fallId, art, knopf, nachher, userId) {
  await client.query(
    'insert into fall_ereignisse (fall_id, art, knopf, nachher, user_id) values ($1, $2, $3, $4, $5)',
    [fallId, art, knopf, nachher ? JSON.stringify(nachher) : null, userId ?? null]
  );
}

// ---------- Aufrufe aus der Eintragslogik (gleiche Transaktion) ----------

// Arzt-Tipp "Planbesprechung" -> Platzhalter.
// Trägt der Arzt die Pat.-Nr. (und optional den Kostenträger) gleich mit ein, wird der Fall
// direkt zugeordnet; ohne Kostenträger steht er mit vorausgefüllter Nummer unter "Zuordnen".
export async function platzhalterAnlegen(client, entry, userId, arztAngaben = {}) {
  const nr = arztAngaben.patientennummer ? normNummer(arztAngaben.patientennummer) : null;
  const { rows } = await client.query(
    `insert into faelle (standort, pb_entry_id, pb_datum, arzt, patientennummer) values ($1, $2, $3, $4, $5) returning *`,
    [entry.standort, entry.id, entry.datum, entry.mitarbeiter, nr]
  );
  await ereignis(client, rows[0].id, 'angelegt', nr ? 'arzt_tipp_mit_nummer' : 'arzt_tipp', nr ? { patientennummer: nr } : null, userId);
  if (nr && ['privat', 'gkv'].includes(arztAngaben.kostentraeger)) {
    await knopfAnwenden(client, rows[0], 'zuordnen', { patientennummer: nr, art: arztAngaben.kostentraeger }, entry.datum, userId);
  }
}

// Vor dem Löschen eines Eintrags: unberührte Platzhalter mitlöschen, alles andere nach "Klären".
export async function vorEintragLoeschen(client, entry, userId) {
  if (entry.werttyp === 'planbesprechung') {
    const { rows } = await client.query('select * from faelle where pb_entry_id = $1 for update', [entry.id]);
    for (const f of rows) {
      if (f.status === 'unzugeordnet') {
        await client.query('delete from faelle where id = $1', [f.id]);
      } else {
        await aendern(client, f, { klaeren: 'Arzt-Tipp wurde gelöscht' }, { knopf: 'arzt_tipp_geloescht', userId, art: 'system' });
      }
    }
  }
  if (entry.werttyp === 'unterschriebene_unterlagen') {
    const { rows } = await client.query(
      `select f.* from unterschrift_zuordnung z join faelle f on f.id = z.fall_id where z.entry_id = $1 for update of f`,
      [entry.id]
    );
    for (const f of rows) {
      await aendern(client, f, { klaeren: 'Unterschrift-Tipp wurde gelöscht' }, { knopf: 'unterschrift_geloescht', userId, art: 'system' });
    }
  }
}

// ---------- Knöpfe ----------

const ERLAUBT = {
  zuordnen: ['unzugeordnet'],
  kein_fall: ['unzugeordnet'],
  altfall_erledigt: ['unzugeordnet'],
  erreicht: ['offen'],
  nicht_erreicht: ['offen', 'unterschrieben'],
  rueckruf: ['offen', 'unterschrieben'],
  versicherung: ['offen'],
  termin: ['offen', 'unterschrieben', 'start_gebucht', 'ruhend'],
  kein_interesse: ['offen', 'unterschrieben', 'ruhend'],
  unterlagen_da: ['offen', 'ruhend'],
  arzt_anrufen: ['offen', 'ruhend'],
  arzt_erledigt: null, // jeder Status, sofern Rückrufbitte gesetzt
  kontakt_nicht_gewuenscht: ['offen', 'unterschrieben', 'start_gebucht', 'ruhend'],
  notiz: null,
  reaktivieren: ['ruhend', 'abgelehnt'],
  klaeren_erledigt: null,
  verwerfen: null, // nur aus "Klären"
};

async function knopfAnwenden(client, fall, knopf, p, heute, userId) {
  if (!(knopf in ERLAUBT)) throw new Antwort(400, 'Unbekannte Aktion');
  const erlaubt = ERLAUBT[knopf];
  if (erlaubt && !erlaubt.includes(fall.status)) throw new Antwort(409, 'Aktion passt nicht zum aktuellen Stand des Falls. Bitte Ansicht neu laden.');
  const opt = { knopf, userId };
  const morgenWT = naechsterWerktag(plusTage(heute, 1));

  switch (knopf) {
    case 'zuordnen': {
      const nr = normNummer(p.patientennummer);
      if (!nr) throw new Antwort(400, 'Patientennummer: bis zu 8 Ziffern');
      const art = p.art; // 'privat' | 'gkv' | 'sofort'
      if (!['privat', 'gkv', 'sofort'].includes(art)) throw new Antwort(400, 'Kostenträger fehlt');
      const behandlungsart = BEHANDLUNGSARTEN.includes(p.behandlungsart) ? p.behandlungsart : null;
      // Gleiche Nummer mit offenem Fall: alter Fall wird abgelöst, neuer Fall bekommt die nächste Version.
      const alt = await client.query(
        `select * from faelle where patientennummer = $1 and status = any($2) and id <> $3 for update`,
        [nr, OFFENE_STATUS, fall.id]
      );
      for (const a of alt.rows) {
        await aendern(client, a, { status: 'verworfen', grund: 'neue_version', wiedervorlage: null }, { knopf: 'neue_version', userId, art: 'system' });
      }
      const v = await client.query('select coalesce(max(version), 0) + 1 as v from faelle where patientennummer = $1', [nr]);
      const basis = { patientennummer: nr, behandlungsart, version: v.rows[0].v, klaeren: null };
      if (art === 'sofort') {
        const kt = ['privat', 'gkv'].includes(p.kostentraeger) ? p.kostentraeger : null;
        return aendern(client, fall, {
          ...basis, kostentraeger: kt, status: 'unterschrieben', unterschrieben_am: heute, angenommen_am: heute,
          wiedervorlage: plusWerktage(heute, WV.start_nach_unterschrift),
        }, opt);
      }
      const wv = naechsterWerktag(spaetestens(heute, plusWerktage(fall.pb_datum, WV[art])));
      return aendern(client, fall, { ...basis, kostentraeger: art, status: 'offen', wiedervorlage: wv, offen_seit: heute }, opt);
    }
    case 'kein_fall':
      return aendern(client, fall, { status: 'verworfen', grund: 'kein_fall' }, opt);
    case 'altfall_erledigt':
      if (!fall.altfall) throw new Antwort(409, 'Kein Altfall');
      return aendern(client, fall, { status: 'verworfen', grund: 'altfall_erledigt' }, opt);
    case 'erreicht': {
      const g = p.grund;
      let wv;
      if (g === 'spaeter') {
        if (!istMonat(p.monat)) throw new Antwort(400, 'Monat fehlt');
        wv = spaetestens(morgenWT, plusWerktage(`${p.monat}-01`, -WV.spaeter_vorlauf));
      } else if (['ueberlegt', 'finanzierung', 'zweitmeinung'].includes(g)) {
        wv = plusWerktage(heute, WV[g]);
      } else {
        throw new Antwort(400, 'Ergebnis des Gesprächs fehlt');
      }
      return aendern(client, fall, { grund: g, wiedervorlage: wv, versuche_in_folge: 0 }, opt);
    }
    case 'nicht_erreicht': {
      const n = fall.versuche_in_folge + 1;
      if (fall.status === 'offen' && n >= NICHT_ERREICHT_MAX) {
        return aendern(client, fall, { versuche_in_folge: n, status: 'ruhend', grund: 'nicht_erreicht', wiedervorlage: null }, opt);
      }
      return aendern(client, fall, { versuche_in_folge: n, wiedervorlage: plusWerktage(heute, WV.nicht_erreicht) }, opt);
    }
    case 'rueckruf': {
      const d = p.datum ? p.datum : plusWerktage(heute, WV.rueckruf);
      if (!istDatum(d) || d < heute) throw new Antwort(400, 'Rückrufdatum ungültig');
      return aendern(client, fall, { grund: 'rueckruf', wiedervorlage: d, versuche_in_folge: 0 }, opt);
    }
    case 'versicherung':
      return aendern(client, fall, { grund: 'versicherung', wiedervorlage: plusWerktage(heute, WV.versicherung), versuche_in_folge: 0 }, opt);
    case 'termin': {
      if (!istDatum(p.datum)) throw new Antwort(400, 'Datum des Behandlungsbeginns fehlt');
      return aendern(client, fall, {
        status: 'start_gebucht', starttermin: p.datum, angenommen_am: fall.angenommen_am || heute,
        wiedervorlage: null, versuche_in_folge: 0, arzt_rueckruf: false,
      }, opt);
    }
    case 'kein_interesse': {
      if (!ABLEHNUNGSGRUENDE.includes(p.grund)) throw new Antwort(400, 'Grund fehlt');
      return aendern(client, fall, { status: 'abgelehnt', ablehnungsgrund: p.grund, wiedervorlage: null, arzt_rueckruf: false }, opt);
    }
    case 'unterlagen_da':
      return aendern(client, fall, {
        status: 'unterschrieben', grund: 'unterlagen_schon_da', unterschrieben_am: heute,
        angenommen_am: fall.angenommen_am || heute, versuche_in_folge: 0,
        wiedervorlage: plusWerktage(heute, WV.start_nach_unterschrift),
      }, opt);
    case 'arzt_anrufen':
      return aendern(client, fall, { arzt_rueckruf: true, wiedervorlage: plusWerktage(heute, WV.arzt_anrufen) }, opt);
    case 'arzt_erledigt':
      if (!fall.arzt_rueckruf) throw new Antwort(409, 'Keine Rückrufbitte offen');
      return aendern(client, fall, { arzt_rueckruf: false, wiedervorlage: fall.status === 'offen' ? morgenWT : fall.wiedervorlage }, opt);
    case 'kontakt_nicht_gewuenscht':
      return aendern(client, fall, { status: 'gesperrt', grund: 'kontakt_nicht_gewuenscht', wiedervorlage: null, arzt_rueckruf: false }, opt);
    case 'notiz': {
      const t = String(p.text ?? '').trim();
      if (t.length > 140) throw new Antwort(400, 'Notiz höchstens 140 Zeichen');
      return aendern(client, fall, { notiz: t || null }, opt);
    }
    case 'reaktivieren':
      return aendern(client, fall, { status: 'offen', grund: 'reaktiviert', ablehnungsgrund: null, wiedervorlage: heute, versuche_in_folge: 0, offen_seit: heute }, opt);
    case 'klaeren_erledigt':
      return aendern(client, fall, { klaeren: null }, opt);
    case 'verwerfen':
      if (!fall.klaeren) throw new Antwort(409, 'Nur über "Klären" möglich');
      return aendern(client, fall, { status: 'verworfen', grund: 'geklaert_verworfen', klaeren: null, wiedervorlage: null, arzt_rueckruf: false }, opt);
  }
  throw new Antwort(400, 'Unbekannte Aktion');
}

// ---------- Nächtliche Automatik ----------

export async function naechtlicherLauf(pool, heute) {
  return tx(pool, async (c) => {
    const grenze = plusTage(heute, -RUHEND_NACH_TAGEN);
    const ruhend = await c.query(
      `with u as (
         update faelle set status = 'ruhend', grund = '90_tage', wiedervorlage = null, geaendert_am = now()
         where status = 'offen' and greatest(pb_datum, offen_seit) < $1 returning id)
       insert into fall_ereignisse (fall_id, art, knopf, nachher)
       select id, 'automatik', '90_tage', '{"status":"ruhend"}'::jsonb from u`,
      [grenze]
    );
    const begonnen = await c.query(
      `with u as (
         update faelle set status = 'begonnen', geaendert_am = now()
         where status = 'start_gebucht' and starttermin < $1 returning id)
       insert into fall_ereignisse (fall_id, art, knopf, nachher)
       select id, 'automatik', 'start_vorbei', '{"status":"begonnen"}'::jsonb from u`,
      [heute]
    );
    // Löschkonzept: Patientennummer 24 Monate nach Abschluss entfernen (auch aus dem Protokoll).
    const geloescht = await c.query(
      `with u as (
         update faelle set patientennummer = null, notiz = null
         where status = any($1) and patientennummer is not null
           and geaendert_am < now() - make_interval(months => $2)
         returning id)
       update fall_ereignisse e set vorher = e.vorher - 'patientennummer' - 'notiz', nachher = e.nachher - 'patientennummer' - 'notiz'
       from u where e.fall_id = u.id`,
      [ENDSTATUS, LOESCHEN_NACH_MONATEN]
    );
    await c.query(
      `insert into system_status (schluessel, wert) values ('letzter_lauf', $1)
       on conflict (schluessel) do update set wert = excluded.wert`,
      [heute]
    );
    return { ruhend: ruhend.rowCount, begonnen: begonnen.rowCount, nummern_entfernt: geloescht.rowCount };
  });
}

// Läuft täglich ab 2 Uhr (Berlin) einmal; holt einen verpassten Lauf nach dem Neustart nach.
export function automatikStarten(pool, berlinNow, broadcast) {
  const pruefen = async () => {
    try {
      const { datum, uhrzeit } = berlinNow();
      if (uhrzeit < '02:00:00') return;
      const { rows } = await pool.query(`select wert from system_status where schluessel = 'letzter_lauf'`);
      if (rows[0]?.wert === datum) return;
      const r = await naechtlicherLauf(pool, datum);
      console.log(`Fallliste: nächtlicher Lauf ${datum}`, r);
      broadcast('faelle');
    } catch (err) {
      console.error('Fallliste: nächtlicher Lauf fehlgeschlagen', err);
    }
  };
  setTimeout(pruefen, 5000).unref();
  setInterval(pruefen, 10 * 60 * 1000).unref();
}

// ---------- API ----------

export function registerFaelle(app, { pool, broadcast, requireLogin, berlinNow, standorte }) {
  const route = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof Antwort) return res.status(err.status).json({ error: err.message });
      if (err.code === '23505') return res.status(409).json({ error: 'Für diese Patientennummer gibt es bereits einen offenen Fall.' });
      throw err;
    }
  };
  const standortParam = (req) => {
    const s = String(req.query.standort || '');
    if (!standorte.includes(s)) throw new Antwort(400, 'Standort fehlt');
    return s;
  };
  const startDatum = async () => {
    const { rows } = await pool.query(`select wert from system_status where schluessel = 'fallliste_start'`);
    return rows[0]?.wert ?? berlinNow().datum;
  };

  // Ansicht "Heute" für einen Standort.
  app.get('/api/faelle/heute', requireLogin, route(async (req, res) => {
    const s = standortParam(req);
    const heute = berlinNow().datum;
    const [zuordnen, altErledigt, anrufen, start, klaeren, unterschriften] = await Promise.all([
      pool.query(
        `select * from faelle where standort = $1 and status = 'unzugeordnet'
         order by altfall, pb_datum, erstellt_am`, [s]),
      pool.query(
        `select count(distinct e.fall_id)::int as n from fall_ereignisse e join faelle f on f.id = e.fall_id
         where f.altfall and f.standort = $1 and e.art = 'knopf'
           and e.knopf in ('zuordnen', 'kein_fall', 'altfall_erledigt')
           and (e.am at time zone 'Europe/Berlin')::date = $2`, [s, heute]),
      pool.query(
        `select * from faelle where standort = $1 and status = 'offen' and wiedervorlage <= $2
         order by wiedervorlage, pb_datum`, [s, heute]),
      pool.query(
        `select * from faelle where standort = $1 and status = 'unterschrieben' and starttermin is null
           and wiedervorlage <= $2 order by wiedervorlage`, [s, heute]),
      pool.query(`select * from faelle where standort = $1 and klaeren is not null order by geaendert_am`, [s]),
      pool.query(
        `select e.id, e.datum, e.uhrzeit, e.mitarbeiter from funnel_entries e
         left join unterschrift_zuordnung z on z.entry_id = e.id
         where e.standort = $1 and e.werttyp = 'unterschriebene_unterlagen' and e.datum >= $2 and z.entry_id is null
         order by e.datum, e.uhrzeit`, [s, await startDatum()]),
    ]);
    const neu = zuordnen.rows.filter((f) => !f.altfall);
    const alt = zuordnen.rows.filter((f) => f.altfall);
    const altFrei = Math.max(0, ALTFAELLE_PRO_TAG - altErledigt.rows[0].n);
    res.json({
      heute,
      zuordnen: [...neu, ...alt.slice(0, altFrei)],
      altfaelle_rest: Math.max(0, alt.length - altFrei),
      anrufen: anrufen.rows,
      start: start.rows,
      klaeren: { faelle: klaeren.rows, unterschriften: unterschriften.rows },
    });
  }));

  // Auswahl für die Unterschrift: offene und ruhende Fälle, eigener Standort zuerst.
  app.get('/api/faelle/offen', requireLogin, route(async (req, res) => {
    const s = standortParam(req);
    const { rows } = await pool.query(
      `select id, standort, pb_datum, arzt, patientennummer, kostentraeger, status from faelle
       where status in ('offen', 'ruhend') and patientennummer is not null
       order by (standort = $1) desc, (status = 'offen') desc, pb_datum desc`, [s]);
    res.json(rows);
  }));

  // Suche nach Patientennummer (auch ohne führende Nullen).
  app.get('/api/faelle/suche', requireLogin, route(async (req, res) => {
    const q = String(req.query.nr || '').replace(/\D/g, '');
    if (q.length < 3) return res.json([]);
    const { rows } = await pool.query(
      `select * from faelle where patientennummer like '%' || $1 order by erstellt_am desc limit 20`, [q]);
    res.json(rows);
  }));

  // Rückrufbitten an den angemeldeten Arzt.
  app.get('/api/faelle/arzt', requireLogin, route(async (req, res) => {
    const { rows } = await pool.query(
      `select id, standort, pb_datum, patientennummer, kostentraeger, status, notiz from faelle
       where arzt_rueckruf and arzt = $1 order by pb_datum`, [req.user.name]);
    res.json(rows);
  }));

  app.get('/api/faelle/:id/verlauf', requireLogin, route(async (req, res) => {
    const { rows } = await pool.query(
      `select e.am, e.art, e.knopf, e.nachher, u.name as von from fall_ereignisse e
       left join users u on u.id = e.user_id where e.fall_id = $1 order by e.am`, [req.params.id]).catch(() => ({ rows: [] }));
    res.json(rows);
  }));

  app.post('/api/faelle/:id/aktion', requireLogin, route(async (req, res) => {
    const knopf = String(req.body?.knopf || '');
    const heute = berlinNow().datum;
    const fall = await tx(pool, async (c) => {
      const { rows } = await c.query('select * from faelle where id = $1 for update', [req.params.id]).catch(() => ({ rows: [] }));
      if (!rows[0]) throw new Antwort(404, 'Fall nicht gefunden');
      return knopfAnwenden(c, rows[0], knopf, req.body || {}, heute, req.user.id);
    });
    broadcast('faelle');
    res.json(fall);
  }));

  // Tipp "Unterlagen unterzeichnet" einem Fall zuordnen.
  // Body: { entry_id, fall_id } | { entry_id, luecke: { patientennummer?, kostentraeger? } } | { entry_id, kein_hkp: true }
  app.post('/api/faelle/unterschrift', requireLogin, route(async (req, res) => {
    const b = req.body || {};
    const ergebnis = await tx(pool, async (c) => {
      const { rows } = await c.query(
        `select e.*, z.entry_id as schon from funnel_entries e
         left join unterschrift_zuordnung z on z.entry_id = e.id where e.id = $1 for update of e`, [b.entry_id]).catch(() => ({ rows: [] }));
      const entry = rows[0];
      if (!entry || entry.werttyp !== 'unterschriebene_unterlagen') throw new Antwort(404, 'Unterschrift-Tipp nicht gefunden');
      if (entry.schon) throw new Antwort(409, 'Dieser Tipp ist bereits zugeordnet');
      const zuordnung = (fallId, art) => c.query(
        'insert into unterschrift_zuordnung (entry_id, fall_id, art, user_id) values ($1, $2, $3, $4)',
        [entry.id, fallId, art, req.user.id]);
      const wvStart = plusWerktage(entry.datum, WV.start_nach_unterschrift);

      if (b.kein_hkp) {
        await zuordnung(null, 'kein_hkp');
        return { ok: true };
      }
      if (b.fall_id) {
        const f = await c.query('select * from faelle where id = $1 for update', [b.fall_id]).catch(() => ({ rows: [] }));
        const fall = f.rows[0];
        if (!fall || !['offen', 'ruhend'].includes(fall.status)) throw new Antwort(409, 'Fall ist nicht mehr offen. Bitte Liste neu laden.');
        const neu = await aendern(c, fall, {
          status: 'unterschrieben', unterschrieben_am: entry.datum, angenommen_am: fall.angenommen_am || entry.datum,
          wiedervorlage: wvStart, versuche_in_folge: 0, arzt_rueckruf: false,
        }, { knopf: 'unterschrift', userId: req.user.id });
        await zuordnung(fall.id, 'fall');
        return neu;
      }
      if (b.luecke) {
        let nr = null;
        if (b.luecke.patientennummer) {
          nr = normNummer(b.luecke.patientennummer);
          if (!nr) throw new Antwort(400, 'Patientennummer: bis zu 8 Ziffern');
          const offen = await c.query(`select 1 from faelle where patientennummer = $1 and status in ('offen', 'ruhend')`, [nr]);
          if (offen.rows.length) throw new Antwort(409, 'Für diese Nummer gibt es einen offenen Fall. Bitte in der Liste auswählen.');
        }
        const kt = ['privat', 'gkv'].includes(b.luecke.kostentraeger) ? b.luecke.kostentraeger : null;
        const ins = await c.query(
          `insert into faelle (standort, pb_datum, arzt, patientennummer, kostentraeger, status, unterschrieben_am,
             angenommen_am, wiedervorlage, erfassungsluecke)
           values ($1, $2, '–', $3, $4, 'unterschrieben', $2, $2, $5, true) returning *`,
          [entry.standort, entry.datum, nr, kt, wvStart]);
        await ereignis(c, ins.rows[0].id, 'angelegt', 'erfassungsluecke', { patientennummer: nr }, req.user.id);
        await zuordnung(ins.rows[0].id, 'luecke');
        return ins.rows[0];
      }
      throw new Antwort(400, 'Auswahl fehlt');
    });
    broadcast('faelle');
    res.json(ergebnis);
  }));

  // Auswertung: Kohorten nach Monat der Planbesprechung, Annahme innerhalb 30/60/90/180 Tagen.
  app.get('/api/faelle/auswertung', requireLogin, route(async (req, res) => {
    const s = String(req.query.standort || 'alle');
    const filter = standorte.includes(s) ? s : null;
    const heute = berlinNow().datum;
    const { rows } = await pool.query(
      `select to_char(pb_datum, 'YYYY-MM') as monat, coalesce(kostentraeger, 'unbekannt') as kt,
              max(pb_datum) as letzter_pb, count(*)::int as n,
              count(*) filter (where angenommen_am - pb_datum <= 30)::int as a30,
              count(*) filter (where angenommen_am - pb_datum <= 60)::int as a60,
              count(*) filter (where angenommen_am - pb_datum <= 90)::int as a90,
              count(*) filter (where angenommen_am - pb_datum <= 180)::int as a180,
              count(*) filter (where angenommen_am is not null)::int as ages,
              count(*) filter (where status = 'abgelehnt')::int as abgelehnt,
              count(*) filter (where status in ('offen', 'ruhend'))::int as offen
       from faelle
       where status not in ('unzugeordnet', 'verworfen') and not erfassungsluecke
         and ($1::text is null or standort = $1)
       group by 1, 2 order by 1, 2`, [filter]);
    const gruende = await pool.query(
      `select ablehnungsgrund as grund, count(*)::int as n from faelle
       where status = 'abgelehnt' and ($1::text is null or standort = $1) group by 1 order by 2 desc`, [filter]);
    const qualitaet = await pool.query(
      `select count(*) filter (where status = 'unzugeordnet' and not altfall)::int as unzugeordnet,
              count(*) filter (where erfassungsluecke)::int as erfassungsluecken,
              count(*) filter (where status = 'offen')::int as offen,
              count(*) filter (where status = 'ruhend')::int as ruhend
       from faelle where ($1::text is null or standort = $1)`, [filter]);
    // Eine Quote nach N Tagen gilt erst, wenn die jüngste Planbesprechung der Kohorte N Tage zurückliegt.
    const kohorten = rows.map((r) => {
      const monatsende = plusTage(`${r.monat}-01`, 40).slice(0, 7) + '-01';
      const letzterTag = plusTage(monatsende, -1);
      const reif = (n) => plusTage(letzterTag, n) <= heute;
      return {
        monat: r.monat, kostentraeger: r.kt, n: r.n, abgelehnt: r.abgelehnt, offen: r.offen,
        nach30: reif(30) ? r.a30 : null, nach60: reif(60) ? r.a60 : null,
        nach90: reif(90) ? r.a90 : null, nach180: reif(180) ? r.a180 : null,
        bisher: r.ages,
      };
    });
    res.json({ heute, kohorten, ablehnungsgruende: gruende.rows, qualitaet: qualitaet.rows[0] });
  }));
}
