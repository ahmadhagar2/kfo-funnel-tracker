import { useCallback, useEffect, useState } from 'react';
import { fallApi, FAELLE_EVENT, HeuteDaten } from '../lib/faelle';
import { Standort } from '../types';

// Ansicht "Heute" der Fallliste für einen Standort; lädt bei jeder Änderung neu (Live).
export function useFaelleHeute(standort: Standort | null, enabled: boolean) {
  const [daten, setDaten] = useState<HeuteDaten | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);

  const laden = useCallback(async () => {
    if (!standort) return;
    try {
      setDaten(await fallApi.heute(standort));
      setFehler(null);
    } catch (e) {
      setFehler((e as Error).message);
    }
  }, [standort]);

  useEffect(() => {
    if (!enabled || !standort) return;
    laden();
    const h = () => laden();
    window.addEventListener(FAELLE_EVENT, h);
    // Datumswechsel ohne Ereignis (Tablet bleibt über Nacht an): stündlich auffrischen.
    const t = setInterval(laden, 60 * 60 * 1000);
    return () => {
      window.removeEventListener(FAELLE_EVENT, h);
      clearInterval(t);
    };
  }, [enabled, standort, laden]);

  const anzahl = daten
    ? daten.zuordnen.length + daten.anrufen.length + daten.start.length +
      daten.klaeren.faelle.length + daten.klaeren.unterschriften.length
    : 0;
  return { daten, fehler, laden, anzahl };
}
