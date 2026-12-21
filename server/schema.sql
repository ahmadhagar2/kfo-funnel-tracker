-- KFO Funnel Tracker – Schema für eigenes Postgres (Coolify).
-- Idempotent: wird bei jedem Serverstart ausgeführt.

create extension if not exists pgcrypto;

create table if not exists users (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique
);
alter table users add column if not exists rolle       text not null default 'erfassung';
alter table users add column if not exists pin_hash    text;
alter table users add column if not exists aktiv       boolean not null default true;
alter table users add column if not exists fehlversuche integer not null default 0;
alter table users add column if not exists gesperrt_bis timestamptz;
alter table users add column if not exists erstellt_am timestamptz not null default now();
do $$ begin
  alter table users add constraint users_rolle_check check (rolle in ('erfassung', 'leitung'));
exception when duplicate_object then null; end $$;

create table if not exists funnel_entries (
  id              uuid primary key default gen_random_uuid(),
  datum           date not null,
  uhrzeit         time not null,
  standort        text not null check (standort in ('Stadttheater', 'Wiehre')),
  bereich         text not null check (bereich in ('Empfang', 'Planbesprechungszimmer')),
  mitarbeiter     text not null,
  werttyp         text not null check (werttyp in (
    'online_termin', 'telefonische_anfrage', 'sonstiger_kontakt', 'neuaufnahme',
    'wiedervorstellung', 'planbesprechung', 'unterschriebene_unterlagen', 'kv_abgegeben'
  )),
  anzahl          integer not null default 1,
  erstellt_am     timestamptz default now(),
  geaendert_am    timestamptz default now(),
  standort_quelle text,
  benutzer_quelle text,
  erstellt_von    uuid references users(id) on delete set null
);
create index if not exists funnel_entries_sort_idx on funnel_entries (datum desc, uhrzeit desc, id desc);

-- Protokoll gelöschter Einträge (wer hat wann was entfernt).
create table if not exists entry_deletions (
  id           bigserial primary key,
  entry        jsonb not null,
  geloescht_von uuid references users(id) on delete set null,
  geloescht_am timestamptz not null default now()
);

create table if not exists sessions (
  token_hash  text primary key,
  user_id     uuid not null references users(id) on delete cascade,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions (user_id);

-- ============================================================
-- Fallliste (hagar.convert): ein Fall je Planbesprechung.
-- Platzhalter entstehen aus dem Arzt-Tipp, der Empfang ordnet
-- Patientennummer und Kostenträger zu. Keine Namen, keine Diagnosen.
-- ============================================================

create table if not exists faelle (
  id               uuid primary key default gen_random_uuid(),
  standort         text not null check (standort in ('Stadttheater', 'Wiehre')),
  pb_entry_id      uuid references funnel_entries(id) on delete set null,
  pb_datum         date not null,
  arzt             text not null,
  patientennummer  text check (patientennummer ~ '^[0-9]{8}$'),
  kostentraeger    text check (kostentraeger in ('privat', 'gkv')),
  behandlungsart   text check (behandlungsart in ('aligner', 'festsitzend', 'herausnehmbar')),
  status           text not null default 'unzugeordnet' check (status in (
    'unzugeordnet', 'offen', 'unterschrieben', 'start_gebucht', 'begonnen',
    'abgelehnt', 'ruhend', 'gesperrt', 'verworfen'
  )),
  grund            text,
  ablehnungsgrund  text check (ablehnungsgrund in (
    'kosten', 'zeitpunkt', 'andere_praxis', 'keine_behandlung', 'versicherung_lehnt_ab', 'sonstiges'
  )),
  wiedervorlage    date,
  versuche_in_folge integer not null default 0,
  version          integer not null default 1,
  unterschrieben_am date,
  angenommen_am    date,
  starttermin      date,
  arzt_rueckruf    boolean not null default false,
  erfassungsluecke boolean not null default false,
  altfall          boolean not null default false,
  klaeren          text,
  notiz            text check (length(notiz) <= 140),
  erstellt_am      timestamptz not null default now(),
  geaendert_am     timestamptz not null default now()
);
create unique index if not exists faelle_ein_offener_je_patient
  on faelle (patientennummer) where status in ('offen', 'unterschrieben', 'start_gebucht');
create index if not exists faelle_arbeitsliste on faelle (standort, status, wiedervorlage);
create index if not exists faelle_pb_entry on faelle (pb_entry_id);

-- Beginn der 90-Tage-Frist bei Altfällen und reaktivierten Fällen (sonst gilt das PB-Datum).
alter table faelle add column if not exists offen_seit date;

-- Jeder Knopfdruck an einem Fall, mit Vorher/Nachher (Nachvollziehbarkeit).
create table if not exists fall_ereignisse (
  id       bigserial primary key,
  fall_id  uuid not null references faelle(id) on delete cascade,
  art      text not null,
  knopf    text,
  vorher   jsonb,
  nachher  jsonb,
  user_id  uuid references users(id) on delete set null,
  am       timestamptz not null default now()
);
create index if not exists fall_ereignisse_fall on fall_ereignisse (fall_id, am);

-- Zuordnung der Tipps "Unterlagen unterzeichnet" zu einem Fall.
-- Ein Tipp ohne Zeile hier steht unter "Klären".
create table if not exists unterschrift_zuordnung (
  entry_id  uuid primary key references funnel_entries(id) on delete cascade,
  fall_id   uuid references faelle(id) on delete set null,
  art       text not null check (art in ('fall', 'luecke', 'kein_hkp')),
  user_id   uuid references users(id) on delete set null,
  am        timestamptz not null default now()
);

-- Merker für die nächtliche Automatik.
create table if not exists system_status (
  schluessel text primary key,
  wert       text not null
);
