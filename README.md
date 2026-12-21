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
- **Heute**: Fallliste des Empfangs (Zuordnen, Anrufen, Start vereinbaren, Klären)
- **Dashboard**: Kennzahlen, Funnel, Verläufe, Annahmequote nach Planbesprechung

## Fallliste (Nachverfolgung offener Behandlungspläne)

Ablauf ohne Zusatzarbeit für die Ärzte:

1. Arzt tippt wie bisher **Planbesprechung** → der Server legt in derselben Transaktion einen Platzhalter an. Der Arzt kann darüber die Pat.-Nr. eintragen und Privat/Selbstzahler oder GKV wählen: dann ist der Fall sofort offen und Schritt 2 entfällt. Nur mit Nummer erscheint der Fall unter *Zuordnen* mit vorausgefüllter Nummer.
2. Empfang öffnet **Heute → Zuordnen**, tippt die Pat.-Nr. aus der iVoris-Tagesliste ab (8-stellig, führende Nullen werden ergänzt) und wählt *Privat/Selbstzahler offen* (Wiedervorlage 7 Werktage nach PB), *GKV offen* (21 Werktage) oder *Sofort unterschrieben*. Spontane Planbesprechungen ohne Planis-Termin werden genauso zugeordnet. *Kein Fall* verwirft den Platzhalter.
3. Fällige Fälle stehen unter **Anrufen** mit sechs Knöpfen: Erreicht (überlegt +10, Finanzierung +5, späterer Beginn = 15 Werktage vor Wunschmonat, Zweitmeinung +15), Nicht erreicht (+2, nach 3× in Folge ruhend), Rückruf (Datum), Versicherung (+15), Termin vereinbart, Kein Interesse (Grund). Unter „…“: Unterlagen waren schon da, Arzt soll anrufen, Kontakt nicht gewünscht, Notiz (max. 140 Zeichen).
4. Tipp **Unterlagen unterzeichnet** öffnet sofort „Wessen Unterlagen?“ mit den offenen Fällen (Filter nach letzten Ziffern). *Nicht in der Liste* legt einen Fall mit Kennzeichen „ohne Arzt-Tipp“ an (Erfassungslücke), *Kein Behandlungsplan* für andere Verträge, *Später* schiebt den Tipp nach **Klären**.
5. Drei Werktage nach der Unterschrift ohne Starttermin erscheint der Fall unter **Start vereinbaren**.
6. **Arzt soll anrufen** erscheint beim betreffenden Arzt in der Ansicht *Planbesprechung* (Knopf *Angerufen*).

Automatik (täglich ab 2 Uhr, holt verpasste Läufe nach): offene Fälle 90 Tage nach PB bzw. nach Zuordnung/Wiederaufnahme → ruhend; Tag nach dem Starttermin → begonnen; 24 Monate nach Abschluss werden Pat.-Nr. und Notiz gelöscht (auch im Protokoll). Werktage = Mo–Fr ohne Feiertage Baden-Württemberg.

Datenschutz: gespeichert werden nur Pat.-Nr., Kostenträger, Daten und Knopfdrücke (mit Person und Zeit in `fall_ereignisse`). Keine Namen, keine Diagnosen, keine Beträge, keine externen Dienste, **keine Nachrichten an Patienten**.

Gelöschte Tipps: Wird ein Arzt-Tipp gelöscht, verschwindet ein noch nicht zugeordneter Platzhalter mit. Ist er schon zugeordnet, landet der Fall unter *Klären*. Gleiches gilt für gelöschte Unterschrift-Tipps.

Gleiche Pat.-Nr. bei bereits offenem Fall: der alte Fall wird als „neue Version“ abgeschlossen, der neue bekommt Version 2.

### Altfälle (einmalig)

Platzhalter für Planbesprechungen vor dem Start der Fallliste (Standard ab 01.10.2026) anlegen. Sie erscheinen gestaffelt mit höchstens 5 pro Tag und Standort unter *Zuordnen* und haben zusätzlich den Knopf *Erledigt*.

```bash
DRY_RUN=1 node scripts/altfaelle-anlegen.mjs   # nur zählen
node scripts/altfaelle-anlegen.mjs             # anlegen (wiederholbar, legt nichts doppelt an)
```

Der Starttag der Fallliste wird beim ersten Start gespeichert (`system_status.fallliste_start`, optional per `FALLLISTE_START=YYYY-MM-DD` vorgeben). Arzt-Tipps, die per Datenumzug-Skript nachträglich übernommen wurden, haben keinen Platzhalter; das Altfall-Skript erfasst sie bis zum Starttag.

### Tests

```bash
npm test                                                     # Werktage, Feiertage, Pat.-Nr.
BASE=http://localhost:3000 ADMIN_NAME=… ADMIN_PIN=… npm run test:e2e   # nur gegen leere Testinstanz
psql "$DATABASE_URL" -f test/demo-daten.sql                  # Demodaten (Nummern 999…), nur Testinstanz
```
