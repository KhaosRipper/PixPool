<img src="pixpool-icon.png" alt="PixPool Logo" width="96">

# PixPool (v2.0.0)

**TypeScript · Express 5 · Node.js 24 LTS · Zod 4 · Helmet 9 · Docker · Unraid**  
Autor: **KhaosRipper** · Repository: https://github.com/KhaosRipper/PixPool

Moderne, responsive Web-App zum Sammeln, Moderieren und Teilen von Gäste-Fotos und -Videos bei Feiern (Hochzeit, Geburtstag, Firmenevent, ...). Multi-Event-fähig, aufgebaut mit **TypeScript**, **Express 5**, **Zod**, **Helmet**, **Pino**, atomarem JSON-Storage (keine SQL-Datenbank nötig) und Multi-Stage-Docker-Build auf **Node.js 24 LTS**.

![Galerie](docs/screenshots/01-galerie.png)

## Neu in v2.0.0

- **Kompletter TypeScript- & Express-5-Neuaufbau**: Strikte Typisierung (`strict: true`, `NodeNext` ESM), saubere Schichttrennung (`config`, `domain`, `infrastructure`, `middleware`, `modules`, `shared`) und zentrales Error-Handling.
- **Maximale Sicherheit (0 `npm audit`-Schwachstellen)**: **Helmet 9** (`Content-Security-Policy`, `X-Frame-Options`, `Referrer-Policy`), **Zod 4**-Validierung, **Magic-Byte-Prüfung** für alle hochgeladenen Bilder/Videos, **Timing-Safe-CSRF-Tokens**, Rate-Limits für Uploads & ZIP-Downloads sowie persistenter **`FileSessionStore`** unter `data/sessions/`.
- **Performance & schlanker Container**: Atomare Batch-Löschung im `DataStore`, parallele `sharp`-Bildverarbeitung, natives `node:fs/promises` & `node:crypto` ohne Alt-Abhängigkeiten sowie Multi-Stage `node:24-alpine`-Docker-Image.
- **Qualitätssicherung**: ESLint 10, Prettier 3 sowie automatisierte Unit- und HTTP-Integrationstests (`supertest`).

## Features

- **Admin-Dashboard**: Events anlegen, bearbeiten, archivieren und löschen, inklusive Statistiken pro Event
- **QR-Code & Druckansicht**: QR-Code als PNG speichern oder direkt über **QR-Code drucken** im Event-Design auf DIN A4 ausgeben (DIN A4 Poster, DIN A5 Aufsteller, gefaltete Tischkarten, DIN A6 Postkarten, Visitenkarten 85×55 mm)
- **NFC-Tag-Erstellung**: Direktes Beschreiben per Web NFC (Android Chrome/Edge über HTTPS) sowie universeller `.ndef`-Download für iOS & Desktop (z. B. NFC Tools)
- **Globale Admin-Einstellungen** (`/admin/einstellungen`): Basis-URL/Domain ändern, Admin-Passwort ändern (sofort wirksam), Upload-Limits für maximale Bildgröße (1–500 MB), Videogröße (1–2048 MB) und Dateianzahl pro Upload (1–200) direkt anpassen
- **14 Design-Templates** (alle mit Hell- & Dark-Mode): Elegante Hochzeit, Fröhliche Geburtstagsparty, Firmenevent, Modern & Minimalistisch, Rustikales Fest, Bunte Party, Bordeaux & Gold, Petrol & Koralle, Botanischer Garten, Mitternachtsgala, Boho & Sonnenuntergang, Neon & Clubnacht, Retro & Polaroid, Winterzauber
- **Dark Mode**: Automatische Systemerkennung und manueller Umschalter mit `localStorage`-Persistenz
- **Gast-Zugang & Upload**: Einmalpasswort per Link/QR/NFC, Namenserfassung, Drag&Drop-Mehrfachupload mit Fortschrittsbalken, client- & serverseitiger Größen-, Format- und **Magic-Byte-Prüfung**, `sharp`-Komprimierung und Thumbnails
- **Moderation & Galerie**: Gruppiert nach Gast, Einzel-/Bulk-Aktionen (Freigeben, Ablehnen, Löschen), optionale **automatische Freigabe** pro Event, Likes, Lightbox, Einzel-/Mehrfach-/Gesamt-ZIP-Streaming
- **Zeitfenster & Backups**: Upload- und Galerie-Sichtbarkeitsfenster, Anonymitäts-Schalter für Uploader-Namen, manuelle und geplante Event-Backups

## Screenshots

| Ansicht | Beschreibung |
|---|---|
| ![Galerie](docs/screenshots/01-galerie.png) | Gäste-Galerie im Design „Botanischer Garten“ (Hellmodus, `v2.0.0`): freigegebene Fotos mit Uploader-Namen, Likes, Auswahl und Download. |
| ![Events Dark Mode](docs/screenshots/02-admin-events.png) | Admin-Übersicht im Dark Mode (`v2.0.0`) mit PixPool-Logo, Event-Karten, Designs und Speicherstatistik. |
| ![Event mit QR-Code & NFC](docs/screenshots/03-admin-event-qr.png) | Event bearbeiten: Gast-Link, NFC-Tag-Erstellung, QR-Code, Druckansicht, ZIP-Download und Sicherung. |
| ![QR-Code Druckansicht](docs/screenshots/04-admin-druckansicht.png) | QR-Code-Druckansicht im Event-Design (hier Postkarten DIN A6 4× auf DIN A4; wahlweise auch DIN A4, DIN A5, gefaltete Tischkarten oder Visitenkarten). |
| ![Einstellungen](docs/screenshots/05-admin-einstellungen.png) | Globale Einstellungen: Basis-URL sowie Upload-Limits für maximale Bildgröße, Videogröße und Dateianzahl pro Upload. |
| ![Galerie Dark Mode](docs/screenshots/06-galerie-darkmode.png) | Gäste-Galerie im Design „Winterzauber“ mit aktiviertem Dark Mode (`v2.0.0`). |

> Alle Screenshots stammen aus einer lokalen **PixPool v2.0.0**-Demo-Instanz mit erfundenen Events, Gästen und per Skript erzeugten Grafiken (keine echten Fotos oder Personen).

## Architektur & Projektstruktur

PixPool folgt einer modularen Clean-Architecture-Struktur in striktem TypeScript (`strict: true`, `NodeNext` ESM):

```text
src/
├── app.ts                       # Express-5-App-Factory (testbar mit Supertest)
├── server.ts                    # Bootstrap, Env-Migration, Scheduler & Graceful Shutdown
├── config/
│   ├── env.ts                   # Zod-validierte Umgebungsvariablen & Pfade
│   └── templates.ts             # Typisierte Liste aller 14 Design-Templates
├── domain/
│   └── types.ts                 # Zentrale Domain-Interfaces & Session-Typen
├── infrastructure/
│   ├── logger.ts                # Strukturiertes Pino-Logging
│   ├── scheduler.ts             # Intervall-Backup-Scheduler
│   ├── media/
│   │   ├── fileType.ts          # Dateiendungs- & Magic-Byte-Validierung
│   │   ├── imageProcessor.ts    # sharp Komprimierung & Thumbnail-Erzeugung
│   │   └── zipStream.ts         # Archiver-8-ZIP-Streaming & eindeutige Archivnamen
│   └── storage/
│       ├── jsonStore.ts         # Serialisierte, atomare JSON-Dateien + Lese-Cache
│       ├── dataStore.ts         # Zentrales Repository (Events, Fotos, Limits, Backups)
│       └── fileSessionStore.ts  # Persistenter Datei-Session-Store unter data/sessions/
├── middleware/                  # Security (Helmet/CSP), Timing-Safe-CSRF, Rate-Limits, Auth, Errors
├── modules/
│   ├── auth/                    # bcrypt-Passwortverwaltung & Erstmigration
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
| `LOG_LEVEL` | nein (`info`) | Pino Log-Level (`fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`) |

## Sicherheit

- **Helmet 9**: Strikt konfigurierte `Content-Security-Policy`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Permissions-Policy`.
- **Upload-Schutz**: Prüfung von Dateiendung **und** Magic Bytes (`JPEG`, `PNG`, `WEBP`, `HEIC/HEIF`, `MP4`, `MOV`), getrennte Größen- und Dateianzahl-Limits sowie erneute Kodierung aller Bilder über `sharp`.
- **Session & CSRF**: Persistenter Datei-Session-Store mit `httpOnly`-Cookies, Session-Regeneration beim Admin-Login und Timing-Safe-CSRF-Prüfung auf allen zustandsändernden Endpunkten.
- **Rate Limiting**: Schutz auf Login-, Einstellungs-, Upload- und ZIP-Download-Routen.

## Lizenz & Autor

MIT-Lizenz, siehe [LICENSE](LICENSE).

Autor: **KhaosRipper**
