import { useEffect, useRef, useState } from 'react';
import type { Phase } from './protocol';

type Cue = 'tap' | 'count' | 'start' | 'winner' | 'end';

let context: AudioContext | undefined;
let noise: AudioBuffer | undefined;

export function prepareGameAudio() {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume().catch(() => {});
    return context;
  } catch {
    return undefined;
  }
}

function noiseBuffer(audio: AudioContext) {
  if (!noise) {
    noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const sparkle = Math.random() < .005 ? 1 : .42;
      samples[i] = (Math.random() * 2 - 1) * sparkle;
    }
  }
  return noise;
}

function crackle(audio: AudioContext, loop = false) {
  const source = audio.createBufferSource();
  const filter = audio.createBiquadFilter();
  const gain = audio.createGain();
  const now = audio.currentTime;
  source.buffer = noiseBuffer(audio);
  source.loop = loop;
  filter.type = loop ? 'bandpass' : 'highpass';
  filter.frequency.value = loop ? 1350 : 1120;
  gain.gain.value = loop ? .13 : .21;
  if (!loop) gain.gain.exponentialRampToValueAtTime(.001, now + .105);
  source.connect(filter).connect(gain).connect(audio.destination);
  source.start(now, Math.random());
  if (!loop) source.stop(now + .11);
  return () => {
    gain.gain.setTargetAtTime(0, audio.currentTime, .06);
    source.stop(audio.currentTime + .23);
  };
}

function chime(audio: AudioContext, notes: number[], volume: number, spacing = .12) {
  notes.forEach((frequency, index) => {
    const onset = audio.currentTime + index * spacing;
    const note = audio.createOscillator();
    const gain = audio.createGain();
    note.type = 'sine';
    note.frequency.value = frequency;
    gain.gain.setValueAtTime(.001, onset);
    gain.gain.exponentialRampToValueAtTime(volume, onset + .013);
    gain.gain.exponentialRampToValueAtTime(.001, onset + .32);
    note.connect(gain).connect(audio.destination);
    note.start(onset);
    note.stop(onset + .33);
  });
}

function play(audio: AudioContext, cue: Cue) {
  if (cue === 'tap') crackle(audio);
  if (cue === 'count') chime(audio, [590], .10);
  if (cue === 'start') chime(audio, [659, 880], .13);
  if (cue === 'winner') chime(audio, [523, 659, 784, 1047], .15);
  if (cue === 'end') chime(audio, [587, 392], .09);
}

export function useGameAudio(phase: Phase | undefined, seconds: number, winner: boolean, guest = false) {
  const [enabled, setEnabled] = useState(guest);
  const [ready, setReady] = useState(() => context !== undefined);
  const lastTapSound = useRef(-Infinity);
  const previous = useRef<{ phase: Phase | undefined; seconds: number }>({ phase, seconds });

  function prepare() {
    const audio = prepareGameAudio();
    if (audio) setReady(true);
    return audio;
  }

  function toggle() {
    const next = !enabled;
    if (next) prepare();
    setEnabled(next);
  }

  function tap() {
    if (!enabled) return;
    const audio = prepare();
    if (audio && audio.currentTime - lastTapSound.current >= .04) {
      lastTapSound.current = audio.currentTime;
      play(audio, 'tap');
    }
  }

  useEffect(() => {
    const last = previous.current;
    previous.current = { phase, seconds };
    if (!enabled || !ready || !context) return;
    if (phase === 'countdown' && seconds > 0 && (last.phase !== phase || last.seconds !== seconds)) play(context, 'count');
    if (phase === 'playing' && last.phase === 'countdown') play(context, 'start');
    if (phase === 'finished' && last.phase && last.phase !== 'finished') play(context, winner ? 'winner' : 'end');
  }, [enabled, ready, phase, seconds, winner]);

  useEffect(() => {
    if (enabled && ready && phase === 'playing' && context) return crackle(context, true);
  }, [enabled, ready, phase]);

  return { enabled, toggle, tap };
}
