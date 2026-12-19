# Changelog

## 3.3.4 - 2026-12-19

- **Rechtstexte ausgefüllt**: Impressum, Datenschutzerklärung, AGB und AVV enthalten nun die vollständigen Anbieterdaten von TM Timo Mittenmüller (Schwabweg 22, 77767 Appenweier, `mittenmueller.timo@gmail.com`, USt-IdNr. `DE461679070`, Kleinunternehmerregelung nach § 19 UStG) ohne Platzhalter.
- **Zweitbuchungen & Erweiterungs-E-Mails korrigiert**:
  - Bei erneuter Buchung auf dieselbe E-Mail-Adresse wird der Kundenname konsistent aktualisiert (`Anrede` und `Event-Name` stimmen überein).
  - Neuer `higherPlan`-Helper verhindert ein unbemerktes Paket-Downgrade bei Zusatzbuchungen (z. B. `Lite` auf bestehendes `Plus`-Konto).
  - E-Mails bei Account-Erweiterungen weisen Laufzeit-Verlängerung und Gesamt-Kontingent eindeutig aus (`Erweiterung: +...`) und zeigen bei bereits gesetztem Passwort den direkten Login-Button (`Zum Kundenbereich anmelden`) statt `Passwort jetzt einrichten`.

## 3.3.3 - 2026-12-18

- **Gästebuch-Aufgaben bleiben beim Download erhalten**:
  - **Dateiname**: Einzel-Downloads und ZIP-Dateien hängen bei vorhandener Aufgabe automatisch einen lesbaren Aufgaben-Slug an (z. B. `Timo_Mittenmueller_Sprachnachricht_-_Was_wuenschst_du_dem_Brautpaar.mp3`).
  - **MP3/MP4-Metadaten**: `ffmpeg` schreibt Gastname (`artist`), Aufgabe (`title`) und `comment: Aufgabe: ...` als ID3v2/MP4-Tags direkt in die Datei.
  - **ZIP-Übersichtsdatei**: Jeder Gästebuch-ZIP-Export enthält zusätzlich `00_Uebersicht_und_Aufgaben.txt` mit allen Dateinamen, Gästen, Zeitstempeln und vollständigen ungekürzten Aufgaben.

## 3.3.2 - 2026-12-18

- **Gästebuch-Aufnahmen als universelles MP3 & MP4**: Eingehende Browser-Aufnahmen (`.webm`/`.weba`/`.ogg`/`.wav`) werden serverseitig per `ffmpeg` (im Docker-Image enthalten) automatisch in **MP3** (`audio/mpeg`) bzw. **MP4 H.264/AAC** (`video/mp4`) konvertiert – bestehende Altaufnahmen werden beim Download oder ZIP-Export automatisch nachkonvertiert.
- **Saubere Download-Dateinamen**: Einzel-Downloads (`/media?download=1`) und das Gästebuch-ZIP liefern sprechende Dateinamen wie `<Gastname>_Sprachnachricht.mp3` bzw. `<Gastname>_Videobotschaft.mp4` statt `<UUID>.weba`.

## 3.3.1 - 2026-12-18

- **Gästebuch-Botschaften direkt sichtbar gemacht**: Gespeicherte Sprachnachrichten und Videobotschaften werden nun direkt auf dem Admin-Dashboard (Statistik + Button `Gästebuch (N)`), in der Event-Moderation (`/admin/events/:id/moderate` im eigenen Abschnitt unterhalb der Fotos mit Player, Download & Lösch-Button) sowie nach dem Absenden direkt beim Gast in `#gb-sent-list` angezeigt.

## 3.3.0 - 2026-12-18

- **Audio- & Video-Gästebuch im Browser**: Gäste hinterlassen ohne App Sprachnachrichten oder Videobotschaften in einem separaten Bereich (`/e/:id/gaestebuch`) inkl. `MediaRecorder`-Vorschau, Timer und Datei-Upload-Fallback (`Permissions-Policy: camera=(self), microphone=(self)`).
- **Separater QR-Code & Druckansicht**: Eigenständiger Gästebuch-QR-Code im Adminbereich und in `event-print` (`QR-Code Ziel: Foto-Galerie / Audio- & Video-Gästebuch`), inklusive passender Ansprache für **Hochzeit**, **Geburtstag & Party**, **Firmenevent & Gala** und **Feier / Allgemein**.
- **Optionale Gästebuch-Aufgaben ab Plus & Premium**: Explizit pro Event aktivierbare Zufalls-Aufgaben und Fragen (24 pro Anlass) für Sprach- und Videobotschaften – serverseitig geprüft über `planSupportsGuestbookPrompts` (Lite gesperrt, ab Plus/Premium wählbar).
- **Admin-Gästebuch-Verwaltung**: Eigene Übersicht unter `/admin/events/:id/gaestebuch` mit Audio-/Video-Player, Einzel- und ZIP-Gesamtdownload sowie Löschfunktion.

## 3.2.0 - 2026-12-18

- **Foto-Challenges in der Druckansicht**: Neues Format *Foto-Challenges als Visitenkarten 85×55 mm (8× pro DIN A4)* mit 4 Anlässen (**Hochzeit**, **Geburtstag & Party**, **Firmenevent & Gala**, **Feier / Allgemein**) und je **32 unterschiedlichen Foto-Aufgaben** (insgesamt 128 Challenges), wählbarer Kartenanzahl (8–32 / 1–4 DIN-A4-Seiten), „Neu mischen“-Funktion und passender Vorauswahl nach Event-Design.
- **Neues Logo-Farbschema für Homepage & Basis-UI**: Hell- und Dunkelmodus von [base.css](public/css/base.css) auf tiefes Ozeanblau, Petrol/Türkis (`#0f766e` / `#20b8a6`) und Amber-Akzente (`#f59e0b`) passend zum PixPool-Icon umgestellt.

## 3.1.0 - 2026-12-18

- **Beispielbilder in der Landingpage-Vorschau**: Drei für das Web optimierte `600×600`-WebP-Beispielbilder (**Hochzeit**, **Geburtstag**, **Firmenevent**) unter `public/img/examples/` ersetzen die abstrakten Platzhalter-Kacheln in der Produktvorschau.
- **Kunden-Passwort-Reset mit Missbrauchsschutz**: Self-Service-Reset über `/forgot-password` und `/reset-password` mit identischer Bestätigungsmeldung ohne Account-Enumeration, 5-Minuten-Cooldown pro Konto, IP-Rate-Limiter (`5/15 Min.`), 60-Minuten-Einmal-Token (`resetTokenHash`) und `BruteForceGuard`.
- **Brute-Force-Schutz & Login-Feinschliff**: Mehrstufiger `BruteForceGuard` (IP- & Account-Sperre mit exponentiellem Backoff ab 5 Fehlversuchen und `Retry-After`) auf `/admin/login`, `/setup-account`, `/reset-password` und dem Gäste-Login; Super-Admin-Hinweis im E-Mail-Placeholder entfernt.

## 3.0.0 - 2026-12-18

- **Multi-Tenancy & rollenbasierter Login**: Klare Trennung zwischen `superadmin` (alle Events, globale Einstellungen) und `customer` (eigene Events, strikte Zugriffsprüfung via `assertEventAccess`, `requireSuperAdmin`-Guard für `/admin/einstellungen`).
- **3 Einmal-Pakete & Stripe-Integration**: Gestaffelte Pakete (**Lite** 14,90 € / 6 Mon. / 1.500 Fotos / 30 Min. Video, **Plus** 29,90 € / 12 Mon. / 5.000 Fotos / 300 Min. Video, **Premium** 49,90 € / 24 Mon. / unbegrenzte Fotos / 720 Min. Video) mit `POST /api/billing/create-checkout` (Kleinunternehmerregelung § 19 UStG, `invoice_creation`, ohne `automatic_tax`) und idempotentem Stripe-Webhook (`POST /api/webhooks/stripe` vor `express.json()`).
- **Automatisches Kunden-Onboarding & Ablauf-Scheduler**: E-Mail-Versand über `nodemailer` (`MailService`), Einmal-Setup-Link `/setup-account?token=...` mit zeitkonstanter Token-Prüfung, sowie täglicher Ablauf-Job mit Upload-Sperre nach Fristende und 7-tägiger Kulanzfrist für den ZIP-Download vor endgültiger Löschung.
- **Native Videodauer- & Foto-Kontingentprüfung**: Reiner Node.js/TypeScript MP4/MOV-Parser (`getMp4MovDurationSeconds` auf `moov`/`mvhd`) ohne externe Container-Abhängigkeiten sowie Kontingent-Fortschrittsanzeige im Kunden-Dashboard.
- **Öffentliche Buchungs-Landingpage & Rechtstexte**: Produkt-Landingpage (`GET /`) mit 3-Spalten-Preistabelle, Bestätigungs-/Abbruchseiten (`/buchung/erfolg`, `/buchung/abbruch`), Rechtstext-Vorlagen (`/impressum`, `/datenschutz`, `/agb`, `/avv`) und Gäste-Datenschutzhinweis.

## 2.0.0 - 2026-12-17

- Vollständiger Architektur-Neuaufbau in striktem TypeScript (`NodeNext` ESM) mit **Express 5**, **Zod 4**, **Helmet 9** und **Pino**.
- Sicherheits-Härtung: Magic-Byte-Validierung für hochgeladene Bilder/Videos, persistenter Datei-Session-Store (`data/sessions`), Content-Security-Policy (CSP), Timing-Safe-CSRF-Prüfung, Rate-Limiter für Uploads und ZIP-Downloads sowie 0 bekannte `npm audit`-Schwachstellen.
- Performance & Code-Qualität: Atomare Batch-Löschung in `DataStore`, parallele `sharp`-Verarbeitung, natives `node:fs/promises` & `node:crypto` ohne Altlasten (`uuid`, `fs-extra`), Multi-Stage `node:24-alpine` Docker-Build.
- Qualitätssicherung: ESLint 10, Prettier 3 sowie Unit- und HTTP-Integrationstests (`supertest`).
