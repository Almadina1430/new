(function () {
  "use strict";
  var KEY = "sanan-visual-theme";
  var enabled = false;
  try { enabled = localStorage.getItem(KEY) === "liquid-glass"; } catch (_) {}
  var style = document.createElement("style");
  style.id = "sanan-liquid-glass-styles";
  style.textContent = String.raw\`
    html[data-sanan-theme="liquid-glass"] { color-scheme: light; }
    html[data-sanan-theme="liquid-glass"] body {
      color: #252321 !important;
      background: #b9aa9b !important;
      background-image:
        radial-gradient(ellipse at 12% 8%, rgba(255,245,226,.88), transparent 38%),
        radial-gradient(ellipse at 82% 18%, rgba(132,91,61,.34), transparent 34%),
        radial-gradient(ellipse at 78% 88%, rgba(245,226,205,.72), transparent 42%),
        linear-gradient(135deg,#c9b8a7,#968779 55%,#d8c8b7) !important;
      background-attachment: fixed !important;
    }
    html[data-sanan-theme="liquid-glass"] #root > .min-h-screen,
    html[data-sanan-theme="liquid-glass"] #root > div {
      background: transparent !important;
      background-image: none !important;
      color: #282522 !important;
    }
    html[data-sanan-theme="liquid-glass"] #root header,
    html[data-sanan-theme="liquid-glass"] #root footer,
    html[data-sanan-theme="liquid-glass"] #root main .card-3d,
    html[data-sanan-theme="liquid-glass"] #root main section,
    html[data-sanan-theme="liquid-glass"] #root main [class*="rounded-"],
    html[data-sanan-theme="liquid-glass"] #root [role="dialog"],
    html[data-sanan-theme="liquid-glass"] #root [role="menu"],
    html[data-sanan-theme="liquid-glass"] #root [class*="modal"],
    html[data-sanan-theme="liquid-glass"] #root [class*="popover"] {
      background-color: rgba(255,249,241,.48) !important;
      background-image: linear-gradient(145deg,rgba(255,255,255,.48),rgba(242,231,218,.24)) !important;
      border-color: rgba(255,255,255,.62) !important;
      box-shadow: 0 12px 34px rgba(65,45,29,.13), inset 0 1px 0 rgba(255,255,255,.72) !important;
      -webkit-backdrop-filter: blur(22px) saturate(155%) !important;
      backdrop-filter: blur(22px) saturate(155%) !important;
      color: #292521 !important;
    }
    html[data-sanan-theme="liquid-glass"] #root header {
      background: rgba(245,235,224,.54) !important;
      border-bottom: 1px solid rgba(255,255,255,.68) !important;
    }
    html[data-sanan-theme="liquid-glass"] #root main .card-3d:hover {
      transform: translateY(-4px) !important;
      box-shadow: 0 20px 42px rgba(65,45,29,.2), inset 0 1px 0 rgba(255,255,255,.8) !important;
    }
    html[data-sanan-theme="liquid-glass"] #root main [class*="bg-[#"],
    html[data-sanan-theme="liquid-glass"] #root main [class*="bg-slate-"],
    html[data-sanan-theme="liquid-glass"] #root main [class*="bg-gray-"],
    html[data-sanan-theme="liquid-glass"] #root main [class*="bg-black"] {
      background: rgba(255,250,244,.43) !important;
    }
    html[data-sanan-theme="liquid-glass"] #root [class*="text-white"],
    html[data-sanan-theme="liquid-glass"] #root [class*="text-slate-100"],
    html[data-sanan-theme="liquid-glass"] #root [class*="text-slate-200"],
    html[data-sanan-theme="liquid-glass"] #root [class*="text-slate-300"],
    html[data-sanan-theme="liquid-glass"] #root [class*="text-slate-400"],
    html[data-sanan-theme="liquid-glass"] #root [class*="text-gray-"] {
      color: #302a25 !important;
    }
    html[data-sanan-theme="liquid-glass"] #root [class*="border-slate-"],
    html[data-sanan-theme="liquid-glass"] #root [class*="border-gray-"] {
      border-color: rgba(255,255,255,.58) !important;
    }
    html[data-sanan-theme="liquid-glass"] #root input,
    html[data-sanan-theme="liquid-glass"] #root textarea,
    html[data-sanan-theme="liquid-glass"] #root select {
      color: #292521 !important;
      background: rgba(255,255,255,.54) !important;
      border-color: rgba(120,99,80,.25) !important;
      -webkit-backdrop-filter: blur(12px);
      backdrop-filter: blur(12px);
    }
    html[data-sanan-theme="liquid-glass"] #root input::placeholder,
    html[data-sanan-theme="liquid-glass"] #root textarea::placeholder { color: #74685d !important; }
    html[data-sanan-theme="liquid-glass"] #root button:not([class*="bg-gradient"]):not([class*="bg-cyan"]):not([class*="bg-emerald"]):not([class*="bg-purple"]) {
      border-color: rgba(255,255,255,.52);
    }
    html[data-sanan-theme="liquid-glass"] #root table thead,
    html[data-sanan-theme="liquid-glass"] #root th {
      background: rgba(255,255,255,.46) !important;
      color: #302a25 !important;
    }
    html[data-sanan-theme="liquid-glass"] #root tr { border-color: rgba(120,99,80,.18) !important; }
    html[data-sanan-theme="liquid-glass"] #sn-aurora { opacity: .38; mix-blend-mode: soft-light; }
    html[data-sanan-theme="liquid-glass"] #sn-edge-orbit .sn-edge-trail { stroke: rgba(255,255,255,.28); }
    #sanan-theme-toggle {
      position: fixed; right: 18px; bottom: 18px; z-index: 2147482500;
      display: inline-flex; align-items: center; gap: 9px;
      min-height: 46px; padding: 0 17px; border-radius: 999px;
      border: 1px solid rgba(255,255,255,.28);
      background: rgba(12,18,29,.88); color: #eafaff;
      box-shadow: 0 8px 28px rgba(0,0,0,.28), inset 0 1px 0 rgba(255,255,255,.15);
      -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px);
      font: 700 12px/1.2 system-ui,sans-serif; letter-spacing: .01em;
      cursor: pointer; transition: transform .2s, box-shadow .2s, background .2s;
    }
    #sanan-theme-toggle:hover { transform: translateY(-3px); box-shadow: 0 12px 34px rgba(0,0,0,.32),0 0 20px rgba(103,232,249,.16); }
    #sanan-theme-toggle .theme-icon { font-size: 17px; line-height: 1; }
    html[data-sanan-theme="liquid-glass"] #sanan-theme-toggle {
      color: #302820; background: rgba(255,248,238,.72);
      border-color: rgba(255,255,255,.82);
      box-shadow: 0 8px 26px rgba(75,53,35,.18), inset 0 1px 0 #fff;
    }
    @media(max-width:640px) {
      #sanan-theme-toggle { right: 12px; bottom: 12px; min-height: 43px; padding: 0 14px; }
    }
    @media(prefers-reduced-motion:reduce) { #sanan-theme-toggle { transition:none; } }
  \`;
  document.head.appendChild(style);
  function apply() {
    if (enabled) document.documentElement.setAttribute("data-sanan-theme", "liquid-glass");
    else document.documentElement.removeAttribute("data-sanan-theme");
    var btn = document.getElementById("sanan-theme-toggle");
    if (btn) {
      btn.innerHTML = enabled
        ? '<span class="theme-icon" aria-hidden="true">◐</span><span>Use Original Look</span>'
        : '<span class="theme-icon" aria-hidden="true">◈</span><span>Change to Liquid Glass</span>';
      btn.setAttribute("aria-pressed", enabled ? "true" : "false");
      btn.setAttribute("aria-label", enabled ? "Switch to the original website appearance" : "Change the website appearance to Liquid Glass");
    }
  }
  function mount() {
    if (document.getElementById("sanan-theme-toggle")) return;
    var btn = document.createElement("button");
    btn.id = "sanan-theme-toggle";
    btn.type = "button";
    btn.addEventListener("click", function () {
      enabled = !enabled;
      try { localStorage.setItem(KEY, enabled ? "liquid-glass" : "original"); } catch (_) {}
      apply();
    });
    document.body.appendChild(btn);
    apply();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
  else mount();
  new MutationObserver(function () { if (!document.getElementById("sanan-theme-toggle")) mount(); })
    .observe(document.documentElement, { childList: true, subtree: true });
  apply();
})();