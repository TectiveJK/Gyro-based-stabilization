"use client"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { AgentHealth } from "@/lib/connect"

export function ConnectPanel({
  host,
  port,
  busy,
  origin,
  health,
  error,
  onHost,
  onPort,
  onConnect,
  onDisconnect,
}: {
  host: string
  port: string
  busy: boolean
  origin: string | null
  health: AgentHealth | null
  error: string | null
  onHost: (value: string) => void
  onPort: (value: string) => void
  onConnect: () => void
  onDisconnect: () => void
}) {
  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4">
        <div>
          <h3 className="text-sm font-medium">Ethernet to the Jetson</h3>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Plug the laptop into the ReFly companion computer. Give the laptop a static address on the same subnet, then
            point this bench at the agent.
          </p>
        </div>
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
          <li>
            Plug Ethernet in. On refly-sf-009 the laptop was 10.0.1.1/16 and the Jetson was 10.0.3.41. Use{" "}
            <code className="text-foreground">ip -br addr</code> rather than assuming 192.168.55.1.
          </li>
          <li className="break-words">
            SSH as <code className="text-foreground">tective@10.0.3.41</code>, then{" "}
            <code className="break-all text-foreground">CAMERA=rgb python3 jetson/eis_agent.py</code>.{" "}
            <code className="text-foreground">/dev/video0</code> is the down camera, not the gimbal.
          </li>
          <li>Enter that Jetson address and port 8091. Connect when health camera starts with rgb:</li>
        </ol>
        <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_7rem_auto]">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="jetson-host">Jetson address</Label>
            <Input
              id="jetson-host"
              value={host}
              onChange={(event) => onHost(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="10.0.3.41"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="jetson-port">Port</Label>
            <Input
              id="jetson-port"
              value={port}
              onChange={(event) => onPort(event.target.value)}
              inputMode="numeric"
            />
          </div>
          <div className="flex items-end">
            {origin ? (
              <Button type="button" variant="outline" onClick={onDisconnect}>
                Disconnect
              </Button>
            ) : (
              <Button type="button" onClick={onConnect} disabled={busy}>
                {busy ? "Connecting…" : "Connect"}
              </Button>
            )}
          </div>
        </div>
        {error ? <p className="text-sm text-red-300">{error}</p> : null}
        {health ? (
          <p className="text-sm text-emerald-300">
            Connected to {origin}. Camera: {health.camera}. Gyro: {health.imu === "udp" ? "UDP from the gimbal" : "simulated on the agent"}.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Not connected. The window is showing the sample gimbal so you can tune the preview before the cable is in.
          </p>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-3 rounded-xl bg-black/20 p-4 ring-1 ring-white/10">
        <h3 className="text-sm font-medium">Gimbal IMU bridge</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">
          The agent does not speak a vendor gimbal SDK yet. On the Jetson, send one JSON datagram per sample to UDP port
          8092. Rates are radians per second. Angles are optional, in radians, and remove integration drift when you have
          them.
        </p>
        <pre className="max-w-full overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-black/40 p-3 text-xs leading-relaxed text-foreground">{`{"t": 12.345, "yawRate": 0.02, "pitchRate": -0.01, "rollRate": 0.004}`}</pre>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Put that bridge on the camera-cage gyro or the gimbal IMU. The flight-controller IMU measures the airframe,
          including motion the gimbal has already taken out, so it will steer the warp the wrong way.
        </p>
        <p className="text-sm leading-relaxed text-muted-foreground">
          A real camera is optional: set <code className="text-foreground">CAMERA=/dev/video0</code> before starting the
          agent. With no camera, the agent sends a shaky test pattern and a matching gyro so the Ethernet path can be
          proven on the bench.
        </p>
      </div>
    </div>
  )
}
