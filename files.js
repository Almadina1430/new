/* SANAN EDU HUB – File Library
 * A separate section where ANY kind of file can be stored and shared: PDF, pictures (PNG/JPG/…),
 * Word / Excel / PowerPoint, text, audio, video, ZIP and everything else.
 *  - Signed-in members: view, preview and download.
 *  - Administrators: upload (drag & drop, many files at once) and delete.
 * Files live in the private "sanan-files" bucket. Run supabase/fix-storage.sql once to configure its bucket and access rules; links are temporary and signed.
 */
(function () {
  "use strict";

  var BUCKET = "sanan-files";
  var PREFIX = "library";
  var MAX_BYTES = 50 * 1024 * 1024; // Supabase free plan limit per file
  var PAGE = 100;

  var EXT = {
    pdf: ["pdf"],
    image: ["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp", "heic", "avif", "tif", "tiff", "ico"],
    doc: ["doc", "docx", "odt", "rtf", "txt", "md", "ppt", "pptx", "odp", "xls", "xlsx", "ods", "csv", "json", "epub"],
    media: ["mp3", "wav", "m4a", "ogg", "oga", "aac", "flac", "mp4", "webm", "mov", "mkv", "avi", "m4v"],
    archive: ["zip", "rar", "7z", "tar", "gz"]
  };
  var CATS = [
    { id: "all", label: "All", icon: "📁" }, { id: "pdf", label: "PDF", icon: "📄" }, { id: "image", label: "Pictures", icon: "🖼️" },
    { id: "doc", label: "Documents", icon: "📝" }, { id: "media", label: "Audio & video", icon: "🎬" },
    { id: "archive", label: "Archives", icon: "🗜️" }, { id: "other", label: "Other", icon: "📎" }
  ];
  function extOf(name) { var m = /\.([A-Za-z0-9]{1,8})$/.exec(name || ""); return m ? m[1].toLowerCase() : ""; }
  function catOf(name) {
    var e = extOf(name);
    for (var k in EXT) if (EXT[k].indexOf(e) >= 0) return k;
    return "other";
  }
  function iconOf(cat) { return CATS.filter(function (c) { return c.id === cat; })[0].icon; }
  function shown(stored) { return String(stored).replace(/^\d{10,}-[a-z0-9]{3,}-/, "").replace(/_/g, " "); }
  function cleanName(name) {
    var n = String(name || "file").replace(/[^A-Za-z0-9._()\- ]+/g, "_").replace(/ +/g, "_").replace(/^[._]+/, "");
    if (n.length > 100) { var e = extOf(n); n = n.slice(0, 90) + (e ? "." + e : ""); }
    return n || "file";
  }
  function size(bytes) {
    if (!bytes) return "";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1048576) return Math.round(bytes / 1024) + " KB";
    return (bytes / 1048576).toFixed(1) + " MB";
  }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function friendly(err) {
    var m = String((err && (err.message || err.error_description)) || err || "Unknown error");
    if (/bucket not found|does not exist/i.test(m)) return "File storage is not set up yet. Run fix-storage.sql in the Supabase SQL Editor once.";
    if (/row-level security|violates|not authorized|unauthorized|403/i.test(m)) return "Only administrators can upload or delete files.";
    if (/mime/i.test(m)) return "This file type is blocked by the storage bucket. Run fix-storage.sql in the Supabase SQL Editor once.";
    if (/maximum allowed size|too large|413|payload/i.test(m)) return "The file is larger than the 50 MB limit of the free Supabase plan.";
    if (/duplicate|already exists/i.test(m)) return "A file with that name was uploaded at the same moment. Try again.";
    return m;
  }

  var CSS = [
    "#sf-launcher{position:fixed;right:16px;z-index:70;border:1px solid rgba(167,139,250,.6);border-radius:999px;padding:11px 15px;background:linear-gradient(110deg,#312e81,#0f172a);color:#e0e7ff;font:800 12px 'Plus Jakarta Sans',system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 28px #0008;transition:all .2s}",
    "#sf-launcher:hover{border-color:#c4b5fd;box-shadow:0 8px 30px #0009,0 0 24px #818cf855}",
    "#sf-overlay{position:fixed;inset:0;z-index:130;background:#000c;backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:14px;font-family:'Plus Jakarta Sans',system-ui,sans-serif}",
    "#sf-panel{width:100%;max-width:900px;max-height:92vh;overflow:auto;border:1px solid #4338ca;border-radius:18px;background:#080d17;color:#e2e8f0;box-shadow:0 20px 80px #000b}",
    "#sf-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:15px 18px;background:#080d17;border-bottom:1px solid #312e81}",
    "#sf-head h2{margin:0;font-size:16px;font-weight:800;color:#c7d2fe}#sf-head small{display:block;font-size:11px;font-weight:500;color:#94a3b8;margin-top:2px}",
    "#sf-close{border:0;background:none;color:#94a3b8;font-size:25px;cursor:pointer;line-height:1}",
    "#sf-body{padding:16px 18px 20px}",
    ".sf-drop{padding:16px;border:2px dashed #4338ca;border-radius:14px;background:#0b1226;margin-bottom:14px;text-align:center;transition:all .15s}",
    ".sf-drop.over{border-color:#a5b4fc;background:#141b3a}",
    ".sf-drop b{display:block;font-size:13px;color:#c7d2fe;margin-bottom:4px}.sf-drop p{margin:0 0 10px;font-size:11px;color:#94a3b8;line-height:1.6}",
    ".sf-btn{border:1px solid #4338ca;border-radius:9px;padding:8px 12px;background:#1e1b4b;color:#c7d2fe;font:700 12px 'Plus Jakarta Sans',system-ui,sans-serif;cursor:pointer}",
    ".sf-btn:hover{border-color:#a5b4fc}.sf-btn:disabled{opacity:.5;cursor:wait}.sf-btn.del{border-color:#7f1d1d;background:#351014;color:#fecaca}",
    ".sf-queue{margin-top:10px;text-align:left}",
    ".sf-q{display:flex;gap:8px;align-items:center;font-size:11px;padding:5px 8px;border-radius:8px;background:#0a0f1d;margin-top:5px;color:#cbd5e1}",
    ".sf-q span:first-child{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sf-q .ok{color:#6ee7b7}.sf-q .bad{color:#fca5a5}",
    ".sf-tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px}",
    ".sf-search{flex:1;min-width:170px;padding:9px 11px;border-radius:9px;border:1px solid #334155;background:#060910;color:#e2e8f0;font-size:12px}",
    ".sf-chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px}",
    ".sf-chip{border:1px solid #1e293b;border-radius:999px;padding:5px 11px;background:#0b1220;color:#94a3b8;font:700 11px 'Plus Jakarta Sans',system-ui,sans-serif;cursor:pointer}",
    ".sf-chip.on{border-color:#818cf8;background:#1e1b4b;color:#e0e7ff}",
    ".sf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px}",
    ".sf-card{min-width:0;padding:11px;border:1px solid #1e293b;border-radius:13px;background:#0b1220;display:flex;flex-direction:column}",
    ".sf-prev{height:96px;border-radius:9px;background:#10162b;display:grid;place-items:center;font-size:34px;margin-bottom:9px;overflow:hidden}",
    ".sf-prev img{width:100%;height:100%;object-fit:cover}",
    ".sf-name{font-size:12px;font-weight:700;line-height:1.45;overflow-wrap:anywhere;color:#e2e8f0}",
    ".sf-meta{margin:4px 0 9px;font-size:10px;color:#94a3b8}",
    ".sf-act{display:flex;gap:6px;flex-wrap:wrap;margin-top:auto}",
    ".sf-empty{padding:26px;border:1px dashed #334155;border-radius:12px;color:#94a3b8;text-align:center;font-size:12px;line-height:1.7}",
    "@media(max-width:520px){#sf-launcher{right:10px;padding:9px 11px;font-size:11px}.sf-grid{grid-template-columns:1fr 1fr}}"
  ].join("\n");

  function start() {
    if (!document.body) { document.addEventListener("DOMContentLoaded", start, { once: true }); return; }
    var S = window.SANAN;
    if (!S || document.getElementById("sf-launcher")) return;

    var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);

    var launcher = el("button", "", "📁 File Library");
    launcher.id = "sf-launcher"; launcher.type = "button"; launcher.title = "PDFs, pictures, documents and any other files";
    // Stack above whatever other floating buttons exist (they load after this file, so measure and re-measure)
    var placing = false;
    function place() {
      placing = false;
      var top = window.innerHeight - 76;
      Array.prototype.forEach.call(document.querySelectorAll("body > [id*='launcher']"), function (n) {
        if (n === launcher || getComputedStyle(n).position !== "fixed" || n.hidden) return;
        var r = n.getBoundingClientRect();
        if (r.width && r.right > window.innerWidth - 260) top = Math.min(top, r.top);
      });
      launcher.style.bottom = Math.max(16, window.innerHeight - top + 10) + "px";
    }
    function schedule() { if (!placing) { placing = true; requestAnimationFrame(place); } }
    place(); window.addEventListener("resize", schedule);
    new MutationObserver(schedule).observe(document.body, { childList: true });
    setTimeout(place, 800); setTimeout(place, 2500);
    launcher.addEventListener("click", function () { openLibrary(false); });
    document.body.appendChild(launcher);
    S.openFileLibrary = function () { openLibrary(false); };

    function openLibrary() {
      if (document.getElementById("sf-overlay")) return;
      var overlay = el("div"); overlay.id = "sf-overlay"; overlay.setAttribute("role", "dialog"); overlay.setAttribute("aria-modal", "true"); overlay.setAttribute("aria-label", "File Library");
      var panel = el("div"); panel.id = "sf-panel";
      var head = el("div"); head.id = "sf-head";
      var title = el("h2", "", "📁 File Library"); var sub = el("small", "", "PDF, pictures, documents, audio, video, ZIP… any file");
      title.appendChild(sub);
      var close = el("button", "", "×"); close.id = "sf-close"; close.type = "button"; close.setAttribute("aria-label", "Close");
      function shut() { overlay.remove(); document.removeEventListener("keydown", onKey); }
      function onKey(e) { if (e.key === "Escape") shut(); }
      close.addEventListener("click", shut); document.addEventListener("keydown", onKey);
      head.appendChild(title); head.appendChild(close);
      var body = el("div"); body.id = "sf-body";
      panel.appendChild(head); panel.appendChild(body); overlay.appendChild(panel);
      overlay.addEventListener("mousedown", function (e) { if (e.target === overlay) shut(); });
      document.body.appendChild(overlay);

      if (!S.sb) { body.appendChild(el("div", "sf-empty", "The secure storage connection is not ready. Refresh the page and try again.")); return; }
      if (!S.user) { body.appendChild(el("div", "sf-empty", "Please sign in to open the File Library. Use the Sign in button at the top of the page.")); return; }

      var items = [], offset = 0, loading = false, cat = "all", urls = {};
      var list = el("div", "sf-grid"), chips = el("div", "sf-chips");
      var search = el("input", "sf-search"); search.type = "search"; search.placeholder = "Search files by name…";
      var refresh = el("button", "sf-btn", "↻ Refresh"); refresh.type = "button";
      var more = el("button", "sf-btn", "Load more"); more.type = "button"; more.hidden = true; more.style.marginTop = "12px";

      /* ---------- upload (administrators) ---------- */
      if (S.isAdmin) {
        var drop = el("div", "sf-drop");
        drop.appendChild(el("b", "", "⬆ Upload files"));
        drop.appendChild(el("p", "", "Drag files here or choose them. Any type is accepted (PDF, PNG, JPG, Word, Excel, PowerPoint, text, audio, video, ZIP…). Up to 50 MB each."));
        var input = el("input"); input.type = "file"; input.multiple = true; input.hidden = true;
        var choose = el("button", "sf-btn", "Choose files"); choose.type = "button";
        choose.addEventListener("click", function () { input.click(); });
        var queue = el("div", "sf-queue");
        drop.appendChild(choose); drop.appendChild(input); drop.appendChild(queue);
        ["dragenter", "dragover"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
        ["dragleave", "drop"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
        drop.addEventListener("drop", function (e) { if (e.dataTransfer && e.dataTransfer.files.length) upload(Array.prototype.slice.call(e.dataTransfer.files)); });
        input.addEventListener("change", function () { upload(Array.prototype.slice.call(input.files || [])); input.value = ""; });
        body.appendChild(drop);

        var uploading = false;
        var upload = async function (files) {
          if (!files.length || uploading) return;
          uploading = true; choose.disabled = true; var ok = 0;
          for (var i = 0; i < files.length; i++) {
            var f = files[i], row = el("div", "sf-q"), label = el("span", "", f.name + "  (" + size(f.size) + ")"), state = el("span", "", "Uploading…");
            row.appendChild(label); row.appendChild(state); queue.appendChild(row);
            if (f.size > MAX_BYTES) { state.className = "bad"; state.textContent = "Too large (max 50 MB)"; continue; }
            if (!f.size) { state.className = "bad"; state.textContent = "Empty file"; continue; }
            try {
              var path = PREFIX + "/" + Date.now() + "-" + Math.random().toString(36).slice(2, 7) + "-" + cleanName(f.name);
              var r = await S.sb.storage.from(BUCKET).upload(path, f, { contentType: f.type || "application/octet-stream", cacheControl: "3600", upsert: false });
              if (r.error) throw r.error;
              ok++; state.className = "ok"; state.textContent = "✓ Uploaded";
            } catch (err) { state.className = "bad"; state.textContent = friendly(err); }
          }
          uploading = false; choose.disabled = false;
          if (ok) { if (S.toast) S.toast(ok + " file" + (ok === 1 ? "" : "s") + " added to the File Library ✓"); load(true); }
        };
      }

      /* ---------- browse ---------- */
      var tools = el("div", "sf-tools"); tools.appendChild(search); tools.appendChild(refresh);
      body.appendChild(tools); body.appendChild(chips); body.appendChild(list); body.appendChild(more);

      function counts() { var c = { all: items.length }; items.forEach(function (it) { c[it.cat] = (c[it.cat] || 0) + 1; }); return c; }
      function drawChips() {
        chips.innerHTML = ""; var c = counts();
        CATS.forEach(function (k) {
          if (k.id !== "all" && !c[k.id]) return;
          var b = el("button", "sf-chip" + (cat === k.id ? " on" : ""), k.icon + " " + k.label + " (" + (c[k.id] || 0) + ")"); b.type = "button";
          b.addEventListener("click", function () { cat = k.id; paint(); }); chips.appendChild(b);
        });
      }
      async function openFile(it, download, btn) {
        var old = btn.textContent; btn.disabled = true; btn.textContent = "…";
        try {
          var r = await S.sb.storage.from(BUCKET).createSignedUrl(PREFIX + "/" + it.name, 3600, download ? { download: shown(it.name) } : undefined);
          if (r.error || !r.data) throw r.error || new Error("Could not create a link for this file.");
          if (download) { var a = document.createElement("a"); a.href = r.data.signedUrl; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove(); }
          else window.open(r.data.signedUrl, "_blank", "noopener");
        } catch (e) { alert(friendly(e)); }
        btn.disabled = false; btn.textContent = old;
      }
      function paint() {
        drawChips(); list.innerHTML = "";
        var q = search.value.trim().toLowerCase();
        var shownItems = items.filter(function (it) { return (cat === "all" || it.cat === cat) && (!q || shown(it.name).toLowerCase().indexOf(q) >= 0); });
        if (!shownItems.length) { list.className = ""; list.appendChild(el("div", "sf-empty", items.length ? "No files match your search." : (S.isAdmin ? "The library is empty. Upload your first file above." : "No files have been added yet. Check back soon."))); return; }
        list.className = "sf-grid";
        shownItems.forEach(function (it) {
          var card = el("div", "sf-card"), prev = el("div", "sf-prev");
          if (it.cat === "image" && urls[it.name]) { var img = el("img"); img.alt = ""; img.loading = "lazy"; img.src = urls[it.name]; prev.appendChild(img); }
          else prev.textContent = iconOf(it.cat);
          card.appendChild(prev); card.appendChild(el("div", "sf-name", shown(it.name)));
          var bytes = it.metadata && (it.metadata.size || it.metadata.contentLength);
          card.appendChild(el("div", "sf-meta", [extOf(it.name).toUpperCase() || "FILE", size(Number(bytes) || 0), it.created_at ? new Date(it.created_at).toLocaleDateString() : ""].filter(Boolean).join(" · ")));
          var act = el("div", "sf-act");
          var open = el("button", "sf-btn", it.cat === "other" || it.cat === "archive" ? "Open" : "View"); open.type = "button";
          open.addEventListener("click", function () { openFile(it, false, open); });
          var dl = el("button", "sf-btn", "⬇ Download"); dl.type = "button";
          dl.addEventListener("click", function () { openFile(it, true, dl); });
          act.appendChild(open); act.appendChild(dl);
          if (S.isAdmin) {
            var del = el("button", "sf-btn del", "Delete"); del.type = "button";
            del.addEventListener("click", async function () {
              if (!window.confirm("Delete “" + shown(it.name) + "”? This cannot be undone.")) return;
              del.disabled = true;
              var r = await S.sb.storage.from(BUCKET).remove([PREFIX + "/" + it.name]);
              if (r.error) { del.disabled = false; alert(friendly(r.error)); return; }
              items = items.filter(function (x) { return x !== it; }); paint();
            });
            act.appendChild(del);
          }
          card.appendChild(act); list.appendChild(card);
        });
      }
      async function previews() { // small signed links so pictures show a real preview
        var need = items.filter(function (it) { return it.cat === "image" && !urls[it.name]; }).slice(0, 40);
        if (!need.length) return;
        try {
          var r = await S.sb.storage.from(BUCKET).createSignedUrls(need.map(function (it) { return PREFIX + "/" + it.name; }), 3600);
          if (r.error || !r.data) return;
          r.data.forEach(function (d, i) { if (d && d.signedUrl) urls[need[i].name] = d.signedUrl; });
          paint();
        } catch (_) {}
      }
      async function load(reset) {
        if (loading) return; loading = true; refresh.disabled = more.disabled = true;
        if (reset) { offset = 0; items = []; list.className = ""; list.innerHTML = ""; list.appendChild(el("div", "sf-empty", "Loading files…")); }
        try {
          var r = await S.sb.storage.from(BUCKET).list(PREFIX, { limit: PAGE, offset: offset, sortBy: { column: "created_at", order: "desc" } });
          if (r.error) throw r.error;
          var got = (r.data || []).filter(function (x) { return x.name && x.name !== ".emptyFolderPlaceholder"; }).map(function (x) { x.cat = catOf(x.name); return x; });
          items = items.concat(got); offset += got.length; more.hidden = got.length < PAGE; paint(); previews();
        } catch (e) {
          list.className = ""; list.innerHTML = ""; list.appendChild(el("div", "sf-empty", "Could not load files. " + friendly(e)));
        }
        loading = false; refresh.disabled = more.disabled = false;
      }
      search.addEventListener("input", paint);
      refresh.addEventListener("click", function () { load(true); });
      more.addEventListener("click", function () { load(false); });
      load(true);
    }
  }

  if (window.SANAN && window.SANAN.ready) window.SANAN.ready.then(start).catch(function (e) { console.error("[SANAN files]", e); });
  else document.addEventListener("DOMContentLoaded", start);
})();
