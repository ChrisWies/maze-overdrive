/**
 * MazeOverdrive — Procedural Stereo Web Audio Synthesizer
 * Exports pure computeStereoParams() for Node unit tests; browser AudioContext is created lazily.
 */

import { AUDIO_CONFIG, getBalanceValue } from '../config/balanceConfig.js';

let audioCtx = null;
let masterGain = null;
let musicGain = null;
let noiseBuffer = null;
let muted = false;
let musicMode = 'explore'; // 'explore' | 'countdown' | 'off'
let pitchScale = 1.0;
let musicTimer = 0;
let musicBeat = 0;
let heartbeatTimer = 0;
let alarmTimer = 0;
let lastShockTime = 0;

/**
 * Pure stereo panning & linear distance rolloff calculation (tested directly in Node).
 * Three.js camera forward = (-sin(yaw), -cos(yaw)), right = (cos(yaw), -sin(yaw)).
 */
export function computeStereoParams(listener, sourcePos, maxDist = AUDIO_CONFIG.maxHearingDist) {
  if (!listener || !sourcePos) return { pan: 0, gain: 1, dist: 0 };
  const dx = (sourcePos.x ?? 0) - (listener.x ?? 0);
  const dz = (sourcePos.z ?? 0) - (listener.z ?? 0);
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-4) return { pan: 0, gain: 1, dist: 0 };

  const yaw = listener.yaw ?? 0;
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  const panRaw = (dx * rightX + dz * rightZ) / dist;
  const pan = Math.max(-1, Math.min(1, panRaw));
  const clampedMax = Math.max(1, maxDist);
  const gain = Math.max(0, Math.min(1, 1 - dist / clampedMax));
  return { pan, gain: gain * gain, dist };
}

function getAudioContextCtor() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

function ensureContext() {
  if (audioCtx) return audioCtx;
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  try {
    audioCtx = new Ctor();
    masterGain = audioCtx.createGain();
    musicGain = audioCtx.createGain();
    masterGain.gain.value = muted ? 0 : getBalanceValue('AUDIO_CONFIG.masterVolume', AUDIO_CONFIG.masterVolume);
    musicGain.gain.value = getBalanceValue('AUDIO_CONFIG.musicVolume', AUDIO_CONFIG.musicVolume);
    musicGain.connect(masterGain);
    masterGain.connect(audioCtx.destination);

    // Prebuild 1-second white noise buffer for impacts, brick debris, gunshots, and footsteps
    const sr = audioCtx.sampleRate;
    noiseBuffer = audioCtx.createBuffer(1, sr, sr);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < sr; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  } catch {
    audioCtx = null;
  }
  return audioCtx;
}

function connectOut(node, pan = 0, vol = 1) {
  const ctx = ensureContext();
  if (!ctx || !masterGain) return;
  const g = ctx.createGain();
  g.gain.value = Math.max(0, vol * getBalanceValue('AUDIO_CONFIG.sfxVolume', AUDIO_CONFIG.sfxVolume));
  node.connect(g);
  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(panner);
    panner.connect(masterGain);
  } else {
    g.connect(masterGain);
  }
}

function playTone(freqStart, freqEnd, duration, type = 'sine', vol = 0.25, pan = 0, delay = 0) {
  const ctx = ensureContext();
  if (!ctx || ctx.state !== 'running' || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = type;
  const ps = Math.max(0.4, Math.min(2.2, pitchScale));
  osc.frequency.setValueAtTime(Math.max(25, freqStart * ps), t0);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, freqEnd * ps), t0 + duration);
  }
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(Math.max(0.001, vol), t0 + Math.min(0.015, duration * 0.25));
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(env);
  connectOut(env, pan, 1);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

function playNoise(duration, filterFreq, filterType = 'bandpass', vol = 0.2, pan = 0, delay = 0) {
  const ctx = ensureContext();
  if (!ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
  const t0 = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(Math.max(60, filterFreq * pitchScale), t0);
  filter.Q.value = filterType === 'bandpass' ? 1.4 : 0.7;
  const env = ctx.createGain();
  env.gain.setValueAtTime(Math.max(0.001, vol), t0);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  src.connect(filter);
  filter.connect(env);
  connectOut(env, pan, 1);
  src.start(t0, Math.random() * 0.5, duration + 0.02);
}

function stereoFor(sourcePos, listener) {
  if (!sourcePos || !listener) return { pan: 0, gain: 1 };
  const maxD = getBalanceValue('AUDIO_CONFIG.maxHearingDist', AUDIO_CONFIG.maxHearingDist);
  return computeStereoParams(listener, sourcePos, maxD);
}

export function init() {
  // AudioContext is lazily created on first user gesture to comply with browser autoplay policy
  return { muted, musicMode, pitchScale };
}

export function unlock() {
  const ctx = ensureContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx.state === 'running';
}

export function setMuted(nextMuted) {
  muted = Boolean(nextMuted);
  if (masterGain && audioCtx) {
    masterGain.gain.setTargetAtTime(
      muted ? 0 : getBalanceValue('AUDIO_CONFIG.masterVolume', AUDIO_CONFIG.masterVolume),
      audioCtx.currentTime,
      0.03,
    );
  }
  return muted;
}

export function isMuted() {
  return muted;
}

export function toggleMute() {
  return setMuted(!muted);
}

export function setMusicMode(mode = 'explore') {
  musicMode = mode;
}

export function setPitchScale(scale = 1.0) {
  pitchScale = Math.max(0.45, Math.min(2.0, Number(scale) || 1.0));
}

export function playPlayerStep(crouched = false) {
  const vol = crouched ? 0.045 : 0.11;
  playNoise(0.065, crouched ? 320 : 480, 'lowpass', vol, 0);
  playTone(crouched ? 75 : 95, 45, 0.06, 'triangle', vol * 0.7, 0);
}

export function playBotStep(type, pos, listener) {
  const { pan, gain } = stereoFor(pos, listener);
  if (gain <= 0.02) return;
  if (type === 'scout') {
    // Fast bright tip-tap
    playTone(620, 420, 0.045, 'square', 0.055 * gain, pan);
    playNoise(0.04, 1800, 'highpass', 0.04 * gain, pan);
  } else if (type === 'hunter') {
    // Medium servo clack
    playTone(280, 140, 0.075, 'sawtooth', 0.08 * gain, pan);
    playNoise(0.06, 900, 'bandpass', 0.07 * gain, pan);
  } else {
    // Heavy deep elite stomp
    playTone(115, 42, 0.14, 'triangle', 0.19 * gain, pan);
    playNoise(0.11, 320, 'lowpass', 0.14 * gain, pan);
  }
}

export function playWeaponFire(weaponId, pos = null, listener = null) {
  const { pan, gain } = pos && listener ? stereoFor(pos, listener) : { pan: 0, gain: 1 };
  if (gain <= 0.02) return;
  if (weaponId === 'club') {
    playTone(320, 110, 0.14, 'sawtooth', 0.14 * gain, pan);
    playNoise(0.1, 1400, 'bandpass', 0.12 * gain, pan);
  } else if (weaponId === 'pistol') {
    playNoise(0.11, 1250, 'bandpass', 0.24 * gain, pan);
    playTone(190, 58, 0.1, 'triangle', 0.2 * gain, pan);
  } else if (weaponId === 'mg') {
    playNoise(0.085, 1600, 'bandpass', 0.22 * gain, pan);
    playTone(165, 65, 0.07, 'square', 0.13 * gain, pan);
  } else if (weaponId === 'laser') {
    playTone(760, 480, 0.09, 'sawtooth', 0.12 * gain, pan);
    playTone(1480, 980, 0.06, 'sine', 0.07 * gain, pan);
  } else if (weaponId === 'railgun') {
    playTone(1200, 90, 0.35, 'sawtooth', 0.28 * gain, pan);
    playNoise(0.25, 2200, 'highpass', 0.18 * gain, pan);
  }
}

export function playRicochet(pos = null, listener = null) {
  const { pan, gain } = pos && listener ? stereoFor(pos, listener) : { pan: 0, gain: 1 };
  if (gain <= 0.02) return;
  playTone(1850, 720, 0.16, 'sine', 0.16 * gain, pan);
  playTone(2300, 950, 0.12, 'triangle', 0.08 * gain, pan);
}

export function playWallHit(destroyed = false, pos = null, listener = null) {
  const { pan, gain } = pos && listener ? stereoFor(pos, listener) : { pan: 0, gain: 1 };
  if (gain <= 0.02) return;
  if (destroyed) {
    // Crumbling brick cascade
    playNoise(0.22, 420, 'lowpass', 0.26 * gain, pan);
    playNoise(0.14, 980, 'bandpass', 0.18 * gain, pan, 0.06);
    playNoise(0.16, 650, 'bandpass', 0.14 * gain, pan, 0.13);
    playTone(95, 38, 0.24, 'triangle', 0.2 * gain, pan);
  } else {
    playNoise(0.06, 780, 'bandpass', 0.1 * gain, pan);
  }
}

export function playBotAlert(type, pos, listener) {
  const { pan, gain } = stereoFor(pos, listener);
  if (gain <= 0.02) return;
  const f = type === 'elite' ? 980 : type === 'hunter' ? 820 : 660;
  playTone(f * 0.75, f * 1.25, 0.14, 'sine', 0.14 * gain, pan);
  playTone(f, f * 1.4, 0.11, 'triangle', 0.09 * gain, pan, 0.11);
}

export function playBotDestroyed(type, pos, listener) {
  const { pan, gain } = stereoFor(pos, listener);
  if (gain <= 0.02) return;
  playNoise(0.32, type === 'elite' ? 320 : 520, 'lowpass', 0.28 * gain, pan);
  playTone(type === 'elite' ? 180 : 260, 40, 0.34, 'sawtooth', 0.22 * gain, pan);
}

export function playSpawnerSpawn(pos, listener) {
  const { pan, gain } = stereoFor(pos, listener);
  if (gain <= 0.02) return;
  // Mechanical klack-surr-plopp
  playTone(140, 420, 0.14, 'sawtooth', 0.16 * gain, pan);
  playTone(540, 120, 0.18, 'sine', 0.15 * gain, pan, 0.13);
  playNoise(0.08, 1200, 'bandpass', 0.12 * gain, pan);
}

export function playPickup(kind, coreIndex = 0) {
  if (kind === 'core') {
    const base = 440 + coreIndex * 45;
    playTone(base, base * 1.25, 0.16, 'triangle', 0.2);
    playTone(base * 1.5, base * 2, 0.22, 'sine', 0.18, 0, 0.1);
  } else if (kind === 'dispenser') {
    playTone(300, 620, 0.18, 'square', 0.11);
    playTone(500, 900, 0.16, 'sine', 0.12, 0, 0.1);
  } else {
    playTone(520, 780, 0.12, 'sine', 0.16);
    playTone(680, 1020, 0.12, 'triangle', 0.12, 0, 0.07);
  }
}

export function playCountdownAlarm(urgent = false) {
  playTone(urgent ? 880 : 660, urgent ? 620 : 520, urgent ? 0.11 : 0.16, 'sawtooth', 0.14);
}

export function playTrackerPing(intensity = 0.5) {
  const v = 0.04 + intensity * 0.08;
  playTone(1100 + intensity * 450, 900 + intensity * 350, 0.055, 'sine', v);
}

export function playPlayerHit(heavy = false) {
  playNoise(heavy ? 0.22 : 0.12, 260, 'lowpass', heavy ? 0.3 : 0.2);
  playTone(heavy ? 120 : 165, 48, heavy ? 0.24 : 0.13, 'sawtooth', heavy ? 0.22 : 0.15);
  lastShockTime = heavy ? 0.45 : 0.15;
}

export function playPlayerDeath() {
  playTone(190, 46, 0.72, 'sawtooth', 0.24);
  playTone(142, 34, 0.9, 'triangle', 0.22, 0, 0.08);
  playNoise(0.55, 220, 'lowpass', 0.2, 0, 0.05);
}

export function playVictory() {
  const notes = [440, 554.37, 659.25, 880];
  notes.forEach((f, idx) => {
    playTone(f, f * 1.02, 0.28, 'triangle', 0.18, 0, idx * 0.11);
  });
}

function playMusicNote(freq, dur, vol) {
  const ctx = ensureContext();
  if (!ctx || ctx.state !== 'running' || muted || !musicGain) return;
  const t0 = ctx.currentTime;
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = musicMode === 'countdown' ? 'sawtooth' : 'triangle';
  osc.frequency.setValueAtTime(Math.max(30, freq * pitchScale), t0);
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(vol, t0 + 0.015);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(env);
  env.connect(musicGain);
  osc.start(t0);
  osc.stop(t0 + dur + 0.03);
}

export function update(dt, ctx = {}) {
  const clampedDt = Math.min(Math.max(dt || 0, 0), 0.05);
  if (lastShockTime > 0) lastShockTime = Math.max(0, lastShockTime - clampedDt);

  if (ctx.paused || muted || !audioCtx || audioCtx.state !== 'running') return;

  // Dynamic synth music pulse (calm explore vs driving escape countdown)
  if (musicMode !== 'off') {
    const isCountdown = musicMode === 'countdown' || Boolean(ctx.countdownActive);
    const beatInterval = isCountdown ? 0.21 : 0.65;
    musicTimer -= clampedDt;
    if (musicTimer <= 0) {
      musicTimer = beatInterval;
      const exploreBass = [55, 55, 65.41, 49];
      const urgentBass = [110, 110, 130.81, 98, 110, 146.83, 130.81, 98];
      if (isCountdown) {
        const f = urgentBass[musicBeat % urgentBass.length];
        playMusicNote(f, 0.16, 0.14);
        if (musicBeat % 4 === 0) playMusicNote(f * 2, 0.09, 0.06);
      } else {
        const f = exploreBass[musicBeat % exploreBass.length];
        playMusicNote(f, 0.45, 0.1);
      }
      musicBeat++;
    }
  }

  // Countdown periodic alarm beep
  if (ctx.countdownActive && (ctx.countdownRemaining ?? 99) > 0) {
    const urgent = ctx.countdownRemaining < 12;
    alarmTimer -= clampedDt;
    if (alarmTimer <= 0) {
      alarmTimer = urgent ? 0.5 : 1.5;
      playCountdownAlarm(urgent);
    }
  } else {
    alarmTimer = 0.25;
  }

  // Heartbeat when HP < 25%
  const hpRatio = ctx.playerState && ctx.playerState.maxHp > 0
    ? ctx.playerState.hp / ctx.playerState.maxHp
    : 1;
  const hbThreshold = getBalanceValue('AUDIO_CONFIG.heartbeatHpRatio', AUDIO_CONFIG.heartbeatHpRatio);
  if (hpRatio > 0 && hpRatio <= hbThreshold) {
    heartbeatTimer -= clampedDt;
    if (heartbeatTimer <= 0) {
      heartbeatTimer = 0.55 + hpRatio * 1.1;
      playTone(64, 38, 0.12, 'sine', 0.22);
      playTone(58, 34, 0.11, 'sine', 0.15, 0, 0.15);
    }
  }
}

export function exportState() {
  return {
    muted,
    musicMode,
    pitchScale,
  };
}

export function importState(saved) {
  if (!saved || typeof saved !== 'object') return;
  if (typeof saved.muted === 'boolean') setMuted(saved.muted);
  if (typeof saved.musicMode === 'string') setMusicMode(saved.musicMode);
  if (typeof saved.pitchScale === 'number') setPitchScale(saved.pitchScale);
}
