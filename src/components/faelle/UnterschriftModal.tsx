import { useEffect, useMemo, useState } from 'react';
import { Fall, fallApi, datumKurz, KT_LABEL } from '../../lib/faelle';
import { Standort } from '../../types';

// Öffnet sich nach dem Tipp "Unterlagen unterzeichnet": Wessen Unterlagen sind das?
// "Später" schließt nur; der Tipp steht dann in "Heute" unter "Klären".
interface Props {
  entryId: string;
  standort: Standort;
  onClose: (text?: string) => void;
}

export default function UnterschriftModal({ entryId, standort, onClose }: Props) {
  const [faelle, setFaelle] = useState<Fall[] | null>(null);
  const [filter, setFilter] = useState('');
  const [luecke, setLuecke] = useState(false);
  const [nr, setNr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fallApi.offen(standort).then(setFaelle).catch((e) => alert(e.message));
  }, [standort]);

  const liste = useMemo(() => {
    const f = (faelle ?? []).filter((x) => !filter || (x.patientennummer ?? '').endsWith(filter) || (x.patientennummer ?? '').includes(filter));
    return f.slice(0, 40);
  }, [faelle, filter]);

  const senden = async (body: Record<string, unknown>, text: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fallApi.unterschrift({ entry_id: entryId, ...body });
      onClose(text);
    } catch (e) {
      alert((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={() => onClose()}>
      <div className="modal unterschrift-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Wessen Unterlagen?</h2>
          <button className="modal-close" onClick={() => onClose()}>×</button>
        </div>
        <div className="modal-body">
          {!luecke && (
            <>
              <input
                className="fall-nr-input breit"
                inputMode="numeric"
                autoFocus
                placeholder="Pat.-Nr. oder letzte Ziffern"
                value={filter}
                onChange={(e) => setFilter(e.target.value.replace(/\D/g, ''))}
              />
              {faelle === null && <p className="empty-log">Lädt …</p>}
              {faelle !== null && liste.length === 0 && <p className="empty-log">Kein offener Fall mit dieser Nummer.</p>}
              <div className="unterschrift-liste">
                {liste.map((f) => (
                  <button key={f.id} disabled={busy} className="unterschrift-zeile"
                    onClick={() => senden({ fall_id: f.id }, `Unterschrift · ${f.patientennummer}`)}>
                    <span className="fall-nr">{f.patientennummer}</span>
                    <span>{f.kostentraeger ? KT_LABEL[f.kostentraeger] : ''}</span>
                    <span className="fall-meta">PB {datumKurz(f.pb_datum)} · {f.arzt}{f.standort !== standort ? ` · ${f.standort}` : ''}{f.status === 'ruhend' ? ' · ruhend' : ''}</span>
                  </button>
                ))}
              </div>
              <div className="fall-knoepfe">
                <button onClick={() => { setLuecke(true); setNr(filter); }}>Nicht in der Liste</button>
                <button disabled={busy} onClick={() => senden({ kein_hkp: true }, 'Unterschrift ohne Behandlungsplan')}>Kein Behandlungsplan</button>
                <button className="leise" onClick={() => onClose()}>Später</button>
              </div>
            </>
          )}
          {luecke && (
            <>
              <p className="hinweis">Behandlungsplan ohne Arzt-Tipp (Erfassungslücke). Nummer aus iVoris abtippen.</p>
              <input className="fall-nr-input breit" inputMode="numeric" autoFocus maxLength={8} placeholder="Pat.-Nr."
                value={nr} onChange={(e) => setNr(e.target.value.replace(/\D/g, ''))} />
              <div className="fall-knoepfe">
                <button disabled={busy || !nr} onClick={() => senden({ luecke: { patientennummer: nr, kostentraeger: 'privat' } }, `Unterschrift · ${nr.padStart(8, '0')}`)}>Privat/Selbstzahler</button>
                <button disabled={busy || !nr} onClick={() => senden({ luecke: { patientennummer: nr, kostentraeger: 'gkv' } }, `Unterschrift · ${nr.padStart(8, '0')}`)}>GKV</button>
                <button className="leise" onClick={() => setLuecke(false)}>Zurück</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
