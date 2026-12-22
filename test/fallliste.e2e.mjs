// Ende-zu-Ende-Test der Fallliste mit synthetischen Daten (keine echten Patientennummern).
import assert from 'node:assert/strict';
// Nur gegen eine TESTINSTANZ mit leerer Datenbank laufen lassen, nie gegen den Live-Tracker.
// Aufruf: BASE=http://localhost:3000 ADMIN_NAME=... ADMIN_PIN=... npm run test:e2e
const BASE = process.env.BASE || 'http://localhost:3000';
function client() {
  let cookie = '';
  const call = async (method, path, body) => {
    const r = await fetch(BASE + '/api' + path, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const j = await r.json().catch(() => ({}));
    return { status: r.status, body: j };
  };
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), del: (p) => call('DELETE', p) };
}
const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.body)); return r.body; };
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('  ok', name); };

const admin = client();
ok(await admin.post('/login', { name: process.env.ADMIN_NAME, pin: process.env.ADMIN_PIN }));
for (const [name, rolle] of [['TT', 'erfassung'], ['DR', 'leitung']]) {
  const r = await admin.post('/users', { name, rolle, pin: '937151' }); if (r.status !== 409) ok(r, 201);
}
const empfang = client(); ok(await empfang.post('/login', { name: 'TT', pin: '937151' }));
const arzt = client(); ok(await arzt.post('/login', { name: 'DR', pin: '937151' }));
const S = 'Stadttheater';
const heute = async () => ok(await empfang.get('/faelle/heute?standort=' + S));
const nr = () => String(90000000 + Math.floor(Math.random() * 9999999));

await t('Arzt-Tipp erzeugt Platzhalter', async () => {
  const vor = (await heute()).zuordnen.length;
  ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung' }), 201);
  const h = await heute();
  assert.equal(h.zuordnen.length, vor + 1);
  assert.equal(h.zuordnen.at(-1).arzt, 'DR');
});

await t('Andere Werttypen erzeugen keinen Platzhalter', async () => {
  const vor = (await heute()).zuordnen.length;
  ok(await empfang.post('/entries', { standort: S, bereich: 'Empfang', werttyp: 'neuaufnahme' }), 201);
  assert.equal((await heute()).zuordnen.length, vor);
});

await t('Arzt-Tipp löschen entfernt unberührten Platzhalter', async () => {
  const { id } = ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung' }), 201);
  const vor = (await heute()).zuordnen.length;
  ok(await arzt.del('/entries/' + id));
  assert.equal((await heute()).zuordnen.length, vor - 1);
});

let privatFall, nummer = nr();
await t('Zuordnen Privat: offen, Wiedervorlage 7 Werktage', async () => {
  const f = (await heute()).zuordnen.find((x) => !x.altfall);
  const r = ok(await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'zuordnen', patientennummer: nummer, art: 'privat' }));
  assert.equal(r.status, 'offen'); assert.equal(r.kostentraeger, 'privat'); assert.equal(r.patientennummer, nummer.padStart(8, '0'));
  assert.ok(r.wiedervorlage > f.pb_datum);
  privatFall = r;
});

await t('Kurze Nummer wird auf 8 Stellen aufgefüllt, Buchstaben abgelehnt', async () => {
  ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung' }), 201);
  const f = (await heute()).zuordnen.find((x) => !x.altfall);
  ok(await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'zuordnen', patientennummer: '12a4', art: 'gkv' }), 400);
  const r = ok(await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'zuordnen', patientennummer: '' + (1000 + Math.floor(Math.random() * 8999)), art: 'gkv' }));
  assert.match(r.patientennummer, /^0000\d{4}$/); assert.equal(r.kostentraeger, 'gkv');
});

await t('Gleiche Nummer: Rückfrage; bei neuem Plan alter Fall abgelöst, Version 2', async () => {
  ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung' }), 201);
  const f = (await heute()).zuordnen.find((x) => !x.altfall);
  const k = await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'zuordnen', patientennummer: nummer, art: 'privat' });
  assert.equal(k.status, 409); assert.equal(k.body.konflikt.id, privatFall.id, 'Rückfrage statt stiller Neuanlage');
  const r = ok(await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'zuordnen', patientennummer: nummer, art: 'privat', bestehend: 'neu' }));
  assert.equal(r.version, 2);
  const such = ok(await empfang.get('/faelle/suche?nr=' + nummer.slice(-5)));
  const alt = such.find((x) => x.id === privatFall.id);
  assert.equal(alt.status, 'verworfen'); assert.equal(alt.grund, 'neue_version');
  privatFall = r;
});

await t('Falscher Knopf zum Status wird abgelehnt', async () => {
  ok(await empfang.post(`/faelle/${privatFall.id}/aktion`, { knopf: 'zuordnen', patientennummer: '1', art: 'gkv' }), 409);
  ok(await empfang.post(`/faelle/${privatFall.id}/aktion`, { knopf: 'quatsch' }), 400);
});

await t('Erreicht mit Wiedervorlage, Nicht erreicht x3 -> ruhend, Wieder aufnehmen', async () => {
  ok(await empfang.post(`/faelle/${privatFall.id}/aktion`, { knopf: 'erreicht' }), 400);
  let r = ok(await empfang.post(`/faelle/${privatFall.id}/aktion`, { knopf: 'erreicht', wochen: 2 }));
  assert.equal(r.grund, 'erreicht');
  r = ok(await empfang.post(`/faelle/${privatFall.id}/aktion`, { knopf: 'erreicht', datum: '2027-09-14' }));
  assert.equal(r.wiedervorlage, '2027-09-14');
  for (let i = 1; i <= 2; i++) {
    r = ok(await empfang.post(`/faelle/${privatFall.id}/aktion`, { knopf: 'nicht_erreicht' }));
    assert.equal(r.versuche_in_folge, i); assert.equal(r.status, 'offen');
  }
  r = ok(await empfang.post(`/faelle/${privatFall.id}/aktion`, { knopf: 'nicht_erreicht' }));
  assert.equal(r.status, 'ruhend');
  r = ok(await empfang.post(`/faelle/${privatFall.id}/aktion`, { knopf: 'reaktivieren' }));
  assert.equal(r.status, 'offen'); assert.equal(r.versuche_in_folge, 0);
  assert.ok((await heute()).anrufen.some((x) => x.id === privatFall.id), 'reaktivierter Fall steht heute in Anrufen');
});

await t('Notiz (max. 140 Zeichen), entfernte Knöpfe abgelehnt', async () => {
  ok(await empfang.post(`/faelle/${privatFall.id}/aktion`, { knopf: 'notiz', text: 'x'.repeat(141) }), 400);
  const r = ok(await empfang.post(`/faelle/${privatFall.id}/aktion`, { knopf: 'notiz', text: 'klärt Finanzierung' }));
  assert.equal(r.notiz, 'klärt Finanzierung');
  for (const k of ['versicherung', 'arzt_anrufen', 'unterlagen_da', 'rueckruf']) ok(await empfang.post(`/faelle/${privatFall.id}/aktion`, { knopf: k }), 400);
});

await t('Unterschrift-Tipp: Fallauswahl -> unterschrieben', async () => {
  const offen = ok(await empfang.get('/faelle/offen?standort=' + S));
  assert.ok(offen.some((x) => x.id === privatFall.id));
  const { id } = ok(await empfang.post('/entries', { standort: S, bereich: 'Empfang', werttyp: 'unterschriebene_unterlagen' }), 201);
  assert.ok((await heute()).klaeren.unterschriften.some((x) => x.id === id), 'vor Zuordnung unter Klären');
  const r = ok(await empfang.post('/faelle/unterschrift', { entry_id: id, fall_id: privatFall.id }));
  assert.equal(r.status, 'unterschrieben'); assert.ok(r.angenommen_am);
  assert.ok(!(await heute()).klaeren.unterschriften.some((x) => x.id === id));
  ok(await empfang.post('/faelle/unterschrift', { entry_id: id, fall_id: privatFall.id }), 409);
  privatFall = r;
});

await t('Unterschrift schließt den Fall ab (nicht mehr in Anrufen)', async () => {
  assert.ok(!(await heute()).anrufen.some((x) => x.id === privatFall.id));
  ok(await empfang.post(`/faelle/${privatFall.id}/aktion`, { knopf: 'nicht_erreicht' }), 409);
});

await t('Unterschrift ohne Fall: Erfassungslücke und "kein HKP"', async () => {
  let { id } = ok(await empfang.post('/entries', { standort: S, bereich: 'Empfang', werttyp: 'unterschriebene_unterlagen' }), 201);
  const r = ok(await empfang.post('/faelle/unterschrift', { entry_id: id, luecke: { patientennummer: nr(), kostentraeger: 'privat' } }));
  assert.equal(r.erfassungsluecke, true); assert.equal(r.status, 'unterschrieben');
  ({ id } = ok(await empfang.post('/entries', { standort: S, bereich: 'Empfang', werttyp: 'unterschriebene_unterlagen' }), 201));
  ok(await empfang.post('/faelle/unterschrift', { entry_id: id, kein_hkp: true }));
});

await t('Zugeordneten Arzt-Tipp löschen -> Fall unter Klären', async () => {
  const { id } = ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung' }), 201);
  const f = (await heute()).zuordnen.find((x) => x.pb_entry_id === id);
  ok(await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'zuordnen', patientennummer: nr(), art: 'gkv' }));
  ok(await arzt.del('/entries/' + id));
  const k = (await heute()).klaeren.faelle.find((x) => x.id === f.id);
  assert.equal(k.klaeren, 'Arzt-Tipp wurde gelöscht');
  ok(await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'verwerfen' }));
});

await t('Termin vereinbart; Kein Interesse mit Grund; Sofort unterschrieben; Kein Fall', async () => {
  const neu = async () => {
    const { id } = ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung' }), 201);
    return (await heute()).zuordnen.find((x) => x.pb_entry_id === id);
  };
  let f = await neu();
  ok(await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'zuordnen', patientennummer: nr(), art: 'privat' }));
  const tv = ok(await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'termin' }));
  assert.equal(tv.status, 'start_gebucht'); assert.ok(tv.angenommen_am);
  assert.ok(ok(await empfang.get('/faelle/offen?standort=' + S)).some((x) => x.id === f.id), 'Termin-Fall bleibt für Unterschrift wählbar');
  f = await neu();
  ok(await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'zuordnen', patientennummer: nr(), art: 'privat' }));
  ok(await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'kein_interesse' }), 400);
  assert.equal(ok(await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'kein_interesse', grund: 'kein_kontakt' })).status, 'abgelehnt');
  f = await neu();
  const s = ok(await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'zuordnen', patientennummer: nr(), art: 'sofort', kostentraeger: 'privat' }));
  assert.equal(s.status, 'unterschrieben');
  f = await neu();
  assert.equal(ok(await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'kein_fall' })).status, 'verworfen');
});

await t('Verlauf protokolliert Knöpfe mit Person', async () => {
  const v = ok(await empfang.get(`/faelle/${privatFall.id}/verlauf`));
  assert.ok(v.some((e) => e.knopf === 'unterschrift' && e.von === 'TT'));
});

await t('Auswertung liefert Kohorten ohne Patientennummern', async () => {
  const a = ok(await empfang.get('/faelle/auswertung?standort=alle'));
  assert.ok(a.kohorten.length > 0);
  assert.ok(!JSON.stringify(a).match(/\d{8}/), 'keine 8-stelligen Nummern in der Auswertung');
});

await t('Ohne Anmeldung kein Zugriff', async () => {
  const anon = client();
  ok(await anon.get('/faelle/heute?standort=' + S), 401);
});

await t('Arzt trägt Pat.-Nr. und Kostenträger ein -> Fall direkt offen', async () => {
  const n1 = nr();
  const { id } = ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung', patientennummer: n1, kostentraeger: 'privat' }), 201);
  const h = await heute();
  assert.ok(!h.zuordnen.some((x) => x.pb_entry_id === id), 'nicht mehr unter Zuordnen');
  const f = ok(await empfang.get('/faelle/suche?nr=' + n1)).find((x) => x.pb_entry_id === id);
  assert.equal(f.status, 'offen'); assert.equal(f.kostentraeger, 'privat'); assert.equal(f.version, 1);
});

await t('Arzt trägt nur Pat.-Nr. ein -> Zuordnen mit vorausgefüllter Nummer', async () => {
  const n1 = nr();
  const { id } = ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung', patientennummer: n1 }), 201);
  const f = (await heute()).zuordnen.find((x) => x.pb_entry_id === id);
  assert.equal(f.patientennummer, n1);
});

await t('Ungültige Nummer vom Arzt: nichts gespeichert', async () => {
  const vor = (await heute()).zuordnen.length;
  ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung', patientennummer: '12x' }), 400);
  assert.equal((await heute()).zuordnen.length, vor);
});

await t('Arzt gibt vorhandene Nummer ein: Rückfrage, nichts gespeichert', async () => {
  const n1 = nr();
  ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung', patientennummer: n1, kostentraeger: 'privat' }), 201);
  const vorEintraege = (await arzt.get('/entries?limit=1000')).body.entries.length;
  const k = await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung', patientennummer: n1, kostentraeger: 'privat' });
  assert.equal(k.status, 409); assert.equal(k.body.konflikt.patientennummer, n1);
  assert.equal((await arzt.get('/entries?limit=1000')).body.entries.length, vorEintraege, 'kein Eintrag bei offener Rückfrage');
});

await t('Folgegespräch (Arzt): kein neuer Fall, abgelehnter Fall läuft wieder', async () => {
  const n1 = nr();
  ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung', patientennummer: n1, kostentraeger: 'gkv' }), 201);
  let f = ok(await empfang.get('/faelle/suche?nr=' + n1))[0];
  ok(await empfang.post(`/faelle/${f.id}/aktion`, { knopf: 'kein_interesse', grund: 'kosten' }));
  ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung', patientennummer: n1, bestehend: 'folge' }), 201);
  const alle = ok(await empfang.get('/faelle/suche?nr=' + n1));
  assert.equal(alle.length, 1, 'kein Doppelfall');
  assert.equal(alle[0].status, 'offen'); assert.equal(alle[0].grund, 'folgegespraech'); assert.equal(alle[0].version, 1);
});

await t('Folgegespräch (Empfang beim Zuordnen): Platzhalter verschwindet, kein Doppelfall', async () => {
  const n1 = nr();
  ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung', patientennummer: n1, kostentraeger: 'privat' }), 201);
  const { id } = ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung' }), 201);
  const p = (await heute()).zuordnen.find((x) => x.pb_entry_id === id);
  assert.equal((await empfang.post(`/faelle/${p.id}/aktion`, { knopf: 'zuordnen', patientennummer: n1, art: 'privat' })).status, 409);
  ok(await empfang.post(`/faelle/${p.id}/aktion`, { knopf: 'zuordnen', patientennummer: n1, art: 'privat', bestehend: 'folge' }));
  assert.ok(!(await heute()).zuordnen.some((x) => x.id === p.id));
  assert.equal(ok(await empfang.get('/faelle/suche?nr=' + n1)).length, 1);
});

await t('Arzt wählt "Neuer Plan" nur mit Nummer: Empfang wird nicht erneut gefragt', async () => {
  const n1 = nr();
  ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung', patientennummer: n1, kostentraeger: 'privat' }), 201);
  const { id } = ok(await arzt.post('/entries', { standort: S, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung', patientennummer: n1, bestehend: 'neu' }), 201);
  const p = (await heute()).zuordnen.find((x) => x.pb_entry_id === id);
  const r = ok(await empfang.post(`/faelle/${p.id}/aktion`, { knopf: 'zuordnen', patientennummer: n1, art: 'gkv' }));
  assert.equal(r.version, 2);
});
console.log(`${n} Tests bestanden`);
