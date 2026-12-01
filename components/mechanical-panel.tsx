"use client"

import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { Advice } from "@/lib/advice"
import type { StabilizationSettings } from "@/lib/eis"

export function MechanicalPanel({
  settings,
  notes,
  onChange,
}: {
  settings: StabilizationSettings
  notes: Advice[]
  onChange: (patch: Partial<StabilizationSettings>) => void
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-medium">What the gyro is saying</h3>
        {notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">Collecting a second of motion before suggesting a change.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {notes.map((note) => (
              <li key={note.id} className="rounded-xl bg-white/5 px-4 py-3 ring-1 ring-white/10">
                <p className="text-sm font-medium">{note.title}</p>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{note.detail}</p>
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm leading-relaxed text-muted-foreground">
          If the stabilized picture shakes harder than the raw picture, the gyro axis is flipped relative to the image.
          Invert that axis and look again. Change one gimbal gain at a time, then repeat the same hover.
        </p>
      </div>
      <div className="flex flex-col gap-4">
        <div>
          <h3 className="text-sm font-medium">Axis alignment</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Pitch and roll are the mechanical gimbal axes. Yaw is not. Digital stabilization has to carry yaw, and the
            leftover shake on the other two.
          </p>
        </div>
        <Invert label="Invert yaw" checked={settings.invertYaw} onChange={(invertYaw) => onChange({ invertYaw })} />
        <Invert label="Invert pitch" checked={settings.invertPitch} onChange={(invertPitch) => onChange({ invertPitch })} />
        <Invert label="Invert roll" checked={settings.invertRoll} onChange={(invertRoll) => onChange({ invertRoll })} />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="hfov">Lens horizontal field of view (degrees)</Label>
          <Input
            id="hfov"
            inputMode="decimal"
            value={String(settings.hfovDeg)}
            onChange={(event) => onChange({ hfovDeg: Number(event.target.value) })}
          />
          <p className="text-xs text-muted-foreground">
            The warp turns an angle into pixels with this field of view. A wrong value scales every shift.
          </p>
        </div>
      </div>
    </div>
  )
}

function Invert({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="flex items-center gap-3 text-sm">
      <Checkbox checked={checked} onCheckedChange={(value) => onChange(value === true)} />
      {label}
    </label>
  )
}
