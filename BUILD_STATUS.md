# MazeOverdrive — Build Notes & Modul-Fortschritt

Dieses Dokument protokolliert den aktuellen Entwicklungs- und Teststatus pro Modul/Etappe.  
**Regel:** Nach jeder Bau-Etappe wird hier vermerkt, welche Dateien erstellt/geändert wurden, ob der Build (`npm run build`) sauber durchläuft und welche Punkte im Browser verifiziert wurden.

---

## Phasen-Übersicht

| Phase | Umfang | Module | Status | Build-Check | Getestet |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **P0** | Spezifikation, Repo & Architektur-Setup | `docs/*`, `BUILD_STATUS.md`, `README.md` | `[x] Fertig` | – | `[x]` |
| **P1** | Grundgerüst, Seed-Generator, Chunked Renderer & Steuerung | `balanceConfig.js`, `mazeGenerator.js`, `worldRenderer.js`, `playerController.js` | `[ ] Offen` | `[ ]` | `[ ]` |
| **P2** | Datengetriebene Waffen, Wand-HP/Zerstörung & Querschläger | `weaponsRegistry.js`, `weapons.js` | `[ ] Offen` | `[ ]` | `[ ]` |
| **P3** | 3 Bot-Typen, Spawner-Zentralen, Stereo-Audio & Core-Loop | `botManager.js`, `audio.js`, `ui.js` | `[ ] Offen` | `[ ]` | `[ ]` |
| **P4** | 3D-Etagen, Fallen, Magnete, Drohnen, Zeit-Items, Schulter-Slots | `mazeGenerator.js`, `items.js`, `playerController.js` | `[ ] Offen` | `[ ]` | `[ ]` |
| **P5** | IndexedDB Save/Resume, Statistik, 10 Welten, Dev-Mode & Hybrid-Editor | `saveManager.js`, `devMode.js`, `editor.js` | `[ ] Offen` | `[ ]` | `[ ]` |

---

## Modul-Abnahmeprotokoll (Detail-Notizen)

### Phase 0 — Spezifikation & Repo
- **Erledigt:**
  - `docs/MazeOverdrive_Spezifikation.md` & `docs/MazeOverdrive_Spezifikation.pdf` (vollständige Menschen-Spezifikation)
  - `docs/SPEC_AI.md` (token-optimierte KI-Spezifikation)
  - `BUILD_STATUS.md` (dieser Fortschritts-Tracker)
- **Offen:** Start von Phase 1 nach Freigabe.

*(Weitere Einträge werden ab Phase 1 fortlaufend ergänzt.)*
