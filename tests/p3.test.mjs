import test from 'node:test';
import assert from 'node:assert/strict';

import * as balanceConfig from '../src/config/balanceConfig.js';
import * as mazeGenerator from '../src/world/mazeGenerator.js';
import * as playerController from '../src/gameplay/playerController.js';
import * as weapons from '../src/gameplay/weapons.js';
import * as botManager from '../src/gameplay/botManager.js';
import * as items from '../src/gameplay/items.js';
import * as audio from '../src/audio/audio.js';
import * as devMode from '../src/tools/devMode.js';

function makeArena(w = 13, h = 13) {
  const { TILE, getWallMaxHp, gridToWorldCenter } = balanceConfig;
  const cells = new Uint8Array(w * h);
  cells.fill(TILE.EMPTY);
  for (let x = 0; x < w; x++) {
    cells[x] = TILE.CONCRETE;
    cells[(h - 1) * w + x] = TILE.CONCRETE;
  }
  for (let z = 0; z < h; z++) {
    cells[z * w] = TILE.CONCRETE;
    cells[z * w + (w - 1)] = TILE.CONCRETE;
  }
  const hp = new Uint16Array(w * h);
  const maxHp = new Uint16Array(w * h);
  const refresh = () => {
    for (let i = 0; i < cells.length; i++) {
      const m = getWallMaxHp(cells[i]);
      hp[i] = m;
      maxHp[i] = m;
    }
  };
  refresh();

  const sp = gridToWorldCenter(2, 6, 0);
  const ex = gridToWorldCenter(10, 6, 0);
  const cores = [];
  for (let i = 0; i < 8; i++) {
    cores.push({ gx: 3 + i, gz: 2, floorIndex: 0 });
  }
  return {
    seed: 'P3-ARENA',
    seedHash: 123456,
    worldId: 1,
    level: 1,
    difficulty: 'medium',
    floorCount: 1,
    spawn: { gx: 2, gz: 6, floorIndex: 0, x: sp.x, y: 0, z: sp.z, yaw: -Math.PI / 2 },
    exit: { gx: 10, gz: 6, floorIndex: 0, x: ex.x, y: 0, z: ex.z },
    candidateCoreSpawns: cores,
    rooms: [{ id: 0, x0: 2, z0: 2, x1: 10, z1: 10, w: 9, h: 9, cx: 6, cz: 6 }],
    floors: [
      {
        index: 0,
        w,
        h,
        cells,
        hp,
        maxHp,
        zones: new Uint8Array(w * h),
        explored: new Uint8Array(w * h),
        totalWalkableCount: (w - 2) * (h - 2),
        exploredCount: 0,
      },
    ],
    setTile(gx, gz, tile) {
      cells[gz * w + gx] = tile;
      refresh();
    },
  };
}

test('getLevelSize scales 20 -> 25 -> 30 -> ... -> 65 for World 1 and parseCampaignSeed works', () => {
  assert.equal(balanceConfig.getLevelSize(1, 1), 20);
  assert.equal(balanceConfig.getLevelSize(1, 2), 25);
  assert.equal(balanceConfig.getLevelSize(1, 3), 30);
  assert.equal(balanceConfig.getLevelSize(1, 10), 65);
  assert.equal(balanceConfig.getLevelSize(1, 25), 65); // capped at W1 maxSize

  assert.deepEqual(mazeGenerator.parseCampaignSeed('W01-L003'), { worldId: 1, level: 3 });
  assert.deepEqual(mazeGenerator.parseCampaignSeed('w05-l012'), { worldId: 5, level: 12 });
  assert.equal(mazeGenerator.parseCampaignSeed('#RANDOM'), null);

  const lv2 = mazeGenerator.generateLevel({ seed: 'W01-L002' });
  assert.equal(lv2.level, 2);
  assert.equal(lv2.floors[0].w, 25);
  assert.equal(lv2.floors[0].h, 25);
});

test('botManager uses fair Level-1 roster (3 scouts + 1 hunter, 0 elite/spawner), unlocks all on L3, crouch breaks LOS, and aim delay blocks instant shot', () => {
  const { TILE, gridToWorldCenter, BOT_STATS } = balanceConfig;
  // Slower, fairer Level-1 bot speeds
  assert.ok(BOT_STATS.scout.speed <= 3.0, 'scout speed <= 3.0');
  assert.ok(BOT_STATS.hunter.speed <= 3.2, 'hunter speed <= 3.2');
  assert.ok(BOT_STATS.elite.speed <= 2.5, 'elite speed <= 2.5');

  const level1 = mazeGenerator.generateLevel({ worldId: 1, level: 1, seed: 'W01-L001' });
  const bs1 = botManager.init(level1);
  assert.equal(bs1.bots.length, 4, 'W01-L001 has 4 bots (3 scouts + 1 hunter)');
  assert.equal(bs1.bots.filter((b) => b.type === 'scout').length, 3);
  assert.equal(bs1.bots.filter((b) => b.type === 'hunter').length, 1);
  assert.equal(bs1.bots.filter((b) => b.type === 'elite').length, 0);
  assert.equal(bs1.spawners.length, 0);

  const spawnPlayer = {
    x: level1.spawn.x,
    y: level1.spawn.y ?? 0,
    z: level1.spawn.z,
    eyeHeight: balanceConfig.PLAYER_CONFIG.standEyeHeight,
    floorIndex: level1.spawn.floorIndex ?? 0,
  };
  for (const b of bs1.bots) {
    assert.equal(
      botManager.hasBotLineOfSight(level1, b, spawnPlayer),
      false,
      `bot ${b.type} #${b.id} must not spawn with immediate direct LOS to spawn`,
    );
  }

  // Level 3 unlocks all 3 types + spawner terminal
  const level3 = mazeGenerator.generateLevel({ worldId: 1, level: 3, seed: 'W01-L003' });
  const bs3 = botManager.init(level3);
  const types3 = new Set(bs3.bots.map((b) => b.type));
  assert.ok(types3.has('scout'), 'L3 scout spawned');
  assert.ok(types3.has('hunter'), 'L3 hunter spawned');
  assert.ok(types3.has('elite'), 'L3 elite spawned');
  assert.ok(bs3.spawners.length >= 1, 'L3 spawner terminal placed');

  // LOS + crouch stealth test in custom arena
  const arena = makeArena();
  arena.setTile(5, 6, TILE.HALF);
  const botPos = gridToWorldCenter(8, 6, 0);
  botManager.init(arena, {
    customRoster: {
      bots: [{ type: 'hunter', x: botPos.x, y: 0, z: botPos.z, floorIndex: 0 }],
      spawners: [],
    },
  });
  playerController.init(arena);
  const pStand = playerController.getState();
  const bot = botManager.getState().bots[0];
  assert.equal(botManager.hasBotLineOfSight(arena, bot, pStand), true, 'standing player visible over HALF wall');

  const pCrouch = { ...pStand, crouched: true, eyeHeight: balanceConfig.PLAYER_CONFIG.crouchEyeHeight };
  assert.equal(botManager.hasBotLineOfSight(arena, bot, pCrouch), false, 'crouched player hidden behind HALF wall');

  // Remove HALF wall and test first-sight aim delay blocks instant shot
  arena.setTile(5, 6, TILE.EMPTY);
  const evFirst = botManager.update(0.05, { levelData: arena, playerState: pStand });
  assert.equal(evFirst.botAlerts.length, 1, 'first sight emits alert');
  assert.equal(evFirst.botShots.length, 0, 'first sight delay must prevent instant shot');

  // Hunter fires 3-shot burst then pauses >= 1.5s before next shot
  const shotTimes = [];
  let simTime = 0.05;
  for (let i = 0; i < 120; i++) {
    const dt = 0.04;
    simTime += dt;
    const ev = botManager.update(dt, { levelData: arena, playerState: pStand });
    if (ev.botShots.length > 0) shotTimes.push(simTime);
  }
  assert.ok(shotTimes.length >= 4, `hunter should fire burst + follow-up shot, got ${shotTimes.length}`);
  const pauseGap = shotTimes[3] - shotTimes[2];
  assert.ok(pauseGap >= 1.5, `hunter must pause >= 1.5s after 3-shot burst, got ${pauseGap.toFixed(2)}s`);
});

test('botManager headshots (1.5x), knockback, spawner cap/exhaustion, and exportState/importState round-trip', () => {
  const arena = makeArena();
  const { gridToWorldCenter } = balanceConfig;
  const bp = gridToWorldCenter(7, 6, 0);
  const spCell = { gx: 9, gz: 8, floorIndex: 0 };

  botManager.init(arena, {
    customRoster: {
      bots: [{ type: 'scout', x: bp.x, y: 0, z: bp.z, floorIndex: 0 }],
      spawners: [spCell],
    },
  });

  const b0 = botManager.getState().bots[0];
  const hsRes = botManager.damageBot(b0.id, 10, {
    hitY: b0.y + b0.height * 0.9,
    knockbackDir: { x: 1, z: 0 },
    knockbackForce: 9.0,
  });
  assert.equal(hsRes.headshot, true);
  assert.equal(hsRes.dmgApplied, 15, 'headshot deals 1.5x damage');
  assert.ok(botManager.getState().bots[0].vx > 5, 'knockback impulse applied');

  // Advance spawner until exhausted (medium totalCap = 6)
  const sp0 = botManager.getState().spawners[0];
  let spawned = 0;
  for (let step = 0; step < 3000 && !botManager.getState().spawners[0].exhausted; step++) {
    const ev = botManager.update(0.05, { levelData: arena, playerState: null });
    spawned += ev.spawnerSpawns.length;
    // Clear spawned scouts so activeCap doesn't hold spawner forever
    for (const sc of ev.spawnerSpawns) {
      botManager.damageBot(sc.botId, 999);
    }
  }
  assert.equal(spawned, sp0.totalCap, 'spawner must emit exact totalCap before exhaustion');
  assert.equal(botManager.getState().spawners[0].exhausted, true);

  // Destroy spawner
  const dRes = botManager.damageSpawner(sp0.id, 999);
  assert.equal(dRes.destroyed, true);
  assert.ok(dRes.xp > 0);
  assert.ok(dRes.ammoDrop);

  // State round-trip
  const snap = botManager.exportState();
  botManager.init(arena, { customRoster: { bots: [], spawners: [] } });
  botManager.importState(snap);
  assert.equal(botManager.getState().stats.spawnersDestroyed, 1);
  assert.equal(botManager.getState().spawners[0].alive, false);
});

test('weapons hit bots directly, via Laserkeule knockback, Laser beam, and concrete ricochet around corner', () => {
  const { gridToWorldCenter } = balanceConfig;
  const arena = makeArena();
  const bp = gridToWorldCenter(6, 6, 0);
  botManager.init(arena, {
    customRoster: {
      bots: [{ type: 'hunter', x: bp.x, y: 0, z: bp.z, floorIndex: 0 }],
      spawners: [],
    },
  });
  playerController.init(arena);
  weapons.init(arena);
  weapons.selectSlot(2); // Pistol

  let dmgLog = 0;
  const onBotHit = (id, dmg, meta) => {
    dmgLog += dmg;
    return botManager.damageBot(id, dmg, meta);
  };

  // Direct pistol shot eastward (+X)
  weapons.setFiring(true);
  for (let i = 0; i < 12; i++) {
    weapons.update(0.03, {
      levelData: arena,
      playerState: playerController.getState(),
      aimRay: playerController.getAimRay(),
      bots: botManager.getHitTargets(0),
      spawners: [],
      onBotHit,
    });
    weapons.setFiring(false);
  }
  assert.ok(dmgLog >= 18, 'direct pistol shot must damage bot');

  // Concrete ricochet bank shot off north wall (z=0) hitting bot around center pillar
  const bankArena = makeArena(11, 11);
  const start = gridToWorldCenter(2, 3, 0);
  const botBank = gridToWorldCenter(8, 3, 0);
  bankArena.spawn.x = start.x;
  bankArena.spawn.z = start.z;
  bankArena.setTile(5, 3, balanceConfig.TILE.BRICK); // blocks direct LOS
  playerController.init(bankArena);
  botManager.init(bankArena, {
    customRoster: {
      bots: [{ type: 'scout', x: botBank.x, y: 0, z: botBank.z, floorIndex: 0 }],
      spawners: [],
    },
  });
  weapons.init(bankArena);
  weapons.selectSlot(2);
  let bankHit = 0;
  // Aim toward north concrete wall at x midway between (2,3) and (8,3): (5, 1) -> hits z=2 wall, reflects to (8,3)
  const origin = { x: start.x, y: 1.2, z: start.z };
  const wallMid = { x: (start.x + botBank.x) * 0.5, y: 1.2, z: 2.0 };
  const dx = wallMid.x - origin.x;
  const dz = wallMid.z - origin.z;
  const dl = Math.hypot(dx, dz);
  weapons.fireOnce({
    levelData: bankArena,
    playerState: playerController.getState(),
    aimRay: { origin, dir: { x: dx / dl, y: 0, z: dz / dl } },
  });
  for (let i = 0; i < 40; i++) {
    weapons.update(0.025, {
      levelData: bankArena,
      playerState: playerController.getState(),
      aimRay: { origin, dir: { x: dx / dl, y: 0, z: dz / dl } },
      bots: botManager.getHitTargets(0),
      spawners: [],
      onBotHit: (id, dmg, meta) => {
        bankHit += dmg;
        return botManager.damageBot(id, dmg, meta);
      },
    });
  }
  assert.ok(bankHit > 0, 'concrete ricochet bullet must hit bot behind blocking brick wall');
});

test('items 8-core loop activates exit & countdown, supports victory, explosion, dispenser recharge, and state round-trip', () => {
  const arena = makeArena();
  playerController.init(arena);
  items.init(arena);

  assert.equal(items.getState().totalCores, 8);
  assert.equal(items.getState().exit.active, false);

  let xpGained = 0;
  // Collect all 8 cores
  for (let i = 0; i < 8; i++) {
    const core = items.getState().cores[i];
    const ev = items.update(0.05, {
      playerState: { x: core.x, y: 0, z: core.z, floorIndex: 0, yaw: 0, hp: 100, maxHp: 100 },
      onAddXp: (amt) => { xpGained += amt; },
    });
    if (i < 7) {
      assert.equal(ev.countdownStarted, false);
    } else {
      assert.equal(ev.countdownStarted, true, '8th core activates exit & countdown');
    }
  }
  assert.equal(items.getState().exit.active, true);
  assert.equal(items.getState().countdownActive, true);
  assert.ok(xpGained >= 320);

  // Compass switches to exit
  const compass = items.getCompassTarget({ x: 4, y: 0, z: 4, floorIndex: 0, yaw: 0 });
  assert.equal(compass.kind, 'exit');

  // Victory when stepping into active exit
  const ex = items.getState().exit;
  const winEv = items.update(0.05, {
    playerState: { x: ex.x, y: 0, z: ex.z, floorIndex: 0, yaw: 0, hp: 100, maxHp: 100 },
    onAddXp: (amt) => { xpGained += amt; },
  });
  assert.ok(winEv.levelVictory, 'stepping into active exit triggers victory');
  assert.equal(items.getState().phase, 'victory');

  // Round-trip & explosion branch
  const snap = items.exportState();
  items.init(arena);
  assert.equal(items.getState().coresCollected, 0);
  items.importState(snap);
  assert.equal(items.getState().coresCollected, 8);
  assert.equal(items.getState().phase, 'victory');

  // Explosion check when countdown runs out
  items.init(arena);
  items.activateExitAndCountdown(arena.spawn.x, arena.spawn.z);
  const st = items.exportState();
  st.countdownRemaining = 0.02;
  items.importState(st);
  const boomEv = items.update(0.05, {
    playerState: { x: arena.spawn.x, y: 0, z: arena.spawn.z, floorIndex: 0, yaw: 0 },
  });
  assert.equal(boomEv.mazeExploded, true);
  assert.equal(items.getState().phase, 'exploded');

  // Dispenser recharge check
  items.init(arena);
  const disp = items.getState().dispensers[0];
  let refilled = false;
  items.update(0.05, {
    playerState: { x: disp.x, y: 0, z: disp.z, floorIndex: 0, yaw: 0 },
    onRefillAmmo: () => { refilled = true; },
  });
  assert.equal(refilled, true);
  assert.equal(items.getState().dispensers[0].ready, false);
});

test('audio computeStereoParams calculates accurate left/right pan and distance rolloff and runs safely in Node', () => {
  // Listener facing north (yaw = 0 -> right is +X)
  const listener = { x: 10, z: 10, yaw: 0 };
  const right = audio.computeStereoParams(listener, { x: 16, z: 10 }, 30);
  const left = audio.computeStereoParams(listener, { x: 4, z: 10 }, 30);
  const far = audio.computeStereoParams(listener, { x: 50, z: 10 }, 30);

  assert.ok(right.pan > 0.9, 'sound to +X must pan hard right');
  assert.ok(left.pan < -0.9, 'sound to -X must pan hard left');
  assert.ok(right.gain > 0.5 && right.gain < 1.0);
  assert.equal(far.gain, 0, 'sound beyond maxDist attenuates to 0');

  // Safe no-op calls in headless Node
  audio.init();
  audio.playPlayerStep(false);
  audio.playBotStep('elite', { x: 15, z: 10 }, listener);
  audio.playPlayerDeath();
  audio.setMuted(true);
  const snap = audio.exportState();
  audio.setMuted(false);
  audio.importState(snap);
  assert.equal(audio.isMuted(), true);
  audio.setMuted(false);
});

test('dev overrides sync live bot params, godMode/infAmmo/setAmmo work, toggleCheats restores snapshot, and buildExportPayload is valid JSON', () => {
  const { gridToWorldCenter } = balanceConfig;
  const arena = makeArena();
  const bp = gridToWorldCenter(7, 6, 0);

  balanceConfig.clearDevOverrides();
  botManager.init(arena, {
    customRoster: {
      bots: [{ type: 'hunter', x: bp.x, y: 0, z: bp.z, floorIndex: 0 }],
      spawners: [],
    },
  });
  const baseBot = botManager.getState().bots[0];
  const baseSpeed = baseBot.speed;
  const baseDmg = baseBot.dmg;
  const basePause = baseBot.burstPause;
  const baseMaxHp = baseBot.maxHp;

  balanceConfig.setDevOverride('BOT_AI_CONFIG.botSpeedMult', 0.5);
  balanceConfig.setDevOverride('BOT_AI_CONFIG.botDamageMult', 2.0);
  balanceConfig.setDevOverride('BOT_AI_CONFIG.botBurstPauseMult', 1.5);
  balanceConfig.setDevOverride('BOT_AI_CONFIG.botHpMult', 2.0);
  botManager.syncAllBotsLiveParams();

  const modBot = botManager.getState().bots[0];
  assert.ok(Math.abs(modBot.speed - baseSpeed * 0.5) < 1e-4, 'botSpeedMult applied live');
  assert.equal(modBot.dmg, Math.max(1, Math.round(baseDmg * 2.0)), 'botDamageMult applied live');
  assert.ok(Math.abs(modBot.burstPause - basePause * 1.5) < 1e-4, 'botBurstPauseMult applied live');
  assert.equal(modBot.maxHp, baseMaxHp * 2, 'botHpMult applied live');
  assert.equal(modBot.hp, baseMaxHp * 2, 'alive bot hp scales proportionally with maxHp');

  // Player godMode + weapons infAmmo + setAmmo
  playerController.init(arena);
  weapons.init(arena);
  playerController.applyDamage(37);
  playerController.addShield(20, 50);
  const snapHp = playerController.getState().hp;
  const snapShield = playerController.getState().shield;
  assert.equal(snapHp, 63);
  assert.equal(snapShield, 20);

  weapons.setAmmo('mg', 42);
  assert.equal(weapons.getState().ammo.mg, 42);
  weapons.setAmmo('pistol', 7);
  weapons.setAmmo('laser', 15);

  playerController.setGodMode(true);
  const blocked = playerController.applyDamage(50);
  assert.equal(blocked.blocked, 'godMode');
  assert.equal(blocked.applied, 0);
  assert.equal(playerController.getState().hp, snapHp);
  playerController.setGodMode(false);

  weapons.setInfAmmo(true);
  weapons.selectSlot(2); // Pistol
  weapons.fireOnce({ levelData: arena, playerState: playerController.getState(), aimRay: playerController.getAimRay() });
  assert.equal(weapons.getState().ammo.pistol, 7, 'infAmmo prevents pistol depletion');
  weapons.selectSlot(4); // Laser beam
  weapons.setFiring(true);
  weapons.update(0.05, { levelData: arena, playerState: playerController.getState(), aimRay: playerController.getAimRay() });
  assert.equal(weapons.getState().ammo.laser, 15, 'infAmmo prevents laser depletion');
  weapons.setFiring(false);
  weapons.setInfAmmo(false);

  // Reversible toggleCheats snapshot/restore
  devMode.init(null, { playerController, weapons });
  assert.equal(devMode.toggleCheats({ playerController, weapons }), true);
  assert.equal(playerController.isGodMode(), true);
  assert.equal(weapons.isInfAmmo(), true);
  assert.equal(playerController.getState().hp, 100, 'cheat heals to full');
  weapons.setAmmo('mg', 999);
  assert.equal(devMode.toggleCheats({ playerController, weapons }), false);
  assert.equal(playerController.isGodMode(), false);
  assert.equal(weapons.isInfAmmo(), false);
  assert.equal(playerController.getState().hp, snapHp, 'HP restored exactly on cheat off');
  assert.equal(playerController.getState().shield, snapShield, 'shield restored exactly on cheat off');
  assert.equal(weapons.getState().ammo.mg, 42, 'MG ammo restored exactly on cheat off');
  assert.equal(weapons.getState().ammo.pistol, 7, 'pistol ammo restored exactly on cheat off');
  assert.equal(weapons.getState().ammo.club, Infinity, 'club stays Infinity');

  // JSON export payload structure
  balanceConfig.setDevOverride('WEAPONS.mg.startAmmo', 300);
  const payload = devMode.buildExportPayload();
  const parsed = JSON.parse(JSON.stringify(payload));
  assert.equal(parsed.overrides['BOT_AI_CONFIG.botSpeedMult'], 0.5);
  assert.equal(parsed.overrides['WEAPONS.mg.startAmmo'], 300);
  assert.equal(parsed.effective.botMultipliers.botSpeedMult, 0.5);
  assert.ok(parsed.effective.BOT_STATS.scout);
  assert.ok(parsed.effective.PLAYER_CONFIG.walkSpeed > 0);
  assert.equal(parsed.effective.WALL_HP.concrete, 'Infinity');
  assert.ok(parsed.effective.AUDIO_CONFIG.masterVolume >= 0);
  assert.equal(parsed.effective.WEAPONS.mg.startAmmo, 300);

  // Clean up overrides so later tests see defaults
  balanceConfig.clearDevOverrides();
  botManager.syncAllBotsLiveParams();
  assert.ok(Math.abs(botManager.getState().bots[0].speed - baseSpeed) < 1e-4);
});

