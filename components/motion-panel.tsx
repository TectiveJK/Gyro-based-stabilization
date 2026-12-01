"use client"

import { combinedJitter } from "@/lib/metrics"
import type { Axis } from "@/lib/eis"

type Residuals = Record<Axis, number | null>

export function MotionPanel({
  raw,
  smooth,
  residuals,
  sampleFeed,
}: {
  raw: number[]
  smooth: number[]
  residuals: Residuals
  sampleFeed: boolean
}) {
  const high = combinedJitter(residuals)
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.8fr)]">
      <div>
        <h3 className="text-sm font-medium">Camera motion</h3>
        <p className="mt-1 text-sm text-muted-foreground">Yaw of the raw camera and of the virtual camera.</p>
        <MotionPlot raw={raw} smooth={smooth} />
        <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-2">
            <span className="h-0.5 w-6 bg-[#ef6b6b]" /> Raw camera motion
          </span>
          <span className="flex items-center gap-2">
            <span className="h-0.5 w-6 bg-[#3ecf8e]" /> Stabilized camera motion
          </span>
          <span>Time →</span>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {sampleFeed
            ? "Illustrative visualization, not actual ReFly measurement data."
            : "Measured on the connected feed."}
        </p>
      </div>
      <div className="flex flex-col gap-4">
        <div>
          <h3 className="text-sm font-medium">Residual motion</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            After is the jitter still left in the virtual camera. Lower is steadier.
          </p>
        </div>
        <ResidualBar label="Yaw jitter" residual={residuals.yaw} />
        <ResidualBar label="Pitch jitter" residual={residuals.pitch} />
        <ResidualBar label="Roll jitter" residual={residuals.roll} />
        <ResidualBar label="High-frequency vibration" residual={high} />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Normalized to the raw feed in this window. A research sketch used 20%, 35%, 30% and 45% as an example only.
          Field numbers have to come from a hover, not from that sketch.
        </p>
      </div>
    </div>
  )
}

function MotionPlot({ raw, smooth }: { raw: number[]; smooth: number[] }) {
  if (raw.length < 2 || smooth.length < 2) {
    return <p className="mt-6 text-sm text-muted-foreground">Collecting motion…</p>
  }
  const count = Math.min(raw.length, smooth.length)
  const rawSlice = raw.slice(-count)
  const smoothSlice = smooth.slice(-count)
  const mean = rawSlice.reduce((total, value) => total + value, 0) / count
  const centeredRaw = rawSlice.map((value) => value - mean)
  const centeredSmooth = smoothSlice.map((value) => value - mean)
  const peak = Math.max(
    0.02,
    ...centeredRaw.map((value) => Math.abs(value)),
    ...centeredSmooth.map((value) => Math.abs(value)),
  )
  const width = 640
  const height = 180
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="mt-4 h-44 w-full" role="img" aria-label="Raw and stabilized yaw">
      <line x1="0" y1={height - 16} x2={width} y2={height - 16} stroke="rgba(255,255,255,0.15)" />
      <path d={line(centeredRaw, width, height, peak)} fill="none" stroke="#ef6b6b" strokeWidth="1.6" />
      <path d={line(centeredSmooth, width, height, peak)} fill="none" stroke="#3ecf8e" strokeWidth="2.4" />
    </svg>
  )
}

function line(values: number[], width: number, height: number, peak: number): string {
  return values
    .map((value, index) => {
      const x = (index / Math.max(1, values.length - 1)) * width
      const y = height / 2 - (value / peak) * (height / 2 - 18)
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(" ")
}

function ResidualBar({ label, residual }: { label: string; residual: number | null }) {
  const after = residual == null ? null : Math.max(0, Math.min(130, residual * 100))
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm font-medium">{label}</p>
      <BarRow name="Before" width={100} color="#ef6b6b" value="100%" />
      <BarRow name="After" width={after ?? 0} color="#3ecf8e" value={after == null ? "—" : `${Math.round(after)}%`} />
    </div>
  )
}

function BarRow({ name, width, color, value }: { name: string; width: number; color: string; value: string }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_3rem] items-center gap-2 text-xs text-muted-foreground">
      <span>{name}</span>
      <span className="block h-2 rounded-full bg-white/10">
        <span className="block h-2 rounded-full" style={{ width: `${Math.min(100, width)}%`, background: color }} />
      </span>
      <span className="text-right tabular-nums text-foreground">{value}</span>
    </div>
  )
}
