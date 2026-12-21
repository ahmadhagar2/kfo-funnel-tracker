import { useState } from 'react';
import { Fall, fallApi, GRUND_LABEL, STATUS_LABEL, ABLEHNUNG, KT_LABEL, datumKurz } from '../../lib/faelle';

// Eine Karte je Fall. Am offenen Fall gibt es genau vier Knöpfe plus Notiz.
type Offen = null | 'erreicht' | 'kein_interesse' | 'notiz';

interface Props {
  fall: Fall;
  modus: 'anrufen' | 'suche' | 'klaeren';
  onFertig?: (text: string) => void;
}

export default function FallKarte({ fall, modus, onFertig }: Props) {
  const [offen, setOffen] = useState<Offen>(null);
  const [datum, setDatum] = useState('');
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
  const umschalten = (o: Offen) => setOffen(offen === o ? null : o);

  const s = fall.status;

  return (
    <div className="fall-karte">
      <div className="fall-kopf">
        <span className="fall-nr">{fall.patientennummer ?? 'ohne Nummer'}</span>
        {fall.kostentraeger && <span className={'fall-kt ' + fall.kostentraeger}>{KT_LABEL[fall.kostentraeger]}</span>}
        {modus === 'suche' && <span className="fall-status">{STATUS_LABEL[s]}</span>}
      </div>
      <div className="fall-meta">
        PB {datumKurz(fall.pb_datum)} · {fall.arzt}
        {fall.unterschrieben_am && <> · unterschrieben {datumKurz(fall.unterschrieben_am)}</>}
        {fall.grund && GRUND_LABEL[fall.grund] && <> · {GRUND_LABEL[fall.grund]}</>}
        {fall.versuche_in_folge > 0 && <> · {fall.versuche_in_folge}× nicht erreicht</>}
      </div>
      {fall.notiz && <div className="fall-notiz">„{fall.notiz}“</div>}
      {fall.klaeren && <div className="fall-klaeren">{fall.klaeren}</div>}

      {modus === 'klaeren' && fall.klaeren && (
        <div className="fall-knoepfe">
          <button disabled={busy} onClick={() => los('klaeren_erledigt', {}, 'Geklärt')}>Passt so</button>
          <button disabled={busy} className="leise" onClick={() => los('verwerfen', {}, 'Verworfen')}>Fall verwerfen</button>
        </div>
      )}

      {s === 'offen' && modus !== 'klaeren' && (
        <div className="fall-knoepfe">
          <button className="gruen" onClick={() => umschalten('erreicht')}>Erreicht</button>
          <button disabled={busy} onClick={() => los('nicht_erreicht', {}, 'Nicht erreicht')}>Nicht erreicht</button>
          <button className="gruen" disabled={busy} onClick={() => los('termin', {}, 'Termin vereinbart')}>Termin vereinbart</button>
          <button className="rot" onClick={() => umschalten('kein_interesse')}>Kein Interesse</button>
          <button className="leise" onClick={() => umschalten('notiz')}>Notiz</button>
        </div>
      )}

      {(s === 'ruhend' || s === 'abgelehnt') && modus === 'suche' && (
        <div className="fall-knoepfe">
          <button disabled={busy} onClick={() => los('reaktivieren', {}, 'Wieder aufgenommen')}>Wieder aufnehmen</button>
        </div>
      )}

      {offen === 'erreicht' && (
        <div className="fall-auswahl">
          <span>Wann wieder anrufen?</span>
          <button disabled={busy} onClick={() => los('erreicht', { wochen: 1 }, 'Erreicht, in 1 Woche wieder')}>In 1 Woche</button>
          <button disabled={busy} onClick={() => los('erreicht', { wochen: 2 }, 'Erreicht, in 2 Wochen wieder')}>In 2 Wochen</button>
          <input type="date" value={datum} onChange={(e) => setDatum(e.target.value)} />
          <button disabled={busy || !datum} onClick={() => los('erreicht', { datum }, 'Erreicht, Wiedervorlage ' + datumKurz(datum))}>Am Datum</button>
        </div>
      )}
      {offen === 'kein_interesse' && (
        <div className="fall-auswahl">
          {ABLEHNUNG.map((a) => (
            <button key={a.key} disabled={busy} onClick={() => los('kein_interesse', { grund: a.key }, 'Kein Interesse')}>{a.label}</button>
          ))}
        </div>
      )}
      {offen === 'notiz' && (
        <div className="fall-auswahl">
          <input className="fall-notiz-input" maxLength={140} value={notiz} placeholder="Kurznotiz, z. B. „klärt Finanzierung“ (keine Diagnosen)" onChange={(e) => setNotiz(e.target.value)} />
          <span className="fall-zaehler">{notiz.length}/140</span>
          <button disabled={busy} onClick={() => los('notiz', { text: notiz }, 'Notiz')}>Speichern</button>
        </div>
      )}
    </div>
  );
}
