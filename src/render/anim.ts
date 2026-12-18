/** Keyframe sampling. Keys are [frame, value] at 60 fps; values hold outside the range. */
export type Keys = readonly (readonly [number, number])[];

export function sample(keys: Keys, f: number, ease = false): number {
  if (f <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [f1, v1] = keys[i];
    if (f <= f1) {
      const [f0, v0] = keys[i - 1];
      let u = f1 === f0 ? 1 : (f - f0) / (f1 - f0);
      if (ease) u = u * u * (3 - 2 * u);
      return v0 + (v1 - v0) * u;
    }
  }
  return keys[keys.length - 1][1];
}
