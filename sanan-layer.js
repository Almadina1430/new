/* SANAN EDU HUB – Supabase layer
 * Loads BEFORE the compiled app. It
 *  1. fills the app's storage with shared lectures from Supabase,
 *  2. syncs administrator changes back to Supabase,
 *  3. keeps each member's notes / progress / stats private to them,
 *  4. provides sign-in, account menu, admin panel (lectures + members),
 *  5. uploads videos to Supabase Storage,
 *  6. gives the AI features a working backend (/api/ai).
 * Real security lives in Supabase Row Level Security (see supabase/setup.sql);
 * hiding buttons here is only for convenience.
 */
(function () {
  "use strict";

  var CFG = window.SANAN_CONFIG || {};
  var KEY_LEC = "sanan_edu_lectures";
  var KEY_STATS = "sanan_edu_user_stats";
  var KEY_PROG = "sanan_progress_local";
  var KEY_RANK = "sanan_leaderboard_state";
  var BUCKET = "sanan-media";
  var MAX_MB = Number(CFG.MAX_UPLOAD_MB) || 50;

  var configured = !!(CFG.SUPABASE_URL && CFG.SUPABASE_KEY && String(CFG.SUPABASE_KEY).indexOf("PASTE_") !== 0 && window.supabase);
  var rawSet = Storage.prototype.setItem;

  var S = (window.SANAN = {
    configured: configured,
    isAdmin: false,
    user: null,
    profile: null,
    sb: null,
    ready: null,
    toast: toast,
    uploadVideo: uploadVideo,
    getVideoMetadata: getVideoMetadata,
    buildStudyPack: buildStudyPack,
    renderLectureExtras: renderLectureExtras,
    makeVideoThumbnail: makeVideoThumbnail,
    uploadVideoThumbnail: uploadVideoThumbnail,
    recordQuizResult: recordQuizResult,
    openLeaderboard: openLeaderboard,
  });
  Object.defineProperty(S, "canEdit", { get: function () { return configured && S.isAdmin; } });

  var sb = null;
  var session = null;

  // Founder voice playback. The sample and model stay in private Supabase storage.
  var sananVoiceAudio = null;
  var sananVoiceUrl = null;
  var sananVoiceRun = 0;
  var sananVoiceReject = null;

  function stopSananVoice() {
    sananVoiceRun++;
    if (sananVoiceReject) {
      var reject = sananVoiceReject;
      sananVoiceReject = null;
      reject(new Error("Voice playback stopped."));
    }
    if (sananVoiceAudio) {
      sananVoiceAudio.onended = null;
      sananVoiceAudio.onerror = null;
      try { sananVoiceAudio.pause(); sananVoiceAudio.removeAttribute("src"); sananVoiceAudio.load(); } catch (e) {}
      sananVoiceAudio = null;
    }
    if (sananVoiceUrl) {
      try { URL.revokeObjectURL(sananVoiceUrl); } catch (e) {}
      sananVoiceUrl = null;
    }
  }

  async function speakSananVoice(text) {
    stopSananVoice();
    var run = sananVoiceRun;
    if (!session || !session.access_token) throw new Error("Sign in to hear the founder voice.");
    var response = await fetch("/api/voice?action=speak", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + session.access_token,
        "apikey": CFG.SUPABASE_KEY || "",
        "x-supabase-key": CFG.SUPABASE_KEY || "",
        "x-supabase-url": CFG.SUPABASE_URL || ""
      },
      body: JSON.stringify({ action: "speak", text: String(text || "") })
    });
    if (run !== sananVoiceRun) throw new Error("Voice playback stopped.");
    if (!response.ok) {
      var errorData = {};
      try { errorData = await response.json(); } catch (e) {}
      throw new Error(errorData.error || "Founder voice is not available.");
    }
    var blob = await response.blob();
    if (run !== sananVoiceRun) throw new Error("Voice playback stopped.");
    sananVoiceUrl = URL.createObjectURL(blob);
    sananVoiceAudio = new Audio(sananVoiceUrl);
    var audio = sananVoiceAudio;
    return new Promise(function (resolve, reject) {
      sananVoiceReject = reject;
      function finish(error) {
        if (audio !== sananVoiceAudio) return;
        sananVoiceReject = null;
        audio.onended = null;
        audio.onerror = null;
        sananVoiceAudio = null;
        try { audio.pause(); audio.removeAttribute("src"); audio.load(); } catch (e) {}
        if (sananVoiceUrl) {
          try { URL.revokeObjectURL(sananVoiceUrl); } catch (e) {}
          sananVoiceUrl = null;
        }
        if (error) reject(error);
        else resolve();
      }
      audio.onended = function () { finish(); };
      audio.onerror = function () { finish(new Error("Founder voice audio could not be played.")); };
      audio.play().catch(function (error) { finish(error || new Error("Audio playback was blocked by the browser.")); });
    });
  }

  S.voice = { speak: speakSananVoice, stop: stopSananVoice };
  var progress = { notes: {}, mastered: {} };
  var baseStripped = new Map(); // lecture id -> JSON of last shared version
  var baseNotes = {};           // lecture id -> shared "personalNotes" text
  var remoteIds = new Set();
  var baselineReady = false;
  var pendingList = null, pushTimer = null, userTimer = null;
  var startupNotice = null;
  var rankState = null;
  var rankTimer = null;
  var rankTableAvailable = null;

  /* ------------------------------ helpers ------------------------------ */
  function whenBody(fn) { if (document.body) fn(); else document.addEventListener("DOMContentLoaded", fn); }
  function jget(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function jset(k, v) { try { rawSet.call(localStorage, k, JSON.stringify(v)); } catch (e) {} }
  function rdel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function withTimeout(p, ms) {
    return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error("Server did not respond in time")); }, ms); })]);
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "class") el.className = attrs[k];
      else if (k === "text") el.textContent = attrs[k];
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== false && attrs[k] != null) el.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return el;
  }
  function pathFromUrl(u) {
    var m = /\/storage\/v1\/object\/(?:public|sign)\/sanan-media\/(.+?)(?:\?|$)/.exec(u || "");
    return m ? decodeURIComponent(m[1]) : null;
  }
  function sortKey(id) { var n = Number(String(id).split("_").pop()); return n > 1e12 ? n : Date.now(); }
  function niceError(e) {
    var m = (e && (e.message || e.error_description)) || String(e || "Something went wrong");
    if (/relation .* does not exist|schema cache|PGRST20[45]/i.test(m)) return "The database is not set up yet. Run supabase/setup.sql in the Supabase SQL Editor.";
    if (/Invalid login/i.test(m)) return "Wrong email or password.";
    if (/Email not confirmed/i.test(m)) return "Please confirm your email first (check your inbox), then sign in.";
    if (/already registered/i.test(m)) return "An account with this email already exists. Try signing in.";
    if (/row-level security|violates row-level/i.test(m)) return "You don't have permission to do that.";
    return m;
  }

  /* ---------------------- video metadata and thumbnails ---------------------- */
  var youtubeApiPromise = null;
  function youtubeVideoId(url) {
    var match = String(url || "").match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/))([A-Za-z0-9_-]{11})/);
    return match ? match[1] : null;
  }
  function formatVideoDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return null;
    var total = Math.floor(seconds);
    var hours = Math.floor(total / 3600);
    var minutes = Math.floor((total % 3600) / 60);
    var secs = total % 60;
    return hours
      ? hours + ":" + String(minutes).padStart(2, "0") + ":" + String(secs).padStart(2, "0")
      : minutes + ":" + String(secs).padStart(2, "0");
  }
  async function getVideoMetadata(source, type) {
    var info = await getVideoMetadataBase(source, type);
    var Study = window.SananStudy;
    if (!info.durationSeconds && info.duration && Study) info.durationSeconds = Study.durationToSeconds(info.duration);
    if (!info.durationSeconds && Study && source && typeof source !== "string" && typeof source.size === "number") {
      var sec = await Study.probeDuration(source); // read it from the audio track instead
      if (sec) { info.durationSeconds = sec; info.duration = formatVideoDuration(sec); }
    }
    return info;
  }

  function makeVideoThumbnail(title, topic, template) {
    function xml(value) {
      return String(value || "").replace(/[&<>"']/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c];
      });
    }
    var seed = String(title || "Lecture") + String(topic || "");
    var hash = 0;
    for (var i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    var hue = template && template.hue != null && template.id && template.id !== "general" ? template.hue : hash % 360;
    var icon = template && template.icon ? xml(template.icon) : "";
    var first = xml(String(title || "Lecture").slice(0, 34));
    var second = xml(String(topic || "SANAN EDU HUB").slice(0, 42));
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270" viewBox="0 0 480 270">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(' + hue + ',70%,22%)"/><stop offset="1" stop-color="#07111f"/></linearGradient></defs>' +
      '<rect width="480" height="270" fill="url(#g)"/><circle cx="420" cy="38" r="110" fill="hsl(' + ((hue + 45) % 360) + ',80%,55%)" opacity=".16"/>' +
      '<path d="M0 220 L480 90 L480 270 L0 270Z" fill="#020617" opacity=".42"/>' +
      '<rect x="28" y="32" width="5" height="202" rx="2" fill="#67e8f9"/>' +
      '<text x="52" y="66" fill="#67e8f9" font-family="Arial,sans-serif" font-size="13" font-weight="700" letter-spacing="2">SANAN EDU HUB</text>' +
      '<text x="52" y="132" fill="#f8fafc" font-family="Arial,sans-serif" font-size="25" font-weight="700" textLength="390" lengthAdjust="spacingAndGlyphs">' + first + '</text>' +
      '<text x="52" y="166" fill="#cbd5e1" font-family="Arial,sans-serif" font-size="14" textLength="370" lengthAdjust="spacingAndGlyphs">' + second + '</text>' +
      '<text x="52" y="225" fill="#94a3b8" font-family="Arial,sans-serif" font-size="11" letter-spacing="2">LECTURE VIDEO</text>' +
      (icon ? '<text x="392" y="72" font-size="44">' + icon + '</text>' : '') + '</svg>';
    return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
  }
  function ensureYouTubeApi() {
    if (window.YT && window.YT.Player) return Promise.resolve(true);
    if (youtubeApiPromise) return youtubeApiPromise;
    youtubeApiPromise = new Promise(function (resolve) {
      var settled = false;
      var oldReady = window.onYouTubeIframeAPIReady;
      function done(ok) {
        if (settled) return;
        settled = true;
        resolve(!!ok);
      }
      window.onYouTubeIframeAPIReady = function () {
        if (typeof oldReady === "function") { try { oldReady(); } catch (_) {} }
        done(!!(window.YT && window.YT.Player));
      };
      var script = document.querySelector('script[src*="youtube.com/iframe_api"]');
      if (!script) {
        script = document.createElement("script");
        script.src = "https://www.youtube.com/iframe_api";
        script.onerror = function () { done(false); };
        document.head.appendChild(script);
      }
      setTimeout(function () { done(!!(window.YT && window.YT.Player)); }, 10000);
    });
    return youtubeApiPromise;
  }
  async function getYouTubeDuration(url) {
    var id = youtubeVideoId(url);
    if (!id || !(await ensureYouTubeApi())) return null;
    return new Promise(function (resolve) {
      var host = document.createElement("div");
      host.style.cssText = "position:fixed;left:-10000px;top:0;width:200px;height:200px;overflow:hidden";
      document.body.appendChild(host);
      var player = null, timer = null, settled = false;
      function finish(seconds) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { if (player && player.destroy) player.destroy(); } catch (_) {}
        if (host.parentNode) host.parentNode.removeChild(host);
        resolve(seconds > 0 ? seconds : null);
      }
      function poll() {
        if (settled) return;
        try {
          var duration = player && player.getDuration ? player.getDuration() : 0;
          if (duration > 0) return finish(duration);
        } catch (_) {}
        timer = setTimeout(poll, 500);
      }
      timer = setTimeout(function () { finish(null); }, 10000);
      try {
        player = new window.YT.Player(host, {
          width: "200",
          height: "200",
          videoId: id,
          playerVars: { controls: 0, playsinline: 1, rel: 0 },
          events: {
            onReady: function (event) {
              try { event.target.cueVideoById(id); } catch (_) {}
              poll();
            },
            onStateChange: poll,
            onError: function () { finish(null); }
          }
        });
      } catch (_) { finish(null); }
    });
  }
  async function getVideoMetadataBase(source, type) {
    if (type === "youtube") {
      var id = youtubeVideoId(source);
      var seconds = await getYouTubeDuration(source);
      return {
        duration: formatVideoDuration(seconds),
        durationSeconds: seconds,
        thumbnail: id ? "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" : null
      };
    }
    return new Promise(function (resolve) {
      var isFile = source && typeof source !== "string" && typeof source.size === "number";
      var url = isFile ? URL.createObjectURL(source) : String(source || "");
      var video = document.createElement("video");
      var duration = null, durationSeconds = null, thumbnail = null, timer = null, settled = false;
      video.preload = "auto";
      video.muted = true;
      video.playsInline = true;
      if (!isFile && url && !url.startsWith("blob:") && !url.startsWith("data:")) video.crossOrigin = "anonymous";
      function capture() {
        if (thumbnail || !video.videoWidth || !video.videoHeight) return;
        try {
          var canvas = document.createElement("canvas");
          var width = 480;
          var height = Math.max(1, Math.round(width * video.videoHeight / video.videoWidth));
          canvas.width = width;
          canvas.height = height;
          var ctx = canvas.getContext("2d");
          ctx.drawImage(video, 0, 0, width, height);
          thumbnail = canvas.toDataURL("image/jpeg", 0.68);
        } catch (_) { thumbnail = null; }
      }
      function finish() {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { video.pause(); video.removeAttribute("src"); video.load(); } catch (_) {}
        if (isFile) URL.revokeObjectURL(url);
        resolve({ duration: duration, durationSeconds: durationSeconds, thumbnail: thumbnail });
      }
      video.addEventListener("loadedmetadata", function () {
        duration = formatVideoDuration(video.duration);
        durationSeconds = isFinite(video.duration) && video.duration > 0 ? video.duration : null;
        if (video.duration > 1) {
          try { video.currentTime = Math.min(1, video.duration / 2); } catch (_) {}
        }
      });
      video.addEventListener("seeked", function () { capture(); finish(); });
      video.addEventListener("loadeddata", function () {
        capture();
        finish();
      });
      video.addEventListener("error", finish);
      timer = setTimeout(finish, 15000);
      if (!url) return finish();
      video.src = url;
      try { video.load(); } catch (_) { finish(); }
    });
  }

  /* ----------------------- per-user progress overlay ----------------------- */
  function strip(l) {
    var c = Object.assign({}, l);
    c.flashcards = (l.flashcards || []).map(function (f) { var r = Object.assign({}, f); delete r.mastered; return r; });
    if (c.thumbnailPath) delete c.thumbnail;
    if (baseNotes[l.id] !== undefined) c.personalNotes = baseNotes[l.id];
    return c;
  }
  function overlay(list) {
    return list.map(function (l) {
      var c = Object.assign({}, l);
      if (progress.notes[l.id] !== undefined) c.personalNotes = progress.notes[l.id];
      c.flashcards = (l.flashcards || []).map(function (f) { return progress.mastered[f.id] ? Object.assign({}, f, { mastered: true }) : f; });
      return c;
    });
  }
  function extractProgress(list) {
    var notes = {}, mastered = {};
    list.forEach(function (l) {
      if (l.id in baseNotes && l.personalNotes !== baseNotes[l.id]) notes[l.id] = l.personalNotes || "";
      (l.flashcards || []).forEach(function (f) { if (f.mastered) mastered[f.id] = 1; });
    });
    return { notes: notes, mastered: mastered };
  }

  /* ----------------------- storage interception ----------------------- */
  Storage.prototype.setItem = function (k, v) {
    rawSet.call(this, k, v);
    try { if (this === window.localStorage) onWrite(k, v); } catch (e) { console.warn("[SANAN]", e); }
  };

  function onWrite(k, v) {
    if (!configured || !sb) return;
    if (k === KEY_LEC) handleLectures(JSON.parse(v));
    else if (k === KEY_STATS && session) scheduleUser();
  }

  function handleLectures(list) {
    if (!Array.isArray(list)) return;
    var p = extractProgress(list);
    if (JSON.stringify(p) !== JSON.stringify(progress)) {
      progress = p; jset(KEY_PROG, p);
      if (session) scheduleUser();
    }
    if (session && rankState) updateRankMastery(p);
    if (!S.isAdmin) return;
    if (!baselineReady) { // database was empty: treat the built-in samples as already "known"
      list.forEach(function (l) { baseStripped.set(l.id, JSON.stringify(strip(l))); baseNotes[l.id] = l.personalNotes; });
      baselineReady = true;
      return;
    }
    pendingList = list;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(pushLectures, 700);
  }

  async function pushLectures() {
    var list = pendingList || [];
    var fresh = [], existing = [], done = [];
    list.forEach(function (l) {
      var st = strip(l), js = JSON.stringify(st);
      if (baseStripped.get(l.id) === js) return;
      var videoPath = pathFromUrl(l.videoUrl);
      var sharedData = Object.assign({}, st);
      if (videoPath) delete sharedData.videoUrl; // Never expose a signed video URL through the public lecture catalogue.
      if (sharedData.thumbnailPath) delete sharedData.thumbnail;
      var row = { id: l.id, title: l.title || "Untitled", data: sharedData, video_path: videoPath, updated_at: new Date().toISOString() };
      if (remoteIds.has(l.id)) existing.push(row); else { row.sort_order = sortKey(l.id); fresh.push(row); }
      done.push({ id: l.id, js: js, notes: st.personalNotes });
    });
    if (!done.length) return;
    try {
      if (existing.length) { var a = await sb.from("sanan_lectures").upsert(existing); if (a.error) throw a.error; }
      if (fresh.length) { var b = await sb.from("sanan_lectures").upsert(fresh); if (b.error) throw b.error; }
      done.forEach(function (d) { baseStripped.set(d.id, d.js); baseNotes[d.id] = d.notes; remoteIds.add(d.id); });
      toast("Saved to the cloud ✓");
    } catch (e) {
      console.error("[SANAN] save failed", e);
      toast("Could not save: " + niceError(e), "error");
    }
  }

  function scheduleUser() { clearTimeout(userTimer); userTimer = setTimeout(saveUser, 1500); }
  async function saveUser() {
    if (!session) return;
    var r = await sb.from("sanan_user_data").upsert({ user_id: session.user.id, stats: jget(KEY_STATS, null), progress: progress, updated_at: new Date().toISOString() });
    if (r.error) console.warn("[SANAN] progress not saved", r.error.message);
  }

  /* ----------------------------- start-up ----------------------------- */
  async function boot() {
    sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    S.sb = sb;
    sb.auth.onAuthStateChange(function (event) {
      if (event === "PASSWORD_RECOVERY") whenBody(openReset);
      if (event === "SIGNED_OUT" && session) {
        try { sessionStorage.removeItem("sanan_welcome_shown"); sessionStorage.removeItem("sanan_talking_welcome_shown"); } catch (e) {}
        location.reload();
      }
    });
    var g = await sb.auth.getSession();
    session = g.data && g.data.session;
    if (session) S.user = session.user;

    var res = await Promise.all([
      sb.from("sanan_lectures").select("id,title,data,video_path,sort_order").order("sort_order", { ascending: false }),
      session ? sb.from("sanan_profiles").select("*").eq("id", session.user.id).maybeSingle() : Promise.resolve(null),
      session ? sb.from("sanan_user_data").select("stats,progress").eq("user_id", session.user.id).maybeSingle() : Promise.resolve(null),
    ]);
    var lec = res[0], prof = res[1], ud = res[2];

    if (prof && prof.data) {
      S.profile = prof.data;
      if (prof.data.blocked) {
        await sb.auth.signOut(); session = null; S.user = null; S.profile = null;
        startupNotice = ["This account has been blocked by an administrator.", "error"];
      } else S.isAdmin = prof.data.role === "admin";
    } else if (session) {
      startupNotice = ["Signed in, but no profile was found. Run supabase/setup.sql, then sign in again.", "error"];
    }

    var remoteProg = ud && ud.data && ud.data.progress;
    progress = normProgress(session && remoteProg ? remoteProg : jget(KEY_PROG, null));
    if (session) await loadRankState();
    if (session && ud && ud.data && ud.data.stats) rawSet.call(localStorage, KEY_STATS, JSON.stringify(ud.data.stats));

    if (lec.error) {
      console.error("[SANAN] could not load lectures:", lec.error);
      startupNotice = startupNotice || [niceError(lec.error), "error"];
      return; // keep whatever the app had locally
    }
    var rows = lec.data || [];
    rows.forEach(function (r) { remoteIds.add(r.id); });
    if (rows.length) {
      var list = await Promise.all(rows.map(async function (r) {
        var item = Object.assign({}, r.data, { id: r.id });
        if (r.video_path) {
          item.videoUrl = "";
          if (session) {
            var signed = await sb.storage.from(BUCKET).createSignedUrl(r.video_path, 86400);
            if (!signed.error && signed.data) item.videoUrl = signed.data.signedUrl;
          }
        }
        if (item.thumbnailPath && session) {
          var thumb = await sb.storage.from(BUCKET).createSignedUrl(item.thumbnailPath, 86400);
          if (!thumb.error && thumb.data) item.thumbnail = thumb.data.signedUrl;
        }
        return item;
      }));
      list.forEach(function (l) { baseNotes[l.id] = l.personalNotes; });          // shared notes first…
      list.forEach(function (l) { baseStripped.set(l.id, JSON.stringify(strip(l))); }); // …then the comparison snapshot
      baselineReady = true;
      rawSet.call(localStorage, KEY_LEC, JSON.stringify(overlay(list)));
    } else {
      rdel(KEY_LEC); // let the app show its built-in sample lectures
    }
  }
  function normProgress(p) { p = p || {}; return { notes: p.notes || {}, mastered: p.mastered || {} }; }

  function rankStorageKey() { return session ? KEY_RANK + "_" + session.user.id : KEY_RANK; }
  function persistRankState() {
    if (!session || !rankState) return;
    try { rawSet.call(localStorage, rankStorageKey(), JSON.stringify(rankState)); } catch (_) {}
  }
  function hydrateRankRow(row, local) {
    var count = Number(row.quizzes_completed) || 0;
    var serverPoints = Number(row.points) || 0;
    var useLocal = local && Number(local.points) >= serverPoints;
    var currentMastered = Object.keys(progress.mastered || {}).filter(function (id) { return !!progress.mastered[id]; });
    return {
      points: useLocal ? Number(local.points) || 0 : serverPoints,
      quizzesCompleted: useLocal ? Number(local.quizzesCompleted) || 0 : count,
      totalScore: useLocal ? Number(local.totalScore) || 0 : (Number(row.average_score) || 0) * count,
      cardsMastered: useLocal ? Number(local.cardsMastered) || 0 : Number(row.cards_mastered) || 0,
      displayName: String((useLocal && local.displayName) || row.display_name || "Student").slice(0, 24),
      masteredIds: local && Array.isArray(local.masteredIds) ? local.masteredIds : currentMastered
    };
  }
  async function loadRankState() {
    if (!session || !sb) return false;
    var local = null;
    try { local = JSON.parse(localStorage.getItem(rankStorageKey()) || "null"); } catch (_) {}
    try {
      var result = await sb.from("sanan_leaderboard")
        .select("user_id,display_name,points,quizzes_completed,average_score,cards_mastered")
        .eq("user_id", session.user.id).maybeSingle();
      if (result.error) { rankTableAvailable = false; rankState = local; return false; }
      rankTableAvailable = true;
      rankState = result.data ? hydrateRankRow(result.data, local) : null;
      if (rankState) persistRankState();
      else rdel(rankStorageKey());
      return true;
    } catch (_) {
      rankState = local;
      return false;
    }
  }
  async function syncRankRow() {
    if (!session || !rankState || !sb) return { error: new Error("Sign in and join the leaderboard first.") };
    var payload = {
      user_id: session.user.id,
      display_name: rankState.displayName,
      points: Math.max(0, Math.round(rankState.points || 0)),
      quizzes_completed: Math.max(0, Math.round(rankState.quizzesCompleted || 0)),
      average_score: rankState.quizzesCompleted ? Math.round((rankState.totalScore / rankState.quizzesCompleted) * 100) / 100 : 0,
      cards_mastered: Math.max(0, Math.round(rankState.cardsMastered || 0)),
      updated_at: new Date().toISOString()
    };
    var result = await sb.from("sanan_leaderboard").upsert(payload, { onConflict: "user_id" });
    if (!result.error) { rankTableAvailable = true; persistRankState(); }
    return result;
  }
  function queueRankSync() {
    clearTimeout(rankTimer);
    rankTimer = setTimeout(function () {
      syncRankRow().then(function (r) {
        if (r && r.error) console.warn("[SANAN] leaderboard update failed:", r.error.message);
      });
    }, 650);
  }
  function recordQuizResult(score) {
    if (!session || !rankState) return;
    var value = Number(score);
    if (!Number.isFinite(value)) return;
    value = Math.max(0, Math.min(100, Math.round(value)));
    rankState.quizzesCompleted += 1;
    rankState.totalScore += value;
    rankState.points += 10 + value;
    persistRankState();
    queueRankSync();
  }
  function updateRankMastery(nextProgress) {
    var current = Object.keys(nextProgress.mastered || {}).filter(function (id) { return !!nextProgress.mastered[id]; });
    var known = new Set(rankState.masteredIds || []);
    var added = current.filter(function (id) { return !known.has(id); });
    if (added.length) {
      rankState.points += added.length * 2;
      added.forEach(function (id) { known.add(id); });
    }
    rankState.masteredIds = Array.from(known);
    rankState.cardsMastered = current.length;
    if (added.length || rankState._lastMasteredCount !== current.length) {
      rankState._lastMasteredCount = current.length;
      persistRankState();
      queueRankSync();
    }
  }
  function cleanRankName(value) {
    return String(value || "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 24);
  }
  function openLeaderboard() {
    if (!session) { toast("Please sign in to view the student leaderboard.", "error"); openAuth("in"); return; }
    var body = h("div"), view = modal("Student Leaderboard", true, body);
    async function draw() {
      body.innerHTML = "";
      body.appendChild(h("p", { style: "color:#94a3b8;font-size:12px;line-height:1.6;margin-bottom:12px", text: "Compete with students who choose to participate. Only your chosen display name and learning scores appear here. Your email, notes, and private learning data stay hidden." }));
      var result = await sb.from("sanan_leaderboard")
        .select("user_id,display_name,points,quizzes_completed,average_score,cards_mastered,updated_at")
        .order("points", { ascending: false })
        .order("average_score", { ascending: false })
        .limit(1000);
      if (result.error) {
        rankTableAvailable = false;
        body.appendChild(h("div", { class: "sn-msg err", text: "Leaderboard setup is required. In your GitHub repository, open supabase/leaderboard.sql, copy the SQL, paste it into Supabase SQL Editor, and run it once. Your existing accounts, uploads, and progress will remain unchanged." }));
        return;
      }
      rankTableAvailable = true;
      var rows = result.data || [];
      var mine = rows.find(function (row) { return row.user_id === session.user.id; });
      if (mine) {
        var local = null;
        try { local = JSON.parse(localStorage.getItem(rankStorageKey()) || "null"); } catch (_) {}
        rankState = hydrateRankRow(mine, local);
        persistRankState();
        var place = rows.findIndex(function (row) { return row.user_id === session.user.id; }) + 1;
        body.appendChild(h("div", { style: "border:1px solid rgba(34,211,238,.35);background:rgba(8,47,73,.35);border-radius:14px;padding:14px;margin-bottom:14px" },
          h("div", { style: "font-size:11px;color:#67e8f9;font-weight:800;letter-spacing:.08em", text: "YOUR POSITION" }),
          h("div", { style: "font-size:24px;font-weight:900;color:#f8fafc;margin-top:3px", text: "#" + place + "  ·  " + Number(mine.points || 0).toLocaleString() + " XP" }),
          h("div", { style: "font-size:12px;color:#cbd5e1;margin-top:4px", text: (mine.quizzes_completed || 0) + " quizzes · " + Number(mine.average_score || 0).toFixed(1) + "% average · " + (mine.cards_mastered || 0) + " cards mastered" })));
      } else {
        rankState = null;
        var nameInput = h("input", { class: "sn-in", type: "text", maxlength: "24", value: (S.profile && S.profile.full_name) || (session.user.email || "").split("@")[0] || "Student", placeholder: "Choose a display name" });
        var joinMessage = h("div");
        var joinButton = h("button", { class: "sn-btn sn-green", type: "button", style: "margin-top:10px", text: "Join leaderboard", onclick: async function () {
          var displayName = cleanRankName(nameInput.value);
          if (displayName.length < 2) { joinMessage.innerHTML = ""; joinMessage.appendChild(h("div", { class: "sn-msg err", text: "Choose a display name with at least 2 characters." })); return; }
          var masteredIds = Object.keys(progress.mastered || {}).filter(function (id) { return !!progress.mastered[id]; });
          rankState = { points: masteredIds.length * 2, quizzesCompleted: 0, totalScore: 0, cardsMastered: masteredIds.length, displayName: displayName, masteredIds: masteredIds, _lastMasteredCount: masteredIds.length };
          var saved = await syncRankRow();
          if (saved.error) {
            rankState = null;
            joinMessage.innerHTML = "";
            joinMessage.appendChild(h("div", { class: "sn-msg err", text: "Could not join the leaderboard. Please try again." }));
            return;
          }
          toast("You joined the leaderboard.");
          draw();
        } });
        body.appendChild(h("div", { style: "border:1px solid #334155;background:#0b1320;border-radius:14px;padding:14px;margin-bottom:14px" },
          h("div", { style: "font-size:14px;font-weight:800;color:#f8fafc;margin-bottom:6px", text: "Join the student leaderboard" }),
          h("p", { style: "font-size:11px;color:#94a3b8;line-height:1.5;margin-bottom:10px", text: "Use a nickname if you prefer. Do not enter your email or phone number. Joining is optional." }),
          nameInput, joinButton, joinMessage));
      }
      body.appendChild(h("div", { style: "font-size:11px;color:#94a3b8;margin:8px 0 10px", text: "Scoring: 10 XP for each completed quiz, plus your quiz percentage. Earn 2 XP the first time you master each flashcard." }));
      if (mine) {
        var editName = h("input", { class: "sn-in", type: "text", maxlength: "24", value: rankState.displayName, placeholder: "Display name" });
        var manage = h("div", { style: "display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px" });
        manage.appendChild(editName);
        manage.appendChild(h("button", { class: "sn-btn", type: "button", text: "Save name", onclick: async function () {
          var displayName = cleanRankName(editName.value);
          if (displayName.length < 2) return toast("Display name must contain at least 2 characters.", "error");
          rankState.displayName = displayName;
          var saved = await syncRankRow();
          if (saved.error) return toast("Could not update your display name.", "error");
          toast("Display name updated.");
          draw();
        } }));
        manage.appendChild(h("button", { class: "sn-btn sn-danger", type: "button", text: "Leave leaderboard", onclick: async function () {
          if (!confirm("Leave the leaderboard? Your private learning progress will not be deleted.")) return;
          var removed = await sb.from("sanan_leaderboard").delete().eq("user_id", session.user.id);
          if (removed.error) return toast("Could not leave the leaderboard.", "error");
          rankState = null;
          rdel(rankStorageKey());
          draw();
        } }));
        body.appendChild(manage);
      }
      body.appendChild(h("h3", { style: "font-size:14px;font-weight:800;color:#e2e8f0;margin:14px 0 8px", text: "Top students" }));
      var list = h("div", { style: "display:flex;flex-direction:column;gap:7px" });
      rows.slice(0, 50).forEach(function (row, index) {
        var isMe = row.user_id === session.user.id;
        list.appendChild(h("div", { style: "display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;background:" + (isMe ? "rgba(8,145,178,.18)" : "#0b1320") + ";border:1px solid " + (isMe ? "rgba(34,211,238,.45)" : "#1e293b") },
          h("div", { style: "width:30px;flex:0 0 30px;font-weight:900;color:" + (index < 3 ? "#fbbf24" : "#94a3b8"), text: index === 0 ? "🥇" : index === 1 ? "🥈" : index === 2 ? "🥉" : "#" + (index + 1) }),
          h("div", { style: "flex:1;min-width:0" }, h("div", { style: "font-size:12px;font-weight:800;color:#f1f5f9;overflow-wrap:anywhere", text: row.display_name }), h("div", { style: "font-size:10px;color:#94a3b8", text: (row.quizzes_completed || 0) + " quizzes · " + Number(row.average_score || 0).toFixed(1) + "% average" })),
          h("div", { style: "font-size:12px;font-weight:900;color:#fbbf24;white-space:nowrap", text: Number(row.points || 0).toLocaleString() + " XP" })));
      });
      if (!rows.length) list.appendChild(h("div", { class: "sn-msg ok", text: "No students have joined yet. Be the first!" }));
      body.appendChild(list);
      if (rows.length > 50) body.appendChild(h("p", { style: "font-size:10px;color:#64748b;margin-top:8px", text: "Showing the top 50 students." }));
    }
    draw().catch(function (error) {
      console.error("[SANAN] leaderboard could not load", error);
      body.innerHTML = "";
      body.appendChild(h("div", { class: "sn-msg err", text: "The leaderboard could not load. Please try again." }));
    });
    return view;
  }

  S.ready = (async function () {
    if (!configured) { console.warn("[SANAN] Supabase is not configured – running in local-only mode. Edit config.js."); return; }
    try { await withTimeout(boot(), 7000); }
    catch (e) { console.error("[SANAN] start-up problem", e); startupNotice = ["Could not reach the server (" + niceError(e) + "). Showing offline data.", "error"]; }
  })();

  /* ------------------------------ uploads ------------------------------ */
  async function uploadVideoThumbnail(dataUrl) {
    if (!configured || !S.isAdmin) throw new Error("Only administrators can save video thumbnails.");
    if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) throw new Error("The video thumbnail could not be created.");
    var response = await fetch(dataUrl);
    var blob = await response.blob();
    if (!blob || !blob.size) throw new Error("The video thumbnail is empty.");
    var extension = blob.type === "image/svg+xml" ? "svg" : "jpg";
    var path = "thumbnails/" + Date.now() + "-" + Math.random().toString(36).slice(2, 9) + "." + extension;
    var uploaded = await sb.storage.from(BUCKET).upload(path, blob, {
      contentType: blob.type || (extension === "svg" ? "image/svg+xml" : "image/jpeg"),
      cacheControl: "31536000",
      upsert: false
    });
    if (uploaded.error) throw new Error(niceError(uploaded.error));
    var signed = await sb.storage.from(BUCKET).createSignedUrl(path, 86400);
    if (signed.error || !signed.data) throw new Error(niceError(signed.error || "Could not create a secure thumbnail link."));
    return { path: path, url: signed.data.signedUrl };
  }

  async function uploadVideo(file) {
    if (!configured) return URL.createObjectURL(file); // old local-only behaviour
    if (!S.isAdmin) throw new Error("Only administrators can upload videos.");
    if (file.size > MAX_MB * 1024 * 1024) throw new Error("This video is " + (file.size / 1048576).toFixed(0) + " MB. The limit is " + MAX_MB + " MB. Upload it to YouTube (unlisted) and paste the link instead.");
    var safe = file.name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").slice(-80);
    var path = "videos/" + Date.now() + "-" + safe;
    var r = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type || "video/mp4", cacheControl: "31536000", upsert: false });
    if (r.error) throw new Error(niceError(r.error));
    var signed = await sb.storage.from(BUCKET).createSignedUrl(path, 86400);
    if (signed.error || !signed.data) throw new Error(niceError(signed.error || "Could not create a secure video link."));
    return signed.data.signedUrl;
  }

  /* --------------------------------- AI --------------------------------- */
  async function callAI(messages) {
    var cur = await sb.auth.getSession();
    var activeSession = cur.data && cur.data.session;
    if (!activeSession || !activeSession.access_token) {
      throw new Error("Please sign in again before using AI features.");
    }
    var r;
    try {
      r = await fetch("/api/ai", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + activeSession.access_token
        },
        body: JSON.stringify({ messages: messages })
      });
    } catch (e) {
      throw new Error("Could not connect to SANAN AI. Check your internet connection and try again.");
    }
    var payload = await r.json().catch(function () { return {}; });
    if (!r.ok) {
      throw new Error(payload.error || "AI request failed (HTTP " + r.status + ").");
    }
    if (!payload.text) {
      throw new Error("The AI service returned an empty response. Please try again.");
    }
    return payload.text;
  }
  if (!window.claude) {
    window.claude = {
      use: async function () {
        var f = async function (input) {
          var msgs = typeof input === "string" ? [{ role: "user", content: input }] : input;
          return { text: window.SananStudy.respond(msgs) };
        };
        f.json = async function (prompt) { return JSON.parse(window.SananStudy.respond([{ role: "user", content: prompt }])); };
        return f;
      },
    };
  }

  /* --------------------- study pack: transcript, cards, template, timeline --------------------- */
  async function buildStudyPack(o, say) {
    var Study = window.SananStudy, notices = [];
    say = say || function () {};
    var transcript = String(o.transcript || "").trim();
    var durSec = Number(o.durationSeconds) > 0 ? Number(o.durationSeconds) : null;
    var transcribed = false;
    if (!transcript && o.file && o.wantStudy !== false) {
      try {
        var tx = await Study.transcribe(o.file, { onProgress: say, maxMinutes: 25, language: o.language || "en" });
        transcript = tx.text; durSec = durSec || tx.durationSeconds; transcribed = true;
      } catch (e) { notices.push("Automatic transcription did not work: " + (e && e.message || e)); }
    } else if (!transcript && o.videoType === "youtube" && o.wantStudy !== false) {
      notices.push("YouTube videos cannot be transcribed automatically. Paste the transcript to get flashcards and a quiz.");
    }
    var set = { summary: "", keyConcepts: [], flashcards: [], quiz: [], notice: "" }, state = "skipped";
    if (o.wantStudy !== false) {
      say("Creating flashcards and quiz questions…");
      try {
        set = Study.generateStudySet({ title: o.title, topic: o.topic, transcript: transcript, count: o.count, quizCount: o.count, difficulty: o.difficulty });
        state = set.flashcards.length && set.quiz.length ? (set.notice ? "partial" : "ready") : (set.flashcards.length || set.quiz.length ? "partial" : "needs_transcript");
      } catch (e) { state = "failed"; set.notice = "Study set generation failed: " + (e && e.message || e); }
    }
    var tpl = Study.classify({ title: o.title, topic: o.topic, transcript: transcript });
    var timeline = durSec ? Study.buildTimeline({ durationSeconds: durSec, template: tpl, transcript: transcript }) : null;
    var message = [set.notice].concat(notices).filter(Boolean).join(" ");
    if (message && state !== "skipped") toast(message, state === "ready" ? "ok" : "error");
    return {
      summary: set.summary || ("Lecture: " + o.title + "."), keyConcepts: set.keyConcepts || [],
      flashcards: set.flashcards || [], quiz: set.quiz || [], transcript: transcript,
      template: { id: tpl.id, label: tpl.label, icon: tpl.icon, hue: tpl.hue },
      timeline: timeline, duration: durSec ? formatVideoDuration(durSec) : null, durationSeconds: durSec,
      studyStatus: { state: state, message: message, created: (set.flashcards || []).length, quizCreated: (set.quiz || []).length, transcribed: transcribed, at: Date.now() },
    };
  }

  /* ---- lecture page panel: template, real timeline, and a Retry button when study material is missing ---- */
  var busy = {}, durationFix = {}, durationSaved = {};

  /* The real <video> knows its true length. When a lecture plays, correct any wrong/missing duration (and save it if admin). */
  document.addEventListener("loadedmetadata", function (e) {
    try {
      var v = e.target, l = S.currentLecture;
      if (!l || !v || v.tagName !== "VIDEO" || !isFinite(v.duration) || v.duration < 1) return;
      var real = Math.round(v.duration), known = lectureSeconds(l);
      if (known && Math.abs(known - real) <= 2) return;
      durationFix[l.id] = real;
      if (S.currentPanel) { S.currentPanel.__snKey = null; renderLectureExtras(S.currentPanel, l); }
      persistDuration(l, real);
    } catch (err) { console.warn("[SANAN] duration check", err); }
  }, true);
  async function persistDuration(l, sec) {
    if (!configured || !sb || !S.isAdmin || durationSaved[l.id] === sec) return;
    durationSaved[l.id] = sec;
    try {
      var row = await sb.from("sanan_lectures").select("data").eq("id", l.id).maybeSingle();
      if (row.error || !row.data) return;
      var d = Object.assign({}, row.data.data), Study = window.SananStudy;
      var tpl = Study.classify({ title: l.title, topic: l.topic, description: l.description, transcript: d.transcript });
      d.durationSeconds = sec; d.duration = formatVideoDuration(sec);
      d.template = { id: tpl.id, label: tpl.label, icon: tpl.icon, hue: tpl.hue };
      d.timeline = Study.buildTimeline({ durationSeconds: sec, template: tpl, transcript: d.transcript });
      var up = await sb.from("sanan_lectures").update({ data: d, updated_at: new Date().toISOString() }).eq("id", l.id);
      if (!up.error) toast("Video length corrected to " + formatVideoDuration(sec) + " ✓");
    } catch (err) { console.warn("[SANAN] could not save duration", err); }
  }
  function lectureSeconds(l) {
    var S2 = window.SananStudy;
    return durationFix[l.id] || S2.durationToSeconds(l.durationSeconds) || (l.duration && l.duration !== "12:00" ? S2.durationToSeconds(l.duration) : null);
  }
  function hasTranscript(l) {
    var S2 = window.SananStudy; return !!(l.transcript && !S2.isPlaceholder(l.transcript) && l.transcript.split(/\s+/).length > 40);
  }
  function renderLectureExtras(el, l) {
    var Study = window.SananStudy;
    if (!Study || !l) { if (el) el.innerHTML = ""; return; }
    var cards = (l.flashcards || []).length, qs = (l.quiz || []).length;
    var key = [l.id, l.duration, l.durationSeconds, durationFix[l.id] || "", l.title, l.topic, l.timeline && l.timeline.scenes ? l.timeline.scenes.length : 0, cards, qs,
      l.studyStatus && l.studyStatus.state, S.isAdmin, busy[l.id] || "", hasTranscript(l)].join("|");
    if (el.__snKey === key && el.firstChild) return;
    el.__snKey = key; el.innerHTML = "";
    var tpl = Study.classify({ title: l.title, topic: l.topic, description: l.description, transcript: l.transcript });
    var sec = lectureSeconds(l);
    var tl = sec ? Study.buildTimeline({ durationSeconds: sec, template: tpl, transcript: l.transcript }) : (l.timeline && l.timeline.scenes ? l.timeline : null);
    S.currentLecture = l; S.currentPanel = el;
    var wrap = h("div", { class: "sn-ex" });
    var row = h("div", { class: "sn-ex-row" },
      h("span", { class: "sn-chip", style: "border-color:hsl(" + tpl.hue + ",70%,50%);color:hsl(" + tpl.hue + ",90%,75%)", title: "Visual template chosen from the lecture content" }, (tpl.icon || "🎓") + " " + tpl.label),
      sec ? h("span", { class: "sn-chip", text: "⏱ " + Study.fmtTime(sec) + " video" }) : h("span", { class: "sn-chip", text: "⏱ Duration not detected" }),
      tl ? h("span", { class: "sn-chip", text: tl.scenes.length + " scenes" }) : null);
    wrap.appendChild(row);
    if (tl) {
      var bar = h("div", { class: "sn-tl", role: "list" });
      tl.scenes.forEach(function (sc, i) {
        var seg = h("div", { class: "sn-seg", role: "listitem", title: Study.fmtTime(sc.start) + " – " + Study.fmtTime(sc.end) + "  " + sc.label,
          style: "flex:" + Math.max(1, sc.length) + ";background:hsl(" + tpl.hue + ",65%," + (i % 2 ? 38 : 30) + "%)",
          onclick: function () { var v = document.querySelector("video"); if (v) { try { v.currentTime = sc.start; v.play && v.play(); } catch (_) {} } } });
        bar.appendChild(seg);
      });
      wrap.appendChild(bar);
      var chaps = h("div", { class: "sn-chaps" });
      tl.scenes.forEach(function (sc) {
        chaps.appendChild(h("button", { class: "sn-chap", type: "button", title: "Jump to this scene",
          onclick: function () { var v = document.querySelector("video"); if (v) { try { v.currentTime = sc.start; v.play && v.play(); } catch (_) {} } } },
          h("b", { text: Study.fmtTime(sc.start) }), " " + sc.label));
      });
      wrap.appendChild(chaps);
    }
    if (cards === 0 || qs === 0) {
      var st = l.studyStatus || {};
      var warn = h("div", { class: "sn-warn" });
      warn.appendChild(h("div", { style: "font-weight:700;margin-bottom:4px", text: "⚠ " + (cards === 0 && qs === 0 ? "No flashcards or quiz yet" : "Study material is incomplete") }));
      warn.appendChild(h("div", { text: st.message || "Flashcards and quizzes are built from the lecture's transcript, and this lecture has none yet." }));
      if (S.isAdmin && configured) {
        var status = h("div", { class: "sn-status", text: busy[l.id] || "" });
        var go = h("button", { class: "sn-btn sn-green", type: "button", style: "margin-top:10px", disabled: busy[l.id] ? "disabled" : false,
          text: hasTranscript(l) ? "Retry: generate flashcards & quiz" : (l.videoType === "youtube" ? "Generate from pasted transcript" : "Retry: listen to the video & generate") });
        var ta = null;
        if (!hasTranscript(l)) {
          ta = h("textarea", { class: "sn-in", rows: "4", placeholder: "Optional: paste the lecture transcript or notes here (needed for YouTube videos)…", style: "margin-top:10px" });
          warn.appendChild(ta);
        }
        go.addEventListener("click", function () { retryStudy(l, ta && ta.value.trim(), status, el); });
        warn.appendChild(go); warn.appendChild(status);
      } else warn.appendChild(h("div", { style: "margin-top:6px;opacity:.8", text: S.isAdmin ? "" : "Your teacher can generate it from the Lecture page." }));
      wrap.appendChild(warn);
    }
    wrap.appendChild(notebookRow(l, tpl, tl, sec));
    el.appendChild(wrap);
  }

  /* ---------------- Google NotebookLM hand-off ----------------
   * Google offers no public NotebookLM API and does not allow it to be embedded in other sites,
   * so the honest integration is a one-click hand-off: we prepare a clean "source pack"
   * (summary, key ideas, chapters, full transcript) and open NotebookLM, where it is added as a source. */
  var NOTEBOOKLM_URL = "https://notebooklm.google.com/";
  function sourcePack(l, tpl, tl, sec) {
    var Study = window.SananStudy, out = [];
    out.push("SANAN EDU HUB — lecture source for NotebookLM");
    out.push("Title: " + l.title);
    out.push("Subject: " + (l.topic || tpl.label) + "  (" + tpl.label + ")");
    if (l.instructor) out.push("Instructor: " + l.instructor);
    if (sec) out.push("Duration: " + Study.fmtTime(sec));
    if (l.summary && !Study.isPlaceholder(l.summary) && l.summary.length > 40) out.push("", "SUMMARY", l.summary.replace(/\n\n\(Automatically summarised[^)]*\)\s*$/, ""));
    var kc = (l.keyConcepts || []).filter(function (k) { return k && k.term; });
    if (kc.length) { out.push("", "KEY CONCEPTS"); kc.forEach(function (k) { out.push("- " + k.term + (k.definition ? ": " + k.definition : "") + (k.timestamp ? " [" + k.timestamp + "]" : "")); }); }
    if (tl) { out.push("", "CHAPTERS"); tl.scenes.forEach(function (sc) { out.push(Study.fmtTime(sc.start) + "  " + sc.label); }); }
    if (hasTranscript(l)) out.push("", "FULL TRANSCRIPT", l.transcript);
    return out.join("\n");
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (res, rej) {
      var ta = document.createElement("textarea"); ta.value = text; ta.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy") ? res() : rej(new Error("copy blocked")); } catch (e) { rej(e); } ta.remove();
    });
  }
  function notebookRow(l, tpl, tl, sec) {
    var ready = hasTranscript(l), text = sourcePack(l, tpl, tl, sec);
    var send = h("button", { class: "sn-btn sn-nbtn", type: "button", disabled: ready ? false : "disabled",
      title: ready ? "Copies this lecture's text and opens NotebookLM" : "NotebookLM needs text to work with: add a transcript first",
      onclick: async function () {
        try { await copyText(text); toast("Lecture text copied ✓  In NotebookLM: New notebook → Add source → Copied text → Paste."); }
        catch (e) { toast("Could not copy automatically. Use “Download” instead.", "error"); }
        window.open(NOTEBOOKLM_URL, "_blank", "noopener");
      } }, "📓 ", h("span", { text: "Send to NotebookLM" }));
    var dl = h("button", { class: "sn-btn sn-ghost", type: "button", disabled: ready ? false : "disabled", onclick: function () {
      var blob = new Blob([text], { type: "text/plain;charset=utf-8" }), a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = (l.title || "lecture").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) + "-notebooklm.txt";
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    } }, "⬇ ", h("span", { text: "Download .txt" }));
    var open = h("button", { class: "sn-btn sn-ghost", type: "button", onclick: function () { window.open(NOTEBOOKLM_URL, "_blank", "noopener"); } }, "↗ ", h("span", { text: "Open NotebookLM" }));
    return h("div", { class: "sn-nb" },
      h("div", { class: "sn-nb-t", text: "Study with Google NotebookLM" }),
      h("div", { class: "sn-nb-s", text: ready ? "Add this lecture as a source, then ask NotebookLM for a study guide, FAQ or an Audio Overview." : "NotebookLM works from text. Add or generate this lecture's transcript first." }),
      h("div", { class: "sn-ex-row", style: "margin-top:8px" }, send, dl, open));
  }

  /* ---------------- welcome screen ---------------- */
  function displayName() {
    var u = session && session.user, n = (S.profile && S.profile.full_name) || (u && u.user_metadata && u.user_metadata.full_name) || "";
    if (!n && u && u.email) n = u.email.split("@")[0].replace(/[._-]+/g, " ").replace(/\d+/g, "").trim();
    n = String(n).trim().replace(/\s+/g, " ");
    return n.replace(/(^|\s)(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); }) || "Student";
  }
  function goTab(label) {
    var b = Array.prototype.filter.call(document.querySelectorAll("button"), function (x) { return x.textContent.indexOf(label) >= 0; })[0];
    if (b) b.click();
  }
  function showTalkingWelcome() {
    var shownKey = "sanan_talking_welcome_shown";
    try {
      if (sessionStorage.getItem(shownKey) === "1") return;
      sessionStorage.setItem(shownKey, "1");
    } catch (e) {}
    if (document.getElementById("sn-talkwelcome")) return;

    var message = "Assalamu Alaikum! Welcome to SANAN EDU HUB. I'm Sanan. You'll learn something new every time. Explore our lectures, learning resources, flashcards and quizzes. Let's get started!";
    var panel = h("div", { class: "sn-talkwelcome", id: "sn-talkwelcome", role: "status", "aria-live": "polite" });
    var state = h("div", { class: "sn-talk-state", text: "A welcome message from Sanan" });
    var autoClose = null;

    function close(stopVoice) {
      clearTimeout(autoClose);
      if (stopVoice) {
        try { if (S.voice) S.voice.stop(); } catch (e) {}
        if (window.speechSynthesis) {
          try { window.speechSynthesis.cancel(); } catch (e) {}
        }
      }
      document.removeEventListener("keydown", onKey);
      panel.remove();
    }
    function onKey(e) { if (e.key === "Escape") close(true); }

    var photo = h("img", {
      src: "https://avatars.githubusercontent.com/u/223660319?v=4",
      alt: "Sanan Nasir",
      loading: "eager"
    });
    photo.onerror = function () { photo.style.display = "none"; };
    var bars = h("span", { class: "sn-talk-bars", "aria-hidden": "true" },
      h("i"), h("i"), h("i"), h("i"), h("i"));
    var photoWrap = h("div", { class: "sn-talk-photo-wrap" },
      h("span", { class: "sn-talk-fallback", text: "SN" }), photo, bars);

    var replay = h("button", {
      class: "sn-btn sn-ghost",
      type: "button",
      onclick: speak,
      "aria-label": "Replay the welcome voice"
    }, "🔊 Replay voice");
    var dismiss = h("button", {
      class: "sn-talk-close",
      type: "button",
      onclick: function () { close(true); },
      "aria-label": "Close welcome message"
    }, "×");
    var copy = h("div", { class: "sn-talk-copy" },
      h("div", { class: "sn-talk-kicker", text: "SANAN EDU HUB • FOUNDER" }),
      h("p", { class: "sn-talk-message", text: message }),
      h("div", { class: "sn-talk-actions" }, replay, dismiss),
      state
    );

    function speak() {
      clearTimeout(autoClose);
      if (S.voice && session) {
        state.textContent = "Preparing Sanan's voice…";
        S.voice.speak(message).then(function () {
          if (!panel.isConnected) return;
          panel.classList.remove("speaking");
          state.textContent = "Welcome to SANAN EDU HUB";
          autoClose = setTimeout(function () { close(false); }, 2600);
        }).catch(function (error) {
          if (!panel.isConnected) return;
          if (/playback stopped/i.test(error && error.message || "")) return;
          if (/blocked by the browser/i.test(error && error.message || "")) {
            state.textContent = "Tap Replay voice to hear Sanan's voice";
            return;
          }
          speakWithDeviceVoice();
        });
        return;
      }
      speakWithDeviceVoice();
    }

    function speakWithDeviceVoice() {
      clearTimeout(autoClose);
      if (!("speechSynthesis" in window) || typeof window.SpeechSynthesisUtterance !== "function") {
        panel.classList.remove("speaking");
        state.textContent = "Voice playback is unavailable in this browser. You can still read the welcome message.";
        return;
      }

      var maleName = /\b(?:guy|david|mark|alex|daniel|christopher|james|matthew|ryan|andrew|eric|aaron|arthur|george|fred|oliver|male|boy)\b/i;
      function selectVoice(voices) {
        var english = voices.filter(function (voice) { return /^en(?:[-_]|$)/i.test(voice.lang || ""); });
        var male = english.filter(function (voice) { return maleName.test(voice.name || ""); });
        male.sort(function (a, b) {
          function score(voice) {
            var name = String(voice.name || "");
            var lang = String(voice.lang || "").toLowerCase();
            return (/(?:natural|online|neural)/i.test(name) ? 50 : 0) +
              (/(?:guy|david|mark|alex|daniel|christopher|james|matthew|ryan|andrew|eric|aaron|arthur|george|fred|oliver)/i.test(name) ? 30 : 0) +
              (lang === "en-us" || lang === "en_us" ? 20 : 0);
          }
          return score(b) - score(a);
        });
        return { voice: male[0] || english[0] || null, male: !!male[0] };
      }

      try {
        window.speechSynthesis.cancel();
        state.textContent = "Preparing a natural male welcome voice…";
        var attempts = 0;
        function startWhenReady() {
          if (!panel.isConnected) return;
          var voices = window.speechSynthesis.getVoices();
          if (!voices.length && attempts < 10) {
            attempts++;
            setTimeout(startWhenReady, 140);
            return;
          }

          var selected = selectVoice(voices);
          var utterance = new window.SpeechSynthesisUtterance(message);
          utterance.lang = selected.voice ? selected.voice.lang : "en-US";
          utterance.rate = 0.98;
          utterance.pitch = 1.07;
          utterance.volume = 1;
          if (selected.voice) utterance.voice = selected.voice;
          state.textContent = selected.male
            ? "Playing a young male English voice"
            : "Playing the best available English voice on this device";
          utterance.onstart = function () {
            panel.classList.add("speaking");
            state.textContent = selected.male ? "Sanan is speaking" : "Welcome message is playing";
          };
          utterance.onend = function () {
            panel.classList.remove("speaking");
            state.textContent = "Welcome to SANAN EDU HUB";
            autoClose = setTimeout(function () { close(false); }, 2600);
          };
          utterance.onerror = function () {
            panel.classList.remove("speaking");
            state.textContent = "Tap Replay voice to hear the welcome message";
          };
          window.speechSynthesis.speak(utterance);
        }
        startWhenReady();
      } catch (e) {
        panel.classList.remove("speaking");
        state.textContent = "Tap Replay voice to hear the welcome message";
      }
    }

    panel.appendChild(photoWrap);
    panel.appendChild(copy);
    document.body.appendChild(panel);
    document.addEventListener("keydown", onKey);
    speak();
  }

  function showWelcome(name, first, admin) {
    if (document.getElementById("sn-welcome")) return;
    var greet = (CFG.WELCOME_GREETING || "Welcome") + (first ? "" : " back");
    var ov = h("div", { class: "sn-welcome", id: "sn-welcome", role: "dialog", "aria-modal": "true", "aria-label": greet + ", " + name });
    var auto = null;
    function close() { ov.classList.add("out"); showTalkingWelcome(); setTimeout(function () { ov.remove(); }, 380); document.removeEventListener("keydown", onKey); clearTimeout(auto); }
    function onKey(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", onKey);
    if (!first) auto = setTimeout(close, 9000);
    var spark = h("div", { class: "sn-sparks", "aria-hidden": "true" });
    for (var i = 0; i < 16; i++) spark.appendChild(h("span", { style: "left:" + (4 + i * 6) + "%;animation-delay:" + ((i % 8) * 0.5) + "s;animation-duration:" + (6 + (i % 5)) + "s" }));
    function tile(icon, title, sub, tab) {
      return h("button", { class: "sn-wtile", type: "button", onclick: function () { close(); if (tab) setTimeout(function () { goTab(tab); }, 420); } },
        h("span", { class: "sn-wico", text: icon }), h("b", { text: title }), h("small", { text: sub }));
    }
    var tiles = [tile("🎞", "Watch lectures", "Learn at your pace", null), tile("🧠", "Practice flashcards", "Remember it for good", "Flashcards"), tile("❓", "Take a quiz", "Test what you know", "Quiz")];
    if (admin) tiles.push(tile("⚙", "Admin tools", "Add lectures & manage members", null));
    var tileWrap = h("div", { class: "sn-wtiles" }); tiles.forEach(function (t) { tileWrap.appendChild(t); });
    var cta = h("button", { class: "sn-btn sn-green sn-wcta", type: "button", onclick: close, text: first ? "Start my journey →" : "Continue learning →" });
    ov.appendChild(spark);
    ov.appendChild(h("div", { class: "sn-wcard" },
      h("div", { class: "sn-wring" }, h("span", { class: "sn-wav", text: name.charAt(0).toUpperCase() })),
      h("div", { class: "sn-wkick", text: "SANAN EDU HUB  •  " + (admin ? "ADMINISTRATOR" : "MEMBER") }),
      h("h1", { class: "sn-wh" }, greet + ",", h("br"), h("span", { class: "sn-wname", text: name + (first ? "!" : "") })),
      h("p", { class: "sn-wp", text: first ? "You have joined the academy 🎉 Your lectures, flashcards and quizzes are ready whenever you are." : "Good to see you again. Pick up right where you left off." }),
      tileWrap,
      cta));
    ov.addEventListener("mousedown", function (e) { if (e.target === ov) close(); });
    document.body.appendChild(ov);
    setTimeout(function () { cta.focus(); }, 60);
  }
  function maybeWelcome() {
    if (!configured || !session) return;
    var uid = session.user.id, first = false, shown = false;
    try { shown = sessionStorage.getItem("sanan_welcome_shown") === "1"; } catch (e) {}
    if (shown) return;
    try { first = !localStorage.getItem("sanan_welcomed_" + uid); sessionStorage.setItem("sanan_welcome_shown", "1"); if (first) localStorage.setItem("sanan_welcomed_" + uid, "1"); } catch (e) {}
    showWelcome(displayName(), first, S.isAdmin);
  }
  S.showWelcome = function () { showWelcome(displayName(), false, S.isAdmin); };

  async function retryStudy(l, pastedText, statusEl, el) {
    if (!S.isAdmin || !sb) return toast("Only administrators can do this.", "error");
    var Study = window.SananStudy;
    function say(m) { busy[l.id] = m; statusEl.textContent = m; }
    try {
      say("Working…");
      var row = await sb.from("sanan_lectures").select("video_path,data").eq("id", l.id).maybeSingle();
      if (row.error) throw row.error;
      if (!row.data) throw new Error("This lecture is not saved in the database yet (it is a built-in sample).");
      var data = Object.assign({}, row.data.data), transcript = pastedText || (hasTranscript(l) ? l.transcript : ""), sec = lectureSeconds(l), got = false;
      if (!transcript) {
        var blob = null;
        if (row.data.video_path) {
          say("Fetching the saved video…");
          var dl = await sb.storage.from(BUCKET).download(row.data.video_path);
          if (dl.error || !dl.data) throw new Error("Could not open the saved video: " + niceError(dl.error));
          blob = dl.data;
        } else if (l.videoType !== "youtube" && l.videoUrl) {
          try { var rr = await fetch(l.videoUrl); blob = await rr.blob(); } catch (_) { throw new Error("The video link does not allow reading its audio. Paste the transcript instead."); }
        } else throw new Error("YouTube videos cannot be transcribed automatically. Paste the transcript above.");
        var tx = await Study.transcribe(blob, { onProgress: say, maxMinutes: 25, language: data.language || l.language || "en" });
        transcript = tx.text; sec = sec || tx.durationSeconds; got = true;
      }
      say("Creating flashcards and quiz questions…");
      var set = Study.generateStudySet({ title: l.title, topic: l.topic, description: "", transcript: transcript, count: 10, quizCount: 10, difficulty: "Medium" });
      var tpl = Study.classify({ title: l.title, topic: l.topic, transcript: transcript });
      data.transcript = transcript;
      if (set.flashcards.length) { data.flashcards = set.flashcards; data.summary = set.summary; if (set.keyConcepts.length) data.keyConcepts = set.keyConcepts; }
      if (set.quiz.length) data.quiz = set.quiz;
      data.template = { id: tpl.id, label: tpl.label, icon: tpl.icon, hue: tpl.hue };
      if (sec) { data.durationSeconds = Math.round(sec); data.duration = formatVideoDuration(sec); data.timeline = Study.buildTimeline({ durationSeconds: sec, template: tpl, transcript: transcript }); }
      var ok = set.flashcards.length && set.quiz.length;
      data.studyStatus = { state: ok ? (set.notice ? "partial" : "ready") : "needs_transcript", message: set.notice, created: set.flashcards.length, quizCreated: set.quiz.length, transcribed: got, at: Date.now() };
      var up = await sb.from("sanan_lectures").update({ data: data, title: l.title, updated_at: new Date().toISOString() }).eq("id", l.id);
      if (up.error) throw up.error;
      toast(ok ? "Study material created ✓ Reloading…" : (set.notice || "Saved the transcript, but there was not enough text for study items."), ok ? "ok" : "error");
      busy[l.id] = ""; setTimeout(function () { location.reload(); }, ok ? 900 : 2500);
    } catch (e) {
      busy[l.id] = ""; statusEl.textContent = "";
      toast("Could not finish: " + (e && e.message || e), "error");
      if (el) { el.__snKey = null; renderLectureExtras(el, l); }
    }
  }

  /* =============================== UI =============================== */
  var CSS = "\
.sn-btn{display:inline-flex;align-items:center;gap:.4rem;padding:.5rem .8rem;border-radius:.75rem;font-weight:700;font-size:12px;line-height:1;font-family:inherit;cursor:pointer;border:1px solid rgba(34,211,238,.45);background:rgba(8,47,73,.5);color:#a5f3fc;transition:all .15s}\
.sn-btn:hover{border-color:#67e8f9;box-shadow:0 0 16px rgba(6,182,212,.35)}\
.sn-btn.sn-green{background:linear-gradient(90deg,#34d399,#22d3ee);color:#0f172a;border:0}\
.sn-btn.sn-ghost{background:#0f172a;border-color:#1e293b;color:#cbd5e1}\
.sn-btn.sn-danger{background:rgba(127,29,29,.35);border-color:rgba(248,113,113,.5);color:#fca5a5}\
.sn-btn[disabled]{opacity:.5;cursor:default}\
.sn-avatar{width:22px;height:22px;border-radius:999px;background:linear-gradient(135deg,#22d3ee,#a78bfa);color:#06101c;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:11px}\
.sn-overlay{position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.8);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:14px;font-family:'Plus Jakarta Sans',system-ui,sans-serif}\
.sn-modal{width:100%;max-width:420px;max-height:92vh;overflow:auto;background:#0a0e17;border:1px solid rgba(34,211,238,.35);border-radius:1rem;box-shadow:0 0 40px rgba(6,182,212,.2);color:#e2e8f0}\
.sn-modal.sn-wide{max-width:860px}\
.sn-head{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;background:#070a12;border-bottom:1px solid rgba(34,211,238,.18)}\
.sn-head h2{margin:0;font-size:14px;font-weight:800}\
.sn-body{padding:18px}\
.sn-x{background:none;border:0;color:#94a3b8;font-size:20px;cursor:pointer;line-height:1}\
.sn-lbl{display:block;font:600 11px 'JetBrains Mono',monospace;color:#94a3b8;margin:12px 0 5px}\
.sn-in{width:100%;box-sizing:border-box;padding:.65rem .8rem;border-radius:.7rem;border:1px solid #1e293b;background:#060910;color:#e2e8f0;font-weight:500;font-size:14px;font-family:inherit;outline:none}\
.sn-in:focus{border-color:#22d3ee;box-shadow:0 0 0 2px rgba(34,211,238,.18)}\
.sn-tabs{display:flex;gap:6px;margin-bottom:6px}\
.sn-tab{flex:1;padding:.55rem;border-radius:.6rem;border:1px solid #1e293b;background:#0f172a;color:#94a3b8;font-weight:700;font-size:12px;font-family:inherit;cursor:pointer}\
.sn-tab.on{background:rgba(8,47,73,.6);border-color:rgba(34,211,238,.6);color:#67e8f9}\
.sn-msg{margin-top:12px;padding:.6rem .75rem;border-radius:.6rem;font-size:12px;line-height:1.45}\
.sn-msg.err{background:rgba(127,29,29,.3);border:1px solid rgba(248,113,113,.4);color:#fca5a5}\
.sn-msg.ok{background:rgba(6,78,59,.35);border:1px solid rgba(52,211,153,.4);color:#6ee7b7}\
.sn-link{background:none;border:0;color:#22d3ee;font-weight:600;font-size:12px;font-family:inherit;cursor:pointer;padding:0;margin-top:10px}\
.sn-menu{position:fixed;z-index:90;min-width:230px;background:#0a0e17;border:1px solid rgba(34,211,238,.35);border-radius:.9rem;box-shadow:0 10px 40px rgba(0,0,0,.6);padding:12px;color:#e2e8f0;font-family:'Plus Jakarta Sans',system-ui,sans-serif}\
.sn-menu .sn-btn{width:100%;justify-content:center;margin-top:8px}\
.sn-badge{display:inline-block;padding:2px 8px;border-radius:999px;font:700 10px 'JetBrains Mono',monospace;border:1px solid}\
.sn-badge.admin{color:#fcd34d;border-color:rgba(252,211,77,.5);background:rgba(120,53,15,.3)}\
.sn-badge.member{color:#67e8f9;border-color:rgba(34,211,238,.4);background:rgba(8,47,73,.4)}\
.sn-badge.blocked{color:#fca5a5;border-color:rgba(248,113,113,.5);background:rgba(127,29,29,.3)}\
.sn-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid #1e293b;border-radius:.7rem;background:#090d16;margin-bottom:8px}\
.sn-row .grow{flex:1;min-width:0}.sn-row .t{font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.sn-row .s{font-size:11px;color:#94a3b8;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\
.sn-sel{padding:.4rem .5rem;border-radius:.5rem;border:1px solid #1e293b;background:#060910;color:#e2e8f0;font-weight:600;font-size:12px;font-family:inherit}\
.sn-toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:200;max-width:92vw;padding:.65rem 1rem;border-radius:.8rem;background:#06101c;border:1px solid rgba(52,211,153,.5);color:#6ee7b7;font:600 12px 'Plus Jakarta Sans',system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5)}\
.sn-toast.error{border-color:rgba(248,113,113,.6);color:#fca5a5}\
.sn-nb{margin-top:12px;padding:10px 12px;border-radius:.8rem;border:1px solid rgba(129,140,248,.35);background:linear-gradient(135deg,rgba(49,46,129,.28),rgba(8,47,73,.25))}\
.sn-nb-t{font-weight:800;font-size:12px;color:#c7d2fe}.sn-nb-s{font-size:11px;color:#94a3b8;margin-top:3px;line-height:1.5}\
.sn-nbtn{background:linear-gradient(90deg,#6366f1,#22d3ee);color:#fff;border:0}\
.sn-welcome{position:fixed;inset:0;z-index:300;display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto;background:radial-gradient(ellipse at 15% 10%,rgba(34,211,238,.25),transparent 45%),radial-gradient(ellipse at 85% 90%,rgba(167,139,250,.28),transparent 45%),rgba(4,7,14,.94);backdrop-filter:blur(10px);font-family:'Plus Jakarta Sans',system-ui,sans-serif;animation:snFade .45s ease both}\
.sn-welcome.out{animation:snFadeOut .38s ease both}\
.sn-sparks span{position:absolute;bottom:-12px;width:7px;height:7px;border-radius:999px;background:linear-gradient(135deg,#67e8f9,#a78bfa);opacity:0;animation:snRise 7s linear infinite}\
.sn-wcard{position:relative;width:100%;max-width:560px;text-align:center;padding:34px 26px 28px;border-radius:1.6rem;border:1px solid rgba(103,232,249,.35);background:linear-gradient(160deg,rgba(15,23,42,.92),rgba(10,14,23,.96));box-shadow:0 0 70px rgba(34,211,238,.22),0 30px 80px rgba(0,0,0,.6);animation:snPop .6s cubic-bezier(.2,1.2,.3,1) both}\
.sn-wring{width:92px;height:92px;margin:0 auto 14px;border-radius:999px;padding:4px;background:conic-gradient(from 0deg,#22d3ee,#a78bfa,#34d399,#22d3ee);animation:snSpin 6s linear infinite;display:flex;align-items:center;justify-content:center}\
.sn-wav{width:100%;height:100%;border-radius:999px;background:#0a0e17;display:flex;align-items:center;justify-content:center;font-size:38px;font-weight:900;color:#e2e8f0;animation:snSpinBack 6s linear infinite}\
.sn-wkick{font:700 10px 'JetBrains Mono',monospace;letter-spacing:.2em;color:#67e8f9;margin-bottom:10px}\
.sn-wh{margin:0;font-size:clamp(26px,6vw,40px);line-height:1.15;font-weight:900;color:#f1f5f9;letter-spacing:-.02em}\
.sn-wname{background:linear-gradient(90deg,#67e8f9,#a5b4fc 55%,#34d399);-webkit-background-clip:text;background-clip:text;color:transparent;word-break:break-word}\
.sn-wp{margin:12px auto 20px;max-width:420px;font-size:13px;line-height:1.7;color:#94a3b8}\
.sn-wtiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:20px}\
.sn-wtile{display:flex;flex-direction:column;align-items:center;gap:3px;padding:12px 8px;border-radius:1rem;border:1px solid #1e293b;background:#0b1220;color:#e2e8f0;cursor:pointer;font-family:inherit;transition:all .18s}.sn-wtile:hover{border-color:#22d3ee;transform:translateY(-3px);box-shadow:0 8px 24px rgba(6,182,212,.22)}\
.sn-wtile b{font-size:12px}.sn-wtile small{font-size:10px;color:#94a3b8}.sn-wico{font-size:22px}\
.sn-wcta{width:100%;justify-content:center;padding:.85rem;font-size:13px}\
@keyframes snFade{from{opacity:0}to{opacity:1}}@keyframes snFadeOut{to{opacity:0}}\
@keyframes snPop{from{opacity:0;transform:translateY(24px) scale(.92)}to{opacity:1;transform:none}}\
@keyframes snSpin{to{transform:rotate(360deg)}}@keyframes snSpinBack{to{transform:rotate(-360deg)}}\
@keyframes snRise{0%{opacity:0;transform:translateY(0)}15%{opacity:.9}100%{opacity:0;transform:translateY(-105vh) translateX(24px)}}\
@media(prefers-reduced-motion:reduce){.sn-welcome,.sn-welcome *{animation:none!important}}\
.sn-talkwelcome{position:fixed;z-index:310;right:18px;bottom:18px;display:flex;align-items:center;gap:14px;width:min(440px,calc(100vw - 36px));padding:14px;border:1px solid rgba(103,232,249,.42);border-radius:1.15rem;background:linear-gradient(145deg,rgba(10,20,35,.97),rgba(7,12,22,.98));box-shadow:0 18px 55px rgba(0,0,0,.55),0 0 28px rgba(34,211,238,.16);color:#e2e8f0;font-family:'Plus Jakarta Sans',system-ui,sans-serif;animation:snTalkIn .38s cubic-bezier(.2,1,.3,1) both}\
.sn-talk-photo-wrap{position:relative;flex:0 0 88px;width:88px;height:88px;border-radius:50%;padding:4px;background:conic-gradient(#22d3ee,#a78bfa,#34d399,#22d3ee);box-shadow:0 0 22px rgba(34,211,238,.22)}\
.sn-talk-photo-wrap:after{content:'';position:absolute;inset:-5px;border:1px solid rgba(103,232,249,.28);border-radius:50%;pointer-events:none}\
.sn-talk-photo-wrap img{position:relative;z-index:1;display:block;width:100%;height:100%;border-radius:50%;object-fit:cover;border:2px solid #08111f}\
.sn-talk-fallback{position:absolute;inset:4px;display:grid;place-items:center;border-radius:50%;background:#0b1423;color:#bae6fd;font-size:1.65rem;font-weight:900}\
.sn-talk-bars{position:absolute;z-index:2;left:50%;bottom:-4px;transform:translateX(-50%);display:flex;align-items:center;justify-content:center;gap:3px;height:19px;padding:3px 7px;border:1px solid rgba(103,232,249,.4);border-radius:999px;background:#07111f}\
.sn-talk-bars i{display:block;width:3px;height:5px;border-radius:4px;background:#67e8f9;transform-origin:center;animation:none}\
.sn-talkwelcome.speaking .sn-talk-photo-wrap{animation:snTalkPulse .7s ease-in-out infinite alternate}\
.sn-talkwelcome.speaking .sn-talk-bars i{animation:snTalkBar .42s ease-in-out infinite alternate}\
.sn-talkwelcome.speaking .sn-talk-bars i:nth-child(2){animation-delay:.08s}.sn-talkwelcome.speaking .sn-talk-bars i:nth-child(3){animation-delay:.16s}.sn-talkwelcome.speaking .sn-talk-bars i:nth-child(4){animation-delay:.04s}.sn-talkwelcome.speaking .sn-talk-bars i:nth-child(5){animation-delay:.12s}\
.sn-talk-copy{flex:1;min-width:0}.sn-talk-kicker{font:700 9px 'JetBrains Mono',monospace;letter-spacing:.12em;color:#67e8f9;margin-bottom:6px}.sn-talk-message{margin:0;color:#e2e8f0;font-size:12px;line-height:1.55}.sn-talk-actions{display:flex;align-items:center;gap:8px;margin-top:9px}.sn-talk-close{width:30px;height:30px;border:1px solid #334155;border-radius:9px;background:#0b1423;color:#cbd5e1;font-size:20px;line-height:1;cursor:pointer}.sn-talk-close:hover{border-color:#67e8f9;color:#fff}.sn-talk-state{margin-top:7px;color:#94a3b8;font-size:10px}\
@keyframes snTalkIn{from{opacity:0;transform:translateY(12px) scale(.97)}to{opacity:1;transform:none}}@keyframes snTalkPulse{from{transform:scale(1)}to{transform:scale(1.045)}}@keyframes snTalkBar{from{transform:scaleY(.35)}to{transform:scaleY(1.65)}}\
@media(max-width:520px){.sn-talkwelcome{right:12px;bottom:12px;width:calc(100vw - 24px);gap:10px;padding:11px}.sn-talk-photo-wrap{flex-basis:70px;width:70px;height:70px}.sn-talk-message{font-size:11px}.sn-talk-kicker{font-size:8px}}\
@media(prefers-reduced-motion:reduce){.sn-talkwelcome,.sn-talkwelcome *{animation:none!important}}\
.sn-ex{margin:0 0 14px;padding:12px 14px;border:1px solid rgba(34,211,238,.2);border-radius:.9rem;background:#080c15;color:#cbd5e1;font-family:'Plus Jakarta Sans',system-ui,sans-serif}\
.sn-ex-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}\
.sn-chip{display:inline-block;padding:3px 10px;border-radius:999px;border:1px solid #1e293b;background:#0b1220;font-size:11px;font-weight:700}\
.sn-tl{display:flex;height:24px;border-radius:8px;overflow:hidden;margin-top:10px;border:1px solid #1e293b}\
.sn-seg{height:100%;cursor:pointer;border-right:1px solid #0a0e17;min-width:3px;transition:filter .15s}.sn-seg:hover{filter:brightness(1.5)}\
.sn-chaps{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}\
.sn-chap{padding:3px 8px;border-radius:7px;border:1px solid #1e293b;background:#0b1220;color:#94a3b8;font-size:10px;cursor:pointer;font-family:inherit}.sn-chap b{color:#67e8f9;font-family:'JetBrains Mono',monospace}.sn-chap:hover{border-color:#22d3ee}\
.sn-warn{margin-top:12px;padding:10px 12px;border-radius:.7rem;background:rgba(120,53,15,.25);border:1px solid rgba(251,191,36,.4);color:#fde68a;font-size:12px;line-height:1.5}\
.sn-status{margin-top:8px;font-size:11px;color:#67e8f9;font-family:'JetBrains Mono',monospace}\
@media(max-width:640px){.sn-hide-sm{display:none}#sanan-auth-slot .sn-btn{padding:.42rem .5rem}.sn-modal{border-radius:.9rem}}";
  var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);

  var toastEl = null, toastTimer = null;
  function toast(msg, kind) {
    if (toastEl) toastEl.remove();
    toastEl = h("div", { class: "sn-toast" + (kind === "error" ? " error" : ""), role: "status", text: msg });
    document.body.appendChild(toastEl);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { if (toastEl) toastEl.remove(); }, kind === "error" ? 7000 : 2600);
  }

  function modal(title, wide, bodyEl, onClose) {
    var ov = h("div", { class: "sn-overlay", role: "dialog", "aria-modal": "true", "aria-label": title });
    function close() { ov.remove(); document.removeEventListener("keydown", esc_); if (onClose) onClose(); }
    function esc_(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", esc_);
    ov.addEventListener("mousedown", function (e) { if (e.target === ov) close(); });
    ov.appendChild(h("div", { class: "sn-modal" + (wide ? " sn-wide" : "") },
      h("div", { class: "sn-head" }, h("h2", { text: title }), h("button", { class: "sn-x", "aria-label": "Close", onclick: close, text: "×" })),
      h("div", { class: "sn-body" }, bodyEl)));
    document.body.appendChild(ov);
    var first = ov.querySelector("input,select,button.sn-btn"); if (first) setTimeout(function () { first.focus(); }, 30);
    return { close: close, el: ov };
  }

  /* ---- sign in / create account / reset ---- */
  function openAuth(initial) {
    var mode = initial || "in";
    var box = h("div"), m;
    function render() {
      box.innerHTML = "";
      var msg = h("div");
      var name = h("input", { class: "sn-in", type: "text", autocomplete: "name", placeholder: "Your name" });
      var email = h("input", { class: "sn-in", type: "email", autocomplete: "email", placeholder: "you@example.com" });
      var pass = h("input", { class: "sn-in", type: "password", autocomplete: mode === "up" ? "new-password" : "current-password", placeholder: mode === "up" ? "At least 8 characters" : "Your password" });
      var go = h("button", { class: "sn-btn sn-green", style: "width:100%;justify-content:center;margin-top:16px;padding:.8rem", type: "button", text: mode === "up" ? "Create account" : "Sign in" });
      function say(t, ok) { msg.innerHTML = ""; msg.appendChild(h("div", { class: "sn-msg " + (ok ? "ok" : "err"), text: t })); }
      async function submit() {
        var em = email.value.trim(), pw = pass.value;
        if (!em || !pw) return say("Please enter your email and password.");
        if (mode === "up" && pw.length < 8) return say("Password must be at least 8 characters.");
        go.disabled = true; go.textContent = "Please wait…";
        try {
          if (mode === "up") {
            var r = await sb.auth.signUp({ email: em, password: pw, options: { data: { full_name: name.value.trim() || em.split("@")[0] }, emailRedirectTo: location.origin } });
            if (r.error) throw r.error;
            if (r.data.session) return location.reload();
            say("Account created! Check your email and click the confirmation link, then sign in.", true);
          } else {
            var r2 = await sb.auth.signInWithPassword({ email: em, password: pw });
            if (r2.error) throw r2.error;
            return location.reload();
          }
        } catch (e) { say(niceError(e)); }
        go.disabled = false; go.textContent = mode === "up" ? "Create account" : "Sign in";
      }
      go.addEventListener("click", submit);
      [email, pass, name].forEach(function (i) { i.addEventListener("keydown", function (e) { if (e.key === "Enter") submit(); }); });
      var forgot = h("button", { class: "sn-link", type: "button", text: "Forgot password?", onclick: async function () {
        var em = email.value.trim(); if (!em) return say("Type your email above first, then click “Forgot password?”.");
        var r = await sb.auth.resetPasswordForEmail(em, { redirectTo: location.origin });
        r.error ? say(niceError(r.error)) : say("Password reset link sent. Check your email.", true);
      } });
      box.appendChild(h("div", { class: "sn-tabs" },
        h("button", { class: "sn-tab" + (mode === "in" ? " on" : ""), type: "button", text: "Sign in", onclick: function () { mode = "in"; render(); } }),
        h("button", { class: "sn-tab" + (mode === "up" ? " on" : ""), type: "button", text: "Create account", onclick: function () { mode = "up"; render(); } })));
      if (mode === "up") { box.appendChild(h("label", { class: "sn-lbl", text: "FULL NAME" })); box.appendChild(name); }
      box.appendChild(h("label", { class: "sn-lbl", text: "EMAIL" })); box.appendChild(email);
      box.appendChild(h("label", { class: "sn-lbl", text: "PASSWORD" })); box.appendChild(pass);
      box.appendChild(go); box.appendChild(msg);
      if (mode === "in") box.appendChild(forgot);
    }
    render();
    m = modal("Welcome to SANAN EDU HUB", false, box);
  }

  function openReset() {
    var pw = h("input", { class: "sn-in", type: "password", autocomplete: "new-password", placeholder: "New password (8+ characters)" });
    var msg = h("div");
    var go = h("button", { class: "sn-btn sn-green", style: "width:100%;justify-content:center;margin-top:16px;padding:.8rem", text: "Save new password", onclick: async function () {
      if (pw.value.length < 8) { msg.innerHTML = ""; return msg.appendChild(h("div", { class: "sn-msg err", text: "Password must be at least 8 characters." })); }
      var r = await sb.auth.updateUser({ password: pw.value });
      msg.innerHTML = "";
      if (r.error) return msg.appendChild(h("div", { class: "sn-msg err", text: niceError(r.error) }));
      msg.appendChild(h("div", { class: "sn-msg ok", text: "Password updated ✓" }));
      setTimeout(function () { location.href = location.pathname; }, 900);
    } });
    modal("Choose a new password", false, h("div", null, h("label", { class: "sn-lbl", text: "NEW PASSWORD" }), pw, go, msg));
  }

  /* ---- header button + account menu ---- */
  function renderSlot() {
    var slot = document.getElementById("sanan-auth-slot");
    if (!slot || !configured) return;
    if (slot.firstChild && slot.getAttribute("data-sn") === (session ? "u" : "a") + (S.isAdmin ? "1" : "0")) return;
    slot.innerHTML = "";
    slot.setAttribute("data-sn", (session ? "u" : "a") + (S.isAdmin ? "1" : "0"));
    if (!session) {
      slot.appendChild(h("button", { class: "sn-btn", type: "button", onclick: function () { openAuth("in"); } }, "🔐 ", h("span", { text: "Sign in" })));
      return;
    }
    var nm = (S.profile && S.profile.full_name) || (session.user.email || "").split("@")[0] || "Me";
    var avatar = S.profile && S.profile.avatar_url;
    var avatarNode = avatar
      ? h("img", { class: "sn-avatar", src: avatar, alt: "Profile photo", style: "width:28px;height:28px;border-radius:50%;object-fit:cover;border:1px solid rgba(255,255,255,.25)" })
      : h("span", { class: "sn-avatar", text: nm.charAt(0).toUpperCase() });
    var btn = h("button", { class: "sn-btn", type: "button", "aria-haspopup": "true" },
      avatarNode,
      h("span", { class: "sn-hide-sm", text: nm.length > 14 ? nm.slice(0, 13) + "…" : nm }),
      S.isAdmin ? h("span", { class: "sn-badge admin sn-hide-sm", text: "ADMIN" }) : null);
    btn.addEventListener("click", function (e) { e.stopPropagation(); openMenu(btn, nm); });
    slot.appendChild(btn);
  }
  var menuEl = null;
  function openMenu(anchor, nm) {
    if (menuEl) { menuEl.remove(); menuEl = null; return; }
    var r = anchor.getBoundingClientRect();
    menuEl = h("div", { class: "sn-menu", style: "top:" + (r.bottom + 8) + "px;right:" + Math.max(8, window.innerWidth - r.right) + "px" },
      h("div", { style: "font-weight:800;font-size:13px", text: nm }),
      h("div", { style: "font-size:11px;color:#94a3b8;margin:2px 0 6px;word-break:break-all", text: session.user.email }),
      h("span", { class: "sn-badge " + (S.isAdmin ? "admin" : "member"), text: S.isAdmin ? "ADMINISTRATOR" : "MEMBER" }),
      h("button", { class: "sn-btn sn-ghost", type: "button", text: "📷 " + (S.profile && S.profile.avatar_url ? "Change profile photo" : "Add profile photo"), onclick: function () { closeMenu(); chooseProfilePhoto(); } }),
      S.isAdmin ? h("button", { class: "sn-btn sn-green", type: "button", text: "⚙ Admin panel", onclick: function () { closeMenu(); openAdmin("lectures"); } }) : null,
      S.isAdmin ? h("button", { class: "sn-btn sn-ghost", type: "button", text: "👥 Member checking", onclick: function () { closeMenu(); openAdmin("members"); } }) : null,
      h("button", { class: "sn-btn sn-ghost", type: "button", text: "Sign out", onclick: async function () {
        await saveUser().catch(function () {});
        await sb.auth.signOut(); rdel(KEY_STATS); rdel(KEY_PROG); location.reload();
      } }));
    document.body.appendChild(menuEl);
    setTimeout(function () { document.addEventListener("click", closeMenu, { once: true }); }, 0);
  }
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }

  function chooseProfilePhoto() {
    if (!session || !sb) return;
    var input = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", style: "display:none" });
    input.addEventListener("change", async function () {
      var file = input.files && input.files[0];
      if (!file) return;
      if (["image/jpeg", "image/png", "image/webp"].indexOf(file.type) < 0) return toast("Choose a JPG, PNG, or WebP image.", "error");
      if (file.size > 3 * 1024 * 1024) return toast("Profile photos must be 3 MB or smaller.", "error");
      var ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      var path = session.user.id + "/profile." + ext;
      toast("Uploading profile photo…");
      try {
        var uploaded = await sb.storage.from("profile-avatars").upload(path, file, {
          upsert: true, contentType: file.type, cacheControl: "3600"
        });
        if (uploaded.error) throw uploaded.error;
        var publicUrl = sb.storage.from("profile-avatars").getPublicUrl(path).data.publicUrl;
        publicUrl += (publicUrl.indexOf("?") >= 0 ? "&" : "?") + "v=" + Date.now();
        var saved = await sb.from("sanan_profiles").update({ avatar_url: publicUrl }).eq("id", session.user.id);
        if (saved.error) throw saved.error;
        S.profile = Object.assign({}, S.profile || {}, { avatar_url: publicUrl });
        toast("Profile photo updated ✓");
        renderSlot();
      } catch (error) {
        console.error("[SANAN] profile photo upload failed", error);
        toast(niceError(error) || "Could not upload profile photo. Please try again.", "error");
      } finally {
        input.remove();
      }
    });
    document.body.appendChild(input);
    input.click();
  }

  /* ---- admin panel ---- */
  function openAdmin(initialTab) {
    if (!S.isAdmin) return;
    var changed = false, tab = initialTab === "members" ? "members" : "lectures";
    var body = h("div");
    var mm = modal("Admin panel", true, body, function () { if (changed) location.reload(); });
    function tabs() {
      return h("div", { class: "sn-tabs" },
        h("button", { class: "sn-tab" + (tab === "lectures" ? " on" : ""), type: "button", text: "🎞 Lectures & media", onclick: function () { tab = "lectures"; draw(); } }),
        h("button", { class: "sn-tab" + (tab === "members" ? " on" : ""), type: "button", text: "👥 Members", onclick: function () { tab = "members"; draw(); } }));
    }
    async function draw() {
      body.innerHTML = ""; body.appendChild(tabs());
      var holder = h("div", { style: "margin-top:12px" }, h("div", { class: "sn-msg ok", text: "Loading…" }));
      body.appendChild(holder);
      try { tab === "lectures" ? await drawLectures(holder) : await drawMembers(holder); }
      catch (e) { holder.innerHTML = ""; holder.appendChild(h("div", { class: "sn-msg err", text: niceError(e) })); }
    }
    async function drawLectures(holder) {
      var r = await sb.from("sanan_lectures").select("id,title,data,video_path,sort_order").order("sort_order", { ascending: false });
      if (r.error) throw r.error;
      holder.innerHTML = "";
      holder.appendChild(h("div", { style: "font-size:12px;color:#94a3b8;margin-bottom:10px;line-height:1.5", text: "To add a lecture or upload a video, close this panel and use the green “Add Lecture Video” button. Videos up to " + MAX_MB + " MB can be uploaded; for bigger ones, paste a YouTube link." }));
      var fixMedia = h("button", { class: "sn-btn", type: "button", style: "margin:0 0 12px 0", text: "Fix existing video thumbnails and durations", onclick: async function (event) {
        var button = event.currentTarget;
        var candidates = r.data.filter(function (row) {
          var data = row.data || {};
          var needsDuration = !data.duration || data.duration === "12:00" || data.duration === "Duration unavailable";
          var thumbnailValue = String(data.thumbnail || "");
          var isGenericThumb = !thumbnailValue || thumbnailValue.indexOf("photo-1516321318423-f06f85e504f3") >= 0;
          var needsThumbnail = isGenericThumb || (!data.thumbnailPath && thumbnailValue.indexOf("data:image/") === 0);
          return (needsDuration || needsThumbnail) && (row.video_path || data.videoUrl);
        });
        if (!candidates.length) return toast("No video details need fixing.");
        button.disabled = true;
        var updated = 0, skipped = 0;
        for (var i = 0; i < candidates.length; i++) {
          var row = candidates[i], data = row.data || {};
          button.textContent = "Fixing video " + (i + 1) + " of " + candidates.length + "…";
          try {
            var info;
            if (row.video_path) {
              var downloaded = await sb.storage.from(BUCKET).download(row.video_path);
              if (downloaded.error || !downloaded.data) throw downloaded.error || new Error("Could not download the saved video for thumbnail capture.");
              info = await getVideoMetadata(downloaded.data, "direct");
            } else {
              info = await getVideoMetadata(data.videoUrl || "", data.videoType === "youtube" ? "youtube" : "direct");
            }

            var nextData = Object.assign({}, data);
            if (needsDurationForRepair(data.duration)) nextData.duration = info.duration || "Duration unavailable";

            var oldThumb = String(data.thumbnail || "");
            var thumbNeedsRepair = !oldThumb || oldThumb.indexOf("photo-1516321318423-f06f85e504f3") >= 0 || (!data.thumbnailPath && oldThumb.indexOf("data:image/") === 0);
            if (thumbNeedsRepair) {
              var thumbValue = info.thumbnail;
              if (thumbValue && thumbValue.startsWith("data:image/")) {
                var uploadedThumb = await uploadVideoThumbnail(thumbValue);
                nextData.thumbnailPath = uploadedThumb.path;
                nextData.thumbnail = uploadedThumb.url;
              } else if (thumbValue && /^https?:\/\//i.test(thumbValue)) {
                nextData.thumbnail = thumbValue;
                delete nextData.thumbnailPath;
              } else {
                var designed = makeVideoThumbnail(row.title, data.topic);
                try {
                  var generatedThumb = await uploadVideoThumbnail(designed);
                  nextData.thumbnailPath = generatedThumb.path;
                  nextData.thumbnail = generatedThumb.url;
                } catch (_) {
                  nextData.thumbnail = designed;
                }
              }
            }

            if (!nextData.duration && info.duration) nextData.duration = info.duration;
            var saved = await sb.from("sanan_lectures").update({ data: nextData, updated_at: new Date().toISOString() }).eq("id", row.id);
            if (saved.error) throw saved.error;
            updated++;
          } catch (error) {
            console.warn("[SANAN] video metadata update failed for " + row.id, error);
            skipped++;
          }
        }
        button.disabled = false;
        button.textContent = "Fix existing video thumbnails and durations";
        toast("Updated " + updated + " video(s). Could not update " + skipped + ".");
        if (updated) setTimeout(function () { location.reload(); }, 1000);
      }});
      function needsDurationForRepair(value) {
        return !value || value === "12:00" || value === "Duration unavailable";
      }
      holder.appendChild(fixMedia);
      if (!r.data.length) {
        holder.appendChild(h("div", { class: "sn-msg ok", text: "The database has no lectures yet, so visitors currently see the built-in sample lectures. Add your own, or copy the samples into the database:" }));
        holder.appendChild(h("button", { class: "sn-btn", type: "button", style: "margin-top:10px", text: "Import sample lectures", onclick: async function () {
          var cur = jget(KEY_LEC, []), base = Date.now();
          var rows = cur.map(function (l, i) { return { id: l.id, title: l.title, data: strip(l), video_path: pathFromUrl(l.videoUrl), sort_order: base - i * 1000 }; });
          if (!rows.length) return toast("Open the site once as admin first, then try again.", "error");
          var u = await sb.from("sanan_lectures").upsert(rows); if (u.error) return toast(niceError(u.error), "error");
          changed = true; toast("Imported " + rows.length + " lectures ✓"); draw();
        } }));
        return;
      }
      r.data.forEach(function (row) {
        var d = row.data || {}, kind = row.video_path ? "Uploaded video" : d.videoType === "youtube" ? "YouTube" : "Video link";
        holder.appendChild(h("div", { class: "sn-row" },
          h("div", { class: "grow" }, h("div", { class: "t", text: row.title }), h("div", { class: "s", text: (d.topic || "—") + " · " + kind })),
          h("button", { class: "sn-btn sn-danger", type: "button", text: "Delete", onclick: async function (e) {
            if (!confirm("Delete “" + row.title + "”" + (row.video_path ? " and its uploaded video" : "") + "? This cannot be undone.")) return;
            e.target.disabled = true;
            var del = await sb.from("sanan_lectures").delete().eq("id", row.id);
            if (del.error) { e.target.disabled = false; return toast(niceError(del.error), "error"); }
            if (row.video_path) await sb.storage.from(BUCKET).remove([row.video_path]);
            remoteIds.delete(row.id); baseStripped.delete(row.id);
            changed = true; toast("Deleted ✓"); draw();
          } })));
      });
    }
    async function drawMembers(holder) {
      var r = await sb.from("sanan_profiles").select("id,email,full_name,role,blocked,created_at").order("created_at", { ascending: false });
      if (r.error) throw r.error;
      holder.innerHTML = "";
      var q = h("input", { class: "sn-in", placeholder: "Search members by name or email…", style: "margin-bottom:10px" });
      var list = h("div");
      holder.appendChild(h("div", { style: "font-size:12px;color:#94a3b8;margin-bottom:8px", text: r.data.length + " member" + (r.data.length === 1 ? "" : "s") + ". Blocked members lose access to AI features and cannot hold admin rights. To fully delete an account, remove it under Authentication → Users in Supabase." }));
      holder.appendChild(q); holder.appendChild(list);
      function paint() {
        var f = q.value.trim().toLowerCase(); list.innerHTML = "";
        r.data.filter(function (p) { return !f || (p.email || "").toLowerCase().indexOf(f) >= 0 || (p.full_name || "").toLowerCase().indexOf(f) >= 0; }).forEach(function (p) {
          var me = p.id === session.user.id;
          var sel = h("select", { class: "sn-sel", "aria-label": "Role", disabled: me ? "disabled" : false },
            h("option", { value: "member", text: "Member" }), h("option", { value: "admin", text: "Admin" }));
          sel.value = p.role;
          sel.addEventListener("change", async function () {
            var x = await sb.rpc("sanan_admin_set_role", { target: p.id, new_role: sel.value });
            if (x.error) { sel.value = p.role; return toast(niceError(x.error), "error"); }
            p.role = sel.value; toast("Role updated ✓");
          });
          var blk = h("button", { class: "sn-btn " + (p.blocked ? "sn-ghost" : "sn-danger"), type: "button", disabled: me ? "disabled" : false, text: p.blocked ? "Unblock" : "Block", onclick: async function () {
            var x = await sb.rpc("sanan_admin_set_blocked", { target: p.id, is_blocked: !p.blocked });
            if (x.error) return toast(niceError(x.error), "error");
            p.blocked = !p.blocked; paint(); toast(p.blocked ? "Member blocked" : "Member unblocked");
          } });
          list.appendChild(h("div", { class: "sn-row" },
            h("div", { class: "grow" },
              h("div", { class: "t" }, (p.full_name || "(no name)") + (me ? "  (you)" : ""), " ", p.blocked ? h("span", { class: "sn-badge blocked", text: "BLOCKED" }) : null),
              h("div", { class: "s", text: (p.email || "") + " · joined " + new Date(p.created_at).toLocaleDateString() })),
            sel, blk));
        });
        if (!list.firstChild) list.appendChild(h("div", { class: "sn-msg ok", text: "No members match." }));
      }
      q.addEventListener("input", paint); paint();
    }
    draw();
  }

  /* ------------------------- wiring after the app loads ------------------------- */
  if (configured) {
    var mo = new MutationObserver(function () { renderSlot(); ensureLeaderboardButtons(); });
    function ensureLeaderboardButtons() {
      var header = document.querySelector("header");
      if (!header) return;
      var nav = header.querySelector("nav.sanan-header-nav");
      if (nav && !nav.querySelector("[data-sanan-leaderboard]")) {
        var desktop = h("button", { type: "button", "data-sanan-leaderboard": "desktop", title: "Open student leaderboard", class: "flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold" });
        desktop.style.cssText = "background:rgba(120,53,15,.22);color:#fbbf24;border:1px solid rgba(245,158,11,.35);white-space:nowrap";
        desktop.appendChild(h("span", { text: "🏆" }));
        desktop.appendChild(h("span", { text: "Leaderboard" }));
        desktop.addEventListener("click", openLeaderboard);
        nav.appendChild(desktop);
      }
      var mobile = Array.from(header.children).find(function (child) { return child.classList && child.classList.contains("md:hidden"); });
      if (mobile && !mobile.querySelector("[data-sanan-leaderboard]")) {
        var mobileButton = h("button", { type: "button", "data-sanan-leaderboard": "mobile", title: "Open student leaderboard" });
        mobileButton.style.cssText = "display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:4px 8px;border-radius:9px;color:#fbbf24;font-size:10px;font-weight:700;cursor:pointer";
        mobileButton.appendChild(h("span", { text: "🏆", style: "font-size:16px;line-height:1.1" }));
        mobileButton.appendChild(h("span", { text: "Board" }));
        mobileButton.addEventListener("click", openLeaderboard);
        mobile.appendChild(mobileButton);
      }
    }
    function observeAppHeader() {
      if (document.body) {
        mo.observe(document.body, { childList: true, subtree: true });
        renderSlot();
        ensureLeaderboardButtons();
      }
    }
    // This file is loaded dynamically after the Supabase CDN. DOMContentLoaded
    // may already have fired, so handle both early and late script loading.
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", observeAppHeader, { once: true });
    } else {
      observeAppHeader();
    }
    S.ready.then(function () {
      if (!sb) return;
      renderSlot();
      ensureLeaderboardButtons();
      setTimeout(function () {
        if (startupNotice) whenBody(function () { toast(startupNotice[0], startupNotice[1]); });
      }, 1200);
      setTimeout(function () { whenBody(maybeWelcome); }, 900);
    });
  }
  window.addEventListener("beforeunload", function () { if (userTimer) { clearTimeout(userTimer); saveUser(); } });
})();
