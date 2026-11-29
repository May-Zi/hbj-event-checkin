// Full-screen colour flash plus a distinct tone for each scan result.

const DISPLAY_MS = { ok: 1200, wrong_room: 3500, unknown: 2000, error: 4000 };

const TONES = {
  ok: [{ frequency: 880, duration: 0.08 }, { frequency: 1320, duration: 0.1 }],
  wrong_room: [{ frequency: 220, duration: 0.18, type: "square" }, { frequency: 220, duration: 0.18, type: "square" }],
  unknown: [{ frequency: 440, duration: 0.2 }],
  error: [{ frequency: 160, duration: 0.4, type: "square" }],
};

let audio = null;
let hideTimer = null;

// Browsers (iOS Safari in particular) only allow sound after a user gesture,
// so this must be called from a tap handler.
export function unlockAudio() {
  if (navigator.audioSession) navigator.audioSession.type = "playback";
  if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
}

export function showResult(kind, title, detail) {
  const overlay = document.getElementById("result");
  overlay.className = `result ${kind}`;
  overlay.querySelector(".result-title").textContent = title;
  overlay.querySelector(".result-detail").textContent = detail;
  overlay.hidden = false;

  clearTimeout(hideTimer);
  hideTimer = setTimeout(hideResult, DISPLAY_MS[kind]);

  playTone(kind);
  if (kind !== "ok" && navigator.vibrate) navigator.vibrate(200);
}

export function hideResult() {
  document.getElementById("result").hidden = true;
}

function playTone(kind) {
  if (!audio) return;
  let at = audio.currentTime;
  TONES[kind].forEach(({ frequency, duration, type = "sine" }) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.3, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + duration);
    at += duration + 0.04;
  });
}
