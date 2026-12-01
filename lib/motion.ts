import type { Axis } from "@/lib/eis"

export type Tone = { amp: number; hz: number; phase: number }

/**
 * Sample gimbal motion used when no aircraft is connected.
 * Slow tones are intentional camera movement. Faster tones are shake.
 * This is not a recording from a ReFly flight.
 */
export const MOTION: Record<Axis, Tone[]> = {
  yaw: [
    { amp: 0.025, hz: 0.07, phase: -1.2 },
    { amp: 0.038, hz: 1.8, phase: 0.4 },
    { amp: 0.016, hz: 4.2, phase: 1.1 },
  ],
  pitch: [
    { amp: 0.012, hz: 0.09, phase: 0.6 },
    { amp: 0.018, hz: 2.2, phase: -0.8 },
    { amp: 0.008, hz: 5.5, phase: 0.2 },
  ],
  roll: [
    { amp: 0.03, hz: 0.12, phase: 1.4 },
    { amp: 0.02, hz: 1.5, phase: 0.9 },
    { amp: 0.01, hz: 3.6, phase: -0.4 },
  ],
}

export function axisAngle(axis: Axis, t: number): number {
  return MOTION[axis].reduce(
    (sum, tone) => sum + tone.amp * Math.sin(2 * Math.PI * tone.hz * t + tone.phase),
    0,
  )
}

export function axisRate(axis: Axis, t: number): number {
  return MOTION[axis].reduce(
    (sum, tone) =>
      sum + tone.amp * 2 * Math.PI * tone.hz * Math.cos(2 * Math.PI * tone.hz * t + tone.phase),
    0,
  )
}
