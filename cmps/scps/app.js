import { initLoader, withLoading } from "../ldr/ldr.js";
import { renderHistoryChart, bindChartScrubbing } from "../fncs/chart.js";

const STORAGE_KEY = "kairo_plants_v1";
const TOKEN_RE = /^[a-f0-9]{16}$/i;
const $ = (id) => document.getElementById(id);

const state = {
  plants: [],
  readings: new Map(),
  ranges: new Map(),
  editing: null,
  timer: null
};

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const savePlants = () =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.plants));

const calSummary = (r) =>
  typeof r?.rawMv === "number"
    ? `(Live: ${r.rawMv} mV | Dry: ${r.dryMv} | Wet: ${r.wetMv})`
    : "(Waiting for first reading)";

function extractToken(raw) {
  const val = String(raw || "").trim();
  if (TOKEN_RE.test(val)) return val.toLowerCase();
  try {
    const d = new URL(val).searchParams.get("d");
    return d && TOKEN_RE.test(d) ? d.toLowerCase() : null;
  } catch {
    return null;
  }
}

function timeAgo(ts) {
  if (!ts) return "No data yet";
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function loadPlants() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    state.plants = Array.isArray(saved) ? saved : [];
  } catch {
    state.plants = [];
  }

  const scanned = extractToken(new URLSearchParams(location.search).get("d"));
  if (scanned) {
    if (!state.plants.some((p) => p.token === scanned)) {
      state.plants.push({
        token: scanned,
        name: `Plant ${state.plants.length + 1}`,
        threshold: 30
      });
      savePlants();
    }
    history.replaceState({}, "", location.pathname);
  }
}

async function fetchReadings() {
  await Promise.all(
    state.plants.map(async ({ token }) => {
      try {
        const res = await fetch(`/api/moisture?d=${encodeURIComponent(token)}`, {
          cache: "no-store"
        });
        const data = await res.json();
        state.readings.set(token, res.ok ? data : { error: data.error || "Waiting for sensor" });
      } catch {
        state.readings.set(token, { error: "Offline" });
      }
    })
  );
}

function schedulePoll() {
  clearTimeout(state.timer);
  if (!state.plants.length) return;

  const fast = [...state.readings.values()].some((r) => r?.fastSync);
  state.timer = setTimeout(async () => {
    if (!document.hidden) {
      await fetchReadings();
      render();
    } else {
      schedulePoll();
    }
  }, fast ? 30_000 : 300_000);
}

function renderCard(plant) {
  const r = state.readings.get(plant.token);
  const hasData = typeof r?.moisture === "number";
  const isDry = hasData && r.moisture < plant.threshold;

  const [pillClass, pillText, barColor] = !hasData
    ? ["status-wait", "Waiting", "var(--warn)"]
    : isDry
      ? ["status-dry", "Needs Water", "var(--danger)"]
      : ["status-ok", "Healthy", "var(--accent)"];

  const footer = hasData
    ? `Updated ${timeAgo(r.updatedAt)}${r.fastSync ? " • Live Sync" : ""}`
    : r?.error || "Waiting for first sync";

  return `
    <article class="glass-card plant-card">
      <div class="plant-top">
        <div>
          <div class="plant-name">${escapeHtml(plant.name)}</div>
          <div class="plant-meta">Water below ${plant.threshold}% • ID ${plant.token.slice(0, 6)}</div>
        </div>
        <span class="status-pill ${pillClass}">${pillText}</span>
      </div>
      <div class="moisture-row">
        <span class="moisture-value">${hasData ? `${r.moisture}%` : "--%"}</span>
      </div>
      <div class="bar-track">
        <div class="bar-fill" style="width:${hasData ? r.moisture : 0}%; background:${barColor};"></div>
      </div>
      ${renderHistoryChart(plant, r, state.ranges.get(plant.token) || 90)}
      <div class="card-footer">
        <span>${escapeHtml(footer)}</span>
        <button class="edit-link" data-edit="${plant.token}">Edit / Calibrate</button>
      </div>
    </article>`;
}

function render() {
  const empty = !state.plants.length;
  $("emptyState").classList.toggle("hidden", !empty);
  $("plantList").innerHTML = empty ? "" : state.plants.map(renderCard).join("");

  let dry = 0;
  let ready = 0;
  for (const p of state.plants) {
    const m = state.readings.get(p.token)?.moisture;
    if (typeof m === "number") {
      ready++;
      if (m < p.threshold) dry++;
    }
  }

  const [title, sub] = empty
    ? ["Welcome to Kairo", "Scan a sensor QR code or tap + Add Plant"]
    : dry > 0
      ? [dry === 1 ? "1 plant needs water" : `${dry} plants need water`, "Check highlighted cards below"]
      : ready === 0
        ? ["Waiting for sensors", "Insert batteries and connect Kairo-Setup Wi-Fi"]
        : ["All plants look happy", `Monitoring ${state.plants.length} sensor${state.plants.length > 1 ? "s" : ""}`];

  $("summaryStatus").textContent = title;
  $("summarySub").textContent = sub;
  schedulePoll();
}

function openModal(token = null) {
  const plant = state.plants.find((p) => p.token === token);
  state.editing = plant ? token : null;

  $("modalTitle").textContent = plant ? "Edit Plant" : "Add Plant";
  $("plantNameInput").value = plant?.name || "";
  $("plantTokenInput").value = plant?.token || "";
  $("plantTokenInput").disabled = Boolean(plant);
  $("thresholdInput").value = plant?.threshold ?? 30;
  $("thresholdLabel").textContent = `${plant?.threshold ?? 30}%`;
  $("deletePlantBtn").classList.toggle("hidden", !plant);
  $("calibrationBox").classList.toggle("hidden", !plant);
  $("calMeta").textContent = calSummary(state.readings.get(token));
  $("calStatus").textContent = "";
  $("plantModal").showModal();
}

async function calibrate(action) {
  if (!state.editing) return;
  $("calStatus").textContent = "Saving calibration...";
  try {
    const res = await fetch("/api/moisture", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: state.editing, action })
    });
    const data = await res.json();
    if (!res.ok) return ($("calStatus").textContent = data.error || "Calibration failed");

    state.readings.set(state.editing, data);
    $("calMeta").textContent = calSummary(data);
    $("calStatus").textContent = `Saved ${action.toUpperCase()}! Now ${data.moisture}%.`;
    render();
  } catch {
    $("calStatus").textContent = "Network error while calibrating.";
  }
}

function bindEvents() {
  $("refreshBtn").onclick = refresh;
  $("addPlantBtn").onclick = () => openModal();
  $("emptyAddBtn").onclick = () => openModal();
  $("cancelModalBtn").onclick = () => $("plantModal").close();
  $("calDryBtn").onclick = () => calibrate("dry");
  $("calWetBtn").onclick = () => calibrate("wet");
  $("thresholdInput").oninput = (e) => ($("thresholdLabel").textContent = `${e.target.value}%`);

  $("deletePlantBtn").onclick = () => {
    state.plants = state.plants.filter((p) => p.token !== state.editing);
    state.readings.delete(state.editing);
    savePlants();
    $("plantModal").close();
    render();
  };

  $("plantForm").onsubmit = async (e) => {
    e.preventDefault();
    const token = state.editing || extractToken($("plantTokenInput").value);
    if (!token) return alert("Please enter a valid 16-character Kairo sensor code or QR link.");

    const entry = {
      token,
      name: $("plantNameInput").value.trim(),
      threshold: Number($("thresholdInput").value)
    };
    const idx = state.plants.findIndex((p) => p.token === token);
    idx >= 0 ? (state.plants[idx] = entry) : state.plants.push(entry);

    savePlants();
    $("plantModal").close();
    await refresh();
  };

  const list = $("plantList");
  bindChartScrubbing(list, state.readings);
  list.onclick = (e) => {
    const range = e.target.closest("[data-chart-days]");
    if (range) {
      state.ranges.set(range.dataset.chartToken, Number(range.dataset.chartDays));
      return render();
    }
    const edit = e.target.closest("[data-edit]");
    if (edit) openModal(edit.dataset.edit);
  };
}

const refresh = () =>
  withLoading("Refreshing sensor readings...", async (loader) => {
    loader.update("Fetching latest readings...", 40);
    await fetchReadings();
    loader.update("Updating your dashboard...", 85);
    render();
  });

(async () => {
  await initLoader();
  localStorage.setItem("kairo_entered", "1");
  await withLoading("Preparing your garden...", async (loader) => {
    loader.update("Loading saved plants", 20);
    loadPlants();
    loader.update("Connecting to sensors", 65);
    await fetchReadings();
    loader.update("Finishing up", 90);
    bindEvents();
    render();
    loader.update("Loaded", 100);
  });
})().catch((err) => console.error("Kairo initialization failed:", err));
