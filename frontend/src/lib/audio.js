// Zero-dependency Web Audio synthesizer for Fake Call Ringtone, Comfort Voice & Admin SOS Siren

let ringInterval = null;
let audioCtx = null;

function ensureCtx() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq1, freq2, durationSec = 0.35, volume = 0.14) {
  const ctx = ensureCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
  gain.connect(ctx.destination);

  [freq1, freq2].forEach((f) => {
    if (!f) return;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, now);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + durationSec);
  });
}

export function startFakeCallRingtone() {
  stopFakeCallRingtone();
  const burst = () => {
    playTone(523.25, 659.25, 0.28, 0.16);
    setTimeout(() => playTone(659.25, 783.99, 0.34, 0.16), 310);
  };
  burst();
  ringInterval = setInterval(burst, 2200);
}

export function stopFakeCallRingtone() {
  if (ringInterval) {
    clearInterval(ringInterval);
    ringInterval = null;
  }
}

export function speakFakeMomVoice() {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const msg = new SpeechSynthesisUtterance(
    "Hello beta! I am watching your live cab location right now and standing downstairs near the main gate with security. Keep me on speaker, you're just five minutes away."
  );
  msg.rate = 0.98;
  msg.pitch = 1.12;
  window.speechSynthesis.speak(msg);
}

export function stopSpeechVoice() {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function playAdminSirenPulse() {
  const ctx = ensureCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(640, now);
  osc.frequency.linearRampToValueAtTime(980, now + 0.28);
  osc.frequency.linearRampToValueAtTime(640, now + 0.56);

  gain.gain.setValueAtTime(0.18, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.6);
}
