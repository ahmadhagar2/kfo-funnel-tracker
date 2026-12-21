import { useState } from 'react';
import { Fall, fallApi, GRUND_LABEL, STATUS_LABEL, ABLEHNUNG, KT_LABEL, datumKurz, plusTageLokal } from '../../lib/faelle';

// Eine Karte je Fall mit den Knöpfen, die zum Status passen.
// Ziel: Ergebnis eines Anrufs mit einem, höchstens zwei Tipps festhalten.

type Offen = null | 'erreicht' | 'spaeter' | 'rueckruf' | 'termin' | 'kein_interesse' | 'mehr' | 'notiz';

interface Props {
  fall: Fall;
  modus: 'anrufen' | 'start' | 'suche' | 'klaeren';
  onFertig?: (text: string) => void;
}

function naechsterMonat(): string {
  const d = new Date();
  d.setMonth(d.getMonth() + 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function FallKarte({ fall, modus, onFertig }: Props) {
  const [offen, setOffen] = useState<Offen>(null);
  const [datum, setDatum] = useState('');
  const [monat, setMonat] = useState(naechsterMonat());
  const [notiz, setNotiz] = useState(fall.notiz ?? '');
  const [busy, setBusy] = useState(false);

  const los = async (knopf: string, p: Record<string, unknown> = {}, text?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fallApi.aktion(fall.id, knopf, p);
      setOffen(null);
      onFertig?.(`${text ?? knopf} · ${fall.patientennummer ?? 'ohne Nr.'}`);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const umschalten = (o: Offen, vorschlag = '') => {
    setOffen(offen === o ? null : o);
    setDatum(vorschlag);
  };

  const s = fall.status;
  const istAnruf = s === 'offen';
  const istStart = s === 'unterschrieben' && !fall.starttermin;

  return (
    <div className={'fall-karte' + (fall.arzt_rueckruf ? ' arzt' : '')}>
      <div className="fall-kopf">
        <span className="fall-nr">{fall.patientennummer ?? 'ohne Nummer'}</span>
        {fall.kostentraeger && <span className={'fall-kt ' + fall.kostentraeger}>{KT_LABEL[fall.kostentraeger]}</span>}
        {modus === 'suche' && <span className="fall-status">{STATUS_LABEL[s]}</span>}
        {fall.version > 1 && <span className="fall-tag">Version {fall.version}</span>}
        {fall.erfassungsluecke && <span className="fall-tag">ohne Arzt-Tipp</span>}
      </div>
      <div className="fall-meta">
        PB {datumKurz(fall.pb_datum)} · {fall.arzt} · {fall.standort}
        {fall.unterschrieben_am && <> · unterschrieben {datumKurz(fall.unterschrieben_am)}</>}
        {fall.starttermin && <> · Start {datumKurz(fall.starttermin)}</>}
        {fall.grund && GRUND_LABEL[fall.grund] && <> · {GRUND_LABEL[fall.grund]}</>}
        {fall.versuche_in_folge > 0 && <> · {fall.versuche_in_folge}× nicht erreicht</>}
        {fall.arzt_rueckruf && <> · <strong>Arzt ruft an</strong></>}
      </div>
      {fall.notiz && <div className="fall-notiz">„{fall.notiz}“</div>}
      {fall.klaeren && <div className="fall-klaeren">{fall.klaeren}</div>}

      {modus === 'klaeren' && fall.klaeren && (
        <div className="fall-knoepfe">
          <button disabled={busy} onClick={() => los('klaeren_erledigt', {}, 'Geklärt')}>Passt so</button>
          <button disabled={busy} className="leise" onClick={() => los('verwerfen', {}, 'Verworfen')}>Fall verwerfen</button>
        </div>
      )}

      {(istAnruf || istStart) && modus !== 'klaeren' && (
        <div className="fall-knoepfe">
          {istAnruf && <button className="gruen" onClick={() => umschalten('erreicht')}>Erreicht</button>}
          <button disabled={busy} onClick={() => los('nicht_erreicht', {}, 'Nicht erreicht')}>Nicht erreicht</button>
          <button onClick={() => umschalten('rueckruf', plusTageLokal(2))}>Rückruf</button>
          {istAnruf && <button disabled={busy} onClick={() => los('versicherung', {}, 'Wartet auf Versicherung')}>Versicherung</button>}
          <button className="gruen" onClick={() => umschalten('termin')}>Termin vereinbart</button>
          {istAnruf && <button className="rot" onClick={() => umschalten('kein_interesse')}>Kein Interesse</button>}
          <button className="leise" onClick={() => umschalten('mehr')}>…</button>
        </div>
      )}

      {(s === 'ruhend' || s === 'abgelehnt') && modus === 'suche' && (
        <div className="fall-knoepfe">
          <button disabled={busy} onClick={() => los('reaktivieren', {}, 'Wieder aufgenommen')}>Wieder aufnehmen</button>
          {s === 'ruhend' && <button className="gruen" onClick={() => umschalten('termin')}>Termin vereinbart</button>}
        </div>
      )}
      {s === 'start_gebucht' && modus === 'suche' && (
        <div className="fall-knoepfe">
          <button onClick={() => umschalten('termin', fall.starttermin ?? '')}>Starttermin ändern</button>
        </div>
      )}

      {offen === 'erreicht' && (
        <div className="fall-auswahl">
          <button disabled={busy} onClick={() => los('erreicht', { grund: 'ueberlegt' }, 'Überlegt noch')}>Überlegt noch</button>
          <button disabled={busy} onClick={() => los('erreicht', { grund: 'finanzierung' }, 'Klärt Finanzierung')}>Finanzierung</button>
          <button onClick={() => setOffen('spaeter')}>Späterer Beginn</button>
          <button disabled={busy} onClick={() => los('erreicht', { grund: 'zweitmeinung' }, 'Zweitmeinung')}>Zweitmeinung</button>
        </div>
      )}
      {offen === 'spaeter' && (
        <div className="fall-auswahl">
          <label>Beginn gewünscht im <input type="month" value={monat} onChange={(e) => setMonat(e.target.value)} /></label>
          <button disabled={busy || !monat} onClick={() => los('erreicht', { grund: 'spaeter', monat }, 'Späterer Beginn')}>Speichern</button>
        </div>
      )}
      {offen === 'rueckruf' && (
        <div className="fall-auswahl">
          <label>Rückruf am <input type="date" value={datum} onChange={(e) => setDatum(e.target.value)} /></label>
          <button disabled={busy || !datum} onClick={() => los('rueckruf', { datum }, 'Rückruf')}>Speichern</button>
        </div>
      )}
      {offen === 'termin' && (
        <div className="fall-auswahl">
          <label>Behandlungsbeginn am <input type="date" value={datum} onChange={(e) => setDatum(e.target.value)} /></label>
          <button className="gruen" disabled={busy || !datum} onClick={() => los('termin', { datum }, 'Termin vereinbart')}>Speichern</button>
        </div>
      )}
      {offen === 'kein_interesse' && (
        <div className="fall-auswahl">
          {ABLEHNUNG.map((a) => (
            <button key={a.key} disabled={busy} onClick={() => los('kein_interesse', { grund: a.key }, 'Kein Interesse')}>{a.label}</button>
          ))}
        </div>
      )}
      {offen === 'mehr' && (
        <div className="fall-auswahl">
          {istAnruf && <button disabled={busy} onClick={() => los('unterlagen_da', {}, 'Unterlagen waren schon da')}>Unterlagen waren schon da</button>}
          {istAnruf && <button disabled={busy} onClick={() => los('arzt_anrufen', {}, 'Rückrufbitte an Arzt')}>Arzt soll anrufen</button>}
          <button disabled={busy} onClick={() => los('kontakt_nicht_gewuenscht', {}, 'Kontakt nicht gewünscht')}>Kontakt nicht gewünscht</button>
          <button onClick={() => setOffen('notiz')}>Notiz</button>
        </div>
      )}
      {offen === 'notiz' && (
        <div className="fall-auswahl">
          <input className="fall-notiz-input" maxLength={140} value={notiz} placeholder="Kurznotiz (keine Diagnosen)" onChange={(e) => setNotiz(e.target.value)} />
          <span className="fall-zaehler">{notiz.length}/140</span>
          <button disabled={busy} onClick={() => los('notiz', { text: notiz }, 'Notiz')}>Speichern</button>
        </div>
      )}
    </div>
  );
}
