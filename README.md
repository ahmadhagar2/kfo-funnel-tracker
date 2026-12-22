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
- **Heute**: Fallliste des Empfangs (Zuordnen, Anrufen, Klären)
- **Dashboard**: Kennzahlen, Funnel, Verläufe, Annahmequote nach Planbesprechung

## Fallliste (Nachverfolgung offener Behandlungspläne)

Bewusst schlank (KISS): am Fall gibt es nur vier Knöpfe plus Notiz.

1. **Arzt**: Pat.-Nr. eintragen, *PKV/SZ* oder *GKV* antippen, *Planbesprechung durchgeführt*. Damit ist der Fall offen (Wiedervorlage: privat 7, GKV 21 Werktage nach PB).
2. **Zuordnen** (nur falls der Arzt keine Nummer eingetragen hat): Empfang tippt die Nummer aus der iVoris-Tagesliste ab und wählt den Kostenträger oder *Sofort unterschrieben*; *Kein Fall* verwirft.
3. **Anrufen** (fällige Fälle): *Erreicht* → wann wieder (1 Woche, 2 Wochen, Datum) · *Nicht erreicht* (+2 Werktage, nach 3× in Folge ruhend) · *Termin vereinbart* (= angenommen) · *Kein Interesse* (Kosten, andere Praxis, keine Behandlung, kein Kontakt gewünscht, sonstiges) · *Notiz* (max. 140 Zeichen).
4. **Unterschrift**: Tipp *Unterlagen unterzeichnet* öffnet „Wessen Unterlagen?“ (Filter nach letzten Ziffern). *Nicht in der Liste* = Erfassungslücke, *Kein Behandlungsplan* = anderer Vertrag, *Später* = steht unter **Klären**. Mit der Unterschrift ist der Fall abgeschlossen.
5. **Suche** nach Pat.-Nr.; ruhende oder abgelehnte Fälle lassen sich wieder aufnehmen.

Automatik (täglich ab 2 Uhr): offene Fälle 90 Tage nach PB bzw. Zuordnung/Wiederaufnahme → ruhend; 24 Monate nach Abschluss werden Pat.-Nr. und Notiz gelöscht (auch im Protokoll). Werktage = Mo–Fr ohne Feiertage Baden-Württemberg.

Auswertung im Dashboard: Annahmequote je PB-Monat nach 30 und 90 Tagen, Privat/GKV getrennt, Ablehnungsgründe.

Datenschutz: gespeichert werden nur Pat.-Nr., Kostenträger, Daten und Knopfdrücke (mit Person und Zeit in `fall_ereignisse`). Keine Namen, keine Diagnosen, keine Beträge, keine externen Dienste, **keine Nachrichten an Patienten**.

Gelöschte Tipps: ein noch nicht zugeordneter Platzhalter verschwindet mit dem Arzt-Tipp; ein zugeordneter Fall landet unter *Klären*. Pat.-Nr. schon vorhanden (Arzt oder Empfang): nie stille Neuanlage, sondern Rückfrage mit einem Tipp. *Folgegespräch* = kein neuer Fall, offener/ruhender/abgelehnter Fall läuft ab heute wieder (angenommene bleiben angenommen); *Neuer Behandlungsplan* = neuer Fall mit Version 2, ein noch offener alter Fall wird abgelöst; *Nummer falsch* = zurück, nichts gespeichert. Der PB-Tipp zählt in allen Fällen als Planbesprechung.

Start: der erste Serverstart speichert den Starttag (`system_status.fallliste_start`, optional `FALLLISTE_START=YYYY-MM-DD`). Fälle vor dem Start werden nicht nachgetragen.

### Tests

```bash
npm test                                                     # Werktage, Feiertage, Pat.-Nr.
BASE=http://localhost:3000 ADMIN_NAME=… ADMIN_PIN=… npm run test:e2e   # nur gegen leere Testinstanz
psql "$DATABASE_URL" -f test/demo-daten.sql                  # Demodaten (Nummern 999…), nur Testinstanz
```
