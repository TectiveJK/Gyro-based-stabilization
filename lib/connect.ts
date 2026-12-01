const HOST = /^(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)(?:\.(?:25[0-5]|2[0-4]\d|[01]?\d\d?)){3}|[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)$/

export function parsePort(value: string | number): number | null {
  const port = typeof value === "number" ? value : Number(value.trim())
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  return port
}

export function agentOrigin(host: string, port: number): string | null {
  const trimmed = host.trim()
  if (!HOST.test(trimmed) || parsePort(port) == null) return null
  return `http://${trimmed}:${port}`
}

export type AgentHealth = {
  service: string
  camera: string
  imu: "synthetic" | "udp"
  port: number
  udpPort: number
}

export function isAgentHealth(value: unknown): value is AgentHealth {
  if (!value || typeof value !== "object") return false
  const record = value as Record<string, unknown>
  return record.service === "refly-eis-agent" && (record.imu === "synthetic" || record.imu === "udp")
}

export async function probeAgent(origin: string, signal?: AbortSignal): Promise<AgentHealth> {
  let response: Response
  try {
    response = await fetch(`${origin}/health`, { signal, cache: "no-store" })
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error(`No answer from ${origin} after 4 seconds. Check the cable and that the agent is running.`)
    }
    throw new Error(
      `Could not open ${origin}. Check the Ethernet address, the cable, and that the agent is running on the Jetson.`,
    )
  }
  if (!response.ok) {
    throw new Error(`${origin}/health returned ${response.status}.`)
  }
  const body: unknown = await response.json()
  if (!isAgentHealth(body)) {
    throw new Error(`${origin} answered, but it is not the ReFly gimbal agent.`)
  }
  return body
}
