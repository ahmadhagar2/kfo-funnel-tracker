import { useState, useMemo, useRef } from 'react';
import { Konflikt, konfliktAus } from '../../lib/faelle';
import KonfliktAuswahl from '../faelle/KonfliktAuswahl';
import { FunnelEntry, Standort } from '../../types';
import { today, weekRange, monthRange } from '../../lib/dateUtils';
import { filterByRange, planbesprechungenSum } from '../../lib/kpi';
import { SavedInfo } from '../../App';

interface Props {
  entries: FunnelEntry[];
  standort: Standort;
  benutzer: string;
  standortQuelle: string;
  benutzerQuelle: string;
  addEntry: (p: {
    standort: Standort;
    bereich: 'Planbesprechungszimmer';
    mitarbeiter: string;
    werttyp: 'planbesprechung';
    standort_quelle?: string;
    benutzer_quelle?: string;
    patientennummer?: string;
    kostentraeger?: 'privat' | 'gkv';
    bestehend?: 'folge' | 'neu';
  }) => Promise<string | null>;
  removeEntry: (id: string) => Promise<void>;
  onSaved: (info: SavedInfo) => void;
}

export default function Planbesprechung({ entries, standort, benutzer, standortQuelle, benutzerQuelle, addEntry, removeEntry, onSaved }: Props) {
  const arzt = benutzer;
  const [pressing, setPressing] = useState(false);
  // Fallliste: Arzt trägt die Pat.-Nr. gleich mit ein (Kostenträger optional).
  const [nr, setNr] = useState('');
  const [kt, setKt] = useState<'privat' | 'gkv' | null>(null);
  const [konflikt, setKonflikt] = useState<Konflikt | null>(null);
  const [lastEntry, setLastEntry] = useState<string | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const didLongPress = useRef(false);

  const todayStr = today();
  const [weekFrom, weekTo] = weekRange();
  const [monthFrom, monthTo] = monthRange();

  const pbHeute = useMemo(
    () => planbesprechungenSum(filterByRange(entries, todayStr, todayStr)),
    [entries, todayStr]
  );
  const pbWoche = useMemo(
    () => planbesprechungenSum(filterByRange(entries, weekFrom, weekTo)),
    [entries, weekFrom, weekTo]
  );
  const pbMonat = useMemo(
    () => planbesprechungenSum(filterByRange(entries, monthFrom, monthTo)),
    [entries, monthFrom, monthTo]
  );

  const handlePointerDown = () => {
    setPressing(true);
    didLongPress.current = false;
    holdTimer.current = setTimeout(async () => {
      didLongPress.current = true;
      const todayEntries = entries
        .filter(e => e.datum === todayStr && e.werttyp === 'planbesprechung')
        .sort((a, b) => b.uhrzeit.localeCompare(a.uhrzeit));
      if (todayEntries.length > 0) {
        await removeEntry(todayEntries[0].id);
        setLastEntry('−1 rückgängig');
      }
    }, 500);
  };

  const handlePointerUp = () => {
    setPressing(false);
    if (holdTimer.current) clearTimeout(holdTimer.current);
  };

  const speichern = async (bestehend?: 'folge' | 'neu') => {
    if (!arzt) return;
    let id: string | null;
    try {
      id = await addEntry({
        standort,
        bereich: 'Planbesprechungszimmer',
        mitarbeiter: arzt,
        werttyp: 'planbesprechung',
        standort_quelle: standortQuelle,
        benutzer_quelle: benutzerQuelle,
        patientennummer: nr || undefined,
        kostentraeger: nr && kt ? kt : undefined,
        bestehend,
      });
    } catch (e) {
      const k = konfliktAus(e);
      if (k) { setKonflikt(k); return; }
      throw e;
    }
    setKonflikt(null);
    if (!id) return;
    const zusatz = nr ? ` · Pat.-Nr. ${nr.padStart(8, '0')}${bestehend === 'folge' ? ' (Folgegespräch)' : ''}` : ' · ohne Nummer';
    setLastEntry(new Date().toLocaleTimeString('de-DE', { hour12: false }).slice(0, 5) + ' Uhr' + zusatz);
    setNr('');
    setKt(null);
    onSaved({ ereignis: 'Planbesprechung', standort, bereich: 'Planbesprechungszimmer', werttyp: 'planbesprechung' });
  };

  const handleClick = async () => {
    if (didLongPress.current) return;
    await speichern();
  };

  return (
    <div className="planbesprechung">
      <div className="pb-kpis">
        <div className="pb-kpi">
          <span className="pb-kpi-value">{pbHeute}</span>
          <span className="pb-kpi-label">Heute</span>
        </div>
        <div className="pb-kpi">
          <span className="pb-kpi-value">{pbWoche}</span>
          <span className="pb-kpi-label">Woche</span>
        </div>
        <div className="pb-kpi">
          <span className="pb-kpi-value">{pbMonat}</span>
          <span className="pb-kpi-label">Monat</span>
        </div>
      </div>

      <div className="pb-patient">
        <input
          className="fall-nr-input"
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          placeholder="Pat.-Nr."
          value={nr}
          onChange={(e) => setNr(e.target.value.replace(/\D/g, ''))}
        />
        <button className={'chip' + (kt === 'privat' ? ' aktiv' : '')} onClick={() => setKt(kt === 'privat' ? null : 'privat')}>PKV/SZ</button>
        <button className={'chip' + (kt === 'gkv' ? ' aktiv' : '')} onClick={() => setKt(kt === 'gkv' ? null : 'gkv')}>GKV</button>
      </div>
      <p className="pb-context">Nummer aus iVoris. Ohne Nummer ordnet der Empfang zu.</p>

      <button
        className={`pb-big-button ${pressing ? 'pressing' : ''}`}
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      >
        Planbesprechung durchgeführt
        <span style={{ display: 'block', fontSize: '13px', opacity: 0.6, marginTop: '8px', fontWeight: 400 }}>
          Gedrückt halten = −1
        </span>
      </button>
      <p className="pb-context">wird gespeichert für: {standort} · {arzt}</p>

      {konflikt && (
        <KonfliktAuswahl konflikt={konflikt} onWahl={(w) => speichern(w)} onKorrigieren={() => setKonflikt(null)} />
      )}

      {lastEntry && (
        <p className="pb-last-entry">Letzter Eintrag: {lastEntry}</p>
      )}
    </div>
  );
}

