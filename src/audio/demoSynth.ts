import { TrackMeta, VibeId } from '../types';
import { hashBuffer } from '../p2p/storage';

interface DemoSpec {
  id: string;
  title: string;
  artist: string;
  vibe: Exclude<VibeId, 'all'>;
  bpm: number;
  durationSec: number;
  coverGradient: string;
  chords: number[][];
  bass: number[];
  arp: number[];
  style: 'synthwave' | 'lofi' | 'ambient' | 'house' | 'rain';
}

const DEMO_SPECS: DemoSpec[] = [
  {
    id: 'demo-night-drive',
    title: 'Neon Highway (P2P Seed)',
    artist: 'SeedWave Synth',
    vibe: 'night',
    bpm: 112,
    durationSec: 28,
    coverGradient: 'linear-gradient(145deg, #ff4d1a 0%, #991b1b 55%, #12090b 100%)',
    chords: [
      [220.0, 261.63, 329.63, 392.0], // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 349.23], // G7
      [164.81, 196.0, 246.94, 293.66], // Em7
    ],
    bass: [110.0, 87.31, 98.0, 82.41],
    arp: [440, 523.25, 659.25, 523.25, 587.33, 493.88, 392.0, 440],
    style: 'synthwave',
  },
  {
    id: 'demo-deep-focus',
    title: 'Orbital Glass',
    artist: 'Nordic Pulse',
    vibe: 'focus',
    bpm: 92,
    durationSec: 30,
    coverGradient: 'linear-gradient(145deg, #52525b 0%, #18181b 58%, #ff4d1a 100%)',
    chords: [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0], // Am7
      [293.66, 349.23, 440.0, 523.25], // Dm7
      [196.0, 246.94, 329.63, 392.0], // G6
    ],
    bass: [130.81, 110.0, 146.83, 98.0],
    arp: [523.25, 659.25, 783.99, 659.25, 587.33, 523.25, 440.0, 493.88],
    style: 'ambient',
  },
  {
    id: 'demo-sunset-chill',
    title: 'Velvet Rooftop',
    artist: 'Koto & Tape',
    vibe: 'chill',
    bpm: 84,
    durationSec: 28,
    coverGradient: 'linear-gradient(145deg, #f59e0b 0%, #ea580c 52%, #1c0f0a 100%)',
    chords: [
      [233.08, 293.66, 349.23, 440.0], // Bbmaj7
      [196.0, 233.08, 293.66, 349.23], // Gm7
      [261.63, 311.13, 392.0, 466.16], // Cm7
      [174.61, 220.0, 261.63, 311.13], // F7
    ],
    bass: [116.54, 98.0, 130.81, 87.31],
    arp: [466.16, 587.33, 523.25, 440.0, 392.0, 466.16, 523.25, 349.23],
    style: 'lofi',
  },
  {
    id: 'demo-cyber-energy',
    title: 'Hyperion Drift',
    artist: 'Mesh Runner',
    vibe: 'energy',
    bpm: 126,
    durationSec: 26,
    coverGradient: 'linear-gradient(145deg, #ef4444 0%, #7f1d1d 55%, #09090b 100%)',
    chords: [
      [246.94, 293.66, 369.99, 440.0], // Bm7
      [196.0, 246.94, 293.66, 369.99], // Gmaj7
      [293.66, 369.99, 440.0, 493.88], // D6
      [220.0, 277.18, 329.63, 440.0], // A
    ],
    bass: [123.47, 98.0, 146.83, 110.0],
    arp: [493.88, 587.33, 739.99, 880.0, 739.99, 587.33, 659.25, 554.37],
    style: 'house',
  },
  {
    id: 'demo-rainy-window',
    title: 'Midnight Tram & Rain',
    artist: 'Atelier 04',
    vibe: 'rain',
    bpm: 76,
    durationSec: 30,
    coverGradient: 'linear-gradient(145deg, #d97706 0%, #451a03 55%, #0a0a0c 100%)',
    chords: [
      [207.65, 246.94, 311.13, 392.0], // Abm7
      [164.81, 207.65, 246.94, 311.13], // Emaj7
      [185.0, 220.0, 277.18, 329.63], // F#m7
      [246.94, 311.13, 369.99, 440.0], // B7
    ],
    bass: [103.83, 82.41, 92.5, 123.47],
    arp: [415.3, 493.88, 622.25, 493.88, 440.0, 369.99, 329.63, 392.0],
    style: 'rain',
  },
];

function encodeWavStereo(left: Float32Array, right: Float32Array, sampleRate: number): ArrayBuffer {
  const numSamples = left.length;
  const buffer = new ArrayBuffer(44 + numSamples * 4);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 4, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 2, true); // Stereo
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 4, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    offset += 4;
  }
  return buffer;
}

function synthesizeSpec(spec: DemoSpec): { buffer: ArrayBuffer; peaks: number[] } {
  const sampleRate = 22050; // Crisp & compact (~2.4 MB per 28s track for super-fast P2P transfers!)
  const totalSamples = Math.floor(spec.durationSec * sampleRate);
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  const beatDur = 60 / spec.bpm;
  const barDur = beatDur * 4;
  let noiseSeed = spec.bpm * 9973;

  const nextNoise = () => {
    noiseSeed = (noiseSeed * 1664525 + 1013904223) >>> 0;
    return (noiseSeed / 0xffffffff) * 2 - 1;
  };

  let lpNoise = 0;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const barIndex = Math.floor(t / barDur) % spec.chords.length;
    const barPos = (t % barDur) / barDur;
    const beatIndex = Math.floor(t / beatDur);
    const beatPos = (t % beatDur) / beatDur;
    const sixteenthPos = ((t * 4) % beatDur) / beatDur;
    const sixteenthIdx = Math.floor((t * 4) / beatDur);

    const chord = spec.chords[barIndex];
    const bassFreq = spec.bass[barIndex];
    const arpFreq = spec.arp[sixteenthIdx % spec.arp.length];

    // Smooth pad chord with gentle stereo detune
    let padL = 0;
    let padR = 0;
    const padEnv = Math.sin(Math.min(1, barPos * 6) * (Math.PI / 2)) * (0.75 + 0.25 * Math.sin(t * 0.8));
    for (let n = 0; n < chord.length; n++) {
      const f = chord[n];
      padL += Math.sin(2 * Math.PI * (f * 0.998) * t) * 0.075;
      padR += Math.sin(2 * Math.PI * (f * 1.002) * t) * 0.075;
    }
    padL *= padEnv;
    padR *= padEnv;

    // Warm bass
    const bassEnv = spec.style === 'house' || spec.style === 'synthwave'
      ? Math.exp(-((t % (beatDur / 2)) * 7))
      : Math.exp(-beatPos * 2.4);
    const bassWave = (Math.sin(2 * Math.PI * bassFreq * t) + 0.35 * Math.sin(4 * Math.PI * bassFreq * t)) * 0.22 * bassEnv;

    // Plucked arpeggio / melody
    const arpGate = spec.style === 'ambient' ? (sixteenthIdx % 2 === 0 ? 1 : 0) : 1;
    const arpEnv = Math.exp(-sixteenthPos * (spec.style === 'ambient' ? 3.5 : 8.5)) * arpGate;
    const arpTone = (Math.sin(2 * Math.PI * arpFreq * t) + 0.25 * Math.sin(6 * Math.PI * arpFreq * t)) * 0.13 * arpEnv;
    const pan = 0.5 + 0.35 * Math.sin(t * 1.4);

    // Kick drum
    let kick = 0;
    if (spec.style !== 'ambient') {
      const kickHit =
        spec.style === 'house' || spec.style === 'synthwave'
          ? true
          : beatIndex % 4 === 0 || beatIndex % 4 === 2;
      if (kickHit && beatPos < 0.35) {
        const kickFreq = 135 * Math.exp(-beatPos * 22) + 42;
        kick = Math.sin(2 * Math.PI * kickFreq * (beatPos * beatDur)) * Math.exp(-beatPos * 11) * 0.36;
      }
    }

    // Soft hi-hat / snare texture
    let perc = 0;
    const nVal = nextNoise();
    lpNoise = lpNoise * 0.85 + nVal * 0.15;
    if (spec.style === 'rain') {
      perc += lpNoise * 0.05; // Gentle rain ambience
    }
    if (spec.style !== 'ambient') {
      if (beatIndex % 2 === 1 && beatPos < 0.2) {
        perc += nVal * Math.exp(-beatPos * 18) * 0.14; // Snare
      }
      if (sixteenthIdx % 2 === 1 && sixteenthPos < 0.25) {
        perc += nVal * Math.exp(-sixteenthPos * 24) * 0.05; // Hi-hat
      }
    }

    // Master fade in/out
    const fadeIn = Math.min(1, t / 0.8);
    const fadeOut = Math.min(1, (spec.durationSec - t) / 1.2);
    const master = fadeIn * fadeOut * 0.85;

    left[i] = (padL + bassWave + arpTone * (1 - pan) * 1.5 + kick + perc) * master;
    right[i] = (padR + bassWave + arpTone * pan * 1.5 + kick + perc) * master;
  }

  // Extract 64 waveform peaks
  const bars = 64;
  const blockSize = Math.floor(totalSamples / bars);
  const peaks: number[] = [];
  let maxP = 0.01;
  for (let b = 0; b < bars; b++) {
    let sum = 0;
    const start = b * blockSize;
    for (let j = 0; j < blockSize; j += 16) {
      sum += Math.abs(left[start + j]);
    }
    const avg = sum / Math.max(1, blockSize / 16);
    peaks.push(avg);
    if (avg > maxP) maxP = avg;
  }

  return {
    buffer: encodeWavStereo(left, right, sampleRate),
    peaks: peaks.map((p) => Math.max(0.14, Math.min(1, Number((p / maxP).toFixed(3))))),
  };
}

export async function generateDemoTracks(chunkSize = 65536): Promise<Array<{ meta: TrackMeta; buffer: ArrayBuffer }>> {
  const results: Array<{ meta: TrackMeta; buffer: ArrayBuffer }> = [];
  for (const spec of DEMO_SPECS) {
    const { buffer, peaks } = synthesizeSpec(spec);
    const hash = await hashBuffer(buffer);
    results.push({
      meta: {
        hash,
        title: spec.title,
        artist: spec.artist,
        duration: spec.durationSec,
        size: buffer.byteLength,
        mimeType: 'audio/wav',
        chunkSize,
        totalChunks: Math.ceil(buffer.byteLength / chunkSize),
        vibe: spec.vibe,
        bpm: spec.bpm,
        coverGradient: spec.coverGradient,
        waveformPeaks: peaks,
        isDemo: true,
      },
      buffer,
    });
  }
  return results;
}
