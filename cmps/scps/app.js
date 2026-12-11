import { initLoader, withLoading } from "../ldr/ldr.js";
import { renderHistoryChart, bindChartScrubbing } from "./chart.js";

const STORAGE_KEY = "kairo_plants_v1";
const TOKEN_RE = /^[a-f0-9]{16}$/i;

let plants = [];
const readings = new Map();
const chartRanges = new Map();
let editingToken = null;
let pollTimer = null;

function extractToken(raw) {
  const value = String(raw || "").trim();
  if (TOKEN_RE.test(value)) return value.toLowerCase();
  try {
    const d = new URL(value).searchParams.get("d");
    if (d && TOKEN_RE.test(d)) return d.toLowerCase();
  } catch {
    // Not a URL
  }
  return null;
}

function savePlants() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(plants));
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function timeAgo(ts) {
  if (!ts) return "No data yet";
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return "Just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

async function loadPlants() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    plants = Array.isArray(saved) ? saved : [];
  } catch {
    plants = [];
  }

  // Handle QR code auto-pairing: https://your-site.pages.dev/?d=<16-char-token>
  const params = new URLSearchParams(window.location.search);
  const scanned = extractToken(params.get("d"));
  if (scanned) {
    if (!plants.some((p) => p.token === scanned)) {
      plants.push({
        token: scanned,
        name: `Plant ${plants.length + 1}`,
        threshold: 30
      });
      savePlants();
    }
    window.history.replaceState({}, "", window.location.pathname);
  }
}

async function connectSensors() {
  await Promise.all(
    plants.map(async (plant) => {
      try {
        const res = await fetch(`/api/moisture?d=${encodeURIComponent(plant.token)}`, {
          cache: "no-store"
        });
        const data = await res.json();
        if (!res.ok) {
          readings.set(plant.token, { error: data.error || "Waiting for sensor" });
        } else {
          readings.set(plant.token, data);
        }
      } catch {
        readings.set(plant.token, { error: "Offline" });
      }
    })
  );
}

function scheduleNextPoll() {
  clearTimeout(pollTimer);
  if (plants.length === 0) return;

  const anyFastSync = [...readings.values()].some((r) => r && r.fastSync);
  const delayMs = anyFastSync ? 30_000 : 300_000;

  pollTimer = setTimeout(async () => {
    if (!document.hidden) {
      await connectSensors();
      await updateDashboard();
    }
    scheduleNextPoll();
  }, delayMs);
}

async function updateDashboard() {
  const listEl = document.getElementById("plantList");
  const emptyEl = document.getElementById("emptyState");
  const statusEl = document.getElementById("summaryStatus");
  const subEl = document.getElementById("summarySub");

  if (plants.length === 0) {
    listEl.innerHTML = "";
    emptyEl.classList.remove("hidden");
    statusEl.textContent = "Welcome to Kairo";
    subEl.textContent = "Scan a sensor QR code or tap + Add Plant";
    return;
  }

  emptyEl.classList.add("hidden");

  let dryCount = 0;
  let waitingCount = 0;

  listEl.innerHTML = plants.map((plant) => {
    const r = readings.get(plant.token);
    const days = chartRanges.get(plant.token) || 90;
    const hasReading = r && typeof r.moisture === "number";

    let pillClass = "status-wait";
    let pillText = "Waiting";
    let barColor = "var(--warn)";
    let pctText = "--%";
    let barWidth = 0;
    let footerText = r?.error || "Waiting for first sync";

    if (hasReading) {
      pctText = `${r.moisture}%`;
      barWidth = r.moisture;
      footerText = `Updated ${timeAgo(r.updatedAt)}${r.fastSync ? " • Live Sync" : ""}`;

      if (r.moisture < plant.threshold) {
        dryCount++;
        pillClass = "status-dry";
        pillText = "Needs Water";
        barColor = "var(--danger)";
      } else {
        pillClass = "status-ok";
        pillText = "Healthy";
        barColor = "var(--accent)";
      }
    } else {
      waitingCount++;
    }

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
          <span class="moisture-value">${pctText}</span>
        </div>

        <div class="bar-track">
          <div class="bar-fill" style="width:${barWidth}%; background:${barColor};"></div>
        </div>

        ${renderHistoryChart(plant, r, days)}

        <div class="card-footer">
          <span>${escapeHtml(footerText)}</span>
          <button class="edit-link" data-edit="${plant.token}">Edit / Calibrate</button>
        </div>
      </article>
    `;
  }).join("");

  if (dryCount > 0) {
    statusEl.textContent = `${dryCount} plant${dryCount > 1 ? "s" : ""} need water`;
    subEl.textContent = "Check highlighted cards below";
  } else if (waitingCount === plants.length) {
    statusEl.textContent = "Waiting for sensors";
    subEl.textContent = "Insert batteries and connect Kairo-Setup Wi-Fi";
  } else {
    statusEl.textContent = "All plants look happy";
    subEl.textContent = `Monitoring ${plants.length} sensor${plants.length > 1 ? "s" : ""}`;
  }

  scheduleNextPoll();
}

function openPlantModal(token = null) {
  const modal = document.getElementById("plantModal");
  const title = document.getElementById("modalTitle");
  const nameInput = document.getElementById("plantNameInput");
  const tokenInput = document.getElementById("plantTokenInput");
  const thresholdInput = document.getElementById("thresholdInput");
  const thresholdLabel = document.getElementById("thresholdLabel");
  const deleteBtn = document.getElementById("deletePlantBtn");
  const calBox = document.getElementById("calibrationBox");
  const calMeta = document.getElementById("calMeta");
  const calStatus = document.getElementById("calStatus");

  editingToken = token;
  calStatus.textContent = "";

  if (token) {
    const plant = plants.find((p) => p.token === token);
    const r = readings.get(token);
    title.textContent = "Edit Plant";
    nameInput.value = plant.name;
    tokenInput.value = plant.token;
    tokenInput.disabled = true;
    thresholdInput.value = plant.threshold;
    thresholdLabel.textContent = `${plant.threshold}%`;
    deleteBtn.classList.remove("hidden");
    calBox.classList.remove("hidden");
    calMeta.textContent = r && typeof r.rawMv === "number"
      ? `(Live: ${r.rawMv} mV | Dry: ${r.dryMv} | Wet: ${r.wetMv})`
      : "(Waiting for first reading)";
  } else {
    title.textContent = "Add Plant";
    nameInput.value = "";
    tokenInput.value = "";
    tokenInput.disabled = false;
    thresholdInput.value = 30;
    thresholdLabel.textContent = "30%";
    deleteBtn.classList.add("hidden");
    calBox.classList.add("hidden");
  }

  modal.showModal();
}

async function runCalibration(action) {
  if (!editingToken) return;
  const calStatus = document.getElementById("calStatus");
  const calMeta = document.getElementById("calMeta");
  calStatus.textContent = "Saving calibration...";

  try {
    const res = await fetch("/api/moisture", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: editingToken, action })
    });
    const data = await res.json();
    if (!res.ok) {
      calStatus.textContent = data.error || "Calibration failed";
      return;
    }
    readings.set(editingToken, data);
    calMeta.textContent = `(Live: ${data.rawMv} mV | Dry: ${data.dryMv} | Wet: ${data.wetMv})`;
    calStatus.textContent = `Saved ${action.toUpperCase()} point! Now reading ${data.moisture}%.`;
    await updateDashboard();
  } catch {
    calStatus.textContent = "Network error while calibrating.";
  }
}

async function initializeDashboard() {
  document.getElementById("refreshBtn").addEventListener("click", refreshReadings);
  document.getElementById("addPlantBtn").addEventListener("click", () => openPlantModal());
  document.getElementById("emptyAddBtn").addEventListener("click", () => openPlantModal());

    const plantListEl = document.getElementById("plantList");
    bindChartScrubbing(plantListEl, readings);

    plantListEl.addEventListener("click", (e) => {
      const rangeBtn = e.target.closest("[data-chart-days]");
      if (rangeBtn) {
        chartRanges.set(rangeBtn.dataset.chartToken, Number(rangeBtn.dataset.chartDays));
        updateDashboard();
        return;
      }

      const editBtn = e.target.closest("[data-edit]");
      if (editBtn) openPlantModal(editBtn.dataset.edit);
    });
  const modal = document.getElementById("plantModal");
  const thresholdInput = document.getElementById("thresholdInput");
  thresholdInput.addEventListener("input", () => {
    document.getElementById("thresholdLabel").textContent = `${thresholdInput.value}%`;
  });

  document.getElementById("cancelModalBtn").addEventListener("click", () => modal.close());

  document.getElementById("deletePlantBtn").addEventListener("click", async () => {
    if (!editingToken) return;
    plants = plants.filter((p) => p.token !== editingToken);
    readings.delete(editingToken);
    savePlants();
    modal.close();
    await updateDashboard();
  });

  document.getElementById("calDryBtn").addEventListener("click", () => runCalibration("dry"));
  document.getElementById("calWetBtn").addEventListener("click", () => runCalibration("wet"));

  document.getElementById("plantForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("plantNameInput").value.trim();
    const token = editingToken || extractToken(document.getElementById("plantTokenInput").value);
    const threshold = Number(thresholdInput.value);

    if (!token) {
      alert("Please enter a valid 16-character Kairo sensor code or QR link.");
      return;
    }

    const existing = plants.find((p) => p.token === token);
    if (existing) {
      existing.name = name;
      existing.threshold = threshold;
    } else {
      plants.push({ token, name, threshold });
    }

    savePlants();
    modal.close();
    await refreshReadings();
  });

  await updateDashboard();
}

async function initApp() {
  await initLoader();
  localStorage.setItem("kairo_entered", "1");
  await withLoading("Preparing your garden...", async (loader) => {
    loader.update("Loading saved plants", 20);
    await loadPlants();

    loader.update("Connecting to sensors", 65);
    await connectSensors();

    loader.update("Finishing up", 90);
    await initializeDashboard();

    loader.update("Loaded", 100);
  });
}

async function refreshReadings() {
  return withLoading("Refreshing sensor readings...", async (loader) => {
    loader.update("Fetching latest readings...", 40);
    await connectSensors();

    loader.update("Updating your dashboard...", 85);
    await updateDashboard();
  });
}

initApp().catch((error) => {
  console.error("Kairo initialization failed:", error);
});
