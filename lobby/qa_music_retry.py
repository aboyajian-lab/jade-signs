"""Lobby music keeps trying when YouTube is unreachable at start (lobby.js v8). Real page, fake YouTube."""
import sys, json, time
from playwright.sync_api import sync_playwright
B = "http://localhost:8111/"; fails = 0
FAKE = r"""
(function(){ var n = window.__fakePlayers || 0;
 function P(id, o){ var me=this; n++; window.__fakePlayers=n; var st=-1, muted=false;
   var el=document.getElementById(id), f=document.createElement('iframe'); if(el&&el.parentNode) el.parentNode.replaceChild(f, el);
   me.destroy=function(){ if(f.parentNode) f.parentNode.removeChild(f); };
   ['setLoop','setShuffle','setVolume','unloadModule','setOption','seekTo','nextVideo'].forEach(function(m){ me[m]=function(){}; });
   me.pauseVideo=function(){ st=2; };
   me.unMute=function(){ muted=false; if (window.__strict && st===1) st=2; }; me.mute=function(){muted=true}; me.isMuted=function(){return muted};
   me.playVideo=function(){ if (window.__strict && !muted) return; st=1; o.events.onStateChange({data:1}); };
   me.getPlayerState=function(){return st}; me.getCurrentTime=function(){ return Date.now()/1000 };
   me.getVideoData=function(){ return {title:'Fake track', video_id:o.videoId}; };
   me.getPlaylist=function(){return []}; me.getPlaylistIndex=function(){return -1}; me.getVolume=function(){return 35}; me.getOptions=function(){return []};
   if (!(window.__neverReadyFirst && n===1)) setTimeout(function(){ o.events.onReady({target:me}); }, 300);
 }
 window.YT={Player:P, PlayerState:{}}; if (window.onYouTubeIframeAPIReady) window.onYouTubeIframeAPIReady();
})();"""
WX = json.dumps({"current": {"temperature_2m": 74, "apparent_temperature": 75, "weather_code": 1, "is_day": 1},
                 "hourly": {"time": [], "temperature_2m": [], "weather_code": [], "precipitation_probability": []},
                 "daily": {"time": [], "weather_code": [], "temperature_2m_max": [], "temperature_2m_min": []}})
def rep(name, ok, info=""):
    global fails; print(("PASS  " if ok else "FAIL  ") + name.ljust(46) + str(info)); fails += 0 if ok else 1
def run(p, name, fail_first, never_ready_first, steps, expect, at="2026-12-11T13:00", strict=False):
    b = p.chromium.launch(); ctx = b.new_context(viewport={"width": 1280, "height": 720}); pg = ctx.new_page()
    hits = {"api": 0}
    def api(route):
        hits["api"] += 1
        if hits["api"] <= fail_first: route.abort()
        else: route.fulfill(status=200, content_type="application/javascript", body=FAKE)
    pg.route("**://www.youtube.com/iframe_api*", api)
    pg.route("**://api.open-meteo.com/**", lambda r: r.fulfill(status=200, content_type="application/json", body=WX))
    if never_ready_first: pg.add_init_script("window.__neverReadyFirst = true;")
    if strict: pg.add_init_script("window.__strict = true;")
    pg.clock.install()
    pg.goto(B + "lobby.html?at=" + at); pg.wait_for_function("window.__lobbyMusic", timeout=30000)
    # the page boots on real time (fonts, files); only then do the page's timers mean anything
    t0 = time.time()
    while time.time() - t0 < 30:
        if pg.evaluate("document.body.getAttribute('data-booted') === '1' && window.__lobbyMusic().apiTries >= 1 && (%s || (window.__fakePlayers || 0) >= 1)" % ("true" if fail_first else "false")): break
        pg.clock.run_for(50); time.sleep(0.2)
    for ms in steps:
        pg.clock.run_for(ms); time.sleep(0.4)
    m = pg.evaluate("window.__lobbyMusic()"); tile = pg.evaluate("!document.getElementById('music-tile').hidden")
    got = {"state": m.get("state"), "muted": m.get("muted"), "tile": tile, "ready": m.get("ready"), "apiTries": m.get("apiTries"), "notReady": m.get("notReady"), "players": pg.evaluate("window.__fakePlayers || 0"), "apiHits": hits["api"], "title": pg.evaluate("document.getElementById('music-title').textContent")}
    ok = all(got[k] == v for k, v in expect.items())
    rep(name, ok, got); b.close()
with sync_playwright() as p:
    # normal start: one try, one player, box shown; nothing extra over the next 3 minutes
    run(p, "normal start", 0, False, [5000, 180000], {"tile": True, "ready": True, "apiTries": 1, "notReady": 0, "players": 1})
    # YouTube unreachable for the first two tries (about 2 minutes), then reachable
    run(p, "unreachable at start: no box yet", 2, False, [30000], {"tile": False, "ready": False, "apiTries": 1, "players": 0})
    run(p, "unreachable twice, then starts", 2, False, [30000, 35000, 60000, 5000], {"tile": True, "ready": True, "apiTries": 3, "players": 1, "title": "Fake track"})
    # script loads but the first player never becomes ready
    run(p, "player never ready: made again", 0, True, [40000], {"tile": False, "ready": False, "notReady": 0, "players": 1})
    run(p, "player never ready, second one starts", 0, True, [46000, 16000, 3000], {"tile": True, "ready": True, "notReady": 1, "players": 2})
    # stays unreachable: keeps trying once a minute, never shows the box, page keeps running
    run(p, "unreachable for 10 minutes: keeps trying", 99, False, [600000], {"tile": False, "ready": False, "players": 0})
    # strict browser (sound refused without a key press), daytime start: ends up playing muted, box shown
    run(p, "strict browser, daytime start", 0, False, [20000], {"tile": True, "ready": True, "state": 1, "muted": True}, strict=True)
    # the 4 AM reload case: page loads while resting, wakes at 6:00; strict browser
    run(p, "loaded overnight: quiet while resting", 0, False, [30000], {"ready": True, "state": 2, "players": 1}, at="2026-12-11T05:58", strict=True)
    run(p, "loaded overnight, wakes at 6: plays (muted)", 0, False, [30000, 100000, 20000], {"tile": True, "ready": True, "state": 1, "muted": True, "players": 1}, at="2026-12-11T05:58", strict=True)
    # same, in a browser that allows sound: plays with sound
    run(p, "loaded overnight, wakes at 6: sound allowed", 0, False, [30000, 100000, 20000], {"tile": True, "ready": True, "state": 1, "muted": False, "players": 1}, at="2026-12-11T05:58")
print("RESULT:", "PASS" if not fails else f"FAIL ({fails})"); sys.exit(1 if fails else 0)
