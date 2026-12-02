(function () {
  "use strict";

  if (window.__SANAN_NOTEBOOKLM_STUDIO__) return;
  window.__SANAN_NOTEBOOKLM_STUDIO__ = true;

  var API_ROOT = "https://notebook.googleapis.com/v1";
  var GOOGLE_IDENTITY_URL = "https://accounts.google.com/gsi/client";
  var NOTEBOOK_HOME = "https://notebook.google.com/";
  var LOGO_URL = "https://upload.wikimedia.org/wikipedia/commons/6/69/Gemini_Notebook_logo.svg";
  var NOTEBOOK_SCOPE = "https://www.googleapis.com/auth/notebook https://www.googleapis.com/auth/userinfo.email";

  var accessToken = "";
  var tokenExpiresAt = 0;
  var tokenClient = null;
  var googleEmail = "";
  var notebooks = [];
  var selectedNotebook = "";
  var overlay = null;
  var styleElement = null;
  var gsiPromise = null;

  function clientId() {
    var cfg = window.SANAN_CONFIG || {};
    return String(cfg.NOTEBOOKLM_CLIENT_ID || cfg.GEMINI_NOTEBOOK_CLIENT_ID || "").trim();
  }

  function loadGoogleIdentity() {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) {
      return Promise.resolve();
    }
    if (gsiPromise) return gsiPromise;
    gsiPromise = new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[src="' + GOOGLE_IDENTITY_URL + '"]');
      if (existing) {
        existing.addEventListener("load", resolve, { once: true });
        existing.addEventListener("error", reject, { once: true });
        if (window.google && window.google.accounts && window.google.accounts.oauth2) resolve();
        return;
      }
      var script = document.createElement("script");
      script.src = GOOGLE_IDENTITY_URL;
      script.async = true;
      script.defer = true;
      script.onload = resolve;
      script.onerror = function () {
        gsiPromise = null;
        reject(new Error("Google sign-in could not load. Check your internet connection and try again."));
      };
      document.head.appendChild(script);
    });
    return gsiPromise;
  }

  function addStyles() {
    if (document.getElementById("sehnlm-styles")) return;
    styleElement = document.createElement("style");
    styleElement.id = "sehnlm-styles";
    styleElement.textContent = [
      ".sehnlm-overlay{position:fixed;inset:0;z-index:100000;display:none;overflow:auto;background:radial-gradient(ellipse at 14% 8%,rgba(39,93,190,.22),transparent 35%),radial-gradient(ellipse at 90% 12%,rgba(129,73,211,.18),transparent 32%),#060914;color:#edf4ff;font-family:'Plus Jakarta Sans',Inter,Arial,sans-serif;padding:clamp(10px,2vw,26px)}",
      ".sehnlm-overlay.is-open{display:block}",
      ".sehnlm-shell{max-width:1440px;min-height:calc(100vh - 2 * clamp(10px,2vw,26px));margin:0 auto;border:1px solid rgba(110,150,230,.18);border-radius:26px;background:linear-gradient(145deg,rgba(12,19,38,.97),rgba(7,11,24,.98));box-shadow:0 30px 100px rgba(0,0,0,.48);overflow:hidden}",
      ".sehnlm-topbar{height:66px;padding:0 24px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid rgba(142,169,220,.13);background:rgba(8,13,28,.8)}",
      ".sehnlm-brand-mini{display:flex;align-items:center;gap:10px;color:#cfe2ff;font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase}",
      ".sehnlm-dot{width:9px;height:9px;border-radius:50%;background:#60a5fa;box-shadow:0 0 16px #60a5fa}",
      ".sehnlm-close{width:38px;height:38px;border-radius:12px;border:1px solid rgba(164,184,225,.2);background:#111a31;color:#cbd8ee;font-size:22px;cursor:pointer}",
      ".sehnlm-close:hover{background:#1a2948;color:#fff}",
      ".sehnlm-content{padding:clamp(18px,3vw,38px)}",
      ".sehnlm-hero{display:grid;grid-template-columns:minmax(230px,300px) minmax(0,1fr);gap:clamp(20px,3vw,42px);align-items:stretch}",
      ".sehnlm-logo-panel{border:1px solid rgba(120,164,255,.2);border-radius:22px;background:linear-gradient(145deg,rgba(35,66,122,.27),rgba(23,30,60,.3));padding:22px;display:flex;flex-direction:column;justify-content:space-between;min-height:260px}",
      ".sehnlm-logo-img{display:block;width:100%;max-width:245px;max-height:90px;object-fit:contain;object-position:left center;background:#fff;border-radius:12px;padding:10px;box-sizing:border-box}",
      ".sehnlm-logo-fallback{display:none;width:68px;height:68px;border-radius:20px;background:linear-gradient(140deg,#3186ff,#a9a8ff);align-items:center;justify-content:center;font-size:30px;font-weight:900;color:white}",
      ".sehnlm-logo-caption{font-size:11px;line-height:1.7;color:#92a7cd;margin-top:18px}",
      ".sehnlm-logo-tag{display:inline-flex;align-items:center;gap:7px;padding:7px 10px;border:1px solid rgba(113,163,255,.23);border-radius:999px;background:rgba(18,37,76,.65);color:#b9d4ff;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.12em;width:max-content}",
      ".sehnlm-hero-main{display:flex;flex-direction:column;justify-content:center;min-width:0}",
      ".sehnlm-eyebrow{color:#83b5ff;text-transform:uppercase;letter-spacing:.19em;font-size:10px;font-weight:800;margin-bottom:12px}",
      ".sehnlm-title{font-size:clamp(32px,5vw,58px);line-height:1.04;letter-spacing:-.045em;margin:0;color:#f6f8ff;font-weight:900}",
      ".sehnlm-title span{background:linear-gradient(90deg,#7bb7ff,#b3a5ff 65%,#e0c5ff);-webkit-background-clip:text;background-clip:text;color:transparent}",
      ".sehnlm-lead{max-width:760px;color:#aab9d5;font-size:14px;line-height:1.8;margin:17px 0 20px}",
      ".sehnlm-hero-actions{display:flex;flex-wrap:wrap;gap:10px}",
      ".sehnlm-btn{border:1px solid rgba(138,169,230,.25);background:#15213b;color:#e6efff;border-radius:12px;padding:11px 15px;font:700 12px 'Plus Jakarta Sans',Inter,Arial,sans-serif;cursor:pointer;transition:.18s ease;display:inline-flex;align-items:center;justify-content:center;gap:8px;text-decoration:none}",
      ".sehnlm-btn:hover{transform:translateY(-1px);border-color:rgba(122,176,255,.7);background:#1b2b4b}",
      ".sehnlm-btn-primary{border-color:rgba(108,169,255,.65);background:linear-gradient(110deg,#2563eb,#5b55d9);color:#fff;box-shadow:0 9px 24px rgba(45,92,220,.24)}",
      ".sehnlm-btn-primary:hover{background:linear-gradient(110deg,#3479f3,#7164eb)}",
      ".sehnlm-btn-google{background:#f5f7fb;color:#18243b;border-color:#fff}",
      ".sehnlm-btn-google:hover{background:#fff;color:#111827}",
      ".sehnlm-btn-small{padding:8px 11px;font-size:11px}",
      ".sehnlm-state{margin-top:16px;border:1px solid rgba(116,157,225,.17);background:rgba(12,22,44,.72);padding:12px 14px;border-radius:13px;color:#a8bad8;font-size:12px;line-height:1.65}",
      ".sehnlm-state.ok{border-color:rgba(52,211,153,.33);color:#a7f3d0;background:rgba(6,78,59,.17)}",
      ".sehnlm-state.err{border-color:rgba(251,113,133,.38);color:#fecdd3;background:rgba(127,29,29,.17)}",
      ".sehnlm-section{margin-top:34px}",
      ".sehnlm-section-head{display:flex;align-items:end;justify-content:space-between;gap:14px;margin-bottom:14px}",
      ".sehnlm-section-title{font-size:18px;font-weight:850;color:#edf4ff;margin:0}",
      ".sehnlm-section-sub{font-size:11px;line-height:1.6;color:#8193b6;margin:5px 0 0}",
      ".sehnlm-feature-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px}",
      ".sehnlm-feature{min-height:160px;text-align:left;padding:17px;border-radius:18px;border:1px solid rgba(117,154,220,.18);background:linear-gradient(150deg,rgba(23,37,68,.8),rgba(13,20,39,.84));display:flex;flex-direction:column;align-items:flex-start;gap:10px;cursor:pointer;color:inherit;transition:.2s ease}",
      ".sehnlm-feature:hover{transform:translateY(-3px);border-color:rgba(124,168,255,.55);box-shadow:0 16px 34px rgba(0,0,0,.2)}",
      ".sehnlm-feature-icon{width:39px;height:39px;border-radius:13px;display:grid;place-items:center;font-size:19px;background:rgba(80,128,220,.17);border:1px solid rgba(123,164,245,.18)}",
      ".sehnlm-feature strong{font-size:12px;color:#ecf3ff}",
      ".sehnlm-feature small{font-size:10px;line-height:1.55;color:#8ea2c8}",
      ".sehnlm-lower{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);gap:16px;margin-top:26px}",
      ".sehnlm-card{border:1px solid rgba(117,154,220,.17);border-radius:20px;background:rgba(12,20,40,.78);padding:20px;min-width:0}",
      ".sehnlm-card h3{margin:0;color:#edf4ff;font-size:15px;font-weight:850}",
      ".sehnlm-card p{color:#8ea2c8;font-size:11px;line-height:1.65;margin:7px 0 14px}",
      ".sehnlm-form{display:flex;gap:8px;margin-top:10px}",
      ".sehnlm-input,.sehnlm-select,.sehnlm-textarea{width:100%;box-sizing:border-box;border:1px solid rgba(130,160,216,.22);border-radius:11px;background:#080f20;color:#e6efff;padding:11px 12px;font:500 12px 'Plus Jakarta Sans',Inter,Arial,sans-serif;outline:none;min-width:0}",
      ".sehnlm-input:focus,.sehnlm-select:focus,.sehnlm-textarea:focus{border-color:#6ba3ff;box-shadow:0 0 0 3px rgba(75,129,232,.13)}",
      ".sehnlm-textarea{min-height:84px;resize:vertical}",
      ".sehnlm-label{display:block;color:#aabada;font-size:10px;font-weight:800;margin:15px 0 7px;letter-spacing:.04em}",
      ".sehnlm-notebook-select{display:flex;gap:8px;align-items:center}",
      ".sehnlm-notebook-select .sehnlm-select{flex:1}",
      ".sehnlm-divider{height:1px;background:rgba(130,160,216,.13);margin:17px 0}",
      ".sehnlm-note{padding:11px 12px;border-radius:12px;background:rgba(34,52,89,.35);border:1px solid rgba(125,159,226,.14);font-size:10px;line-height:1.65;color:#91a5c9;margin-top:14px}",
      ".sehnlm-note a{color:#9cc6ff;text-decoration:underline}",
      ".sehnlm-actions-row{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}",
      ".sehnlm-footer{padding:16px 24px;border-top:1px solid rgba(142,169,220,.13);display:flex;align-items:center;justify-content:space-between;gap:12px;color:#6f82a8;font-size:10px;line-height:1.5}",
      ".sehnlm-footer strong{color:#a8bde0}",
      ".sehnlm-hidden{display:none!important}",
      ".sehnlm-spinner{display:inline-block;width:13px;height:13px;border:2px solid rgba(255,255,255,.25);border-top-color:#fff;border-radius:50%;animation:sehnlmspin .7s linear infinite}",
      "@keyframes sehnlmspin{to{transform:rotate(360deg)}}",
      ".sehnlm-nav-button{white-space:nowrap}",
      ".sehnlm-nav-button img{width:17px;height:17px;object-fit:contain;background:#fff;border-radius:4px;padding:1px}",
      "@media(max-width:1100px){.sehnlm-feature-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}",
      "@media(max-width:760px){.sehnlm-overlay{padding:0}.sehnlm-shell{border-radius:0;border:0;min-height:100vh}.sehnlm-topbar{height:58px;padding:0 15px}.sehnlm-content{padding:18px 14px 24px}.sehnlm-hero{grid-template-columns:1fr}.sehnlm-logo-panel{min-height:0;display:grid;grid-template-columns:120px 1fr;align-items:center;gap:14px;padding:13px 15px}.sehnlm-logo-img{max-width:118px;max-height:55px;padding:6px}.sehnlm-logo-caption{margin:0;font-size:10px}.sehnlm-logo-tag{grid-column:1/-1}.sehnlm-title{font-size:34px}.sehnlm-lead{font-size:12px;margin:12px 0 16px}.sehnlm-feature-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.sehnlm-feature{min-height:137px;padding:13px}.sehnlm-lower{grid-template-columns:1fr}.sehnlm-form{flex-direction:column}.sehnlm-footer{padding:13px 15px;align-items:flex-start;flex-direction:column}}",
      "@media(max-width:380px){.sehnlm-feature-grid{grid-template-columns:1fr 1fr}.sehnlm-btn{padding:10px 11px;font-size:11px}}"
    ].join("");
    document.head.appendChild(styleElement);
  }

  function buildOverlay() {
    if (overlay) return overlay;
    addStyles();
    overlay = document.createElement("div");
    overlay.id = "sehnlm-overlay";
    overlay.className = "sehnlm-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "NotebookLM Use");
    overlay.innerHTML = [
      "<div class='sehnlm-shell'>",
      "  <header class='sehnlm-topbar'>",
      "    <div class='sehnlm-brand-mini'><span class='sehnlm-dot'></span><span>SANAN EDU HUB / LEARNING TOOLS</span></div>",
      "    <button type='button' class='sehnlm-close' data-action='close' aria-label='Close NotebookLM Studio'>×</button>",
      "  </header>",
      "  <div class='sehnlm-content'>",
      "    <section class='sehnlm-hero'>",
      "      <aside class='sehnlm-logo-panel'>",
      "        <img id='sehnlm-logo' class='sehnlm-logo-img' src='" + LOGO_URL + "' alt='Google Gemini Notebook official logo, formerly NotebookLM'>",
      "        <div class='sehnlm-logo-caption'>Google&#39;s source-grounded study workspace. Sign in with your own personal Google Account and keep your notebooks in your account.</div>",
      "        <div class='sehnlm-logo-tag'>✦ Google free tier where available</div>",
      "      </aside>",
      "      <div class='sehnlm-hero-main'>",
      "        <div class='sehnlm-eyebrow'>Your personal AI learning workspace</div>",
      "        <h1 class='sehnlm-title'>NotebookLM <span>Use</span></h1>",
      "        <p class='sehnlm-lead'>Turn your PDFs, class notes, research and YouTube lectures into a personal learning workspace. Connect your Google Account, create a notebook, add your study sources, then open Google Notebook to make learning materials.</p>",
      "        <div class='sehnlm-hero-actions'>",
      "          <button type='button' id='sehnlm-connect' class='sehnlm-btn sehnlm-btn-google'>✦ Connect with Google</button>",
      "          <button type='button' class='sehnlm-btn sehnlm-btn-primary' data-action='open-google'>Open Google Notebook ↗</button>",
      "        </div>",
      "        <div id='sehnlm-status' class='sehnlm-state'>Connect your own Google Account to create notebooks and add learning sources. Your Google access token stays in this browser tab and is not saved by SANAN EDU HUB.</div>",
      "      </div>",
      "    </section>",
      "    <section class='sehnlm-section'>",
      "      <div class='sehnlm-section-head'><div><h2 class='sehnlm-section-title'>Choose your learning tool</h2><p class='sehnlm-section-sub'>Start with a notebook and your sources. Google creates the finished study materials in its Notebook Studio.</p></div></div>",
      "      <div class='sehnlm-feature-grid'>",
      "        <button type='button' class='sehnlm-feature' data-feature='flashcards'><span class='sehnlm-feature-icon'>▤</span><strong>AI Flashcards</strong><small>Revise terms, facts and important concepts.</small></button>",
      "        <button type='button' class='sehnlm-feature' data-feature='quiz'><span class='sehnlm-feature-icon'>✓</span><strong>Smart Quizzes</strong><small>Test understanding with source-based questions.</small></button>",
      "        <button type='button' class='sehnlm-feature' data-feature='video'><span class='sehnlm-feature-icon'>▶</span><strong>Video Overviews</strong><small>Turn your study sources into video explanations.</small></button>",
      "        <button type='button' class='sehnlm-feature' data-feature='audio'><span class='sehnlm-feature-icon'>♫</span><strong>Audio Overviews</strong><small>Listen to a podcast-style discussion of your sources.</small></button>",
      "        <button type='button' class='sehnlm-feature' data-feature='study'><span class='sehnlm-feature-icon'>✎</span><strong>Study Guides</strong><small>Build summaries, key terms and revision plans.</small></button>",
      "      </div>",
      "    </section>",
      "    <section class='sehnlm-lower'>",
      "      <div class='sehnlm-card'>",
      "        <h3>1. Your notebooks</h3>",
      "        <p>Create a notebook inside your own Google Account, or choose one you have already made.</p>",
      "        <label class='sehnlm-label' for='sehnlm-notebook-select'>SELECT A NOTEBOOK</label>",
      "        <div class='sehnlm-notebook-select'><select id='sehnlm-notebook-select' class='sehnlm-select' aria-label='Select a Google notebook'><option value=''>Connect Google to load notebooks</option></select><button type='button' class='sehnlm-btn sehnlm-btn-small' id='sehnlm-refresh' title='Refresh notebooks'>↻</button></div>",
      "        <div id='sehnlm-current' class='sehnlm-note'>No notebook selected.</div>",
      "        <label class='sehnlm-label' for='sehnlm-notebook-title'>CREATE A NEW NOTEBOOK</label>",
      "        <form id='sehnlm-create-form' class='sehnlm-form'><input id='sehnlm-notebook-title' class='sehnlm-input' type='text' maxlength='160' placeholder='e.g. Biology, Chapter 4' required><button type='submit' class='sehnlm-btn sehnlm-btn-primary'>Create notebook</button></form>",
      "      </div>",
      "      <div class='sehnlm-card'>",
      "        <h3>2. Add your learning sources</h3>",
      "        <p>Add a public webpage or YouTube video link, or upload your own notes and documents into the selected notebook.</p>",
      "        <label class='sehnlm-label' for='sehnlm-source-url'>WEBSITE OR YOUTUBE LINK</label>",
      "        <form id='sehnlm-url-form' class='sehnlm-form'><input id='sehnlm-source-url' class='sehnlm-input' type='url' placeholder='https://...'><button type='submit' class='sehnlm-btn'>Add link</button></form>",
      "        <div class='sehnlm-divider'></div>",
      "        <label class='sehnlm-label' for='sehnlm-source-file'>UPLOAD A FILE</label>",
      "        <input id='sehnlm-source-file' class='sehnlm-input' type='file' accept='.pdf,.docx,.pptx,.odt,.epub,.rtf,.csv,.txt,.md,.mp3,.wav,.m4a,.ogg,.png,.jpg,.jpeg,.webp'>",
      "        <div class='sehnlm-actions-row'><button type='button' id='sehnlm-upload' class='sehnlm-btn'>Upload to notebook</button><button type='button' class='sehnlm-btn' data-action='open-google'>Open Google Notebook ↗</button></div>",
      "        <div class='sehnlm-note'>Supported documents include PDF, DOCX, PPTX, TXT, Markdown and images. Google processes sources in your account. File uploads are limited to 200 MB per file by the current API preview.</div>",
      "      </div>",
      "    </section>",
      "    <div class='sehnlm-note' style='margin-top:20px'>Important: Google currently provides notebook and source management through its public API. Flashcard, quiz, audio and video generation must be completed in Google Notebook Studio. This page opens your Google Notebook so you can finish the selected task there. Google account eligibility and usage limits apply.</div>",
      "  </div>",
      "  <footer class='sehnlm-footer'><span><strong>SANAN EDU HUB</strong> · Learn. Explore. Grow.</span><span>Powered by Google Gemini Notebook, formerly NotebookLM. This is an independent integration and is not endorsed by Google.</span></footer>",
      "</div>"
    ].join("");

    document.body.appendChild(overlay);
    var logo = overlay.querySelector("#sehnlm-logo");
    logo.addEventListener("error", function () {
      logo.hidden = true;
      var fallback = document.createElement("div");
      fallback.className = "sehnlm-logo-fallback";
      fallback.textContent = "N";
      logo.parentNode.insertBefore(fallback, logo.nextSibling);
      fallback.style.display = "flex";
    });
    overlay.addEventListener("click", handleOverlayClick);
    overlay.querySelector("#sehnlm-connect").addEventListener("click", connectGoogle);
    overlay.querySelector("#sehnlm-refresh").addEventListener("click", refreshNotebooks);
    overlay.querySelector("#sehnlm-create-form").addEventListener("submit", createNotebook);
    overlay.querySelector("#sehnlm-url-form").addEventListener("submit", addUrlSource);
    overlay.querySelector("#sehnlm-upload").addEventListener("click", uploadFile);
    overlay.querySelector("#sehnlm-notebook-select").addEventListener("change", function (event) {
      selectedNotebook = event.target.value;
      renderSelectedNotebook();
    });
    document.addEventListener("keydown", handleEscape);
    loadGoogleIdentity().catch(function () {});
    return overlay;
  }

  function setStatus(message, kind) {
    if (!overlay) return;
    var status = overlay.querySelector("#sehnlm-status");
    if (!status) return;
    status.className = "sehnlm-state" + (kind ? " " + kind : "");
    status.textContent = message;
  }

  function showPage() {
    buildOverlay();
    overlay.classList.add("is-open");
    document.body.style.overflow = "hidden";
    loadGoogleIdentity().catch(function () {});
    refreshConnectionUI();
    if (accessToken && Date.now() < tokenExpiresAt) refreshNotebooks();
    else if (!clientId()) {
      setStatus("Google connection is not configured yet. The website needs a Google OAuth Web Client ID and the Notebook API enabled. No Gemini API key or billing key is needed.", "err");
    }
  }

  function hidePage() {
    if (!overlay) return;
    overlay.classList.remove("is-open");
    document.body.style.overflow = "";
  }

  function handleEscape(event) {
    if (event.key === "Escape" && overlay && overlay.classList.contains("is-open")) hidePage();
  }

  function refreshConnectionUI() {
    if (!overlay) return;
    var button = overlay.querySelector("#sehnlm-connect");
    if (!button) return;
    if (accessToken && Date.now() < tokenExpiresAt) {
      button.textContent = googleEmail ? "✓ Connected: " + googleEmail : "✓ Google account connected";
      button.classList.remove("sehnlm-btn-google");
      button.classList.add("sehnlm-btn-primary");
    } else {
      accessToken = "";
      googleEmail = "";
      button.textContent = "✦ Connect with Google";
      button.classList.add("sehnlm-btn-google");
      button.classList.remove("sehnlm-btn-primary");
    }
  }

  function connectGoogle() {
    var id = clientId();
    if (!id) {
      setStatus("Admin setup is required before direct connection can work. Add NOTEBOOKLM_CLIENT_ID to config.js after creating a Google OAuth Web Client and enabling notebook.googleapis.com. This is a public client ID, not an API key.", "err");
      return;
    }
    if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
      setStatus("Google sign-in is still loading. Please click Connect with Google again in a moment.", "");
      loadGoogleIdentity().catch(function (error) { setStatus(error.message, "err"); });
      return;
    }
    try {
      tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: id,
        scope: NOTEBOOK_SCOPE,
        callback: async function (response) {
          if (response && response.error) {
            setStatus("Google sign-in was not completed: " + response.error, "err");
            return;
          }
          if (!response || !response.access_token) {
            setStatus("Google did not return an access token. Try connecting again.", "err");
            return;
          }
          accessToken = response.access_token;
          tokenExpiresAt = Date.now() + (Number(response.expires_in || 3600) - 60) * 1000;
          googleEmail = "";
          try {
            var profileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
              headers: { Authorization: "Bearer " + accessToken }
            });
            if (profileResponse.ok) {
              var profile = await profileResponse.json();
              googleEmail = profile.email || "";
            }
          } catch (ignore) {}
          refreshConnectionUI();
          setStatus("Connected to Google" + (googleEmail ? " as " + googleEmail : "") + ". Loading your notebooks...", "ok");
          await refreshNotebooks();
        }
      });
      tokenClient.requestAccessToken({ prompt: "select_account" });
    } catch (error) {
      setStatus(error && error.message ? error.message : "Google sign-in could not start.", "err");
    }
  }

  async function apiRequest(path, options) {
    if (!accessToken || Date.now() >= tokenExpiresAt) {
      accessToken = "";
      refreshConnectionUI();
      throw new Error("Your Google connection expired. Connect again to continue.");
    }
    var opts = options || {};
    var headers = Object.assign({ Authorization: "Bearer " + accessToken }, opts.headers || {});
    if (opts.json) headers["Content-Type"] = "application/json";
    var response = await fetch(API_ROOT + "/" + path.replace(/^\/+/, ""), {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body || undefined
    });
    var data = {};
    try { data = await response.json(); } catch (ignore) {}
    if (!response.ok) {
      var message = data && data.error && data.error.message ? data.error.message : "Google Notebook API request failed (" + response.status + ").";
      if (response.status === 403 && /WORKSPACE_ACCOUNT_NOT_SUPPORTED/i.test(JSON.stringify(data))) {
        message = "This preview currently supports personal Google Accounts. Google Workspace accounts are not supported yet.";
      } else if (response.status === 404 && /Account not found for user/i.test(JSON.stringify(data))) {
        message = "Open Google Notebook once with this Google Account, then return here and try again.";
      } else if (response.status === 401) {
        message = "Google sign-in expired. Connect your Google Account again.";
      }
      throw new Error(message);
    }
    return data;
  }

  function notebookName(item) {
    return String(item && (item.displayName || item.display_name || item.title) || "Untitled notebook");
  }

  async function refreshNotebooks() {
    if (!overlay || !overlay.classList.contains("is-open")) return;
    if (!accessToken) {
      setStatus("Connect your Google Account to load notebooks.", "");
      return;
    }
    var refresh = overlay.querySelector("#sehnlm-refresh");
    if (refresh) refresh.innerHTML = "<span class='sehnlm-spinner'></span>";
    try {
      var data = await apiRequest("notebooks?page_size=50");
      notebooks = Array.isArray(data.notebooks) ? data.notebooks : [];
      renderNotebookOptions();
      setStatus("Google connected. " + notebooks.length + " notebook" + (notebooks.length === 1 ? "" : "s") + " found in your account.", "ok");
    } catch (error) {
      setStatus(error.message || "Could not load notebooks.", "err");
    } finally {
      if (refresh) refresh.textContent = "↻";
      refreshConnectionUI();
    }
  }

  function renderNotebookOptions() {
    if (!overlay) return;
    var select = overlay.querySelector("#sehnlm-notebook-select");
    if (!select) return;
    select.innerHTML = "";
    if (!notebooks.length) {
      var empty = document.createElement("option");
      empty.value = "";
      empty.textContent = "No notebooks found. Create one below.";
      select.appendChild(empty);
      selectedNotebook = "";
    } else {
      notebooks.forEach(function (notebook) {
        var option = document.createElement("option");
        option.value = notebook.name || "";
        option.textContent = notebookName(notebook);
        select.appendChild(option);
      });
      if (!notebooks.some(function (item) { return item.name === selectedNotebook; })) {
        selectedNotebook = notebooks[0].name || "";
      }
    }
    select.value = selectedNotebook;
    renderSelectedNotebook();
  }

  function renderSelectedNotebook() {
    if (!overlay) return;
    var label = overlay.querySelector("#sehnlm-current");
    var current = notebooks.find(function (item) { return item.name === selectedNotebook; });
    if (!current) {
      label.textContent = "No notebook selected. Connect Google and create a notebook or choose an existing one.";
      return;
    }
    label.textContent = "Selected: " + notebookName(current) + ". Your sources will be added to this notebook.";
  }

  async function createNotebook(event) {
    event.preventDefault();
    var field = overlay.querySelector("#sehnlm-notebook-title");
    var title = field.value.trim();
    if (!title) return;
    if (!accessToken) return setStatus("Connect your Google Account first.", "err");
    var submit = overlay.querySelector("#sehnlm-create-form button[type='submit']");
    submit.disabled = true;
    submit.textContent = "Creating...";
    try {
      var data = await apiRequest("notebooks", {
        method: "POST",
        json: true,
        body: JSON.stringify({ display_name: title })
      });
      if (data && data.name) {
        notebooks.unshift(data);
        selectedNotebook = data.name;
        renderNotebookOptions();
        field.value = "";
        setStatus("Notebook created in your Google Account. You can now add PDFs, notes, websites or YouTube links.", "ok");
      } else {
        throw new Error("Google did not return a notebook name.");
      }
    } catch (error) {
      setStatus(error.message || "Could not create notebook.", "err");
    } finally {
      submit.disabled = false;
      submit.textContent = "Create notebook";
    }
  }

  async function addUrlSource(event) {
    event.preventDefault();
    var field = overlay.querySelector("#sehnlm-source-url");
    var rawUrl = field.value.trim();
    if (!rawUrl) return;
    if (!accessToken) return setStatus("Connect your Google Account first.", "err");
    if (!selectedNotebook) return setStatus("Choose or create a notebook first.", "err");
    var parsed;
    try { parsed = new URL(rawUrl); } catch (ignore) { return setStatus("Enter a valid full website or YouTube URL.", "err"); }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return setStatus("Use a public HTTP or HTTPS source link.", "err");
    }
    var submit = overlay.querySelector("#sehnlm-url-form button[type='submit']");
    submit.disabled = true;
    submit.textContent = "Adding...";
    try {
      var label = parsed.hostname.replace(/^www\./, "");
      var result = await apiRequest(selectedNotebook + "/sources", {
        method: "POST",
        json: true,
        body: JSON.stringify({
          display_name: label,
          web_content: { url: parsed.href }
        })
      });
      field.value = "";
      setStatus("Source added to your notebook. Google is processing it now.", "ok");
      if (result && result.name) pollSource(result.name);
    } catch (error) {
      setStatus(error.message || "Could not add this source.", "err");
    } finally {
      submit.disabled = false;
      submit.textContent = "Add link";
    }
  }

  function fileMime(file) {
    if (file.type) return file.type;
    var ext = (file.name.split(".").pop() || "").toLowerCase();
    var types = {
      pdf: "application/pdf",
      docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      odt: "application/vnd.oasis.opendocument.text",
      epub: "application/epub+zip",
      rtf: "application/rtf",
      csv: "text/csv",
      txt: "text/plain",
      md: "text/markdown",
      mp3: "audio/mpeg",
      wav: "audio/wav",
      m4a: "audio/m4a",
      ogg: "audio/ogg",
      png: "image/png",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      webp: "image/webp"
    };
    return types[ext] || "application/octet-stream";
  }

  async function uploadFile() {
    var input = overlay.querySelector("#sehnlm-source-file");
    var file = input.files && input.files[0];
    if (!file) return setStatus("Choose a file to upload first.", "err");
    if (!accessToken) return setStatus("Connect your Google Account first.", "err");
    if (!selectedNotebook) return setStatus("Choose or create a notebook first.", "err");
    if (file.size > 200 * 1024 * 1024) return setStatus("This file is larger than Google's 200 MB upload limit.", "err");
    var mime = fileMime(file);
    if (mime === "application/octet-stream") return setStatus("This file type is not in the supported upload list. Try PDF, DOCX, PPTX, TXT, Markdown, an image, or supported audio.", "err");
    var button = overlay.querySelector("#sehnlm-upload");
    button.disabled = true;
    button.textContent = "Uploading...";
    try {
      var uploadUrl = "https://notebook.googleapis.com/upload/v1/" + selectedNotebook +
        "/sources:upload?uploadType=media&source.displayName=" + encodeURIComponent(file.name);
      var response = await fetch(uploadUrl, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + accessToken,
          "Content-Type": mime
        },
        body: file
      });
      var data = {};
      try { data = await response.json(); } catch (ignore) {}
      if (!response.ok) {
        var message = data && data.error && data.error.message ? data.error.message : "Google could not upload this file (" + response.status + ").";
        throw new Error(message);
      }
      input.value = "";
      var source = data.source || data;
      setStatus("Uploaded " + file.name + ". Google is processing it in your notebook.", "ok");
      if (source && source.name) pollSource(source.name);
    } catch (error) {
      setStatus(error.message || "File upload failed.", "err");
    } finally {
      button.disabled = false;
      button.textContent = "Upload to notebook";
    }
  }

  async function pollSource(sourceName) {
    for (var attempt = 0; attempt < 12; attempt++) {
      await new Promise(function (resolve) { setTimeout(resolve, 2000); });
      if (!accessToken || Date.now() >= tokenExpiresAt) return;
      try {
        var source = await apiRequest(sourceName);
        if (source.state === "ACTIVE") {
          setStatus("Your source is ready in Google Notebook. You can now create flashcards, quizzes or overviews.", "ok");
          return;
        }
        if (source.state === "FAILED") {
          setStatus("Google could not process this source: " + (source.error && source.error.message ? source.error.message : "Unknown processing error."), "err");
          return;
        }
      } catch (error) {
        setStatus(error.message || "Source status could not be checked.", "err");
        return;
      }
    }
    setStatus("The source is still processing. You can open Google Notebook and check it there.", "");
  }

  function openGoogleNotebook(feature) {
    var labels = {
      flashcards: "Flashcards",
      quiz: "Quizzes",
      video: "Video Overviews",
      audio: "Audio Overviews",
      study: "Study Guides"
    };
    if (feature) {
      setStatus("Opening Google Notebook. Choose your notebook, then select " + (labels[feature] || "your study tool") + " in the Studio panel. Google completes generation in its own interface.", "");
    }
    var win = window.open(NOTEBOOK_HOME, "_blank", "noopener,noreferrer");
    if (!win) setStatus("Your browser blocked the new tab. Allow pop-ups for this website, then press Open Google Notebook again.", "err");
  }

  function handleOverlayClick(event) {
    var close = event.target.closest("[data-action='close']");
    if (close) return hidePage();
    var open = event.target.closest("[data-action='open-google']");
    if (open) return openGoogleNotebook();
    var feature = event.target.closest("[data-feature]");
    if (feature) return openGoogleNotebook(feature.getAttribute("data-feature"));
  }

  function makeNavButton(mobile) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = mobile
      ? "sehnlm-nav-button flex flex-col items-center gap-0.5 text-[10px] font-semibold py-1 px-1.5 rounded-lg text-slate-400 hover:text-blue-300"
      : "sehnlm-nav-button flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all text-slate-400 hover:text-slate-200 hover:bg-slate-800/40";
    button.setAttribute("aria-label", "Open NotebookLM Use");
    button.setAttribute("title", "NotebookLM Use");
    button.innerHTML = mobile
      ? "<span style='font-size:17px;line-height:18px'>▤</span><span>NotebookLM</span>"
      : "<span style='width:18px;height:18px;border-radius:6px;background:linear-gradient(145deg,#3186ff,#a9a8ff);display:grid;place-items:center;color:white;font-size:12px'>▤</span><span>NotebookLM Use</span>";
    button.addEventListener("click", showPage);
    return button;
  }

  function injectNavButtons() {
    var header = document.querySelector("#root header");
    if (!header) return;

    var desktopNav = header.querySelector("nav");
    if (desktopNav && !desktopNav.querySelector("[data-sehnlm-nav='desktop']")) {
      var desktopButton = makeNavButton(false);
      desktopButton.setAttribute("data-sehnlm-nav", "desktop");
      desktopNav.appendChild(desktopButton);
    }

    var mobileNavs = Array.prototype.slice.call(header.querySelectorAll("div"));
    var mobileNav = mobileNavs.find(function (node) {
      return node.classList.contains("md:hidden") && node.querySelectorAll("button").length >= 4;
    });
    if (mobileNav && !mobileNav.querySelector("[data-sehnlm-nav='mobile']")) {
      var mobileButton = makeNavButton(true);
      mobileButton.setAttribute("data-sehnlm-nav", "mobile");
      mobileNav.appendChild(mobileButton);
    }
  }

  function boot() {
    injectNavButtons();
    var root = document.getElementById("root");
    var observer = new MutationObserver(function () {
      injectNavButtons();
    });
    observer.observe(root || document.body, { childList: true, subtree: true });
    setTimeout(injectNavButtons, 300);
    setTimeout(injectNavButtons, 1200);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();