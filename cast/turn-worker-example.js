/**
 * Jade screen cast — TURN credentials Worker (Cloudflare Workers, example, ready to deploy).
 *
 * Returns short-lived Cloudflare Realtime TURN credentials as { iceServers: [...] } so the
 * laptop and the TV can relay media when the property network blocks a direct path.
 * Point cast/cast-config.json → "turnCredentialsUrl" at this Worker's URL.
 *
 * Secrets (set with wrangler, NEVER commit them):
 *   wrangler secret put TURN_KEY_ID          # the TURN key id from the Cloudflare dashboard
 *   wrangler secret put TURN_KEY_API_TOKEN   # that key's API token
 * Optional plain vars (wrangler.toml [vars]):
 *   ALLOWED_ORIGINS = "https://aboyajian-lab.github.io"   (comma-separated; default below)
 *   TTL_SECONDS     = "86400"
 *
 * VERIFY BEFORE DEPLOYING: the endpoint below
 *   POST https://rtc.live.cloudflare.com/v1/turn/keys/{KEY_ID}/credentials/generate-ice-servers
 *   Authorization: Bearer {API_TOKEN}   body {"ttl": 86400}
 * was written from memory without access to Cloudflare's docs. Check it against the current
 * Cloudflare Realtime TURN documentation; the response shape is normalised defensively below.
 */

const DEFAULT_ORIGINS = ['https://aboyajian-lab.github.io'];

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS ? String(env.ALLOWED_ORIGINS).split(',') : DEFAULT_ORIGINS)
      .map((s) => s.trim()).filter(Boolean);
    const originOk = allowed.includes(origin);

    const cors = {
      'Access-Control-Allow-Origin': originOk ? origin : allowed[0] || 'null',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: originOk ? 204 : 403, headers: cors });
    }
    if (request.method !== 'GET') {
      return json({ error: 'method not allowed' }, 405, cors);
    }
    // Browsers always send Origin on cross-origin fetch. Refuse anything else so the
    // credentials are not handed to other sites (non-browser abuse is limited by the TTL
    // and by Cloudflare usage alerts — see README).
    if (!originOk) {
      return json({ error: 'origin not allowed' }, 403, cors);
    }
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) {
      return json({ error: 'worker not configured' }, 500, cors);
    }

    const ttl = Math.max(600, Math.min(172800, Number(env.TTL_SECONDS) || 86400));
    let upstream;
    try {
      upstream = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.TURN_KEY_ID)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ttl }),
        },
      );
    } catch (e) {
      return json({ error: 'upstream unreachable' }, 502, cors);
    }
    if (!upstream.ok) {
      return json({ error: 'upstream error', status: upstream.status }, 502, cors);
    }

    let data;
    try { data = await upstream.json(); } catch (e) { return json({ error: 'bad upstream response' }, 502, cors); }

    // Accept either { iceServers: [...] } or { iceServers: {...} } and keep only valid entries.
    let list = data && data.iceServers;
    if (list && !Array.isArray(list)) list = [list];
    list = (list || []).filter((s) => s && s.urls).map((s) => {
      const urls = (Array.isArray(s.urls) ? s.urls : [s.urls])
        // Port 53 is blocked by some browsers (Firefox) and networks; drop it.
        .filter((u) => !/:53(\?|$)/.test(u));
      const out = { urls };
      if (s.username) out.username = s.username;
      if (s.credential) out.credential = s.credential;
      return out;
    }).filter((s) => s.urls.length);

    if (!list.length) return json({ error: 'no ice servers returned' }, 502, cors);

    return json({ iceServers: list, ttl }, 200, { ...cors, 'Cache-Control': 'no-store' });
  },
};

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}
