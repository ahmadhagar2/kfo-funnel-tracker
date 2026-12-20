# KFO Funnel Tracker

Interne Web-App für hagar.kollegen (Stadttheater und Wiehre): Empfang und Planbesprechungszimmer erfassen per Tipp die Stufen des Neupatienten-Funnels, das Dashboard wertet sie aus.

Ab Version 2 läuft die App vollständig auf dem eigenen Coolify-Server: ein Container (Frontend + API) und eine eigene Postgres-Datenbank. Supabase wird nicht mehr benötigt.

## Was sich gegenüber Version 1 ändert

- **Eigene Datenbank auf Coolify** statt Supabase Cloud. Keine Fremdabos, Daten auf dem eigenen Server.
- **Persönliche Anmeldung** je Mitarbeiterin (Name + persönliche PIN, 6–12 Ziffern) statt gemeinsamer PIN im Browser. Die Sitzung gilt 12 Stunden; "Benutzer wechseln" meldet ab, Namen auf dem Gerät sind mit einem Tipp wählbar.
- **Zugriffsregeln auf dem Server** (nicht mehr nur im Browser):
  - *Erfassung*: tippen, Zähler sehen, Dashboard sehen, Einträge **von heute** korrigieren.
  - *Leitung*: zusätzlich CSV-Export, ältere Einträge löschen, Benutzer anlegen, PIN setzen, deaktivieren.
  - Jeder Eintrag trägt automatisch die angemeldete Person sowie Datum und Uhrzeit (Zeitzone Berlin), nicht mehr frei wählbar.
  - 5 falsche PINs sperren den Namen für 15 Minuten.
  - Jede Löschung wird mit Person und Zeitpunkt protokolliert (Tabelle `entry_deletions`).
- **Keine 1.000-Zeilen-Grenze mehr**: Einträge werden seitenweise geladen (je 1.000), Dashboard und Export sind vollständig.
- **Datumsfehler behoben**: Tages-, Wochen- und Monatsgrenzen wurden bisher in UTC berechnet und lagen in Deutschland einen Tag daneben (z. B. Monat Dezember = 30.11.–30.12.).
- Live-Aktualisierung zwischen Geräten weiterhin (Server-Sent Events).

## Einrichtung auf Coolify

1. **Datenbank**: Im Projekt *New Resource → Database → PostgreSQL* anlegen (Standardeinstellungen genügen). Die *Postgres URL (internal)* kopieren.
2. **Anwendung**: *New Resource → Application* aus diesem Git-Repository, Build Pack **Dockerfile**, Port **3000**.
3. **Environment Variables** der Anwendung:
   - `DATABASE_URL` = interne Postgres-URL aus Schritt 1
   - `ADMIN_NAME` = Name der ersten Praxisleitung (z. B. `Ahmad`)
   - `ADMIN_PIN` = persönliche PIN, 6–12 Ziffern (nach dem ersten Login kann sie entfernt werden)
4. **Domain** setzen (z. B. `funnel.hagar-kollegen.de`), HTTPS über Coolify. Deploy.
5. Das Schema wird beim Start automatisch angelegt. Healthcheck: `/api/health`.

## Datenumzug aus Supabase (einmalig)

Im Coolify-Terminal der Anwendung:

```bash
SUPABASE_URL=https://<projekt>.supabase.co SUPABASE_KEY=<anon-key> DRY_RUN=1 node scripts/migrate-from-supabase.mjs   # nur lesen und zählen
SUPABASE_URL=https://<projekt>.supabase.co SUPABASE_KEY=<anon-key> node scripts/migrate-from-supabase.mjs             # übernehmen
```

Das Skript liest alle Einträge und Benutzer seitenweise, schreibt eine JSON-Sicherung, übernimmt alles mit unveränderten IDs und vergleicht danach Anzahl und Summen je Standort und Werttyp. Es kann gefahrlos wiederholt werden (bereits übernommene IDs werden übersprungen), z. B. kurz vor dem Umschalten noch einmal für die letzten Einträge.

Übernommene Benutzer haben noch **keine PIN**. Die Leitung setzt sie unter *Empfang → Benutzer → PIN*.

## Lokale Entwicklung

```bash
npm install
DATABASE_URL=postgres://... COOKIE_SECURE=false ADMIN_NAME=Test ADMIN_PIN=123456 npm run dev:server
npm run dev   # Vite leitet /api an Port 3000 weiter
```

## Ansichten

- **Empfang**: schnelle Tipp-Erfassung
- **Planbesprechung**: ein Knopf je Planbesprechung
- **Dashboard**: Kennzahlen, Funnel, Verläufe
