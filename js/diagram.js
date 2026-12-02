"use strict";
/* Data-driven SVG diagrams.
   <figure class="dg" data-title="…"><script type="application/json">{…spec…}</script>…</figure>
   spec = { w, h, nodes:[{id,x,y,w?,h?,t,s?,g?,mine?,note?}], edges:[{f,t,k?,l?,o?}], filters?:[[group,label]] }
   - k (kind): "flow" (default), "ai" (accent), "opt" (dashed, optional path)
   - nodes and edges draw in by order (--o), then one dot travels each edge once.
   - hover / focus / click a node: its links light up and dots run along them.        */
(() => {
  const NS = "http://www.w3.org/2000/svg";
  const root = document.documentElement;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const animOK = () => !reduce.matches && root.classList.contains("motion");
  const NW = 210, NH = 62;

  const el = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (parent) parent.appendChild(n);
    return n;
  };

  const LH = 17;
  function classHeight(n) {
    const a = (n.attrs || []).length, o = (n.ops || []).length;
    return 12 + (n.st ? 15 : 0) + 22 + 8 + a * LH + (a ? 8 : 0) + o * LH + (o ? 8 : 0);
  }
  function box(n) {
    const w = n.w || NW, h = n.h || (n.kind === "class" ? classHeight(n) : NH);
    return { x: n.x, y: n.y, w, h, cx: n.x + w / 2, cy: n.y + h / 2, r: n.x + w, b: n.y + h };
  }

  // Orthogonal route between two boxes.
  function route(a, b, via) {
    if (via) return "M" + via.map((p) => p.join(" ")).join(" L");
    const sameRow = Math.abs(a.cy - b.cy) < Math.min(a.h, b.h);
    if (sameRow) {
      const [x1, x2] = b.cx > a.cx ? [a.r, b.x] : [a.x, b.r];
      if (Math.abs(a.cy - b.cy) < 1) return `M${x1} ${a.cy} L${x2} ${b.cy}`;
      const mx = (x1 + x2) / 2;
      return `M${x1} ${a.cy} L${mx} ${a.cy} L${mx} ${b.cy} L${x2} ${b.cy}`;
    }
    const down = b.cy > a.cy;
    const y1 = down ? a.b : a.y, y2 = down ? b.y : b.b;
    if (Math.abs(a.cx - b.cx) < 1) return `M${a.cx} ${y1} L${b.cx} ${y2}`;
    const my = (y1 + y2) / 2;
    return `M${a.cx} ${y1} L${a.cx} ${my} L${b.cx} ${my} L${b.cx} ${y2}`;
  }

  function wrapText(parent, text, x, y, size, cls, maxChars) {
    const t = el("text", { x, y, "text-anchor": "middle", "font-size": size, class: cls }, parent);
    t.textContent = text.length > maxChars ? text.slice(0, maxChars - 1) + "…" : text;
    return t;
  }

  function build(fig) {
    const spec = JSON.parse(fig.querySelector('script[type="application/json"]').textContent);
    const plate = fig.querySelector(".dg__plate");
    const svg = el("svg", {
      viewBox: `0 0 ${spec.w} ${spec.h}`, class: "dg__svg", role: "group",
      "aria-label": fig.dataset.title || "Diagram",
    });
    if (spec.minw) {
      const host = fig.querySelector(".dg__scroll") || plate;
      const fit = () => {
        const narrow = host.clientWidth < spec.minw * 0.82;
        svg.style.minWidth = narrow ? spec.minw + "px" : "0";
        fig.classList.toggle("is-scrollable", narrow);
      };
      new ResizeObserver(fit).observe(host);
    }
    const defs = el("defs", {}, svg);
    ["flow", "ai", "opt", "on"].forEach((k) => {
      const m = el("marker", { id: `${fig.id}-m-${k}`, viewBox: "0 0 10 10", refX: 9, refY: 5,
        markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" }, defs);
      el("path", { d: "M0 1 L9 5 L0 9 z", class: `dg-arrow dg-arrow--${k}` }, m);
    });
    // UML: hollow triangle (inheritance), open arrow (dependency)
    const mi = el("marker", { id: `${fig.id}-m-inherit`, viewBox: "0 0 14 14", refX: 13, refY: 7,
      markerWidth: 13, markerHeight: 13, markerUnits: "userSpaceOnUse", orient: "auto-start-reverse" }, defs);
    el("path", { d: "M1 1 L13 7 L1 13 z", class: "dg-arrow dg-arrow--inherit" }, mi);
    const mu = el("marker", { id: `${fig.id}-m-use`, viewBox: "0 0 12 12", refX: 11, refY: 6,
      markerWidth: 11, markerHeight: 11, markerUnits: "userSpaceOnUse", orient: "auto-start-reverse" }, defs);
    el("path", { d: "M1 1 L11 6 L1 11", class: "dg-arrow dg-arrow--use" }, mu);

    // zones (background panels with a mono label)
    (spec.zones || []).forEach((z, i) => {
      const g = el("g", { class: "dg-zone" + (z.mine ? " dg-zone--mine" : "") }, svg);
      g.style.setProperty("--o", i * 0.5);
      el("rect", { x: z.x, y: z.y, width: z.w, height: z.h, rx: 3 }, g);
      const t = el("text", { x: z.x + 12, y: z.y + 18, class: "dg-zlabel", "font-size": 11.5 * (spec.fs || 1) }, g);
      t.textContent = z.l;
    });

    const byId = {};
    spec.nodes.forEach((n, i) => { byId[n.id] = { ...n, box: box(n), o: n.o ?? i }; });

    const gEdges = el("g", {}, svg);
    const gNodes = el("g", {}, svg);
    const edges = spec.edges.map((e, i) => {
      const a = byId[e.f], b = byId[e.t];
      const kind = e.k || "flow";
      const dashed = kind === "opt" || kind === "use";
      const p = el("path", {
        d: route(a.box, b.box, e.via), class: `dg-edge dg-edge--${kind}`, ...(dashed ? {} : { pathLength: 1 }),
        "marker-end": `url(#${fig.id}-m-${kind === "inherit" ? "inherit" : kind === "use" ? "use" : kind})`,
      }, gEdges);
      p.style.setProperty("--o", e.o ?? Math.max(a.o, b.o) + i * 0.15);
      p.dataset.f = e.f; p.dataset.t = e.t; p.dataset.k = kind;
      if (e.l) p.dataset.label = e.l;
      return p;
    });

    Object.values(byId).forEach((n) => {
      const { x, y, w, h, cx, cy } = n.box;
      const g = el("g", {
        class: `dg-node${n.mine ? " dg-node--mine" : ""}`, tabindex: 0, role: "button",
        "aria-pressed": "false", "aria-label": n.t + (n.s ? ", " + n.s : ""),
      }, gNodes);
      g.style.setProperty("--o", n.o);
      g.dataset.id = n.id;
      g.dataset.g = n.g || "";
      el("rect", { x, y, width: w, height: h, rx: 2, class: "dg-box" }, g);
      if (n.mine) el("rect", { x: x + 4, y: y + 4, width: 6, height: 6, class: "dg-tick" }, g);
      if (n.kind === "class") {
        let yy = y + 12;
        if (n.st) { yy += 11; const st = el("text", { x: cx, y: yy, "text-anchor": "middle", "font-size": 11.5, class: "dg-stereo" }, g); st.textContent = n.st; yy += 4; }
        yy += 17;
        const tt = el("text", { x: cx, y: yy, "text-anchor": "middle", "font-size": 15, class: "dg-title" + (n.abstract ? " dg-title--abs" : "") }, g);
        tt.textContent = n.t;
        yy += 9;
        const line = (yl) => el("line", { x1: x, x2: x + w, y1: yl, y2: yl, class: "dg-sep" }, g);
        const rows = (list, cls) => {
          line(yy); yy += 4;
          list.forEach((r) => {
            yy += LH;
            const tx = el("text", { x: x + 12, y: yy - 4, "font-size": 12.5, class: cls }, g);
            tx.textContent = r;
          });
          yy += 4;
        };
        if ((n.attrs || []).length) rows(n.attrs, "dg-attr");
        if ((n.ops || []).length) rows(n.ops, "dg-op");
        n.el = g;
        return;
      }
      const fs = spec.fs || 1;
      wrapText(g, n.t, cx, n.s ? cy - 4 * fs : cy + 5 * fs, 15 * fs, "dg-title", Math.floor(w / (8.4 * fs)));
      if (n.s) wrapText(g, n.s, cx, cy + 15 * fs, 11 * fs, "dg-sub", Math.floor(w / (6.7 * fs)));
      n.el = g;
    });

    (fig.querySelector(".dg__scroll") || plate).prepend(svg);

    // edge labels need the path in the DOM to measure
    edges.forEach((p) => {
      if (!p.dataset.label) return;
      const L = p.getTotalLength();
      const pt = p.getPointAtLength(L * 0.5);
      const a = p.getPointAtLength(L * 0.45), b = p.getPointAtLength(L * 0.55);
      const horiz = Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
      const fsz = 11.5 * (spec.fs || 1);
      const t = el("text", horiz
        ? { x: pt.x, y: pt.y - 7, "text-anchor": "middle", class: "dg-elabel", "font-size": fsz }
        : { x: pt.x + 8, y: pt.y + 4, class: "dg-elabel", "font-size": fsz }, gEdges);
      t.textContent = p.dataset.label;
      t.style.setProperty("--o", p.style.getPropertyValue("--o"));
      p.label = t;
    });

    return { svg, edges, byId, spec };
  }

  // One dot runs along each edge once, eased, in the given order.
  function pulse(svg, list, stagger = 120) {
    if (!animOK()) return;
    list.forEach((edge, i) => {
      if (edge.dataset.k === "opt") return;
      const L = edge.getTotalLength();
      if (!L) return;
      const dot = el("circle", { r: 3.6, class: `dg-pulse dg-pulse--${edge.dataset.k}` }, svg);
      const start = performance.now() + i * stagger;
      const dur = Math.min(1300, 380 + L * 1.5);
      const step = (now) => {
        const t = Math.min(1, Math.max(0, (now - start) / dur));
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const p = edge.getPointAtLength(e * L);
        dot.setAttribute("cx", p.x.toFixed(1));
        dot.setAttribute("cy", p.y.toFixed(1));
        dot.style.opacity = t <= 0 ? 0 : t < 0.85 ? 1 : (1 - t) / 0.15;
        if (t < 1) requestAnimationFrame(step); else dot.remove();
      };
      requestAnimationFrame(step);
    });
  }

  const ordered = (edges) => edges.slice().sort((a, b) =>
    parseFloat(a.style.getPropertyValue("--o")) - parseFloat(b.style.getPropertyValue("--o")));

  function init(fig) {
    const { svg, edges, byId, spec } = build(fig);
    const note = fig.querySelector(".dg__note");
    const buttons = [...fig.querySelectorAll("[data-show]")];
    const replay = fig.querySelector("[data-replay]");
    let pinned = null;

    const clear = () => {
      fig.classList.remove("is-focus");
      svg.querySelectorAll(".is-on").forEach((n) => n.classList.remove("is-on"));
      svg.querySelectorAll('.dg-node[aria-pressed="true"]').forEach((n) => n.setAttribute("aria-pressed", "false"));
      if (note) note.textContent = note.dataset.default || "";
    };

    const light = (sel, animate) => {
      clear();
      if (!sel) return;
      fig.classList.add("is-focus");
      const lit = [];
      if (sel.node) {
        const n = byId[sel.node];
        n.el.classList.add("is-on");
        edges.forEach((e) => {
          if (e.dataset.f !== sel.node && e.dataset.t !== sel.node) return;
          e.classList.add("is-on"); e.label && e.label.classList.add("is-on"); lit.push(e);
          byId[e.dataset.f].el.classList.add("is-on");
          byId[e.dataset.t].el.classList.add("is-on");
        });
        if (note) {
          const others = [...new Set(lit.map((e) => (e.dataset.f === sel.node ? e.dataset.t : e.dataset.f)))]
            .map((id) => byId[id].t);
          note.replaceChildren();
          const b = document.createElement("b"); b.textContent = n.t;
          note.append(b, (n.note ? ": " + n.note : "") + (others.length ? ` Linked to ${others.join(", ")}.` : ""));
        }
      } else {
        const match = (n) => (sel.group === "mine" ? n.mine : (n.g || "").split(" ").includes(sel.group));
        Object.values(byId).forEach((n) => { if (match(n)) n.el.classList.add("is-on"); });
        edges.forEach((e) => {
          if (match(byId[e.dataset.f]) && match(byId[e.dataset.t])) {
            e.classList.add("is-on"); e.label && e.label.classList.add("is-on"); lit.push(e);
          }
        });
        if (note) note.textContent = sel.text || "";
      }
      if (animate) pulse(svg, ordered(lit), 90);
    };
    const restore = () => light(pinned, false);

    Object.values(byId).forEach((n) => {
      const sel = { node: n.id };
      n.el.addEventListener("pointerenter", () => light(sel, true));
      n.el.addEventListener("pointerleave", restore);
      n.el.addEventListener("focus", () => light(pinned || sel, !pinned));
      n.el.addEventListener("blur", () => setTimeout(() => { if (!svg.contains(document.activeElement)) restore(); }, 0));
      const toggle = () => {
        const same = pinned && pinned.node === n.id;
        pinned = same ? null : sel;
        buttons.forEach((b) => b.setAttribute("aria-pressed", "false"));
        light(pinned || sel, !same);
        n.el.setAttribute("aria-pressed", same ? "false" : "true");
      };
      n.el.addEventListener("click", toggle);
      n.el.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggle(); }
        if (ev.key === "Escape") { pinned = null; clear(); }
      });
    });

    buttons.forEach((b) => b.addEventListener("click", () => {
      const on = b.getAttribute("aria-pressed") !== "true";
      buttons.forEach((x) => x.setAttribute("aria-pressed", x === b && on ? "true" : "false"));
      pinned = on ? { group: b.dataset.show, text: b.dataset.note || "" } : null;
      light(pinned, on);
    }));

    if (replay) replay.addEventListener("click", () => {
      pinned = null; buttons.forEach((x) => x.setAttribute("aria-pressed", "false")); clear();
      pulse(svg, ordered(edges), 160);
    });

    // optional live loop: a request keeps travelling along spec.loop (edge indices)
    let loopTimer = null, visible = true;
    const startLoop = () => {
      if (!animOK() || loopTimer) return;
      const path = spec.loop.map((i) => edges[i]);
      const run = () => { if (visible && !fig.classList.contains("is-focus")) pulse(svg, path, 260); };
      loopTimer = setInterval(run, spec.loopEvery || 4200);
      new IntersectionObserver((en) => { visible = en.some((x) => x.isIntersecting); }).observe(fig);
    };

    // first appearance: draw, then trace the whole path once
    const reveal = () => {
      fig.classList.add("is-in");
      const last = Math.max(...edges.map((e) => parseFloat(e.style.getPropertyValue("--o")) || 0));
      setTimeout(() => {
        fig.classList.add("is-drawn");
        pulse(svg, ordered(edges), 140);
        if (spec.loop) startLoop();
      }, 900 + last * 90);
    };
    if (animOK() && "IntersectionObserver" in window) {
      const io = new IntersectionObserver((entries) => {
        if (entries.some((en) => en.isIntersecting)) { io.disconnect(); reveal(); }
      }, { threshold: 0.2 });
      io.observe(fig);
    } else {
      fig.classList.add("is-in", "is-drawn");
    }
    if (note && !note.dataset.default) note.dataset.default = note.textContent;
  }

  document.querySelectorAll(".dg").forEach(init);
})();
