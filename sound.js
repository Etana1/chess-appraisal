// Lightweight Web Audio API chess sound effects (no external audio files)
window.ChessSound = (() => {
  let ctx = null;
  let enabled = true;

  function ensureCtx() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playTone({ freq, endFreq, duration, type = "triangle", gain = 0.14, delay = 0 }) {
    if (!enabled) return;
    const ac = ensureCtx();
    if (!ac) return;

    const now = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const vol = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }

    vol.gain.setValueAtTime(0.0001, now);
    vol.gain.linearRampToValueAtTime(gain, now + 0.01);
    vol.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(vol);
    vol.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playForMove(move) {
    if (!enabled || !move) return;
    const san = move.san || "";
    const isCheck = san.includes("+") || san.includes("#");
    const isCapture = Boolean(move.captured) || san.includes("x");
    const isCastle = san.startsWith("O-O");

    if (isCastle) {
      playTone({ freq: 240, endFreq: 160, duration: 0.07, gain: 0.14 });
      playTone({ freq: 290, endFreq: 190, duration: 0.08, gain: 0.13, delay: 0.09 });
    } else if (isCapture) {
      playTone({ freq: 340, endFreq: 110, duration: 0.09, type: "sawtooth", gain: 0.11 });
    } else {
      playTone({ freq: 260, endFreq: 140, duration: 0.07, type: "triangle", gain: 0.12 });
    }

    if (isCheck) {
      playTone({ freq: 720, endFreq: 520, duration: 0.12, type: "sine", gain: 0.1, delay: 0.04 });
    }
  }

  // Preload custom brilliant.mp3 if placed next to index.html
  let brilliantAudio = null;
  function getBrilliantAudio() {
    if (!brilliantAudio) {
      brilliantAudio = new Audio("brilliant.mp3");
      brilliantAudio.preload = "auto";
      brilliantAudio.volume = 0.8;
    }
    return brilliantAudio;
  }

  function playBrilliantSynth() {
    // Fallback sparkling chime if brilliant.mp3 is missing or fails to load
    const notes = [
      { freq: 659.25, delay: 0.00, duration: 0.34, gain: 0.11 }, // E5
      { freq: 830.61, delay: 0.06, duration: 0.38, gain: 0.11 }, // G#5
      { freq: 987.77, delay: 0.12, duration: 0.42, gain: 0.12 }, // B5
      { freq: 1318.51, delay: 0.19, duration: 0.55, gain: 0.13 } // E6
    ];
    for (const n of notes) {
      playTone({ freq: n.freq, duration: n.duration, type: "sine", gain: n.gain, delay: n.delay });
      playTone({ freq: n.freq * 2, duration: n.duration * 0.65, type: "triangle", gain: n.gain * 0.25, delay: n.delay });
    }
  }

  function playBrilliant() {
    if (!enabled) return;
    try {
      const audio = getBrilliantAudio();
      audio.currentTime = 0;
      const p = audio.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => playBrilliantSynth());
      }
    } catch {
      playBrilliantSynth();
    }
  }

  return {
    setEnabled(val) { enabled = Boolean(val); },
    isEnabled() { return enabled; },
    playForMove,
    playBrilliant
  };
})();
