import { useEffect, useState, useCallback, useRef } from 'react';
import { api, post, del, ApiError } from '../lib/api';
import { FunnelEntry, Werttyp, Standort, Bereich } from '../types';
import { today } from '../lib/dateUtils';

interface Page {
  entries: FunnelEntry[];
  nextCursor: string | null;
}

// Lädt alle Einträge seitenweise (je 1000), damit nichts abgeschnitten wird.
async function loadAll(): Promise<FunnelEntry[]> {
  const all: FunnelEntry[] = [];
  let cursor: string | null = null;
  do {
    const q: string = cursor ? '?cursor=' + encodeURIComponent(cursor) : '';
    const page: Page = await api<Page>('/entries' + q);
    all.push(...page.entries);
    cursor = page.nextCursor;
  } while (cursor);
  return all;
}

export function useEntries(enabled: boolean) {
  const [entries, setEntries] = useState<FunnelEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const loadSeq = useRef(0);

  const fetchEntries = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const data = await loadAll();
      if (seq === loadSeq.current) setEntries(data);
    } catch (error) {
      console.error('Error fetching entries:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    setLoading(true);
    fetchEntries();

    // Live-Aktualisierung über Server-Sent Events; Browser verbindet sich selbst neu.
    const es = new EventSource('/api/events');
    es.addEventListener('hello', () => {
      setRealtimeConnected(true);
      fetchEntries(); // nach Wiederverbindung Verpasstes nachladen
    });
    es.addEventListener('entries', () => {
      fetchEntries();
      window.dispatchEvent(new Event('faelle-update'));
    });
    // Fallliste: eigene Ansichten laden selbst neu.
    es.addEventListener('faelle', () => window.dispatchEvent(new Event('faelle-update')));
    es.onerror = () => setRealtimeConnected(false);

    return () => {
      es.close();
      setRealtimeConnected(false);
    };
  }, [enabled, fetchEntries]);

  const addEntry = useCallback(
    async (params: {
      standort: Standort;
      bereich: Bereich;
      mitarbeiter: string;
      werttyp: Werttyp;
      standort_quelle?: string;
      benutzer_quelle?: string;
      patientennummer?: string;
      kostentraeger?: 'privat' | 'gkv';
      bestehend?: 'folge' | 'neu';
    }) => {
      // mitarbeiter, Datum und Uhrzeit setzt der Server (angemeldete Person, Zeitzone Berlin).
      try {
        const r = await post<{ id: string }>('/entries', {
          standort: params.standort,
          bereich: params.bereich,
          werttyp: params.werttyp,
          standort_quelle: params.standort_quelle ?? 'unbekannt',
          benutzer_quelle: params.benutzer_quelle ?? 'login',
          patientennummer: params.patientennummer || undefined,
          kostentraeger: params.kostentraeger,
          bestehend: params.bestehend,
        });
        return r.id;
      } catch (error) {
        // Pat.-Nr. schon vorhanden: Rückfrage übernimmt die aufrufende Ansicht.
        if (error instanceof ApiError && error.body.konflikt) throw error;
        console.error('Error adding entry:', error);
        alert(error instanceof ApiError && error.status === 400 ? error.message : 'Eintrag konnte nicht gespeichert werden. Bitte erneut tippen.');
        return null;
      }
    },
    []
  );

  const removeEntry = useCallback(async (id: string) => {
    try {
      await del('/entries/' + id);
    } catch (error) {
      console.error('Error removing entry:', error);
      alert((error as Error).message);
    }
  }, []);

  const decrementOrRemove = useCallback(
    async (params: {
      standort: Standort;
      bereich: Bereich;
      mitarbeiter: string;
      werttyp: Werttyp;
    }) => {
      // Neuesten passenden Eintrag von heute entfernen
      const todayStr = today();
      const match = entries.find(
        (e) =>
          e.datum === todayStr &&
          e.standort === params.standort &&
          e.bereich === params.bereich &&
          e.werttyp === params.werttyp
      );
      if (match) {
        await removeEntry(match.id);
      }
    },
    [entries, removeEntry]
  );

  return { entries, loading, realtimeConnected, addEntry, removeEntry, decrementOrRemove };
}
