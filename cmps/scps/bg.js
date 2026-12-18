(() => {
  const canvas = document.getElementById("kairoBg");
  if (!canvas) return;

  const ctx = canvas.getContext("2d", { alpha: false });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const css = getComputedStyle(document.documentElement);

  const hex = (v, fb) => {
    let h = (css.getPropertyValue(v).trim() || fb).replace("#", "");
    if (h.length === 3) h = h.replace(/./g, "$&$&");
    const n = parseInt(h, 16);
    return Number.isNaN(n) ? [16, 185, 129] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const lerp = (a, b, t) => a + (b - a) * t;
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const rgba = (c, a = 1) => `rgba(${c.map(Math.round).join()},${a})`;

  const C = {
    f950: hex("--c-forest-950", "#071713"),
    f900: hex("--c-forest-900", "#0d2b24"),
    e750: hex("--c-emerald-750", "#125644"),
    e500: hex("--c-emerald-500", "#10b981"),
    e400: hex("--c-emerald-400", "#34d399"),
    sky:  hex("--c-sky-500", "#0ea5e9"),
    amb:  hex("--c-amber-400", "#fbbf24"),
    cor:  hex("--c-coral-400", "#f87171"),
  };

  let w = 0, h = 0, raf = 0, t = 0, hyd = 0, tHyd = 0, scene = 0, tScene = 0;
  const ptr = { x: -9999, y: -9999, tx: -9999, ty: -9999, on: false };
  const ripples = [];
  let motes = [], stems = [];

  const seed = () => {
    motes = Array.from({ length: 40 }, () => ({
      x: Math.random() * w, y: Math.random() * h,
      r: 0.8 + Math.random() * 2, d: 0.25 + Math.random() * 0.75,
      vy: -(0.08 + Math.random() * 0.24), p: Math.random() * Math.PI * 2,
      a: 0.14 + Math.random() * 0.34,
    }));
    // Soft silhouetted stems along the bottom horizon
    stems = Array.from({ length: 9 }, (_, i) => ({
      x: (w / 8) * i + (Math.random() - 0.5) * 60,
      len: h * (0.24 + Math.random() * 0.24),
      lean: (Math.random() - 0.5) * 70,
      p: Math.random() * Math.PI * 2,
      leaves: 3 + Math.floor(Math.random() * 3),
    }));
  };

  function draw(now) {
    // Deep forest gradient
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, rgba(C.f950));
    bg.addColorStop(1, rgba(C.f900));
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Dappled canopy sunlight shafts + ambient orbs + hydration ripples
    ctx.save();
    ctx.globalCompositeOperation = "screen";

    for (let i = 0; i < 3; i++) {
      const bx = w * (0.16 + i * 0.32) + Math.sin(now * 0.22 + i * 1.7 + scene * 0.5) * 48;
      const bw = 90 + i * 35;
      const ray = ctx.createLinearGradient(bx, 0, bx + 160, h * 0.88);
      const col = mix(C.e400, C.sky, hyd * 0.45);
      ray.addColorStop(0, rgba(col, 0.065 + hyd * 0.03));
      ray.addColorStop(0.65, rgba(col, 0.015));
      ray.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = ray;
      ctx.beginPath();
      ctx.moveTo(bx - bw * 0.5, 0);
      ctx.lineTo(bx + bw * 0.5, 0);
      ctx.lineTo(bx + 210 + bw, h);
      ctx.lineTo(bx + 90 - bw * 0.4, h);
      ctx.closePath();
      ctx.fill();
    }

    const maxD = Math.max(w, h);
    const orbs = [
      [w * (0.22 + Math.sin(now * 0.19 + scene * 0.7) * 0.12), h * (0.26 + Math.cos(now * 0.15 + scene * 0.5) * 0.1), maxD * 0.44, mix(C.e750, C.e500, hyd * 0.7), 0.22 + hyd * 0.08],
      [w * (0.78 + Math.cos(now * 0.14 - scene * 0.6) * 0.12), h * (0.4 + Math.sin(now * 0.17 + scene * 0.4) * 0.12), maxD * 0.42, mix(C.e500, C.sky, 0.35 + hyd * 0.55), 0.15 + hyd * 0.1],
      [w * (0.52 + Math.sin(now * 0.11 + 2.1 + scene) * 0.14), h * (0.82 + Math.cos(now * 0.13) * 0.08), maxD * 0.38, mix(C.cor, C.e400, hyd), 0.07 + (1 - hyd) * 0.04],
    ];
    for (const [x, y, r, col, a] of orbs) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rgba(col, a));
      g.addColorStop(0.5, rgba(col, a * 0.32));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.r += rp.sp;
      const k = 1 - rp.r / rp.max;
      if (k <= 0 || rp.a * k * k <= 0.003) { ripples.splice(i, 1); continue; }
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(rp.col, rp.a * k * k);
      ctx.lineWidth = rp.lw;
      ctx.stroke();
    }
    ctx.restore();

    // Capacitive moisture contour waves
    const step = w < 640 ? 28 : 20;
    const cA = mix(C.e500, C.e400, hyd);
    const cB = mix(C.e750, C.sky, 0.35 + hyd * 0.65);
    for (let i = 0; i < 11; i++) {
      const ratio = i / 10;
      const baseY = h * (0.16 + ratio * 0.74) + Math.sin(now * 0.25 + i + scene * 0.6) * 12;
      const amp = (13 + ratio * 20) * (1 + hyd * 0.18);
      const freq = 0.0022 + (i % 4) * 0.00055;
      const spd = (0.35 + ratio * 0.28) * (i % 2 ? -0.85 : 1);

      ctx.beginPath();
      for (let x = -step; x <= w + step; x += step) {
        let y = baseY
          + Math.sin(x * freq + now * spd + i * 0.65 + scene * 1.1) * amp
          + Math.cos(x * freq * 0.55 - now * spd * 0.6 + i) * amp * 0.45;
        if (ptr.on) {
          const d2 = (x - ptr.x) ** 2 + (y - ptr.y) ** 2;
          if (d2 < 57600) y -= (1 - d2 / 57600) ** 2 * 26;
        }
        x === -step ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgba(mix(cA, cB, ratio), (0.04 + Math.sin(ratio * Math.PI) * 0.095) * (1 + hyd * 0.25));
      ctx.lineWidth = i % 3 ? 0.9 : 1.3;
      ctx.stroke();
    }

    // Gently swaying botanical stems along bottom edge
    const stemCol = mix(C.e750, C.e400, 0.28 + hyd * 0.35);
    ctx.strokeStyle = rgba(stemCol, 0.18);
    ctx.fillStyle = rgba(stemCol, 0.11);
    ctx.lineWidth = 1.25;
    for (const s of stems) {
      const wind = Math.sin(now * 0.7 + s.p + scene * 0.4) * 24;
      const tx = s.x + s.lean + wind;
      const ty = h - s.len;
      const cx = s.x + (s.lean + wind) * 0.45;
      const cy = h - s.len * 0.55;

      ctx.beginPath();
      ctx.moveTo(s.x, h + 10);
      ctx.quadraticCurveTo(cx, cy, tx, ty);
      ctx.stroke();

      for (let j = 1; j <= s.leaves; j++) {
        const u = j / (s.leaves + 0.6);
        const lx = (1 - u) ** 2 * s.x + 2 * (1 - u) * u * cx + u ** 2 * tx;
        const ly = (1 - u) ** 2 * (h + 10) + 2 * (1 - u) * u * cy + u ** 2 * ty;
        const side = j % 2 ? 1 : -1;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(side * (0.55 + Math.sin(now * 0.8 + s.p + j) * 0.08));
        ctx.beginPath();
        ctx.ellipse(side * 12, 0, 14 * (1.15 - u * 0.45), 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Floating pollen & dew motes
    const mCol = mix(C.e400, C.sky, hyd * 0.5);
    const span = h + 24;
    for (const m of motes) {
      if (!reduced) {
        m.y += m.vy * (1 + hyd * 0.7);
        m.x += Math.sin(now * 0.6 + m.p) * 0.18;
      }
      if (m.y < -12) { m.y = h + 12; m.x = Math.random() * w; }
      m.x = m.x < -12 ? w + 12 : m.x > w + 12 ? -12 : m.x;
      const py = (((m.y - scene * 90 * m.d) % span) + span) % span - 12;
      ctx.beginPath();
      ctx.arc(m.x, py, m.r, 0, Math.PI * 2);
      ctx.fillStyle = rgba(mCol, m.a * (0.65 + 0.35 * Math.sin(now * 1.4 + m.p)));
      ctx.fill();
    }
  }

  function resize() {
    const prevW = w;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = innerWidth; h = innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!motes.length || Math.abs(w - prevW) > 180) seed();
    if (reduced) draw(0);
  }

  function loop() {
    t += 0.012;
    hyd = lerp(hyd, tHyd, 0.04);
    scene = lerp(scene, tScene, 0.06);
    if (ptr.on) { ptr.x = lerp(ptr.x, ptr.tx, 0.08); ptr.y = lerp(ptr.y, ptr.ty, 0.08); }
    draw(t);
    raf = requestAnimationFrame(loop);
  }

  addEventListener("resize", resize, { passive: true });
  addEventListener("pointerleave", () => { ptr.on = false; });
  addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    ptr.tx = e.clientX; ptr.ty = e.clientY;
    if (!ptr.on) { ptr.x = e.clientX; ptr.y = e.clientY; ptr.on = true; }
  }, { passive: true });

  addEventListener("kairo:scene", ({ detail = {} }) => { tScene = detail.index || 0; });
  addEventListener("kairo:demo-water", ({ detail = {} }) => {
    const wet = !!detail.watered;
    tHyd = wet ? 1 : 0;
    if (reduced) return;
    const x = detail.x ?? w * 0.7, y = detail.y ?? h * 0.45, maxD = Math.max(w, h);
    ripples.push(
      { x, y, r: 16, max: maxD * 0.75, sp: 5.2, a: 0.34, col: wet ? C.e400 : C.cor, lw: 1.6 },
      { x, y, r: 2,  max: maxD * 0.55, sp: 3.6, a: 0.22, col: wet ? C.sky  : C.amb, lw: 1.1 }
    );
  });

  document.addEventListener("visibilitychange", () => {
    if (reduced) return;
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
    else if (!raf) raf = requestAnimationFrame(loop);
  });

  resize();
  if (!reduced) raf = requestAnimationFrame(loop);
})();
