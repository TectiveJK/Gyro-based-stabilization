export type FieldTest = {
  id: string
  scenario: string
  objective: string
}

export const FIELD_TESTS: FieldTest[] = [
  { id: "EIS-001", scenario: "Stationary hover", objective: "Micro-jitter reduction" },
  { id: "EIS-002", scenario: "Hover in wind", objective: "Camera oscillation reduction" },
  { id: "EIS-003", scenario: "Slow yaw", objective: "Yaw smoothing without fighting the stick" },
  { id: "EIS-004", scenario: "Rapid yaw", objective: "Stabilization against the crop limit" },
  { id: "EIS-005", scenario: "Forward flight", objective: "Pitch stability" },
  { id: "EIS-006", scenario: "Lateral flight", objective: "Roll stability" },
  { id: "EIS-007", scenario: "Several flight speeds", objective: "Vibration compensation" },
  { id: "EIS-008", scenario: "Several camera angles", objective: "Stabilization consistency" },
  { id: "EIS-009", scenario: "GNSS-denied flight", objective: "Works with no position fix" },
  { id: "EIS-010", scenario: "Viewpoint task with a region of interest", objective: "Target stays put in the frame" },
  { id: "EIS-011", scenario: "Corridor task", objective: "Continuous video stability" },
  { id: "EIS-012", scenario: "Precision landing", objective: "AprilTag path still sees the raw geometry" },
  { id: "EIS-013", scenario: "Live video to SkyCommand", objective: "Added latency" },
  { id: "EIS-014", scenario: "Extended flight", objective: "GPU load and temperature" },
  { id: "EIS-015", scenario: "Enable and disable EIS", objective: "Clean switch back to the raw picture" },
]

export type TestRecord = {
  residual: number | null
  note: string
  at: string | null
}
