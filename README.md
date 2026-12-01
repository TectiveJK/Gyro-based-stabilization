# ReFly gimbal stabilization bench

Open the bench: [https://gimbal-bench.apps.grok.bot](https://gimbal-bench.apps.grok.bot)

That link opens the video window and the stabilization controls. Until a Jetson is connected, the window shows a sample gimbal, not a recording from an aircraft.

A bench for the ReFly two-axis gimbal. Plug the laptop into the Jetson Orin NX with an Ethernet cable, open the gimbal picture, and tune gyro stabilization before it is built into the flight video pipeline.

Pitch and roll are already mechanical. Yaw is not. The bench removes high-frequency shake on all three axes, with most of the effort on yaw, and it keeps a raw view so precision landing can stay on the original image geometry.

The picture in the window is a **sample gimbal** until you connect. It is not a ReFly recording. The motion plot and the residual bars are computed from whatever feed is on screen.

## Run the bench

```bash
npm install
npm test
npm run dev
```

Open the local dev server on port 3847. The video window starts on the sample feed. Use **Raw**, **Stabilized**, and **Split** to compare. The crop rectangle and the retained-area figure follow **Maximum linear image crop**. At 15% the retained area is 72.2%.

## Connect the aircraft

1. Set the laptop Ethernet IPv4 to `192.168.55.10`, mask `255.255.255.0`. Leave the gateway empty.
2. On the Jetson:

   ```bash
   python3 -m pip install -r jetson/requirements.txt
   python3 jetson/eis_agent.py
   ```

3. In the bench, open **Connect**, enter the Jetson address (`192.168.55.1` is the usual first guess) and port `8091`, then **Connect**. The gimbal picture replaces the sample feed.

The agent has no login. Keep it on the Ethernet link between the laptop and the aircraft. Do not leave ports `8091` and `8092` open on a shared network. Anyone who can reach those ports can watch the stream or send gyro samples.

With no camera attached, the agent sends a shaky test pattern and a matching gyro so the cable path can be checked on a desk. For the real sensor:

```bash
CAMERA=/dev/video0 python3 jetson/eis_agent.py
```

`CAMERA` has to look like `/dev/video0`. The agent does not pass network input to that process.

## Gimbal gyro

Digital stabilization has to measure the camera, not the airframe. The flight-controller IMU still contains motion the gimbal has already removed.

The agent listens on UDP port `8092` for one JSON datagram per sample. Rates are radians per second. Angles are optional, in radians:

```json
{"t": 12.345, "yawRate": 0.02, "pitchRate": -0.01, "rollRate": 0.004}
```

If the stabilized picture shakes harder than the raw picture, invert that axis under **Mechanical**. Set the lens horizontal field of view there too. The default is 73°. A wrong field of view scales every shift.

The agent does not speak a vendor gimbal SDK. That bridge is the integration point once the gimbal model, firmware, and IMU location are confirmed.

## What the sliders do

| Control | Effect |
| --- | --- |
| Yaw, pitch, roll | How hard the virtual camera refuses shake on that axis. 0% follows the camera. The prototype starts at 80% / 30% / 40%. |
| Maximum linear image crop | Largest share of the frame the warp may spend to hide empty borders. |
| Adaptive cropping | Uses only as much crop as the recent shake needs, up to that maximum. |
| Horizon lock | Pulls roll toward level instead of following a slow roll. |
| Rolling shutter correction | Shears the frame by the yaw rate across the readout. |

Slow stick movement is meant to pass through. Fast shake is what gets removed. Electronic stabilization cannot undo blur that is already in the exposure, and it cannot invent pixels outside the sensor. A notch, prop balance, damping, and a small PID step still belong on the gimbal when the gyro shows a narrow peak.

## Field tests

**Tests** lists EIS-001 through EIS-015. Fly the named condition, then save. The stored number is the residual jitter of the feed in the window at that moment. The log stays in the browser and can be downloaded as JSON.

## Layout

- `lib/eis.ts` — integration, smoothing, crop budget
- `components/bench.tsx` — video window and controls
- `jetson/eis_agent.py` — picture, gyro, and the settings store on the Jetson

`npm test` checks the stabilizer. `python3 jetson/test_motion.py` checks that the agent motion table still matches.
