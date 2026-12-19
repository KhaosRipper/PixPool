<img src="pixpool-icon.png" alt="PixPool Logo" width="96">

# PixPool (v3.3.4)

**TypeScript · Express 5 · Node.js 24 LTS · Zod 4 · Helmet 9 · Stripe · Multi-Tenancy · Docker · Unraid**  
Autor: **KhaosRipper** · Repository: https://github.com/KhaosRipper/PixPool

Moderne, responsive Event-Foto- und Video-Plattform zum Sammeln, Moderieren und Teilen von Gäste-Medien bei Feiern (Hochzeit, Geburtstag, Firmenevent, ...). Multi-Tenancy-fähig mit eigenem Kunden-Login, Stripe-Paketen (**Lite**, **Plus**, **Premium**), **TypeScript**, **Express 5**, **Zod 4**, **Helmet 9**, **Pino**, atomarem JSON-Storage (keine SQL-Datenbank nötig) und Multi-Stage-Docker-Build auf **Node.js 24 LTS**.

![Landingpage](docs/screenshots/00-landingpage.png)

## Neu in v3.3.4

- **Zweitbuchungen & Erweiterungs-E-Mails**: Bei Buchungen auf dieselbe E-Mail-Adresse bleiben Name und Event-Bezeichnung konsistent, `higherPlan` verhindert Paket-Downgrades und Erweiterungs-E-Mails weisen Zusatzlaufzeit (`+6/+12/+24 Monate`), Gesamt-Kontingent sowie den direkten Login-Button bei bestehendem Passwort klar aus.
- **Vollständige Rechtstexte**: Impressum, Datenschutz, AGB und AVV ohne Platzhalter (inkl. § 19 UStG & § 27 a UStG Angaben).
- **Audio- & Video-Gästebuch als MP3 & MP4 inkl. Aufgaben-Erhalt beim Download (seit v3.3.3)**: Separater Gäste-Bereich (`/e/:eventId/gaestebuch`) mit eigenem QR-Code und Druckvorlage (`?target=guestbook`), direkter Sprach- & Videoaufnahme im Browser (`MediaRecorder`), Datei-Upload-Fallback, Magic-Byte-Validierung (`WebM`, `Ogg`, `MP4/M4A/MOV`, `WAV`, `MP3`), automatischer `ffmpeg`-Konvertierung nach MP3/MP4, **Erhalt der gestellten Aufgabe direkt im Download-Dateinamen, als MP3-/MP4-Metadaten-Tag sowie in der mitgelieferten Übersicht `00_Uebersicht_und_Aufgaben.txt` im ZIP-Archiv**, direkter Vorschau beim Gast und Sichtbarkeit auf Dashboard (`Gästebuch (N)`), Moderation (`/moderate`) und `/admin/events/:id/gaestebuch`.
- **Optionale Aufgaben für Sprach-/Videobotschaften (ab Plus & Premium)**: Pro Event explizit aktivierbare Zufalls-Fragen und Aufgaben passend zum Anlass (**Hochzeit**, **Geburtstag & Party**, **Firmenevent & Gala**, **Feier / Allgemein**, je 24 Aufgaben) – im Tarif **Lite** deaktiviert.
- **Foto-Challenges & Logo-Farbschema (seit v3.2.0)**: 128 druckfertige Foto-Challenge-Visitenkarten (`85×55 mm`) pro Anlass und Ozeanblau-/Petrol-Farbschema passend zum PixPool-Logo.
- **Beispielbilder, Passwort-Reset & Brute-Force-Schutz (seit v3.1.0)**: Reale Event-Beispielbilder auf der Landingpage (`public/img/examples/`), missbrauchsgeschützter Kunden-Passwort-Reset (`/forgot-password`, `/reset-password`) sowie `BruteForceGuard`.
- **Multi-Tenancy, 3 Stripe-Pakete & deutsche Rechtstexte (seit v3.0.0)**: Trennung von `superadmin` und `customer`, Pakete **Lite** / **Plus** / **Premium** (§ 19 UStG), nativer MP4/MOV-Videodauer-Check, automatisches E-Mail-Onboarding, Ablauf-Scheduler mit 7 Tagen Kulanzfrist und Vorlagen für `/impressum`, `/datenschutz`, `/agb`, `/avv`.

## Features

- **Admin-Dashboard**: Events anlegen, bearbeiten, archivieren und löschen, inklusive Statistiken pro Event
- **Audio- & Video-Gästebuch**: Separater Bereich mit eigenem QR-Code für persönliche Sprachnachrichten und Videobotschaften direkt im Browser ohne App, anlassbezogene Ansprache, Einzel-/ZIP-Download im Adminbereich sowie optionale Zufalls-Aufgaben (ab Tarif Plus/Premium)
- **QR-Code, Druckansicht & Foto-Challenges**: QR-Code für Foto-Galerie oder Gästebuch als PNG speichern oder direkt über **QR-Code drucken** im Event-Design auf DIN A4 ausgeben (DIN A4 Poster, DIN A5 Aufsteller, gefaltete Tischkarten, DIN A6 Postkarten, Visitenkarten 85×55 mm sowie **Foto-Challenge-Visitenkarten mit 32 Aufgaben pro Anlass**)
- **NFC-Tag-Erstellung**: Direktes Beschreiben per Web NFC (Android Chrome/Edge über HTTPS) sowie universeller `.ndef`-Download für iOS & Desktop (z. B. NFC Tools)
- **Globale Admin-Einstellungen** (`/admin/einstellungen`): Basis-URL/Domain ändern, Admin-Passwort ändern (sofort wirksam), Upload-Limits für maximale Bildgröße (1–500 MB), Videogröße (1–2048 MB) und Dateianzahl pro Upload (1–200) direkt anpassen
- **14 Design-Templates** (alle mit Hell- & Dark-Mode): Elegante Hochzeit, Fröhliche Geburtstagsparty, Firmenevent, Modern & Minimalistisch, Rustikales Fest, Bunte Party, Bordeaux & Gold, Petrol & Koralle, Botanischer Garten, Mitternachtsgala, Boho & Sonnenuntergang, Neon & Clubnacht, Retro & Polaroid, Winterzauber
- **Dark Mode**: Automatische Systemerkennung und manueller Umschalter mit `localStorage`-Persistenz
- **Gast-Zugang & Upload**: Einmalpasswort per Link/QR/NFC, Namenserfassung, Drag&Drop-Mehrfachupload mit Fortschrittsbalken, client- & serverseitiger Größen-, Format- und **Magic-Byte-Prüfung**, `sharp`-Komprimierung und Thumbnails
- **Moderation & Galerie**: Gruppiert nach Gast, Einzel-/Bulk-Aktionen (Freigeben, Ablehnen, Löschen), optionale **automatische Freigabe** pro Event, Likes, Lightbox, Einzel-/Mehrfach-/Gesamt-ZIP-Streaming
- **Multi-Tenancy & Rollen**: Trennung zwischen `superadmin` (alle Events, globale Einstellungen) und `customer` (eigene Events, Event-Kontingent `maxEvents`, strikte Mandantenprüfung)
- **Öffentliche Start- & Buchungsseite (`GET /`)**: 3-Spalten-Preistabelle (**Lite** 14,90 €, **Plus** 29,90 € als „Beliebt“-Empfehlung, **Premium** 49,90 €) mit Direktbuchung via `POST /api/billing/create-checkout` (CSRF-geschützt, Kleinunternehmer-Hinweis nach § 19 UStG, Pflichtbestätigung für AGB/Widerruf & AVV), Bestätigungsseiten (`/buchung/erfolg`, `/buchung/abbruch`) sowie rechtliche Pflichtseiten (`/impressum`, `/datenschutz`, `/agb`, `/avv`) und Gäste-Datenschutzhinweis
- **Automatische Paket-Kontingente**: Serverseitige Prüfung der Foto-Anzahl (`maxPhotos`) sowie der gesamten Video-Spieldauer (`maxVideoMinutes`) über einen nativen MP4/MOV-`mvhd`-Atom-Parser ohne externe Binaries (`ffprobe`) sowie Live-Fortschrittsanzeige im Kunden-Dashboard (`/admin`)
- **Stripe Checkout & automatisches Kunden-Onboarding**: Signierter Stripe-Webhook (`POST /api/webhooks/stripe`) mit Idempotenz, automatischer Erstellung von Kunden-Account (`data/users.json`) & Standard-Event, Einmal-Setup-Link (`/setup-account`) per E-Mail (`nodemailer`) sowie täglicher Ablaufprüfung mit 7-tägiger ZIP-Kulanzfrist
- **Zeitfenster & Backups**: Upload- und Galerie-Sichtbarkeitsfenster, Anonymitäts-Schalter für Uploader-Namen, manuelle und geplante Event-Backups

## Screenshots

| Ansicht | Beschreibung |
|---|---|
| ![Landingpage](docs/screenshots/00-landingpage.png) | Öffentliche Start- und Buchungsseite (`GET /`, `v3.3.4`): Hero-Sektion, Produktvorschau und Feature-Karten im PixPool-Design. |
| ![Preispakete](docs/screenshots/07-preispakete.png) | 3-Spalten-Preistabelle (**Lite** 14,90 €, **Plus** 29,90 € *Beliebt*, **Premium** 49,90 €) inkl. Pflichtbestätigungen und §-19-UStG-Hinweis. |
| ![Kunden-Dashboard](docs/screenshots/08-kunden-dashboard.png) | Kunden-Dashboard im Dark Mode (`v3.3.4`) mit Kontingent-Fortschritt (Fotos, Video-Minuten, Events) und Ablaufdatum. |
| ![Galerie](docs/screenshots/01-galerie.png) | Gäste-Galerie im Design „Botanischer Garten“ (Hellmodus, `v3.3.4`): freigegebene Fotos mit Uploader-Namen, Likes, Auswahl und Download. |
| ![Events Dark Mode](docs/screenshots/02-admin-events.png) | Super-Admin-Übersicht im Dark Mode (`v3.3.4`) mit allen Events, Besitzer-Anzeige und Speicherstatistik. |
| ![Event mit QR-Code & NFC](docs/screenshots/03-admin-event-qr.png) | Event bearbeiten: Gast-Link, NFC-Tag-Erstellung, QR-Code, Druckansicht, ZIP-Download und Sicherung. |
| ![QR-Code Druckansicht](docs/screenshots/04-admin-druckansicht.png) | QR-Code-Druckansicht im Event-Design (hier Postkarten DIN A6 4× auf DIN A4; wahlweise auch DIN A4, DIN A5, gefaltete Tischkarten, Visitenkarten oder Foto-Challenge-Karten). |
| ![Einstellungen](docs/screenshots/05-admin-einstellungen.png) | Globale Super-Admin-Einstellungen: Basis-URL sowie Upload-Limits für maximale Bildgröße, Videogröße und Dateianzahl pro Upload. |
| ![Galerie Dark Mode](docs/screenshots/06-galerie-darkmode.png) | Gäste-Galerie im Design „Winterzauber“ mit aktiviertem Dark Mode (`v3.3.4`). |

> Alle Screenshots stammen aus einer lokalen **PixPool**-Demo-Instanz mit erfundenen Events, Kunden, Gästen und per Skript erzeugten Grafiken (keine echten Fotos oder Personen).

## Architektur & Projektstruktur

PixPool folgt einer modularen Clean-Architecture-Struktur in striktem TypeScript (`strict: true`, `NodeNext` ESM):

```text
src/
├── app.ts                       # Express-5-App-Factory (testbar mit Supertest)
├── server.ts                    # Bootstrap, Env-Migration, Scheduler & Graceful Shutdown
├── config/
│   ├── env.ts                   # Zod-validierte Umgebungsvariablen & Pfade
│   ├── plans.ts                 # Paket-Definitionen (Lite, Plus, Premium) & Laufzeitberechnung
│   └── templates.ts             # Typisierte Liste aller 14 Design-Templates
├── domain/
│   └── types.ts                 # Zentrale Domain-Interfaces & Session-Typen
├── infrastructure/
│   ├── logger.ts                # Strukturiertes Pino-Logging
│   ├── mail/
│   │   └── mailService.ts       # SMTP-/Nodemailer-Versand für Setup-E-Mails
│   ├── scheduler.ts             # Intervall-Backup-Scheduler & Ablaufprüfung (7 Tage Kulanzfrist)
│   ├── media/
│   │   ├── fileType.ts          # Dateiendungs- & Magic-Byte-Validierung
│   │   ├── imageProcessor.ts    # sharp Komprimierung & Thumbnail-Erzeugung
│   │   ├── videoDuration.ts     # Nativer MP4/MOV-Atom-Parser (mvhd/mdhd) ohne ffmpeg
│   │   └── zipStream.ts         # Archiver-8-ZIP-Streaming & eindeutige Archivnamen
│   └── storage/
│       ├── jsonStore.ts         # Serialisierte, atomare JSON-Dateien + Lese-Cache
│       ├── dataStore.ts         # Zentrales Repository (Events, Kunden, Fotos, Limits, Backups)
│       └── fileSessionStore.ts  # Persistenter Datei-Session-Store unter data/sessions/
├── middleware/                  # Security (Helmet/CSP), Timing-Safe-CSRF, Rate-Limits, Auth/Rollen, Errors
├── modules/
│   ├── public/                  # Öffentliche Startseite, Buchungsstatus & Rechtstexte (DDG/DSGVO)
│   ├── auth/                    # Super-Admin- & Kunden-Auth (bcrypt, /setup-account)
│   ├── billing/                 # Stripe Checkout & Webhook (Raw-Body-Signaturprüfung)
│   ├── admin/                   # Zod-Schemas, Service & Router für Admin-Funktionen
│   └── guest/                   # Zod-Schemas, Service & Router für Gäste
├── shared/                      # QR, NFC (NDEF), Zeitfenster & Sanitization
└── views/                       # EJS-Templates (Admin, Gast, Druckansicht)
```

Sämtliche Datenzugriffe laufen gekapselt über `DataStore`, sodass sich die Persistenzschicht bei Bedarf ohne Änderungen an Services oder Routen austauschen lässt.

## Entwicklung, Tests & Qualitätssicherung

Voraussetzung: **Node.js >= 22** (empfohlen **Node.js 24 LTS**).

```bash
npm install
cp .env.example .env   # Werte anpassen
npm run dev            # Entwicklungsserver mit Hot-Reload (tsx watch)
```

Produktiv-Build & Start:

```bash
npm run build          # Kompiliert TypeScript nach dist/
npm start              # Startet node dist/server.js
```

Qualitäts-Checks:

```bash
npm run typecheck      # tsc --noEmit
npm run lint           # ESLint 10 + typescript-eslint
npm run format:check   # Prettier-Prüfung
npm test               # Unit- & HTTP-Integrationstests (node:test + supertest)
npm run check          # Führt alle Prüfungen und den Build am Stück aus
```

## Setup mit Docker & Unraid

```bash
cp .env.example .env   # Werte anpassen
docker compose up -d --build
```

- **Image**: `ghcr.io/khaosripper/pixpool:latest` (Multi-Stage `node:24-alpine`)
- **Port**: `3005` (`GET /healthz` für Healthchecks)
- **Persistentes Volume**: `/app/data` (Events, Fotos, Backups, `admin-config.json`, `sessions/`, `.session-secret`)
- **Unraid-Vorlage**: `templates/pixpool.xml` (inkl. `net.unraid.docker.icon`-Label im Container-Image)

## Umgebungsvariablen (.env)

| Variable | Pflicht | Beschreibung |
|---|---|---|
| `ADMIN_PASSWORD` | nur bei Erststart | Initiales Admin-Passwort (wird einmalig gehasht nach `data/admin-config.json` migriert) |
| `SESSION_SECRET` | empfohlen | Geheimnis für Session-Cookies (wird sonst automatisch unter `data/.session-secret` erzeugt) |
| `PORT` | nein (`3005`) | HTTP-Port |
| `BASE_URL` | ja für QR/NFC | Öffentliche URL der Instanz (z. B. `https://fotos.example.com`) |
| `DATA_DIR` | nein (`./data`) | Verzeichnis für persistente Anwendungsdaten |
| `MAX_UPLOAD_SIZE_IMAGE` | nein (`20`) | Standardlimit für Bilder in MB (im Admin-Bereich überschreibbar) |
| `MAX_UPLOAD_SIZE_VIDEO` | nein (`100`) | Standardlimit für Videos in MB (im Admin-Bereich überschreibbar) |
| `MAX_UPLOAD_FILES` | nein (`30`) | Standardlimit für max. Dateien pro Upload (im Admin-Bereich überschreibbar) |
| `TRUST_PROXY` | nein (`false`) | Auf `true` setzen, wenn PixPool hinter einem Reverse Proxy läuft |
| `DEFAULT_EVENT_DURATION_DAYS` | nein (`60`) | Gültigkeitsdauer gebuchter Kunden-Events in Tagen |
| `STRIPE_SECRET_KEY` | für Stripe | Stripe Secret Key (`sk_live_...` / `sk_test_...`) |
| `STRIPE_WEBHOOK_SECRET` | für Stripe | Stripe Webhook Signing Secret (`whsec_...`) für `POST /api/webhooks/stripe` |
| `STRIPE_PRICE_ID_LITE` | für Stripe | Stripe Price-ID (`price_...`) für Paket **Lite** (14,90 €, 6 Mon., 1.500 Fotos, 30 Min. Video) |
| `STRIPE_PRICE_ID_PLUS` | für Stripe | Stripe Price-ID (`price_...`) für Paket **Plus** (29,90 €, 12 Mon., 5.000 Fotos, 300 Min. Video) |
| `STRIPE_PRICE_ID_PREMIUM` | für Stripe | Stripe Price-ID (`price_...`) für Paket **Premium** (49,90 €, 24 Mon., unbegrenzte Fotos, 720 Min. Video) |
| `SMTP_HOST`, `SMTP_PORT` | für E-Mail | SMTP-Server und Port (Standard: `587`) für Setup-Links |
| `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | für E-Mail | SMTP-Zugangsdaten und Absenderadresse |
| `LOG_LEVEL` | nein (`info`) | Pino Log-Level (`fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`) |

## Sicherheit

- **Helmet 9**: Strikt konfigurierte `Content-Security-Policy`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Permissions-Policy`.
- **Upload-Schutz**: Prüfung von Dateiendung **und** Magic Bytes (`JPEG`, `PNG`, `WEBP`, `HEIC/HEIF`, `MP4`, `MOV`), getrennte Größen- und Dateianzahl-Limits sowie erneute Kodierung aller Bilder über `sharp`.
- **Session & CSRF**: Persistenter Datei-Session-Store mit `httpOnly`-Cookies, Session-Regeneration beim Admin-Login und Timing-Safe-CSRF-Prüfung auf allen zustandsändernden Endpunkten.
- **Passwort-Reset ohne Account-Enumeration**: Kunden können über `/forgot-password` einen zeitlich begrenzten (60 Min.) Einmal-Reset-Link per E-Mail anfordern; geschützt durch identische Antworten bei unbekannter E-Mail, 5-Minuten-Account-Cooldown gegen E-Mail-Bombing sowie IP-Rate-Limit.
- **Brute-Force-Schutz & Rate Limiting**: Mehrstufiger `BruteForceGuard` (IP + Account-Sperre mit exponentiellem Backoff ab 5 Fehlversuchen, `401`/`429` + `Retry-After`-Header für fail2ban/Reverse-Proxy-WAFs) auf `/admin/login`, `/setup-account`, `/reset-password` und dem Gäste-Login (`/e/:eventId`) sowie Rate-Limits auf Login-, Passwort-Reset-, Einstellungs-, Upload- und ZIP-Download-Routen.

## Lizenz & Autor

MIT-Lizenz, siehe [LICENSE](LICENSE).

Autor: **KhaosRipper**
