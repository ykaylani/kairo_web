const W = 320;
const H = 112;
const PAD_L = 30;
const PAD_R = 8;
const PAD_T = 10;
const PAD_B = 22;
const PLOT_W = W - PAD_L - PAD_R;
const PLOT_H = H - PAD_T - PAD_B;

const DAY_MS = 24 * 60 * 60 * 1000;

function yForPct(pct) {
  const clamped = Math.max(0, Math.min(100, pct));
  return PAD_T + PLOT_H * (1 - clamped / 100);
}

function formatAxisLabel(ts, spanMs) {
  const d = new Date(ts);
  if (spanMs < 36 * 60 * 60 * 1000) {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

function formatTooltipDate(ts) {
  return new Date(ts).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

export function getPointsInRange(history, days) {
  if (!Array.isArray(history) || history.length === 0) return [];
  const cutoff = Date.now() - days * DAY_MS;
  return history
    .filter((p) => p && typeof p.t === "number" && typeof p.m === "number" && p.t >= cutoff)
    .sort((a, b) => a.t - b.t);
}

export function buildChartCoords(pts) {
  if (pts.length === 0) return [];
  if (pts.length === 1) {
    return [{ ...pts[0], x: PAD_L + PLOT_W / 2, y: yForPct(pts[0].m) }];
  }

  const minT = pts[0].t;
  const maxT = pts[pts.length - 1].t;
  const span = Math.max(1, maxT - minT);

  return pts.map((p) => ({
    ...p,
    x: PAD_L + ((p.t - minT) / span) * PLOT_W,
    y: yForPct(p.m)
  }));
}

export function renderHistoryChart(plant, reading, days = 90) {
  const history = reading?.history || [];
  const pts = getPointsInRange(history, days);
  const coords = buildChartCoords(pts);
  const threshY = yForPct(plant.threshold).toFixed(1);
  const gradId = `kairo-grad-${plant.token}`;

  const rangeLabel = days === 7 ? "7-Day History" : days === 30 ? "30-Day History" : "3-Month History";

  let svgBody = `
    <line x1="${PAD_L}" y1="${yForPct(100)}" x2="${W - PAD_R}" y2="${yForPct(100)}" class="chart-grid" />
    <line x1="${PAD_L}" y1="${yForPct(50)}"  x2="${W - PAD_R}" y2="${yForPct(50)}"  class="chart-grid" />
    <line x1="${PAD_L}" y1="${yForPct(0)}"   x2="${W - PAD_R}" y2="${yForPct(0)}"   class="chart-grid" />

    <text x="${PAD_L - 5}" y="${yForPct(100) + 3}" class="chart-ylabel">100</text>
    <text x="${PAD_L - 5}" y="${yForPct(50) + 3}"  class="chart-ylabel">50</text>
    <text x="${PAD_L - 5}" y="${yForPct(0) + 3}"   class="chart-ylabel">0</text>

    <line x1="${PAD_L}" y1="${threshY}" x2="${W - PAD_R}" y2="${threshY}" class="chart-thresh" />
  `;

  if (coords.length === 0) {
    svgBody += `
      <text x="${PAD_L + PLOT_W / 2}" y="${PAD_T + PLOT_H / 2 + 4}" class="chart-empty-text">
        Waiting for history data
      </text>
    `;
  } else if (coords.length === 1) {
    const c = coords[0];
    svgBody += `
      <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4" class="chart-dot-static" />
      <text x="${c.x.toFixed(1)}" y="${H - 5}" text-anchor="middle" class="chart-xlabel">
        ${formatAxisLabel(c.t, 0)}
      </text>
    `;
  } else {
    const linePath = coords
      .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(" ");
    const baselineY = yForPct(0).toFixed(1);
    const areaPath =
      `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${baselineY}` +
      ` L${coords[0].x.toFixed(1)},${baselineY} Z`;

    const first = coords[0];
    const mid = coords[Math.floor(coords.length / 2)];
    const last = coords[coords.length - 1];
    const span = last.t - first.t;

    svgBody += `
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.35" />
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.02" />
        </linearGradient>
      </defs>

      <path d="${areaPath}" fill="url(#${gradId})" />
      <path d="${linePath}" class="chart-line" />

      <text x="${PAD_L}" y="${H - 5}" text-anchor="start" class="chart-xlabel">
        ${formatAxisLabel(first.t, span)}
      </text>
      <text x="${(PAD_L + PLOT_W / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle" class="chart-xlabel">
        ${formatAxisLabel(mid.t, span)}
      </text>
      <text x="${W - PAD_R}" y="${H - 5}" text-anchor="end" class="chart-xlabel">
        ${formatAxisLabel(last.t, span)}
      </text>

      <line class="chart-cursor hidden" x1="0" y1="${PAD_T}" x2="0" y2="${yForPct(0)}" />
      <circle class="chart-dot hidden" cx="0" cy="0" r="4" />
    `;
  }

  const rangeBtn = (d, label) => `
    <button
      type="button"
      class="range-pill ${days === d ? "is-active" : ""}"
      data-chart-token="${plant.token}"
      data-chart-days="${d}">
      ${label}
    </button>
  `;

  return `
    <div class="chart-block">
      <div class="chart-header">
        <span class="chart-readout" data-default-label="${rangeLabel}">${rangeLabel}</span>
        <div class="chart-ranges">
          ${rangeBtn(7, "7D")}
          ${rangeBtn(30, "1M")}
          ${rangeBtn(90, "3M")}
        </div>
      </div>

      <svg
        class="chart-svg"
        viewBox="0 0 ${W} ${H}"
        preserveAspectRatio="none"
        data-chart-svg="${plant.token}"
        data-days="${days}"
        role="img"
        aria-label="${plant.name} moisture history chart">
        ${svgBody}
      </svg>
    </div>
  `;
}

export function bindChartScrubbing(listEl, readingsMap) {
  function scrub(event) {
    const svg = event.target.closest(".chart-svg");
    if (!svg) return;

    const token = svg.dataset.chartSvg;
    const days = Number(svg.dataset.days) || 90;
    const reading = readingsMap.get(token);
    const coords = buildChartCoords(getPointsInRange(reading?.history, days));
    if (coords.length < 2) return;

    const rect = svg.getBoundingClientRect();
    const svgX = ((event.clientX - rect.left) / rect.width) * W;

    let nearest = coords[0];
    let bestDist = Math.abs(svgX - nearest.x);
    for (let i = 1; i < coords.length; i++) {
      const dist = Math.abs(svgX - coords[i].x);
      if (dist < bestDist) {
        bestDist = dist;
        nearest = coords[i];
      }
    }

    const cursor = svg.querySelector(".chart-cursor");
    const dot = svg.querySelector(".chart-dot");
    const readout = svg.closest(".chart-block")?.querySelector(".chart-readout");

    if (cursor && dot) {
      cursor.setAttribute("x1", nearest.x.toFixed(1));
      cursor.setAttribute("x2", nearest.x.toFixed(1));
      cursor.classList.remove("hidden");

      dot.setAttribute("cx", nearest.x.toFixed(1));
      dot.setAttribute("cy", nearest.y.toFixed(1));
      dot.classList.remove("hidden");
    }

    if (readout) {
      readout.textContent = `${nearest.m}% • ${formatTooltipDate(nearest.t)}`;
    }
  }

  function clearScrub(event) {
    const svg = event.target.closest(".chart-svg");
    if (!svg) return;

    svg.querySelector(".chart-cursor")?.classList.add("hidden");
    svg.querySelector(".chart-dot")?.classList.add("hidden");

    const readout = svg.closest(".chart-block")?.querySelector(".chart-readout");
    if (readout) {
      readout.textContent = readout.dataset.defaultLabel;
    }
  }

  listEl.addEventListener("pointerdown", scrub);
  listEl.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse" || e.buttons > 0) scrub(e);
  });
  listEl.addEventListener("pointerleave", clearScrub, true);
  listEl.addEventListener("pointerup", clearScrub);
  listEl.addEventListener("pointercancel", clearScrub);
}
