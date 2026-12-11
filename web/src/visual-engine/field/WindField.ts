export interface WindVector { x: number; y: number; speed: number; available: boolean }

/** Meteorological direction is the direction FROM which the wind arrives. y points south. */
export function windVector(direction: number | null, speed: number | null): WindVector {
  if (direction === null || speed === null || !Number.isFinite(direction) || !Number.isFinite(speed) || speed < 0) return { x: 0, y: 0, speed: 0, available: false };
  const radians = direction * Math.PI / 180;
  return { x: -Math.sin(radians), y: Math.cos(radians), speed, available: true };
}
