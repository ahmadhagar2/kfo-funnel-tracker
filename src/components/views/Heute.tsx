import { useEffect, useRef, useState } from 'react';
import { Standort } from '../../types';
import { Fall, fallApi, HeuteDaten, datumKurz } from '../../lib/faelle';
import ZuordnenKarte from '../faelle/ZuordnenKarte';
import FallKarte from '../faelle/FallKarte';
import UnterschriftModal from '../faelle/UnterschriftModal';

// Arbeitsliste des Empfangs: was heute zu tun ist, und nur das.
interface Props {
  standort: Standort;
  daten: HeuteDaten | null;
  fehler: string | null;
}

export default function Heute({ standort, daten, fehler }: Props) {
  const [meldung, setMeldung] = useState<string | null>(null);
  const [suche, setSuche] = useState('');
  const [treffer, setTreffer] = useState<Fall[] | null>(null);
  const [unterschrift, setUnterschrift] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fertig = (text?: string) => {
    if (!text) return;
    setMeldung('Gespeichert: ' + text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMeldung(null), 4000);
    if (suche.length >= 3) fallApi.suche(suche).then(setTreffer).catch(() => {});
  };

  useEffect(() => {
    if (suche.length < 3) { setTreffer(null); return; }
    const t = setTimeout(() => fallApi.suche(suche).then(setTreffer).catch(() => setTreffer([])), 250);
    return () => clearTimeout(t);
  }, [suche]);

  if (fehler) return <div className="heute"><p className="empty-log">Fallliste nicht erreichbar: {fehler}</p></div>;
  if (!daten) return <div className="heute"><p className="empty-log">Lädt …</p></div>;

  const { zuordnen, anrufen, start, klaeren } = daten;
  const klaerenAnzahl = klaeren.faelle.length + klaeren.unterschriften.length;
  const allesErledigt = zuordnen.length + anrufen.length + start.length + klaerenAnzahl === 0;

  return (
    <div className="heute">
      <div className="heute-kopf">
        <h2>Heute · {standort}</h2>
        <input
          className="fall-nr-input suche"
          inputMode="numeric"
          placeholder="Nr. suchen"
          value={suche}
          onChange={(e) => setSuche(e.target.value.replace(/\D/g, ''))}
        />
      </div>
      {meldung && <div className="heute-meldung">{meldung}</div>}

      {treffer && (
        <section className="heute-block">
          <h3>Suche</h3>
          {treffer.length === 0 && <p className="empty-log">Kein Fall mit dieser Nummer.</p>}
          {treffer.map((f) => <FallKarte key={f.id} fall={f} modus="suche" onFertig={fertig} />)}
        </section>
      )}

      {allesErledigt && !treffer && <p className="heute-fertig">Für heute ist alles erledigt.</p>}

      {zuordnen.length > 0 && (
        <section className="heute-block">
          <h3>Zuordnen <span className="anzahl">{zuordnen.length}</span></h3>
          <p className="hinweis">Planbesprechungen der Ärzte. Pat.-Nr. aus der iVoris-Tagesliste abtippen.</p>
          {zuordnen.map((f) => <ZuordnenKarte key={f.id} fall={f} onFertig={fertig} />)}
          {daten.altfaelle_rest > 0 && <p className="hinweis">Weitere {daten.altfaelle_rest} Altfälle folgen an den nächsten Tagen.</p>}
        </section>
      )}

      {anrufen.length > 0 && (
        <section className="heute-block">
          <h3>Anrufen <span className="anzahl">{anrufen.length}</span></h3>
          {anrufen.map((f) => <FallKarte key={f.id} fall={f} modus="anrufen" onFertig={fertig} />)}
        </section>
      )}

      {start.length > 0 && (
        <section className="heute-block">
          <h3>Start vereinbaren <span className="anzahl">{start.length}</span></h3>
          <p className="hinweis">Unterschrieben, aber noch kein Termin für den Behandlungsbeginn.</p>
          {start.map((f) => <FallKarte key={f.id} fall={f} modus="start" onFertig={fertig} />)}
        </section>
      )}

      {klaerenAnzahl > 0 && (
        <section className="heute-block">
          <h3>Klären <span className="anzahl">{klaerenAnzahl}</span></h3>
          {klaeren.unterschriften.map((u) => (
            <div key={u.id} className="fall-karte">
              <div className="fall-meta">Unterschrift-Tipp {datumKurz(u.datum)} {u.uhrzeit.slice(0, 5)} · {u.mitarbeiter} · noch keinem Fall zugeordnet</div>
              <div className="fall-knoepfe"><button onClick={() => setUnterschrift(u.id)}>Zuordnen</button></div>
            </div>
          ))}
          {klaeren.faelle.map((f) => <FallKarte key={f.id} fall={f} modus="klaeren" onFertig={fertig} />)}
        </section>
      )}

      {unterschrift && (
        <UnterschriftModal entryId={unterschrift} standort={standort} onClose={(t) => { setUnterschrift(null); fertig(t); }} />
      )}
    </div>
  );
}
