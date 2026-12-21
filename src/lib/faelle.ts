// Fallliste: Typen, Beschriftungen und API-Aufrufe.
import { api, post } from './api';
import { Standort } from '../types';

export type FallStatus =
  | 'unzugeordnet' | 'offen' | 'unterschrieben' | 'start_gebucht' | 'begonnen'
  | 'abgelehnt' | 'ruhend' | 'gesperrt' | 'verworfen';

export interface Fall {
  id: string;
  standort: Standort;
  pb_entry_id: string | null;
  pb_datum: string;
  arzt: string;
  patientennummer: string | null;
  kostentraeger: 'privat' | 'gkv' | null;
  behandlungsart: 'aligner' | 'festsitzend' | 'herausnehmbar' | null;
  status: FallStatus;
  grund: string | null;
  ablehnungsgrund: string | null;
  wiedervorlage: string | null;
  versuche_in_folge: number;
  version: number;
  unterschrieben_am: string | null;
  starttermin: string | null;
  arzt_rueckruf: boolean;
  erfassungsluecke: boolean;
  altfall: boolean;
  klaeren: string | null;
  notiz: string | null;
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
  altfaelle_rest: number;
  anrufen: Fall[];
  start: Fall[];
  klaeren: { faelle: Fall[]; unterschriften: OffeneUnterschrift[] };
}

export const STATUS_LABEL: Record<FallStatus, string> = {
  unzugeordnet: 'Nicht zugeordnet',
  offen: 'Offen',
  unterschrieben: 'Unterschrieben',
  start_gebucht: 'Start gebucht',
  begonnen: 'Begonnen',
  abgelehnt: 'Abgelehnt',
  ruhend: 'Ruhend',
  gesperrt: 'Kein Kontakt',
  verworfen: 'Verworfen',
};

export const GRUND_LABEL: Record<string, string> = {
  ueberlegt: 'Überlegt noch',
  finanzierung: 'Klärt Finanzierung',
  spaeter: 'Späterer Beginn',
  zweitmeinung: 'Holt Zweitmeinung ein',
  rueckruf: 'Rückruf vereinbart',
  versicherung: 'Wartet auf Versicherung',
  nicht_erreicht: '3× nicht erreicht',
  '90_tage': '90 Tage ohne Ergebnis',
  reaktiviert: 'Wieder aufgenommen',
  unterlagen_schon_da: 'Unterlagen waren schon da',
  kontakt_nicht_gewuenscht: 'Kontakt nicht gewünscht',
};

export const ABLEHNUNG: { key: string; label: string }[] = [
  { key: 'kosten', label: 'Kosten' },
  { key: 'zeitpunkt', label: 'Zeitpunkt' },
  { key: 'andere_praxis', label: 'Andere Praxis' },
  { key: 'keine_behandlung', label: 'Keine Behandlung' },
  { key: 'versicherung_lehnt_ab', label: 'Versicherung lehnt ab' },
  { key: 'sonstiges', label: 'Sonstiges' },
];

export const KT_LABEL = { privat: 'Privat/Selbstzahler', gkv: 'GKV' } as const;

export function datumKurz(d: string | null | undefined): string {
  if (!d) return '–';
  const [y, m, t] = d.split('-');
  return `${t}.${m}.${y.slice(2)}`;
}

export function plusTageLokal(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const fallApi = {
  heute: (s: Standort) => api<HeuteDaten>('/faelle/heute?standort=' + encodeURIComponent(s)),
  offen: (s: Standort) => api<Fall[]>('/faelle/offen?standort=' + encodeURIComponent(s)),
  suche: (nr: string) => api<Fall[]>('/faelle/suche?nr=' + encodeURIComponent(nr)),
  arzt: () => api<Fall[]>('/faelle/arzt'),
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
  nach60: number | null;
  nach90: number | null;
  nach180: number | null;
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
