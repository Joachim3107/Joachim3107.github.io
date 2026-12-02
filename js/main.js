(() => {
  const root = document.documentElement;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Scroll reveal: fade + 16px rise, staggered inside a group */
  if (!reduce && "IntersectionObserver" in window) {
    root.classList.add("motion");
    document.querySelectorAll("[data-stagger]").forEach((group) => {
      group.querySelectorAll(":scope > [data-reveal]").forEach((el, i) => {
        el.style.setProperty("--d", `${i * 0.08}s`);
      });
    });
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    document.querySelectorAll("[data-reveal]").forEach((el) => io.observe(el));
  }

  /* Header hairline once the page scrolls */
  const header = document.querySelector(".site-header");
  const onScroll = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  /* Mobile menu */
  const toggle = document.querySelector(".menu-toggle");
  const nav = document.getElementById("nav");
  if (toggle && nav) {
    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(open));
    });
    nav.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => {
      nav.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
    }));
  }

  /* Active nav link follows the section in view */
  const links = [...document.querySelectorAll('.nav a[href^="#"]')];
  const sections = links.map((a) => document.querySelector(a.getAttribute("href"))).filter(Boolean);
  if ("IntersectionObserver" in window && sections.length) {
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        links.forEach((a) => a.toggleAttribute("aria-current", a.getAttribute("href") === `#${e.target.id}`));
        links.forEach((a) => a.hasAttribute("aria-current") && a.setAttribute("aria-current", "page"));
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    sections.forEach((s) => spy.observe(s));
  }

  const y = document.getElementById("year");
  if (y) y.textContent = new Date().getFullYear();
})();

/* Diagram focus toggles */
document.querySelectorAll(".diagram").forEach((d) => {
  const btns = d.querySelectorAll("[data-show]");
  btns.forEach((b) => b.addEventListener("click", () => {
    const on = b.getAttribute("aria-pressed") !== "true";
    btns.forEach((x) => x.setAttribute("aria-pressed", "false"));
    if (on) { b.setAttribute("aria-pressed", "true"); d.dataset.focus = b.dataset.show; }
    else { delete d.dataset.focus; }
  }));
});

/* Screenshot player: crossfade, auto-advance while visible, tabs */
document.querySelectorAll(".shots").forEach((fig) => {
  const imgs = [...fig.querySelectorAll(".shots__stage img")];
  const btns = [...fig.querySelectorAll("[data-shot]")];
  const note = fig.querySelector(".gfx__note");
  const bar = fig.querySelector(".shots__progress");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let i = 0, timer = null, visible = false, auto = !reduce;
  const show = (k) => {
    i = (k + imgs.length) % imgs.length;
    imgs.forEach((im, j) => im.classList.toggle("is-on", j === i));
    btns.forEach((b, j) => b.setAttribute("aria-pressed", String(j === i)));
    if (note) note.textContent = btns[i] ? btns[i].dataset.note : "";
    if (bar) { fig.classList.remove("is-playing"); void bar.offsetWidth; if (auto && visible) fig.classList.add("is-playing"); }
  };
  const loop = () => { clearInterval(timer); if (auto && visible) timer = setInterval(() => show(i + 1), 4500); };
  btns.forEach((b, j) => b.addEventListener("click", () => { auto = false; clearInterval(timer); fig.classList.remove("is-playing"); show(j); }));
  if ("IntersectionObserver" in window) new IntersectionObserver((en) => { visible = en.some((x) => x.isIntersecting); show(i); loop(); }, { threshold: 0.3 }).observe(fig);
  show(0);
});
