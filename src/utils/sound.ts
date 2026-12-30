import type { AlarmSoundId } from '../types';

const DEFAULT_MP3_URL = '/assets/aistudio/Plankton_Aughhhhh_-_Funny_MEME_Sound_Effect_0c506e97.mp3';

export const BUILTIN_ALARM_OPTIONS: Array<{ id: AlarmSoundId; label: string; desc: string }> = [
  { id: 'plankton', label: 'Alarm Klasik (MP3)', desc: 'Suara notifikasi bawaan Si Pencatat' },
  { id: 'chime', label: 'Lonceng Lembut', desc: 'Nada lonceng harmonis berulang' },
  { id: 'digital', label: 'Beep Digital', desc: 'Bunyi timer digital yang jelas' },
  { id: 'soft', label: 'Akord Tenang', desc: 'Alunan pengingat lembut tidak mengagetkan' },
];

let sharedAudio: HTMLAudioElement | null = null;
let sharedAudioUrl = '';
let fallbackCtx: AudioContext | null = null;
let synthInterval: number | null = null;
let audioUnlocked = false;
let currentSoundId: AlarmSoundId = 'plankton';
let currentCustomUrl: string | null = null;

export function configureAlarmSound(soundId: AlarmSoundId, customUrl?: string | null): void {
  currentSoundId = soundId;
  currentCustomUrl = customUrl ?? null;
}

function getFallbackContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!fallbackCtx) {
    fallbackCtx = new AudioCtx();
  }
  return fallbackCtx;
}

function getAudioElement(url: string): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudio || sharedAudioUrl !== url) {
    if (sharedAudio) {
      try {
        sharedAudio.pause();
      } catch {
        // Ignore
      }
    }
    const el = new Audio(url);
    el.preload = 'auto';
    el.loop = true;
    el.volume = 1;
    sharedAudio = el;
    sharedAudioUrl = url;
  }
  return sharedAudio;
}

function playSynthOnce(mode: 'chime' | 'digital' | 'soft'): void {
  const ctx = getFallbackContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  const now = ctx.currentTime;

  if (mode === 'chime') {
    [880, 1174.66, 1318.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + idx * 0.14 + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.7);
    });
    return;
  }

  if (mode === 'digital') {
    for (let i = 0; i < 3; i++) {
      const start = now + i * 0.18;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(1046.5, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.09, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.13);
    }
    return;
  }

  // soft chord
  [523.25, 659.25, 783.99].forEach((freq) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.9);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.95);
  });
}

export function unlockAudio(): void {
  if (audioUnlocked) return;
  const el = getAudioElement(DEFAULT_MP3_URL);
  if (!el) return;
  el.load();
  const prevMuted = el.muted;
  el.muted = true;
  el.play()
    .then(() => {
      el.pause();
      el.currentTime = 0;
      el.muted = prevMuted;
      audioUnlocked = true;
    })
    .catch(() => {
      el.muted = prevMuted;
    });
}

export function stopNotificationSound(): void {
  if (synthInterval !== null) {
    window.clearInterval(synthInterval);
    synthInterval = null;
  }
  if (!sharedAudio) return;
  try {
    sharedAudio.pause();
    sharedAudio.currentTime = 0;
  } catch {
    // Ignore
  }
}

export function playDingSound(_repeat = 1, overrideId?: AlarmSoundId, overrideCustomUrl?: string | null): void {
  stopNotificationSound();
  const id = overrideId ?? currentSoundId;
  const customUrl = overrideCustomUrl !== undefined ? overrideCustomUrl : currentCustomUrl;

  if (id === 'chime' || id === 'digital' || id === 'soft') {
    playSynthOnce(id);
    synthInterval = window.setInterval(() => playSynthOnce(id), 1500);
    return;
  }

  const targetUrl = id === 'custom' && customUrl ? customUrl : DEFAULT_MP3_URL;
  const el = getAudioElement(targetUrl);
  if (!el) {
    playSynthOnce('chime');
    return;
  }

  try {
    el.pause();
    el.currentTime = 0;
    el.loop = true;
    el.muted = false;
    el.volume = 1;
    const p = el.play();
    if (p !== undefined) {
      p.catch(() => {
        playSynthOnce('chime');
      });
    }
  } catch {
    playSynthOnce('chime');
  }
}
