// Fallliste: Typen, Beschriftungen und API-Aufrufe.
import { api, post } from './api';
import { Standort } from '../types';

export type FallStatus =
  | 'unzugeordnet' | 'offen' | 'unterschrieben' | 'start_gebucht' | 'abgelehnt' | 'ruhend' | 'verworfen';

export interface Fall {
  id: string;
  standort: Standort;
  pb_entry_id: string | null;
  pb_datum: string;
  arzt: string;
  patientennummer: string | null;
  kostentraeger: 'privat' | 'gkv' | null;
  status: FallStatus;
  grund: string | null;
  ablehnungsgrund: string | null;
  wiedervorlage: string | null;
  versuche_in_folge: number;
  version: number;
  unterschrieben_am: string | null;
  erfassungsluecke: boolean;
  klaeren: string | null;
  notiz: string | null;
}

// Antwort des Servers, wenn eine Pat.-Nr. schon einen Fall hat.
export interface Konflikt {
  id: string;
  patientennummer: string;
  status: FallStatus;
  pb_datum: string;
  arzt: string;
  standort: Standort;
  kostentraeger: 'privat' | 'gkv' | null;
}

export function konfliktAus(e: unknown): Konflikt | null {
  const b = (e as { body?: { konflikt?: Konflikt } })?.body;
  return b?.konflikt ?? null;
}

export interface OffeneUnterschrift {
  id: string;
  datum: string;
  uhrzeit: string;
  mitarbeiter: string;
}

export interface HeuteDaten {
  heute: string;
  zuordnen: Fall[];
  anrufen: Fall[];
  klaeren: { faelle: Fall[]; unterschriften: OffeneUnterschrift[] };
}

export const STATUS_LABEL: Record<FallStatus, string> = {
  unzugeordnet: 'Nicht zugeordnet',
  offen: 'Offen',
  unterschrieben: 'Unterschrieben',
  start_gebucht: 'Termin vereinbart',
  abgelehnt: 'Abgelehnt',
  ruhend: 'Ruhend',
  verworfen: 'Verworfen',
};

export const GRUND_LABEL: Record<string, string> = {
  erreicht: 'Erreicht',
  nicht_erreicht: '3× nicht erreicht',
  '90_tage': '90 Tage ohne Ergebnis',
  reaktiviert: 'Wieder aufgenommen',
};

export const ABLEHNUNG: { key: string; label: string }[] = [
  { key: 'kosten', label: 'Kosten' },
  { key: 'andere_praxis', label: 'Andere Praxis' },
  { key: 'keine_behandlung', label: 'Keine Behandlung' },
  { key: 'kein_kontakt', label: 'Kein Kontakt gewünscht' },
  { key: 'sonstiges', label: 'Sonstiges' },
];

export const KT_LABEL = { privat: 'PKV/SZ', gkv: 'GKV' } as const;

export function datumKurz(d: string | null | undefined): string {
  if (!d) return '–';
  const [y, m, t] = d.split('-');
  return `${t}.${m}.${y.slice(2)}`;
}


export const fallApi = {
  heute: (s: Standort) => api<HeuteDaten>('/faelle/heute?standort=' + encodeURIComponent(s)),
  offen: (s: Standort) => api<Fall[]>('/faelle/offen?standort=' + encodeURIComponent(s)),
  suche: (nr: string) => api<Fall[]>('/faelle/suche?nr=' + encodeURIComponent(nr)),
  aktion: (id: string, knopf: string, p: Record<string, unknown> = {}) =>
    post<Fall>(`/faelle/${id}/aktion`, { ...p, knopf }),
  unterschrift: (body: Record<string, unknown>) => post<unknown>('/faelle/unterschrift', body),
  auswertung: (s: string) => api<Auswertung>('/faelle/auswertung?standort=' + encodeURIComponent(s)),
};

export interface Kohorte {
  monat: string;
  kostentraeger: 'privat' | 'gkv' | 'unbekannt';
  n: number;
  abgelehnt: number;
  offen: number;
  nach30: number | null;
  nach90: number | null;
  bisher: number;
}

export interface Auswertung {
  heute: string;
  kohorten: Kohorte[];
  ablehnungsgruende: { grund: string; n: number }[];
  qualitaet: { unzugeordnet: number; erfassungsluecken: number; offen: number; ruhend: number };
}

// Neu laden, sobald sich Fälle oder Einträge ändern (Signal kommt aus useEntries / SSE).
export const FAELLE_EVENT = 'faelle-update';
