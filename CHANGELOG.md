# Changelog

## 2.0.0 - 2026-12-17

- Vollständiger Architektur-Neuaufbau in striktem TypeScript (`NodeNext` ESM) mit **Express 5**, **Zod 4**, **Helmet 9** und **Pino**.
- Sicherheits-Härtung: Magic-Byte-Validierung für hochgeladene Bilder/Videos, persistenter Datei-Session-Store (`data/sessions`), Content-Security-Policy (CSP), Timing-Safe-CSRF-Prüfung, Rate-Limiter für Uploads und ZIP-Downloads sowie 0 bekannte `npm audit`-Schwachstellen.
- Performance & Code-Qualität: Atomare Batch-Löschung in `DataStore`, parallele `sharp`-Verarbeitung, natives `node:fs/promises` & `node:crypto` ohne Altlasten (`uuid`, `fs-extra`), Multi-Stage `node:24-alpine` Docker-Build.
- Qualitätssicherung: ESLint 10, Prettier 3 sowie Unit- und HTTP-Integrationstests (`supertest`).
