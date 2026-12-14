/* SANAN EDU HUB – finishing touches
 * Purely cosmetic. It never changes layout, sizes, text or features: it only adds
 *  - a branded loading screen,       - a reading-progress bar,
 *  - a soft ambient glow,            - a glowing hairline under the header,
 *  - a cursor "spotlight" on lecture cards and staggered card entrance,
 *  - tidier floating buttons,        - clear keyboard-focus rings,
 *  - back-to-top button, "/" to search, online/offline notice.
 * Add ?nopolish to the address to switch it off (useful for comparing).
 */
(function () {
  "use strict";
  if (/[?&]nopolish\b/.test(location.search)) return;

  var CSS = [
    /* ---------- animated multicolor 360-degree viewport frame ---------- */
    "#sn-edge-orbit{position:fixed;inset:2px;z-index:2147482000;border-radius:8px;pointer-events:none}",
    "#sn-edge-orbit::before{content:'';position:absolute;inset:0;border:1px solid rgba(103,232,249,.18);border-radius:inherit;box-shadow:inset 0 0 7px rgba(103,232,249,.035)}",
    "#sn-edge-orbit svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}",
    "#sn-edge-orbit .sn-edge-trail{fill:none;stroke:rgba(103,232,249,.28);stroke-width:.7;vector-effect:non-scaling-stroke}",
    "#sn-edge-orbit .sn-edge-runner{fill:none;stroke:url(#sn-edge-spectrum);stroke-width:1.8;stroke-linecap:round;stroke-dasharray:58 342;stroke-dashoffset:0;vector-effect:non-scaling-stroke;filter:url(#sn-edge-glow);animation:snEdgeTravel 8s linear infinite}",
    "#sn-edge-orbit .sn-edge-runner.second{stroke-width:1.15;stroke-dasharray:30 370;animation-duration:12s;animation-direction:reverse;opacity:.88}",
    "@keyframes snEdgeTravel{to{stroke-dashoffset:-400}}",
    "@media(max-width:640px){#sn-edge-orbit{inset:1px;border-radius:6px}#sn-edge-orbit .sn-edge-runner{stroke-width:1.5;animation-duration:4.6s;will-change:stroke-dashoffset}#sn-edge-orbit .sn-edge-runner.second{stroke-width:1px;animation-duration:6.4s;will-change:stroke-dashoffset}}",
    "@media(prefers-reduced-motion:reduce){#sn-edge-orbit .sn-edge-runner{animation:none;opacity:.45}}",

    /* ---------- base ---------- */
    "html{scroll-behavior:smooth}",
    "body{-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:optimizeLegibility;-webkit-tap-highlight-color:transparent}",
    "button,a,[role=button],select,summary{touch-action:manipulation}",
    "input,textarea{caret-color:#22d3ee}",

    /* ---------- keyboard focus (the site had none) ---------- */
    ":focus-visible{outline:2px solid #22d3ee;outline-offset:2px;border-radius:10px}",
    "input:focus-visible,textarea:focus-visible,select:focus-visible{outline-offset:1px;box-shadow:0 0 0 4px rgba(34,211,238,.16)}",
    ".sn-btn:focus-visible,.sf-btn:focus-visible,.btn-3d:focus-visible{outline-offset:3px}",

    /* ---------- loading screen ---------- */
    "#sn-splash{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:radial-gradient(ellipse at 20% 15%,rgba(34,211,238,.18),transparent 50%),radial-gradient(ellipse at 80% 85%,rgba(167,139,250,.2),transparent 50%),#07090e;transition:opacity .55s ease,visibility .55s}",
    "#sn-splash.out{opacity:0;visibility:hidden}",
    "#sn-splash .ring{width:74px;height:74px;border-radius:50%;padding:3px;background:conic-gradient(from 0deg,#22d3ee,#a78bfa,#34d399,#22d3ee);animation:snSpinP 1.6s linear infinite;box-shadow:0 0 40px rgba(34,211,238,.35)}",
    "#sn-splash .ring i{display:flex;align-items:center;justify-content:center;width:100%;height:100%;border-radius:50%;background:#07090e;font-style:normal;font-size:30px;animation:snSpinP 1.6s linear infinite reverse}",
    "#sn-splash b{font:800 22px 'Plus Jakarta Sans',system-ui,sans-serif;letter-spacing:.04em;background:linear-gradient(90deg,#67e8f9,#a5b4fc,#34d399);-webkit-background-clip:text;background-clip:text;color:transparent}",
    "#sn-splash small{font:600 10px 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.3em;color:#64748b}",
    "@keyframes snSpinP{to{transform:rotate(360deg)}}",

    /* ---------- reading progress ---------- */
    "#sn-progress{position:fixed;left:0;top:0;height:3px;width:100%;z-index:60;transform-origin:0 50%;transform:scaleX(0);background:linear-gradient(90deg,#22d3ee,#a78bfa,#34d399);box-shadow:0 0 12px rgba(34,211,238,.7);pointer-events:none;will-change:transform}",

    /* ---------- ambient glow (additive light, can never hide content) ---------- */
    "#sn-aurora{position:fixed;inset:0;z-index:5;pointer-events:none;mix-blend-mode:screen;opacity:.9;background:radial-gradient(520px 340px at 8% -4%,rgba(34,211,238,.075),transparent 70%),radial-gradient(560px 380px at 96% 104%,rgba(167,139,250,.085),transparent 70%),radial-gradient(420px 300px at 90% 8%,rgba(52,211,153,.04),transparent 70%)}",

    /* ---------- header hairline ---------- */
    "header.sticky{box-shadow:0 10px 40px -18px rgba(0,0,0,.9)}",
    "header.sticky::after{content:'';position:absolute;left:0;right:0;bottom:-1px;height:1px;pointer-events:none;background:linear-gradient(90deg,transparent,rgba(34,211,238,.9),rgba(167,139,250,.9),rgba(52,211,153,.8),transparent);background-size:220% 100%;opacity:.65;animation:snSheen 9s linear infinite}",
    "@keyframes snSheen{from{background-position:120% 0}to{background-position:-120% 0}}",

    /* ---------- lecture cards: entrance + cursor spotlight ---------- */
    ".card-3d.cursor-pointer.select-none.group{animation:snRise .55s cubic-bezier(.2,.8,.2,1) backwards}",
    ".card-3d.cursor-pointer.select-none.group:nth-child(2){animation-delay:.06s}.card-3d.cursor-pointer.select-none.group:nth-child(3){animation-delay:.12s}",
    ".card-3d.cursor-pointer.select-none.group:nth-child(4){animation-delay:.18s}.card-3d.cursor-pointer.select-none.group:nth-child(5){animation-delay:.24s}",
    ".card-3d.cursor-pointer.select-none.group:nth-child(n+6){animation-delay:.3s}",
    ".card-3d.cursor-pointer[data-sn-spot]:hover{background-image:radial-gradient(240px circle at var(--mx,50%) var(--my,40%),rgba(34,211,238,.13),transparent 62%),var(--sn-bg,none)!important}",
    "@keyframes snRise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}",

    /* ---------- fade for freshly opened screens / dialogs ---------- */
    "main>*{animation:snFadeIn .4s ease backwards}",
    "@keyframes snFadeIn{from{opacity:0}to{opacity:1}}",

    /* ---------- floating launchers: one consistent glass style ---------- */
    "#sf-launcher,#sanan-muslim-archives-launcher,#sanan-resources-launcher{backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);transition:transform .2s cubic-bezier(.34,1.56,.64,1),box-shadow .2s,border-color .2s;animation:snRise .6s cubic-bezier(.2,.8,.2,1) .4s backwards}",
    "#sf-launcher:hover,#sanan-muslim-archives-launcher:hover,#sanan-resources-launcher:hover{transform:translateY(-3px)}",
    "#sf-launcher:active,#sanan-muslim-archives-launcher:active,#sanan-resources-launcher:active{transform:translateY(0) scale(.97)}",

    /* ---------- back to top ---------- */
    "#sn-top{position:fixed;left:16px;bottom:18px;z-index:65;width:42px;height:42px;border-radius:50%;display:grid;place-items:center;border:1px solid rgba(34,211,238,.45);background:rgba(8,13,23,.8);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);color:#67e8f9;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.5);opacity:0;visibility:hidden;transform:translateY(10px);transition:opacity .25s,transform .25s,visibility .25s,box-shadow .2s}",
    "#sn-top.show{opacity:1;visibility:visible;transform:none}#sn-top:hover{box-shadow:0 8px 28px rgba(0,0,0,.6),0 0 20px rgba(34,211,238,.35)}",
    "#sn-top svg{width:18px;height:18px}",

    /* ---------- respect people who prefer less motion ---------- */
    "@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}#sn-splash .ring,#sn-splash .ring i,header.sticky::after,.card-3d.cursor-pointer.select-none.group,main>*,#sf-launcher,#sanan-muslim-archives-launcher,#sanan-resources-launcher{animation:none!important}}",
    ""
  ].join("\n");

  var st = document.createElement("style"); st.id = "sn-polish-css"; st.textContent = CSS;
  (document.head || document.documentElement).appendChild(st);

  /* ---------- loading screen: shown until the app has drawn its header ---------- */
  var splash = document.createElement("div");
  splash.id = "sn-splash"; splash.setAttribute("role", "status"); splash.setAttribute("aria-label", "Loading SANAN EDU HUB");
  splash.innerHTML = '<div class="ring"><i>🎓</i></div><b>SANAN EDU HUB</b><small>LOADING YOUR ACADEMY</small>';
  (document.body || document.documentElement).appendChild(splash);
  var gone = false;
  function hideSplash() {
    if (gone) return; gone = true;
    splash.classList.add("out"); setTimeout(function () { splash.remove(); }, 700);
  }
  function appReady() { return !!document.querySelector("#root header"); }
  var rootWatch = new MutationObserver(function () { if (appReady()) { rootWatch.disconnect(); setTimeout(hideSplash, 250); } });
  function watch() { var r = document.getElementById("root") || document.body; rootWatch.observe(r, { childList: true, subtree: true }); if (appReady()) hideSplash(); }
  if (document.body) watch(); else document.addEventListener("DOMContentLoaded", watch, { once: true });
  setTimeout(hideSplash, 15000); // never trap anyone behind the loading screen

  function ready() {
    /* Thin neon perimeter with a moving light that travels around the viewport. */
    var edge = document.createElement("div");
    edge.id = "sn-edge-orbit";
    edge.setAttribute("aria-hidden", "true");
    edge.innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false" aria-hidden="true">' +
      '<defs>' +
        '<linearGradient id="sn-edge-spectrum" x1="0%" y1="0%" x2="100%" y2="100%">' +
          '<stop offset="0%" stop-color="#22d3ee"/>' +
          '<stop offset="24%" stop-color="#a78bfa"/>' +
          '<stop offset="49%" stop-color="#ec4899"/>' +
          '<stop offset="72%" stop-color="#f97316"/>' +
          '<stop offset="100%" stop-color="#facc15"/>' +
          '<animateTransform attributeName="gradientTransform" type="rotate" from="0 .5 .5" to="360 .5 .5" dur="15s" repeatCount="indefinite"/>' +
        '</linearGradient>' +
        '<filter id="sn-edge-glow" x="-50%" y="-50%" width="200%" height="200%">' +
          '<feGaussianBlur stdDeviation="1.5" result="softGlow"/>' +
          '<feMerge><feMergeNode in="softGlow"/><feMergeNode in="SourceGraphic"/></feMerge>' +
        '</filter>' +
      '</defs>' +
      '<rect class="sn-edge-trail" x=".25" y=".25" width="99.5" height="99.5" rx=".45" pathLength="400"/>' +
      '<rect class="sn-edge-runner" x=".25" y=".25" width="99.5" height="99.5" rx=".45" pathLength="400"/>' +
      '<rect class="sn-edge-runner second" x=".25" y=".25" width="99.5" height="99.5" rx=".45" pathLength="400"/>' +
    '</svg>';
    var compactEdgeMotion = (window.matchMedia && window.matchMedia("(max-width:640px)").matches) ||
      /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || "") ||
      (navigator.maxTouchPoints > 1 && window.matchMedia && window.matchMedia("(hover: none)").matches);
    var edgeGradientMotion = edge.querySelector("#sn-edge-spectrum animateTransform");
    var edgeRunner = edge.querySelector(".sn-edge-runner");
    var edgeRunnerSecond = edge.querySelector(".sn-edge-runner.second");
    if (compactEdgeMotion) {
      if (edgeGradientMotion) edgeGradientMotion.setAttribute("dur", "8s");
      if (edgeRunner) edgeRunner.style.animation = "snEdgeTravel 4.6s linear infinite";
      if (edgeRunnerSecond) edgeRunnerSecond.style.animation = "snEdgeTravel 6.4s linear infinite reverse";
    }
    document.body.appendChild(edge);
    /* ---------- decorative layers ---------- */
    var aurora = document.createElement("div"); aurora.id = "sn-aurora"; aurora.setAttribute("aria-hidden", "true"); document.body.appendChild(aurora);
    var bar = document.createElement("div"); bar.id = "sn-progress"; bar.setAttribute("aria-hidden", "true"); document.body.appendChild(bar);
    var top = document.createElement("button");
    top.id = "sn-top"; top.type = "button"; top.setAttribute("aria-label", "Back to top"); top.title = "Back to top";
    top.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    top.addEventListener("click", function () { window.scrollTo({ top: 0, behavior: "smooth" }); });
    document.body.appendChild(top);

    /* ---------- scroll progress + back-to-top ---------- */
    var ticking = false;
    function onScroll() {
      ticking = false;
      var h = document.documentElement, max = h.scrollHeight - h.clientHeight, y = window.pageYOffset || h.scrollTop;
      bar.style.transform = "scaleX(" + (max > 8 ? Math.min(1, Math.max(0, y / max)) : 0) + ")";
      top.classList.toggle("show", y > 520);
    }
    window.addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
    window.addEventListener("resize", onScroll); onScroll();

    /* ---------- card spotlight follows the cursor (layered on top of each card's own background) ---------- */
    var raf = 0, lastEvt = null, current = null;
    function leave() { if (current) { current.removeAttribute("data-sn-spot"); current = null; } }
    document.addEventListener("pointerover", function (e) {
      if (e.pointerType === "touch") return;
      var card = e.target && e.target.closest ? e.target.closest(".card-3d.cursor-pointer") : null;
      if (card === current) return;
      leave();
      if (card) {
        card.removeAttribute("data-sn-spot");
        card.style.setProperty("--sn-bg", getComputedStyle(card).backgroundImage || "none");
        card.setAttribute("data-sn-spot", "1"); current = card;
      }
    }, { passive: true });
    document.addEventListener("pointermove", function (e) {
      if (!current || e.pointerType === "touch") return;
      lastEvt = { x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(function () {
        raf = 0; if (!current) return; var r = current.getBoundingClientRect();
        current.style.setProperty("--mx", (lastEvt.x - r.left) + "px"); current.style.setProperty("--my", (lastEvt.y - r.top) + "px");
      });
    }, { passive: true });
    document.addEventListener("pointerleave", leave);
    window.addEventListener("blur", leave);

    /* ---------- "/" jumps to the lecture search ---------- */
    document.addEventListener("keydown", function (e) {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      var t = e.target, tag = t && t.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
      var box = document.querySelector('input[placeholder^="Filter lectures"]');
      if (box) { e.preventDefault(); box.scrollIntoView({ block: "center", behavior: "smooth" }); box.focus({ preventScroll: true }); }
    });

    /* ---------- friendly connection notices ---------- */
    function say(m, kind) { if (window.SANAN && window.SANAN.toast) window.SANAN.toast(m, kind); }
    window.addEventListener("offline", function () { say("You are offline. Some features need an internet connection.", "error"); });
    window.addEventListener("online", function () { say("Back online ✓"); });
  }
  if (document.body) ready(); else document.addEventListener("DOMContentLoaded", ready, { once: true });
})();
