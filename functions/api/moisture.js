const TOKEN_RE = /^[a-f0-9]{16}$/;
const DEFAULT_DRY_MV = 2400;
const DEFAULT_WET_MV = 1100;

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS  =  7 * 24 * 60 * 60 * 1000;
const TWO_HOURS_MS   =  2 * 60 * 60 * 1000;
const SIX_HOURS_MS   =  6 * 60 * 60 * 1000;

function calcMoisture(rawMv, dryMv, wetMv) {
  if (dryMv <= wetMv) return 0;
  const pct = ((dryMv - rawMv) / (dryMv - wetMv)) * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

function compactHistory(points, now) {
  const cutoff = now - NINETY_DAYS_MS;
  const sorted = points
    .filter((p) => p && typeof p.t === "number" && typeof p.m === "number" && p.t >= cutoff)
    .sort((a, b) => a.t - b.t);

  const out = [];
  for (const pt of sorted) {
    if (out.length === 0) {
      out.push(pt);
      continue;
    }

    const age = now - pt.t;
    const prev = out[out.length - 1];
    const minGap =
      age <= TWO_HOURS_MS  ? 20 * 1000 :
      age <= SEVEN_DAYS_MS ? 50 * 60 * 1000 : SIX_HOURS_MS;

    if (pt.t - prev.t >= minGap || pt.m - prev.m >= 15) {
      out.push(pt);
    } else {
      out[out.length - 1] = pt;
    }
  }

  return out.slice(-600);
}

// ESP32 uploads rawMv
export async function onRequestPost({ request, env }) {
  if (request.headers.get("X-API-Key") !== env.API_KEY) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const token = String(body.token || "");
  if (!TOKEN_RE.test(token)) {
    return Response.json({ error: "Invalid token" }, { status: 400 });
  }

  const key = `dev:${token}`;
  const existing = (await env.KAIRO_KV.get(key, "json")) || {};

  const dryMv = existing.dryMv ?? DEFAULT_DRY_MV;
  const wetMv = existing.wetMv ?? DEFAULT_WET_MV;
  const rawMv = Number(body.rawMv);
  const moisture = calcMoisture(rawMv, dryMv, wetMv);
  const updatedAt = Date.now();

  const prevHistory = Array.isArray(existing.history) ? existing.history : [];
  const history = compactHistory([...prevHistory, { t: updatedAt, m: moisture }], updatedAt);

  const record = {
    moisture,
    rawMv,
    dryMv,
    wetMv,
    calibratedDry: Boolean(existing.calibratedDry),
    calibratedWet: Boolean(existing.calibratedWet),
    fastSync: Boolean(body.fastSync),
    updatedAt,
    history
  };

  await env.KAIRO_KV.put(key, JSON.stringify(record));
  return Response.json({ ok: true, moisture });
}

export async function onRequestGet({ request, env }) {
  const token = new URL(request.url).searchParams.get("d") || "";
  if (!TOKEN_RE.test(token)) {
    return Response.json({ error: "Invalid device code" }, { status: 400 });
  }

  const data = await env.KAIRO_KV.get(`dev:${token}`, "json");
  if (!data) {
    return Response.json({ error: "Waiting for first sensor reading" }, { status: 404 });
  }
  return Response.json(data);
}

export async function onRequestPatch({ request, env }) {
  const { token, action } = await request.json();
  if (!TOKEN_RE.test(String(token || ""))) {
    return Response.json({ error: "Invalid device code" }, { status: 400 });
  }

  const key = `dev:${token}`;
  const data = await env.KAIRO_KV.get(key, "json");
  if (!data) {
    return Response.json({ error: "No sensor reading yet" }, { status: 404 });
  }

  if (action === "dry") {
    if (data.rawMv - data.wetMv < 150) {
      return Response.json({ error: "Sensor looks too wet to set as Dry" }, { status: 400 });
    }
    data.dryMv = data.rawMv;
    data.calibratedDry = true;
  } else if (action === "wet") {
    if (data.dryMv - data.rawMv < 150) {
      return Response.json({ error: "Sensor looks too dry to set as Wet" }, { status: 400 });
    }
    data.wetMv = data.rawMv;
    data.calibratedWet = true;
  } else if (action === "reset") {
    data.dryMv = DEFAULT_DRY_MV;
    data.wetMv = DEFAULT_WET_MV;
    data.calibratedDry = false;
    data.calibratedWet = false;
  }

  data.moisture = calcMoisture(data.rawMv, data.dryMv, data.wetMv);
  if (Array.isArray(data.history) && data.history.length > 0) {
    data.history[data.history.length - 1].m = data.moisture;
  }

  await env.KAIRO_KV.put(key, JSON.stringify(data));
  return Response.json({ ok: true, ...data });
}
