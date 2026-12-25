export const ACT_STARTS = [0, 3.5, 6.8, 10.2] as const;
export const DURATION = 13;
export const CUT_TIME = 5.05;
export const CUT_X = 0.4;
export const LUT_FROM = 7.65;
export const LUT_TO = 9.75;

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** normalized progress of t inside [a, b] */
export const span = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
export const smooth = (x: number) => x * x * (3 - 2 * x);
export const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
export const easeInOut = (x: number) =>
  x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
export const easeOutBack = (x: number) => {
  const c = 1.5;
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
};

export const actAt = (t: number) => {
  for (let i = ACT_STARTS.length - 1; i >= 0; i--) if (t >= ACT_STARTS[i]) return i;
  return 0;
};

/** seeded pseudo random, so every replay is identical */
export const rng = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};
