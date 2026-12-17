# Changelog

## 1.3.1 - 2026-12-17

- QR-Code-Druckansicht pro Event (`/admin/events/:id/print`) im jeweiligen Event-Design mit Layouts für DIN A4 Poster, DIN A5 Aufsteller, gefaltete Tischkarten, DIN A6 Postkarten und Visitenkarten (85×55 mm).
- PixPool-Logo und Favicon vollständig im Projekt verteilt (`/favicon.ico`, `photo-upload-privat-icon.png`, `ca_profile.xml`, `templates/pixpool.xml`, `net.unraid.docker.icon`-Label im `Dockerfile`).
- README und Screenshots vollständig auf das aktuelle PixPool-Design und alle Funktionen aktualisiert.

## 1.3.0 - 2026-12-17

- Cache-Busting (`?v=`) für CSS, JS und Icon-Assets ergänzt sowie feste Logo-Dimensionen (`28×28` / `64×64`) hinterlegt, damit Logo-Größe und NFC-Tag-Button nach Updates sofort ohne Browser-Hard-Refresh funktionieren.
- Maximale Anzahl an Dateien pro Upload (`maxFiles`, 1–200) im Admin-Bereich unter **Einstellungen** (sowie über `MAX_UPLOAD_FILES`) anpassbar gemacht.

## 1.2.0 - 2026-12-17

- NFC-Tag-Erstellung zusätzlich zum QR-Code hinzugefügt (direktes Beschreiben per Web NFC auf Android sowie `.ndef`-Download und Anleitung für iOS/Desktop).
- Neues PixPool-Logo und Favicon erstellt und in Admin-Oberfläche, README und Unraid-Vorlage eingebunden.
- README auf PixPool angepasst und Fork-Hinweis samt Danksagung an den ursprünglichen Autor ergänzt.

## 1.1.0 - 2026-12-17

- Umbenennung zu **PixPool** (Autor: KhaosRipper).
- Maximale Upload-Größe für Fotos und Videos direkt in den Admin-Einstellungen anpassbar (ohne Neustart wirksam).
- Option pro Event zur automatischen Freigabe hochgeladener Fotos und Videos.
- Dark Mode mit Systemerkennung und Umschalter in der Oberfläche.
- 6 neue Design-Templates (Botanischer Garten, Mitternachtsgala, Boho & Sonnenuntergang, Neon & Clubnacht, Retro & Polaroid, Winterzauber) bei Erhalt aller 8 bisherigen Designs.

## 1.0.1 - 2026-12-16

- Support-Adresse info@mildenberger.ms in der README ergänzt.

## 1.0.0 - 2026-12-16

- Erste Veröffentlichung mit Container-Image und Unraid-Vorlage.
