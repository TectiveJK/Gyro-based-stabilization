import { angleToPixels, pitchPixels, shutterYawOffset, type Pose } from "@/lib/eis"

const SKY_TOP = "#9ec8de"
const SKY_BOTTOM = "#d5e7f2"

/** Draw the sample landscape in world space. The neutral frame is 0..width, 0..height. */
export function drawLandscape(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const extra = Math.max(width, height)
  ctx.fillStyle = SKY_BOTTOM
  ctx.fillRect(-extra, -extra, width + extra * 2, height + extra * 2)

  const sky = ctx.createLinearGradient(0, -extra * 0.2, 0, height * 0.72)
  sky.addColorStop(0, SKY_TOP)
  sky.addColorStop(1, SKY_BOTTOM)
  ctx.fillStyle = sky
  ctx.fillRect(-extra, -extra * 0.2, width + extra * 2, height)

  const far = [
    [-0.35, 0.62],
    [-0.05, 0.34],
    [0.18, 0.58],
    [0.34, 0.28],
    [0.52, 0.5],
    [0.7, 0.26],
    [0.92, 0.48],
    [1.15, 0.3],
    [1.4, 0.56],
    [1.4, 0.78],
    [-0.35, 0.78],
  ]
  fillPoly(ctx, far, width, height, "#8ea4b6")

  const mid = [
    [-0.4, 0.78],
    [-0.1, 0.5],
    [0.16, 0.7],
    [0.38, 0.46],
    [0.62, 0.68],
    [0.86, 0.44],
    [1.12, 0.66],
    [1.45, 0.5],
    [1.45, 0.92],
    [-0.4, 0.92],
  ]
  fillPoly(ctx, mid, width, height, "#6f8798")

  const hill = [
    [-0.45, 1.15],
    [-0.2, 0.78],
    [0.15, 0.9],
    [0.48, 0.7],
    [0.78, 0.86],
    [1.1, 0.68],
    [1.5, 0.88],
    [1.5, 1.2],
    [-0.45, 1.2],
  ]
  fillPoly(ctx, hill, width, height, "#6e9464")

  ctx.fillStyle = "#7eaa70"
  ctx.beginPath()
  ctx.moveTo(-extra, height * 0.84)
  ctx.quadraticCurveTo(width * 0.3, height * 0.7, width * 0.7, height * 0.86)
  ctx.quadraticCurveTo(width * 1.05, height * 0.96, width + extra, height * 0.78)
  ctx.lineTo(width + extra, height + extra)
  ctx.lineTo(-extra, height + extra)
  ctx.fill()

  ctx.fillStyle = "#d7c3a0"
  ctx.beginPath()
  ctx.moveTo(width * 0.46, height * 1.08)
  ctx.lineTo(width * 0.62, height * 1.08)
  ctx.lineTo(width * 0.7, height * 0.62)
  ctx.lineTo(width * 0.6, height * 0.62)
  ctx.fill()

  const houseX = width * 0.66
  const houseY = height * 0.5
  const houseW = width * 0.11
  const houseH = height * 0.16
  ctx.fillStyle = "#f4e7d2"
  ctx.fillRect(houseX, houseY, houseW, houseH)
  ctx.fillStyle = "#a85b3c"
  ctx.beginPath()
  ctx.moveTo(houseX - houseW * 0.12, houseY)
  ctx.lineTo(houseX + houseW * 0.5, houseY - houseH * 0.55)
  ctx.lineTo(houseX + houseW * 1.12, houseY)
  ctx.fill()
  ctx.fillStyle = "#8d6b49"
  ctx.fillRect(houseX + houseW * 0.38, houseY + houseH * 0.42, houseW * 0.24, houseH * 0.58)
  ctx.fillStyle = "#7fa8c6"
  ctx.fillRect(houseX + houseW * 0.14, houseY + houseH * 0.22, houseW * 0.18, houseH * 0.22)
  ctx.fillRect(houseX + houseW * 0.62, houseY + houseH * 0.22, houseW * 0.18, houseH * 0.22)
}

function fillPoly(
  ctx: CanvasRenderingContext2D,
  points: number[][],
  width: number,
  height: number,
  color: string,
): void {
  ctx.beginPath()
  points.forEach(([x, y], index) => {
    const px = x * width
    const py = y * height
    if (index === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  })
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
}

/** Project the world through the raw camera pose. This is the sensor picture. */
export function paintSensor(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  pose: Pose,
  hfovDeg: number,
): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = SKY_BOTTOM
  ctx.fillRect(0, 0, width, height)
  ctx.save()
  ctx.translate(width / 2, height / 2)
  ctx.rotate(pose.roll)
  ctx.translate(-angleToPixels(pose.yaw, width, hfovDeg), pitchPixels(pose.pitch, width, height, hfovDeg))
  ctx.translate(-width / 2, -height / 2)
  drawLandscape(ctx, width, height)
  ctx.restore()
}

export function zoomForCrop(crop: number): number {
  return 1 / Math.max(0.55, 1 - crop)
}

/**
 * Inverse of paintSensor for the unwanted rotation.
 * A correction equal to the painted pose returns the world to level.
 */
export function drawWarped(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  width: number,
  height: number,
  correction: { yaw: number; pitch: number; roll: number; yawRate?: number },
  zoom: number,
  hfovDeg: number,
  rollingShutter = false,
): void {
  const strips = rollingShutter ? 8 : 1
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = "#101216"
  ctx.fillRect(0, 0, width, height)
  for (let strip = 0; strip < strips; strip += 1) {
    const extraYaw = rollingShutter ? shutterYawOffset(correction.yawRate ?? 0, 0.016, strip, strips) : 0
    ctx.save()
    if (strips > 1) {
      ctx.beginPath()
      ctx.rect(0, (strip * height) / strips, width, Math.ceil(height / strips) + 1)
      ctx.clip()
    }
    ctx.translate(width / 2, height / 2)
    ctx.scale(zoom, zoom)
    ctx.translate(
      angleToPixels(correction.yaw + extraYaw, width, hfovDeg),
      -pitchPixels(correction.pitch, width, height, hfovDeg),
    )
    ctx.rotate(-correction.roll)
    ctx.drawImage(source, -width / 2, -height / 2, width, height)
    ctx.restore()
  }
}
