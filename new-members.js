/* SANAN EDU HUB: 14-day community welcome panel.
 * Shows recent member names and public profile photos to signed-in users.
 * The safe, limited data comes from the sanan_recent_new_members RPC.
 */
(function () {
  "use strict";

  var PANEL_ID = "sanan-new-members-welcome";
  var REFRESH_MS = 120000;
  var cachedMembers = [];
  var lastSignature = "";
  var refreshTimer = null;
  var observer = null;
  var busy = false;
  var panel = null;

  var css = [
    ".snm-wrap{width:min(80rem,100%);margin:12px auto 4px;padding:0 1rem;position:relative;z-index:12;font-family:'Plus Jakarta Sans',system-ui,sans-serif}",
    ".snm-panel{position:relative;display:grid;grid-template-columns:minmax(215px,.72fr) minmax(0,1.8fr);align-items:center;gap:18px;overflow:hidden;padding:15px 17px;border:1px solid rgba(103,232,249,.2);border-radius:18px;background:radial-gradient(ellipse at 3% 0%,rgba(34,211,238,.11),transparent 42%),radial-gradient(ellipse at 100% 100%,rgba(167,139,250,.1),transparent 38%),linear-gradient(125deg,#0c1524 0%,#0a101b 55%,#101326 100%);box-shadow:0 12px 34px rgba(0,0,0,.2),inset 0 1px rgba(255,255,255,.035)}",
    ".snm-panel:before{content:'';position:absolute;left:0;top:14px;bottom:14px;width:3px;border-radius:0 4px 4px 0;background:linear-gradient(180deg,#67e8f9,#a78bfa,#34d399)}",
    ".snm-intro{min-width:0;padding-left:5px}",
    ".snm-kicker{display:flex;align-items:center;gap:7px;margin:0 0 5px;color:#67e8f9;font:700 9px 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.16em;text-transform:uppercase}",
    ".snm-kicker:before{content:'✦';font-size:12px;color:#f5c76a}",
    ".snm-title{margin:0;color:#f1f5f9;font-size:clamp(15px,1.5vw,19px);font-weight:800;line-height:1.25;letter-spacing:-.025em}",
    ".snm-subtitle{margin:5px 0 0;color:#9aaabd;font-size:11px;line-height:1.5}",
    ".snm-window{display:inline-flex;align-items:center;gap:5px;margin-top:9px;padding:4px 8px;border:1px solid rgba(103,232,249,.18);border-radius:999px;background:rgba(8,47,73,.26);color:#a5f3fc;font:700 8px 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.08em}",
    ".snm-window:before{content:'';width:5px;height:5px;border-radius:50%;background:#34d399;box-shadow:0 0 8px rgba(52,211,153,.7)}",
    ".snm-people{display:flex;gap:9px;min-width:0;overflow-x:auto;padding:2px 2px 7px;scrollbar-width:thin;scrollbar-color:rgba(103,232,249,.35) transparent}",
    ".snm-person{flex:0 0 184px;min-width:0;display:flex;align-items:center;gap:10px;padding:9px 10px;border:1px solid rgba(148,163,184,.15);border-radius:13px;background:linear-gradient(145deg,rgba(15,29,46,.92),rgba(9,16,28,.9));transition:border-color .18s,transform .18s,background .18s}",
    ".snm-person:hover{border-color:rgba(103,232,249,.38);background:linear-gradient(145deg,rgba(14,42,58,.95),rgba(12,18,34,.95));transform:translateY(-2px)}",
    ".snm-avatar{position:relative;flex:0 0 43px;width:43px;height:43px;display:grid;place-items:center;overflow:hidden;border:1px solid rgba(103,232,249,.38);border-radius:50%;background:linear-gradient(135deg,rgba(34,211,238,.22),rgba(167,139,250,.24));color:#e0f2fe;font-size:14px;font-weight:800;box-shadow:0 0 15px rgba(34,211,238,.1)}",
    ".snm-avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:50%}",
    ".snm-person-copy{min-width:0;flex:1}",
    ".snm-name{display:block;overflow:hidden;color:#f1f5f9;font-size:12px;font-weight:800;text-overflow:ellipsis;white-space:nowrap}",
    ".snm-greeting{display:block;margin-top:3px;color:#6ee7b7;font-size:9px;font-weight:700;letter-spacing:.02em}",
    ".snm-date{display:block;margin-top:3px;color:#8493a8;font:9px 'JetBrains Mono',ui-monospace,monospace}",
    ".snm-empty{padding:8px 2px;color:#94a3b8;font-size:11px}",
    "@media(max-width:760px){.snm-panel{grid-template-columns:1fr;gap:11px;padding:13px 14px}.snm-intro{display:grid;grid-template-columns:1fr auto;column-gap:8px;align-items:start}.snm-kicker,.snm-title,.snm-subtitle{grid-column:1}.snm-window{grid-column:2;grid-row:1/4;align-self:center;margin-top:0}.snm-people{margin-left:1px}}",
    "@media(max-width:460px){.snm-wrap{margin-top:9px;padding:0 .7rem}.snm-panel{border-radius:14px}.snm-person{flex-basis:169px}.snm-window{font-size:7px;padding:4px 6px}}",
    "@media(prefers-reduced-motion:reduce){.snm-person{transition:none}.snm-person:hover{transform:none}}"
  ].join("\n");

  function addStyle() {
    if (document.getElementById("sanan-new-members-style")) return;
    var style = document.createElement("style");
    style.id = "sanan-new-members-style";
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }

  function findHeader() {
    return document.querySelector("#root header") || document.querySelector("header");
  }

  function initials(name) {
    return String(name || "New Member").trim().split(/\s+/).slice(0, 2)
      .map(function (part) { return part.charAt(0); }).join("").toUpperCase() || "NM";
  }

  function joinedText(value) {
    var time = Date.parse(value || "");
    if (!isFinite(time)) return "Recently joined";
    var days = Math.max(0, Math.floor((Date.now() - time) / 86400000));
    return days === 0 ? "Joined today" : "Joined " + days + " day" + (days === 1 ? "" : "s") + " ago";
  }

  function makeMemberCard(member) {
    var name = String(member.full_name || "New Member").trim() || "New Member";
    var avatar = document.createElement("div");
    avatar.className = "snm-avatar";
    avatar.textContent = initials(name);

    if (member.avatar_url) {
      var image = document.createElement("img");
      image.src = member.avatar_url;
      image.alt = name + " profile photo";
      image.loading = "lazy";
      image.referrerPolicy = "no-referrer";
      image.onerror = function () { image.remove(); };
      avatar.appendChild(image);
    }

    var copy = document.createElement("div");
    copy.className = "snm-person-copy";
    var label = document.createElement("span");
    label.className = "snm-name";
    label.textContent = name;
    var greeting = document.createElement("span");
    greeting.className = "snm-greeting";
    greeting.textContent = "Welcome to our community";
    var date = document.createElement("span");
    date.className = "snm-date";
    date.textContent = joinedText(member.created_at);
    copy.appendChild(label);
    copy.appendChild(greeting);
    copy.appendChild(date);

    var item = document.createElement("div");
    item.className = "snm-person";
    item.setAttribute("role", "listitem");
    item.appendChild(avatar);
    item.appendChild(copy);
    return item;
  }

  function render(members) {
    var header = findHeader();
    if (!header || !header.parentNode) return;

    if (!members.length) {
      if (panel) panel.remove();
      panel = null;
      lastSignature = "";
      return;
    }

    var signature = members.map(function (m) {
      return [m.id, m.full_name, m.avatar_url, m.created_at].join("~");
    }).join("|");

    if (!panel || !panel.isConnected) {
      panel = document.createElement("div");
      panel.id = PANEL_ID;
      panel.className = "snm-wrap";
      panel.setAttribute("role", "region");
      panel.setAttribute("aria-label", "Welcome our newest members");
    }

    if (panel.previousElementSibling !== header || panel.parentNode !== header.parentNode) {
      header.parentNode.insertBefore(panel, header.nextSibling);
    }

    if (signature === lastSignature && panel.firstChild) return;
    lastSignature = signature;
    panel.innerHTML = "";

    var section = document.createElement("section");
    section.className = "snm-panel";

    var intro = document.createElement("div");
    intro.className = "snm-intro";

    var kicker = document.createElement("div");
    kicker.className = "snm-kicker";
    kicker.textContent = "SANAN EDU HUB COMMUNITY";

    var title = document.createElement("h2");
    title.className = "snm-title";
    title.textContent = members.length === 1 ? "Welcome our newest member" : "Welcome our newest members";

    var subtitle = document.createElement("p");
    subtitle.className = "snm-subtitle";
    subtitle.textContent = "Everyone, please say hello to the learners who recently joined us.";

    var windowTag = document.createElement("span");
    windowTag.className = "snm-window";
    windowTag.textContent = "14-DAY WELCOME";

    intro.appendChild(kicker);
    intro.appendChild(title);
    intro.appendChild(subtitle);
    intro.appendChild(windowTag);

    var people = document.createElement("div");
    people.className = "snm-people";
    people.setAttribute("role", "list");
    people.setAttribute("aria-label", "New members");

    members.forEach(function (member) {
      people.appendChild(makeMemberCard(member));
    });

    section.appendChild(intro);
    section.appendChild(people);
    panel.appendChild(section);
  }

  async function refresh() {
    var api = window.SANAN;
    if (busy || !api || !api.sb || !api.user) return;
    busy = true;
    try {
      var result = await api.sb.rpc("sanan_recent_new_members");
      if (result.error) {
        console.warn("[SANAN] New member welcome panel could not load.", result.error.message);
        return;
      }
      cachedMembers = Array.isArray(result.data) ? result.data : [];
      render(cachedMembers);
    } catch (error) {
      console.warn("[SANAN] New member welcome panel failed.", error);
    } finally {
      busy = false;
    }
  }

  function start() {
    addStyle();
    var api = window.SANAN;
    if (!api || !api.sb || !api.user) return;
    refresh();
    if (!refreshTimer) refreshTimer = setInterval(function () {
      if (document.visibilityState === "visible") refresh();
    }, REFRESH_MS);

    if (!observer && document.body) {
      observer = new MutationObserver(function () {
        if (cachedMembers.length && (!panel || !panel.isConnected || panel.previousElementSibling !== findHeader())) {
          render(cachedMembers);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  function waitForSanan() {
    var api = window.SANAN;
    if (api && api.ready && typeof api.ready.then === "function") {
      api.ready.then(start).catch(function (error) {
        console.warn("[SANAN] New member welcome panel startup skipped.", error);
      });
    } else {
      setTimeout(waitForSanan, 250);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", waitForSanan, { once: true });
  } else {
    waitForSanan();
  }
})();