<img src="pixpool-icon.png" alt="PixPool Logo" width="96">

# PixPool (v1.3.1)

Autor: **KhaosRipper** · Repository: https://github.com/KhaosRipper/PixPool

Moderne, responsive Web-App zum Sammeln und Teilen von Gaeste-Fotos bei Feiern
(Hochzeit, Geburtstag, Firmenevent, ...). Multi-Event-faehig, JSON-basiert
(keine SQL-Datenbank), Docker-deploybar.

> **Hinweis & Danksagung (Fork):**  
> **PixPool** ist ein Fork des großartigen Projekts [EventSnap (`Homelab-Solutions/photo-upload-privat`)](https://github.com/Homelab-Solutions/photo-upload-privat) von **Andreas (Malorley)**.  
> Vielen Dank an den ursprünglichen Autor für die hervorragende Basis! Dieses Repository wurde auf meine eigenen Bedürfnisse angepasst und u. a. um konfigurierbare Foto-/Video-Upload-Limits (Größe & Dateianzahl) im Admin-Bereich, automatische Event-Freigabe, NFC-Tags, QR-Code-Druckansicht, Dark Mode sowie 6 zusätzliche Design-Templates erweitert.

![Galerie](docs/screenshots/01-galerie.png)

## Features

- Admin-Dashboard: Events anlegen/bearbeiten/loeschen, QR-Code-Druckansicht (DIN A4, DIN A5, Tischkarten, A6, Visitenkarten im Event-Design), NFC-Tag (Web NFC & `.ndef`-Export) + Link pro Event
- Globale Admin-Einstellungen (`/admin/einstellungen`): Basis-URL/Domain aendern
  (Hinweis auf noetigen manuellen Neustart), Admin-Passwort aendern sowie
  maximale Upload-Groessen (Fotos/Videos) und maximale Dateianzahl pro Upload
  anpassen (wirkt sofort, kein Neustart noetig)
- 14 Design-Templates (alle mit Hell- und Dark-Mode), pro Event waehlbar:
  Elegante Hochzeit, Froehliche Geburtstagsparty, Firmenevent, Modern &
  Minimalistisch, Rustikales Fest, Bunte Party, Bordeaux & Gold, Petrol &
  Koralle, Botanischer Garten, Mitternachtsgala, Boho & Sonnenuntergang,
  Neon & Clubnacht, Retro & Polaroid, Winterzauber
- Dark Mode mit automatischer Systemerkennung und Umschalter in der Oberflaeche
- Gast-Zugang per Link/QR-Code + Einmalpasswort, danach Namenserfassung (Session/Cookie)
- Foto-/Video-Upload (Mehrfachauswahl, Drag&Drop, Fortschrittsbalken), serverseitige
  Komprimierung + Thumbnail-Erstellung (sharp)
- Foto-Moderation gruppiert nach Gast, Freigeben/Ablehnen/Loeschen (einzeln oder in Bulk) sowie optionale automatische Freigabe pro Event
- Gaeste-Galerie mit Like-Funktion (ein Like pro Gast, umschaltbar), Grossansicht mit Pfeil-/Wischnavigation, Einzel-/Mehrfach-/Gesamt-Download als ZIP
- Anonymitaets-Schalter (Uploader-Namen anzeigen oder verbergen)
- Upload- und Sichtbarkeits-Zeitfenster unabhaengig voneinander konfigurierbar
- Optionales automatisches Backup pro Event (konfigurierbares Intervall)

## Screenshots

| Ansicht | Beschreibung |
|---|---|
| ![Galerie](docs/screenshots/01-galerie.png) | Gäste-Galerie im neuen Design „Botanischer Garten“ (Hellmodus): freigegebene Fotos mit Uploader-Namen, Likes, Auswahl und Download. |
| ![Events Dark Mode](docs/screenshots/02-admin-events.png) | Admin-Übersicht im Dark Mode mit PixPool-Logo, Events, Designs und Speicherstatistik. |
| ![Event mit QR-Code & NFC](docs/screenshots/03-admin-event-qr.png) | Event bearbeiten: Gast-Link, NFC-Tag-Erstellung, QR-Code, Druckansicht, ZIP-Download und Sicherung. |
| ![QR-Code Druckansicht](docs/screenshots/04-admin-druckansicht.png) | Druckansicht im Event-Design (z. B. Tischkarten zum Falten, DIN A4, DIN A5, A6 oder Visitenkarten). |
| ![Einstellungen](docs/screenshots/05-admin-einstellungen.png) | Globale Einstellungen: Basis-URL sowie Upload-Limits für Bildgröße, Videogröße und maximale Dateianzahl. |
| ![Galerie Dark Mode](docs/screenshots/06-galerie-darkmode.png) | Gäste-Galerie im neuen Design „Winterzauber“ mit aktiviertem Dark Mode. |

Die Screenshots stammen aus einer lokalen PixPool-Demo-Instanz mit erfundenen Events, Gästen und per Skript erzeugten Grafiken (keine echten Fotos oder Personen).

## Bedienung

1. Unter `/admin` mit dem Admin-Passwort anmelden.
2. **Neues Event**: Name, Design-Template und Einmalpasswort für Gäste festlegen, optional automatische Freigabe, Zeitfenster und Backup.
3. Auf der Event-Seite Link, QR-Code (als PNG speichern oder direkt über **QR-Code drucken** als Poster, Tischkarte, A5/A6 oder Visitenkarte ausdrucken) oder NFC-Tag (direkt per Android/Web NFC beschreiben oder als `.ndef`-Datei herunterladen) an die Gäste geben.
4. Gäste öffnen den Link, geben ihren Namen an, wählen **Fotos hochladen** und senden ihre Dateien.
5. Unter **Fotos moderieren** Uploads auswählen und **Freigeben**, **Ablehnen** oder **Löschen** (bei aktivierter automatischer Freigabe erscheinen neue Uploads sofort in der Galerie).
6. Freigegebene Fotos erscheinen in der Galerie; Gäste liken und laden herunter. Admin: **Alle Fotos als ZIP**.

## Fehlersuche

- QR-Code zeigt falsche Adresse: `BASE_URL` unter Einstellungen setzen und `docker compose restart` ausführen.
- Gäste sehen keine Fotos: Uploads müssen erst freigegeben werden (oder pro Event **automatisch freigeben** aktivieren); Sichtbarkeits-Zeitfenster des Events prüfen.
- Upload wird abgelehnt: erlaubte Formate JPG, PNG, HEIC, WEBP, MP4, MOV und die im Admin-Bereich unter **Einstellungen** (bzw. per `MAX_UPLOAD_SIZE_IMAGE/VIDEO`) gesetzten Größenlimits beachten. Bei großen Videos hinter einem Reverse Proxy ggf. auch `client_max_body_size` (z. B. in Nginx) erhöhen.
- Hinter einem Reverse Proxy: `TRUST_PROXY=true` setzen.

## Architektur

Sämtliche Datenzugriffe (Events, Fotos, Metadaten, Likes, globale
Admin-Konfiguration, `.env`-Werte wie `BASE_URL`) laufen ausschliesslich ueber
`src/dataStore.js`. Routen und Views greifen nie direkt auf das Dateisystem zu,
sondern nur ueber die dort exportierten Funktionen (`getEvent`, `addPhoto`,
`updatePhotoStatus`, `getPhotosByEvent`, `getAdminConfig`, `setEnvValue`, ...).
Dadurch kann das Speicher-Backend spaeter (z.B. gegen eine SQL-Datenbank)
ausgetauscht werden, ohne Routen/Views anzufassen. Aktuell: reine JSON-Dateien
pro Event unter `data/events/{id}/`. Die Passwort-Hashing-Logik selbst liegt in
`src/adminAuth.js`, das ausschliesslich ueber `dataStore.js` persistiert.

```
data/
  admin-config.json     Globale Admin-Konfiguration (u.a. gehashtes Admin-Passwort, Upload-Größenlimits)
  events/{event-id}/
    config.json        Event-Settings
    metadata.json       Foto-Metadaten (Uploader, Zeitstempel, Status, Likes)
    uploads/{guest-folder}/original/   Originaldateien (komprimiert)
    uploads/{guest-folder}/thumbs/     Thumbnails
  backups/{event-id}_{timestamp}/      Backups (optional, siehe unten)
```

Das Admin-Passwort wird ausschliesslich in `data/admin-config.json` verwaltet
(bcrypt-Hash, ueber `src/adminAuth.js` + `src/dataStore.js`). `ADMIN_PASSWORD`
in der `.env` wird nur beim allerersten Start gelesen, um diese Datei einmalig
zu erzeugen (Migration) - siehe Abschnitt "Admin-Einstellungen (Passwort, Domain & Upload-Limits)".

## Setup (lokal ohne Docker)

```bash
npm install
cp .env.example .env   # Werte anpassen, siehe unten
npm start
```

Die App lauscht danach auf `0.0.0.0:$PORT` (Standard 3005).

## Setup (Docker)

```bash
cp .env.example .env   # Werte anpassen
docker compose up -d --build
```

Volume `./data` wird nach `/app/data` gemountet und enthaelt alle Events, Fotos
und Backups persistent.

## Umgebungsvariablen (.env)

| Variable | Pflicht | Beschreibung |
|---|---|---|
| `ADMIN_PASSWORD` | nur fuer Erstinstallation | Admin-Passwort, wird **nur beim allerersten Start** gelesen und dann gehasht nach `data/admin-config.json` migriert. Danach wird dieser Wert komplett ignoriert - Passwort aendern nur noch ueber `/admin/einstellungen` im Admin-Bereich (wirkt sofort). |
| `SESSION_SECRET` | empfohlen | Geheimnis zum Signieren der Session-Cookies |
| `PORT` | nein (3005) | Port, auf dem die App lauscht |
| `BASE_URL` | ja fuer QR-Codes | Oeffentliche URL der App (z.B. `https://fotos.example.com`), wird zur Generierung der QR-Codes/Gast-Links verwendet. Aenderbar ueber `/admin/einstellungen`; erfordert danach einen manuellen Container-Neustart (`docker compose restart`), damit neue QR-Codes die neue Domain verwenden. |
| `MAX_UPLOAD_SIZE_IMAGE` | nein (20) | Standard-Maximalgroesse fuer Bilder in MB (im Admin-Bereich ueberschreibbar) |
| `MAX_UPLOAD_SIZE_VIDEO` | nein (100) | Standard-Maximalgroesse fuer Videos in MB (im Admin-Bereich ueberschreibbar) |
| `MAX_UPLOAD_FILES` | nein (30) | Standard-Maximalanzahl an Dateien pro Upload (im Admin-Bereich ueberschreibbar) |
| `TRUST_PROXY` | nein | Auf `true` setzen, wenn die App hinter einem Reverse Proxy laeuft |

Zugangsdaten stehen ausschliesslich in `.env` (nie in `docker-compose.yml` oder
im Quellcode); `.env` ist in `.gitignore` ausgeschlossen. Das Admin-Passwort
selbst liegt nach der Erstmigration nicht mehr in `.env`, sondern gehasht in
`data/admin-config.json` (ebenfalls nicht in Git, da `data/` in `.gitignore`
steht).

## Admin-Einstellungen (Passwort, Domain & Upload-Limits)

Im Admin-Bereich unter **Einstellungen** (`/admin/einstellungen`, Menuepunkt im
Dashboard):

- **Upload-Limits**: Maximale Dateigröße für Fotos (1–500 MB), Videos (1–2048 MB) sowie maximale Dateianzahl pro Upload (1–200) direkt festlegen. Wird in `data/admin-config.json` gespeichert und wirkt sofort ohne Neustart (Standardwerte beim Erststart aus `MAX_UPLOAD_SIZE_IMAGE`, `MAX_UPLOAD_SIZE_VIDEO`, `MAX_UPLOAD_FILES`).
- **Admin-Passwort aendern**: aktuelles Passwort bestaetigen, neues Passwort
  (mind. 8 Zeichen) zweimal eingeben. Wird sofort wirksam, kein Neustart
  noetig. Beim allerersten Start der App wird automatisch das bestehende
  `ADMIN_PASSWORD` aus der `.env` gehasht uebernommen (Migration nach
  `data/admin-config.json`); ab diesem Zeitpunkt ist der `.env`-Wert
  bedeutungslos.
- **Basis-URL/Domain aendern**: Wert wird in die `.env` geschrieben (bestehende
  andere Variablen bleiben erhalten). Danach erscheint ein Hinweis, dass ein
  manueller Container-Neustart (`docker compose restart`) noetig ist, damit
  neu erzeugte QR-Codes/Gast-Links die neue Domain verwenden. Es erfolgt
  **kein** automatischer Neustart.

## Betrieb hinter Reverse Proxy

Die App aktiviert bei `TRUST_PROXY=true` intern `app.set('trust proxy', 1)`,
damit Express Client-IP und Protokoll (`X-Forwarded-*`) korrekt auswertet.
Empfohlener Betrieb: eigene Subdomain im Nginx Proxy Manager (oder aehnlich)
mit HTTPS-Terminierung am Proxy, Weiterleitung an `http://<host>:3005`. Setze
`BASE_URL` auf die oeffentliche HTTPS-Adresse, damit generierte QR-Codes und
Gast-Links korrekt sind.

## Backups

Pro Event im Admin-Bereich aktivierbar ("Automatisches Backup aktivieren" +
Intervall in Stunden). Ein Backup kopiert `data/events/{id}` komplett nach
`data/backups/{id}_{timestamp}`. Zusaetzlich kann jederzeit manuell im
Event-Bearbeiten-Dialog ueber "Jetzt sichern" ein Backup ausgeloest werden.
Backups werden nicht automatisch geloescht/rotiert – bei Bedarf manuell im
`data/backups/`-Ordner aufraeumen.

## Sicherheit

- Datei-Uploads werden per Dateiendung auf jpg/jpeg/png/heic/heif/webp/mp4/mov
  geprueft, Groessenlimits gelten separat fuer Bilder und Videos.
- Login-Endpunkte (Admin + Gast-Event-Passwort) sind rate-limitiert.
- Gaeste-Namen werden vor Anzeige/Verwendung als Ordnername bereinigt.
- Alle zustandsaendernden Formulare sind per Session-CSRF-Token geschuetzt.
- Event-, Foto- und Gast-IDs aus der URL werden vor jeder Dateioperation geprueft
  (UUID bzw. `[a-z0-9-]`), damit keine Pfade wie `..` in Dateizugriffe gelangen.
- Fehlt `SESSION_SECRET` (oder ist ein Platzhalter), erzeugt die App einmalig ein
  Zufallsgeheimnis unter `data/.session-secret` statt eines festen Standardwerts.
- Admin-Login erneuert die Session-ID; Passwortversuche per Link (`?pwd=`) sind
  begrenzt und werden zeitkonstant verglichen; Sicherheits-Header
  (`nosniff`, `X-Frame-Options`, `Referrer-Policy`), Cookie `secure` automatisch bei HTTPS.
- Bilder, die nicht verarbeitet werden koennen (z.B. HEIC ohne Decoder), werden mit
  Hinweis abgelehnt statt unbrauchbar gespeichert. Das Upload-Formular bietet kein
  HEIC an, damit iPhones automatisch JPG senden.
- `GET /healthz` liefert `{"status":"ok"}` (Docker-HEALTHCHECK).

## Download

Über `git clone https://github.com/KhaosRipper/PixPool.git`, **Code → Download ZIP** oder unter **Releases** auf https://github.com/KhaosRipper/PixPool.

## Lizenz

MIT-Lizenz, siehe die Datei `LICENSE` im Projekt.

---

## English summary

PixPool collects guest photos at events: share a QR code, guests upload from their phones, you moderate (or auto-approve), everyone browses the gallery in light or dark mode. JSON-based (no SQL database), runs with `docker compose up -d --build` (port 3005).

*Credits:* PixPool is a customized fork of [EventSnap (`Homelab-Solutions/photo-upload-privat`)](https://github.com/Homelab-Solutions/photo-upload-privat) by **Andreas (Malorley)** — many thanks for creating the original foundation!

## Container-Image und Unraid

Image: `ghcr.io/khaosripper/pixpool:latest`, Projekt: https://github.com/KhaosRipper/PixPool, Daten unter `/app/data`, Unraid-Vorlage: `templates/pixpool.xml` (sowie `templates/photo-upload-privat.xml`, inkl. `net.unraid.docker.icon`-Label im Docker-Image).
`ADMIN_PASSWORD` ist beim ersten Start erforderlich, `BASE_URL` muss die Adresse für die Gäste sein.

## Danksagung & Autor

- **Ursprungsprojekt & Dank:** Besonderer Dank an **Andreas (Malorley)** / [Homelab-Solutions](https://github.com/Homelab-Solutions/photo-upload-privat) für das ursprüngliche Projekt *EventSnap*, auf dem PixPool basiert.
- **Fork & Anpassungen (PixPool):** **KhaosRipper**
