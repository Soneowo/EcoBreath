/** Stable sampling locations only; shader velocity/density are supplied by the data field. */
export function createParticleSeeds(count: number) {
  if (!Number.isInteger(count) || count < 0 || count > 65536) throw new RangeError('Particle count must be an integer in 0…65536.');
  const particles = new Float32Array(count * 3);
  let value = 0xEC0B2026;
  const next = () => { value = (Math.imul(1664525, value) + 1013904223) >>> 0; return value / 4_294_967_296; };
  for (let i = 0; i < count; i++) { particles[i * 3] = next(); particles[i * 3 + 1] = next(); particles[i * 3 + 2] = next(); }
  return particles;
}
