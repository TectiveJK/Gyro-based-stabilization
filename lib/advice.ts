import type { Axis } from "@/lib/eis"

export type Advice = { id: string; title: string; detail: string }

export type AdviceInput = {
  sampleFeed: boolean
  imuFromGimbal: boolean
  residuals: Record<Axis, number | null>
  dominantHz: Record<Axis, number | null>
  rms: Record<Axis, number>
  overBudget: boolean
  syncMs: number | null
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`
}

export function advise(input: AdviceInput): Advice[] {
  const notes: Advice[] = []
  const yaw = input.rms.yaw
  const pitch = input.rms.pitch
  const roll = input.rms.roll

  if (input.sampleFeed || !input.imuFromGimbal) {
    notes.push({
      id: "imu-place",
      title: "Use the gyro on the camera, not the flight controller",
      detail:
        "The two-axis gimbal already removes most pitch and roll of the airframe. A flight-controller IMU still measures that airframe motion, so it will ask the image warp to undo movement the gimbal has already corrected. Send the gimbal IMU, or the camera-cage gyro, as UDP samples to the agent.",
    })
  }

  if (yaw > pitch * 1.4 && yaw > roll * 1.4 && yaw > 0.02) {
    notes.push({
      id: "yaw-dominates",
      title: "Yaw is the axis the gimbal does not hold",
      detail: `Yaw motion is larger than pitch and roll on this feed. Keep yaw stabilization high. Pitch and roll can stay lower so intentional tilt is not cropped away.`,
    })
  }

  for (const axis of ["pitch", "roll"] as const) {
    const hz = input.dominantHz[axis]
    if (hz == null || input.rms[axis] < 0.01) continue
    if (hz >= 25) {
      notes.push({
        id: `${axis}-notch`,
        title: `${axis[0].toUpperCase()}${axis.slice(1)} has a fast peak near ${hz.toFixed(1)} Hz`,
        detail: `That band is propeller or motor vibration, not a camera command. A gyro notch around ${hz.toFixed(0)} Hz, balanced props, and stiffer damping will remove it before the gimbal chases it. Raising ${axis} stabilization only spends crop on blur that is already in the frame.`,
      })
    } else if (hz >= 0.8 && hz <= 4) {
      notes.push({
        id: `${axis}-pid`,
        title: `${axis[0].toUpperCase()}${axis.slice(1)} is oscillating near ${hz.toFixed(1)} Hz`,
        detail: `A peak in this band usually means the gimbal loop is over-correcting. Lower the ${axis} P gain a small step or raise D, then add a little motor damping and repeat the same hover. Do not change several gains at once.`,
      })
    }
  }

  if (input.overBudget) {
    notes.push({
      id: "crop",
      title: "The shake is larger than the crop budget",
      detail:
        "The warp needs more border than Maximum linear image crop allows, so the frame edge goes empty on the biggest kicks. Raise the crop a few percent, or reduce the mechanical kick. Electronic stabilization cannot invent pixels outside the sensor.",
    })
  }

  if (input.syncMs != null && input.syncMs > 80) {
    notes.push({
      id: "sync",
      title: `IMU samples are ${Math.round(input.syncMs)} ms behind the frame`,
      detail:
        "The warp is then aiming at where the camera was, not where it is. On the Jetson, stamp gyro and frames with the same monotonic clock and keep the error under 1 ms before judging image quality.",
    })
  }

  for (const axis of ["yaw", "pitch", "roll"] as const) {
    const residual = input.residuals[axis]
    if (residual != null && residual > 1.05) {
      notes.push({
        id: `${axis}-worse`,
        title: `${axis[0].toUpperCase()}${axis.slice(1)} looks worse after smoothing`,
        detail: `Residual ${axis} jitter is ${percent(residual)} of the raw motion. Invert ${axis} in Axis alignment and look again. If it is still worse, the sample clock is slipping.`,
      })
    }
  }

  if (notes.length === 1 && (input.sampleFeed || !input.imuFromGimbal)) {
    notes.push({
      id: "wait-for-hover",
      title: "Judge the gains on a real hover, not on this preview",
      detail:
        "The sample motion is a built-in signal so the window and the sliders work with no aircraft attached. Record EIS-001 before changing gimbal firmware.",
    })
  }

  return notes
}
