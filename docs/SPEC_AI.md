# MazeOverdrive — Compact AI Spec (Token-Optimized)

**Stack:** Vite + Vanilla ES Modules + Three.js + Web Audio API + IndexedDB.  
**Perf Target:** 60 FPS on Intel i7 + Integrated GPU via `16x16` chunked `InstancedMesh` (1 mesh/material/chunk, hide far chunks via fog/floor).

## 1. Module Architecture & Contracts
Each module exposes `init()`, `update(dt, ctx)`, `exportState()`, `importState(s)` and reads `balanceConfig.js` live. Never hardcode balance numbers outside `src/config/`.

1. `src/config/balanceConfig.js`: `WORLDS[1..10]`, `DIFFICULTY`, `UNLOCK_SCHEDULE`, `FLOOR_COLORS` (`E1`:steel-blue, `E2`:sand-ochre, `E3`:slate-violet), `WALL_HP`, `BOT_STATS`, `TIME_ITEMS`, `DEV_OVERRIDES`.
2. `src/config/weaponsRegistry.js`: Array of weapon defs `{id, name, slot, dmg, wallDmg, fireRate, ammoCost, maxAmmo, bounces, piercing, spread, tracerColor, unlockLv}`.
   - Built-ins: `club` (Laserkeule: melee, knockback, breaks crates), `pistol` (wallDmg:0, bounces:3), `mg` (auto, wallDmg:med, bounces:3), `laser` (beam, wallDmg:high, bounces:0), `railgun` (pierce:4, breaks soft walls, unlockLv:8).
3. `src/world/mazeGenerator.js`: `generateLevel({worldId, level, difficulty, customMap?})`.
   - Deterministic `mulberry32(seed)` (`W{world}-L{level}`).
   - Size: starts `20x20` (+5/level) -> `90x90`; per-floor active bounds `{w,h,ox,oy}`.
   - Mix: `1`-wide corridors, `2-3`-wide main lanes, `4x4..10x10` halls w/ pillars & half-walls (`h=1.2`).
   - Vertical links: `ladder` (safe), `hole` (fall dmg), `switch+stairs` (static 1-3 block steps on `E`/shot), `keyDoor`, `teleporter` (pair id+color, `floors>=3`).
   - Zones: `mud` (0.5x), `arrow` (`dir`, +1.8x/-0.6x), `flickerFog`, `ice`, `acid`, `alarm` (silent when crouched), `chargePad`.
   - Hazards: `timingLaser` (on/off or crouchable height), `gate` (timed/static, softlock-checked), `mine` (red, 0.4s beep, radial falloff).
   - Secrets: `panzerBasalt` clusters hiding permanent skill upgrades + `5` bonus relic tiers (`bronze:25`, `silver:60`, `gold:120`, `purple:250`, `cyan:500`).
4. `src/world/worldRenderer.js`:
   - `16x16` chunks per floor; `InstancedMesh` per wall material (`concrete`:unbreakable/3x-bounce, `soft`:25hp, `brick`:60hp, `basalt`:150hp, `magnet`:80hp, `half`:40hp, `crate`:30hp).
   - Damage feedback: instance color darken + crack overlay + debris particles.
   - Dynamic camera `FogExp2` + FOV/color shifts (`red` speedup, `blue` slow, `deepBlue` stop).
5. `src/gameplay/playerController.js`:
   - PointerLock FPS (`WASD`, `Space` jump, `C`/`Ctrl` crouch -> lowers eye/hitbox below `half` walls & high lasers).
   - Entity cylinder collision (no walking through bots).
   - Magnet cluster pull (`sum(force/dist)` for nearby `magnet` blocks).
   - Shields (`weak`, `strong`, `phase3s` full immunity+ricochet), Boots (`spring`, `antiMud`, `turbo`, `magnet`), `backpack` (2x ammo cap + 2 manual slots `F`/`G`), `5` skill trees (`attack`, `healing`, `mobility`, `tech`, `radar`).
   - `globalSpeedScale >= 1.0` (scales world+XP+score). `3` level retries; `IndexedDB` mid-level save.
6. `src/gameplay/weapons.js`:
   - Raycast + visible tracer projectiles (`worldTimeScale` affects bot projectiles; frozen bullets still deal contact dmg!).
   - Concrete ricochet (`dir.reflect(normal)`, max 3 bounces, `bounces>=1` enables self-hit) + dashed preview line on concrete aim.
   - Left shoulder `autoTurret` (targets strongest visible bot; skill-upgradable).
7. `src/gameplay/botManager.js`:
   - 3 box-built types (`scout`:1-eye/green, `hunter`:2-eye/orange, `elite`:3-part+shield+warnLaser/red-violet) + visible held weapon + <30% HP sparks.
   - Rules: max 1 held item, pickup ammo only if `<30%`, `0.6-0.9s` first-sight aim delay + stereo charge-beep, simple 1-block jump, rank yield (`elite>hunter>scout`) + `0.8s` stuck-timer + separation force.
   - `spawner` terminals: HP 120, active cap (2-4), total cap (4-10), spawn stereo sound, bonus XP.
8. `src/gameplay/items.js`:
   - `8` Reactor Cores (unlock exit -> countdown + hunt mode), `2` Drones (`scoutDrone` reveals FoW, `cornerDrone` scans bots in radius), `3` Time items (`slow`, `stop`, `speedup`), `2` Player mines (`prox`, `c4` trigger `B`), `1-2` Ammo Dispensers (60-90s).
9. `src/audio/audio.js`:
   - Web Audio API + `StereoPannerNode` for 4 footstep profiles (player, scout, hunter, elite), weapon/ricochet/brick/spawn/death sounds, pitch-shifted dynamic synth music, <25% HP heartbeat, item-tracker proximity ping.
10. `src/ui/ui.js`:
    - HUD (HP, shield, ammo, 8-seg core ring, 3D compass `▲`/`▼`, FoW minimap w/ acoustic bot pings & floor color tabs), `Tab` 3D wireframe map, Stats screen, Highscore (`localStorage`/`IndexedDB`), 3-mode menu.
11. `src/storage/saveManager.js`: `IndexedDB` state persistence (`saveRun`, `loadRun`, `saveCustomMap`, `highscores`).
12. `src/tools/devMode.js`: `F2` left sidebar (sliders + numeric inputs for ammo/HP/dmg/speed/magnets/timers), bot state labels, `Ctrl+Alt+C` reversible cheat toggle (`god`, `infAmmo`, `maxSkills`), JSON export.
13. `src/tools/editor.js`: Hybrid 2D grid (`Shift` line, rect, `1-3` brush, `Ctrl+Z`, `genBase`, `addFloor`, `autoPopulate`) + 3D orbit view + 3D walkthrough raycast placement (lasers/mines/blocks) + `.maze.json` import/export.

## 2. Incremental Build Phases (Compile & Verify Per Phase)
**New-Chat Protocol:** Always read `BUILD_STATUS.md` first to see which phase (`P1..P5`) is next, implement only that phase's modules, run `npm run build`, update `BUILD_STATUS.md`, and push.
- **P1:** Vite scaffold + `balanceConfig` + `mazeGenerator` (2D, `20x20` start `+5`/level, halls/half-walls) + `worldRenderer` (16x16 chunks/InstancedMesh) + `playerController` (move/crouch/jump) + basic FoW minimap.
- **P2:** `weaponsRegistry` + `weapons` (club/pistol/mg/laser, wall HP/destruction, tracers, 3x ricochet + preview).
- **P3:** `botManager` (3 types, anti-stuck, spawners) + `audio` (stereo steps, weapons, music, death) + `ui` (HUD, 8-core loop, compass, countdown).
- **P4:** Multi-floor (`E1-E3` colors, ladders, holes, switch-stairs, doors, teleporters), zones/hazards/magnets, all gadgets/drones/time-items/mines/shoulders/railgun/XP+skills.
- **P5:** `saveManager` (`IndexedDB` mid-level save, 3 retries, stats, highscores, 10 worlds) + `devMode` (`F2` + `Ctrl+Alt+C` cheats) + `editor` (2D/3D + `.maze.json`).
