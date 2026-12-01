# ReFly gimbal stabilization bench

Open the hosted preview: [https://gimbal-bench.apps.grok.bot](https://gimbal-bench.apps.grok.bot)

That public page can show the sample landscape and the sliders. It **cannot** see a drone on a LAN cable. For the aircraft, run the bench on the laptop that has the Ethernet plug.

A bench for the ReFly two-axis gimbal. Pitch and roll are mechanical. Yaw is not. The bench removes high-frequency shake on all three axes, with most of the effort on yaw, and it keeps a raw view so precision landing can stay on the original image geometry.

## Run the bench on the laptop

```bash
cd ~/Gyro-based-stabilization
npm install
npm test
npx next dev --turbopack -p 3848 -H 127.0.0.1
```

Open **http://127.0.0.1:3848**. If port 3847 is already taken (Cursor often holds it), stay on 3848.

Use **Raw**, **Stabilized**, and **Split**. At 15% maximum linear crop the retained area is 72.2%.

## Connect this ReFly (refly-sf-009)

On the aircraft we used, the laptop Ethernet was already `10.0.1.1/16` (`enp2s0` UP). The Jetson was `10.0.3.41`. Do not change that to `192.168.55.10` unless `ip -br addr` shows no `10.0.` address.

```bash
ip -br addr
ping -c 3 10.0.3.41
ssh tective@10.0.3.41
```

The SSH user on this image is **`tective`**, not `nvidia`. The Jetson has no DNS to GitHub, so copy the project from the laptop:

```bash
# laptop
scp -r ~/Gyro-based-stabilization tective@10.0.3.41:~
```

On the Jetson:

```bash
cd ~/Gyro-based-stabilization
CAMERA=rgb python3 jetson/eis_agent.py
```

`CAMERA=rgb` is the **gimbal**. `/dev/video0` is the USB global-shutter **down camera** used for landing, not the gimbal. CSI Argus has no sensor on this unit. Object-detection already grabs RGB (`--input-mount rgb`, HTTP :8765) and thermal (:8770). Live RGB stills are:

`/opt/object-detection/rgb_snapshots/rgb_1970_01_01_*.jpg`

The Jetson clock is often 1 Jan 1970, so new frames use that date. Older `rgb_2026_*` files are previous flights. The newest `1970` file can be empty while it is still being written; the agent skips those.

Leave the SSH session running until it prints `rgb frame rgb_1970_01_01_…`. Then on the laptop:

```bash
curl -s --max-time 3 http://10.0.3.41:8091/health
```

Health should include `"camera": "rgb:…"`. In the bench, **Connect**, host `10.0.3.41`, port `8091`.

The agent has no login. Keep ports `8091` and `8092` on this Ethernet link only.

### Camera environment

| `CAMERA` | Picture |
| --- | --- |
| unset | Test pattern (needs Pillow) |
| `rgb` or `gimbal` | RGB gimbal snapshots (this aircraft) |
| `/dev/video0` | Down camera |
| `http://127.0.0.1:8765` | Same RGB folder, over the snapshot HTTP if the disk path is missing |

`RGB_SNAPSHOT_DIR` overrides the folder (default `/opt/object-detection/rgb_snapshots`).

## Gimbal gyro

Digital stabilization has to measure the camera, not the airframe. Send one JSON datagram per sample to UDP port `8092`. Rates are radians per second. Angles are optional, in radians:

```json
{"t": 12.345, "yawRate": 0.02, "pitchRate": -0.01, "rollRate": 0.004}
```

If the stabilized picture shakes harder than the raw picture, invert that axis under **Mechanical**. Horizontal field of view defaults to 73°.

## What the sliders do

| Control | Effect |
| --- | --- |
| Yaw, pitch, roll | How hard the virtual camera refuses shake on that axis. 0% follows the camera. The prototype starts at 80% / 30% / 40%. |
| Maximum linear image crop | Largest share of the frame the warp may spend to hide empty borders. |
| Adaptive cropping | Uses only as much crop as the recent shake needs, up to that maximum. |
| Horizon lock | Pulls roll toward level instead of following a slow roll. |
| Rolling shutter correction | Shears the frame by the yaw rate across the readout. |

Electronic stabilization cannot undo blur that is already in the exposure. A notch, prop balance, damping, and a small PID step still belong on the gimbal when the gyro shows a narrow peak.

## Field tests

**Tests** lists EIS-001 through EIS-015. Fly the named condition, then save. The stored number is the residual jitter of the feed in the window at that moment.

## Layout

- `lib/eis.ts` — integration, smoothing, crop budget
- `components/bench.tsx` — video window and controls
- `jetson/eis_agent.py` — picture, gyro, and the settings store on the Jetson

`npm test` checks the stabilizer. `python3 jetson/test_motion.py` checks that the agent motion table still matches.
