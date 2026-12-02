"use strict";
/* Halftone 3D figures.
   <figure class="gfx" data-model="name">…<canvas class="gfx__canvas">…</figure>
   A model is a cloud of surface points drawn as ink dots: a dot grows where the
   face turns away from the light and fades with depth. On first view the dots
   assemble into the object; the pointer tilts it; parts light up on hover or
   from the part buttons. Reduced motion draws the final frame only.          */
(() => {
  const MODELS = {};
  const register = (name, build) => { MODELS[name] = build; };
  const INK = "18,18,17", ACC = "31,58,95";
  const root = document.documentElement;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const motionOK = () => !reduce.matches && root.classList.contains("motion");

  /* ---------- tiny linear algebra ---------- */
  const I = () => [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  const mul = (a, b) => {
    const r = new Array(12);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++)
      r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    for (let k = 0; k < 3; k++) r[9 + k] = a[k * 3] * b[9] + a[k * 3 + 1] * b[10] + a[k * 3 + 2] * b[11] + a[9 + k];
    return r;
  };
  const rotX = (t) => { const c = Math.cos(t), s = Math.sin(t); return [1, 0, 0, 0, c, -s, 0, s, c, 0, 0, 0]; };
  const rotY = (t) => { const c = Math.cos(t), s = Math.sin(t); return [c, 0, s, 0, 1, 0, -s, 0, c, 0, 0, 0]; };
  const rotZ = (t) => { const c = Math.cos(t), s = Math.sin(t); return [c, -s, 0, s, c, 0, 0, 0, 1, 0, 0, 0]; };
  const move = (x, y, z) => [1, 0, 0, 0, 1, 0, 0, 0, 1, x, y, z];
  const seeded = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  /* ---------- the pen ---------- */
  class Pen {
    constructor() { this.p = []; this.rgb = null; this.lines = []; this.parts = []; this.anchors = {}; this.cur = 0; this.m = I(); this.rand = seeded(7); }
    part(id) { let i = this.parts.indexOf(id); if (i < 0) { this.parts.push(id); i = this.parts.length - 1; } this.cur = i + 1; return this; }
    none() { this.cur = 0; return this; }
    with(t, fn) { const s = this.m; this.m = mul(s, t); fn(this); this.m = s; return this; }
    tp(x, y, z) { const m = this.m; return [m[0] * x + m[1] * y + m[2] * z + m[9], m[3] * x + m[4] * y + m[5] * z + m[10], m[6] * x + m[7] * y + m[8] * z + m[11]]; }
    tn(x, y, z) { const m = this.m; const a = m[0] * x + m[1] * y + m[2] * z, b = m[3] * x + m[4] * y + m[5] * z, c = m[6] * x + m[7] * y + m[8] * z; const l = Math.hypot(a, b, c) || 1; return [a / l, b / l, c / l]; }
    pt(x, y, z, nx, ny, nz, kind = 0, size = 1) { const q = this.tp(x, y, z), n = kind ? [0, 0, 0] : this.tn(nx, ny, nz); this.p.push(q[0], q[1], q[2], n[0], n[1], n[2], kind, this.cur, size); }
    anchor(id, at) { this.anchors[id] = this.tp(...at); return this; }
    line(pts, closed = false) { this.lines.push({ pts: pts.map((q) => this.tp(...q)), closed, part: this.cur }); return this; }
    // rectangle centred on c spanned by half-vectors u, v, with normal n
    rect(c, u, v, n, step, size = 1) {
      step *= Pen.D;
      const lu = Math.hypot(...u), lv = Math.hypot(...v);
      const nu = Math.max(1, Math.round((2 * lu) / step)), nv = Math.max(1, Math.round((2 * lv) / step));
      for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
        const a = -1 + (2 * i) / nu, b = -1 + (2 * j) / nv;
        this.pt(c[0] + a * u[0] + b * v[0], c[1] + a * u[1] + b * v[1], c[2] + a * u[2] + b * v[2], n[0], n[1], n[2], 0, size);
      }
    }
    box(cx, cy, cz, sx, sy, sz, step, opt = {}) {
      const hx = sx / 2, hy = sy / 2, hz = sz / 2, skip = opt.skip || [];
      const F = [["+x", [cx + hx, cy, cz], [0, hy, 0], [0, 0, hz], [1, 0, 0]], ["-x", [cx - hx, cy, cz], [0, hy, 0], [0, 0, hz], [-1, 0, 0]],
        ["+y", [cx, cy + hy, cz], [hx, 0, 0], [0, 0, hz], [0, 1, 0]], ["-y", [cx, cy - hy, cz], [hx, 0, 0], [0, 0, hz], [0, -1, 0]],
        ["+z", [cx, cy, cz + hz], [hx, 0, 0], [0, hy, 0], [0, 0, 1]], ["-z", [cx, cy, cz - hz], [hx, 0, 0], [0, hy, 0], [0, 0, -1]]];
      F.forEach(([k, c, u, v, n]) => { if (!skip.includes(k)) this.rect(c, u, v, n, step); });
      if (opt.lines !== false) this.boxLines(cx, cy, cz, sx, sy, sz);
      return this;
    }
    boxLines(cx, cy, cz, sx, sy, sz) {
      const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
      this.line([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], true);
      this.line([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], true);
      [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].forEach(([x, z]) => this.line([[x, y0, z], [x, y1, z]]));
      return this;
    }
    plate(cx, cy, cz, sx, sz, step) { this.rect([cx, cy, cz], [sx / 2, 0, 0], [0, 0, sz / 2], [0, 1, 0], step); return this; }
    cyl(cx, cy, cz, r, h, step, caps = true) {
      step *= Pen.D;
      const n = Math.max(8, Math.round((2 * Math.PI * r) / step)), m = Math.max(1, Math.round(h / step));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
        for (let j = 0; j <= m; j++) this.pt(cx + r * x, cy - h / 2 + (j / m) * h, cz + r * z, x, 0, z);
      }
      if (caps) for (let rr = step; rr < r; rr += step) {
        const k = Math.max(6, Math.round((2 * Math.PI * rr) / step));
        for (let i = 0; i < k; i++) { const a = (i / k) * Math.PI * 2; this.pt(cx + rr * Math.cos(a), cy + h / 2, cz + rr * Math.sin(a), 0, 1, 0); }
      }
      return this;
    }
    sphere(cx, cy, cz, r, step) {
      const n = Math.max(6, Math.round((Math.PI * r) / step));
      for (let i = 0; i <= n; i++) {
        const t = (i / n) * Math.PI, k = Math.max(1, Math.round((2 * Math.PI * r * Math.sin(t)) / step));
        for (let j = 0; j < k; j++) { const a = (j / k) * Math.PI * 2; const x = Math.sin(t) * Math.cos(a), y = Math.cos(t), z = Math.sin(t) * Math.sin(a); this.pt(cx + r * x, cy + r * y, cz + r * z, x, y, z); }
      }
      return this;
    }
    rod(a, b, step) {
      step *= Pen.D;
      const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(1, Math.round(L / step));
      for (let i = 0; i <= n; i++) { const t = i / n; this.pt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 0, 0, 0, 1, 0.8); }
      return this;
    }
  }

  Pen.D = 0.62;

  /* ---------- renderer ---------- */
  // Rasterise an image (data-src) or a text (data-text) into a mask for "extrude".
  function makeMask(fig) {
    return new Promise((resolve) => {
      const W = fig.dataset.src ? 240 : 220, H = fig.dataset.src ? 206 : 140, c = document.createElement("canvas");
      c.width = W; c.height = H;
      const g = c.getContext("2d", { willReadFrequently: true });
      const done = () => {
        const d = g.getImageData(0, 0, W, H).data, cells = [];
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4, a = d[i + 3];
          if (a > 110) { const lum = (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) / 255; cells.push([x, y, lum, d[i], d[i + 1], d[i + 2]]); }
        }
        resolve({ W, H, cells });
      };
      if (fig.dataset.src) {
        const img = new Image();
        img.onload = () => {
          const k = Math.min(W / img.width, H / img.height) * 0.94;
          const w = img.width * k, h = img.height * k;
          g.drawImage(img, (W - w) / 2, (H - h) / 2, w, h); done();
        };
        img.onerror = () => resolve(null);
        img.src = fig.dataset.src;
      } else {
        const lines = (fig.dataset.text || "").split("|");
        g.fillStyle = "#000"; g.textAlign = "center"; g.textBaseline = "middle";
        const fs = lines.length > 1 ? 52 : 70;
        lines.forEach((t, i) => {
          g.font = `${i ? 400 : 600} ${i ? fs * 0.62 : fs}px Georgia, serif`;
          g.fillText(t, W / 2, H / 2 + (i - (lines.length - 1) / 2) * fs * 0.95);
        });
        done();
      }
    });
  }

  async function setup(fig) {
    const build = MODELS[fig.dataset.model];
    if (!build) return;
    const args = fig.dataset.model === "extrude" ? await makeMask(fig) : null;
    if (fig.dataset.model === "extrude" && !args) return;
    const canvas = fig.querySelector(".gfx__canvas");
    const plate = fig.querySelector(".gfx__plate");
    const label = fig.querySelector(".gfx__label");
    const note = fig.querySelector(".gfx__note");
    const buttons = [...fig.querySelectorAll(".gfx__parts button")];
    const ctx = canvas.getContext("2d");
    const P = new Pen();
    const cfg = build(P, args) || {};
    const pts = P.p, N = pts.length / 9;

    // centre and size
    let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pts[i * 9 + k]); mx[k] = Math.max(mx[k], pts[i * 9 + k]); }
    const C = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
    const R = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2;

    // scattered start positions for the assembly
    const rnd = seeded(11), start = new Float32Array(N * 3), delay = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = rnd() * Math.PI * 2, b = Math.acos(2 * rnd() - 1), r = R * (1.1 + rnd() * 0.9);
      start[i * 3] = C[0] + r * Math.sin(b) * Math.cos(a); start[i * 3 + 1] = C[1] + r * Math.cos(b); start[i * 3 + 2] = C[2] + r * Math.sin(b) * Math.sin(a);
      delay[i] = rnd() * 0.35 + ((pts[i * 9 + 1] - mn[1]) / (mx[1] - mn[1] || 1)) * 0.25;
    }

    const base = { yaw: cfg.yaw ?? -0.62, pitch: cfg.pitch ?? 0.5 };
    let yaw = base.yaw, pitch = base.pitch, tYaw = yaw, tPitch = pitch;
    let W = 0, H = 0, dpr = 1, scale = 1;
    let active = 0, hover = 0;
    let t0 = null, assembled = !motionOK();
    let raf = 0;
    const light = (() => { const l = cfg.light || [-0.45, 0.75, 0.5]; const n = Math.hypot(...l); return l.map((v) => v / n); })();
    const proj = new Float32Array(N * 3); // screen x, y, depth

    const resize = () => {
      const r = plate.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = r.width; H = r.height;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      scale = (Math.min(W, H) * (cfg.fill || 0.44)) / R;
      request();
    };

    function project(x, y, z, cy, sy, cp, sp) {
      x -= C[0]; y -= C[1]; z -= C[2];
      const X = cy * x + sy * z, Z1 = -sy * x + cy * z;          // yaw around y
      const Y = cp * y - sp * Z1, Z = sp * y + cp * Z1;          // pitch around x
      return [W / 2 + X * scale, H / 2 - Y * scale + (cfg.dy || 0) * H, Z];
    }

    function draw(now) {
      raf = 0;
      let k = 1;
      if (!assembled) {
        if (t0 === null) t0 = now;
        k = Math.min(1, (now - t0) / 1700);
        if (k >= 1) assembled = true;
      }
      yaw += (tYaw - yaw) * 0.12; pitch += (tPitch - pitch) * 0.12;
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      // occlusion grid
      const cell = Math.max(3, (cfg.spacing || 0.05) * R * scale * 1.5);
      const gw = Math.ceil(W / cell) + 1, gh = Math.ceil(H / cell) + 1;
      const zbuf = new Float32Array(gw * gh).fill(-1e9);
      const vis = new Uint8Array(N);
      for (let i = 0; i < N; i++) {
        const o = i * 9;
        let x = pts[o], y = pts[o + 1], z = pts[o + 2];
        let e = 1;
        if (k < 1) {
          e = Math.min(1, Math.max(0, (k - delay[i]) / (1 - 0.6)));
          e = 1 - Math.pow(1 - e, 3);
          x = start[i * 3] + (x - start[i * 3]) * e; y = start[i * 3 + 1] + (y - start[i * 3 + 1]) * e; z = start[i * 3 + 2] + (z - start[i * 3 + 2]) * e;
        }
        const q = project(x, y, z, cy, sy, cp, sp);
        proj[i * 3] = q[0]; proj[i * 3 + 1] = q[1]; proj[i * 3 + 2] = q[2];
        // back-face cull for surfaces once assembled
        if (pts[o + 6] === 0 && e > 0.98) {
          const nx = pts[o + 3], ny = pts[o + 4], nz = pts[o + 5];
          const nz1 = -sy * nx + cy * nz, nzv = sp * ny + cp * nz1;
          if (nzv < -0.02) continue;
        }
        vis[i] = 1;
        const gi = Math.floor(q[0] / cell), gj = Math.floor(q[1] / cell);
        if (gi >= 0 && gj >= 0 && gi < gw && gj < gh) { const g = gj * gw + gi; if (q[2] > zbuf[g]) zbuf[g] = q[2]; }
      }
      const focus = hover || active;
      const tol = (cfg.spacing || 0.05) * R * 0.9;
      const dot = (cfg.dot || 1.25) * Math.max(0.75, Math.min(1.5, W / 560));
      for (let i = 0; i < N; i++) {
        if (!vis[i]) continue;
        const sx = proj[i * 3], sy2 = proj[i * 3 + 1], z = proj[i * 3 + 2];
        const gi = Math.floor(sx / cell), gj = Math.floor(sy2 / cell);
        if (k >= 1 && gi >= 0 && gj >= 0 && gi < gw && gj < gh && z < zbuf[gj * gw + gi] - tol) continue;
        const o = i * 9, part = pts[o + 7];
        let r;
        if (pts[o + 6] === 0) {
          const nx = pts[o + 3], ny = pts[o + 4], nz = pts[o + 5];
          // light expressed in model space (fixed to the object)
          const d = Math.max(0, nx * light[0] + ny * light[1] + nz * light[2]);
          r = dot * (0.45 + 0.75 * (1 - d));
        } else r = dot * 0.75;
        r *= pts[o + 8];
        const depth = 0.55 + 0.45 * ((z / R) * 0.5 + 0.5);
        let col = P.rgb ? P.rgb[i] : INK, a = (P.rgb ? 0.95 : 0.82) * depth;
        if (focus) { if (part === focus) { col = ACC; a = 0.95; r *= 1.1; } else a *= 0.22; }
        ctx.fillStyle = `rgba(${col},${a.toFixed(3)})`;
        ctx.beginPath(); ctx.arc(sx, sy2, r, 0, 6.2832); ctx.fill();
      }
      // contours
      if (k > 0.75) {
        const la = Math.min(1, (k - 0.75) / 0.25);
        ctx.lineWidth = 0.8;
        P.lines.forEach((ln) => {
          let a = 0.35 * la, col = INK;
          if (focus) { if (ln.part === focus) { col = ACC; a = 0.7 * la; } else a *= 0.3; }
          ctx.strokeStyle = `rgba(${col},${a.toFixed(3)})`;
          ctx.beginPath();
          ln.pts.forEach((q, j) => { const s = project(q[0], q[1], q[2], cy, sy, cp, sp); j ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]); });
          if (ln.closed) ctx.closePath();
          ctx.stroke();
        });
      }
      // label
      if (label) {
        const id = P.parts[(focus || 0) - 1];
        const at = id && P.anchors[id];
        if (at && k >= 1) {
          const s = project(at[0], at[1], at[2], cy, sy, cp, sp);
          label.style.left = s[0] + "px"; label.style.top = s[1] - 8 + "px";
          const btn = buttons.find((b) => b.dataset.part === id);
          label.textContent = btn ? btn.textContent : id;
          label.classList.add("is-on");
        } else label.classList.remove("is-on");
      }
      if (!assembled || Math.abs(tYaw - yaw) > 1e-4 || Math.abs(tPitch - pitch) > 1e-4) request();
    }
    const request = () => { if (!raf) raf = requestAnimationFrame(draw); };

    const setFocus = (idx) => {
      if (note) {
        const id = P.parts[idx - 1], b = buttons.find((x) => x.dataset.part === id);
        note.textContent = b ? b.dataset.note || "" : note.dataset.default || "";
      }
      request();
    };
    if (note) note.dataset.default = note.textContent;

    // pointer: tilt + part picking
    plate.addEventListener("pointermove", (e) => {
      const r = plate.getBoundingClientRect(), mxp = e.clientX - r.left, myp = e.clientY - r.top;
      if (motionOK()) { tYaw = base.yaw + ((mxp / r.width) - 0.5) * 0.28; tPitch = base.pitch + ((myp / r.height) - 0.5) * 0.14; }
      let best = 0, bd = 14 * 14;
      for (let i = 0; i < N; i += 2) {
        const part = pts[i * 9 + 7]; if (!part) continue;
        const dx = proj[i * 3] - mxp, dy = proj[i * 3 + 1] - myp, d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = part; }
      }
      if (best !== hover) { hover = best; setFocus(hover || active); }
      request();
    });
    plate.addEventListener("pointerleave", () => { tYaw = base.yaw; tPitch = base.pitch; hover = 0; setFocus(active); request(); });
    buttons.forEach((b) => b.addEventListener("click", () => {
      const idx = P.parts.indexOf(b.dataset.part) + 1;
      active = active === idx ? 0 : idx;
      buttons.forEach((x) => x.setAttribute("aria-pressed", String(P.parts.indexOf(x.dataset.part) + 1 === active)));
      setFocus(active);
    }));

    new ResizeObserver(resize).observe(plate);
    if (motionOK() && "IntersectionObserver" in window) {
      assembled = false;
      const io = new IntersectionObserver((en) => {
        if (en.some((x) => x.isIntersecting)) { io.disconnect(); t0 = null; request(); }
      }, { threshold: 0.25 });
      io.observe(fig);
    } else { assembled = true; request(); }
  }

  /* =================================================================
     Models
     ================================================================= */

  // ANITI: laptop with the lab + feedback, Docker sandbox, GPU node, dashboard
  register("aniti", (P) => {
    const s = 0.11;
    P.part("app");
    P.box(0, 0.06, 0, 3.2, 0.12, 2.1, s);                                      // laptop base
    P.with(mul(move(0, 0.12, -1.05), rotX(-0.22)), (Q) => {
      Q.box(0, 1.0, 0, 3.2, 2.0, 0.1, s, { skip: [] });                       // screen
    });
    P.anchor("app", [0, 2.3, -1.2]);
    P.part("grading");
    P.with(mul(move(0, 0.12, -1.05), rotX(-0.22)), (Q) => {
      Q.box(-0.72, 1.05, 0.12, 1.45, 1.55, 0.14, s * 0.9);                      // code panel
      for (let i = 0; i < 6; i++) Q.rod([-1.3, 1.6 - i * 0.2, 0.2], [-1.3 + 0.4 + ((i * 37) % 5) * 0.16, 1.6 - i * 0.2, 0.2], 0.06);
    });
    P.anchor("grading", [-0.7, 2.1, -1.0]);
    P.part("feedback");
    P.with(mul(move(0, 0.12, -1.05), rotX(-0.22)), (Q) => {
      Q.box(0.8, 1.05, 0.12, 1.2, 1.55, 0.14, s * 0.9);
      [0.45, 0.65, 0.85].forEach((w, i) => Q.rod([0.3, 1.6 - i * 0.24, 0.2], [0.3 + w, 1.6 - i * 0.24, 0.2], 0.06));
      Q.cyl(1.05, 0.62, 0.22, 0.2, 0.06, 0.07, true);
    });
    P.anchor("feedback", [0.9, 2.1, -1.0]);
    P.part("sandbox");
    P.box(2.55, 0.42, 0.35, 0.85, 0.85, 0.85, s);                              // Docker sandbox cube
    P.box(2.55, 0.9, 0.35, 0.95, 0.08, 0.95, s);                               // lid
    P.anchor("sandbox", [2.55, 1.1, 0.35]);
    P.part("gpu");
    for (let k = 0; k < 4; k++) P.box(-2.75, 0.2 + k * 0.42, -0.2, 1.05, 0.34, 1.3, s);   // rack units
    P.rod([-2.2, 0.2, 0.45], [-2.2, 1.6, 0.45], 0.08);
    P.anchor("gpu", [-2.75, 1.95, -0.2]);
    P.part("dashboard");
    [0.35, 0.6, 0.9, 0.7, 1.15].forEach((h, i) => P.box(1.6 + i * 0.26, h / 2 + 0.01, 1.5, 0.16, h, 0.16, 0.06));
    P.plate(2.12, 0.0, 1.5, 1.6, 0.6, s);
    P.anchor("dashboard", [2.1, 1.35, 1.5]);
    P.none();
    P.plate(0, -0.02, 0.4, 7.2, 3.6, 0.22);                                   // desk dots
    return { yaw: -0.55, pitch: 0.55, fill: 0.62, spacing: 0.035, dot: 1.45 };
  });

  // N7 Consulting: meeting table, contracts, quality binder, revenue bars
  register("n7c", (P) => {
    const s = 0.11;
    P.part("meeting");
    P.box(0, 0.75, 0, 3.4, 0.1, 1.8, s);                                      // table top
    [[-1.5, -0.7], [1.5, -0.7], [-1.5, 0.7], [1.5, 0.7]].forEach(([x, z]) => P.box(x, 0.35, z, 0.1, 0.7, 0.1, 0.07));
    [[-0.9, 1.35], [0.9, 1.35], [-0.9, -1.35], [0.9, -1.35]].forEach(([x, z]) => { P.box(x, 0.42, z, 0.62, 0.08, 0.62, s); P.box(x, 0.8, z + Math.sign(z) * 0.3, 0.62, 0.72, 0.07, s); });
    P.anchor("meeting", [0, 1.5, 0.9]);
    P.part("contracts");
    for (let i = 0; i < 5; i++) P.box(-0.75 + i * 0.03, 0.83 + i * 0.045, -0.1, 0.9, 0.035, 1.2, 0.09, { lines: i === 4 });
    P.with(move(-0.75, 1.07, -0.1), (Q) => { for (let i = 0; i < 5; i++) Q.rod([-0.3, 0, -0.4 + i * 0.18], [0.25 - (i % 2) * 0.2, 0, -0.4 + i * 0.18], 0.05); });
    P.anchor("contracts", [-0.75, 1.4, -0.1]);
    P.part("quality");
    P.box(0.75, 1.02, 0.05, 0.85, 0.42, 1.1, s);                              // binder
    [0, 0.3, -0.3].forEach((z) => P.cyl(0.75, 1.26, z + 0.05, 0.07, 0.1, 0.04, false));
    P.with(move(0.75, 1.24, 0.05), (Q) => { [-0.3, 0, 0.3].forEach((z, i) => { Q.rod([-0.3, 0, z], [-0.2, 0, z], 0.04); Q.rod([-0.12, 0, z], [0.3, 0, z], 0.05); }); });
    P.anchor("quality", [0.75, 1.6, 0.05]);
    P.part("revenue");
    [0.4, 0.55, 0.5, 0.8, 1.3].forEach((h, i) => P.box(2.45 + i * 0.3, h / 2, -0.6, 0.2, h, 0.2, 0.06));
    P.anchor("revenue", [3.05, 1.55, -0.6]);
    P.none();
    P.plate(0.4, -0.01, 0, 7, 4, 0.22);
    return { yaw: -0.6, pitch: 0.52, fill: 0.62, spacing: 0.035, dot: 1.45 };
  });

  // QLBM: quantum circuit as a physical board: wires, gates, ancilla
  register("qlbm", (P) => {
    const s = 0.1, wires = 5;
    P.none();
    P.box(0, -0.06, 0, 6.6, 0.12, 3.2, s);                                    // board
    for (let w = 0; w < wires; w++) P.box(0, 0.03, -1.2 + w * 0.6, 6.0, 0.06, 0.06, 0.05, { lines: false });
    P.part("encode");
    P.box(-2.2, 0.35, -0.3, 0.6, 0.6, 2.7, s);
    P.anchor("encode", [-2.2, 0.95, -0.3]);
    P.part("collision");
    P.box(-0.75, 0.35, -0.6, 0.7, 0.6, 1.5, s);
    P.box(-0.75, 0.35, 1.2, 0.5, 0.5, 0.5, s);                                // single ancilla
    P.rod([-0.75, 0.35, 0.15], [-0.75, 0.35, 0.95], 0.05);
    P.anchor("collision", [-0.75, 1.0, 0.2]);
    P.part("stream");
    [-1.2, -0.6, 0, 0.6].forEach((z, i) => P.cyl(0.65 + (i % 2) * 0.45, 0.25, z, 0.22, 0.4, 0.07));
    P.anchor("stream", [0.85, 0.85, -0.3]);
    P.part("measure");
    P.box(2.25, 0.3, 1.2, 0.7, 0.5, 0.5, s);
    P.with(move(2.25, 0.56, 1.2), (Q) => { for (let i = 0; i <= 10; i++) { const a = Math.PI * (i / 10); Q.pt(-0.25 * Math.cos(a), 0.02 + 0.22 * Math.sin(a), 0.26, 0, 0, 0, 1, 0.8); } Q.rod([0, 0.02, 0.26], [0.18, 0.26, 0.26], 0.05); });
    P.anchor("measure", [2.25, 0.95, 1.2]);
    return { yaw: -0.5, pitch: 0.62, fill: 0.5, spacing: 0.032, dot: 1.45 };
  });

  // Router: chassis with ports and antennas, cache chip, packets on a lane
  register("router", (P) => {
    const s = 0.1;
    P.part("table");
    P.box(0, 0.35, 0, 3.6, 0.7, 2.0, s);                                      // chassis
    P.anchor("table", [-0.9, 1.0, -0.4]);
    P.part("ports");
    for (let i = 0; i < 6; i++) P.box(-1.3 + i * 0.52, 0.3, 1.02, 0.34, 0.24, 0.06, 0.05);
    P.anchor("ports", [0, 0.8, 1.1]);
    P.part("cache");
    P.box(0.75, 0.78, -0.2, 1.0, 0.16, 1.0, 0.08);
    for (let i = 0; i < 5; i++) { P.rod([0.3 + i * 0.22, 0.75, 0.3], [0.3 + i * 0.22, 0.75, 0.42], 0.04); P.rod([0.3 + i * 0.22, 0.75, -0.7], [0.3 + i * 0.22, 0.75, -0.82], 0.04); }
    P.anchor("cache", [0.75, 1.2, -0.2]);
    P.none();
    [-1.4, 1.4].forEach((x) => { P.cyl(x, 1.35, -0.8, 0.06, 1.3, 0.05, false); });
    P.part("packets");
    for (let i = 0; i < 4; i++) P.box(-3.0 + i * 0.45 - (i > 1 ? 0 : 0), 0.15, 1.9, 0.26, 0.26, 0.26, 0.07);
    P.rod([-3.4, 0.0, 1.9], [3.0, 0.0, 1.9], 0.08);
    P.anchor("packets", [-2.3, 0.6, 1.9]);
    P.none();
    P.plate(0, -0.02, 0.4, 7, 3.8, 0.24);
    return { yaw: -0.58, pitch: 0.55, fill: 0.62, spacing: 0.032, dot: 1.45 };
  });

  // TOB long project: a tile map with walls, the hero, a code terminal, a dialogue bubble
  register("game", (P) => {
    const s = 0.1;
    P.part("map");
    P.box(0, -0.05, 0, 6.4, 0.1, 4.4, s);
    [[-3.0, 0, 0.2, 4.4], [3.0, 0, 0.2, 4.4], [0, -2.0, 6.4, 0.2]].forEach(([x, z, w, d]) => P.box(x, 0.35, z, w, 0.7, d, s));
    P.box(-1.2, 0.35, 0.6, 0.2, 0.7, 2.4, s);
    P.box(0.9, 0.35, -0.4, 2.2, 0.7, 0.2, s);
    [[-2.2, -1.2], [2.2, 1.4], [1.9, -1.3]].forEach(([x, z]) => { P.cyl(x, 0.3, z, 0.1, 0.6, 0.06, false); P.sphere(x, 0.85, z, 0.38, 0.09); });
    P.anchor("map", [-2.2, 1.4, -1.2]);
    P.part("hero");
    P.box(-0.3, 0.32, 1.2, 0.34, 0.5, 0.26, 0.06);
    P.box(-0.3, 0.75, 1.2, 0.3, 0.3, 0.3, 0.06);
    P.anchor("hero", [-0.3, 1.15, 1.2]);
    P.part("challenge");
    P.box(1.6, 0.3, 0.9, 0.7, 0.6, 0.5, s);
    P.with(mul(move(1.6, 0.62, 0.75), rotX(-0.5)), (Q) => {
      Q.box(0, 0.35, 0, 0.9, 0.7, 0.06, 0.06);
      for (let i = 0; i < 4; i++) Q.rod([-0.33, 0.55 - i * 0.13, 0.05], [-0.33 + 0.2 + (i % 3) * 0.15, 0.55 - i * 0.13, 0.05], 0.04);
    });
    P.anchor("challenge", [1.6, 1.55, 0.8]);
    P.part("narration");
    P.box(-0.3, 1.9, 1.2, 1.6, 0.6, 0.06, 0.06);
    P.with(move(-0.3, 1.9, 1.24), (Q) => { [0.55, 0.9, 0.4].forEach((w, i) => Q.rod([-0.6, 0.15 - i * 0.15, 0], [-0.6 + w, 0.15 - i * 0.15, 0], 0.04)); });
    P.rod([-0.45, 1.6, 1.2], [-0.35, 1.25, 1.2], 0.04);
    P.anchor("narration", [-0.3, 2.35, 1.2]);
    P.none();
    return { yaw: -0.6, pitch: 0.6, fill: 0.56, spacing: 0.03, dot: 1.4 };
  });

  // Grocery planner: phone with the list, basket, and the AI spark
  register("grocery", (P) => {
    const s = 0.09;
    P.part("list");
    P.with(mul(move(-0.9, 0.12, 0), rotY(0.15)), (Q) => {
      Q.box(0, 0, 0, 2.1, 0.14, 4.0, s);
      for (let i = 0; i < 7; i++) {
        const z = -1.5 + i * 0.45;
        Q.box(-0.72, 0.09, z, 0.18, 0.04, 0.18, 0.05, { lines: i < 3 });
        Q.rod([-0.45, 0.1, z], [-0.45 + 0.6 + ((i * 7) % 4) * 0.2, 0.1, z], 0.04);
      }
    });
    P.anchor("list", [-0.9, 0.6, -1.7]);
    P.part("basket");
    P.box(1.7, 0.45, 0.6, 1.7, 0.9, 1.2, s, { skip: ["+y"] });
    for (let i = 0; i <= 16; i++) { const a = Math.PI * (i / 16); P.pt(1.7 + 0.7 * Math.cos(a), 0.9 + 0.75 * Math.sin(a), 0.6, 0, 0, 0, 1, 0.9); }
    P.sphere(1.35, 0.95, 0.45, 0.28, 0.07); P.cyl(2.0, 1.0, 0.7, 0.16, 0.6, 0.06);
    P.anchor("basket", [1.7, 1.85, 0.6]);
    P.part("ai");
    [[0.6, 1.6, -1.1, 0.16], [1.05, 2.05, -1.4, 0.1], [0.3, 2.2, -0.7, 0.08]].forEach(([x, y, z, r]) => {
      P.sphere(x, y, z, r, 0.05);
      P.rod([x - r * 2.4, y, z], [x + r * 2.4, y, z], 0.03); P.rod([x, y - r * 2.4, z], [x, y + r * 2.4, z], 0.03);
    });
    P.anchor("ai", [0.6, 2.4, -1.1]);
    P.none();
    P.plate(0.2, -0.01, 0, 6, 4.8, 0.24);
    return { yaw: -0.55, pitch: 0.62, fill: 0.56, spacing: 0.03, dot: 1.4 };
  });

  // Extruded logo or wordmark from a 2D mask; darker pixels give larger dots.
  register("extrude", (P, m) => {
    // The logo is printed in coloured dots on a thin card, with a faint shadow layer behind it.
    const u = 6 / m.W, rgb = [];
    const keep = (x, y) => (x + y) % 2 === 0;           // checkerboard halftone grid
    const cells = m.cells.filter(([x, y]) => keep(x, y));
    cells.forEach(([x, y]) => {                         // shadow first, so the print sits on top
      P.pt((x - m.W / 2) * u + 0.06, (m.H / 2 - y) * u - 0.08, -0.15, 0, 0, 1, 1, 0.55); rgb.push("205,202,193");
    });
    cells.forEach(([x, y, lum, r, g, b]) => {
      const k = 0.8;                                    // print a little darker than the source
      P.pt((x - m.W / 2) * u, (m.H / 2 - y) * u, 0.15, 0, 0, 1, 0, 0.75 + (1 - lum) * 0.5); rgb.push(`${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)}`);
    });
    P.rgb = rgb;
    return { yaw: -0.28, pitch: 0.14, fill: 0.64, spacing: 0.012, dot: 1.0, light: [0, 1, 0] };
  });

  document.querySelectorAll(".gfx").forEach(setup);
})();
