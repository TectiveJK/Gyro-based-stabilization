"use client"

import { useEffect, useRef, useState, type RefObject } from "react"
import { ConnectPanel } from "@/components/connect-panel"
import { MechanicalPanel } from "@/components/mechanical-panel"
import { MotionPanel } from "@/components/motion-panel"
import { PipelinePanel } from "@/components/pipeline-panel"
import { StabilizationPanel } from "@/components/stabilization-panel"
import { TestsPanel } from "@/components/tests-panel"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { advise } from "@/lib/advice"
import { agentOrigin, probeAgent, type AgentHealth } from "@/lib/connect"
import {
  DEFAULT_SETTINGS,
  Stabilizer,
  clampSettings,
  type Correction,
  type GyroSample,
  type StabilizationSettings,
} from "@/lib/eis"
import {
  angleRms,
  dominantFrequency,
  pointFromCorrection,
  residualsOf,
  type MotionPoint,
} from "@/lib/metrics"
import { readMjpeg } from "@/lib/mjpeg"
import { axisAngle, axisRate } from "@/lib/motion"
import { drawWarped, paintSensor, zoomForCrop } from "@/lib/scene"
import { FIELD_TESTS, type TestRecord } from "@/lib/tests-catalog"

const STORAGE_KEY = "refly-eis-bench-v1"

type View = "stabilized" | "raw" | "split"

type Hud = {
  fps: number
  crop: number
  overBudget: boolean
  syncMs: number | null
  residuals: Record<"yaw" | "pitch" | "roll", number | null>
  rawPlot: number[]
  smoothPlot: number[]
  dominantHz: Record<"yaw" | "pitch" | "roll", number | null>
  rms: Record<"yaw" | "pitch" | "roll", number>
  sampleFeed: boolean
}

const EMPTY_HUD: Hud = {
  fps: 0,
  crop: 0,
  overBudget: false,
  syncMs: null,
  residuals: { yaw: null, pitch: null, roll: null },
  rawPlot: [],
  smoothPlot: [],
  dominantHz: { yaw: null, pitch: null, roll: null },
  rms: { yaw: 0, pitch: 0, roll: 0 },
  sampleFeed: true,
}

export function Bench() {
  const [settings, setSettings] = useState<StabilizationSettings>(DEFAULT_SETTINGS)
  const [host, setHost] = useState("192.168.55.1")
  const [port, setPort] = useState("8091")
  const [origin, setOrigin] = useState<string | null>(null)
  const [health, setHealth] = useState<AgentHealth | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<View>("stabilized")
  const [hud, setHud] = useState<Hud>(EMPTY_HUD)
  const [records, setRecords] = useState<Record<string, TestRecord>>({})
  const [hydrated, setHydrated] = useState(false)
  const [hasFrame, setHasFrame] = useState(false)

  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const viewRef = useRef(view)
  viewRef.current = view
  const stabilizerRef = useRef(new Stabilizer(DEFAULT_SETTINGS))
  const sensorRef = useRef<HTMLCanvasElement | null>(null)
  const mainRef = useRef<HTMLCanvasElement | null>(null)
  const splitRef = useRef<HTMLCanvasElement | null>(null)
  const previewRef = useRef<HTMLCanvasElement | null>(null)
  const pointsRef = useRef<MotionPoint[]>([])
  const framesRef = useRef<number[]>([])
  const correctionRef = useRef<Correction | null>(null)
  const historyRef = useRef<{ t: number; correction: Correction }[]>([])
  const liveRef = useRef<{ bitmap: ImageBitmap | null; t: number | null }>({ bitmap: null, t: null })
  const syncRef = useRef<number | null>(null)
  const hasFrameRef = useRef(false)
  const runtime = useRef<{
    paintFrame: (correction: Correction | null, bitmap: ImageBitmap | null) => void
    remember: (correction: Correction, time: number) => void
    publishHud: (sampleFeed: boolean) => void
  }>({
    paintFrame: () => {},
    remember: () => {},
    publishHud: () => {},
  })

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as {
        settings?: Partial<StabilizationSettings>
        host?: string
        port?: string
        records?: Record<string, TestRecord>
      } | null
      if (saved?.settings) setSettings(clampSettings(saved.settings))
      if (typeof saved?.host === "string" && saved.host) setHost(saved.host)
      if (typeof saved?.port === "string" && saved.port) setPort(saved.port)
      if (saved?.records) setRecords(saved.records)
    } catch {
      /* keep the prototype defaults */
    }
    setHydrated(true)
  }, [])

  useEffect(() => {
    if (!hydrated) return
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ settings, host, port, records }))
  }, [hydrated, settings, host, port, records])

  useEffect(() => {
    stabilizerRef.current.setSettings(settings)
  }, [settings])

  useEffect(() => {
    const canvas = previewRef.current
    if (!canvas) return
    const draw = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.max(1, Math.round(rect.width * dpr))
      canvas.height = Math.max(1, Math.round(rect.height * dpr))
      const context = canvas.getContext("2d")
      if (!context) return
      paintSensor(context, canvas.width, canvas.height, { yaw: 0, pitch: 0, roll: 0 }, settingsRef.current.hfovDeg)
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [settings.hfovDeg])

  useEffect(() => {
    if (origin) return
    const stabilizer = stabilizerRef.current
    stabilizer.reset()
    stabilizer.setSettings(settingsRef.current)
    stabilizer.seed(
      { yaw: axisAngle("yaw", 0), pitch: axisAngle("pitch", 0), roll: axisAngle("roll", 0) },
      0,
    )
    pointsRef.current = []
    let simTime = 0
    let last = performance.now()
    let lastHud = 0
    let frame = 0
    const step = 1 / 200

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const end = simTime + dt
      let correction = correctionRef.current
      while (simTime + step <= end + 1e-6) {
        simTime += step
        correction = stabilizer.push({
          t: simTime,
          yawRate: axisRate("yaw", simTime),
          pitchRate: axisRate("pitch", simTime),
          rollRate: axisRate("roll", simTime),
        })
      }
      if (correction) {
        correctionRef.current = correction
        runtime.current.paintFrame(correction, null)
        runtime.current.remember(correction, simTime)
      }
      if (now - lastHud > 120) {
        lastHud = now
        runtime.current.publishHud(true)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [origin])

  useEffect(() => {
    if (!origin) return
    const stabilizer = stabilizerRef.current
    stabilizer.reset()
    stabilizer.setSettings(settingsRef.current)
    pointsRef.current = []
    historyRef.current = []
    correctionRef.current = null
    hasFrameRef.current = false
    setHasFrame(false)
    syncRef.current = null
    const controller = new AbortController()
    let stopped = false
    let decoding = false
    let pending: { blob: Blob; timestamp: number | null } | null = null
    const events = new EventSource(`${origin}/telemetry`)

    events.onmessage = (event) => {
      const body = JSON.parse(event.data) as { samples?: GyroSample[] }
      for (const sample of body.samples ?? []) {
        const correction = stabilizer.push(sample)
        correctionRef.current = correction
        historyRef.current.push({ t: sample.t, correction })
        const cutoff = sample.t - 1
        while (historyRef.current.length > 1 && historyRef.current[0].t < cutoff) historyRef.current.shift()
        runtime.current.remember(correction, sample.t)
      }
    }
    events.onerror = () => {
      if (!stopped && events.readyState === EventSource.CLOSED) {
        setError("The telemetry stream from the agent closed.")
      }
    }

    const decode = async () => {
      if (decoding) return
      decoding = true
      while (pending && !stopped) {
        const current = pending
        pending = null
        try {
          const bitmap = await createImageBitmap(current.blob)
          if (stopped) {
            bitmap.close()
            break
          }
          const previous = liveRef.current.bitmap
          liveRef.current = { bitmap, t: current.timestamp }
          previous?.close()
          if (!hasFrameRef.current) {
            hasFrameRef.current = true
            setHasFrame(true)
          }
        } catch {
          /* skip a torn JPEG */
        }
      }
      decoding = false
    }

    readMjpeg(`${origin}/stream.mjpg`, controller.signal, (blob, timestamp) => {
      pending = { blob, timestamp }
      void decode()
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      setError(reason instanceof Error ? reason.message : "The video stream stopped.")
    })

    let lastHud = 0
    let frame = 0
    const draw = (now: number) => {
      const frameTime = liveRef.current.t
      const matched = correctionAt(historyRef.current, frameTime)
      const correction = matched?.correction ?? correctionRef.current
      const bitmap = liveRef.current.bitmap
      if (frameTime != null && matched) syncRef.current = Math.abs(frameTime - matched.t) * 1000
      if (bitmap) runtime.current.paintFrame(correction, bitmap)
      if (now - lastHud > 120) {
        lastHud = now
        runtime.current.publishHud(false)
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)

    return () => {
      stopped = true
      controller.abort()
      events.close()
      cancelAnimationFrame(frame)
      liveRef.current.bitmap?.close()
      liveRef.current = { bitmap: null, t: null }
    }
  }, [origin])

  useEffect(() => {
    if (!origin) return
    const timer = window.setTimeout(() => {
      void fetch(`${origin}/stabilization`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      }).catch(() => {
        /* the preview still runs if the agent misses one update */
      })
    }, 200)
    return () => window.clearTimeout(timer)
  }, [origin, settings])

  function remember(correction: Correction, time: number) {
    const points = pointsRef.current
    points.push(pointFromCorrection(correction, time, points.at(-1) ?? null))
    const horizon = time - 6
    while (points.length > 2 && points[0].t < horizon) points.shift()
  }

  function publishHud(sampleFeed: boolean) {
    const points = pointsRef.current
    const now = performance.now()
    framesRef.current = framesRef.current.filter((stamp) => now - stamp < 1000)
    const plot = downsample(points, 180)
    const rates = {
      yaw: points.map((point) => point.rate.yaw).filter((_, index) => index > 0),
      pitch: points.map((point) => point.rate.pitch).filter((_, index) => index > 0),
      roll: points.map((point) => point.rate.roll).filter((_, index) => index > 0),
    }
    const sampleHz = points.length > 2 ? (points.length - 1) / Math.max(0.001, points.at(-1)!.t - points[0].t) : 0
    setHud({
      fps: framesRef.current.length,
      crop: correctionRef.current?.crop ?? 0,
      overBudget: correctionRef.current?.overBudget ?? false,
      syncMs: sampleFeed ? 0 : syncRef.current,
      residuals: residualsOf(points),
      rawPlot: plot.map((point) => point.raw.yaw),
      smoothPlot: plot.map((point) => point.smooth.yaw),
      dominantHz: {
        yaw: dominantFrequency(rates.yaw, sampleHz),
        pitch: dominantFrequency(rates.pitch, sampleHz),
        roll: dominantFrequency(rates.roll, sampleHz),
      },
      rms: {
        yaw: angleRms(points, "yaw"),
        pitch: angleRms(points, "pitch"),
        roll: angleRms(points, "roll"),
      },
      sampleFeed,
    })
  }

  function paintFrame(correction: Correction | null, bitmap: ImageBitmap | null) {
    framesRef.current.push(performance.now())
    const mode = viewRef.current
    if (mode === "split") {
      drawCanvas(mainRef.current, "raw", correction, bitmap)
      drawCanvas(splitRef.current, "stabilized", correction, bitmap)
      return
    }
    drawCanvas(mainRef.current, mode, correction, bitmap)
  }

  function drawCanvas(
    canvas: HTMLCanvasElement | null,
    mode: "raw" | "stabilized",
    correction: Correction | null,
    bitmap: ImageBitmap | null,
  ) {
    if (!canvas) return
    const { width, height } = fitCanvas(canvas)
    const context = canvas.getContext("2d")
    if (!context) return
    const current = settingsRef.current
    const showRaw = mode === "raw" || !current.enabled || !correction
    if (bitmap) {
      if (showRaw) {
        context.setTransform(1, 0, 0, 1, 0, 0)
        context.drawImage(bitmap, 0, 0, width, height)
        return
      }
      drawWarped(
        context,
        bitmap,
        width,
        height,
        correction,
        zoomForCrop(correction.crop),
        current.hfovDeg,
        current.rollingShutter,
      )
      return
    }
    if (!correction) return
    const sensor = sensorRef.current ?? (sensorRef.current = document.createElement("canvas"))
    if (sensor.width !== width || sensor.height !== height) {
      sensor.width = width
      sensor.height = height
    }
    const sensorContext = sensor.getContext("2d")
    if (!sensorContext) return
    paintSensor(sensorContext, width, height, correction.raw, current.hfovDeg)
    if (showRaw) {
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.drawImage(sensor, 0, 0)
      return
    }
    drawWarped(
      context,
      sensor,
      width,
      height,
      correction,
      zoomForCrop(correction.crop),
      current.hfovDeg,
      current.rollingShutter,
    )
  }

  runtime.current.paintFrame = paintFrame
  runtime.current.remember = remember
  runtime.current.publishHud = publishHud

  async function connect() {
    const nextOrigin = agentOrigin(host, Number(port))
    if (!nextOrigin) {
      setError("Enter a hostname or IPv4 address, and a port from 1 to 65535.")
      return
    }
    setBusy(true)
    setError(null)
    const attempt = new AbortController()
    const timer = window.setTimeout(() => attempt.abort(), 4000)
    try {
      const nextHealth = await probeAgent(nextOrigin, attempt.signal)
      setHealth(nextHealth)
      setOrigin(nextOrigin)
    } catch (reason) {
      setHealth(null)
      setOrigin(null)
      setError(reason instanceof Error ? reason.message : "Could not connect.")
    } finally {
      window.clearTimeout(timer)
      setBusy(false)
    }
  }

  function disconnect() {
    setOrigin(null)
    setHealth(null)
    setError(null)
    setHasFrame(false)
  }

  const sampleFeed = !origin || health?.camera === "test-pattern" || health?.imu !== "udp"
  const feedLabel = describeFeed(origin, health)
  const notes = advise({
    sampleFeed: !origin || health?.imu !== "udp",
    imuFromGimbal: health?.imu === "udp",
    residuals: hud.residuals,
    dominantHz: hud.dominantHz,
    rms: hud.rms,
    overBudget: hud.overBudget,
    syncMs: origin ? hud.syncMs : null,
  })

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-7xl flex-col gap-5 overflow-x-clip px-4 py-5 sm:px-6 sm:py-7">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium tracking-[0.16em] text-muted-foreground uppercase">ReFly</p>
          <h1 className="text-2xl font-semibold tracking-tight">Gimbal stabilization bench</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Watch the gimbal picture, then take out the shake the two-axis mount leaves behind. Pitch and roll are
            mechanical. Yaw is not.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <Legend color="#4c8dff" text="Pitch — mechanical" />
          <Legend color="#3ecf8e" text="Roll — mechanical" />
          <Legend color="#ef6b6b" text="Yaw — digital only" />
        </div>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22.5rem]">
        <section className="flex flex-col gap-3" aria-label="Gimbal video">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">{feedLabel}</p>
            <div className="flex gap-1">
              <ViewButton current={view} value="stabilized" onSelect={setView}>
                Stabilized
              </ViewButton>
              <ViewButton current={view} value="raw" onSelect={setView}>
                Raw
              </ViewButton>
              <ViewButton current={view} value="split" onSelect={setView}>
                Split
              </ViewButton>
            </div>
          </div>
          <div className={`grid overflow-hidden rounded-2xl bg-black ring-1 ring-white/10 ${view === "split" ? "sm:grid-cols-2" : ""}`}>
            <Frame
              canvasRef={mainRef}
              label={frameLabel(view, settings.enabled, false)}
              waiting={Boolean(origin) && !hasFrame}
            />
            {view === "split" ? (
              <Frame
                canvasRef={splitRef}
                label={frameLabel(view, settings.enabled, true)}
                waiting={Boolean(origin) && !hasFrame}
                split
              />
            ) : null}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>{hud.fps > 0 ? `${hud.fps} fps` : "Starting the picture…"}</span>
            <span>Crop {(hud.crop * 100).toFixed(1)}%</span>
            <span>{origin ? (hud.syncMs == null ? "Waiting for gyro time" : `IMU lag ${hud.syncMs.toFixed(0)} ms`) : "Sample clock"}</span>
            {hud.overBudget && settings.enabled && view !== "raw" ? (
              <span className="text-amber-200">Shake is larger than the crop budget</span>
            ) : null}
          </div>
          {error && origin ? <p className="text-sm text-red-300">{error}</p> : null}
        </section>

        <StabilizationPanel
          settings={settings}
          onChange={(patch) => setSettings((current) => clampSettings({ ...current, ...patch }))}
          onReset={() => setSettings(DEFAULT_SETTINGS)}
          preview={<canvas ref={previewRef} className="block aspect-video w-full" />}
        />
      </div>

      <Tabs defaultValue="motion" className="min-w-0">
        <TabsList className="max-w-full flex-wrap">
          <TabsTrigger value="motion">Motion</TabsTrigger>
          <TabsTrigger value="connect">Connect</TabsTrigger>
          <TabsTrigger value="pipeline">Pipeline</TabsTrigger>
          <TabsTrigger value="tests">Tests</TabsTrigger>
          <TabsTrigger value="mechanical">Mechanical</TabsTrigger>
        </TabsList>
        <TabsContent value="motion" className="pt-4">
          <MotionPanel raw={hud.rawPlot} smooth={hud.smoothPlot} residuals={hud.residuals} sampleFeed={sampleFeed} />
        </TabsContent>
        <TabsContent value="connect" className="pt-4">
          <ConnectPanel
            host={host}
            port={port}
            busy={busy}
            origin={origin}
            health={health}
            error={error}
            onHost={setHost}
            onPort={setPort}
            onConnect={() => void connect()}
            onDisconnect={disconnect}
          />
        </TabsContent>
        <TabsContent value="pipeline" className="pt-4">
          <PipelinePanel
            syncMs={origin ? hud.syncMs : null}
            cropPercent={hud.crop * 100}
            enabled={settings.enabled}
          />
        </TabsContent>
        <TabsContent value="tests" className="pt-4">
          <TestsPanel
            records={records}
            onSave={(id) => {
              const values = Object.values(hud.residuals).filter((value): value is number => value != null)
              const residual = values.length ? values.reduce((total, value) => total + value, 0) / values.length : null
              const at = `${new Date().toLocaleString("en-GB", { timeZone: "Europe/Amsterdam", hour12: false })} Europe/Amsterdam`
              setRecords((current) => ({
                ...current,
                [id]: { residual, note: current[id]?.note ?? "", at },
              }))
            }}
            onNote={(id, note) =>
              setRecords((current) => ({
                ...current,
                [id]: { residual: current[id]?.residual ?? null, note, at: current[id]?.at ?? null },
              }))
            }
            onClear={() => setRecords({})}
          />
        </TabsContent>
        <TabsContent value="mechanical" className="pt-4">
          <MechanicalPanel settings={settings} notes={notes} onChange={(patch) => setSettings((current) => clampSettings({ ...current, ...patch }))} />
        </TabsContent>
      </Tabs>
      <p className="text-xs text-muted-foreground">
        {FIELD_TESTS.length} flight checks are listed under Tests. Save a residual while the aircraft is actually in that
        condition. The sample picture is only here so the window works before the cable is plugged in.
      </p>
    </main>
  )
}

function correctionAt(
  history: { t: number; correction: Correction }[],
  frameTime: number | null,
): { t: number; correction: Correction } | null {
  if (history.length === 0) return null
  if (frameTime == null) return history[history.length - 1]
  let chosen = history[0]
  for (const item of history) {
    if (item.t <= frameTime) chosen = item
    else break
  }
  return chosen
}

function frameLabel(view: View, enabled: boolean, second: boolean): string {
  if (!enabled) return "Stabilization off"
  if (view === "split") return second ? "Stabilized frame" : "Raw camera frame"
  if (view === "raw") return "Raw camera frame"
  return "Stabilized frame"
}

function Frame({
  canvasRef,
  label,
  waiting,
  split = false,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>
  label: string
  waiting: boolean
  split?: boolean
}) {
  return (
    <div className={`relative aspect-video ${split ? "border-t border-white/10 sm:border-t-0 sm:border-l" : ""}`}>
      <canvas ref={canvasRef} className="h-full w-full" />
      <span className="pointer-events-none absolute top-3 left-3 rounded-full bg-black/55 px-2 py-1 text-xs text-white">
        {label}
      </span>
      {waiting ? (
        <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-white/80">
          Waiting for the gimbal picture…
        </p>
      ) : null}
    </div>
  )
}

function ViewButton({
  current,
  value,
  onSelect,
  children,
}: {
  current: View
  value: View
  onSelect: (view: View) => void
  children: string
}) {
  return (
    <Button type="button" size="sm" variant={current === value ? "default" : "outline"} onClick={() => onSelect(value)}>
      {children}
    </Button>
  )
}

function Legend({ color, text }: { color: string; text: string }) {
  return (
    <span className="flex items-center gap-2 rounded-full bg-white/5 px-2.5 py-1 ring-1 ring-white/10">
      <span className="size-2 rounded-full" style={{ background: color }} />
      {text}
    </span>
  )
}

function fitCanvas(canvas: HTMLCanvasElement): { width: number; height: number } {
  const rect = canvas.getBoundingClientRect()
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const width = Math.max(2, Math.round(rect.width * dpr))
  const height = Math.max(2, Math.round(rect.height * dpr))
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  return { width, height }
}

function downsample(points: MotionPoint[], maxPoints: number): MotionPoint[] {
  if (points.length <= maxPoints) return points
  const stride = Math.ceil(points.length / maxPoints)
  return points.filter((_, index) => index % stride === 0)
}

function describeFeed(origin: string | null, health: AgentHealth | null): string {
  if (!origin || !health) return "Sample gimbal — not a ReFly recording"
  if (health.camera === "test-pattern" && health.imu === "synthetic") {
    return "Agent test pattern — not a ReFly recording"
  }
  if (health.imu === "synthetic") return "Camera picture. Gyro is simulated until UDP samples arrive."
  if (health.camera === "test-pattern") return "UDP gyro. The picture is still the agent test pattern."
  return "Live camera and gimbal gyro"
}
