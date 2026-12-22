import { useState } from 'react';
import { Fall, fallApi, datumKurz, Konflikt, konfliktAus } from '../../lib/faelle';
import KonfliktAuswahl from './KonfliktAuswahl';

// Platzhalter aus dem Arzt-Tipp: Nummer aus der iVoris-Tagesliste abtippen, Kostenträger tippen, fertig.

export default function ZuordnenKarte({ fall, onFertig }: { fall: Fall; onFertig: (t: string) => void }) {
  const [nr, setNr] = useState(fall.patientennummer ?? '');
  const [busy, setBusy] = useState(false);
  // Rückfrage, falls die Nummer schon einen Fall hat; merkt sich den gedrückten Knopf.
  const [konflikt, setKonflikt] = useState<{ k: Konflikt; a: 'privat' | 'gkv' | 'sofort'; text: string } | null>(null);
  const gueltig = /^[0-9]{1,8}$/.test(nr);

  const los = async (knopf: string, p: Record<string, unknown>, text: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fallApi.aktion(fall.id, knopf, p);
      setKonflikt(null);
      onFertig(text + (p.patientennummer ? ` · ${String(p.patientennummer).padStart(8, '0')}` : ''));
    } catch (e) {
      const k = konfliktAus(e);
      if (k && knopf === 'zuordnen') setKonflikt({ k, a: p.art as 'privat' | 'gkv' | 'sofort', text });
      else alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const zuordnen = (a: 'privat' | 'gkv' | 'sofort', text: string, bestehend?: 'folge' | 'neu') =>
    los('zuordnen', { patientennummer: nr, art: a, bestehend }, bestehend === 'folge' ? 'Folgegespräch' : text);

  return (
    <div className="fall-karte zuordnen">
      <div className="fall-meta">
        PB {datumKurz(fall.pb_datum)} · {fall.arzt}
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
        <button disabled={!gueltig || busy} onClick={() => zuordnen('privat', 'PKV/SZ offen')}>PKV/SZ offen</button>
        <button disabled={!gueltig || busy} onClick={() => zuordnen('gkv', 'GKV offen')}>GKV offen</button>
        <button className="gruen" disabled={!gueltig || busy} onClick={() => zuordnen('sofort', 'Sofort unterschrieben')}>Sofort unterschrieben</button>
        <span className="spacer" />
        <button className="link" disabled={busy} onClick={() => los('kein_fall', {}, 'Kein Fall')}>Kein Fall</button>
      </div>
      {konflikt && (
        <KonfliktAuswahl
          konflikt={konflikt.k}
          onWahl={(w) => zuordnen(konflikt.a, konflikt.text, w)}
          onKorrigieren={() => setKonflikt(null)}
        />
      )}
    </div>
  );
}
