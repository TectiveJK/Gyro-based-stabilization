const STEPS = [
  { title: "IMU and video synchronization", detail: "Pair each frame with the gyro sample taken at the same time." },
  { title: "Camera orientation estimation", detail: "Integrate angular velocity into yaw, pitch and roll." },
  { title: "Motion smoothing", detail: "The virtual camera keeps slow commands and drops the shake." },
  { title: "Image warping", detail: "Rotate and shift the frame by the inverse of the unwanted motion." },
  { title: "Adaptive image cropping", detail: "Zoom just enough to hide empty borders, and never past the crop limit." },
  { title: "H.264 / H.265 encoding", detail: "Stays on the Jetson, after this preview, for the SkyCommand stream." },
]

export function PipelinePanel({
  syncMs,
  cropPercent,
  enabled,
}: {
  syncMs: number | null
  cropPercent: number
  enabled: boolean
}) {
  const states = [
    syncMs == null ? "Sample clock, no cable delay" : `IMU lag ${syncMs.toFixed(0)} ms`,
    "Integrating the gyro in this window",
    enabled ? "Virtual camera is smoothing" : "Bypass — raw picture",
    "Warp is running in the browser preview",
    `Using ${cropPercent.toFixed(1)}% linear crop`,
    "Not encoded here",
  ]
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="rounded-2xl p-4 ring-1 ring-dashed ring-sky-400/50">
        <p className="mb-4 text-center text-sm font-medium text-sky-300">Laptop preview of the Jetson path</p>
        <ol className="flex flex-col gap-2">
          {STEPS.map((step, index) => (
            <li key={step.title} className="rounded-xl bg-white/5 px-4 py-3 ring-1 ring-white/10">
              <p className="text-sm font-medium">{step.title}</p>
              <p className="text-xs text-muted-foreground">{step.detail}</p>
              <p className="mt-1 text-xs text-sky-200/90">{states[index]}</p>
            </li>
          ))}
        </ol>
        <div className="mt-4 rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-4 py-3 text-center">
          <p className="font-medium">SkyCommand</p>
          <p className="text-xs text-muted-foreground">Stabilized live video, once the Jetson encoder is in the loop</p>
        </div>
      </div>
      <div className="flex flex-col gap-3 text-sm leading-relaxed text-muted-foreground">
        <h3 className="text-sm font-medium text-foreground">Keep a raw path for precision landing</h3>
        <p>
          AprilTag landing needs the original image geometry. This bench is the operator picture only. Do not replace
          the raw camera stream that computer vision already uses.
        </p>
        <p>
          The production warp belongs on the Jetson, in CUDA or VPI, before the hardware encoder. This window runs the
          same gyro math so you can see the crop and the residual before that pipeline exists.
        </p>
        <p>
          Horizon lock here levels the roll accumulated since the feed started. A flight build should also use the
          accelerometer so the horizon is absolute, not just steady.
        </p>
        <p>Lens field of view defaults to 73°. Set the real horizontal field of view under Mechanical, or the shift will be the wrong size.</p>
      </div>
    </div>
  )
}
