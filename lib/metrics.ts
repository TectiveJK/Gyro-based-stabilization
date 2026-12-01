import { AXES, type Axis, type Correction } from "@/lib/eis"

export type MotionPoint = {
  t: number
  raw: Record<Axis, number>
  smooth: Record<Axis, number>
  rate: Record<Axis, number>
}

export function rms(values: number[]): number {
  if (values.length === 0) return 0
  const sum = values.reduce((total, value) => total + value * value, 0)
  return Math.sqrt(sum / values.length)
}

/** Residual jitter. 1 means the virtual camera still shakes as much as the raw camera. */
export function jitterResidual(points: MotionPoint[], axis: Axis): number | null {
  if (points.length < 8) return null
  let rawSq = 0
  let smoothSq = 0
  for (let index = 1; index < points.length; index += 1) {
    const raw = points[index].raw[axis] - points[index - 1].raw[axis]
    const smooth = points[index].smooth[axis] - points[index - 1].smooth[axis]
    rawSq += raw * raw
    smoothSq += smooth * smooth
  }
  const rawRms = Math.sqrt(rawSq / (points.length - 1))
  if (rawRms < 1e-6) return null
  return Math.sqrt(smoothSq / (points.length - 1)) / rawRms
}

export function dominantFrequency(values: number[], sampleHz: number): number | null {
  if (values.length < 32 || sampleHz <= 0) return null
  const mean = values.reduce((total, value) => total + value, 0) / values.length
  let bestHz = 0
  let bestPower = 0
  const maxHz = Math.min(40, sampleHz / 2 - 0.5)
  for (let hz = 0.6; hz <= maxHz; hz += 0.2) {
    const omega = (2 * Math.PI * hz) / sampleHz
    let real = 0
    let imag = 0
    for (let index = 0; index < values.length; index += 1) {
      const sample = values[index] - mean
      real += sample * Math.cos(omega * index)
      imag -= sample * Math.sin(omega * index)
    }
    const power = real * real + imag * imag
    if (power > bestPower) {
      bestPower = power
      bestHz = hz
    }
  }
  return Math.round(bestHz * 10) / 10
}

export function angleRms(points: MotionPoint[], axis: Axis): number {
  if (points.length === 0) return 0
  const values = points.map((point) => point.raw[axis])
  const mean = values.reduce((total, value) => total + value, 0) / values.length
  return rms(values.map((value) => value - mean))
}

export function residualsOf(points: MotionPoint[]): Record<Axis, number | null> {
  return {
    yaw: jitterResidual(points, "yaw"),
    pitch: jitterResidual(points, "pitch"),
    roll: jitterResidual(points, "roll"),
  }
}

export function combinedJitter(residuals: Record<Axis, number | null>): number | null {
  const values = AXES.map((axis) => residuals[axis]).filter((value): value is number => value != null)
  if (values.length === 0) return null
  return values.reduce((total, value) => total + value, 0) / values.length
}

export function pointFromCorrection(sample: Correction, t: number, previous: MotionPoint | null): MotionPoint {
  const rate = { yaw: 0, pitch: 0, roll: 0 }
  if (previous && t > previous.t) {
    const dt = t - previous.t
    for (const axis of AXES) rate[axis] = (sample.raw[axis] - previous.raw[axis]) / dt
  }
  return {
    t,
    raw: { ...sample.raw },
    smooth: { ...sample.smooth },
    rate,
  }
}
