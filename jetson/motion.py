"""Sample gimbal motion. Keep the tones aligned with lib/motion.ts."""

import math

MOTION = {
    "yaw": (
        (0.025, 0.07, -1.2),
        (0.038, 1.8, 0.4),
        (0.016, 4.2, 1.1),
    ),
    "pitch": (
        (0.012, 0.09, 0.6),
        (0.018, 2.2, -0.8),
        (0.008, 5.5, 0.2),
    ),
    "roll": (
        (0.03, 0.12, 1.4),
        (0.02, 1.5, 0.9),
        (0.01, 3.6, -0.4),
    ),
}


def axis_angle(axis: str, t: float) -> float:
    return sum(amp * math.sin(2 * math.pi * hz * t + phase) for amp, hz, phase in MOTION[axis])


def axis_rate(axis: str, t: float) -> float:
    return sum(
        amp * 2 * math.pi * hz * math.cos(2 * math.pi * hz * t + phase) for amp, hz, phase in MOTION[axis]
    )
