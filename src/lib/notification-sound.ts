// Synthesizes a clean two-tone mobile-style chime inside open tabs when notifications arrive.
// Outside the app / background OS notifications rely on native device default notification sound (silent: false).

let sharedAudioCtx: AudioContext | null = null;
let unlocked = false;
let lastPlayedAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

export function isNotificationSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  return window.localStorage.getItem("fatureaqui_notif_sound") !== "muted";
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem("fatureaqui_notif_sound", enabled ? "enabled" : "muted");
}

export function initAudioUnlock(): () => void {
  if (typeof window === "undefined") return () => {};
  const unlock = () => {
    if (unlocked) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    unlocked = true;
  };
  window.addEventListener("pointerdown", unlock, { passive: true, once: true });
  window.addEventListener("keydown", unlock, { passive: true, once: true });
  return () => {
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
}

export function playNotificationChime(): void {
  if (!isNotificationSoundEnabled()) return;
  const nowMs = Date.now();
  if (nowMs - lastPlayedAt < 700) return;
  lastPlayedAt = nowMs;

  if (typeof window !== "undefined") {
    const nativeBridge = (
      window as unknown as { FatureAquiAndroid?: { playSystemSound?: () => void } }
    ).FatureAquiAndroid;
    if (nativeBridge?.playSystemSound) {
      nativeBridge.playSystemSound();
      return;
    }
  }

  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const start = ctx.currentTime + 0.01;
    const notes = [
      { freq: 880, offset: 0, dur: 0.14, gain: 0.14 },
      { freq: 1174.66, offset: 0.11, dur: 0.24, gain: 0.16 },
    ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n.freq, start + n.offset);

      gain.gain.setValueAtTime(0.0001, start + n.offset);
      gain.gain.exponentialRampToValueAtTime(n.gain, start + n.offset + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + n.offset + n.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start + n.offset);
      osc.stop(start + n.offset + n.dur + 0.02);
    }
  } catch {
    // Browser blocked autoplay prior to user interaction; OS push notifications still ring natively.
  }
}
