/**
 * MazeOverdrive — Phase 3.2 Live Dev-Mode Sidebar (F2), Reversible Cheats (Strg+Alt+C) & JSON Export
 * Pure-helper-safe: zero top-level DOM access so Node unit tests import toggleCheats / buildExportPayload directly.
 */

import {
  BOT_STATS,
  BOT_AI_CONFIG,
  PLAYER_CONFIG,
  WALL_HP,
  AUDIO_CONFIG,
  CORE_LOOP_CONFIG,
  getBalanceValue,
  setDevOverride,
  clearDevOverrides,
  getDevOverrides,
} from '../config/balanceConfig.js';
import { WEAPONS, getWeaponStat } from '../config/weaponsRegistry.js';
import * as playerController from '../gameplay/playerController.js';
import * as weapons from '../gameplay/weapons.js';

export const DEV_CONTROLS = [
  {
    group: 'Bots (Multiplikatoren & Sensorik)',
    controls: [
      { kind: 'range', path: 'BOT_AI_CONFIG.botSpeedMult', label: 'Tempo', min: 0.2, max: 2.5, step: 0.05, fmt: 'x' },
      { kind: 'range', path: 'BOT_AI_CONFIG.botDamageMult', label: 'Schaden', min: 0.2, max: 2.5, step: 0.05, fmt: 'x' },
      { kind: 'range', path: 'BOT_AI_CONFIG.botFireRateMult', label: 'Schussrate', min: 0.2, max: 2.5, step: 0.05, fmt: 'x' },
      { kind: 'range', path: 'BOT_AI_CONFIG.botBurstPauseMult', label: 'Salvenpause', min: 0.3, max: 3.0, step: 0.1, fmt: 'x' },
      { kind: 'range', path: 'BOT_AI_CONFIG.botProjectileSpeedMult', label: 'Projektiltempo', min: 0.3, max: 2.5, step: 0.05, fmt: 'x' },
      { kind: 'range', path: 'BOT_AI_CONFIG.botAimDelayMult', label: 'Reaktionszeit', min: 0.3, max: 2.5, step: 0.05, fmt: 'x' },
      { kind: 'range', path: 'BOT_AI_CONFIG.botSpreadMult', label: 'Streuung', min: 0.2, max: 2.5, step: 0.05, fmt: 'x' },
      { kind: 'range', path: 'BOT_AI_CONFIG.botHpMult', label: 'Bot-HP', min: 0.3, max: 3.0, step: 0.1, fmt: 'x' },
      { kind: 'range', path: 'BOT_AI_CONFIG.soundPingRadiusCells', label: 'Hör-Ping Radius', min: 2, max: 15, step: 1, fmt: ' Zellen' },
    ],
  },
  {
    group: 'Spieler & Waffen',
    controls: [
      { kind: 'range', path: 'PLAYER_CONFIG.walkSpeed', label: 'Lauftempo', min: 3, max: 14, step: 0.2, fmt: ' m/s' },
      { kind: 'range', path: 'PLAYER_CONFIG.crouchSpeed', label: 'Ducktempo', min: 1.5, max: 8, step: 0.2, fmt: ' m/s' },
      { kind: 'range', path: 'PLAYER_CONFIG.globalSpeedScale', label: 'Spieltempo', min: 1.0, max: 2.5, step: 0.1, fmt: 'x' },
      { kind: 'ammo', weaponId: 'pistol', path: 'WEAPONS.pistol.startAmmo', label: 'Munition Pistole', min: 0, max: 9999, step: 1 },
      { kind: 'ammo', weaponId: 'mg', path: 'WEAPONS.mg.startAmmo', label: 'Munition MG', min: 0, max: 9999, step: 1 },
      { kind: 'ammo', weaponId: 'laser', path: 'WEAPONS.laser.startAmmo', label: 'Munition Laser', min: 0, max: 9999, step: 1 },
      { kind: 'range', path: 'WEAPONS.pistol.dmg', weaponId: 'pistol', statKey: 'dmg', label: 'Pistole Schaden', min: 5, max: 60, step: 1 },
      { kind: 'range', path: 'WEAPONS.mg.dmg', weaponId: 'mg', statKey: 'dmg', label: 'MG Schaden', min: 4, max: 45, step: 1 },
      { kind: 'range', path: 'WEAPONS.mg.wallDmg', weaponId: 'mg', statKey: 'wallDmg', label: 'MG Wand-Schaden', min: 2, max: 40, step: 1 },
      { kind: 'range', path: 'WEAPONS.laser.wallDmg', weaponId: 'laser', statKey: 'wallDmg', label: 'Laser Wand/s', min: 10, max: 150, step: 5 },
    ],
  },
  {
    group: 'Wände & Countdown',
    controls: [
      { kind: 'range', path: 'WALL_HP.soft', label: 'Sandstein-HP', min: 5, max: 100, step: 5 },
      { kind: 'range', path: 'WALL_HP.brick', label: 'Ziegel-HP', min: 15, max: 180, step: 5 },
      { kind: 'range', path: 'WALL_HP.basalt', label: 'Basalt-HP', min: 40, max: 350, step: 10 },
      { kind: 'range', path: 'CORE_LOOP_CONFIG.countdownBaseSeconds', label: 'Countdown Basis', min: 10, max: 90, step: 2, fmt: 's' },
      { kind: 'range', path: 'VERTICAL_CONFIG.ladderClimbSpeed', label: 'Leitertempo', min: 2.0, max: 9.0, step: 0.2, fmt: ' m/s' },
      { kind: 'range', path: 'VERTICAL_CONFIG.holeFallDamage', label: 'Fallloch-Schaden', min: 0, max: 40, step: 2, fmt: ' HP' },
    ],
  },
  {
    group: 'Audio (live)',
    controls: [
      { kind: 'range', path: 'AUDIO_CONFIG.masterVolume', label: 'Master-Lautstärke', min: 0, max: 1, step: 0.02 },
      { kind: 'range', path: 'AUDIO_CONFIG.sfxVolume', label: 'SFX-Lautstärke', min: 0, max: 1.2, step: 0.05 },
      { kind: 'range', path: 'AUDIO_CONFIG.reverbMix', label: 'Bunker-Hall', min: 0, max: 0.85, step: 0.02 },
      { kind: 'range', path: 'AUDIO_CONFIG.musicVolume', label: 'Ambiente / Musik', min: 0, max: 0.6, step: 0.02 },
    ],
  },
];

let panelEl = null;
let callbacks = {};
let open = false;
let cheatsActive = false;
let cheatSnapshot = null;
let monitorTimer = 0;

let inputNodes = new Map();
let valueNodes = new Map();
let chkGodEl = null;
let chkAmmoEl = null;
let cheatBadgeEl = null;
let botListEl = null;
let jsonOutEl = null;
let statusNoteEl = null;

function readControlValue(ctrl) {
  if (ctrl.kind === 'ammo') {
    const wp = callbacks.weapons || weapons;
    const cur = wp.getState?.()?.ammo?.[ctrl.weaponId];
    if (Number.isFinite(cur)) return Math.round(cur);
    return getWeaponStat(ctrl.weaponId, 'startAmmo') ?? 0;
  }
  if (ctrl.weaponId && ctrl.statKey) {
    return getWeaponStat(ctrl.weaponId, ctrl.statKey);
  }
  return getBalanceValue(ctrl.path, undefined);
}

function formatValueBadge(ctrl, val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val);
  const rounded = ctrl.step < 1 ? (ctrl.step < 0.1 ? num.toFixed(2) : num.toFixed(1)) : String(Math.round(num));
  return `${rounded}${ctrl.fmt || ''}`;
}

export function toggleCheats(ctx = {}) {
  const pc = ctx.playerController || callbacks.playerController || playerController;
  const wp = ctx.weapons || callbacks.weapons || weapons;

  if (!cheatsActive) {
    const ps = pc.getState();
    const ws = wp.getState();
    cheatSnapshot = {
      hp: ps.hp,
      maxHp: ps.maxHp,
      shield: ps.shield,
      ammo: { ...ws.ammo },
    };
    cheatsActive = true;
    pc.setGodMode(true);
    wp.setInfAmmo(true);
    pc.heal(ps.maxHp);
  } else {
    cheatsActive = false;
    pc.setGodMode(false);
    wp.setInfAmmo(false);
    if (cheatSnapshot) {
      const curPs = pc.getState();
      pc.importState({
        ...curPs,
        hp: cheatSnapshot.hp,
        maxHp: cheatSnapshot.maxHp,
        shield: cheatSnapshot.shield,
        godMode: false,
        dead: cheatSnapshot.hp <= 0,
      });
      for (const [id, amount] of Object.entries(cheatSnapshot.ammo || {})) {
        if (Number.isFinite(amount)) {
          wp.setAmmo(id, amount);
        }
      }
      cheatSnapshot = null;
    }
  }

  syncCheatUi();
  if (typeof callbacks.onCheatChange === 'function') {
    callbacks.onCheatChange(cheatsActive);
  }
  return cheatsActive;
}

export function isCheatsActive() {
  return cheatsActive;
}

export function buildExportPayload() {
  const botMultipliers = {
    botHpMult: getBalanceValue('BOT_AI_CONFIG.botHpMult', BOT_AI_CONFIG.botHpMult),
    botSpeedMult: getBalanceValue('BOT_AI_CONFIG.botSpeedMult', BOT_AI_CONFIG.botSpeedMult),
    botDamageMult: getBalanceValue('BOT_AI_CONFIG.botDamageMult', BOT_AI_CONFIG.botDamageMult),
    botFireRateMult: getBalanceValue('BOT_AI_CONFIG.botFireRateMult', BOT_AI_CONFIG.botFireRateMult),
    botBurstPauseMult: getBalanceValue('BOT_AI_CONFIG.botBurstPauseMult', BOT_AI_CONFIG.botBurstPauseMult),
    botProjectileSpeedMult: getBalanceValue('BOT_AI_CONFIG.botProjectileSpeedMult', BOT_AI_CONFIG.botProjectileSpeedMult),
    botAimDelayMult: getBalanceValue('BOT_AI_CONFIG.botAimDelayMult', BOT_AI_CONFIG.botAimDelayMult),
    botSpreadMult: getBalanceValue('BOT_AI_CONFIG.botSpreadMult', BOT_AI_CONFIG.botSpreadMult),
    soundPingRadiusCells: getBalanceValue('BOT_AI_CONFIG.soundPingRadiusCells', BOT_AI_CONFIG.soundPingRadiusCells),
  };

  const effectiveBots = {};
  for (const [type, stats] of Object.entries(BOT_STATS)) {
    effectiveBots[type] = {
      ...stats,
      hp: Math.max(1, Math.round(stats.hp * botMultipliers.botHpMult)),
      speed: Number((stats.speed * botMultipliers.botSpeedMult).toFixed(2)),
      dmg: Math.max(1, Math.round(stats.dmg * botMultipliers.botDamageMult)),
      fireRate: Number((stats.fireRate * botMultipliers.botFireRateMult).toFixed(2)),
      burstPause: Number((stats.burstPause * botMultipliers.botBurstPauseMult).toFixed(2)),
      projectileSpeed: Number((stats.projectileSpeed * botMultipliers.botProjectileSpeedMult).toFixed(2)),
      aimDelayMin: Number((stats.aimDelayMin * botMultipliers.botAimDelayMult).toFixed(2)),
      aimDelayMax: Number((stats.aimDelayMax * botMultipliers.botAimDelayMult).toFixed(2)),
      spread: Number((stats.spread * botMultipliers.botSpreadMult).toFixed(3)),
    };
  }

  const effectiveWallHp = {};
  for (const [k, v] of Object.entries(WALL_HP)) {
    const val = getBalanceValue(`WALL_HP.${k}`, v);
    effectiveWallHp[k] = Number.isFinite(val) ? val : 'Infinity';
  }

  const effectiveWeapons = {};
  for (const w of WEAPONS) {
    effectiveWeapons[w.id] = {
      dmg: getWeaponStat(w.id, 'dmg'),
      wallDmg: getWeaponStat(w.id, 'wallDmg'),
      fireRate: getWeaponStat(w.id, 'fireRate'),
      startAmmo: Number.isFinite(getWeaponStat(w.id, 'startAmmo')) ? getWeaponStat(w.id, 'startAmmo') : 'Infinity',
    };
  }

  return {
    overrides: getDevOverrides(),
    effective: {
      botMultipliers,
      BOT_STATS: effectiveBots,
      PLAYER_CONFIG: {
        walkSpeed: getBalanceValue('PLAYER_CONFIG.walkSpeed', PLAYER_CONFIG.walkSpeed),
        crouchSpeed: getBalanceValue('PLAYER_CONFIG.crouchSpeed', PLAYER_CONFIG.crouchSpeed),
        globalSpeedScale: getBalanceValue('PLAYER_CONFIG.globalSpeedScale', PLAYER_CONFIG.globalSpeedScale),
      },
      WALL_HP: effectiveWallHp,
      CORE_LOOP_CONFIG: {
        countdownBaseSeconds: getBalanceValue('CORE_LOOP_CONFIG.countdownBaseSeconds', CORE_LOOP_CONFIG.countdownBaseSeconds),
      },
      AUDIO_CONFIG: {
        masterVolume: getBalanceValue('AUDIO_CONFIG.masterVolume', AUDIO_CONFIG.masterVolume),
        sfxVolume: getBalanceValue('AUDIO_CONFIG.sfxVolume', AUDIO_CONFIG.sfxVolume),
        reverbMix: getBalanceValue('AUDIO_CONFIG.reverbMix', AUDIO_CONFIG.reverbMix),
        musicVolume: getBalanceValue('AUDIO_CONFIG.musicVolume', AUDIO_CONFIG.musicVolume),
      },
      WEAPONS: effectiveWeapons,
    },
  };
}

function syncCheatUi() {
  const pc = callbacks.playerController || playerController;
  const wp = callbacks.weapons || weapons;
  if (chkGodEl) chkGodEl.checked = pc.isGodMode();
  if (chkAmmoEl) chkAmmoEl.checked = wp.isInfAmmo();
  if (cheatBadgeEl) {
    cheatBadgeEl.textContent = cheatsActive ? 'CHEAT AN' : 'AUS';
    cheatBadgeEl.classList.toggle('is-active', cheatsActive);
  }
}

export function syncControls() {
  for (const section of DEV_CONTROLS) {
    for (const ctrl of section.controls) {
      const val = readControlValue(ctrl);
      const input = inputNodes.get(ctrl.path);
      if (input && typeof document !== 'undefined' && document.activeElement !== input) {
        input.value = String(val ?? '');
      }
      const badge = valueNodes.get(ctrl.path);
      if (badge) {
        badge.textContent = formatValueBadge(ctrl, val);
      }
    }
  }
  syncCheatUi();
}

function renderBotMonitor(botsState) {
  if (!botListEl) return;
  const bots = botsState?.bots || [];
  const spawners = botsState?.spawners || [];
  const lines = [];

  if (bots.length === 0 && spawners.length === 0) {
    botListEl.textContent = 'Keine Bots oder Zentralen geladen.';
    return;
  }

  for (const b of bots) {
    const hpText = b.alive ? `${Math.round(b.hp)}/${b.maxHp}` : 'TOT';
    const los = b.hasLineOfSight ? 'ja' : 'nein';
    lines.push(`#${b.id} ${b.type.toUpperCase()} · ${b.aiState} · ${hpText} · LOS:${los}`);
  }
  for (const s of spawners) {
    const st = !s.alive ? 'TOT' : s.exhausted ? 'LEER' : 'AKTIV';
    lines.push(`Z#${s.id} ${st} · ${Math.round(s.hp)}/${s.maxHp} · ${s.spawnedTotal}/${s.totalCap}`);
  }
  botListEl.textContent = lines.join('\n');
}

function setStatusNote(msg) {
  if (statusNoteEl) {
    statusNoteEl.textContent = msg;
  }
}

function handleJsonExport() {
  const payload = buildExportPayload();
  const json = JSON.stringify(payload, null, 2);
  if (jsonOutEl) {
    jsonOutEl.value = json;
  }

  const copyFallback = () => {
    try {
      if (jsonOutEl && typeof jsonOutEl.select === 'function') {
        jsonOutEl.focus();
        jsonOutEl.select();
        document.execCommand?.('copy');
      }
      setStatusNote('JSON erzeugt & markiert (Strg+C zum Kopieren).');
    } catch {
      setStatusNote('JSON unten erzeugt.');
    }
  };

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(json).then(
      () => setStatusNote('JSON in Zwischenablage kopiert!'),
      copyFallback,
    );
  } else {
    copyFallback();
  }
}

function buildPanelDom(el) {
  el.innerHTML = '';
  inputNodes = new Map();
  valueNodes = new Map();

  const header = document.createElement('div');
  header.className = 'dev-header';
  const titleWrap = document.createElement('div');
  const h2 = document.createElement('h2');
  h2.textContent = 'Dev-Regler (F2)';
  const sub = document.createElement('div');
  sub.className = 'dev-sub';
  sub.textContent = 'Live-Balancing · Strg+Alt+C: Cheat';
  titleWrap.appendChild(h2);
  titleWrap.appendChild(sub);

  const btnClose = document.createElement('button');
  btnClose.type = 'button';
  btnClose.id = 'btn-dev-close';
  btnClose.className = 'dev-close-btn';
  btnClose.textContent = '×';
  btnClose.title = 'Dev-Regler schließen (F2)';
  btnClose.addEventListener('click', () => {
    setOpen(false);
    callbacks.onOpenChange?.(false);
  });
  header.appendChild(titleWrap);
  header.appendChild(btnClose);
  el.appendChild(header);

  // Cheat & quick actions section
  const cheatSec = document.createElement('section');
  cheatSec.className = 'dev-section';
  const cheatTitle = document.createElement('div');
  cheatTitle.className = 'dev-section-title';
  const ctText = document.createElement('span');
  ctText.textContent = 'Cheats & Schnellaktionen';
  cheatBadgeEl = document.createElement('span');
  cheatBadgeEl.id = 'dev-cheat-badge';
  cheatBadgeEl.className = 'dev-badge';
  cheatBadgeEl.textContent = 'AUS';
  cheatTitle.appendChild(ctText);
  cheatTitle.appendChild(cheatBadgeEl);
  cheatSec.appendChild(cheatTitle);

  const chkRow = document.createElement('div');
  chkRow.className = 'dev-checks';

  const makeCheck = (id, label, onChange) => {
    const lbl = document.createElement('label');
    lbl.className = 'dev-check';
    const inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.id = id;
    inp.addEventListener('change', () => onChange(inp.checked));
    const span = document.createElement('span');
    span.textContent = label;
    lbl.appendChild(inp);
    lbl.appendChild(span);
    return { lbl, inp };
  };

  const godCheck = makeCheck('dev-chk-god', 'Unverwundbar', (checked) => {
    const pc = callbacks.playerController || playerController;
    pc.setGodMode(checked);
    cheatsActive = pc.isGodMode() && (callbacks.weapons || weapons).isInfAmmo();
    syncCheatUi();
  });
  chkGodEl = godCheck.inp;

  const ammoCheck = makeCheck('dev-chk-inf-ammo', 'Unendlich Munition', (checked) => {
    const wp = callbacks.weapons || weapons;
    wp.setInfAmmo(checked);
    cheatsActive = (callbacks.playerController || playerController).isGodMode() && wp.isInfAmmo();
    syncCheatUi();
  });
  chkAmmoEl = ammoCheck.inp;

  chkRow.appendChild(godCheck.lbl);
  chkRow.appendChild(ammoCheck.lbl);
  cheatSec.appendChild(chkRow);

  const btnGrid = document.createElement('div');
  btnGrid.className = 'dev-btn-grid';
  const addQuickBtn = (id, text, onClick, full = false) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = id;
    b.className = full ? 'btn btn-secondary dev-btn dev-btn-full' : 'btn btn-secondary dev-btn';
    b.textContent = text;
    b.addEventListener('click', onClick);
    btnGrid.appendChild(b);
  };

  addQuickBtn('dev-btn-heal', '+100 HP', () => {
    (callbacks.playerController || playerController).heal(100);
    setStatusNote('+100 HP hinzugefügt.');
  });
  addQuickBtn('dev-btn-shield', '+50 Schild', () => {
    (callbacks.playerController || playerController).addShield(50, 50);
    setStatusNote('+50 Schild hinzugefügt.');
  });
  addQuickBtn('dev-btn-reveal', 'Karte komplett aufdecken', () => {
    callbacks.onRevealMap?.();
    setStatusNote('Karte vollständig aufgedeckt.');
  }, true);
  addQuickBtn('dev-btn-level3', 'Level 3 (E1–E3)', () => {
    callbacks.onLoadLevel3?.();
    syncControls();
    setStatusNote('Level 3 geladen (E1–E3, alle Bots & Zentrale).');
  }, true);
  addQuickBtn('dev-btn-reset', 'Standardwerte zurücksetzen', () => {
    clearDevOverrides();
    callbacks.onParamChange?.(null, null);
    syncControls();
    setStatusNote('Alle Dev-Overrides zurückgesetzt.');
  }, true);

  cheatSec.appendChild(btnGrid);
  el.appendChild(cheatSec);

  // Control slider & numeric ammo groups
  for (const section of DEV_CONTROLS) {
    const sec = document.createElement('section');
    sec.className = 'dev-section';
    const title = document.createElement('div');
    title.className = 'dev-section-title';
    title.textContent = section.group;
    sec.appendChild(title);

    for (const ctrl of section.controls) {
      if (ctrl.kind === 'ammo') {
        const row = document.createElement('div');
        row.className = 'dev-number-row';
        const lbl = document.createElement('label');
        lbl.htmlFor = `dev-ammo-${ctrl.weaponId}`;
        lbl.textContent = ctrl.label;
        const inp = document.createElement('input');
        inp.type = 'number';
        inp.id = `dev-ammo-${ctrl.weaponId}`;
        inp.className = 'dev-number-input';
        inp.min = String(ctrl.min);
        inp.max = String(ctrl.max);
        inp.step = String(ctrl.step);
        inp.value = String(readControlValue(ctrl) ?? 0);
        inp.addEventListener('input', () => {
          const val = Math.max(0, Math.round(Number(inp.value) || 0));
          setDevOverride(ctrl.path, val);
          (callbacks.weapons || weapons).setAmmo(ctrl.weaponId, val);
          callbacks.onAmmoChange?.(ctrl.weaponId, val);
          callbacks.onParamChange?.(ctrl.path, val);
        });
        inputNodes.set(ctrl.path, inp);
        row.appendChild(lbl);
        row.appendChild(inp);
        sec.appendChild(row);
      } else {
        const wrap = document.createElement('div');
        wrap.className = 'dev-slider-row';
        const meta = document.createElement('div');
        meta.className = 'dev-slider-meta';
        const lbl = document.createElement('label');
        const domId = `dev-${ctrl.path.replaceAll('.', '-')}`;
        lbl.htmlFor = domId;
        lbl.textContent = ctrl.label;
        const valEl = document.createElement('span');
        valEl.className = 'dev-val';
        const curVal = readControlValue(ctrl);
        valEl.textContent = formatValueBadge(ctrl, curVal);
        meta.appendChild(lbl);
        meta.appendChild(valEl);

        const inp = document.createElement('input');
        inp.type = 'range';
        inp.id = domId;
        inp.className = 'dev-range';
        inp.min = String(ctrl.min);
        inp.max = String(ctrl.max);
        inp.step = String(ctrl.step);
        inp.value = String(curVal ?? ctrl.min);
        inp.addEventListener('input', () => {
          const val = Number(inp.value);
          setDevOverride(ctrl.path, val);
          valEl.textContent = formatValueBadge(ctrl, val);
          callbacks.onParamChange?.(ctrl.path, val);
        });
        inputNodes.set(ctrl.path, inp);
        valueNodes.set(ctrl.path, valEl);
        wrap.appendChild(meta);
        wrap.appendChild(inp);
        sec.appendChild(wrap);
      }
    }

    el.appendChild(sec);
  }

  // Live Bot-Status Monitor
  const monSec = document.createElement('section');
  monSec.className = 'dev-section';
  const monTitle = document.createElement('div');
  monTitle.className = 'dev-section-title';
  monTitle.textContent = 'Bot-Status (live)';
  monSec.appendChild(monTitle);
  botListEl = document.createElement('pre');
  botListEl.id = 'dev-bot-monitor';
  botListEl.className = 'dev-bot-monitor';
  botListEl.textContent = 'Keine Bots geladen.';
  monSec.appendChild(botListEl);
  el.appendChild(monSec);

  // JSON Export
  const expSec = document.createElement('section');
  expSec.className = 'dev-section';
  const expTitle = document.createElement('div');
  expTitle.className = 'dev-section-title';
  expTitle.textContent = 'Parameter-Export (JSON)';
  expSec.appendChild(expTitle);

  const btnExport = document.createElement('button');
  btnExport.type = 'button';
  btnExport.id = 'btn-dev-export-json';
  btnExport.className = 'btn btn-primary dev-export-btn';
  btnExport.textContent = 'Werte als JSON kopieren';
  btnExport.addEventListener('click', handleJsonExport);
  expSec.appendChild(btnExport);

  statusNoteEl = document.createElement('div');
  statusNoteEl.id = 'dev-status-note';
  statusNoteEl.className = 'dev-status-note';
  expSec.appendChild(statusNoteEl);

  jsonOutEl = document.createElement('textarea');
  jsonOutEl.id = 'dev-json-output';
  jsonOutEl.className = 'dev-json-output';
  jsonOutEl.readOnly = true;
  jsonOutEl.rows = 8;
  jsonOutEl.placeholder = 'Klicke „Werte als JSON kopieren“, um aktuelle Basiswerte auszugeben.';
  expSec.appendChild(jsonOutEl);
  el.appendChild(expSec);
}

export function init(el = null, opts = {}) {
  callbacks = opts || {};
  panelEl = el || null;
  open = false;
  monitorTimer = 0;

  if (panelEl && typeof document !== 'undefined') {
    buildPanelDom(panelEl);
    panelEl.classList.remove('is-open');
    panelEl.setAttribute('aria-hidden', 'true');
  }
}

export function isOpen() {
  return open;
}

export function setOpen(forceOpen) {
  open = Boolean(forceOpen);
  if (panelEl) {
    panelEl.classList.toggle('is-open', open);
    panelEl.setAttribute('aria-hidden', String(!open));
  }
  if (open) {
    syncControls();
    monitorTimer = 1; // Force immediate refresh on next update tick
  }
  return open;
}

export function toggle(force) {
  const next = typeof force === 'boolean' ? force : !open;
  setOpen(next);
  return open;
}

export function update(dt, ctx = {}) {
  if (!open) return;
  monitorTimer += Math.min(Math.max(dt || 0, 0), 0.1);
  if (monitorTimer >= 0.25) {
    monitorTimer = 0;
    renderBotMonitor(ctx.botsState);
    if (typeof document !== 'undefined') {
      // Keep ammo number fields fresh while not being actively edited
      for (const id of ['pistol', 'mg', 'laser']) {
        const path = `WEAPONS.${id}.startAmmo`;
        const inp = inputNodes.get(path);
        if (inp && document.activeElement !== inp) {
          const wp = callbacks.weapons || weapons;
          const cur = wp.getState?.()?.ammo?.[id];
          if (Number.isFinite(cur)) inp.value = String(Math.round(cur));
        }
      }
    }
  }
}

// Module lifecycle contract
export function exportState() {
  return {
    open,
    cheatsActive,
    cheatSnapshot: cheatSnapshot
      ? {
          ...cheatSnapshot,
          ammo: { ...cheatSnapshot.ammo },
        }
      : null,
  };
}

export function importState(saved) {
  if (!saved || typeof saved !== 'object') return;
  if (typeof saved.cheatsActive === 'boolean') cheatsActive = saved.cheatsActive;
  if (saved.cheatSnapshot && typeof saved.cheatSnapshot === 'object') {
    cheatSnapshot = {
      ...saved.cheatSnapshot,
      ammo: { ...(saved.cheatSnapshot.ammo || {}) },
    };
  }
  if (typeof saved.open === 'boolean') setOpen(saved.open);
  syncCheatUi();
}
