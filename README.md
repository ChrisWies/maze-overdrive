# MazeOverdrive

Modularer 3D-Voxel-Labyrinth-Shooter im Browser (**Vite + Three.js + Web Audio API + IndexedDB**).

## Dokumentation & Planung
- [Vollständige Spezifikation (Markdown)](docs/MazeOverdrive_Spezifikation.md)
- [Vollständige Spezifikation (PDF)](docs/MazeOverdrive_Spezifikation.pdf)
- [Kompakte KI-Spezifikation (Token-optimiert)](docs/SPEC_AI.md)
- [Build Notes & Modul-Fortschritt](BUILD_STATUS.md)

## 1-Klick-Installation & Start unter Windows (`Install.bat` / `start.bat`)
Auf einem Rechner **ohne Node.js** (und ohne Python — MazeOverdrive benötigt **kein Python**, nur Node.js inkl. npm):
1. **`Install.bat`** doppelklicken:
   - Erkennt vorhandenes Node.js (`>= 20`) oder lädt **portables Node.js LTS** (SHA-256-verifiziert, **ohne Admin-Rechte**) lokal in `.node\` herunter
   - Führt `npm install` automatisch aus und prüft `vite` & `three`
   - Fragt am Ende, ob das Spiel direkt gestartet werden soll
2. Danach einfach **`start.bat`** im Projektordner doppelklicken:
   - Nutzt automatisch `.node\` oder eine vorhandene Node.js-Installation (mit klarer Meldung, falls etwas fehlt)
   - Installiert automatisch fehlende/veraltete Bibliotheken (`npm install`)
   - Sucht automatisch einen **freien lokalen Port** (falls `5173` belegt ist, wird automatisch der nächste freie Port ab `5174` gewählt)
   - Startet den Server und **öffnet den Browser automatisch**

## Schnellstart (Terminal / macOS / Linux)
```bash
npm start        # Prüft Pakete, sucht freien Port & startet inkl. Browser
npm install
npm run dev      # Direkter Vite-Dev-Server
npm run build    # Produktions-Build nach dist/
npm test         # Unit-Tests (Node Test Runner)
```

## Status
**Phase 4.1 (P4.1) abgeschlossen** — 3D-Etagen (`E1–E3`), Leitern, Falllöcher, Schalter-Podeste mit 6-stufigen Treppen, gecachter 3D-BFS-Pfad-Kompass, Multi-Floor-Minimap/`Tab`-Umschalter, Etagen-Audiodämpfung und stärkerer roter Treffer-Flash sind implementiert, getestet und verifiziert. Nächster Schritt: **P4.2 (Fallen, Magnete, Schlamm/Pfeile, Zeit-Items & Phasenschild)** und **P4.3 (Railgun, Drohnen, Schulter-Slots & XP-/Skill-Menü)** (siehe `BUILD_STATUS.md`).
