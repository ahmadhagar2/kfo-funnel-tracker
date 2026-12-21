import { useState } from 'react';
import { Fall, fallApi, datumKurz } from '../../lib/faelle';

// Platzhalter aus dem Arzt-Tipp: Nummer aus der iVoris-Tagesliste abtippen, Kostenträger tippen, fertig.
const ARTEN = [
  { key: 'aligner', label: 'Aligner' },
  { key: 'festsitzend', label: 'Festsitzend' },
  { key: 'herausnehmbar', label: 'Herausnehmbar' },
];

export default function ZuordnenKarte({ fall, onFertig }: { fall: Fall; onFertig: (t: string) => void }) {
  const [nr, setNr] = useState(fall.patientennummer ?? '');
  const [art, setArt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const gueltig = /^[0-9]{1,8}$/.test(nr);

  const los = async (knopf: string, p: Record<string, unknown>, text: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fallApi.aktion(fall.id, knopf, p);
      onFertig(text + (p.patientennummer ? ` · ${String(p.patientennummer).padStart(8, '0')}` : ''));
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const zuordnen = (a: 'privat' | 'gkv' | 'sofort', text: string) =>
    los('zuordnen', { patientennummer: nr, art: a, behandlungsart: art }, text);

  return (
    <div className="fall-karte zuordnen">
      <div className="fall-meta">
        PB {datumKurz(fall.pb_datum)} · {fall.arzt}
        {fall.altfall && <span className="fall-tag">Altfall</span>}
        {fall.patientennummer && <span className="fall-tag">Nr. vom Arzt</span>}
      </div>
      <div className="zuordnen-zeile">
        <input
          className="fall-nr-input"
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          placeholder="Pat.-Nr."
          value={nr}
          onChange={(e) => setNr(e.target.value.replace(/\D/g, ''))}
        />
        <button disabled={!gueltig || busy} onClick={() => zuordnen('privat', 'Privat/Selbstzahler offen')}>Privat/Selbstzahler offen</button>
        <button disabled={!gueltig || busy} onClick={() => zuordnen('gkv', 'GKV offen')}>GKV offen</button>
        <button className="gruen" disabled={!gueltig || busy} onClick={() => zuordnen('sofort', 'Sofort unterschrieben')}>Sofort unterschrieben</button>
      </div>
      <div className="zuordnen-zeile klein">
        {ARTEN.map((a) => (
          <button key={a.key} className={'chip' + (art === a.key ? ' aktiv' : '')} onClick={() => setArt(art === a.key ? null : a.key)}>{a.label}</button>
        ))}
        <span className="spacer" />
        {fall.altfall && <button className="leise" disabled={busy} onClick={() => los('altfall_erledigt', {}, 'Altfall erledigt')}>Erledigt</button>}
        <button className="link" disabled={busy} onClick={() => los('kein_fall', {}, 'Kein Fall')}>Kein Fall</button>
      </div>
    </div>
  );
}
