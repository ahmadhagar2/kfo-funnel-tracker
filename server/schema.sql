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
