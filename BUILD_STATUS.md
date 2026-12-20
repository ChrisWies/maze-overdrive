# MazeOverdrive — Build Notes & Modul-Fortschritt

Dieses Dokument protokolliert den aktuellen Entwicklungs- und Teststatus pro Modul/Etappe.  
**Regel:** Nach jeder Bau-Etappe wird hier vermerkt, welche Dateien erstellt/geändert wurden, ob der Build (`npm run build`) sauber durchläuft und welche Punkte im Browser verifiziert wurden.

---

## Phasen-Übersicht

| Phase | Umfang | Module | Status | Build-Check | Getestet |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **P0** | Spezifikation, Repo & Architektur-Setup | `docs/*`, `BUILD_STATUS.md`, `README.md` | `[x] Fertig` | – | `[x]` |
| **P1** | Grundgerüst, Seed-Generator, Chunked Renderer & Steuerung | `balanceConfig.js`, `mazeGenerator.js`, `worldRenderer.js`, `playerController.js`, `minimap.js` | `[x] Fertig` | `[x]` | `[x]` |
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

### Phase 1 — Grundgerüst, Seed-Generator, Chunked Renderer & Steuerung
- **Erledigt (neue/aktualisierte Dateien):**
  - `.gitignore`, `package.json`, `vite.config.js` (Vite 6 + Three.js 0.172, `base: './'`, `target: 'es2022'`)
  - `src/config/balanceConfig.js` (alle Metriken, `TILE`/`FLOOR_COLORS` E1–E3, `WORLDS` 1–10, `DIFFICULTY`, `UNLOCK_SCHEDULE`, `WALL_HP`, `PLAYER_CONFIG`, `MAZE_GEN_CONFIG`, `RENDER_CONFIG`, `MINIMAP_CONFIG`, `BOT_STATS`, `TIME_ITEMS`, `DEV_OVERRIDES` + Lifecycle-Hooks)
  - `src/world/mazeGenerator.js` (reines JS, deterministisches `mulberry32` + FNV-1a-Hash, 50×50 E1, 10–15 Hallen, 2–3-breite Hauptgänge per MST+Loops, 1-breite Schleichgänge mit Dead-End-Braiding, Säulen, halbhohe Deckungen, Kisten, Tresor-Alkoven, Material-Cluster, strikte 100%-BFS-Erreichbarkeit, `exportState()`/`importState()`)
  - `src/world/worldRenderer.js` (`16×16`-Chunking, `InstancedMesh` pro Wandmaterial, prozedurale 128×128 Canvas-Texturen in `sRGB`, `MeshLambertMaterial` ohne Schatten, `computeBoundingSphere()`, Distanz-Culling, Damage-Color-Hook, `FogExp2` & Time-Shift-Hook)
  - `src/gameplay/playerController.js` (reine JS-Physik, 2-Pass-Kreis-vs.-AABB-Kollision mit Wall-Sliding, Ducken `C`/`Strg` unter halbhohe Deckung, Springen inkl. Coyote-Time/Jump-Buffer auf/über halbhohe Deckungen & Kisten, Pointer-Lock mit Drag- & `Q`/`E`-Fallback)
  - `src/ui/minimap.js` (Bresenham-FoW-Raycasting, FOV-Kegel, Bodenfarben-Tab `E1`, umschaltbare Etagen-Gesamtkarte `Tab`/`M`)
  - `index.html` (inkl. Inline-SVG-Favicon), `src/styles/main.css`, `src/main.js` (Telemetrie-HUD, Start-/Pause-Menü, Seed-Wechsel, `window.__MAZE_OVERDRIVE__` Debug-Handle)
  - `tests/p1.test.mjs` (Node-Testsuite für Config, Generator/BFS auf `W01-L001`..`W01-L020`, Controller-Physik & State-Roundtrips)
- **Unit-Tests (`npm test`):** `7/7` bestanden.
- **Build-Check (`npm run build`):** Erfolgreich ohne Fehler (`dist/` erzeugt).
- **Browser-Verifikation (`http://localhost:5173`, `1280×712`):**
  - `0` JS-/Page-Runtime-Fehler (einziger vorheriger 404 für `/favicon.ico` durch Inline-SVG-Favicon behoben).
  - WebGL-Szene, HUD-Telemetrie und FoW-Minimap (`E1`) sichtbar.
  - Seed `W01-L001`: `35` Draw Calls, `12/16` sichtbare Chunks, `3%` erkundet; nach Zufalls-Seed `#9NDCF`: `45` Draw Calls, `11/16` sichtbare Chunks, Spawn sauber zurückgesetzt.
  - Bewegung (`W`/`D`), Ducken (`C` → `GEDUCKT`, Kamera sichtlich tiefer), Springen (`Space` → `SPRUNG`, Kamera sichtlich höher), Gesamtkarte (`Tab`) und Pause-Menü (`ESC`) verifiziert.
  - *Hinweis:* Im Headless-Software-WebGL lag die FPS-Anzeige bei ~2–3 FPS (`316–450 ms/Frame`); auf realer Notebook-GPU (Intel i7 Onboard) sind `35–45` Draw Calls unkritisch für 60 FPS.
- **Offen:** Start von **Phase 2** (`weaponsRegistry.js`, `weapons.js`) nach Freigabe.

