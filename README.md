# MazeOverdrive

Modularer 3D-Voxel-Labyrinth-Shooter im Browser (**Vite + Three.js + Web Audio API + IndexedDB**).

## Dokumentation & Planung
- [Vollständige Spezifikation (Markdown)](docs/MazeOverdrive_Spezifikation.md)
- [Vollständige Spezifikation (PDF)](docs/MazeOverdrive_Spezifikation.pdf)
- [Kompakte KI-Spezifikation (Token-optimiert)](docs/SPEC_AI.md)
- [Build Notes & Modul-Fortschritt](BUILD_STATUS.md)

## Schnellstart
```bash
npm install
npm run dev      # Lokaler Entwicklungsserver
npm run build    # Produktions-Build nach dist/
npm test         # Unit-Tests (Node Test Runner)
```

## Status
**Phase 1 (P1) abgeschlossen** — Grundgerüst, Seed-Generator (`50×50`), `16×16`-Chunked `InstancedMesh`-Renderer, FPS-Steuerung und Fog-of-War-Minimap sind implementiert und verifiziert. Nächster Schritt: **Phase 2 (Waffen, Wandzerstörung & Querschläger)** (siehe `BUILD_STATUS.md`).
