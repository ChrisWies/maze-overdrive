# MazeOverdrive — Compact AI Spec v2.0 (Token-Optimized)

**Stack:** Vite + Vanilla ES Modules + Three.js + Web Audio API + IndexedDB. Win setup: `Install.bat` (portable Node.js LTS in `.node/`, no Python/admin) + `start.bat`.  
**Perf Target:** 60 FPS on Intel i7 iGPU (`standard` preset) via `16x16` chunked `InstancedMesh`, plus scalable `low`/`standard`/`high`/`ultra` graphics presets for gaming PCs.

## 1. Module Architecture & Contracts
Each module exposes `init()`, `update(dt, ctx)`, `exportState()`, `importState(s)` and reads `balanceConfig.js` live. Never hardcode balance numbers outside `src/config/`. Isolated changes touch only 1-3 modules.

1. `src/config/balanceConfig.js`: `WORLDS[1..10]`, `DIFFICULTY` (incl. spawner rate/mix/cap), `UNLOCK_SCHEDULE`, `FLOOR_COLORS` (`E1`:steel-blue, `E2`:sand-ochre, `E3`:slate-violet), `WALL_HP` (incl. `WINDOW`), `VERTICAL_CONFIG`, `BOT_STATS`, `SPAWNER_CONFIG` (`minSpawnersPerFloor>=2`, `minSpawnerDist>=10`, `botTypeMix`, `infiniteUntilDestroyed`), `GRAPHICS_PRESETS` (`low|standard|high|ultra`), `TIME_ITEMS`, `DEV_OVERRIDES`.
2. `src/config/weaponsRegistry.js`: Weapon defs `{id, name, slot, dmg, wallDmg, fireRate, ammoCost, maxAmmo, bounces, piercing, spread, tracerColor, unlockLv}` (`club`, `pistol`, `mg`, `laser`, `railgun`).
3. `src/world/mazeGenerator.js`: `generateLevel({worldId, level, difficulty, seed, floors?, customMap?})`.
   - Deterministic `mulberry32`; `20x20` (+5/lv) -> `90x90`; shared backing grid + per-floor `activeBounds` (`E1-E3`).
   - Vertical links: `ladder` (safe), `hole` (fall dmg), `switchStairs` (pedestal `E`/shot -> 6-tread static stair), `keyDoor`, `teleporter` (pair id+color).
   - Special walls & decor: `TILE.WINDOW` (sill+lintel+breakable glass), deterministic seed placement for wall decals (cables/vents/signs/posters/pipes) & ceiling/wall lamps.
   - Zones & hazards: `mud` (0.5x), `arrow` (+1.8x/-0.6x), `flickerFog`, `ice`, `acid`, `alarm`, `chargePad`, `timingLaser`, `gate`, `mine`, `panzerBasalt` secrets + 5 relic tiers.
4. `src/world/worldRenderer.js`:
   - `16x16` chunks/floor w/ cutout floor/ceiling planes (`hasFloorOpening`/`hasCeilingOpening`), adjacent-floor culling (`24m`), pooled `entitySolidPool`/`entityGlowPool`.
   - Graphics presets (`localStorage`): `low`/`standard` (`MeshLambertMaterial`, `128px`, no shadows); `high` (`MeshStandardMaterial` PBR procedural normal/roughness, `256px`+anisotropy, `75m` cull, pooled dynamic `PointLight`s); `ultra` (`512px` PBR, `PCFSoftShadowMap`, subtle Bloom, `pixelRatio<=2`, `95m`).
   - Atmosphere: 1 texture-atlas + 1 `InstancedMesh` for all wall decals (+1 draw call); flickering lamps in glow pool (+2-4 pooled `PointLight`s on `high`/`ultra`); `TILE.WINDOW` instanced sill/lintel + glass panes (shatter spawns 18-26 flat cyan/white glass shards via existing 1-draw-call debris pool).
   - Tactical top-down drone camera (`V`/cheat): elevates camera `14-18m` above player, hides active floor `ceilingMesh`es, renders player marker, keeps `WASD` movement active.
5. `src/gameplay/playerController.js`:
   - PointerLock FPS (`WASD`, `Space`, `C`/`Ctrl`, `E` interact), ladder climb (`KLETTERT`), fall-hole drop, 6-tread stair up/down, stronger hit flash (`0.52s`, `lastHitStrength`), cylinder entity collision.
   - Cheat flags: `godMode`, `noclip` (disables interior wall collision, keeps outer perimeter clamped, `Space`/`C` vertical floor glide).
   - Progression/gadgets: magnet cluster pull, shields (`weak`, `strong`, `phase3s`), boots (`spring`, `antiMud`, `turbo`, `magnet`), `backpack` (2x ammo + `F`/`G` slots), `5` skill trees, `globalSpeedScale>=1.0`, `3` retries.
6. `src/gameplay/weapons.js`:
   - Voxel DDA raycast, tracers, 3x concrete ricochet + preview + self-hit (`bounces>=1`), pedestal activation before walls, `TILE.WINDOW` glass shatter (1st hit breaks glass, leaves half-height sill), left-shoulder `autoTurret`.
7. `src/gameplay/botManager.js`:
   - 3 box-built types (`scout`, `hunter` 3-round burst, `elite` shield+warnLaser), <30% sparks, no hoarding, `0.6-0.9s` aim delay, rank yield + `0.8s` stuck-timer, avoids fall holes, LOS sees through `TILE.WINDOW` (shatters glass on shot).
   - Spawners (v2.0): HP 120, `minSpawnersPerFloor` (default `2` for lv>=2, slider `0-6`), `minSpawnerDist>=10` cells from other spawners & player spawn, configurable `spawnInterval` (difficulty + `F2`), mixed bot production (`easy` 85/15, `medium` 65/35, `hard` 50/40/10 scout/hunter/elite), optional `infiniteUntilDestroyed`, live API: `forceSpawnWave()`, `addSpawnerOffCurrentFloor(count)`.
8. `src/gameplay/items.js`:
   - `8` Reactor Cores distributed across `E1-E3`, exit on top floor, countdown `+10s`/floor diff, cached 3D-BFS path compass (`getCompassTarget()`, `invalidateCompassCache()`, avoids hole pits), `2` drones (`scoutDrone`, `cornerDrone`), `3` time items (`slow`/`stop`/`speedup`), `2` player mines (`prox`/`c4`), ammo dispensers.
   - Crate physical drops (`CRATE_LOOT_CONFIG`, `balanceConfig.js`/`F2`): breaking `TILE.CRATE` w/ club pops visible 3D pickup on floor (100% default, `70-100%` tunable). Seeded weighted draw: ammo `45%` (`x2` if `<25%` ammo), medkit `25%` (`x2` if `<35%` HP), shield `15%` (`x1.5` if `0` shield), relic/special `15%`. Rarity tier: common `65%`, rare `25%`, epic `8%` (+1%/world), legendary `2%` (up to ~6% late worlds), scaled by difficulty `ammoBuffer`.
9. `src/audio/audio.js`:
   - Procedural Web Audio Bunker-Reverb (`ConvolverNode` + `DynamicsCompressorNode` + `StereoPannerNode`, `0.45x` cross-floor muffling) + zero-config MP3/OGG/WAV drop-in (`public/sounds/`, auto-scanned by `vite.config.js`).
   - Audio v2.0: auto-trim leading silence (`abs>0.02`), `manifest.json` per-key `{file, start, duration, volume, loop}`, MG rapid-fire voice cap (max 4, fade oldest), fallback chain (`specific -> generic -> procedural synth` for every key).
   - Dynamic threat-level music (`threatLevel` `0.0..1.0` from nearby/same-quadrant bots `<=16m` on same floor, `HUNT`/LOS count, low HP, escape countdown): smoothly escalates ambient -> industrial bass/perc -> combat pulse/arp (3s smooth decay), supports MP3 crossfade `ambient_music` <-> `combat_music`.
   - 40 sound keys: weapons (`club`, `pistol`, `mg`, `laser`, `railgun`, `ricochet`, `weapon_switch`, `empty_click`), world (`brick_hit`, `brick_break`, `crate_break`, `window_break`, `switch_activate`, `stair_move`, `door_open`, `teleporter`), movement (`step_player`, `step_scout`, `step_hunter`, `step_elite`, `jump`, `ladder_step`, `fall_land`), bots (`bot_alert`, `bot_hit`, `bot_destroy`, `spawner_spawn`, `spawner_destroy`), pickups (`pickup_core`, `pickup_item`, `pickup_medkit`, `pickup_ammo`, `pickup_shield`, `pickup_dispenser`, `pickup_relic`), flow/alarm (`level_start`, `all_cores_collected`, `escape_alarm`, `countdown_tick`, `level_end`/`victory`, `player_hit`, `shield_hit`, `player_death`, `ambient_music`, `combat_music`).
10. `src/ui/minimap.js` & `src/ui/ui.js`:
    - HUD, 8-seg core ring, 3D compass w/ floor arrow, FoW minimap w/ explored-only dotted cyan path breadcrumbs & vertical link icons, color-coded `E1-E3` tabs + clickable `Tab` overview floor switchers (releases PointerLock on open), graphics preset & difficulty selectors, stats screen, highscores.
11. `src/storage/saveManager.js`: `IndexedDB` mid-level save/resume, custom maps, highscores.
12. `src/tools/devMode.js`:
    - `F2` left sidebar (sliders + numeric ammo inputs + spawner interval/mix/count + live bot monitor + JSON export).
    - Cheats: `Ctrl+Alt+C` reversible (`god`, `infAmmo`, `maxSkills`), `Ctrl+Alt+X` / button instant level exit (victory), `noclip` toggle, tactical top-down toggle (`V`), buttons `forceSpawnWave()` & `addSpawnerOffCurrentFloor()`.
13. `src/tools/editor.js`: Hybrid 2D grid + 3D orbit + 3D walkthrough placement (walls/windows/lasers/mines/switches) + `.maze.json` import/export.

## 2. Incremental Build Phases (Check `BUILD_STATUS.md` First)
- **P1–P3.2 [DONE]:** Scaffold, `20x20` (+5/lv), weapons+ricochet, 3 bots+spawners, stereo bunker audio+MP3 loader, 8-core loop, `F2` devMode, `Install.bat`+`start.bat`.
- **P4.1 [DONE]:** 3D floors (`E1-E3`), ladders, fall holes, switch-stairs, 3D-BFS path compass, multi-floor minimap/`Tab` switchers, cross-floor audio, stronger red hit flash.
- **P4.1b (Next, S-M):** Spawner v2.0 (rate, scout/hunter/elite mix, `>=2`/floor, `minSpawnerDist`, live wave & off-floor add buttons) + Cheat upgrades (instant exit, `noclip`, tactical top-down `V`) + Physical crate loot drops (`CRATE_LOOT_CONFIG`) + Audio v2.0 (auto-trim, `manifest.json` clips, MG voice cap, 40 sound trigger keys w/ procedural fallbacks + dynamic threat-level music & `ambient_music`/`combat_music` crossfade).
- **P4.1c (M):** Graphics presets (`low`/`standard`/`high`/`ultra` PBR/lights/shadows/bloom) + wall decal atlas (`1` InstancedMesh), flickering lamps, `TILE.WINDOW` (w/ 18-26 glass shard particles + `window_break` SFX).
- **P4.2 (M-L):** Hazards (timing lasers, gates, mines), magnet clusters, floor zones (mud/arrows/ice/acid/alarm/chargePad), 3 time items, `phase3s` shield.
- **P4.3 (M-L):** Railgun, 2 drones, shoulder slots, backpack, boots, relics, XP & 5 skill trees.
- **P5 (L):** `IndexedDB` save/resume, 10 worlds, stats/highscores, hybrid 2D/3D editor (`.maze.json`).
