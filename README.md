# MazeOverdrive

Modularer 3D-Voxel-Labyrinth-Shooter im Browser (**Vite + Three.js + Web Audio API + IndexedDB**).

## Dokumentation & Planung
- [Vollständige Spezifikation (Markdown)](docs/MazeOverdrive_Spezifikation.md)
- [Vollständige Spezifikation (PDF)](docs/MazeOverdrive_Spezifikation.pdf)
- [Kompakte KI-Spezifikation (Token-optimiert)](docs/SPEC_AI.md)
- [Build Notes & Modul-Fortschritt](BUILD_STATUS.md)

## 1-Klick-Start unter Windows (`start.bat`)
Einfach **`start.bat`** im Projektordner doppelklicken:
- Prüft automatisch, ob **Node.js & npm** installiert sind (mit klarer Meldung, falls etwas fehlt)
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
**Phase 2 (P2) abgeschlossen** — `start.bat` Auto-Launcher, datengetriebenes Waffensystem (`Laserkeule`, `Pistole`, `MG`, `Laser`, `Railgun`-Definition), Wand-HP/Zerstörung mit Rissen & Trümmern sowie `3×` Stahlbeton-Querschläger inkl. gestrichelter Reflexions-Vorschau sind implementiert und verifiziert. Nächster Schritt: **Phase 3 (Bots, Spawner, Stereo-Audio & 8-Kerne-Core-Loop)** (siehe `BUILD_STATUS.md`).
