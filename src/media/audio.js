let audioCtx = null;

/**
 * Original short, bright two-note rising chime (Web Audio API, FR-D3).
 * Synthesized locally with zero audio assets.
 */
export function playCompletionSound(enabled = true) {
  if (!enabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtx) audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') audioCtx.resume();

    const now = audioCtx.currentTime;
    const master = audioCtx.createGain();
    master.gain.setValueAtTime(0.18, now);
    master.connect(audioCtx.destination);

    // Original rising chime: E5 (659.25 Hz) -> B5 (987.77 Hz)
    const notes = [
      { freq: 659.25, start: 0.00, dur: 0.16, gain: 0.9 },
      { freq: 987.77, start: 0.09, dur: 0.28, gain: 1.0 }
    ];

    for (const n of notes) {
      const osc = audioCtx.createOscillator();
      const overtone = audioCtx.createOscillator();
      const env = audioCtx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(n.freq * 2, now + n.start);

      const overtoneGain = audioCtx.createGain();
      overtoneGain.gain.setValueAtTime(0.14, now + n.start);

      env.gain.setValueAtTime(0.0001, now + n.start);
      env.gain.linearRampToValueAtTime(n.gain, now + n.start + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);

      osc.connect(env);
      overtone.connect(overtoneGain);
      overtoneGain.connect(env);
      env.connect(master);

      osc.start(now + n.start);
      overtone.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
      overtone.stop(now + n.start + n.dur + 0.02);
    }
  } catch (_) {
    // Ignore audio errors on restricted environments
  }
}
