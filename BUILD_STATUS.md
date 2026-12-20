# MazeOverdrive — Build Notes & Modul-Fortschritt

Dieses Dokument protokolliert den aktuellen Entwicklungs- und Teststatus pro Modul/Etappe.  
**Regel:** Nach jeder Bau-Etappe wird hier vermerkt, welche Dateien erstellt/geändert wurden, ob der Build (`npm run build`) sauber durchläuft und welche Punkte im Browser verifiziert wurden.

---

## Phasen-Übersicht

| Phase | Umfang | Module | Status | Build-Check | Getestet |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **P0** | Spezifikation, Repo & Architektur-Setup | `docs/*`, `BUILD_STATUS.md`, `README.md` | `[x] Fertig` | – | `[x]` |
| **P1** | Grundgerüst, Seed-Generator, Chunked Renderer & Steuerung | `balanceConfig.js`, `mazeGenerator.js`, `worldRenderer.js`, `playerController.js`, `minimap.js` | `[x] Fertig` | `[x]` | `[x]` |
| **P2** | Datengetriebene Waffen, Wand-HP/Zerstörung & Querschläger | `weaponsRegistry.js`, `weapons.js`, `start.bat`, `scripts/start-dev.mjs` | `[x] Fertig` | `[x]` | `[x]` |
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

### Phase 2 — `start.bat` Auto-Launcher, Waffen, Wandzerstörung & 3× Ricochet
- **Erledigt (neue/aktualisierte Dateien):**
  - `start.bat` (Windows-CRLF, prüft Node.js & npm, auto-installiert fehlende Bibliotheken, startet `scripts\start-dev.mjs`) & `scripts/start-dev.mjs` (`findFreePort()` prüft IPv4/IPv6, `needsInstall()`/`ensureDependencies()`, startet Vite & öffnet automatisch den Browser; `npm start`)
  - `src/config/balanceConfig.js` (erweitert um `WEAPONS_CONFIG` inkl. Pool-Größen, `crateAmmoRefill`, `hitFlashDuration`)
  - `src/config/weaponsRegistry.js` (datengetriebene Waffen: `club`, `pistol`, `mg`, `laser`, `railgun` + `DEV_OVERRIDES` Live-Zugriff)
  - `src/world/mazeGenerator.js` (`getCellHp()`, `damageCell()` mit Unzerstörbarkeits-Schutz für Stahlbeton/Außenwände & Kiste nur mit Laserkeule)
  - `src/gameplay/playerController.js` (`LMB` Feuern vs. `RMB`-Ziehen, `1–4`/Mausrad Waffenwahl, `applyDamage()`, `resetHp()`, `getAimRay()`, `lastHitTimer`)
  - `src/gameplay/weapons.js` (reines JS: 3D-Voxel-DDA-Raycast, `3×` Beton-Ricochet + Vorschau-Solver, Zylinder-Eigentreffer-Check ab Abpraller #1, Laserkeule-Kistenbruch mit Munitions-Refill, Tracer-Substepping, kontinuierlicher Laser-Strahl, `exportState()`/`importState()`)
  - `src/world/worldRenderer.js` (3 prozedurale Riss-Overlay-Texturen, 1-Draw-Call-Partikelpool für Trümmer/Funken, Tracer-InstancedMesh, Cyan-Laserstrahl + Trefferkugel, gestrichelte Ricochet-Vorschau mit `computeLineDistances()` & Eigengefahr-Rotfärbung, 4 First-Person-Voxel-Viewmodels inkl. Rückstoß, Keulenschwung & Mündungsfeuer)
  - `index.html`, `src/styles/main.css`, `src/main.js` (Waffenleiste `[1]–[4]`, HP-Balken, rote Treffer-Vignette, Ziel-Info am Fadenkreuz, Toast-Hinweise, Zerstört-/Abpraller-Telemetrie)
  - `tests/p2.test.mjs` (Unit-Tests für `findFreePort()`, CRLF-`start.bat`, `weaponsRegistry`, Voxel-Raycast/Halbwand, `3×` Beton-Ricochet, Wand-HP/Zerstörung, Kistenregel, Eigentreffer & State-Roundtrips)
- **Unit-Tests (`npm test`):** `13/13` bestanden (`7` P1 + `6` P2).
- **Build-Check (`npm run build`):** Erfolgreich ohne Fehler (`dist/` in ~2,1 s erstellt).
- **Browser-Verifikation (`node scripts/start-dev.mjs --no-open --port 5173`, `1280×712`):**
  - `0` Konsolenfehler, `0` JS-/Page-Runtime-Fehler (kein Favicon-404 mehr).
  - Waffenwechsel per `1–4` (`Laserkeule` `∞`, `Pistole` `48`, `MG` `150`, `Laser` `150`) und Voxel-Viewmodels verifiziert.
  - Schießen mit Pistole (`48 → 44`), MG (`150 → 148`, `Panzer-Basalt` `150/150 → 128/150 HP`), Laser (`150 → 145`, Cyan-Laserstrahl sichtbar, `Panzer-Basalt` → `103/150 HP` inkl. Riss-Overlay).
  - Performance-Telemetrie: `40–44` Draw Calls, `12/16` sichtbare Chunks (`~3 FPS` im Headless-Software-WebGL, auf realer GPU unkritisch).
- **Offen:** Start von **Phase 3** (`botManager.js`, `audio.js`, `ui.js`, 8 Reaktorkerne, Kompass & Flucht-Countdown) nach Freigabe.

