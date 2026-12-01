export const AXES = ["yaw", "pitch", "roll"] as const
export type Axis = (typeof AXES)[number]

export type StabilizationSettings = {
  enabled: boolean
  yaw: number
  pitch: number
  roll: number
  maxLinearCrop: number
  adaptiveCrop: boolean
  horizonLock: boolean
  rollingShutter: boolean
  hfovDeg: number
  invertYaw: boolean
  invertPitch: boolean
  invertRoll: boolean
}

/** Matches the ReFly camera-stabilization prototype. */
export const DEFAULT_SETTINGS: StabilizationSettings = {
  enabled: true,
  yaw: 80,
  pitch: 30,
  roll: 40,
  maxLinearCrop: 15,
  adaptiveCrop: true,
  horizonLock: true,
  rollingShutter: false,
  hfovDeg: 73,
  invertYaw: false,
  invertPitch: false,
  invertRoll: false,
}

export const DEFAULT_READOUT_SEC = 0.016

export function clamp(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value)) return lo
  return Math.min(hi, Math.max(lo, value))
}

export function clampSettings(input: Partial<StabilizationSettings> | null | undefined): StabilizationSettings {
  const source = { ...DEFAULT_SETTINGS, ...(input ?? {}) }
  return {
    enabled: Boolean(source.enabled),
    yaw: clamp(Number(source.yaw), 0, 100),
    pitch: clamp(Number(source.pitch), 0, 100),
    roll: clamp(Number(source.roll), 0, 100),
    maxLinearCrop: clamp(Number(source.maxLinearCrop), 0, 40),
    adaptiveCrop: Boolean(source.adaptiveCrop),
    horizonLock: Boolean(source.horizonLock),
    rollingShutter: Boolean(source.rollingShutter),
    hfovDeg: clamp(Number(source.hfovDeg), 20, 140),
    invertYaw: Boolean(source.invertYaw),
    invertPitch: Boolean(source.invertPitch),
    invertRoll: Boolean(source.invertRoll),
  }
}

/** Share of the sensor kept after cropping the same fraction from width and height. */
export function retainedArea(maxLinearCropPercent: number): number {
  const keep = 1 - clamp(maxLinearCropPercent, 0, 40) / 100
  return keep * keep
}

export function areaPercentLabel(maxLinearCropPercent: number): string {
  return `${(retainedArea(maxLinearCropPercent) * 100).toFixed(1)}%`
}

/**
 * Low-pass time constant. 0% follows the camera. 100% uses 0.9 s,
 * which keeps a slow pan and rejects shake.
 */
export function timeConstant(strengthPercent: number): number {
  const scaled = clamp(strengthPercent, 0, 100) / 100
  return scaled * scaled * 0.9
}

export type AxisFilter = { angle: number; smooth: number }

export function createFilter(angle = 0): AxisFilter {
  return { angle, smooth: angle }
}

export type AxisStep = { angle: number; smooth: number; correction: number }

/**
 * Integrate one gyro sample. `smooth` is the virtual camera.
 * `correction` is the rotation removed from the frame.
 * Horizon lock eases roll toward level instead of following slow roll.
 */
export function stepAxis(
  state: AxisFilter,
  rateRadPerSec: number,
  dt: number,
  strengthPercent: number,
  horizonLock = false,
  absoluteAngle?: number,
): { state: AxisFilter; step: AxisStep } {
  const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1)
  const rate = Number.isFinite(rateRadPerSec) ? rateRadPerSec : 0
  const angle =
    absoluteAngle != null && Number.isFinite(absoluteAngle) ? absoluteAngle : state.angle + rate * safeDt
  const strength = clamp(strengthPercent, 0, 100)

  if (horizonLock) {
    // The checkbox levels the horizon. The roll slider can only make that stronger.
    const amount = Math.max(strength / 100, 0.9)
    const desired = angle * (1 - amount)
    const alpha = 1 - Math.exp(-safeDt / 0.12)
    const smooth = state.smooth + alpha * (desired - state.smooth)
    return { state: { angle, smooth }, step: { angle, smooth, correction: angle - smooth } }
  }

  const tau = timeConstant(strength)
  const smooth = tau <= 1e-4 ? angle : state.smooth + (1 - Math.exp(-safeDt / tau)) * (angle - state.smooth)
  return { state: { angle, smooth }, step: { angle, smooth, correction: angle - smooth } }
}

export function focalLengthPx(width: number, hfovDeg: number): number {
  const hfov = (clamp(hfovDeg, 20, 140) * Math.PI) / 180
  return width / 2 / Math.tan(hfov / 2)
}

export function angleToPixels(angleRad: number, width: number, hfovDeg: number): number {
  return focalLengthPx(width, hfovDeg) * Math.tan(angleRad)
}

export function pitchPixels(angleRad: number, width: number, height: number, hfovDeg: number): number {
  const hfov = (clamp(hfovDeg, 20, 140) * Math.PI) / 180
  const aspect = width / Math.max(1, height)
  const vfov = 2 * Math.atan(Math.tan(hfov / 2) / aspect)
  const focal = height / 2 / Math.tan(vfov / 2)
  return focal * Math.tan(angleRad)
}

export function rollCoverScale(rollRad: number, aspect = 16 / 9): number {
  const c = Math.abs(Math.cos(rollRad))
  const s = Math.abs(Math.sin(rollRad))
  return Math.max(c + s / aspect, c + s * aspect)
}

/** Fraction of each image side that must be removed so the warp stays filled. */
export function requiredLinearCrop(
  correction: { yaw: number; pitch: number; roll: number },
  hfovDeg = DEFAULT_SETTINGS.hfovDeg,
  aspect = 16 / 9,
): number {
  const hfov = (clamp(hfovDeg, 20, 140) * Math.PI) / 180
  const vfov = 2 * Math.atan(Math.tan(hfov / 2) / aspect)
  const yawCrop = Math.min(0.4, Math.abs(Math.tan(correction.yaw)) / Math.tan(hfov / 2))
  const pitchCrop = Math.min(0.4, Math.abs(Math.tan(correction.pitch)) / Math.tan(vfov / 2))
  const rollScale = rollCoverScale(correction.roll, aspect)
  const zoom = rollScale / Math.max(0.25, (1 - yawCrop) * (1 - pitchCrop))
  if (zoom <= 1.0001) return 0
  // A little extra covers antialiased corners after the combined warp.
  return clamp(1 - 1 / zoom + 0.012, 0, 0.45)
}

export type GyroSample = {
  t: number
  yawRate: number
  pitchRate: number
  rollRate: number
  /** Absolute orientation in radians, when the sender has it. */
  yaw?: number
  pitch?: number
  roll?: number
}

export type Pose = { yaw: number; pitch: number; roll: number }

export type Correction = {
  yaw: number
  pitch: number
  roll: number
  raw: Pose
  smooth: Pose
  crop: number
  requiredCrop: number
  overBudget: boolean
  yawRate: number
}

function emptyPose(): Pose {
  return { yaw: 0, pitch: 0, roll: 0 }
}

export class Stabilizer {
  settings: StabilizationSettings
  private filters: Record<Axis, AxisFilter> = {
    yaw: createFilter(),
    pitch: createFilter(),
    roll: createFilter(),
  }
  private lastT: number | null = null
  private envelope = 0

  constructor(settings: Partial<StabilizationSettings> = DEFAULT_SETTINGS) {
    this.settings = clampSettings({ ...DEFAULT_SETTINGS, ...settings })
  }

  setSettings(settings: Partial<StabilizationSettings>): void {
    this.settings = clampSettings({ ...DEFAULT_SETTINGS, ...settings })
  }

  reset(): void {
    this.filters = { yaw: createFilter(), pitch: createFilter(), roll: createFilter() }
    this.lastT = null
    this.envelope = 0
  }

  /** Start from a known orientation so the first frame does not jump. */
  seed(pose: Pose, time: number): void {
    for (const axis of AXES) {
      const lock = axis === "roll" && this.settings.horizonLock && this.settings.enabled
      const strength = this.settings.enabled ? this.settings[axis] : 0
      const amount = lock ? Math.max(strength / 100, 0.9) : 0
      const smooth = lock ? pose[axis] * (1 - amount) : pose[axis]
      this.filters[axis] = { angle: pose[axis], smooth }
    }
    this.lastT = time
    this.envelope = 0
  }

  push(sample: GyroSample): Correction {
    const dt = this.lastT == null ? 0 : sample.t - this.lastT
    this.lastT = sample.t
    const signs = {
      yaw: this.settings.invertYaw ? -1 : 1,
      pitch: this.settings.invertPitch ? -1 : 1,
      roll: this.settings.invertRoll ? -1 : 1,
    }
    const rates = {
      yaw: sample.yawRate * signs.yaw,
      pitch: sample.pitchRate * signs.pitch,
      roll: sample.rollRate * signs.roll,
    }
    const raw = emptyPose()
    const smooth = emptyPose()
    const correction = emptyPose()

    for (const axis of AXES) {
      const lock = axis === "roll" && this.settings.horizonLock && this.settings.enabled
      const strength = this.settings.enabled ? this.settings[axis] : 0
      const measured = sample[axis]
      const absolute = typeof measured === "number" && Number.isFinite(measured) ? measured * signs[axis] : undefined
      const stepped = stepAxis(this.filters[axis], rates[axis], dt, strength, lock, absolute)
      this.filters[axis] = stepped.state
      raw[axis] = stepped.step.angle
      smooth[axis] = stepped.step.smooth
      correction[axis] = this.settings.enabled ? stepped.step.correction : 0
    }

    const required = this.settings.enabled ? requiredLinearCrop(correction, this.settings.hfovDeg) : 0
    const cap = this.settings.maxLinearCrop / 100
    let used = cap
    if (this.settings.adaptiveCrop) {
      const decay = Math.exp(-clamp(dt, 0, 0.1) / 0.4)
      this.envelope = Math.max(required, this.envelope * decay)
      used = Math.min(this.envelope, cap)
    } else {
      this.envelope = cap
    }

    return {
      yaw: correction.yaw,
      pitch: correction.pitch,
      roll: correction.roll,
      raw,
      smooth,
      crop: used,
      requiredCrop: required,
      overBudget: required > cap + 0.004,
      yawRate: rates.yaw,
    }
  }
}

/** Extra yaw, in radians, for one rolling-shutter strip. Strip 0 is the top. */
export function shutterYawOffset(yawRate: number, readoutSec: number, strip: number, strips: number): number {
  if (strips <= 1) return 0
  const centered = (strip + 0.5) / strips - 0.5
  return yawRate * readoutSec * centered
}
