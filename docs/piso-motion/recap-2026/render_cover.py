#!/usr/bin/env python3
import base64, json, os, subprocess, sys, time, urllib.request
import websocket

W, H = 1080, 1920
PORT = 9333
CHROME = "/usr/bin/google-chrome"
URL = "file:///tmp/retro/cover.html"

def start_chrome():
    proc = subprocess.Popen([
        CHROME, "--headless=new", "--disable-gpu", "--no-sandbox",
        "--hide-scrollbars", "--mute-audio",
        f"--window-size={W},{H}", "--force-device-scale-factor=1",
        f"--remote-debugging-port={PORT}",
        "--user-data-dir=/tmp/retro/chrome-profile",
        URL,
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    ws_url = None
    for _ in range(120):
        try:
            data = json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json"))
            for t in data:
                if t.get("type") == "page" and t.get("webSocketDebuggerUrl"):
                    ws_url = t["webSocketDebuggerUrl"]; break
            if ws_url: break
        except Exception:
            pass
        time.sleep(0.25)
    if not ws_url:
        proc.kill(); raise SystemExit("no devtools")
    return proc, ws_url

class CDP:
    def __init__(self, ws_url):
        self.ws = websocket.create_connection(ws_url, max_size=200*1024*1024)
        self.i = 0
    def send(self, method, **params):
        self.i += 1
        self.ws.send(json.dumps({"id": self.i, "method": method, "params": params}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == self.i:
                if "error" in msg: raise RuntimeError(msg["error"])
                return msg.get("result", {})
    def eval(self, expr):
        r = self.send("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True)
        return r.get("result", {}).get("value")
    def shot(self):
        r = self.send("Page.captureScreenshot", format="jpeg", quality=94, captureBeyondViewport=False)
        return base64.b64decode(r["data"])

def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "test"
    proc, ws = start_chrome()
    try:
        c = CDP(ws)
        c.send("Page.enable")
        c.send("Runtime.enable")
        c.send("Emulation.setDeviceMetricsOverride", width=W, height=H, deviceScaleFactor=1, mobile=False)
        c.send("Page.reload")
        time.sleep(1.0)
        # wait for page ready
        for _ in range(80):
            try:
                if c.eval("typeof renderAt === 'function'"):
                    break
            except Exception:
                pass
            time.sleep(0.25)
        total = c.eval("window.TOTAL")
        fps = c.eval("window.FPS") or 60
        print("total", total, "fps", fps, file=sys.stderr)

        if mode == "test":
            for t in [float(x) for x in sys.argv[2:]] or [0.5, 2.0, 5.0, 9.0, 14.0, 21.0, 27.0, 34.0]:
                c.eval(f"renderAt({t})")
                time.sleep(0.12)
                open(f"/tmp/retro/test_{t:05.1f}.png", "wb").write(c.shot())
                print("shot", t, file=sys.stderr)
            return

        if mode == "chunk":
            out = sys.argv[2]; start = int(sys.argv[3]); end = int(sys.argv[4])
            cmd = ["ffmpeg", "-y", "-f", "image2pipe", "-vcodec", "mjpeg", "-framerate", str(fps), "-i", "-",
                   "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", out]
            ff = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=open('/tmp/retro/ff.log','wb'))
            t0 = time.time()
            for k in range(start, end):
                t = k / fps
                c.eval(f"renderAt({t})")
                ff.stdin.write(c.shot())
                if k % 200 == 0:
                    print(f"frame {k}/{end} {time.time()-t0:.0f}s", file=sys.stderr)
            ff.stdin.close(); ff.wait()
            print("part done", out, file=sys.stderr)
            return

        if mode == "render":
            out = sys.argv[2]
            audio = sys.argv[3] if len(sys.argv) > 3 else None
            n = int(round(total * fps))
            cmd = ["ffmpeg", "-y", "-f", "image2pipe", "-framerate", str(fps), "-i", "-"]
            if audio:
                cmd += ["-i", audio]
            cmd += ["-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
                    "-movflags", "+faststart"]
            if audio:
                cmd += ["-c:a", "aac", "-b:a", "192k", "-shortest"]
            cmd += [out]
            ff = subprocess.Popen(cmd, stdin=subprocess.PIPE)
            t0 = time.time()
            for k in range(n):
                t = k / fps
                c.eval(f"renderAt({t})")
                ff.stdin.write(c.shot())
                if k % 120 == 0:
                    print(f"frame {k}/{n} {time.time()-t0:.0f}s", file=sys.stderr)
            ff.stdin.close()
            ff.wait()
            print("done", out, file=sys.stderr)
    finally:
        proc.terminate()

main()
