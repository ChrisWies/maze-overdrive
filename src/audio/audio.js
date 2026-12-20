/**
 * MazeOverdrive — Hybrid Bunker-Reverb Stereo Web Audio Engine
 * Combines layered multi-osc/pink/brown-noise synthesis, soft-clip saturation,
 * procedural stone-corridor ConvolverNode reverb, DynamicsCompressorNode mastering,
 * dark filtered sci-fi ambient music, and zero-404 optional MP3/OGG sample loading
 * from public/sounds/manifest.json.
 *
 * Exports pure computeStereoParams() for Node unit tests; AudioContext is created lazily.
 */

import { AUDIO_CONFIG, getBalanceValue } from '../config/balanceConfig.js';

let audioCtx = null;
let masterGain = null;
let compressor = null;
let sfxDryGain = null;
let sfxWetGain = null;
let reverbNode = null;
let musicGain = null;
let musicFilter = null;
let driveCurve = null;

let whiteNoiseBuffer = null;
let pinkNoiseBuffer = null;
let brownNoiseBuffer = null;

let sampleManifestLoaded = false;
const sampleBuffers = Object.create(null);

let muted = false;
let musicMode = 'explore'; // 'explore' | 'countdown' | 'off'
let pitchScale = 1.0;
let musicTimer = 0;
let musicBeat = 0;
let heartbeatTimer = 0;
let alarmTimer = 0;
let lastShockTime = 0;

/**
 * Pure stereo panning & distance rolloff calculation (tested directly in Node).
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
  const linear = Math.max(0, Math.min(1, 1 - dist / clampedMax));
  // Mild perceptual rolloff so footsteps & gunfire stay clearly audible in mid-range
  let gain = Math.pow(linear, 1.55);
  if (
    listener.floorIndex !== undefined &&
    sourcePos.floorIndex !== undefined &&
    listener.floorIndex !== sourcePos.floorIndex
  ) {
    gain *= 0.45;
  }
  return { pan, gain, dist };
}

function jitter(amount = 0.06) {
  return 1 + (Math.random() * 2 - 1) * amount;
}

function getAudioContextCtor() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

function makeDriveCurve(drive = 2.6, samples = 256) {
  const curve = new Float32Array(samples);
  const k = Math.max(0.5, drive);
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * k) / norm;
  }
  return curve;
}

function createNoiseBuffers(ctx) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 1.5);

  // White noise
  whiteNoiseBuffer = ctx.createBuffer(1, len, sr);
  const wData = whiteNoiseBuffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    wData[i] = Math.random() * 2 - 1;
  }

  // Pink noise (Paul Kellet 7-pole filter)
  pinkNoiseBuffer = ctx.createBuffer(1, len, sr);
  const pData = pinkNoiseBuffer.getChannelData(0);
  let b0 = 0; let b1 = 0; let b2 = 0; let b3 = 0; let b4 = 0; let b5 = 0; let b6 = 0;
  for (let i = 0; i < len; i++) {
    const white = wData[i];
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    pData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }

  // Brown noise (warm heavy low-end rumble)
  brownNoiseBuffer = ctx.createBuffer(1, len, sr);
  const brData = brownNoiseBuffer.getChannelData(0);
  let lastOut = 0;
  for (let i = 0; i < len; i++) {
    lastOut = (lastOut + 0.04 * wData[i]) / 1.04;
    brData[i] = Math.max(-1, Math.min(1, lastOut * 3.4));
  }
}

function createBunkerImpulse(ctx, seconds = 0.65) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const impulse = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // Exponential stone-hall decay with subtle early-reflection slap
      let env = Math.pow(1 - t, 2.75);
      if (i === Math.floor(sr * 0.028) || i === Math.floor(sr * 0.056) || i === Math.floor(sr * 0.095)) {
        env *= 1.6;
      }
      const white = Math.random() * 2 - 1;
      lp = lp * 0.58 + white * 0.42;
      data[i] = lp * env * 0.85;
    }
  }
  return impulse;
}

function ensureContext() {
  if (audioCtx) return audioCtx;
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  try {
    audioCtx = new Ctor();
    driveCurve = makeDriveCurve(2.6);

    masterGain = audioCtx.createGain();
    masterGain.gain.value = muted ? 0 : getBalanceValue('AUDIO_CONFIG.masterVolume', AUDIO_CONFIG.masterVolume);

    compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 12;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.14;

    sfxDryGain = audioCtx.createGain();
    sfxDryGain.gain.value = 1.0;

    sfxWetGain = audioCtx.createGain();
    sfxWetGain.gain.value = getBalanceValue('AUDIO_CONFIG.reverbMix', AUDIO_CONFIG.reverbMix ?? 0.34);

    reverbNode = audioCtx.createConvolver();
    reverbNode.buffer = createBunkerImpulse(audioCtx, 0.65);

    musicFilter = audioCtx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = 280;
    musicFilter.Q.value = 1.2;

    musicGain = audioCtx.createGain();
    musicGain.gain.value = getBalanceValue('AUDIO_CONFIG.musicVolume', AUDIO_CONFIG.musicVolume);

    sfxDryGain.connect(compressor);
    reverbNode.connect(sfxWetGain);
    sfxWetGain.connect(compressor);

    musicFilter.connect(musicGain);
    musicGain.connect(compressor);

    compressor.connect(masterGain);
    masterGain.connect(audioCtx.destination);

    createNoiseBuffers(audioCtx);
  } catch {
    audioCtx = null;
  }
  return audioCtx;
}

async function loadOptionalSamples() {
  if (sampleManifestLoaded || typeof fetch !== 'function') return;
  sampleManifestLoaded = true;
  const ctx = ensureContext();
  if (!ctx) return;

  const files = typeof window !== 'undefined' && window.__MAZE_SOUND_FILES__ && typeof window.__MAZE_SOUND_FILES__ === 'object'
    ? window.__MAZE_SOUND_FILES__
    : {};
  const entries = Object.entries(files);
  if (entries.length === 0) return;

  await Promise.all(
    entries.map(async ([key, filename]) => {
      if (!filename || typeof filename !== 'string') return;
      try {
        const safeName = filename.replace(/^\.?\//, '');
        const audioRes = await fetch(`./sounds/${safeName}`);
        if (!audioRes.ok) return;
        const arr = await audioRes.arrayBuffer();
        sampleBuffers[key] = await ctx.decodeAudioData(arr);
      } catch {
        // Silently fall back to procedural synthesis for this key
      }
    }),
  );
}

function routeOut(node, pan = 0, vol = 1, wetScale = 1.0, saturate = false) {
  const ctx = ensureContext();
  if (!ctx || !sfxDryGain) return;

  let head = node;
  if (saturate && driveCurve && typeof ctx.createWaveShaper === 'function') {
    const shaper = ctx.createWaveShaper();
    shaper.curve = driveCurve;
    shaper.oversample = '2x';
    head.connect(shaper);
    head = shaper;
  }

  const g = ctx.createGain();
  g.gain.value = Math.max(0, vol * getBalanceValue('AUDIO_CONFIG.sfxVolume', AUDIO_CONFIG.sfxVolume));
  head.connect(g);

  let outNode = g;
  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(panner);
    outNode = panner;
  }

  outNode.connect(sfxDryGain);
  if (reverbNode && wetScale > 0.01) {
    if (wetScale >= 0.99) {
      outNode.connect(reverbNode);
    } else {
      const wg = ctx.createGain();
      wg.gain.value = wetScale;
      outNode.connect(wg);
      wg.connect(reverbNode);
    }
  }
}

function playSampleIfLoaded(key, vol = 0.7, pan = 0, rateJitter = 0.05, wetScale = 0.9) {
  const ctx = ensureContext();
  const buf = sampleBuffers[key];
  if (!ctx || ctx.state !== 'running' || muted || !buf) return false;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const ps = Math.max(0.45, Math.min(2.0, pitchScale));
  src.playbackRate.value = ps * (rateJitter > 0 ? jitter(rateJitter) : 1);
  routeOut(src, pan, vol, wetScale, false);
  src.start(ctx.currentTime);
  return true;
}

function playTone({
  f0 = 220,
  f1 = f0,
  dur = 0.16,
  type = 'sine',
  vol = 0.25,
  pan = 0,
  delay = 0,
  attack = 0.008,
  filterFreq = 0,
  filterType = 'lowpass',
  wet = 0.75,
  saturate = false,
  rateVar = 0.05,
}) {
  const ctx = ensureContext();
  if (!ctx || ctx.state !== 'running' || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = type;
  const ps = Math.max(0.45, Math.min(2.0, pitchScale)) * (rateVar > 0 ? jitter(rateVar) : 1);
  osc.frequency.setValueAtTime(Math.max(22, f0 * ps), t0);
  if (f1 !== f0) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(22, f1 * ps), t0 + dur);
  }
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(Math.max(0.001, vol), t0 + Math.min(attack, dur * 0.45));
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  let tail = env;
  osc.connect(env);
  if (filterFreq > 0) {
    const flt = ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(Math.max(40, filterFreq * pitchScale), t0);
    env.connect(flt);
    tail = flt;
  }
  routeOut(tail, pan, 1, wet, saturate);
  osc.start(t0);
  osc.stop(t0 + dur + 0.03);
}

function playNoiseLayer({
  kind = 'pink',
  dur = 0.14,
  f0 = 900,
  f1 = 0,
  q = 1.0,
  filterType = 'bandpass',
  vol = 0.25,
  pan = 0,
  delay = 0,
  attack = 0.004,
  wet = 0.9,
  saturate = false,
  rateVar = 0.06,
}) {
  const ctx = ensureContext();
  const buf = kind === 'white' ? whiteNoiseBuffer : kind === 'brown' ? brownNoiseBuffer : pinkNoiseBuffer;
  if (!ctx || ctx.state !== 'running' || muted || !buf) return;
  const t0 = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  const ps = Math.max(0.45, Math.min(2.0, pitchScale)) * (rateVar > 0 ? jitter(rateVar) : 1);
  filter.frequency.setValueAtTime(Math.max(45, f0 * ps), t0);
  if (f1 > 0) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(45, f1 * ps), t0 + dur);
  }
  filter.Q.value = q;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(Math.max(0.001, vol), t0 + Math.min(attack, dur * 0.4));
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  src.connect(filter);
  filter.connect(env);
  routeOut(env, pan, 1, wet, saturate);
  src.start(t0, Math.random() * 0.7, dur + 0.04);
}

function stereoFor(sourcePos, listener) {
  if (!sourcePos || !listener) return { pan: 0, gain: 1 };
  const maxD = getBalanceValue('AUDIO_CONFIG.maxHearingDist', AUDIO_CONFIG.maxHearingDist);
  return computeStereoParams(listener, sourcePos, maxD);
}

export function init() {
  return { muted, musicMode, pitchScale };
}

export function unlock() {
  const ctx = ensureContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  loadOptionalSamples();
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

export function refreshLiveAudioParams() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  if (masterGain) {
    masterGain.gain.setTargetAtTime(
      muted ? 0 : getBalanceValue('AUDIO_CONFIG.masterVolume', AUDIO_CONFIG.masterVolume),
      now,
      0.03,
    );
  }
  if (sfxWetGain) {
    sfxWetGain.gain.setTargetAtTime(
      getBalanceValue('AUDIO_CONFIG.reverbMix', AUDIO_CONFIG.reverbMix ?? 0.34),
      now,
      0.04,
    );
  }
  if (musicGain) {
    musicGain.gain.setTargetAtTime(
      getBalanceValue('AUDIO_CONFIG.musicVolume', AUDIO_CONFIG.musicVolume),
      now,
      0.04,
    );
  }
}

export function playPlayerStep(crouched = false) {
  const vol = crouched ? 0.16 : 0.44;
  if (playSampleIfLoaded('step_player', vol, 0, 0.07, 0.55)) return;
  // Punchy stone boot thump + gritty scuff + light heel tap
  playTone({ f0: crouched ? 92 : 118, f1: 38, dur: 0.095, type: 'sine', vol: vol * 0.9, attack: 0.005, wet: 0.45, rateVar: 0.08 });
  playNoiseLayer({ kind: 'pink', dur: 0.08, f0: crouched ? 380 : 540, f1: 240, q: 0.9, vol: vol * 0.65, wet: 0.65, rateVar: 0.09 });
  playNoiseLayer({ kind: 'white', dur: 0.025, f0: 1900, q: 1.5, vol: vol * 0.22, wet: 0.4, delay: 0.005 });
}

export function playBotStep(type, pos, listener) {
  const { pan, gain } = stereoFor(pos, listener);
  if (gain <= 0.03) return;
  const sampleKey = type === 'elite' ? 'step_elite' : type === 'hunter' ? 'step_hunter' : 'step_scout';
  if (playSampleIfLoaded(sampleKey, 0.55 * gain, pan, 0.07, 0.95)) return;

  if (type === 'scout') {
    // Crisp mechanical double servo clack + hiss
    playTone({ f0: 360, f1: 165, dur: 0.06, type: 'triangle', vol: 0.22 * gain, pan, filterFreq: 1400, wet: 0.7, rateVar: 0.08 });
    playNoiseLayer({ kind: 'pink', dur: 0.05, f0: 1600, q: 1.8, vol: 0.19 * gain, pan, wet: 0.75 });
    playTone({ f0: 290, f1: 130, dur: 0.045, type: 'triangle', vol: 0.13 * gain, pan, delay: 0.045, filterFreq: 1200, wet: 0.6 });
  } else if (type === 'hunter') {
    // Tactical medium mech thud + hydraulic servo whine
    playTone({ f0: 145, f1: 48, dur: 0.13, type: 'sine', vol: 0.42 * gain, pan, wet: 0.95, saturate: true });
    playNoiseLayer({ kind: 'brown', dur: 0.11, f0: 380, f1: 120, filterType: 'lowpass', vol: 0.34 * gain, pan, wet: 0.9 });
    playNoiseLayer({ kind: 'pink', dur: 0.07, f0: 1250, f1: 720, q: 2.2, vol: 0.18 * gain, pan, delay: 0.02, wet: 0.7 });
  } else {
    // Heavy industrial Elite STOMP + metallic armor clank
    playTone({ f0: 88, f1: 28, dur: 0.26, type: 'sine', vol: 0.68 * gain, pan, wet: 1.15, saturate: true });
    playNoiseLayer({ kind: 'brown', dur: 0.22, f0: 240, f1: 70, filterType: 'lowpass', vol: 0.52 * gain, pan, wet: 1.1, saturate: true });
    playNoiseLayer({ kind: 'white', dur: 0.06, f0: 1100, q: 2.4, vol: 0.16 * gain, pan, delay: 0.015, wet: 0.9 });
  }
}

export function playWeaponFire(weaponId, pos = null, listener = null) {
  const { pan, gain } = pos && listener ? stereoFor(pos, listener) : { pan: 0, gain: 1 };
  if (gain <= 0.03) return;
  if (playSampleIfLoaded(weaponId, 0.75 * gain, pan, 0.05, 1.0)) return;

  if (weaponId === 'club') {
    // Deep swept plasma baton whoosh + sub hum
    playNoiseLayer({ kind: 'pink', dur: 0.19, f0: 240, f1: 980, q: 1.5, vol: 0.36 * gain, pan, wet: 0.8 });
    playNoiseLayer({ kind: 'pink', dur: 0.14, f0: 980, f1: 180, q: 1.3, vol: 0.26 * gain, pan, delay: 0.07, wet: 0.7 });
    playTone({ f0: 135, f1: 72, dur: 0.2, type: 'sawtooth', vol: 0.2 * gain, pan, filterFreq: 420, wet: 0.6 });
  } else if (weaponId === 'pistol') {
    // Saturated sub-punch + crisp white crack + pink body + slide click
    playTone({ f0: 158, f1: 42, dur: 0.14, type: 'sine', vol: 0.56 * gain, pan, attack: 0.003, wet: 0.85, saturate: true });
    playNoiseLayer({ kind: 'white', dur: 0.085, f0: 1850, f1: 680, q: 0.85, vol: 0.44 * gain, pan, attack: 0.002, wet: 1.0, saturate: true });
    playNoiseLayer({ kind: 'pink', dur: 0.18, f0: 660, f1: 180, q: 0.75, vol: 0.42 * gain, pan, attack: 0.003, wet: 1.1 });
    playNoiseLayer({ kind: 'white', dur: 0.025, f0: 2600, q: 3.0, vol: 0.16 * gain, pan, delay: 0.06, wet: 0.45 });
  } else if (weaponId === 'mg') {
    // Tight punchy auto-rifle bark + gritty transient + bolt clack
    playTone({ f0: 138, f1: 48, dur: 0.095, type: 'sine', vol: 0.48 * gain, pan, attack: 0.003, wet: 0.75, saturate: true });
    playNoiseLayer({ kind: 'pink', dur: 0.11, f0: 1180, f1: 310, q: 0.9, vol: 0.46 * gain, pan, attack: 0.002, wet: 0.95, saturate: true });
    playNoiseLayer({ kind: 'white', dur: 0.035, f0: 2300, q: 1.4, vol: 0.28 * gain, pan, attack: 0.001, wet: 0.65 });
  } else if (weaponId === 'laser') {
    // Warm detuned low-passed sci-fi pulse + filtered shimmer (no harsh beep!)
    playTone({ f0: 215, f1: 155, dur: 0.14, type: 'sawtooth', vol: 0.24 * gain, pan, filterFreq: 950, wet: 0.85, saturate: true });
    playTone({ f0: 221, f1: 160, dur: 0.14, type: 'sawtooth', vol: 0.2 * gain, pan, filterFreq: 950, wet: 0.85 });
    playNoiseLayer({ kind: 'pink', dur: 0.12, f0: 2100, f1: 900, q: 2.2, vol: 0.18 * gain, pan, wet: 0.95 });
  } else if (weaponId === 'railgun') {
    // Massive electromagnetic thunderclap + sub-drop
    playTone({ f0: 160, f1: 28, dur: 0.55, type: 'sine', vol: 0.72 * gain, pan, attack: 0.004, wet: 1.25, saturate: true });
    playTone({ f0: 520, f1: 95, dur: 0.36, type: 'sawtooth', vol: 0.34 * gain, pan, filterFreq: 1800, wet: 1.2, saturate: true });
    playNoiseLayer({ kind: 'white', dur: 0.32, f0: 2400, f1: 420, q: 0.7, vol: 0.45 * gain, pan, wet: 1.3, saturate: true });
  }
}

export function playRicochet(pos = null, listener = null) {
  const { pan, gain } = pos && listener ? stereoFor(pos, listener) : { pan: 0, gain: 1 };
  if (gain <= 0.03) return;
  if (playSampleIfLoaded('ricochet', 0.65 * gain, pan, 0.09, 0.95)) return;
  playTone({ f0: 1950, f1: 680, dur: 0.19, type: 'sine', vol: 0.22 * gain, pan, wet: 1.0, rateVar: 0.12 });
  playTone({ f0: 2650, f1: 1120, dur: 0.12, type: 'triangle', vol: 0.12 * gain, pan, filterFreq: 3200, wet: 0.9, rateVar: 0.1 });
  playNoiseLayer({ kind: 'white', dur: 0.055, f0: 3200, q: 2.0, vol: 0.18 * gain, pan, wet: 0.85 });
}

export function playWallHit(destroyed = false, pos = null, listener = null) {
  const { pan, gain } = pos && listener ? stereoFor(pos, listener) : { pan: 0, gain: 1 };
  if (gain <= 0.03) return;
  if (destroyed) {
    if (playSampleIfLoaded('brick_break', 0.8 * gain, pan, 0.08, 1.1)) return;
    // Deep masonry shatter + 5 staggered randomized rubble bursts
    playTone({ f0: 105, f1: 28, dur: 0.34, type: 'sine', vol: 0.56 * gain, pan, wet: 1.2, saturate: true });
    playNoiseLayer({ kind: 'brown', dur: 0.32, f0: 340, f1: 90, filterType: 'lowpass', vol: 0.48 * gain, pan, wet: 1.2, saturate: true });
    const clatters = [0.02, 0.07, 0.13, 0.2, 0.29];
    clatters.forEach((delay, idx) => {
      playNoiseLayer({
        kind: 'pink',
        dur: 0.09 + (idx % 2) * 0.05,
        f0: 620 + Math.random() * 680,
        q: 1.8,
        vol: (0.28 - idx * 0.035) * gain,
        pan,
        delay,
        wet: 1.0,
        rateVar: 0.12,
      });
    });
  } else {
    if (playSampleIfLoaded('brick_hit', 0.5 * gain, pan, 0.1, 0.7)) return;
    playTone({ f0: 120, f1: 58, dur: 0.07, type: 'sine', vol: 0.22 * gain, pan, wet: 0.65 });
    playNoiseLayer({ kind: 'pink', dur: 0.075, f0: 760, f1: 280, q: 1.4, vol: 0.22 * gain, pan, wet: 0.75 });
  }
}

export function playBotAlert(type, pos, listener) {
  const { pan, gain } = stereoFor(pos, listener);
  if (gain <= 0.03) return;
  if (playSampleIfLoaded('bot_alert', 0.55 * gain, pan, 0.06, 0.85)) return;
  const f = type === 'elite' ? 320 : type === 'hunter' ? 390 : 460;
  // Warm filtered radar lock-on servo sweep
  playTone({ f0: f * 0.75, f1: f * 1.45, dur: 0.19, type: 'sawtooth', vol: 0.18 * gain, pan, filterFreq: 1300, wet: 0.9 });
  playNoiseLayer({ kind: 'pink', dur: 0.12, f0: 1100, f1: 2200, q: 2.5, vol: 0.1 * gain, pan, wet: 0.85 });
}

export function playBotDestroyed(type, pos, listener) {
  const { pan, gain } = stereoFor(pos, listener);
  if (gain <= 0.03) return;
  if (playSampleIfLoaded('bot_destroy', 0.85 * gain, pan, 0.07, 1.2)) return;
  const heavy = type === 'elite';
  playTone({ f0: heavy ? 110 : 145, f1: 24, dur: heavy ? 0.58 : 0.42, type: 'sine', vol: 0.68 * gain, pan, wet: 1.25, saturate: true });
  playNoiseLayer({ kind: 'brown', dur: heavy ? 0.55 : 0.38, f0: 420, f1: 80, filterType: 'lowpass', vol: 0.58 * gain, pan, wet: 1.25, saturate: true });
  playNoiseLayer({ kind: 'white', dur: 0.22, f0: 1500, f1: 350, q: 1.1, vol: 0.32 * gain, pan, delay: 0.02, wet: 1.1 });
  playTone({ f0: 480, f1: 90, dur: 0.28, type: 'sawtooth', vol: 0.2 * gain, pan, filterFreq: 900, delay: 0.05, wet: 1.0 });
}

export function playSpawnerSpawn(pos, listener) {
  const { pan, gain } = stereoFor(pos, listener);
  if (gain <= 0.03) return;
  if (playSampleIfLoaded('spawner_spawn', 0.65 * gain, pan, 0.05, 1.0)) return;
  // Deep hydraulic turbine spin-up + pneumatic drop
  playTone({ f0: 95, f1: 290, dur: 0.2, type: 'sawtooth', vol: 0.24 * gain, pan, filterFreq: 850, wet: 1.0, saturate: true });
  playTone({ f0: 260, f1: 58, dur: 0.26, type: 'sine', vol: 0.38 * gain, pan, delay: 0.16, wet: 1.0, saturate: true });
  playNoiseLayer({ kind: 'pink', dur: 0.18, f0: 1400, f1: 420, q: 1.6, vol: 0.24 * gain, pan, delay: 0.12, wet: 0.9 });
}

export function playPickup(kind, coreIndex = 0) {
  const key = kind === 'core' ? 'pickup_core' : 'pickup_item';
  if (playSampleIfLoaded(key, 0.55, 0, 0.04, 0.75)) return;
  if (kind === 'core') {
    const base = 246.94 + coreIndex * 22;
    playTone({ f0: base, f1: base * 1.01, dur: 0.28, type: 'triangle', vol: 0.24, filterFreq: 1600, wet: 1.1, rateVar: 0 });
    playTone({ f0: base * 1.5, f1: base * 1.51, dur: 0.34, type: 'sine', vol: 0.22, delay: 0.09, wet: 1.2, rateVar: 0 });
    playTone({ f0: base * 2.0, f1: base * 2.02, dur: 0.42, type: 'sine', vol: 0.16, delay: 0.16, wet: 1.25, rateVar: 0 });
  } else if (kind === 'dispenser') {
    playTone({ f0: 185, f1: 310, dur: 0.16, type: 'triangle', vol: 0.22, filterFreq: 1100, wet: 0.8 });
    playNoiseLayer({ kind: 'pink', dur: 0.12, f0: 1600, f1: 900, q: 1.8, vol: 0.16, delay: 0.08, wet: 0.7 });
  } else {
    playTone({ f0: 330, f1: 494, dur: 0.14, type: 'triangle', vol: 0.2, filterFreq: 1500, wet: 0.85, rateVar: 0.02 });
    playTone({ f0: 494, f1: 659, dur: 0.2, type: 'sine', vol: 0.16, delay: 0.07, wet: 0.9, rateVar: 0.02 });
  }
}

export function playCountdownAlarm(urgent = false) {
  playTone({
    f0: urgent ? 580 : 440,
    f1: urgent ? 410 : 350,
    dur: urgent ? 0.18 : 0.26,
    type: 'sawtooth',
    vol: urgent ? 0.2 : 0.14,
    filterFreq: urgent ? 1200 : 850,
    wet: 1.0,
    rateVar: 0,
  });
}

export function playTrackerPing(intensity = 0.5) {
  const v = 0.07 + intensity * 0.11;
  playTone({ f0: 780 + intensity * 260, f1: 620 + intensity * 200, dur: 0.08, type: 'sine', vol: v, wet: 0.75, rateVar: 0.01 });
}

export function playPlayerHit(heavy = false) {
  if (playSampleIfLoaded('player_hit', heavy ? 0.85 : 0.65, 0, 0.06, 0.7)) return;
  playTone({ f0: heavy ? 112 : 140, f1: 32, dur: heavy ? 0.3 : 0.18, type: 'sine', vol: heavy ? 0.68 : 0.52, wet: 0.75, saturate: true });
  playNoiseLayer({ kind: 'brown', dur: heavy ? 0.26 : 0.16, f0: 360, f1: 95, filterType: 'lowpass', vol: heavy ? 0.55 : 0.4, wet: 0.8, saturate: true });
  playNoiseLayer({ kind: 'pink', dur: 0.09, f0: 1200, q: 1.0, vol: 0.22, wet: 0.6 });
  lastShockTime = heavy ? 0.45 : 0.15;
}

export function playPlayerDeath() {
  if (playSampleIfLoaded('player_death', 0.9, 0, 0, 1.1)) return;
  playTone({ f0: 145, f1: 28, dur: 0.95, type: 'sawtooth', vol: 0.34, filterFreq: 520, wet: 1.3, saturate: true, rateVar: 0 });
  playTone({ f0: 108, f1: 22, dur: 1.15, type: 'sine', vol: 0.52, delay: 0.05, wet: 1.3, saturate: true, rateVar: 0 });
  playNoiseLayer({ kind: 'brown', dur: 0.78, f0: 260, f1: 60, filterType: 'lowpass', vol: 0.44, delay: 0.04, wet: 1.3 });
}

export function playVictory() {
  if (playSampleIfLoaded('victory', 0.8, 0, 0, 1.1)) return;
  const chord = [220, 277.18, 329.63, 440];
  chord.forEach((f, idx) => {
    playTone({ f0: f, f1: f * 1.005, dur: 0.68, type: 'triangle', vol: 0.2, filterFreq: 1600, delay: idx * 0.12, wet: 1.3, rateVar: 0 });
  });
}

export function playLadderStep() {
  if (playSampleIfLoaded('ladder_step', 0.55, 0, 0.08, 0.5)) return;
  playTone({ f0: 360, f1: 210, dur: 0.075, type: 'triangle', vol: 0.18, filterFreq: 1500, wet: 0.6, rateVar: 0.08 });
  playNoiseLayer({ kind: 'pink', dur: 0.055, f0: 1900, f1: 720, q: 2.2, vol: 0.16, wet: 0.55 });
}

export function playSwitchActivate() {
  if (playSampleIfLoaded('switch_activate', 0.8, 0, 0.02, 0.9)) return;
  playTone({ f0: 160, f1: 420, dur: 0.18, type: 'sawtooth', vol: 0.22, filterFreq: 1100, wet: 0.9, saturate: true });
  playTone({ f0: 110, f1: 58, dur: 0.26, type: 'square', vol: 0.26, delay: 0.14, filterFreq: 680, wet: 1.0 });
  playTone({ f0: 523.25, f1: 659.25, dur: 0.24, type: 'sine', vol: 0.18, delay: 0.22, wet: 1.0 });
  playNoiseLayer({ kind: 'brown', dur: 0.22, f0: 480, f1: 120, filterType: 'lowpass', vol: 0.34, delay: 0.12, wet: 0.9 });
}

export function playFallLand(heavy = true) {
  if (playSampleIfLoaded('fall_land', heavy ? 0.9 : 0.6, 0, 0.04, 0.8)) return;
  playTone({ f0: heavy ? 118 : 145, f1: 30, dur: heavy ? 0.34 : 0.18, type: 'sine', vol: heavy ? 0.72 : 0.42, wet: 0.85, saturate: true });
  playNoiseLayer({ kind: 'brown', dur: heavy ? 0.28 : 0.14, f0: 420, f1: 80, filterType: 'lowpass', vol: heavy ? 0.58 : 0.3, wet: 0.9, saturate: true });
}

function playMusicDrone(freq, dur, vol, wave = 'sawtooth', cutoff = 280) {
  const ctx = ensureContext();
  if (!ctx || ctx.state !== 'running' || muted || !musicGain || !musicFilter) return;
  const t0 = ctx.currentTime;
  const ps = Math.max(0.45, Math.min(2.0, pitchScale));
  musicFilter.frequency.setTargetAtTime(cutoff * ps, t0, 0.12);

  for (const detune of [-7, 7]) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(Math.max(28, freq * ps), t0);
    osc.detune.value = detune;
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(vol * 0.5, t0 + Math.min(0.18, dur * 0.35));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(env);
    env.connect(musicFilter);
    osc.start(t0);
    osc.stop(t0 + dur + 0.06);
  }
}

export function update(dt, ctx = {}) {
  const clampedDt = Math.min(Math.max(dt || 0, 0), 0.05);
  if (lastShockTime > 0) lastShockTime = Math.max(0, lastShockTime - clampedDt);

  if (ctx.paused || muted || !audioCtx || audioCtx.state !== 'running') return;

  // Dark filtered sci-fi ambient pad (explore) vs driving industrial sub pulse (countdown)
  if (musicMode !== 'off') {
    const isCountdown = musicMode === 'countdown' || Boolean(ctx.countdownActive);
    const beatInterval = isCountdown ? 0.25 : 1.45;
    musicTimer -= clampedDt;
    if (musicTimer <= 0) {
      musicTimer = beatInterval;
      if (isCountdown) {
        const urgentBass = [55, 55, 65.41, 49, 55, 73.42, 65.41, 49];
        const f = urgentBass[musicBeat % urgentBass.length];
        playMusicDrone(f, 0.22, 0.38, 'sawtooth', 520);
        if (musicBeat % 2 === 0) {
          playTone({ f0: 95, f1: 36, dur: 0.14, type: 'sine', vol: 0.26, wet: 0.5, saturate: true, rateVar: 0 });
        }
      } else {
        const exploreDrones = [55, 49, 65.41, 41.2];
        const f = exploreDrones[musicBeat % exploreDrones.length];
        playMusicDrone(f, 1.55, 0.34, 'sawtooth', 260);
      }
      musicBeat++;
    }
  }

  // Countdown periodic alarm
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

  // Deep rhythmic heartbeat below 25% HP
  const hpRatio = ctx.playerState && ctx.playerState.maxHp > 0
    ? ctx.playerState.hp / ctx.playerState.maxHp
    : 1;
  const hbThreshold = getBalanceValue('AUDIO_CONFIG.heartbeatHpRatio', AUDIO_CONFIG.heartbeatHpRatio);
  if (hpRatio > 0 && hpRatio <= hbThreshold) {
    heartbeatTimer -= clampedDt;
    if (heartbeatTimer <= 0) {
      heartbeatTimer = 0.52 + hpRatio * 1.1;
      playTone({ f0: 68, f1: 34, dur: 0.15, type: 'sine', vol: 0.44, wet: 0.35, rateVar: 0 });
      playTone({ f0: 60, f1: 30, dur: 0.14, type: 'sine', vol: 0.3, delay: 0.16, wet: 0.35, rateVar: 0 });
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
