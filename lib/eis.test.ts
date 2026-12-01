import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { advise } from "./advice"
import { agentOrigin, parsePort } from "./connect"
import {
  DEFAULT_SETTINGS,
  Stabilizer,
  areaPercentLabel,
  clampSettings,
  requiredLinearCrop,
  retainedArea,
  rollCoverScale,
  stepAxis,
  timeConstant,
} from "./eis"
import { angleRms, dominantFrequency, jitterResidual, type MotionPoint } from "./metrics"
import { axisAngle, axisRate } from "./motion"

describe("crop budget", () => {
  it("keeps 72.25% of the area at a 15% linear crop", () => {
    assert.ok(Math.abs(retainedArea(15) - 0.7225) < 1e-12)
    assert.equal(areaPercentLabel(15), "72.2%")
    assert.equal(retainedArea(0), 1)
  })

  it("asks for no crop when the camera is still", () => {
    assert.equal(requiredLinearCrop({ yaw: 0, pitch: 0, roll: 0 }), 0)
    assert.equal(rollCoverScale(0), 1)
  })
})

describe("smoothing", () => {
  it("uses the prototype strengths as defaults", () => {
    assert.equal(DEFAULT_SETTINGS.yaw, 80)
    assert.equal(DEFAULT_SETTINGS.pitch, 30)
    assert.equal(DEFAULT_SETTINGS.roll, 40)
    assert.equal(DEFAULT_SETTINGS.maxLinearCrop, 15)
    assert.equal(DEFAULT_SETTINGS.horizonLock, true)
    assert.equal(DEFAULT_SETTINGS.rollingShutter, false)
  })

  it("follows the camera when strength is zero", () => {
    let state = { angle: 0, smooth: 0 }
    for (let step = 0; step < 50; step += 1) {
      const next = stepAxis(state, 0.4, 0.01, 0, false)
      state = next.state
      assert.ok(Math.abs(next.step.correction) < 1e-12)
    }
  })

  it("rejects a fast yaw and keeps a slow pan", () => {
    const fast = ratioForTone(6, 0.04, 90)
    const slow = ratioForTone(0.08, 0.2, 90)
    assert.ok(fast < 0.25, `fast residual ${fast}`)
    assert.ok(slow > 0.75, `slow follow ${slow}`)
  })

  it("levels roll when horizon lock is on", () => {
    let state = { angle: 0.4, smooth: 0.4 }
    let last = state.smooth
    for (let step = 0; step < 80; step += 1) {
      const next = stepAxis(state, 0, 0.02, 100, true)
      state = next.state
      last = next.step.smooth
    }
    assert.ok(Math.abs(last) < 0.02, `smooth roll ${last}`)
  })

  it("bounds the steady lag of a constant yaw rate", () => {
    const tau = timeConstant(80)
    let state = { angle: 0, smooth: 0 }
    let correction = 0
    for (let step = 0; step < 400; step += 1) {
      const next = stepAxis(state, 0.2, 0.01, 80, false)
      state = next.state
      correction = next.step.correction
    }
    assert.ok(Math.abs(correction - 0.2 * tau) < 0.01)
    assert.ok(Math.abs(correction) < Math.abs(state.angle) * 0.5)
  })
})

describe("stabilizer", () => {
  it("integrates sample motion close to the analytic angle", () => {
    const stabilizer = new Stabilizer({ ...DEFAULT_SETTINGS, horizonLock: false, yaw: 0, pitch: 0, roll: 0 })
    const start = { yaw: axisAngle("yaw", 0), pitch: axisAngle("pitch", 0), roll: axisAngle("roll", 0) }
    stabilizer.seed(start, 0)
    let correction = stabilizer.push({ t: 0, yawRate: 0, pitchRate: 0, rollRate: 0 })
    const dt = 1 / 200
    for (let index = 1; index <= 400; index += 1) {
      const t = index * dt
      correction = stabilizer.push({
        t,
        yawRate: axisRate("yaw", t),
        pitchRate: axisRate("pitch", t),
        rollRate: axisRate("roll", t),
      })
    }
    assert.ok(Math.abs(correction.raw.yaw - axisAngle("yaw", 2)) < 0.02)
    assert.equal(correction.yaw, 0)
  })

  it("never crops past the slider and reports an over-budget kick", () => {
    const stabilizer = new Stabilizer({
      ...DEFAULT_SETTINGS,
      maxLinearCrop: 5,
      adaptiveCrop: true,
      horizonLock: false,
      yaw: 100,
      pitch: 0,
      roll: 0,
    })
    let correction = stabilizer.push({ t: 0, yawRate: 0, pitchRate: 0, rollRate: 0 })
    for (let index = 1; index <= 40; index += 1) {
      correction = stabilizer.push({ t: index * 0.01, yawRate: 2.5, pitchRate: 0, rollRate: 0 })
    }
    assert.ok(correction.crop <= 0.05 + 1e-9)
    assert.equal(correction.overBudget, true)
  })

  it("drops the correction when stabilization is off but keeps integrating", () => {
    const stabilizer = new Stabilizer({ ...DEFAULT_SETTINGS, enabled: false })
    let correction = stabilizer.push({ t: 0, yawRate: 0, pitchRate: 0, rollRate: 0 })
    for (let index = 1; index <= 20; index += 1) {
      correction = stabilizer.push({ t: index * 0.01, yawRate: 1, pitchRate: 0.2, rollRate: -0.3 })
    }
    assert.equal(correction.yaw, 0)
    assert.equal(correction.pitch, 0)
    assert.equal(correction.roll, 0)
    assert.ok(Math.abs(correction.raw.yaw - 0.2) < 1e-9)
  })

  it("fills missing fields from the prototype instead of turning the bench off", () => {
    const settings = clampSettings({ yaw: 10 })
    assert.equal(settings.enabled, true)
    assert.equal(settings.yaw, 10)
    assert.equal(settings.pitch, DEFAULT_SETTINGS.pitch)
    assert.equal(settings.hfovDeg, 73)
  })
})

describe("metrics and advice", () => {
  it("measures a pure sine near its real frequency", () => {
    const sampleHz = 100
    const values = Array.from({ length: 400 }, (_, index) => Math.sin((2 * Math.PI * 6.5 * index) / sampleHz))
    const hz = dominantFrequency(values, sampleHz)
    assert.ok(hz != null && Math.abs(hz - 6.5) <= 0.2, `measured ${hz}`)
  })

  it("reports full residual for an unsmoothed axis and a small residual once smoothed", () => {
    const shaky: MotionPoint[] = []
    const calm: MotionPoint[] = []
    for (let index = 0; index < 40; index += 1) {
      const raw = Math.sin(index)
      shaky.push(point(index, raw, raw))
      calm.push(point(index, raw, raw * 0.1))
    }
    const shakyResidual = jitterResidual(shaky, "yaw")
    const calmResidual = jitterResidual(calm, "yaw")
    assert.ok(shakyResidual != null && Math.abs(shakyResidual - 1) < 1e-9)
    assert.ok(calmResidual != null && calmResidual < 0.15)
    assert.ok(angleRms(shaky, "yaw") > 0.5)
  })

  it("points a fast pitch peak at a notch rather than a higher slider", () => {
    const notes = advise({
      sampleFeed: false,
      imuFromGimbal: true,
      residuals: { yaw: 0.4, pitch: 0.5, roll: 0.4 },
      dominantHz: { yaw: 1.2, pitch: 32, roll: 1.1 },
      rms: { yaw: 0.03, pitch: 0.05, roll: 0.02 },
      overBudget: false,
      syncMs: 2,
    })
    assert.ok(notes.some((note) => note.id === "pitch-notch"))
  })
})

describe("agent address", () => {
  it("accepts a LAN address and rejects a URL pasted into the host field", () => {
    assert.equal(agentOrigin("192.168.55.1", 8091), "http://192.168.55.1:8091")
    assert.equal(agentOrigin("http://192.168.55.1", 8091), null)
    assert.equal(agentOrigin("192.168.55.1/health", 8091), null)
    assert.equal(parsePort("8091"), 8091)
    assert.equal(parsePort("0"), null)
  })

  it("matches the analytic gyro rate to the angle derivative", () => {
    const t = 1
    const dt = 1e-4
    const numeric = (axisAngle("yaw", t + dt) - axisAngle("yaw", t - dt)) / (2 * dt)
    assert.ok(Math.abs(numeric - axisRate("yaw", t)) < 1e-6)
    assert.ok(Math.abs(axisAngle("yaw", 1) - -0.034632) < 1e-4)
  })
})

function ratioForTone(hz: number, amplitude: number, strength: number): number {
  const stabilizer = new Stabilizer({
    ...DEFAULT_SETTINGS,
    enabled: true,
    horizonLock: false,
    yaw: strength,
    pitch: 0,
    roll: 0,
  })
  const dt = 1 / 200
  const raw: number[] = []
  const smooth: number[] = []
  for (let index = 0; index < 200 * 4; index += 1) {
    const t = index * dt
    const correction = stabilizer.push({
      t,
      yawRate: amplitude * 2 * Math.PI * hz * Math.cos(2 * Math.PI * hz * t),
      pitchRate: 0,
      rollRate: 0,
    })
    if (t > 1) {
      raw.push(correction.raw.yaw)
      smooth.push(correction.smooth.yaw)
    }
  }
  return rms(smooth.map((value) => value - mean(smooth))) / rms(raw.map((value) => value - mean(raw)))
}

function mean(values: number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length
}

function rms(values: number[]): number {
  return Math.sqrt(values.reduce((total, value) => total + value * value, 0) / values.length)
}

function point(index: number, rawYaw: number, smoothYaw: number): MotionPoint {
  const raw = { yaw: rawYaw, pitch: 0, roll: 0 }
  const smooth = { yaw: smoothYaw, pitch: 0, roll: 0 }
  return { t: index / 50, raw, smooth, rate: { yaw: 0, pitch: 0, roll: 0 } }
}
