(function () {
  "use strict";

  if (window.__SANAN_FLASHCARDS_STUDIO__) return;
  window.__SANAN_FLASHCARDS_STUDIO__ = true;

  var overlay = null;
  var sourceCards = [];

  function addStyles() {
    if (document.getElementById("sfc-styles")) return;
    var style = document.createElement("style");
    style.id = "sfc-styles";
    style.textContent = [
      ".sfc-overlay{position:fixed;inset:0;z-index:100000;display:none;overflow:auto;background:radial-gradient(ellipse at 12% 8%,rgba(6,182,212,.16),transparent 34%),radial-gradient(ellipse at 88% 12%,rgba(139,92,246,.16),transparent 32%),#060914;color:#edf4ff;font-family:'Plus Jakarta Sans',Inter,Arial,sans-serif;padding:clamp(10px,2vw,26px)}",
      ".sfc-overlay.is-open{display:block}",
      ".sfc-shell{max-width:1100px;min-height:calc(100vh - 2 * clamp(10px,2vw,26px));margin:0 auto;border:1px solid rgba(110,150,230,.18);border-radius:26px;background:linear-gradient(145deg,rgba(12,19,38,.98),rgba(7,11,24,.99));box-shadow:0 30px 100px rgba(0,0,0,.48);overflow:hidden}",
      ".sfc-topbar{height:66px;padding:0 24px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid rgba(142,169,220,.13);background:rgba(8,13,28,.8)}",
      ".sfc-brand{display:flex;align-items:center;gap:10px;color:#cfe2ff;font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase}",
      ".sfc-brand-mark{width:32px;height:32px;border-radius:10px;display:grid;place-items:center;background:linear-gradient(140deg,#0891b2,#6366f1);font-size:16px;color:white}",
      ".sfc-close{width:38px;height:38px;border-radius:12px;border:1px solid rgba(164,184,225,.2);background:#111a31;color:#cbd8ee;font-size:22px;cursor:pointer}",
      ".sfc-content{padding:clamp(18px,3vw,38px)}",
      ".sfc-kicker{color:#67e8f9;text-transform:uppercase;letter-spacing:.18em;font-size:10px;font-weight:800;margin-bottom:12px}",
      ".sfc-title{font-size:clamp(30px,5vw,48px);line-height:1.08;letter-spacing:-.04em;margin:0;color:#f6f8ff;font-weight:900}",
      ".sfc-title span{background:linear-gradient(90deg,#67e8f9,#a5b4fc 70%,#c4b5fd);-webkit-background-clip:text;background-clip:text;color:transparent}",
      ".sfc-lead{max-width:760px;color:#aab9d5;font-size:13px;line-height:1.8;margin:14px 0 22px}",
      ".sfc-workspace{display:grid;grid-template-columns:minmax(0, .95fr) minmax(0,1.05fr);gap:16px;align-items:start}",
      ".sfc-panel{border:1px solid rgba(117,154,220,.17);border-radius:20px;background:rgba(12,20,40,.82);padding:20px;min-width:0}",
      ".sfc-panel h2{margin:0;color:#edf4ff;font-size:15px;font-weight:850}",
      ".sfc-help{color:#8ea2c8;font-size:11px;line-height:1.65;margin:7px 0 14px}",
      ".sfc-label{display:block;color:#aabada;font-size:10px;font-weight:800;margin:14px 0 7px;letter-spacing:.05em}",
      ".sfc-input,.sfc-select,.sfc-textarea{width:100%;box-sizing:border-box;border:1px solid rgba(130,160,216,.22);border-radius:11px;background:#080f20;color:#e6efff;padding:11px 12px;font:500 12px 'Plus Jakarta Sans',Inter,Arial,sans-serif;outline:none;min-width:0}",
      ".sfc-textarea{min-height:230px;resize:vertical;line-height:1.65}",
      ".sfc-input:focus,.sfc-select:focus,.sfc-textarea:focus{border-color:#6ba3ff;box-shadow:0 0 0 3px rgba(75,129,232,.13)}",
      ".sfc-row{display:grid;grid-template-columns:1fr 100px;gap:10px;align-items:end}",
      ".sfc-btn{border:1px solid rgba(138,169,230,.25);background:#15213b;color:#e6efff;border-radius:12px;padding:11px 15px;font:700 12px 'Plus Jakarta Sans',Inter,Arial,sans-serif;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px}",
      ".sfc-btn-primary{border-color:rgba(108,169,255,.65);background:linear-gradient(110deg,#0891b2,#4f46e5);color:#fff;box-shadow:0 9px 24px rgba(45,92,220,.2)}",
      ".sfc-btn:disabled{opacity:.55;cursor:not-allowed}",
      ".sfc-generate{width:100%;margin-top:14px}",
      ".sfc-status{margin-top:13px;border:1px solid rgba(116,157,225,.17);background:rgba(12,22,44,.72);padding:11px 13px;border-radius:12px;color:#a8bad8;font-size:11px;line-height:1.65;min-height:20px}",
      ".sfc-status.ok{border-color:rgba(52,211,153,.33);color:#a7f3d0;background:rgba(6,78,59,.17)}",
      ".sfc-status.err{border-color:rgba(251,113,133,.38);color:#fecdd3;background:rgba(127,29,29,.17)}",
      ".sfc-card-list{display:grid;gap:11px}",
      ".sfc-flashcard{border:1px solid rgba(117,154,220,.2);border-radius:16px;background:linear-gradient(145deg,rgba(23,37,68,.82),rgba(13,20,39,.92));padding:15px}",
      ".sfc-card-top{display:flex;align-items:center;justify-content:space-between;gap:10px;color:#7dd3fc;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase}",
      ".sfc-card-number{color:#8497bb}",
      ".sfc-card-text{font-size:14px;line-height:1.65;color:#f1f5ff;margin:12px 0;overflow-wrap:anywhere}",
      ".sfc-card-answer{display:none;border-top:1px solid rgba(130,160,216,.14);padding-top:11px;color:#c8d7f0}",
      ".sfc-flashcard.is-flipped .sfc-card-answer{display:block}",
      ".sfc-flashcard.is-flipped .sfc-card-question{display:none}",
      ".sfc-flip{border:1px solid rgba(125,159,226,.22);background:rgba(34,52,89,.45);color:#b9d4ff;border-radius:9px;padding:7px 10px;font-size:10px;font-weight:800;cursor:pointer}",
      ".sfc-empty{border:1px dashed rgba(117,154,220,.25);border-radius:16px;padding:28px 18px;text-align:center;color:#8193b6;font-size:12px;line-height:1.7}",
      ".sfc-note{margin-top:14px;padding:11px 12px;border-radius:12px;background:rgba(34,52,89,.3);border:1px solid rgba(125,159,226,.14);font-size:10px;line-height:1.65;color:#91a5c9}",
      ".sfc-footer{padding:16px 24px;border-top:1px solid rgba(142,169,220,.13);color:#6f82a8;font-size:10px;line-height:1.5}",
      ".sfc-nav{white-space:nowrap}",
      "@media(max-width:760px){.sfc-overlay{padding:0}.sfc-shell{border-radius:0;border:0;min-height:100vh}.sfc-topbar{height:58px;padding:0 15px}.sfc-content{padding:18px 14px 24px}.sfc-workspace{grid-template-columns:1fr}.sfc-textarea{min-height:190px}.sfc-footer{padding:13px 15px}}"
    ].join("");
    document.head.appendChild(style);
  }

  function buildOverlay() {
    if (overlay) return overlay;
    addStyles();
    overlay = document.createElement("div");
    overlay.id = "sfc-overlay";
    overlay.className = "sfc-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "SANAN EDU HUB Flashcards");
    overlay.innerHTML = [
      "<div class='sfc-shell'>",
      " <header class='sfc-topbar'><div class='sfc-brand'><span class='sfc-brand-mark'>▤</span><span>SANAN EDU HUB / STUDY TOOLS</span></div><button type='button' class='sfc-close' data-sfc-close aria-label='Close flashcards'>×</button></header>",
      " <main class='sfc-content'>",
      "  <div class='sfc-kicker'>Free in-site study tool</div>",
      "  <h1 class='sfc-title'>Study <span>Flashcards</span></h1>",
      "  <p class='sfc-lead'>Create 1, 2, or 3 revision cards from your lecture notes. Everything stays inside SANAN EDU HUB. No Google redirect and no AI API key.</p>",
      "  <div style='display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 18px'><label for='sfc-language' class='sfc-label' style='margin:0'>STUDY LANGUAGE</label><select id='sfc-language' class='sfc-select' style='max-width:220px'><option value='en'>English</option><option value='ur'>Urdu / اردو</option><option value='ps'>Pashto / پښتو</option></select></div>",
      "  <div class='sfc-workspace'>",
      "   <section class='sfc-panel'>",
      "    <h2>Your lecture material</h2>",
      "    <p class='sfc-help'>Choose a lecture already on the website, or paste your own transcript and notes below.</p>",
      "    <label class='sfc-label' for='sfc-lecture'>SELECT A WEBSITE LECTURE</label>",
      "    <select id='sfc-lecture' class='sfc-select'><option value=''>Choose a lecture (optional)</option></select>",
      "    <label class='sfc-label' for='sfc-topic'>TOPIC OR LECTURE TITLE</label>",
      "    <input id='sfc-topic' class='sfc-input' type='text' maxlength='160' placeholder='e.g. Cell division'>",
      "    <label class='sfc-label' for='sfc-notes'>PASTE YOUR NOTES OR TRANSCRIPT</label>",
      "    <textarea id='sfc-notes' class='sfc-textarea' maxlength='20000' placeholder='Paste your lecture transcript, class notes, definitions, or key points here...'></textarea>",
      "    <label class='sfc-label' for='sfc-text-file'>OR LOAD A TEXT FILE</label>",
      "    <input id='sfc-text-file' class='sfc-input' type='file' accept='.txt,.md,.csv,text/plain,text/markdown'>",
      "    <div class='sfc-row'>",
      "     <div><label class='sfc-label' for='sfc-count'>NUMBER OF FLASHCARDS</label><select id='sfc-count' class='sfc-select'><option value='1'>1 flashcard</option><option value='2'>2 flashcards</option><option value='3' selected>3 flashcards</option></select></div>",
      "     <button id='sfc-clear' type='button' class='sfc-btn'>Clear</button>",
      "    </div>",
      "    <button id='sfc-generate' type='button' class='sfc-btn sfc-btn-primary sfc-generate'>Generate Flashcards</button>",
      "    <div id='sfc-status' class='sfc-status'>Choose a website lecture or paste notes, then generate up to three flashcards.</div>",
      "   </section>",
      "   <section class='sfc-panel'>",
      "    <h2>Your flashcards</h2>",
      "    <p class='sfc-help'>Tap Reveal answer on each card to check your understanding.</p>",
      "    <div id='sfc-card-list' class='sfc-card-list'><div class='sfc-empty'>Your flashcards will appear here.<br>Choose 1, 2, or 3 cards and press Generate Flashcards.</div></div>",
      "    <div class='sfc-note'>This free version builds concise revision cards from the notes you provide. It does not connect to Google's private NotebookLM generation service. For accurate cards, include the lesson transcript or detailed notes.</div>",
      "   </section>",
      "  </div>",
      " </main>",
      " <footer class='sfc-footer'><strong>SANAN EDU HUB</strong> · Free notes-based flashcards · No external redirect</footer>",
      "</div>"
    ].join("");

    document.body.appendChild(overlay);
    var languageSelect = overlay.querySelector("#sfc-language");
    var languageService = window.SananStudyLanguage;
    if (languageService) languageSelect.value = languageService.getLanguage();
    languageSelect.addEventListener("change", async function () {
      if (languageService) languageService.setLanguage(languageSelect.value);
      if (!sourceCards.length) return;
      setStatus("Updating flashcards to " + languageSelect.options[languageSelect.selectedIndex].text + "...", "");
      await renderCards(sourceCards);
    });
    overlay.addEventListener("click", function (event) {
      if (event.target.closest("[data-sfc-close]")) hidePage();
      var flip = event.target.closest("[data-sfc-flip]");
      if (flip) {
        var card = flip.closest(".sfc-flashcard");
        if (card) {
          card.classList.toggle("is-flipped");
          flip.textContent = card.classList.contains("is-flipped") ? "Show question" : "Reveal answer";
        }
      }
    });
    overlay.querySelector("#sfc-lecture").addEventListener("change", loadSelectedLecture);
    overlay.querySelector("#sfc-text-file").addEventListener("change", loadTextFile);
    overlay.querySelector("#sfc-generate").addEventListener("click", generateCards);
    overlay.querySelector("#sfc-clear").addEventListener("click", clearForm);
    return overlay;
  }

  function getLectures() {
    try {
      var raw = localStorage.getItem("sanan_edu_lectures");
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }

  function populateLectures() {
    var select = buildOverlay().querySelector("#sfc-lecture");
    var current = select.value;
    var lectures = getLectures();
    select.innerHTML = "<option value=''>Choose a lecture (optional)</option>";
    lectures.forEach(function (lecture, index) {
      if (!lecture || typeof lecture !== "object") return;
      var option = document.createElement("option");
      option.value = String(lecture.id == null ? index : lecture.id);
      option.textContent = String(lecture.title || lecture.topic || ("Lecture " + (index + 1))).slice(0, 120);
      select.appendChild(option);
    });
    if (current) select.value = current;
  }

  function loadSelectedLecture() {
    var overlay = buildOverlay();
    var id = overlay.querySelector("#sfc-lecture").value;
    if (!id) return;
    var lecture = getLectures().find(function (item, index) {
      return String(item && item.id != null ? item.id : index) === id;
    });
    if (!lecture) return;
    overlay.querySelector("#sfc-topic").value = lecture.title || lecture.topic || "";
    var notes = [
      lecture.transcript,
      lecture.description,
      lecture.personalNotes,
      lecture.notes,
      lecture.summary
    ].filter(function (value) { return typeof value === "string" && value.trim(); }).join("\n\n");
    if (notes) overlay.querySelector("#sfc-notes").value = notes.slice(0, 20000);
    setStatus(notes ? "Lecture notes loaded. You can edit them before generating cards." : "This lecture has no transcript or notes saved. Paste the lesson content below.", "");
  }

  function loadTextFile(event) {
    var file = event.target.files && event.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var notes = String(reader.result || "");
      var field = buildOverlay().querySelector("#sfc-notes");
      field.value = (field.value ? field.value + "\n\n" : "") + notes;
      setStatus("Text file loaded. Review the notes and generate your cards.", "ok");
      event.target.value = "";
    };
    reader.onerror = function () {
      setStatus("Could not read that text file. Try another .txt or .md file.", "err");
    };
    reader.readAsText(file);
  }

  function setStatus(message, type) {
    var node = buildOverlay().querySelector("#sfc-status");
    node.className = "sfc-status" + (type ? " " + type : "");
    node.textContent = message;
  }

  function clearForm() {
    var root = buildOverlay();
    root.querySelector("#sfc-lecture").value = "";
    root.querySelector("#sfc-topic").value = "";
    root.querySelector("#sfc-notes").value = "";
    root.querySelector("#sfc-text-file").value = "";
    root.querySelector("#sfc-count").value = "3";
    sourceCards = [];
    root.querySelector("#sfc-card-list").innerHTML = "<div class='sfc-empty'>Your flashcards will appear here.</div>";
    setStatus("Form cleared. Paste notes or choose a lecture to start again.", "");
  }

  async function renderCards(cards) {
    var list = buildOverlay().querySelector("#sfc-card-list");
    sourceCards = Array.isArray(cards) ? cards.slice() : [];
    var service = window.SananStudyLanguage;
    var language = service ? service.getLanguage() : "en";
    var displayCards = sourceCards;
    var translated = true;
    if (service && language !== "en") {
      try { displayCards = await service.translateCards(sourceCards, language); }
      catch (error) { translated = false; setStatus("Translation is unavailable. Showing the English cards instead.", "err"); }
    }
    list.innerHTML = "";
    displayCards.forEach(function (item, index) {
      var card = document.createElement("article");
      card.className = "sfc-flashcard";
      var top = document.createElement("div");
      top.className = "sfc-card-top";
      var category = document.createElement("span");
      category.dir = "auto";
      category.textContent = String(item.category || "Study card");
      var number = document.createElement("span");
      number.className = "sfc-card-number";
      number.textContent = "CARD " + (index + 1) + " / " + cards.length;
      top.appendChild(category);
      top.appendChild(number);

      var question = document.createElement("div");
      question.className = "sfc-card-text sfc-card-question";
      question.dir = "auto";
      question.textContent = String(item.front || "Review the key concept.");
      var answer = document.createElement("div");
      answer.className = "sfc-card-text sfc-card-answer";
      answer.dir = "auto";
      answer.textContent = String(item.back || "Review the supplied notes.");
      var flip = document.createElement("button");
      flip.type = "button";
      flip.className = "sfc-flip";
      flip.setAttribute("data-sfc-flip", "");
      flip.textContent = "Reveal answer";
      card.appendChild(top);
      card.appendChild(question);
      card.appendChild(answer);
      card.appendChild(flip);
      list.appendChild(card);
    });
    return translated;
  }

  async function generateCards() {
    var root = buildOverlay();
    var button = root.querySelector("#sfc-generate");
    var title = root.querySelector("#sfc-topic").value.trim() || "Study topic";
    var notes = root.querySelector("#sfc-notes").value.trim();
    var count = Math.max(1, Math.min(3, Number(root.querySelector("#sfc-count").value) || 3));
    if (!notes) {
      setStatus("Please paste the lecture notes or transcript first. A title alone is not enough for accurate cards.", "err");
      return;
    }
    if (!window.claude || typeof window.claude.use !== "function") {
      setStatus("Please sign in to SANAN EDU HUB first. The free flashcard generator uses your website session.", "err");
      return;
    }

    button.disabled = true;
    button.textContent = "Creating cards...";
    setStatus("Reading your notes and building " + count + " flashcard" + (count === 1 ? "" : "s") + "...", "");
    try {
      var provider = await window.claude.use("sample");
      var prompt = [
        "You are a careful study-card maker. Use only the source notes. Do not add facts that are not supported by the notes.",
        "Lecture title: " + title,
        "Topic: " + title,
        "Description: Notes supplied by the student.",
        "Transcript/notes: " + notes.slice(0, 18000),
        "Overall difficulty: Medium.",
        "Create exactly " + count + " distinct flashcards and exactly " + count + " distinct multiple-choice quiz questions.",
        "Each flashcard front must be a clear question of at most 18 words. Its back must answer from the supplied notes in no more than 35 words.",
        "Return ONLY valid JSON with these keys and structures: {\"summary\":\"\",\"keyConcepts\":[],\"flashcards\":[{\"front\":\"\",\"back\":\"\",\"category\":\"\",\"difficulty\":\"Medium\",\"mnemonic\":\"\"}],\"quiz\":[]}.",
        "The flashcards array must contain exactly " + count + " objects. The quiz array may contain " + count + " objects."
      ].join("\n");
      var result = await provider.json(prompt);
      if (!result || !Array.isArray(result.flashcards) || result.flashcards.length < 1) {
        throw new Error((result && result.notice) || "These notes are too short to build reliable flashcards. Paste a few more sentences and try again.");
      }
      var made = result.flashcards.slice(0, count);
      var translated = await renderCards(made);
      setStatus(made.length + " flashcard" + (made.length === 1 ? "" : "s") + " created from your notes." + (made.length < count ? " That is all your notes support without repeating themselves; paste more text for more cards." : "") + (translated ? "" : " Translation is unavailable, so English is shown.") + " Free, no API key used.", translated ? "ok" : "err");
    } catch (error) {
      setStatus(error && error.message ? error.message : "Flashcards could not be generated. Please try again.", "err");
    } finally {
      button.disabled = false;
      button.textContent = "Generate Flashcards";
    }
  }

  function showPage() {
    buildOverlay().classList.add("is-open");
    populateLectures();
  }

  function hidePage() {
    if (overlay) overlay.classList.remove("is-open");
  }

  function makeNavButton(mobile) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = mobile
      ? "sfc-nav flex flex-col items-center gap-0.5 text-[10px] font-semibold py-1 px-1.5 rounded-lg text-slate-400 hover:text-cyan-300"
      : "sfc-nav flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all text-slate-400 hover:text-slate-200 hover:bg-slate-800/40";
    button.setAttribute("aria-label", "Open Quick Cards");
    button.setAttribute("title", "Quick Cards");
    button.innerHTML = mobile
      ? "<span style='font-size:17px;line-height:18px'>▤</span><span>Quick Cards</span>"
      : "<span style='width:18px;height:18px;border-radius:6px;background:linear-gradient(145deg,#0891b2,#6366f1);display:grid;place-items:center;color:white;font-size:12px'>▤</span><span>Quick Cards</span>";
    button.addEventListener("click", showPage);
    return button;
  }

  function injectNavButtons() {
    var header = document.querySelector("#root header");
    if (!header) return;
    var desktopNav = header.querySelector("nav");
    if (desktopNav && !desktopNav.querySelector("[data-sfc-nav='desktop']")) {
      var desktopButton = makeNavButton(false);
      desktopButton.setAttribute("data-sfc-nav", "desktop");
      desktopNav.appendChild(desktopButton);
    }
    var mobileNavs = Array.prototype.slice.call(header.querySelectorAll("div"));
    var mobileNav = mobileNavs.find(function (node) {
      return node.classList.contains("md:hidden") && node.querySelectorAll("button").length >= 4;
    });
    if (mobileNav && !mobileNav.querySelector("[data-sfc-nav='mobile']")) {
      var mobileButton = makeNavButton(true);
      mobileButton.setAttribute("data-sfc-nav", "mobile");
      mobileNav.appendChild(mobileButton);
    }
  }

  function boot() {
    injectNavButtons();
    var root = document.getElementById("root");
    var observer = new MutationObserver(function () { injectNavButtons(); });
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