# Changelog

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
