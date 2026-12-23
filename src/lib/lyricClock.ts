export type LyricClock = { time: number; receivedAt: number; playing: boolean; sampled: boolean };

export const emptyLyricClock = (): LyricClock => ({ time: 0, receivedAt: 0, playing: false, sampled: false });

export function readLyricClock(clock: LyricClock, now: number): number {
  const elapsed = Math.max(0, (now - clock.receivedAt) / 1000);
  return clock.time + (clock.playing ? Math.min(elapsed, 1.5) : 0);
}

export function sampleLyricClock(clock: LyricClock, time: number, playing: boolean, now: number): LyricClock {
  const predicted = readLyricClock(clock, now);
  const drift = time - predicted;
  // Seeks and state changes take effect immediately. Bound smaller corrections
  // so irregular packet arrival does not move the highlight back and forth.
  const corrected = !clock.sampled || clock.playing !== playing || Math.abs(drift) > 0.75
    ? time
    : predicted + Math.max(-0.06, Math.min(0.06, drift * 0.3));
  return { time: Math.max(0, corrected), receivedAt: now, playing, sampled: true };
}
