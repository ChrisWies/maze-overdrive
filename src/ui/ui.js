/**
 * MazeOverdrive — Modular HUD, Mission Ring, Compass, Modals & Directional Hit Feedback
 * Implements lifecycle contract: init(), update(dt, ctx), exportState(), importState().
 */

import { FLOOR_COLORS, WEAPONS_CONFIG, AUDIO_CONFIG, worldToGrid } from '../config/balanceConfig.js';

const TILE_LABELS = {
  concrete: 'Stahlbeton',
  soft: 'Sandstein',
  brick: 'Roter Ziegel',
  basalt: 'Panzer-Basalt',
  magnet: 'Magnet-Stein',
  half: 'Halbhohe Deckung',
  crate: 'Vorrats-Kiste',
};

let el = {};
let toastTimer = 0;
let lastToast = '';
let trackerLedTimer = 0;
let heartbeatPhase = 0;

function q(id) {
  return document.getElementById(id);
}

function buildCoreRingSvg() {
  const host = el.coreRingHost;
  if (!host) return;
  const segs = 8;
  const cx = 28;
  const cy = 28;
  const r = 21;
  const circ = 2 * Math.PI * r;
  const segLen = circ / segs;
  const gap = 3.2;
  let paths = '';
  for (let i = 0; i < segs; i++) {
    const offset = -i * segLen + circ * 0.25;
    paths += `<circle class="core-seg" data-core-idx="${i}" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke-width="5.2" stroke-dasharray="${(segLen - gap).toFixed(2)} ${(circ - (segLen - gap)).toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" stroke-linecap="butt" />`;
  }
  host.innerHTML = `<svg viewBox="0 0 56 56" width="56" height="56" aria-label="Reaktorkerne">${paths}</svg><div id="core-ring-count" class="core-ring-count">0/8</div>`;
  el.coreRingCount = q('core-ring-count');
  el.coreSegs = Array.from(host.querySelectorAll('.core-seg'));
}

export function init(callbacks = {}) {
  el = {
    menuOverlay: q('menu-overlay'),
    seedInput: q('seed-input'),
    difficultySelect: q('difficulty-select'),
    btnRandomSeed: q('btn-random-seed'),
    btnLoadSeed: q('btn-load-seed'),
    btnPlay: q('btn-play'),
    btnRetryPause: q('btn-retry-pause'),
    btnMute: q('btn-mute'),
    btnMuteMenu: q('btn-mute-menu'),
    btnCloseOverview: q('btn-close-overview'),
    overviewFloorLabel: q('overview-floor-label'),
    overviewSeed: q('overview-seed'),
    overviewExplored: q('overview-explored'),
    statFps: q('stat-fps'),
    statFrame: q('stat-frame'),
    statDraws: q('stat-draws'),
    statChunks: q('stat-chunks'),
    statSeed: q('stat-seed'),
    statSize: q('stat-size'),
    statFloor: q('stat-floor'),
    statPos: q('stat-pos'),
    statStance: q('stat-stance'),
    statExplored: q('stat-explored'),
    statDestroyed: q('stat-destroyed'),
    statRicochets: q('stat-ricochets'),
    statBots: q('stat-bots'),
    statSpawners: q('stat-spawners'),
    statXp: q('stat-xp'),
    statRetries: q('stat-retries'),
    statHp: q('stat-hp'),
    hpBarFill: q('hp-bar-fill'),
    statShield: q('stat-shield'),
    shieldBarFill: q('shield-bar-fill'),
    trackerLed: q('tracker-led'),
    hitVignette: q('hit-vignette'),
    hitLeft: q('hit-edge-left'),
    hitRight: q('hit-edge-right'),
    hitTop: q('hit-edge-top'),
    hitBottom: q('hit-edge-bottom'),
    lowHpPulse: q('low-hp-pulse'),
    crosshair: q('crosshair'),
    targetInfo: q('target-info'),
    hudToast: q('hud-toast'),
    ricochetBadge: q('ricochet-badge'),
    weaponSlots: Array.from(document.querySelectorAll('.weapon-slot')),
    ammoClub: q('ammo-club'),
    ammoPistol: q('ammo-pistol'),
    ammoMg: q('ammo-mg'),
    ammoLaser: q('ammo-laser'),
    // P3 Mission HUD
    coreRingHost: q('core-ring-host'),
    compassArrow: q('compass-arrow'),
    compassLabel: q('compass-label'),
    compassDist: q('compass-dist'),
    compassHeight: q('compass-height'),
    countdownBanner: q('countdown-banner'),
    countdownVal: q('countdown-val'),
    // Game Over & Victory Modals
    gameoverModal: q('gameover-modal'),
    gameoverTitle: q('gameover-title'),
    gameoverDesc: q('gameover-desc'),
    gameoverStats: q('gameover-stats'),
    btnRetryGameover: q('btn-retry-gameover'),
    btnNewgameGameover: q('btn-newgame-gameover'),
    victoryModal: q('victory-modal'),
    victoryStats: q('victory-stats'),
    btnNextLevel: q('btn-next-level'),
    btnReplayLevel: q('btn-replay-level'),
  };

  buildCoreRingSvg();

  if (el.btnPlay && callbacks.onPlay) el.btnPlay.addEventListener('click', callbacks.onPlay);
  if (el.btnRandomSeed && callbacks.onRandomSeed) el.btnRandomSeed.addEventListener('click', callbacks.onRandomSeed);
  if (el.btnLoadSeed && callbacks.onLoadSeed) el.btnLoadSeed.addEventListener('click', () => callbacks.onLoadSeed(el.seedInput?.value));
  if (el.seedInput && callbacks.onLoadSeed) {
    el.seedInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') callbacks.onLoadSeed(el.seedInput.value);
    });
  }
  if (el.difficultySelect && callbacks.onDifficultyChange) {
    el.difficultySelect.addEventListener('change', () => callbacks.onDifficultyChange(el.difficultySelect.value));
  }
  if (el.btnCloseOverview && callbacks.onCloseOverview) {
    el.btnCloseOverview.addEventListener('click', callbacks.onCloseOverview);
  }
  if (el.btnMute && callbacks.onToggleMute) el.btnMute.addEventListener('click', callbacks.onToggleMute);
  if (el.btnMuteMenu && callbacks.onToggleMute) el.btnMuteMenu.addEventListener('click', callbacks.onToggleMute);
  if (el.btnRetryPause && callbacks.onRetryLevel) el.btnRetryPause.addEventListener('click', callbacks.onRetryLevel);
  if (el.btnRetryGameover && callbacks.onRetryLevel) el.btnRetryGameover.addEventListener('click', callbacks.onRetryLevel);
  if (el.btnNewgameGameover && callbacks.onNewGame) el.btnNewgameGameover.addEventListener('click', callbacks.onNewGame);
  if (el.btnNextLevel && callbacks.onNextLevel) el.btnNextLevel.addEventListener('click', callbacks.onNextLevel);
  if (el.btnReplayLevel && callbacks.onRetryLevel) el.btnReplayLevel.addEventListener('click', callbacks.onRetryLevel);

  for (const btn of el.weaponSlots) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (callbacks.onSelectSlot) callbacks.onSelectSlot(Number(btn.dataset.slot));
    });
  }
}

export function getSeedInputValue() {
  return el.seedInput ? el.seedInput.value : 'W01-L001';
}

export function setSeedInputValue(seed) {
  if (el.seedInput) el.seedInput.value = seed;
}

export function getDifficultyValue() {
  return el.difficultySelect ? el.difficultySelect.value : 'medium';
}

export function setDifficultyValue(diff) {
  if (el.difficultySelect && diff) el.difficultySelect.value = diff;
}

export function setMenuOpen(open) {
  if (el.menuOverlay) el.menuOverlay.classList.toggle('is-open', Boolean(open));
}

export function syncMuteButtons(muted) {
  const txt = muted ? 'Ton: AUS (N)' : 'Ton: AN (N)';
  if (el.btnMute) {
    el.btnMute.textContent = muted ? 'AUS' : 'TON';
    el.btnMute.classList.toggle('is-muted', muted);
  }
  if (el.btnMuteMenu) {
    el.btnMuteMenu.textContent = txt;
  }
}

export function showToast(msg, isWarn = false, duration = 2.0) {
  if (!el.hudToast || !msg) return;
  lastToast = msg;
  el.hudToast.textContent = msg;
  el.hudToast.classList.toggle('is-warn', isWarn);
  el.hudToast.classList.add('is-visible');
  toastTimer = duration;
}

export function triggerTrackerLed() {
  trackerLedTimer = 0.22;
}

export function showGameOver({ cause = 'dead', retriesLeft = 0, stats = {}, itemsState = {}, playerState = {} } = {}) {
  if (!el.gameoverModal) return;
  el.gameoverTitle.textContent = cause === 'exploded' ? 'Labyrinth explodiert!' : 'Du wurdest eliminiert';
  el.gameoverDesc.textContent = cause === 'exploded'
    ? 'Der Flucht-Countdown ist abgelaufen.'
    : 'Deine Lebenspunkte sind auf 0 gefallen.';
  if (el.gameoverStats) {
    el.gameoverStats.innerHTML =
      `<div>Bots besiegt</div><div>${stats.killsTotal ?? 0}</div>` +
      `<div>Reaktorkerne</div><div>${itemsState.coresCollected ?? 0} / ${itemsState.totalCores ?? 8}</div>` +
      `<div>XP / Score</div><div>${playerState.xp ?? 0} / ${playerState.score ?? 0}</div>` +
      `<div>Verbleibende Versuche</div><div>${retriesLeft} / 3</div>`;
  }
  if (el.btnRetryGameover) {
    el.btnRetryGameover.style.display = retriesLeft > 0 ? 'block' : 'none';
    el.btnRetryGameover.textContent = `Level neu starten (${retriesLeft}/3)`;
  }
  el.gameoverModal.classList.add('is-open');
  el.gameoverModal.setAttribute('aria-hidden', 'false');
}

export function showVictory({ level = 1, nextLevel = 2, nextSize = 25, escapeBonus = 0, elapsedTime = 0, botStats = {}, weaponStats = {}, playerState = {} } = {}) {
  if (!el.victoryModal) return;
  const acc = weaponStats.shots > 0 ? Math.round((weaponStats.hits / weaponStats.shots) * 100) : 0;
  if (el.victoryStats) {
    el.victoryStats.innerHTML =
      `<div>Level abgeschlossen</div><div>${level}</div>` +
      `<div>Flucht-Bonus</div><div>+${escapeBonus} XP</div>` +
      `<div>Zeit</div><div>${elapsedTime.toFixed(1)} s</div>` +
      `<div>Bots besiegt</div><div>${botStats.killsTotal ?? 0}</div>` +
      `<div>Trefferquote</div><div>${acc}%</div>` +
      `<div>Gesamt-XP / Score</div><div>${playerState.xp ?? 0} / ${playerState.score ?? 0}</div>`;
  }
  if (el.btnNextLevel) {
    el.btnNextLevel.textContent = `Nächstes Level (Level ${nextLevel} · ${nextSize}×${nextSize})`;
  }
  el.victoryModal.classList.add('is-open');
  el.victoryModal.setAttribute('aria-hidden', 'false');
}

export function hideEndModals() {
  if (el.gameoverModal) {
    el.gameoverModal.classList.remove('is-open');
    el.gameoverModal.setAttribute('aria-hidden', 'true');
  }
  if (el.victoryModal) {
    el.victoryModal.classList.remove('is-open');
    el.victoryModal.setAttribute('aria-hidden', 'true');
  }
}

export function updateTelemetry({ levelData, playerState, renderStats, exploredRatio, fps, frameMs, botsState, retriesLeft }) {
  if (!levelData || !playerState) return;
  const floorIdx = playerState.floorIndex ?? 0;
  const floor = levelData.floors?.[floorIdx];
  const floorLabel = FLOOR_COLORS[floorIdx]?.label ?? `E${floorIdx + 1}`;
  const grid = worldToGrid(playerState.x, playerState.z);
  const exploredPct = `${Math.round((exploredRatio ?? 0) * 100)}%`;

  if (el.statFps) el.statFps.textContent = fps > 0 ? String(Math.round(fps)) : '--';
  if (el.statFrame) el.statFrame.textContent = frameMs > 0 ? `${frameMs.toFixed(1)} ms` : '-- ms';
  if (el.statDraws) el.statDraws.textContent = String(renderStats?.drawCalls ?? 0);
  if (el.statChunks) el.statChunks.textContent = `${renderStats?.visibleChunks ?? 0}/${renderStats?.totalChunks ?? 0}`;
  if (el.statSeed) el.statSeed.textContent = levelData.seed;
  if (el.statSize && floor) el.statSize.textContent = `${floor.w}×${floor.h}`;
  const floorCount = levelData.floors?.length ?? 1;
  if (el.statFloor) el.statFloor.textContent = floorCount > 1 ? `${floorLabel}/${floorCount}` : floorLabel;
  if (el.statPos) el.statPos.textContent = `${grid.gx}, ${grid.gz}`;
  if (el.statStance) {
    el.statStance.textContent = playerState.dead
      ? 'TOT'
      : playerState.onLadder
        ? 'KLETTERT'
        : (!playerState.grounded ? 'SPRUNG' : (playerState.crouched ? 'GEDUCKT' : 'STEHEND'));
  }
  if (el.statExplored) el.statExplored.textContent = exploredPct;
  if (el.statBots) el.statBots.textContent = String(botsState?.aliveCount ?? 0);
  if (el.statSpawners) el.statSpawners.textContent = String(botsState?.spawnersAliveCount ?? 0);
  if (el.statXp) el.statXp.textContent = String(playerState.xp ?? 0);
  if (el.statRetries) el.statRetries.textContent = `${retriesLeft ?? 3}/3`;
  if (el.btnRetryPause) el.btnRetryPause.textContent = `Level aufgeben & neu starten (${retriesLeft ?? 3}/3)`;

  const overviewOpen = typeof document !== 'undefined' && document.getElementById('overview-modal')?.classList.contains('is-open');
  if (!overviewOpen) {
    if (el.overviewFloorLabel) el.overviewFloorLabel.textContent = floorLabel;
    if (el.overviewExplored) el.overviewExplored.textContent = exploredPct;
  }
  if (el.overviewSeed) el.overviewSeed.textContent = levelData.seed;
}

export function update(dt, ctx = {}) {
  const clampedDt = Math.min(Math.max(dt || 0, 0), 0.05);
  if (toastTimer > 0) {
    toastTimer -= clampedDt;
    if (toastTimer <= 0 && el.hudToast) el.hudToast.classList.remove('is-visible');
  }
  if (trackerLedTimer > 0) {
    trackerLedTimer = Math.max(0, trackerLedTimer - clampedDt);
  }

  const p = ctx.playerState;
  const w = ctx.weaponsState;
  const items = ctx.itemsState;
  const compass = ctx.compassTarget;
  const paused = Boolean(ctx.paused);
  const overviewOpen = Boolean(ctx.overviewOpen);

  if (p) {
    // HP & Shield bars
    const hpPct = p.maxHp > 0 ? Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100)) : 0;
    if (el.statHp) el.statHp.textContent = `${Math.round(p.hp)} / ${Math.round(p.maxHp)}`;
    if (el.hpBarFill) {
      el.hpBarFill.style.width = `${hpPct}%`;
      el.hpBarFill.classList.toggle('is-low', hpPct <= 30);
    }

    const maxShield = Math.max(50, p.maxShield ?? 50);
    const shPct = Math.max(0, Math.min(100, ((p.shield ?? 0) / maxShield) * 100));
    if (el.statShield) el.statShield.textContent = `${Math.round(p.shield ?? 0)} / ${Math.round(maxShield)}`;
    if (el.shieldBarFill) el.shieldBarFill.style.width = `${shPct}%`;

    // Stronger punchy red hit vignette + directional edges
    const hitDur = WEAPONS_CONFIG.hitFlashDuration || 0.52;
    const norm = p.lastHitTimer > 0 ? Math.max(0, Math.min(1, p.lastHitTimer / hitDur)) : 0;
    const punch = norm > 0 ? Math.pow(norm, 0.55) * (p.lastHitStrength ?? 1.0) : 0;
    if (el.hitVignette) {
      el.hitVignette.style.opacity = String(Math.min(1, punch * (p.lastHitAngle === null ? 1.0 : 0.86)));
    }

    const ang = p.lastHitAngle;
    const setEdge = (node, weight) => {
      if (node) node.style.opacity = String(Math.min(1, punch * Math.max(0, weight) * 1.15));
    };
    if (ang !== null && punch > 0) {
      setEdge(el.hitTop, Math.cos(ang));
      setEdge(el.hitBottom, -Math.cos(ang));
      setEdge(el.hitRight, Math.sin(ang));
      setEdge(el.hitLeft, -Math.sin(ang));
    } else {
      setEdge(el.hitTop, 0);
      setEdge(el.hitBottom, 0);
      setEdge(el.hitRight, 0);
      setEdge(el.hitLeft, 0);
    }

    // Low-HP heartbeat visual pulse
    const lowRatio = AUDIO_CONFIG.heartbeatHpRatio || 0.25;
    if (p.hp > 0 && p.hp / p.maxHp <= lowRatio) {
      heartbeatPhase += clampedDt * 6.5;
      const pulse = 0.2 + Math.pow(Math.max(0, Math.sin(heartbeatPhase)), 4) * 0.5;
      if (el.lowHpPulse) el.lowHpPulse.style.opacity = String(pulse);
    } else if (el.lowHpPulse) {
      el.lowHpPulse.style.opacity = '0';
    }
  }

  // Tracker LED blink
  if (el.trackerLed) {
    el.trackerLed.classList.toggle('is-active', trackerLedTimer > 0);
    el.trackerLed.style.opacity = items?.trackerIntensity > 0 ? String(0.35 + (trackerLedTimer > 0 ? 0.65 : items.trackerIntensity * 0.45)) : '0.18';
  }

  // Weapon bar
  if (w) {
    for (const btn of el.weaponSlots) {
      const slot = Number(btn.dataset.slot);
      btn.classList.toggle('is-active', slot === w.activeSlot);
    }
    if (el.ammoClub) el.ammoClub.textContent = '∞';
    if (el.ammoPistol) el.ammoPistol.textContent = String(Math.floor(w.ammo.pistol ?? 0));
    if (el.ammoMg) el.ammoMg.textContent = String(Math.floor(w.ammo.mg ?? 0));
    if (el.ammoLaser) el.ammoLaser.textContent = String(Math.floor(w.ammo.laser ?? 0));
    if (el.statDestroyed) el.statDestroyed.textContent = String(w.stats.blocksDestroyed);
    if (el.statRicochets) el.statRicochets.textContent = String(w.stats.ricochets);

    // Crosshair & Target Info
    const target = w.targetInfo;
    const preview = w.ricochetPreview;
    const selfRisk = Boolean(preview?.selfHitRisk);
    const isConcretePreview = Boolean(preview?.active);

    if (el.crosshair) {
      el.crosshair.classList.toggle('is-concrete', isConcretePreview && !selfRisk);
      el.crosshair.classList.toggle('is-danger', selfRisk || target?.kind === 'bot' || target?.kind === 'spawner');
    }
    if (el.ricochetBadge) {
      el.ricochetBadge.classList.toggle('is-visible', isConcretePreview);
      el.ricochetBadge.classList.toggle('is-danger', selfRisk);
      el.ricochetBadge.textContent = selfRisk ? 'EIGENTREFFER!' : 'RICOCHET 3×';
    }

    if (el.targetInfo) {
      const nearSw = ctx.nearbySwitch?.stair;
      if (target && target.kind === 'switch' && target.dist <= 36 && !paused && !overviewOpen) {
        el.targetInfo.classList.remove('is-concrete', 'is-danger', 'is-crate', 'is-bot');
        const label = `E${(target.fromFloor ?? 0) + 1}→E${(target.toFloor ?? 1) + 1}`;
        el.targetInfo.textContent = target.active
          ? `Treppe aktiv (${label})`
          : `[E] / Schuss: Schalter-Podest (${label})`;
        el.targetInfo.classList.add('is-concrete', 'is-visible');
      } else if (nearSw && !nearSw.active && !paused && !overviewOpen) {
        el.targetInfo.classList.remove('is-concrete', 'is-danger', 'is-crate', 'is-bot');
        el.targetInfo.textContent = `[E] Schalter-Podest (E${(nearSw.fromFloor ?? 0) + 1}→E${(nearSw.toFloor ?? 1) + 1})`;
        el.targetInfo.classList.add('is-concrete', 'is-visible');
      } else if (target && target.dist <= 36 && !paused && !overviewOpen) {
        let text = '';
        el.targetInfo.classList.remove('is-concrete', 'is-danger', 'is-crate', 'is-bot');
        if (target.kind === 'bot') {
          const shTxt = target.shield > 0 ? ` + ${Math.ceil(target.shield)} SH` : '';
          text = `${target.label} · ${String(target.weaponId || '').toUpperCase()} · ${Math.ceil(target.hp)}/${target.maxHp} HP${shTxt}`;
          el.targetInfo.classList.add('is-bot');
        } else if (target.kind === 'spawner') {
          text = `${target.label} · ${Math.ceil(target.hp)}/${target.maxHp} HP`;
          el.targetInfo.classList.add('is-bot');
        } else {
          const label = TILE_LABELS[target.tileName] || target.tileName;
          text = `${label} · ${Math.ceil(target.hp)}/${target.maxHp} HP`;
          if (target.isConcrete) {
            text = selfRisk ? `${label} · Querschläger trifft dich!` : `${label} · 3× Abpraller`;
            el.targetInfo.classList.add(selfRisk ? 'is-danger' : 'is-concrete');
          } else if (target.isCrate) {
            text = `${label} · Nur Laserkeule [1]`;
            el.targetInfo.classList.add('is-crate');
          }
        }
        el.targetInfo.textContent = text;
        el.targetInfo.classList.add('is-visible');
      } else {
        el.targetInfo.classList.remove('is-visible', 'is-concrete', 'is-danger', 'is-crate', 'is-bot');
      }
    }
  }

  // Mission Ring (8 segments)
  if (items) {
    const collected = items.coresCollected ?? 0;
    const total = items.totalCores ?? 8;
    if (el.coreRingCount) el.coreRingCount.textContent = `${collected}/${total}`;
    if (el.coreSegs) {
      el.coreSegs.forEach((seg, idx) => {
        seg.classList.toggle('is-lit', idx < collected);
        seg.classList.toggle('is-complete', collected >= total);
      });
    }
    if (el.countdownBanner && el.countdownVal) {
      const showCd = Boolean(items.countdownActive && items.phase === 'playing');
      el.countdownBanner.classList.toggle('is-visible', showCd);
      if (showCd) {
        el.countdownVal.textContent = `${items.countdownRemaining.toFixed(1)}s`;
        el.countdownBanner.classList.toggle('is-urgent', items.countdownRemaining < 12);
      }
    }
  }

  // 3D BFS Path-Compass Arrow toward next core / exit
  if (compass && el.compassArrow) {
    const deg = (compass.relAngle * 180) / Math.PI;
    el.compassArrow.style.transform = `rotate(${deg.toFixed(1)}deg)`;
    el.compassArrow.classList.toggle('is-exit', compass.kind === 'exit');
    const pFloor = p?.floorIndex ?? 0;
    const tFloor = compass.floorIndex ?? 0;
    const baseLabel = compass.kind === 'exit' ? 'AUSGANG' : 'KERN';
    if (el.compassLabel) {
      el.compassLabel.textContent = tFloor !== pFloor ? `${baseLabel} · E${tFloor + 1}` : baseLabel;
    }
    if (el.compassDist) el.compassDist.textContent = `${Math.round(compass.dist)} m`;
    if (el.compassHeight) {
      if (compass.nextTransition) {
        const arrow = compass.nextTransition.dir === 'up' ? '▲' : '▼';
        el.compassHeight.textContent = `${arrow} E${(compass.nextTransition.toFloor ?? tFloor) + 1}`;
      } else {
        el.compassHeight.textContent = compass.verticalDir === 'up' ? '▲' : compass.verticalDir === 'down' ? '▼' : '•';
      }
    }
  }
}

export function exportState() {
  return { lastToast };
}

export function importState(saved) {
  if (saved && typeof saved.lastToast === 'string') lastToast = saved.lastToast;
}
