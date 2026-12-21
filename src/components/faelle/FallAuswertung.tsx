import { useEffect, useMemo, useState } from 'react';
import { Auswertung, fallApi, ABLEHNUNG, FAELLE_EVENT, Kohorte } from '../../lib/faelle';

// Echte Annahmequote: Anteil der Planbesprechungen eines Monats, die innerhalb von
// 30/60/90/180 Tagen angenommen wurden (Unterschrift oder gebuchter Behandlungsbeginn).
// "–" heißt: Frist für die jüngsten Fälle dieses Monats ist noch nicht abgelaufen.

const MONATE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
type KT = 'alle' | 'privat' | 'gkv';

function summe(rows: Kohorte[]) {
  const add = (k: keyof Kohorte) => {
    const vals = rows.map((r) => r[k] as number | null);
    return vals.some((v) => v === null) ? null : vals.reduce<number>((s, v) => s + (v ?? 0), 0);
  };
  return {
    n: rows.reduce((s, r) => s + r.n, 0),
    nach30: add('nach30'), nach60: add('nach60'), nach90: add('nach90'), nach180: add('nach180'),
    bisher: rows.reduce((s, r) => s + r.bisher, 0),
    abgelehnt: rows.reduce((s, r) => s + r.abgelehnt, 0),
    offen: rows.reduce((s, r) => s + r.offen, 0),
  };
}

const quote = (a: number | null, n: number) => (a === null || n === 0 ? '–' : `${Math.round((a / n) * 100)} %`);

export default function FallAuswertung({ standort }: { standort: string }) {
  const [daten, setDaten] = useState<Auswertung | null>(null);
  const [kt, setKt] = useState<KT>('alle');

  useEffect(() => {
    const laden = () => fallApi.auswertung(standort === 'Alle' ? 'alle' : standort).then(setDaten).catch(() => setDaten(null));
    laden();
    window.addEventListener(FAELLE_EVENT, laden);
    return () => window.removeEventListener(FAELLE_EVENT, laden);
  }, [standort]);

  const zeilen = useMemo(() => {
    if (!daten) return [];
    const monate = [...new Set(daten.kohorten.map((k) => k.monat))].sort().reverse();
    return monate.map((m) => ({
      monat: m,
      ...summe(daten.kohorten.filter((k) => k.monat === m && (kt === 'alle' || k.kostentraeger === kt))),
    })).filter((z) => z.n > 0);
  }, [daten, kt]);

  if (!daten) return null;
  const q = daten.qualitaet;
  const gruendeGesamt = daten.ablehnungsgruende.reduce((s, g) => s + g.n, 0);

  return (
    <div className="chart-section fall-auswertung">
      <h3>Annahmequote nach Planbesprechung</h3>
      <div className="period-selector">
        {(['alle', 'privat', 'gkv'] as KT[]).map((k) => (
          <button key={k} className={kt === k ? 'period-btn active' : 'period-btn'} onClick={() => setKt(k)}>
            {k === 'alle' ? 'Alle' : k === 'privat' ? 'Privat/Selbstzahler' : 'GKV'}
          </button>
        ))}
      </div>
      {zeilen.length === 0 ? (
        <p className="empty-log">Noch keine zugeordneten Fälle.</p>
      ) : (
        <table className="kohorten">
          <thead>
            <tr><th>PB im</th><th>Fälle</th><th>30 T</th><th>60 T</th><th>90 T</th><th>180 T</th><th>Angenommen</th><th>Abgelehnt</th><th>Offen/ruhend</th></tr>
          </thead>
          <tbody>
            {zeilen.map((z) => {
              const [y, m] = z.monat.split('-');
              return (
                <tr key={z.monat}>
                  <td>{MONATE[Number(m) - 1]} {y}</td>
                  <td>{z.n}</td>
                  <td>{quote(z.nach30, z.n)}</td>
                  <td>{quote(z.nach60, z.n)}</td>
                  <td>{quote(z.nach90, z.n)}</td>
                  <td>{quote(z.nach180, z.n)}</td>
                  <td>{z.bisher}</td>
                  <td>{z.abgelehnt}</td>
                  <td>{z.offen}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="fall-qualitaet">
        <span>Nicht zugeordnet: <strong>{q.unzugeordnet}</strong></span>
        <span>Unterschriften ohne Arzt-Tipp: <strong>{q.erfassungsluecken}</strong></span>
        <span>Offen: <strong>{q.offen}</strong></span>
        <span>Ruhend: <strong>{q.ruhend}</strong></span>
      </div>
      {gruendeGesamt > 0 && (
        <div className="fall-qualitaet">
          Ablehnungsgründe:{' '}
          {daten.ablehnungsgruende.map((g) => (
            <span key={g.grund}>{ABLEHNUNG.find((a) => a.key === g.grund)?.label ?? g.grund}: <strong>{g.n}</strong></span>
          ))}
        </div>
      )}
    </div>
  );
}
