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
| **P3** | 3 Bot-Typen, Spawner-Zentralen, Stereo-Audio & Core-Loop | `botManager.js`, `items.js`, `audio.js`, `ui.js`, `20×20 (+5/Level)` | `[x] Fertig` | `[x]` | `[x]` |
| **P3.2** | Live Dev-Mode (`F2`), Cheats (`Strg+Alt+C`) & JSON-Export | `devMode.js`, `balanceConfig.js`, Live-Sync-Hooks | `[x] Fertig` | `[x]` | `[x]` |
| **P4** | 3D-Etagen, Fallen, Magnete, Drohnen, Zeit-Items, Schulter-Slots | `mazeGenerator.js`, `worldRenderer.js`, `playerController.js`, `items.js`, `weapons.js`, `minimap.js`, `ui.js` | `[~] P4.1 Fertig (P4.2/P4.3 offen)` | `[x]` | `[x]` |
| **P5** | IndexedDB Save/Resume, Statistik, 10 Welten & Hybrid-Editor | `saveManager.js`, `editor.js` (`devMode.js` in P3.2) | `[ ] Offen` | `[ ]` | `[ ]` |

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

### Phase 3 — `20×20` (+5/Level), Bots, Bot-Zentralen, Stereo-Audio & Core-Loop
- **Erledigt (neue/aktualisierte Dateien):**
  - `src/config/balanceConfig.js` (Startgröße `20×20`, `sizeStep: 5`, angepasste `WORLDS[1..10]`, `getLevelSize()`, erweiterte `BOT_STATS`, `BOT_AI_CONFIG`, `SPAWNER_CONFIG`, `CORE_LOOP_CONFIG`, `AUDIO_CONFIG`)
  - `src/world/mazeGenerator.js` (`parseCampaignSeed()`, skaliertes Hallen-/Cluster-/Vault-Setup ab `20×20`, garantierte 8 `candidateCoreSpawns` + `exit`-Ausgangsportal inkl. Serialisierung)
  - `src/gameplay/playerController.js` (`heal()`, `addShield()`, `addXp()`, `triggerScreenShake()`, `setDead()`, `consumeStepEvent()`, Richtungs-Trefferwinkel, Todes-Kipp-Animation, statische & dynamische Entity-Kollision mit Wand-Re-Clamp)
  - `src/gameplay/items.js` (reines JS: 8 Reaktorkerne, Pickups Medikits/Munition/Schild, Munitions-Dispenser mit Recharge, dynamische Drops, Ausgangsportal, Flucht-Countdown, Kompass-Ziel & Item-Tracker-Ping)
  - `src/gameplay/botManager.js` (reines JS: Scout/Hunter/Elite, zerstörbare Bot-Zentralen mit aktivem & Gesamt-Limit, LOS mit Duck-Deckung hinter Halbwand, Erstkontakt-Verzögerung + Warn-Laser, Headshots `1,5×` & Knockback, gedrosseltes BFS, 1-Block-Springen, Anti-Stau-Rang-Vorfahrt & `0,8s`-Stuck-Timer, kein Horten, Bot-Projektile inkl. Time-Stop-Treffer, akustische Radar-Pings)
  - `src/gameplay/weapons.js` (Treffererkennung gegen Bots & Bot-Zentralen für Nahkampf, Projektile inkl. Beton-Querschläger & Laser-Strahl, Ziel-Anzeige am Fadenkreuz)
  - `src/audio/audio.js` (prozedurales Stereo-Web-Audio mit `StereoPannerNode`, `computeStereoParams()`, 4 Schritt-Profile, Waffen/Ricochet/Ziegel/Spawn/Pickup/Alarm/Herzschlag/Tod/Sieg, dynamische Synth-Musik, Item-Tracker-Ping)
  - `src/world/worldRenderer.js` (ultra-gebatchte `InstancedMesh`-Pools mit nur `5` zusätzlichen Draw Calls für alle Bots, Waffen, Schild-Kuppeln, Warn-Laser, Spawner, 8 Kerne, Pickups, Dispenser & Ausgangsportal + vereintes Spieler-/Bot-Tracer-Batching)
  - `src/ui/minimap.js` (Kern-Suchkreise/Diamanten, Ausgangs-Beacon mit Rand-Clamping, Spawner-Marker, akustische Bot-Pings im Nebel, Item-Blips im Tracker-Radius)
  - `src/ui/ui.js`, `index.html`, `src/styles/main.css`, `src/main.js` (Top-Center-Mission-HUD mit 8-Segmente-SVG-Ring & Kompass, Flucht-Countdown-Banner, Schild-Balken, Tracker-LED, richtungsabhängige Treffer-Ränder, Herzschlag-Puls, Schwierigkeitsgrad, Mute `[N]`, 3 Level-Wiederholungen, Game-Over- & Victory-Modal)
  - `tests/p1.test.mjs` (angepasst auf `20×20` bis `65×65` für `W01-L001..L020` inkl. 8 Kerne & Ausgang) & `tests/p3.test.mjs` (Tests für `getLevelSize`, Bot-LOS/Ducken, Aim-Delay, Headshots/Knockback, Spawner-Erschöpfung, Querschläger-Treffer auf Bots, 8-Kern-Loop/Sieg/Explosion/Dispenser & Stereo-Audio)
- **Unit-Tests (`npm test`):** `19/19` bestanden (`7` P1 + `6` P2 + `6` P3).
- **Build-Check (`npm run build`):** Erfolgreich ohne Fehler (`dist/` in ~3,1 s erstellt, 17 Module).
- **Browser-Verifikation (`node scripts/start-dev.mjs --no-open --port 5173`, `1280×712`):**
  - `0` Konsolenfehler, `0` JS-/Page-Runtime-Fehler.
  - `W01-L001`: `20×20`, `4/4` Chunks, `21–22` Draw Calls, `Bots / Zentr.: 6 / 1`, 8-Segmente-Ring (`0/8`), Kompass (`KERN · 12 m`), Schild-Balken, Tracker-LED, Elite-Bot mit Schild-Kuppel & Laser-Kristall, Scout-Bot und Schall-Pings im FoW-Radar sichtbar.
  - Kampf & Game-Over verifiziert: MG beschädigte `Panzer-Basalt` (`150 → 128 HP`), Bots trafen Spieler (`100 → 84 → 15 → 0 HP`), Game-Over-Modal (`MISSION GESCHEITERT`) erschien; `Level neu starten (3/3)` startete `W01-L001` mit `Versuche: 2/3` neu.
  - Seed `W01-L002` über Menü geladen: `25×25`, `Bots / Zentr.: 6 / 1`, `Draw Calls: 26` (`4/4` Chunks); Gesamtkarte (`Tab`) zeigte erkundeten Bereich, 8 Kern-Suchkreise und Legende.
  - *Hinweis:* `webview_browser` erlaubt kein `page.evaluate`/`window.*`, daher wurde der vollständige 8-Kern-Sieg-/Explosions-Loop über `tests/p3.test.mjs` verifiziert und die `25×25`-Stufe über das UI getestet.

### Phase 3.1 — Bot-Balancing & Hybrid Bunker-Hall Sound-Engine
- **Erledigt (neue/aktualisierte Dateien):**
  - `src/config/balanceConfig.js` (langsameres Tempo: Scout `2,6`, Hunter `2,9`, Elite `2,15`; langsamere ausweichbare Geschosse `20–28 m/s`; geringere Feuerraten + Hunter-`3er-Salve` mit `1,85s`-Pause; geringerer Schaden; `AUDIO_CONFIG`: `masterVolume: 0.82`, `sfxVolume: 1.0`, `reverbMix: 0.34`, `maxHearingDist: 34`)
  - `src/gameplay/botManager.js` (`burstCount`/`burstPause`/`burstRemaining` inkl. Reset bei neuem LOS; sanfter Level-1-Start: `3 Scouts + 1 Hunter`, `0` Elite/Zentrale; Level 2 bringt erste Zentrale, Level 3+ Elite)
  - `src/audio/audio.js` (Komplett-Umbau weg von einfachen Einzel-Oszillatoren: prozeduraler `ConvolverNode` Bunker-Hall `0,65s`, `DynamicsCompressorNode`-Mastering, Soft-Clip-Sättigung `WaveShaperNode`, Pink/Brown/White-Noise-Layering, ±6%-Tonhöhenvariation, deutlich lautere Stereo-Schritte für Spieler/Scout/Hunter/Elite, warme gefilterte Ambient-Drohnen/Industrial-Pulse statt Piep-Musik + Null-Konfig-MP3/OGG-Sample-Loader)
  - `vite.config.js` (`soundManifestPlugin()` scannt `public/sounds/*.{mp3,ogg,wav}` automatisch und injiziert `window.__MAZE_SOUND_FILES__` — keine Startup-`fetch`-Fehler `403/404` mehr)
  - `public/sounds/manifest.json` & `public/sounds/README.md` (Anleitung für optionales Drag-&-Drop eigener CC0-Samples)
  - `tests/p3.test.mjs` (erweitert um Level-1-Roster `4/0`, Level-3-Full-Roster inkl. Elite/Spawner, Tempo-Caps & Hunter-3er-Salven-Pause `>= 1,5s`)
- **Unit-Tests (`npm test`):** `19/19` bestanden.
- **Build-Check (`npm run build`):** Erfolgreich (`dist/index.html` enthält `window.__MAZE_SOUND_FILES__ = {};`, `dist/sounds/` kopiert).
- **Browser-Smoke-Check (`http://127.0.0.1:5173/`):** `0` Konsolenfehler, `0` 403/404, `0` Page-Fehler; `W01-L001`, `20×20`, `Bots / Zentr.: 4 / 0`, `Draw Calls: 20`, `HP: 100 / 100`, `Pistole: 48 → 47`.
- **Offen:** Start von **Phase 4** (3D-Etagen `E1–E3`, Fallen, Magnete, Drohnen, Zeit-Items, Railgun, Schulter-Slots, XP & Skills) nach Freigabe.

### Phase 3.2 — Live Dev-Mode (`F2`), Cheats (`Strg+Alt+C`) & JSON-Export
- **Erledigt (neue/aktualisierte Dateien):**
  - `src/config/balanceConfig.js` (Live-Bot-Multiplikatoren in `BOT_AI_CONFIG`: `botHpMult`, `botSpeedMult`, `botDamageMult`, `botFireRateMult`, `botBurstPauseMult`, `botProjectileSpeedMult`, `botAimDelayMult`, `botSpreadMult` + `setDevOverride()`, `deleteDevOverride()`, `clearDevOverrides()`, `getDevOverrides()`)
  - `src/gameplay/botManager.js` (`base*`-Werte in `makeBotEntity()`, `syncBotLiveParams()`, `syncAllBotsLiveParams()`, Live-Sync zu Beginn von `update()`)
  - `src/gameplay/playerController.js` (`godMode`, `setGodMode()`, `isGodMode()`, Schadensblock in `applyDamage()`, `KeyC`-Guard für `Strg+Alt+C`)
  - `src/gameplay/weapons.js` (`infAmmo`, `setInfAmmo()`, `isInfAmmo()`, `setAmmo()`, überspringt Munitionsverbrauch bei Projektil- & Laser-Waffen)
  - `src/audio/audio.js` (`refreshLiveAudioParams()` für `masterGain`, `sfxWetGain`, `musicGain`)
  - `src/tools/devMode.js` (linke Live-Seitenleiste `#dev-panel`, `DEV_CONTROLS`-Regler für Bots/Spieler/Waffen/Wände/Countdown/Audio, numerische Munitionsfelder, reversibler Cheat-Modus mit HP-/Schild-/Munitions-Snapshot, Schnellaktionen, Live-Bot-Status-Monitor, `buildExportPayload()` & JSON-Export)
  - `index.html`, `src/styles/main.css`, `src/main.js` (Button `Dev-Regler (F2)` im Menü, Capture-Listener für `F2` & `Strg+Alt+C` inkl. `e.key`-Fallback, Input-/Pointer-Lock-Sperre bei offenem Panel, `window.__MAZE_OVERDRIVE__` v`0.3.2-p3`)
  - `tests/p3.test.mjs` (Unit-Test für Live-Bot-Overrides, `godMode`, `infAmmo`, `setAmmo`, reversibles `toggleCheats()` & gültigen JSON-Export)
- **Unit-Tests (`npm test`):** `20/20` bestanden.
- **Build-Check (`npm run build`):** Erfolgreich (`dist/` fehlerfrei gebaut, `vite v6.4.6`).
- **Browser-Verifikation (`http://127.0.0.1:5173/`):**
  - `0` Konsolenfehler, `0` ungefangene Page-Fehler.
  - `#dev-panel` öffnet über `#btn-devmode-menu` (`F2` wird im Headless-Webview abgefangen; im regulären Desktop-Browser über Capture-Listener `e.code`/`e.key` aktiv), zeigt alle Live-Regler, numerischen Munitionsfelder, Cheat-Checkboxen, Schnellaktionen & `#dev-bot-monitor` (`#1 SCOUT · PATROL · 35/35 · LOS:nein` … `#4 HUNTER · SEEK_ITEM · 75/75 · LOS:nein` vollständig lesbar).
  - Numerisches MG-Munitionsfeld auf `300` gesetzt → Waffenleiste `#ammo-mg` sofort auf `300` aktualisiert.
  - `Werte als JSON kopieren` (`#btn-dev-export-json`) erzeugt gültiges JSON mit `"WEAPONS.mg.startAmmo": 300` und `effective`-Block (`BOT_STATS`, `WALL_HP`, `AUDIO_CONFIG`, `WEAPONS`, `PLAYER_CONFIG`, `CORE_LOOP_CONFIG`).
- **Offen:** Basisparameter aus dem exportierten JSON übernehmen (sobald getestet), danach Start von **Phase 4**.

### Phase 4.1 — 3D-Etagen (`E1–E3`), Leitern, Falllöcher, Schalter-Podeste, Pfad-Kompass & stärkerer roter Treffer-Flash
- **Erledigt (neue/aktualisierte Dateien):**
  - `src/config/balanceConfig.js` (`VERTICAL_CONFIG` inkl. Leiter-/Fallloch-/Schalter-/Treppen-Parametern, `getFloorCount()`, `MAZE_GEN_CONFIG`-Etagen-Parameter, `MINIMAP_CONFIG`-Farben für Leitern/Falllöcher/Schalter/Pfad-Kompass, `WEAPONS_CONFIG.hitFlashDuration: 0.52`)
  - `src/world/mazeGenerator.js` (Multi-Floor-Generation `E1–E3` mit identischem Backing-Grid + `activeBounds`, Leitern, Falllöchern, Schalter-Treppen inkl. unterem/oberem Podest, BFS-Erreichbarkeit auf allen Etagen, Kernverteilung `[8]`/`[4,4]`/`[3,3,2]`, Ausgang auf oberster Etage, `getActiveStairSurfaceY()`, `activateSwitchStair()`, `findNearbySwitchStair()`, `isHoleCell()`, `hasFloorOpening()`, `hasCeilingOpening()`, `update(dt)`-Animation & Serialisierung)
  - `src/world/worldRenderer.js` (`createCutoutPlaneGeometry()` für Boden-/Deckendurchbrüche, Culling auf Nachbaretagen innerhalb `24m`, vergrößerte `entitySolidPool`/`entityGlowPool` (`460`/`320`), 3D-Rendering für Leitern, Falllöcher, Schalter-Podeste, Luken und 6 animierte Treppenstufen)
  - `src/gameplay/playerController.js` (Leiter-Klettern `E1 ↔ E2 ↔ E3` ohne Schaden mit `KLETTERT`-Status, Fallloch-Absturz mit `consumeFallEvent()`, Begehbarkeit aktiver 6-Stufen-Schaltertreppen hoch & runter, `KeyE`-Interaktion, stärkeres `applyDamage()` mit `lastHitStrength` & stärkerem Screen-Shake)
  - `src/gameplay/items.js` (Multi-Floor-Spawns für Kerne/Dispenser/Pickups, `+10s`/Etagendifferenz im Flucht-Countdown, gecachter 3D-BFS-Pfad-Kompass `getCompassTarget()` inkl. `invalidateCompassCache()`)
  - `src/gameplay/weapons.js` (Schalter-Podest-Treffererkennung vor Wänden für Keule, Laser, Projektile & Querschläger; `events.switchesActivated` & Zielvorschau `kind: 'switch'`)
  - `src/gameplay/botManager.js` (Bots meiden Falllöcher & Spawn-Verteilung über `E1–E3` ab 2 Etagen; Level-1-Roster unverändert `3 Scouts + 1 Hunter`, `0` Elite/Zentrale)
  - `src/audio/audio.js` (`0,45×`-Dämpfung über Etagen hinweg in `computeStereoParams()`, `playLadderStep()`, `playSwitchActivate()`, `playFallLand()`)
  - `src/ui/minimap.js` (erkundete Cyan-Pfadkrümel, Leiter-/Fallloch-/Schalter-Symbole, farbcodierte `E1`–`E3`-Tabs in `#floor-tabs` & anklickbare `#overview-floor-tabs`-Umschalter mit eigenem `overviewFloorIdx`)
  - `src/ui/ui.js`, `src/styles/main.css`, `index.html` (`E1/3`-Anzeige, `KLETTERT`-Status, stärkeres rotes Treffer-Vignette/Edge-Flash mit nichtlinearer Kurve, Schalter-Zielhinweis, Etagen-Übergangspfeil im Kompass, `P4.1`-Labels/Legende)
  - `src/tools/devMode.js` (Regler für `VERTICAL_CONFIG.ladderClimbSpeed` & `VERTICAL_CONFIG.holeFallDamage`, Button `Level 3 (E1–E3)`)
  - `src/main.js` (`handleInteractSwitch`, `handleSwitchActivateByShot`, `mazeGenerator.update(dt)`, `consumeFallEvent()`, `invalidateCompassCache()` bei Wandzerstörung, Pointer-Lock-Freigabe & Input-Reset beim Öffnen von `#overview-modal`, `window.__MAZE_OVERDRIVE__` v`0.4.1-p4.1`)
  - `tests/p1.test.mjs` (Exit-Check auf `data.floors[data.exit.floorIndex ?? 0]` angepasst) & `tests/p4_1.test.mjs` (7 neue Unit-Tests für `getFloorCount()`, Multi-Floor-Erreichbarkeit, Leiter, Fallloch, Schalter-Treppe hoch/runter, 3D-BFS-Pfad-Kompass, Hit-Flash & Etagen-Audio)
- **Behobene Fehler bei Review/Tests:**
  - `src/gameplay/items.js`: `nextTransition` im BFS-Pfad-Scan wurde bisher bei `i >= 3` abgebrochen; jetzt läuft der Scan bis zum ersten Etagenwechsel (`wpLocked` entkoppelt Waypoint-Sperre). Zusätzlich Schutz gegen horizontales Routing über Falllöcher (`!holeSet.has(cur)`).
  - `src/gameplay/playerController.js`: `supportY` bei aktiver Schalter-Treppe korrigiert, damit absteigende Spieler nicht zurück auf `tY` schnappen.
  - `src/main.js`: `onToggleOverview()` ruft beim Öffnen von `#overview-modal` jetzt `playerController.clearInputs()` und `playerController.exitLock()` auf, damit Mausklicks auf `E2`/`E3`/`Schließen (Tab)` nicht vom aktiven Pointer Lock abgefangen werden.
- **Unit-Tests (`npm test`):** `27/27` bestanden (`7` P1 + `6` P2 + `7` P3/P3.2 + `7` P4.1).
- **Build-Check (`npm run build`):** Erfolgreich ohne Fehler (`vite v6.4.6`, `18` Module, `dist/index.html` `12,70 kB`, `dist/assets/index-_4rAJYFB.css` `17,85 kB`, `dist/assets/index-CxGNhSCK.js` `693,89 kB` in `3,96 s`).
- **Browser-Verifikation (`http://127.0.0.1:5173`, `1280×720`):**
  - `0` Konsolenfehler, `0` JS-/Page-Runtime-Fehler (*Hinweis:* Netzwerk-Subressourcen-Mitschnitt war im Browser-Prüfwerkzeug nicht verfügbar; Hauptdokument lud fehlerfrei).
  - `W01-L001`: `P4.1`-Badge, `20×20`, `E1`, `20` Draw Calls, `4/4` Chunks.
  - `W01-L003`: `30×30`, `E1/3`, `44–48` Draw Calls (`< 70`), `8/12` Chunks, `E1/E2/E3`-Tabs, Pfad-Kompass (`KERN · 74 m`), starker roter Treffer-Flash und gepunktete Cyan-Pfadkrümel sichtbar.
  - `Tab`-Übersichtskarte nach Pointer-Lock-Fix verifiziert: Klick auf `E2` und `E3` schaltet `#overview-floor-label` & `is-active` sauber um (`E3`: `0% erkundet`), `Schließen (Tab)` schließt das Modal fehlerfrei.
- **Offen:** **P4.2** (Fallen, Magnete, Schlamm/Pfeile, Zeit-Items & Phasenschild) und **P4.3** (Railgun, Drohnen, Schulter-Slots & XP-/Skill-Menü).

