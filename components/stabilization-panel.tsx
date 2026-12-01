"use client"

import type { ReactNode } from "react"
import { RotateCcw, Video } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { areaPercentLabel, timeConstant, type StabilizationSettings } from "@/lib/eis"

const AXES = [
  { key: "yaw", label: "Yaw stabilization", color: "#ef6b6b" },
  { key: "pitch", label: "Pitch stabilization", color: "#4c8dff" },
  { key: "roll", label: "Roll stabilization", color: "#3ecf8e" },
] as const

type Props = {
  settings: StabilizationSettings
  onChange: (patch: Partial<StabilizationSettings>) => void
  onReset: () => void
  preview: ReactNode
}

export function StabilizationPanel({ settings, onChange, onReset, preview }: Props) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-card p-4 ring-1 ring-white/10 sm:p-5">
      <header className="flex items-start justify-between gap-3">
        <div className="flex gap-3">
          <span className="mt-0.5 flex size-8 items-center justify-center rounded-lg bg-white/5 ring-1 ring-white/10">
            <Video className="size-4" />
          </span>
          <div>
            <h2 className="text-base font-semibold tracking-tight">Camera stabilization</h2>
            <p className="text-sm text-muted-foreground">ReFly gimbal bench</p>
          </div>
        </div>
        <label
          className={`flex w-[7.4rem] shrink-0 items-center justify-between gap-2 rounded-full px-3 py-1 text-sm font-medium ${
            settings.enabled ? "bg-white text-neutral-900" : "bg-white/10 text-white"
          }`}
        >
          {settings.enabled ? "Enabled" : "Off"}
          <Switch
            checked={settings.enabled}
            onCheckedChange={(checked) => onChange({ enabled: checked })}
            aria-label="Enable stabilization"
            className={settings.enabled ? "data-checked:bg-neutral-900 data-unchecked:bg-neutral-300" : ""}
          />
        </label>
      </header>

      <div className="flex flex-col gap-4">
        {AXES.map((axis) => {
          const value = settings[axis.key]
          return (
            <label key={axis.key} className="flex flex-col gap-2">
              <span className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2">
                  <span className="size-2 rounded-full" style={{ background: axis.color }} />
                  {axis.label}
                </span>
                <span className="tabular-nums">{Math.round(value)}%</span>
              </span>
              <Slider
                min={0}
                max={100}
                step={1}
                value={[value]}
                aria-label={axis.label}
                onValueChange={(next) => onChange({ [axis.key]: readSlider(next) })}
              />
            </label>
          )
        })}
        <label className="flex flex-col gap-2">
          <span className="flex items-center justify-between text-sm">
            Maximum linear image crop
            <span className="tabular-nums">{Math.round(settings.maxLinearCrop)}%</span>
          </span>
          <Slider
            min={0}
            max={30}
            step={1}
            value={[settings.maxLinearCrop]}
            aria-label="Maximum linear image crop"
            onValueChange={(next) => onChange({ maxLinearCrop: readSlider(next) })}
          />
        </label>
        <p className="text-xs text-muted-foreground">
          Yaw smoothing {timeConstant(settings.yaw).toFixed(2)} s · Pitch {timeConstant(settings.pitch).toFixed(2)} s ·
          Roll {timeConstant(settings.roll).toFixed(2)} s. Slow stick movement stays. Faster shake is removed.
        </p>
      </div>

      <div>
        <div className="relative overflow-hidden rounded-xl bg-black/40">
          {preview}
          <div
            aria-hidden
            className="pointer-events-none absolute border border-dashed border-white/85"
            style={{
              left: `${settings.maxLinearCrop / 2}%`,
              top: `${settings.maxLinearCrop / 2}%`,
              width: `${100 - settings.maxLinearCrop}%`,
              height: `${100 - settings.maxLinearCrop}%`,
            }}
          />
        </div>
        <p className="mt-3 text-center text-lg font-medium">Retained image area: {areaPercentLabel(settings.maxLinearCrop)}</p>
        <p className="text-center text-sm text-muted-foreground">Illustrative crop preview</p>
      </div>

      <div className="flex flex-col gap-3 border-t border-white/10 pt-4">
        <CheckRow
          checked={settings.adaptiveCrop}
          label="Adaptive cropping"
          onChange={(adaptiveCrop) => onChange({ adaptiveCrop })}
        />
        <CheckRow
          checked={settings.horizonLock}
          label="Horizon lock"
          onChange={(horizonLock) => onChange({ horizonLock })}
        />
        <CheckRow
          checked={settings.rollingShutter}
          label="Rolling shutter correction"
          onChange={(rollingShutter) => onChange({ rollingShutter })}
        />
      </div>

      <Button type="button" variant="outline" className="w-full" onClick={onReset}>
        <RotateCcw />
        Reset to defaults
      </Button>
      <p className="text-xs leading-relaxed text-muted-foreground">
        These settings move the preview in this window. They do not fly the aircraft or write gimbal firmware. While an
        agent is connected, the same values are stored on it for the Jetson pipeline.
      </p>
    </section>
  )
}

function CheckRow({
  checked,
  label,
  onChange,
}: {
  checked: boolean
  label: string
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="flex items-center gap-3 text-sm">
      <Checkbox checked={checked} onCheckedChange={(value) => onChange(value === true)} />
      {label}
    </label>
  )
}

function readSlider(value: number | readonly number[]): number {
  return typeof value === "number" ? value : (value[0] ?? 0)
}
