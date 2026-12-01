#!/usr/bin/env python3
"""ReFly gimbal agent for the Jetson Orin NX, or for a laptop loopback test.

  python3 jetson/eis_agent.py

The bench connects to http://<this-machine>:8091. Camera sources:

  CAMERA=/dev/video0          USB / V4L2 (often the down camera)
  CAMERA=rgb                  ReFly object-detection RGB gimbal snapshots on :8765
  CAMERA=http://127.0.0.1:8765  same, explicit snapshot folder

Otherwise the agent sends a shaky test pattern and the matching gyro.
Gimbal IMU samples can replace that gyro on UDP port 8092.

This process does not open a shell with anything it receives from the network.
"""

from __future__ import annotations

import io
import json
import math
import os
import re
import subprocess
import threading
import time
import urllib.error
import urllib.request
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from motion import axis_angle, axis_rate

HOST = "0.0.0.0"
PORT = 8091
UDP_PORT = 8092
AXES = ("yaw", "pitch", "roll")
VIDEO_RE = re.compile(r"^/dev/video\d+$")
SNAPSHOT_RE = re.compile(r"^https?://(127\.0\.0\.1|localhost)(:\d+)?/?$", re.I)
HREF_RE = re.compile(r'href="([^"]+\.jpe?g)"', re.I)

try:
    from PIL import Image, ImageDraw
except ImportError:  # pragma: no cover - explained at startup
    Image = None
    ImageDraw = None


def clamp(value, lo, hi, default):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, number))


def clamp_settings(data):
    data = data if isinstance(data, dict) else {}
    return {
        "enabled": bool(data.get("enabled", True)),
        "yaw": clamp(data.get("yaw", 80), 0, 100, 80),
        "pitch": clamp(data.get("pitch", 30), 0, 100, 30),
        "roll": clamp(data.get("roll", 40), 0, 100, 40),
        "maxLinearCrop": clamp(data.get("maxLinearCrop", 15), 0, 40, 15),
        "adaptiveCrop": bool(data.get("adaptiveCrop", True)),
        "horizonLock": bool(data.get("horizonLock", True)),
        "rollingShutter": bool(data.get("rollingShutter", False)),
        "hfovDeg": clamp(data.get("hfovDeg", 73), 20, 140, 73),
        "invertYaw": bool(data.get("invertYaw", False)),
        "invertPitch": bool(data.get("invertPitch", False)),
        "invertRoll": bool(data.get("invertRoll", False)),
    }


class State:
    def __init__(self):
        self.lock = threading.Lock()
        self.settings = clamp_settings({})
        self.samples = deque(maxlen=400)
        self.seq = 0
        self.jpeg = b""
        self.frame_t = 0.0
        self.camera = "test-pattern"
        self.last_udp = 0.0
        self.started = time.monotonic()

    def push_sample(self, sample):
        with self.lock:
            self.seq += 1
            stamped = dict(sample)
            stamped["seq"] = self.seq
            self.samples.append(stamped)

    def samples_after(self, seq):
        with self.lock:
            fresh = [sample for sample in self.samples if sample["seq"] > seq]
            last = self.seq
        clean = []
        for sample in fresh:
            item = {
                key: sample[key]
                for key in ("t", "yawRate", "pitchRate", "rollRate", "yaw", "pitch", "roll")
                if key in sample
            }
            clean.append(item)
        return clean, last

    def health(self):
        with self.lock:
            imu = "udp" if time.monotonic() - self.last_udp < 0.5 else "synthetic"
            return {
                "service": "refly-eis-agent",
                "camera": self.camera,
                "imu": imu,
                "port": PORT,
                "udpPort": UDP_PORT,
            }


STATE = State()
WORLD = None
WORLD_SIZE = None


def focal_px(width, hfov_deg):
    return width / 2 / math.tan(math.radians(hfov_deg) / 2)


def build_world(out_w, out_h, scale=1.8):
    world_w, world_h = int(out_w * scale), int(out_h * scale)
    image = Image.new("RGB", (world_w, world_h), (158, 200, 222))
    draw = ImageDraw.Draw(image)
    ox = (world_w - out_w) / 2
    oy = (world_h - out_h) / 2

    def x_at(fraction):
        return ox + fraction * out_w

    def y_at(fraction):
        return oy + fraction * out_h

    draw.polygon(
        [
            x_at(-0.4), y_at(0.72),
            x_at(0.2), y_at(0.28),
            x_at(0.55), y_at(0.62),
            x_at(0.9), y_at(0.24),
            x_at(1.4), y_at(0.7),
            x_at(1.4), y_at(1.2),
            x_at(-0.4), y_at(1.2),
        ],
        fill=(111, 135, 152),
    )
    draw.polygon(
        [
            x_at(-0.45), y_at(1.2),
            x_at(0.15), y_at(0.62),
            x_at(0.7), y_at(0.78),
            x_at(1.45), y_at(0.58),
            x_at(1.45), y_at(1.25),
        ],
        fill=(110, 148, 100),
    )
    draw.polygon(
        [x_at(0.42), y_at(1.15), x_at(0.58), y_at(1.15), x_at(0.64), y_at(0.58), x_at(0.5), y_at(0.58)],
        fill=(215, 195, 160),
    )
    house = (x_at(0.62), y_at(0.46), x_at(0.74), y_at(0.64))
    draw.rectangle(house, fill=(244, 231, 210))
    draw.polygon(
        [(house[0] - 8, house[1]), ((house[0] + house[2]) / 2, house[1] - 36), (house[2] + 8, house[1])],
        fill=(168, 91, 60),
    )
    return image


def render_sensor(yaw, pitch, roll, out_w=854, out_h=480):
    global WORLD, WORLD_SIZE
    if Image is None:
        raise RuntimeError("pillow is not installed")
    if WORLD is None or WORLD_SIZE != (out_w, out_h):
        WORLD = build_world(out_w, out_h)
        WORLD_SIZE = (out_w, out_h)
    yaw_px = focal_px(out_w, 73) * math.tan(yaw)
    pitch_px = focal_px(out_h, 46) * math.tan(pitch)
    # Roll is applied around the shifted view center, matching paintSensor.
    center_x = WORLD.width / 2 + yaw_px
    center_y = WORLD.height / 2 - pitch_px
    rotated = WORLD.rotate(
        -math.degrees(roll),
        resample=getattr(Image, "Resampling", Image).BILINEAR,
        center=(center_x, center_y),
        fillcolor=(158, 200, 222),
    )
    left = int(center_x - out_w / 2)
    top = int(center_y - out_h / 2)
    frame = rotated.crop((left, top, left + out_w, top + out_h))
    # A crop that walks off the world comes back smaller. Pad it back to the sensor size.
    if frame.size != (out_w, out_h):
        padded = Image.new("RGB", (out_w, out_h), (16, 18, 22))
        padded.paste(frame, (0, 0))
        frame = padded
    buffer = io.BytesIO()
    frame.save(buffer, format="JPEG", quality=75)
    return buffer.getvalue()


def pose_at(elapsed):
    return {axis: axis_angle(axis, elapsed) - axis_angle(axis, 0) for axis in AXES}


def sample_at(now, elapsed):
    pose = pose_at(elapsed)
    return {
        "t": now,
        "yawRate": axis_rate("yaw", elapsed),
        "pitchRate": axis_rate("pitch", elapsed),
        "rollRate": axis_rate("roll", elapsed),
        **pose,
    }


def producer():
    snapshot_only = camera_source(os.environ.get("CAMERA", "").strip())[0] == "snapshot"
    next_sample = time.monotonic()
    next_frame = time.monotonic()
    while True:
        now = time.monotonic()
        elapsed = now - STATE.started
        with STATE.lock:
            udp_live = now - STATE.last_udp < 0.5
        if now >= next_sample and not udp_live:
            STATE.push_sample(sample_at(now, elapsed))
            next_sample += 1 / 200
            if next_sample < now - 0.05:
                next_sample = now
        if now >= next_frame:
            with STATE.lock:
                camera_jpeg = STATE.jpeg if STATE.camera != "test-pattern" and STATE.jpeg else b""
            if camera_jpeg:
                frame = camera_jpeg
            elif snapshot_only:
                frame = b""
            else:
                try:
                    pose = pose_at(elapsed)
                    frame = render_sensor(pose["yaw"], pose["pitch"], pose["roll"])
                except Exception:
                    frame = b""
            with STATE.lock:
                if STATE.camera == "test-pattern":
                    STATE.jpeg = frame
                STATE.frame_t = now
                published = STATE.jpeg if STATE.camera != "test-pattern" else frame
                stamp = STATE.frame_t
            # Keep the latest test-pattern frame where the stream handler can see it.
            with STATE.lock:
                if STATE.camera == "test-pattern":
                    STATE.jpeg = published
                    STATE.frame_t = stamp
            next_frame += 1 / 20
            if next_frame < now - 0.1:
                next_frame = now
        time.sleep(0.002)


def camera_loop(device):
    command = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-fflags",
        "nobuffer",
        "-f",
        "v4l2",
        "-i",
        device,
        "-an",
        "-vf",
        "scale=854:480",
        "-r",
        "20",
        "-q:v",
        "6",
        "-f",
        "mjpeg",
        "pipe:1",
    ]
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    buffer = b""
    assert process.stdout is not None
    while True:
        chunk = process.stdout.read(8192)
        if not chunk:
            break
        buffer += chunk
        while True:
            start = buffer.find(b"\xff\xd8")
            end = buffer.find(b"\xff\xd9", start + 2 if start >= 0 else 0)
            if start < 0 or end < 0:
                if start > 0:
                    buffer = buffer[start:]
                elif start < 0 and len(buffer) > 2_000_000:
                    buffer = b""
                break
            frame = buffer[start : end + 2]
            buffer = buffer[end + 2 :]
            with STATE.lock:
                STATE.jpeg = frame
                STATE.camera = device
                STATE.frame_t = time.monotonic()


def camera_source(value):
    raw = (value or "").strip()
    if not raw:
        return None, None
    if raw.lower() in {"rgb", "gimbal"}:
        return "snapshot", "http://127.0.0.1:8765/"
    if VIDEO_RE.fullmatch(raw):
        return "v4l2", raw
    if SNAPSHOT_RE.fullmatch(raw.rstrip("/")) or SNAPSHOT_RE.fullmatch(raw):
        return "snapshot", raw if raw.endswith("/") else raw + "/"
    return None, None


def snapshot_sort_key(name):
    numbers = [int(part) for part in re.findall(r"\d+", name)]
    return tuple(numbers) if numbers else (0,)


def latest_snapshot_name(html, prefix):
    names = [name.split("/")[-1] for name in HREF_RE.findall(html)]
    names = [name for name in names if name.startswith(prefix)]
    if not names:
        return None
    year = time.strftime("%Y")
    month = time.strftime("%Y_%m")
    # Jetson clock is often 1970; live files then start with rgb_1970_.
    epoch_names = [name for name in names if name.startswith(f"{prefix}1970_")]
    today_names = [name for name in names if f"{prefix}{month}" in name or name.startswith(f"{prefix}{year}_")]
    pool = epoch_names or today_names or names
    return max(pool, key=snapshot_sort_key)


def fetch_bytes(url, timeout=3):
    request = urllib.request.Request(url, method="GET")
    with urllib.request.urlopen(request, timeout=timeout) as response:
        if response.status != 200:
            raise urllib.error.HTTPError(url, response.status, "bad status", response.headers, None)
        return response.read()


def read_latest_snapshot(folder, prefix):
    if not os.path.isdir(folder):
        return None, b""
    names = [name for name in os.listdir(folder) if name.startswith(prefix) and name.endswith(".jpg")]
    live = [name for name in names if name.startswith(prefix + "1970_")]
    pool = live or names
    for name in sorted(pool, key=snapshot_sort_key, reverse=True):
        path = os.path.join(folder, name)
        try:
            if os.path.getsize(path) < 1000:
                continue
        except OSError:
            continue
        with open(path, "rb") as handle:
            frame = handle.read()
        if frame.startswith(b"\xff\xd8"):
            return name, frame
    return None, b""


def snapshot_loop(base_url, prefix="rgb_"):
    folder = os.environ.get("RGB_SNAPSHOT_DIR", "/opt/object-detection/rgb_snapshots")
    last_name = ""
    while True:
        try:
            name, frame = read_latest_snapshot(folder, prefix)
            if name is None and base_url.startswith("http"):
                listing = fetch_bytes(base_url, timeout=8).decode("utf-8", "replace")
                candidate = latest_snapshot_name(listing, prefix)
                if candidate:
                    data = fetch_bytes(base_url + candidate, timeout=8)
                    if data.startswith(b"\xff\xd8") and len(data) >= 1000:
                        name, frame = candidate, data
            if name and name != last_name:
                last_name = name
                print("rgb frame", name, len(frame), flush=True)
                with STATE.lock:
                    STATE.jpeg = frame
                    STATE.camera = f"rgb:{name}"
                    STATE.frame_t = time.monotonic()
        except Exception as error:
            print("rgb error", error, flush=True)
        time.sleep(0.4)


def udp_loop():
    import socket

    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.bind((HOST, UDP_PORT))
    while True:
        packet, _addr = sock.recvfrom(8192)
        try:
            body = json.loads(packet.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            continue
        if not isinstance(body, dict):
            continue
        now = time.monotonic()
        sample = {
            "t": now,
            "yawRate": clamp(body.get("yawRate", 0), -50, 50, 0),
            "pitchRate": clamp(body.get("pitchRate", 0), -50, 50, 0),
            "rollRate": clamp(body.get("rollRate", 0), -50, 50, 0),
        }
        for axis in AXES:
            if axis in body:
                sample[axis] = clamp(body.get(axis), -math.pi, math.pi, 0)
        with STATE.lock:
            STATE.last_udp = now
        STATE.push_sample(sample)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def log_message(self, fmt, *args):
        return

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/health":
            self._json(200, STATE.health())
        elif path == "/stabilization":
            with STATE.lock:
                body = dict(STATE.settings)
            self._json(200, body)
        elif path == "/telemetry":
            self._telemetry()
        elif path == "/stream.mjpg":
            self._stream()
        else:
            self._json(404, {"error": "not found"})

    def do_POST(self):
        if self.path.split("?", 1)[0] != "/stabilization":
            self._json(404, {"error": "not found"})
            return
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length > 8192:
            self._json(413, {"error": "body too large"})
            return
        raw = self.rfile.read(length)
        try:
            body = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._json(400, {"error": "expected JSON"})
            return
        settings = clamp_settings(body)
        with STATE.lock:
            STATE.settings = settings
        self._json(200, settings)

    def _json(self, status, body):
        data = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _telemetry(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Connection", "close")
        self.end_headers()
        seen = 0
        try:
            while True:
                batch, seen = STATE.samples_after(seen)
                if batch:
                    payload = json.dumps({"samples": batch}).encode("utf-8")
                    self.wfile.write(b"data: " + payload + b"\n\n")
                else:
                    self.wfile.write(b": keepalive\n\n")
                self.wfile.flush()
                time.sleep(0.05)
        except (BrokenPipeError, ConnectionResetError):
            return

    def _stream(self):
        self.send_response(200)
        self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=frame")
        self.send_header("Connection", "close")
        self.end_headers()
        last_t = -1.0
        try:
            while True:
                with STATE.lock:
                    frame = STATE.jpeg
                    stamp = STATE.frame_t
                if frame and stamp != last_t:
                    last_t = stamp
                    header = (
                        b"--frame\r\nContent-Type: image/jpeg\r\n"
                        + f"X-Timestamp: {stamp:.6f}\r\n".encode("ascii")
                        + f"Content-Length: {len(frame)}\r\n\r\n".encode("ascii")
                    )
                    self.wfile.write(header + frame + b"\r\n")
                    self.wfile.flush()
                time.sleep(0.02)
        except (BrokenPipeError, ConnectionResetError):
            return


def main():
    device = os.environ.get("CAMERA", "").strip()
    kind, source = camera_source(device)
    if device and kind is None:
        raise SystemExit("CAMERA must be /dev/videoN, rgb, or http://127.0.0.1:8765")
    if not device and Image is None:
        raise SystemExit("Install pillow for the test pattern: python3 -m pip install pillow")
    if kind == "v4l2":
        threading.Thread(target=camera_loop, args=(source,), daemon=True, name="camera").start()
    elif kind == "snapshot":
        prefix = os.environ.get("SNAPSHOT_PREFIX", "rgb_").strip() or "rgb_"
        threading.Thread(
            target=snapshot_loop,
            args=(source, prefix),
            daemon=True,
            name="rgb-snapshots",
        ).start()
    threading.Thread(target=udp_loop, daemon=True, name="gyro-udp").start()
    threading.Thread(target=producer, daemon=True, name="frames").start()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"ReFly gimbal agent on http://0.0.0.0:{PORT}  (UDP gyro {UDP_PORT})")
    server.serve_forever()


if __name__ == "__main__":
    main()
