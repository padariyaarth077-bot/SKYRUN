// Original synthesized tones; no third-party audio or autoplay bypass.
import type { NotificationSoundTone } from "./notifications";

let audio: AudioContext | undefined;
let unlocked = false;
let nextChimeAt = 0;
export async function unlockNotificationAudio() {
  if (unlocked && audio?.state === "running") return true;
  let context: AudioContext | undefined;
  try {
    context = audio ??= new AudioContext();
    await context.resume();
    if (audio !== context) return false;
    unlocked = context.state === "running";
    return unlocked;
  } catch {
    if (audio === context) unlocked = false;
    return false;
  }
}
export function playNotificationSound(
  severity: "NORMAL" | "IMPORTANT" | "URGENT",
  volume: number,
  tone: NotificationSoundTone = "premium",
) {
  const context = audio;
  if (
    !unlocked ||
    !context ||
    context.state !== "running" ||
    !Number.isFinite(volume) ||
    volume <= 0 ||
    context.currentTime < nextChimeAt
  )
    return false;
  try {
    const urgent = severity === "URGENT";
    const classic = !urgent && tone === "classic";
    const soft = !urgent && tone === "soft";
    const important = severity === "IMPORTANT";
    const frequencies = urgent
      ? [587.33, 880, 1046.5]
      : classic
        ? important
          ? [587.33, 784]
          : [660, 880]
        : soft
          ? important
            ? [493.88, 659.25]
            : [440, 587.33]
          : important
            ? [587.33, 987.77]
            : [523.25, 880];
    const peak = Math.min(volume, 1) * (soft ? 0.14 : classic ? 0.2 : 0.28);
    const startTime = context.currentTime + 0.005;
    const spacing = 0.145;
    const voices = classic
      ? [{ multiplier: 1, level: 1, duration: 0.2 }]
      : [
          { multiplier: 1, level: 1, duration: 0.43 },
          { multiplier: 2.03, level: soft ? 0.08 : 0.16, duration: 0.21 },
        ];
    // Keep the newest burst from stacking on an already scheduled chime.
    nextChimeAt =
      startTime + (frequencies.length - 1) * spacing + (voices[0]?.duration ?? 0.43) + 0.25;
    frequencies.forEach((frequency, index) => {
      const start = startTime + index * spacing;
      for (const voice of voices) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const level = peak * voice.level;
        const end = start + voice.duration;
        oscillator.type = "sine";
        oscillator.frequency.value = frequency * voice.multiplier;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(level, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(level * 0.32, start + 0.065);
        gain.gain.exponentialRampToValueAtTime(level * 0.001, end - 0.018);
        gain.gain.linearRampToValueAtTime(0, end);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.onended = () => {
          oscillator.disconnect();
          gain.disconnect();
        };
        oscillator.start(start);
        oscillator.stop(end);
      }
    });
    return true;
  } catch {
    unlocked = false;
    return false;
  }
}
export function closeNotificationAudio() {
  void audio?.close().catch(() => {});
  audio = undefined;
  unlocked = false;
  nextChimeAt = 0;
}
