"""Read a single quota snapshot using the installed Codex CLI's managed login."""
import json
import os
import selectors
import subprocess
import time


def main():
    binary = "/opt/homebrew/bin/codex"
    if not os.access(binary, os.X_OK):
        return {"state": "Codex CLI unavailable"}
    deadline = time.monotonic() + 8
    with subprocess.Popen(
        [binary, "app-server", "--listen", "stdio://", "-c", "analytics.enabled=false"],
        cwd="/private/tmp", stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL, bufsize=0,
    ) as process, selectors.DefaultSelector() as wait:
        wait.register(process.stdout, selectors.EVENT_READ)
        buffer = bytearray()

        def send(method, request=None, params=None):
            payload = {"method": method}
            if request is not None:
                payload["id"] = request
            if params is not None:
                payload["params"] = params
            process.stdin.write((json.dumps(payload) + "\n").encode())

        def receive(request):
            while time.monotonic() < deadline:
                while b"\n" in buffer:
                    i = buffer.index(10)
                    line = bytes(buffer[:i])
                    del buffer[:i+1]
                    try:
                        result = json.loads(line)
                    except ValueError:
                        continue
                    if isinstance(result, dict) and result.get("id") == request:
                        return result.get("result")
                if not wait.select(max(0, deadline - time.monotonic())):
                    break
                chunk = os.read(process.stdout.fileno(), 16384)
                if not chunk or len(buffer) + len(chunk) > 1_000_000:
                    break
                buffer.extend(chunk)
            return None

        try:
            send("initialize", 1, {"clientInfo": {"name": "herdr_mcu", "version": "0.1.0"}})
            if receive(1) is None:
                return {"state": "Provider unavailable"}
            send("initialized")
            send("account/read", 2, {"refreshToken": False})
            account = receive(2)
            auth = ((account or {}).get("account") or {}).get("type")
            if auth not in ("chatgpt", "chatgptAuthTokens"):
                return {"state": "ChatGPT authentication unavailable"}
            send("account/rateLimits/read", 3)
            result = receive(3) or {}
            bucket = ((result.get("rateLimitsByLimitId") or {}).get("codex")
                      or result.get("rateLimits") or {})
            windows = []
            for key in ("primary", "secondary"):
                row = bucket.get(key) or {}
                used, minutes, reset = (row.get(k) for k in
                                        ("usedPercent", "windowDurationMins", "resetsAt"))
                if type(used) in (int, float) and 0 <= used <= 100:
                    windows.append({"used": used,
                                    "minutes": minutes if type(minutes) is int and minutes > 0 else None,
                                    "reset": reset if type(reset) is int and 0 < reset < 253402300799 else None})
            return {"state": "ChatGPT signed in", "windows": windows}
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=1)
                except subprocess.TimeoutExpired:
                    process.kill()


try:
    print(json.dumps(main(), allow_nan=False))
except (OSError, ValueError, TypeError, AttributeError):
    print('{"state":"Provider unavailable"}')
