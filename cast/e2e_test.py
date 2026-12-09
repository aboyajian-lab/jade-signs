#!/usr/bin/env python3
"""
End-to-end test for the Jade screen cast (cast.html + cast/cast-receiver.js).

Runs real browsers (headless Chromium via Playwright) against a LOCAL PeerServer:
  - TV:     cast/receiver-test.html?room=...&signal=local
  - Laptop: cast.html?signal=local&teststream=1
The laptop uses the test-only ?teststream=1 hook (a moving canvas pattern + tone)
because headless Chromium has no screen to capture. Everything after capture —
signaling, WebRTC media, data messages, timeouts, reconnects — is the real path.

Usage (from the repo root):
  python3 -m http.server 8102 &          # the test starts one if 8102 is free
  python3 cast/e2e_test.py [--shots DIR] [--peerjs PATH_TO_peerjs_BIN]

The test starts and stops its own PeerServer on localhost:9000 (it kills and
restarts it to test the TV's offline/reconnect behavior). Exit code 0 = all passed.
"""
import argparse
import json
import os
import socket
import subprocess
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = "http://localhost:8102"
FLAGS = [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--enable-usermedia-screen-capturing",
    "--auto-select-desktop-capture-source=Entire screen",
    "--autoplay-policy=no-user-gesture-required",
]

results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond), detail, time.strftime("%H:%M:%S")))
    print(time.strftime("%H:%M:%S ") + ("PASS " if cond else "FAIL ") + name + (("  — " + detail) if detail else ""), flush=True)
    return cond


def port_open(port):
    s = socket.socket()
    s.settimeout(0.5)
    try:
        s.connect(("127.0.0.1", port))
        return True
    except OSError:
        return False
    finally:
        s.close()


def wait_for(fn, timeout=15.0, step=0.2):
    end = time.time() + timeout
    last = None
    while time.time() < end:
        try:
            last = fn()
            if last:
                return last
        except Exception as e:  # page may be mid-navigation
            last = e
        time.sleep(step)
    return False


class PeerServer:
    def __init__(self, binpath):
        self.bin = binpath
        self.proc = None

    def start(self):
        self.proc = subprocess.Popen(
            [self.bin, "--port", "9000", "--path", "/", "--host", "127.0.0.1", "--alive_timeout", "20000"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if not wait_for(lambda: port_open(9000), 10):
            raise RuntimeError("PeerServer did not start")

    def stop(self):
        if self.proc:
            self.proc.terminate()
            try:
                self.proc.wait(5)
            except subprocess.TimeoutExpired:
                self.proc.kill()
            self.proc = None
        wait_for(lambda: not port_open(9000), 5)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--shots", default="/home/claude/work/out/cast-shots")
    ap.add_argument("--peerjs", default=os.environ.get("PEERJS_BIN", "/home/claude/work/tools/node_modules/.bin/peerjs"))
    args = ap.parse_args()
    os.makedirs(args.shots, exist_ok=True)

    http = None
    if not port_open(8102):
        http = subprocess.Popen([sys.executable, "-m", "http.server", "8102"], cwd=ROOT,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        wait_for(lambda: port_open(8102), 10)
    if port_open(9000):
        print("Port 9000 is busy; stop any other PeerServer first.", file=sys.stderr)
        return 2

    server = PeerServer(args.peerjs)
    server.start()
    consoles = []

    def shot(page, name, sizes=((1440, 900), (390, 844))):
        orig = page.viewport_size
        for w, h in sizes:
            page.set_viewport_size({"width": w, "height": h})
            time.sleep(0.25)
            page.screenshot(path=os.path.join(args.shots, f"sender-{name}-{w}x{h}.png"), full_page=True)
        page.set_viewport_size(orig)

    def tv_shot(page, name):
        page.screenshot(path=os.path.join(args.shots, f"receiver-{name}-1920x1080.png"))

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=FLAGS)

            def tv_page(room, ctx=None):
                ctx = ctx or browser.new_context(viewport={"width": 1920, "height": 1080})
                pg = ctx.new_page()
                pg.on("console", lambda m: consoles.append(time.strftime("%H:%M:%S ") + "[tv " + room + "] " + m.text))
                pg.on("pageerror", lambda e: consoles.append("[tv PAGEERROR] " + str(e)))
                pg.goto(f"{BASE}/cast/receiver-test.html?room={room}&signal=local&debug=0")
                return pg

            def sender_page(extra="", ctx=None):
                ctx = ctx or browser.new_context(viewport={"width": 1440, "height": 900})
                pg = ctx.new_page()
                pg.on("console", lambda m: consoles.append(time.strftime("%H:%M:%S ") + "[laptop] " + m.text))
                pg.on("pageerror", lambda e: consoles.append("[laptop PAGEERROR] " + str(e)))
                pg.goto(f"{BASE}/cast.html?signal=local&teststream=1{extra}")
                return pg

            def tv_code(pg):
                return pg.evaluate("window.__castTest && window.__castTest.status === 'ready' && window.__castTest.code")

            def alert_key(pg):
                return pg.evaluate("(function(){var a=document.getElementById('alert');return a.hidden?null:a.getAttribute('data-key')})()")

            def enter_code(pg, code):
                pg.fill("#code", "")
                pg.type("#code", code, delay=40)

            def wait_found(pg):
                return wait_for(lambda: "Found the" in pg.inner_text("#code-status"), 20)

            def wait_live(pg):
                return wait_for(lambda: pg.evaluate("document.getElementById('live-state').classList.contains('on')"), 20)

            def ended(tv):
                return tv.evaluate("window.__castTest.ended.slice()")

            # ---------------------------------------------------------------- TV up
            tv = tv_page("conference")
            code1 = wait_for(lambda: tv_code(tv), 20)
            check("TV registers and shows a 6-digit code", code1 and len(code1) == 6 and code1.isdigit(), str(code1))
            time.sleep(0.5)
            tv_shot(tv, "ready")
            shown = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "cast-config.json")))["displayUrl"]
            check("TV strip shows the address from cast-config.json", shown in tv.inner_text("#strip"), shown)

            # ---------------------------------------------------------- code entry
            lap = sender_page()
            wait_for(lambda: lap.evaluate("document.body.dataset.view === 'entry'"), 10)
            time.sleep(0.6)
            shot(lap, "01-code-entry")

            wrong = "%06d" % ((int(code1) + 500001) % 1000000)
            enter_code(lap, wrong)
            t0 = time.time()
            got = wait_for(lambda: alert_key(lap) == "missing", 25)
            check("Wrong code is rejected", got, "after %.1fs" % (time.time() - t0))
            check("Wrong-code message text", "That code isn't on a screen right now." in lap.inner_text("#alert")
                  and "the code changes after each use" in lap.inner_text("#alert"))
            shot(lap, "02-wrong-code")

            # paste with a space, as people copy it off the TV
            lap.fill("#code", "")
            lap.evaluate("""(c)=>{const i=document.getElementById('code');i.focus();i.value=c;
                           i.dispatchEvent(new Event('input',{bubbles:true}))}""", code1[:3] + " " + code1[3:])
            check("Pasted code with a space is normalised", lap.input_value("#code") == code1, lap.input_value("#code"))
            check("Correct code finds the TV", wait_found(lap), lap.inner_text("#code-status"))
            check("Finds the right room", "Conference Room" in lap.inner_text("#code-status"))
            shot(lap, "03-code-found")

            # --------------------------------------------------------------- share
            lap.click("#share-btn")
            check("Sender reaches 'On the TV now'", wait_live(lap), lap.inner_text("#live-state"))
            check("TV fires onStart and shows video layer", wait_for(lambda: tv.evaluate("document.body.classList.contains('live')"), 10))
            vw = wait_for(lambda: tv.evaluate("document.getElementById('cast-video').videoWidth"), 10)
            check("TV video has a live track with non-zero videoWidth", vw and vw > 0, f"videoWidth={vw}")
            t_a = tv.evaluate("document.getElementById('cast-video').currentTime")
            time.sleep(1.5)
            t_b = tv.evaluate("document.getElementById('cast-video').currentTime")
            check("TV video currentTime advances", t_b > t_a + 0.5, f"{t_a:.2f} -> {t_b:.2f}")
            tracks = tv.evaluate("(function(){var s=document.getElementById('cast-video').srcObject;return s?{v:s.getVideoTracks().length,a:s.getAudioTracks().length,live:s.getVideoTracks()[0].readyState}:null})()")
            check("TV stream carries video + audio tracks", tracks and tracks["v"] == 1 and tracks["a"] >= 1 and tracks["live"] == "live", json.dumps(tracks))
            check("TV plays with sound (unmuted)", tv.evaluate("document.getElementById('cast-video').muted") is False)
            check("TV status is 'connecting' during a share", tv.evaluate("window.__castTest.status") == "connecting")
            sp = wait_for(lambda: (lambda r: r if r.get("maxBitrate") else None)(lap.evaluate("window.__castSenderTest.senderParams()")), 5)
            check("Sender capped at 2.5 Mbps / 24 fps with contentHint 'detail'",
                  sp and sp.get("maxBitrate") == 2500000 and sp.get("maxFramerate") == 24 and sp.get("contentHint") == "detail", json.dumps(sp))
            time.sleep(0.8)
            shot(lap, "04-sharing")
            tv_shot(tv, "live-share")

            # ---------------------------------------------------------------- volume
            lap.evaluate("""()=>{const r=document.getElementById('volume');r.value=40;r.dispatchEvent(new Event('input',{bubbles:true}))}""")
            got = wait_for(lambda: abs(tv.evaluate("document.getElementById('cast-video').volume") - 0.4) < 0.01, 5)
            check("Volume message sets videoEl.volume", got, str(tv.evaluate("document.getElementById('cast-video').volume")))

            # ------------------------------------------------------- second sender
            lap2 = sender_page()
            wait_for(lambda: lap2.evaluate("document.body.dataset.view === 'entry'"), 10)
            enter_code(lap2, code1)
            got = wait_for(lambda: alert_key(lap2) == "busy", 20)
            check("Second sender gets 'This screen is in use'", got and "This screen is in use." in lap2.inner_text("#alert"))
            shot(lap2, "05-screen-in-use")
            # and it does not disturb the share
            check("First share still live after the second attempt", tv.evaluate("document.body.classList.contains('live')"))
            lap2.context.close()

            # ------------------------------------------------------------ stop
            lap.click("#stop-btn")
            got = wait_for(lambda: "sender-stopped" in ended(tv), 8)
            check("Sender stop -> receiver onEnd('sender-stopped')", got, json.dumps(ended(tv)))
            code2 = wait_for(lambda: tv_code(tv) if tv_code(tv) != code1 else None, 15)
            check("Receiver shows a NEW code after the session", code2 and code2 != code1, f"{code1} -> {code2}")
            check("Receiver video layer hidden again", not tv.evaluate("document.body.classList.contains('live')"))
            check("Sender shows 'Your screen is off the TV'", alert_key(lap) == "stopped")
            shot(lap, "06-stopped")
            enter_code(lap, code1)
            check("Old code no longer works", wait_for(lambda: alert_key(lap) == "missing", 25))

            # -------------------------------------------------- staff kill switch
            enter_code(lap, code2)
            wait_found(lap)
            lap.click("#share-btn")
            check("Second share goes live", wait_live(lap))
            wait_for(lambda: tv.evaluate("document.body.classList.contains('live')"), 10)
            tv.bring_to_front()  # headless only delivers keys to the focused page; the real TV has one page
            tv.keyboard.press("ArrowDown")
            got = wait_for(lambda: "staff" in ended(tv), 5)
            check("Key press on the TV ends the session with 'staff'", got, json.dumps(ended(tv)) +
                  " tv-live=%s" % tv.evaluate("document.body.classList.contains('live')"))
            check("Sender is told the room ended it", wait_for(lambda: alert_key(lap) == "ended-staff", 8))
            shot(lap, "07-ended-by-room")
            code3 = wait_for(lambda: tv_code(tv) if tv_code(tv) not in (code1, code2) else None, 15)
            check("New code after staff end", bool(code3), str(code3))

            # -------------------------------------------------- native Stop bar
            enter_code(lap, code3)
            wait_found(lap)
            lap.click("#share-btn")
            wait_live(lap)
            lap.evaluate("window.__castSenderTest.nativeStop()")
            got = wait_for(lambda: ended(tv).count("sender-stopped") >= 2, 8)
            check("Browser's own 'Stop sharing' ends the TV session", got, json.dumps(ended(tv)))
            code4 = wait_for(lambda: tv_code(tv) if tv_code(tv) not in (code1, code2, code3) else None, 15)

            # -------------------------------------------- frozen laptop (no pings)
            enter_code(lap, code4)
            wait_found(lap)
            lap.click("#share-btn")
            wait_live(lap)
            lap.evaluate("window.__castSenderTest.freeze()")
            t0 = time.time()
            got = wait_for(lambda: "disconnected" in ended(tv), 20)
            check("Silent sender for >10 s -> onEnd('disconnected')", got, "after %.1fs" % (time.time() - t0))
            code5 = wait_for(lambda: tv_code(tv) if tv_code(tv) not in (code1, code2, code3, code4) else None, 15)
            # The frozen laptop page is told when it can still hear the TV
            wait_for(lambda: alert_key(lap) is not None, 5)
            check("Sender shows connection lost", alert_key(lap) in ("lost", "ended-error"), str(alert_key(lap)))

            # ------------------------------------------------------- tab closed
            lap3 = sender_page()
            wait_for(lambda: lap3.evaluate("document.body.dataset.view === 'entry'"), 10)
            enter_code(lap3, code5)
            wait_found(lap3)
            lap3.click("#share-btn")
            check("Fresh laptop tab goes live (code %s)" % code5, wait_live(lap3))
            n_before = len(ended(tv))
            t0 = time.time()
            lap3.close(run_before_unload=True)
            got = wait_for(lambda: len(ended(tv)) > n_before, 15)
            check("Closing the laptop tab ends the TV session", got,
                  "reason=%s after %.1fs" % (ended(tv)[-1] if got else None, time.time() - t0))
            code6 = wait_for(lambda: tv_code(tv) if tv_code(tv) not in (code1, code2, code3, code4, code5) else None, 15)

            # ------------------------------------- session time limit (coworking)
            ctx_short = browser.new_context(viewport={"width": 1920, "height": 1080})

            def short_cfg(route):
                cfg = json.load(open(os.path.join(ROOT, "cast", "cast-config.json")))
                cfg["maxSessionMinutes"] = 0.12  # ~7 s
                route.fulfill(status=200, content_type="application/json", body=json.dumps(cfg))
            ctx_short.route("**/cast/cast-config.json", short_cfg)
            tv_cw = tv_page("coworking", ctx_short)
            cw_code = wait_for(lambda: tv_code(tv_cw), 20)
            enter_code(lap, cw_code)
            check("Probe finds a TV in another room (coworking)", wait_found(lap) and "Coworking Room" in lap.inner_text("#code-status"))
            lap.click("#share-btn")
            wait_live(lap)
            got = wait_for(lambda: "timeout" in ended(tv_cw), 20)
            check("maxSessionMinutes -> onEnd('timeout')", got, json.dumps(ended(tv_cw)))
            check("Sender told the time limit was reached", wait_for(lambda: alert_key(lap) == "ended-timeout", 8))
            shot(lap, "08-time-limit")
            ctx_short.close()

            # ------------------------------------- autoplay with sound refused
            # Simulates a kiosk browser that refuses autoplay with sound (play() rejects
            # NotAllowedError unless the element is muted), as Chromium does by policy.
            b2 = p.chromium.launch(headless=True, args=[f for f in FLAGS if "autoplay" not in f])
            ctx_m = b2.new_context(viewport={"width": 1920, "height": 1080})
            ctx_m.add_init_script("""(function(){var orig=HTMLMediaElement.prototype.play;
                HTMLMediaElement.prototype.play=function(){ if(!this.muted) return Promise.reject(
                new DOMException('play() failed because the user did not interact','NotAllowedError'));
                return orig.apply(this,arguments);};})();""")
            tv_m = ctx_m.new_page()
            tv_m.on("console", lambda m: consoles.append("[tv-muted] " + m.text))
            tv_m.goto(f"{BASE}/cast/receiver-test.html?room=leasing&signal=local")
            m_code = wait_for(lambda: tv_code(tv_m), 20)
            enter_code(lap, m_code)
            wait_found(lap)
            lap.click("#share-btn")
            wait_live(lap)
            muted = wait_for(lambda: tv_m.evaluate("document.getElementById('cast-video').muted"), 5)
            note = wait_for(lambda: "Sound is off on the TV" in lap.inner_text("#sound-note"), 5)
            check("Autoplay-with-sound refused -> muted playback, sender says 'Sound is off on the TV'",
                  muted and note, f"muted={muted}")
            if note:
                shot(lap, "09-sound-off")
            lap.click("#stop-btn")
            wait_for(lambda: alert_key(lap) == "stopped", 5)
            b2.close()

            # ---------------------------------------------- relay needed (ICE fails)
            ctx_relay = browser.new_context(viewport={"width": 1440, "height": 900})

            def relay_cfg(route):
                cfg = json.load(open(os.path.join(ROOT, "cast", "cast-config.json")))
                cfg["iceTransportPolicy"] = "relay"  # no TURN configured -> no usable route
                route.fulfill(status=200, content_type="application/json", body=json.dumps(cfg))
            ctx_relay.route("**/cast/cast-config.json", relay_cfg)
            lap_r = sender_page(ctx=ctx_relay)
            wait_for(lambda: lap_r.evaluate("document.body.dataset.view === 'entry'"), 10)
            enter_code(lap_r, code6)
            t0 = time.time()
            got = wait_for(lambda: alert_key(lap_r) == "relay", 25)
            check("ICE failure surfaces the relay message within ~12 s", got and (time.time() - t0) < 20,
                  "after %.1fs" % (time.time() - t0))
            check("Relay message names the fix", "relay needs to be turned on" in lap_r.inner_text("#alert"))
            shot(lap_r, "10-could-not-connect")
            ctx_relay.close()

            # -------------------------------------------- picker cancelled / denied
            ctx_d = browser.new_context(viewport={"width": 1440, "height": 900})
            ctx_d.add_init_script("""navigator.mediaDevices.getDisplayMedia = () =>
                Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));""")
            lap_d = ctx_d.new_page()
            lap_d.goto(f"{BASE}/cast.html?signal=local&code={code6}")
            wait_found(lap_d)
            check("?code= pre-fills the field", lap_d.input_value("#code") == code6)
            lap_d.click("#share-btn")
            check("Cancelled picker shows the permission message", wait_for(lambda: alert_key(lap_d) == "denied", 8))
            shot(lap_d, "11-picker-cancelled")
            ctx_d.close()

            # -------------------------------------------------- phone / old browser
            iphone = p.devices["iPhone 13"]
            ctx_ph = browser.new_context(**iphone)
            ph = ctx_ph.new_page()
            ph.goto(f"{BASE}/cast.html")
            check("Phone gets the 'use a laptop' page", wait_for(lambda: ph.evaluate("document.body.dataset.view === 'unsupported'"), 8)
                  and "Phones and tablets" in ph.inner_text("#view-unsupported"))
            ph.screenshot(path=os.path.join(args.shots, "sender-12-phone-390x844.png"), full_page=True)
            ctx_ph.close()

            ctx_old = browser.new_context(viewport={"width": 1440, "height": 900})
            ctx_old.add_init_script("delete MediaDevices.prototype.getDisplayMedia;")
            old = ctx_old.new_page()
            old.goto(f"{BASE}/cast.html")
            check("Browser without screen sharing gets a plain message",
                  wait_for(lambda: old.evaluate("document.body.dataset.view === 'unsupported'"), 8)
                  and "latest Chrome, Edge, Safari or Firefox" in old.inner_text("#view-unsupported"))
            shot(old, "13-unsupported-browser")
            ctx_old.close()

            # ---------------------------------------- signaling down and back up
            server.stop()
            t0 = time.time()
            got = wait_for(lambda: tv.evaluate("window.__castTest.status") == "offline", 20)
            check("PeerServer killed -> receiver reports 'offline'", got, "after %.1fs" % (time.time() - t0))
            tv_shot(tv, "offline")
            lap_o = sender_page()
            got = wait_for(lambda: alert_key(lap_o) == "offline", 20)
            check("Sender shows the service-unreachable message", got)
            shot(lap_o, "14-service-offline")
            lap_o.context.close()
            time.sleep(3)
            server.start()
            t0 = time.time()
            got = wait_for(lambda: tv_code(tv), 75)
            check("PeerServer back -> receiver 'ready' with a code", got, "code=%s after %.1fs" % (got, time.time() - t0))
            if got:
                lap.reload()
                wait_for(lambda: lap.evaluate("document.body.dataset.view === 'entry'"), 10)
                enter_code(lap, got)
                check("Laptop can find the TV again after the outage", wait_found(lap),
                      "status=%r alert=%r" % (lap.inner_text("#code-status"), alert_key(lap)))

            errors = [c for c in consoles if "PAGEERROR" in c or "Uncaught" in c]
            check("No uncaught page errors", not errors, "; ".join(errors[:5]))
            browser.close()
    finally:
        with open(os.path.join(args.shots, "e2e-console.log"), "w") as fh:
            fh.write("\n".join(consoles))
        server.stop()
        if http:
            http.terminate()

    passed = sum(1 for r in results if r[1])
    print("\n%d/%d checks passed" % (passed, len(results)))
    for name, ok, detail, _ in results:
        if not ok:
            print("FAILED: " + name + (" — " + detail if detail else ""))
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
