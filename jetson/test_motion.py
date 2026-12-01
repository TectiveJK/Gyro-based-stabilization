import unittest

from motion import axis_angle, axis_rate


class MotionTest(unittest.TestCase):
    def test_rate_matches_the_angle_derivative(self):
        t = 1.0
        dt = 1e-4
        numeric = (axis_angle("yaw", t + dt) - axis_angle("yaw", t - dt)) / (2 * dt)
        self.assertLess(abs(numeric - axis_rate("yaw", t)), 1e-6)

    def test_known_yaw_at_one_second(self):
        # Shared with the TypeScript motion table. A drift here means the two copies diverged.
        self.assertLess(abs(axis_angle("yaw", 1.0) - -0.034632), 1e-4)


if __name__ == "__main__":
    unittest.main()
