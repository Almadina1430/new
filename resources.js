/* SANAN EDU HUB learning resources
 * Members can view PDFs and images. Administrators can upload and delete them.
 * Files use the existing private sanan-media bucket and its existing RLS policies.
 */
(function () {
  "use strict";

  function start() {
    if (!document.body) {
      document.addEventListener("DOMContentLoaded", start, { once: true });
      return;
    }
    var S = window.SANAN;
    if (!S || document.getElementById("sanan-resources-launcher")) return;

    var BUCKET = "sanan-media";
    var PREFIX = "resources";
    var MAX_BYTES = 50 * 1024 * 1024;
    var PAGE_SIZE = 100;

    var style = document.createElement("style");
    style.textContent = [
      "#sanan-resources-launcher{position:fixed;right:16px;bottom:84px;z-index:70;border:1px solid rgba(34,211,238,.55);border-radius:999px;padding:12px 16px;background:linear-gradient(110deg,#083344,#0f172a);color:#a5f3fc;font:700 12px 'Plus Jakarta Sans',system-ui,sans-serif;box-shadow:0 8px 28px #0008,0 0 18px #06b6d433;cursor:pointer}",
      "#sanan-resources-launcher:hover{border-color:#67e8f9;box-shadow:0 8px 30px #0009,0 0 24px #06b6d455}",
      "#sanan-resources-upload-launcher{position:fixed;right:16px;bottom:140px;z-index:70;border:1px solid rgba(52,211,153,.6);border-radius:999px;padding:11px 15px;background:linear-gradient(110deg,#064e3b,#0f172a);color:#a7f3d0;font:700 12px 'Plus Jakarta Sans',system-ui,sans-serif;box-shadow:0 8px 28px #0008,0 0 18px #10b98133;cursor:pointer}",
      "#sanan-resources-upload-launcher:hover{border-color:#6ee7b7;box-shadow:0 8px 30px #0009,0 0 24px #10b98155}",
      "#sanan-resources-overlay{position:fixed;inset:0;z-index:120;background:#000c;backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:14px;font-family:'Plus Jakarta Sans',system-ui,sans-serif}",
      "#sanan-resources-panel{width:100%;max-width:820px;max-height:92vh;overflow:auto;border:1px solid #155e75;border-radius:18px;background:#080d17;color:#e2e8f0;box-shadow:0 20px 80px #000b}",
      "#sanan-resources-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:15px 18px;background:#080d17;border-bottom:1px solid #164e63}",
      "#sanan-resources-head h2{margin:0;font-size:16px;font-weight:800;color:#a5f3fc}",
      "#sanan-resources-close{border:0;background:none;color:#94a3b8;font-size:25px;cursor:pointer;line-height:1}",
      "#sanan-resources-body{padding:16px 18px 20px}",
      ".sr-note{font-size:12px;line-height:1.6;color:#94a3b8;margin:0 0 14px}",
      ".sr-upload{padding:14px;border:1px dashed #155e75;border-radius:12px;background:#0b1725;margin-bottom:16px}",
      ".sr-upload label{display:block;font-size:11px;color:#67e8f9;font-weight:700;margin-bottom:8px}",
      ".sr-upload input[type=file]{display:block;width:100%;color:#cbd5e1;font-size:12px;margin-bottom:10px}",
      ".sr-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px}",
      ".sr-btn{border:1px solid #155e75;border-radius:9px;padding:8px 11px;background:#0c2638;color:#a5f3fc;font-size:12px;font-weight:700;cursor:pointer}",
      ".sr-btn:disabled{opacity:.5;cursor:wait}",
      ".sr-btn.delete{border-color:#7f1d1d;background:#351014;color:#fecaca}",
      ".sr-search{flex:1;min-width:170px;padding:9px 11px;border-radius:9px;border:1px solid #334155;background:#060910;color:#e2e8f0;font-size:12px}",
      ".sr-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px}",
      ".sr-card{min-width:0;padding:12px;border:1px solid #1e293b;border-radius:12px;background:#0b1220}",
      ".sr-file-icon{width:38px;height:38px;display:grid;place-items:center;border-radius:10px;background:#10283a;font-size:20px;margin-bottom:9px}",
      ".sr-file-name{font-size:12px;font-weight:700;line-height:1.5;overflow-wrap:anywhere;color:#e2e8f0}",
      ".sr-file-meta{margin:5px 0 10px;font-size:10px;color:#94a3b8}",
      ".sr-card-actions{display:flex;gap:7px;flex-wrap:wrap}",
      ".sr-empty{padding:22px;border:1px dashed #334155;border-radius:12px;color:#94a3b8;text-align:center;font-size:12px;line-height:1.6}",
      ".sr-status{font-size:11px;color:#6ee7b7;margin-top:8px;line-height:1.5}",
      "@media(max-width:520px){#sanan-resources-launcher{right:10px;bottom:76px;padding:10px 12px;font-size:11px}#sanan-resources-upload-launcher{right:10px;bottom:128px;padding:9px 11px;font-size:11px}#sanan-resources-body{padding:13px}#sanan-resources-panel{max-height:94vh}}"
    ].join("\n");
    document.head.appendChild(style);

    var launcher = document.createElement("button");
    launcher.id = "sanan-resources-launcher";
    launcher.type = "button";
    launcher.textContent = "📚 Learning Resources";
    launcher.addEventListener("click", function () { openLibrary(false); });
    document.body.appendChild(launcher);

    if (S.isAdmin) {
      var uploadLauncher = el("button", "", "📤 Upload PDF / Image");
      uploadLauncher.id = "sanan-resources-upload-launcher";
      uploadLauncher.type = "button";
      uploadLauncher.title = "Open Learning Resources and choose PDFs or pictures";
      uploadLauncher.addEventListener("click", function () { openLibrary(true); });
      document.body.appendChild(uploadLauncher);
    }
    S.openLearningResources = function (focusUpload) { openLibrary(!!focusUpload); };
    window.addEventListener("sanan:open-resources", function (event) {
      openLibrary(!!(event.detail && event.detail.focusUpload));
    });

    function el(tag, className, text) {
      var node = document.createElement(tag);
      if (className) node.className = className;
      if (text != null) node.textContent = text;
      return node;
    }

    function humanSize(bytes) {
      if (!bytes) return "File";
      if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
      return (bytes / (1024 * 1024)).toFixed(1) + " MB";
    }

    function safeName(name) {
      return String(name || "resource").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(-90) || "resource";
    }

    function allowedFile(file) {
      var ext = (file.name.split(".").pop() || "").toLowerCase();
      return ext === "pdf" || ["jpg", "jpeg", "png", "webp", "gif"].indexOf(ext) >= 0;
    }

    function openLibrary(focusUpload) {
      var overlay = el("div");
      overlay.id = "sanan-resources-overlay";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.setAttribute("aria-label", "Learning Resources");
      var panel = el("div");
      panel.id = "sanan-resources-panel";
      var head = el("div");
      head.id = "sanan-resources-head";
      var title = el("h2", "", "📚 Learning Resources");
      var close = el("button", "", "×");
      close.id = "sanan-resources-close";
      close.type = "button";
      close.setAttribute("aria-label", "Close");
      close.addEventListener("click", function () { overlay.remove(); });
      head.appendChild(title);
      head.appendChild(close);
      var body = el("div");
      body.id = "sanan-resources-body";
      panel.appendChild(head);
      panel.appendChild(body);
      overlay.appendChild(panel);
      overlay.addEventListener("mousedown", function (event) { if (event.target === overlay) overlay.remove(); });
      document.addEventListener("keydown", function esc(event) {
        if (event.key === "Escape" && document.body.contains(overlay)) {
          overlay.remove();
          document.removeEventListener("keydown", esc);
        }
      });
      document.body.appendChild(overlay);

      if (!S.sb) {
        body.appendChild(el("p", "sr-note", "The secure storage connection is not ready. Refresh the page and try again."));
        return;
      }
      if (!S.user) {
        body.appendChild(el("p", "sr-note", "Please sign in with your student account to view learning resources. The sign-in button is available in the website header."));
        return;
      }

      body.appendChild(el("p", "sr-note", "Find English-learning PDFs, images, worksheets, and study materials shared by the website administrator. Select a file to open it."));
      if (S.isAdmin) {
        var uploadBox = el("div", "sr-upload");
        uploadBox.appendChild(el("label", "", "ADMIN: ADD PDFS OR PICTURES"));
        var input = el("input");
        input.type = "file";
        input.accept = ".pdf,.jpg,.jpeg,.png,.webp,.gif,application/pdf,image/jpeg,image/png,image/webp,image/gif";
        input.multiple = true;
        var chooseButton = el("button", "sr-btn", "Choose PDF / Image");
        chooseButton.type = "button";
        chooseButton.addEventListener("click", function () { input.click(); });
        var uploadButton = el("button", "sr-btn", "Upload selected files");
        uploadButton.type = "button";
        var status = el("div", "sr-status", "Allowed formats: PDF, JPG, PNG, WEBP, GIF. Maximum 50 MB per file.");
        uploadButton.addEventListener("click", async function () {
          var files = Array.prototype.slice.call(input.files || []);
          if (!files.length) { status.textContent = "Choose one or more files first."; return; }
          var invalid = files.filter(function (f) { return !allowedFile(f) || f.size > MAX_BYTES; });
          if (invalid.length) {
            status.textContent = invalid.map(function (f) { return f.name + (f.size > MAX_BYTES ? " is larger than 50 MB." : " is not a supported file type."); }).join(" ");
            return;
          }
          uploadButton.disabled = true;
          input.disabled = true;
          var done = 0;
          try {
            for (var i = 0; i < files.length; i++) {
              var file = files[i];
              status.textContent = "Uploading " + (i + 1) + " of " + files.length + ": " + file.name;
              var path = PREFIX + "/" + Date.now() + "-" + i + "-" + safeName(file.name);
              var uploaded = await S.sb.storage.from(BUCKET).upload(path, file, {
                contentType: file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "application/octet-stream"),
                cacheControl: "3600",
                upsert: false
              });
              if (uploaded.error) throw uploaded.error;
              done++;
            }
            input.value = "";
            status.textContent = done + " file(s) uploaded successfully. Your materials are now in Learning Resources.";
            await loadFiles(true);
          } catch (error) {
            status.textContent = "Upload failed: " + (error && error.message ? error.message : String(error)) + ". " + done + " of " + files.length + " file(s) uploaded.";
          } finally {
            uploadButton.disabled = false;
            input.disabled = false;
          }
        });
        uploadBox.appendChild(input);
        uploadBox.appendChild(chooseButton);
        uploadBox.appendChild(uploadButton);
        uploadBox.appendChild(status);
        body.appendChild(uploadBox);
        if (focusUpload) input.click();
      }

      var actions = el("div", "sr-actions");
      var search = el("input", "sr-search");
      search.type = "search";
      search.placeholder = "Search resources by file name…";
      var refresh = el("button", "sr-btn", "Refresh");
      refresh.type = "button";
      actions.appendChild(search);
      actions.appendChild(refresh);
      body.appendChild(actions);
      var list = el("div", "sr-list");
      body.appendChild(list);
      var loadMore = el("button", "sr-btn", "Load more");
      loadMore.type = "button";
      loadMore.style.marginTop = "12px";
      loadMore.hidden = true;
      body.appendChild(loadMore);

      var allItems = [];
      var offset = 0;
      var loading = false;

      function paint() {
        list.innerHTML = "";
        var q = search.value.trim().toLowerCase();
        var filtered = allItems.filter(function (item) { return !q || item.name.toLowerCase().indexOf(q) >= 0; });
        if (!filtered.length) {
          list.appendChild(el("div", "sr-empty", allItems.length ? "No resources match your search." : "No learning materials have been uploaded yet."));
          return;
        }
        filtered.forEach(function (item) {
          var card = el("div", "sr-card");
          var ext = (item.name.split(".").pop() || "").toLowerCase();
          card.appendChild(el("div", "sr-file-icon", ext === "pdf" ? "📄" : "🖼️"));
          card.appendChild(el("div", "sr-file-name", item.name));
          var bytes = item.metadata && (item.metadata.size || item.metadata.contentLength);
          var date = item.created_at ? new Date(item.created_at).toLocaleDateString() : "Recently added";
          card.appendChild(el("div", "sr-file-meta", humanSize(Number(bytes) || 0) + " · " + date));
          var row = el("div", "sr-card-actions");
          var open = el("button", "sr-btn", ext === "pdf" ? "Open PDF" : "View picture");
          open.type = "button";
          open.addEventListener("click", async function () {
            var newTab = window.open("about:blank", "_blank");
            if (!newTab) { alert("Please allow pop-ups for this website, then try again."); return; }
            open.disabled = true;
            open.textContent = "Opening…";
            try {
              var signed = await S.sb.storage.from(BUCKET).createSignedUrl(PREFIX + "/" + item.name, 3600);
              if (signed.error || !signed.data) throw signed.error || new Error("Could not open this file.");
              newTab.location.href = signed.data.signedUrl;
            } catch (error) {
              newTab.close();
              alert(error.message || "Could not open this file.");
            } finally {
              open.disabled = false;
              open.textContent = ext === "pdf" ? "Open PDF" : "View picture";
            }
          });
          row.appendChild(open);
          if (S.isAdmin) {
            var del = el("button", "sr-btn delete", "Delete");
            del.type = "button";
            del.addEventListener("click", async function () {
              if (!window.confirm("Delete " + item.name + "? This cannot be undone.")) return;
              del.disabled = true;
              var result = await S.sb.storage.from(BUCKET).remove([PREFIX + "/" + item.name]);
              if (result.error) { del.disabled = false; alert(result.error.message); return; }
              allItems = allItems.filter(function (x) { return x.name !== item.name; });
              paint();
            });
            row.appendChild(del);
          }
          card.appendChild(row);
          list.appendChild(card);
        });
      }

      async function loadFiles(reset) {
        if (loading) return;
        loading = true;
        refresh.disabled = true;
        loadMore.disabled = true;
        if (reset) { offset = 0; allItems = []; list.innerHTML = ""; list.appendChild(el("div", "sr-empty", "Loading resources…")); }
        try {
          var result = await S.sb.storage.from(BUCKET).list(PREFIX, {
            limit: PAGE_SIZE,
            offset: offset,
            sortBy: { column: "created_at", order: "desc" }
          });
          if (result.error) throw result.error;
          var files = (result.data || []).filter(function (item) { return item.name && item.name !== ".emptyFolderPlaceholder"; });
          allItems = allItems.concat(files);
          offset += files.length;
          paint();
          loadMore.hidden = files.length < PAGE_SIZE;
        } catch (error) {
          list.innerHTML = "";
          list.appendChild(el("div", "sr-empty", "Could not load resources: " + error.message + ". Please check that you are signed in and try again."));
        } finally {
          loading = false;
          refresh.disabled = false;
          loadMore.disabled = false;
        }
      }

      search.addEventListener("input", paint);
      refresh.addEventListener("click", function () { loadFiles(true); });
      loadMore.addEventListener("click", function () { loadFiles(false); });
      loadFiles(true);
    }
  }

  if (window.SANAN && window.SANAN.ready) {
    window.SANAN.ready.then(start).catch(function (error) { console.error("[SANAN resources]", error); });
  } else {
    document.addEventListener("DOMContentLoaded", start);
  }
})();
