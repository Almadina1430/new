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

    var mobileWelcomeVoice = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || "") || (navigator.maxTouchPoints > 1 && window.matchMedia && window.matchMedia("(hover: none)").matches) || (window.matchMedia && window.matchMedia("(max-width: 680px)").matches);
    var message = mobileWelcomeVoice
      ? "Assalamu alaikum. Welcome to Sanan Edu Hub. You can explore our lectures, learning resources, flashcards, and quizzes. Let's get started."
      : "Assalamu Alaikum! Welcome to SANAN EDU HUB. I'm Sanan. You'll learn something new every time. Explore our lectures, learning resources, flashcards and quizzes. Let's get started!";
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
        function score(voice) {
          var name = String(voice.name || "");
          var lang = String(voice.lang || "").toLowerCase().replace(/_/g, "-");
          return (maleName.test(name) ? 100 : 0) +
            (/(?:premium|enhanced|natural|online|neural)/i.test(name) ? 35 : 0) +
            (lang === "en-us" ? 30 : lang.indexOf("en-us-") === 0 ? 25 : 0) +
            (voice.localService ? 5 : 0);
        }
        var male = english.filter(function (voice) { return maleName.test(voice.name || ""); });
        male.sort(function (a, b) { return score(b) - score(a); });
        english.sort(function (a, b) { return score(b) - score(a); });
        return { voice: male[0] || english[0] || null, male: !!male[0] };
      }

      try {
        window.speechSynthesis.cancel();
        state.textContent = "Preparing a natural male welcome voice…";
        var attempts = 0;
        function startWhenReady() {
          if (!panel.isConnected) return;
          var voices = window.speechSynthesis.getVoices();
          if (!voices.length && attempts < 24) {
            attempts++;
            setTimeout(startWhenReady, 150);
            return;
          }

          var selected = selectVoice(voices);
          var utterance = new window.SpeechSynthesisUtterance(message);
          utterance.lang = selected.voice ? selected.voice.lang : "en-US";
          utterance.rate = mobileWelcomeVoice ? 0.96 : 0.98;
          utterance.pitch = mobileWelcomeVoice ? 1.0 : 1.07;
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
  /* ---- Lamp login: presentation only. Supabase auth calls remain unchanged. ---- */
  function openAuth(initial, entrance) {
    entrance = entrance === true;
    var mode = initial || "in";
    var box = h("div");
    var overlay = h("div", { class: "sn-lamp-overlay", role: "dialog", "aria-modal": "true", "aria-label": "SANAN EDU HUB sign in", "data-light": "on" });
    var close = function () {
      if (entrance) return;
      overlay.remove();
      document.removeEventListener("keydown", esc);
    };
    function esc(e) { if (e.key === "Escape") close(); }

    if (!document.getElementById("sn-lamp-login-style")) {
      var lampStyle = document.createElement("style");
      lampStyle.id = "sn-lamp-login-style";
      lampStyle.textContent = [
        ".sn-lamp-overlay{--lamp-gold:#ffc477;--lamp-bright:#ffb45c;position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;overflow:auto;padding:clamp(12px,2.4vw,32px);background:#120b0a;color:#f8eee3;font-family:'Plus Jakarta Sans',system-ui,sans-serif;isolation:isolate;transition:background .8s ease}",
        ".sn-lamp-overlay:before{content:'';position:fixed;inset:0;z-index:-2;background:radial-gradient(ellipse at 24% 48%,rgba(190,94,34,.34),transparent 46%),radial-gradient(ellipse at 80% 12%,rgba(111,61,40,.2),transparent 34%),linear-gradient(120deg,#24120d 0%,#1a0e0f 48%,#0e0b12 100%);transition:filter .8s ease,background .8s ease}",
        ".sn-lamp-overlay:after{content:'';position:fixed;inset:0;z-index:-1;pointer-events:none;background:radial-gradient(ellipse at center,transparent 35%,rgba(0,0,0,.56) 100%)}",
        ".sn-lamp-overlay[data-light='dim']{--lamp-gold:#a6b8ed;--lamp-bright:#829bdc;background:#090d19}",
        ".sn-lamp-overlay[data-light='dim']:before{background:radial-gradient(ellipse at 24% 48%,rgba(67,93,157,.28),transparent 46%),radial-gradient(ellipse at 80% 12%,rgba(81,61,120,.18),transparent 34%),linear-gradient(120deg,#10192a 0%,#10121f 48%,#090b13 100%)}",
        ".sn-lamp-layout{width:min(1240px,100%);min-height:min(790px,calc(100dvh - 48px));display:grid;grid-template-columns:minmax(0,1.08fr) minmax(390px,.92fr);align-items:center;gap:clamp(22px,4vw,64px);margin:auto}",
        ".sn-lamp-scene{position:relative;min-height:min(730px,calc(100dvh - 72px));height:100%;overflow:hidden;border-radius:28px;background:linear-gradient(145deg,rgba(111,57,31,.46),rgba(37,20,22,.08) 48%,rgba(12,12,22,.12));box-shadow:inset 0 1px 0 rgba(255,255,255,.08);transition:background .8s ease}",
        ".sn-lamp-scene:before{content:'';position:absolute;inset:0;background:radial-gradient(ellipse at 38% 56%,rgba(214,130,67,.28),transparent 45%),linear-gradient(90deg,rgba(255,195,120,.05),transparent 75%);transition:opacity .8s ease}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-scene{background:linear-gradient(145deg,rgba(36,55,95,.4),rgba(18,22,41,.12) 48%,rgba(8,11,20,.16))}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-scene:before{opacity:.28}",
        ".sn-lamp-room-glow{position:absolute;width:540px;height:540px;left:38%;top:47%;transform:translate(-50%,-50%);border-radius:50%;background:radial-gradient(circle,rgba(255,179,94,.22),rgba(185,93,45,.12) 35%,transparent 70%);filter:blur(10px);transition:all .9s ease;pointer-events:none}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-room-glow{background:radial-gradient(circle,rgba(119,152,230,.2),rgba(71,89,153,.1) 38%,transparent 70%);transform:translate(-50%,-50%) scale(.72)}",
        ".sn-lamp-beam{position:absolute;width:min(680px,110%);height:76%;left:38%;top:18%;transform:translateX(-50%);clip-path:polygon(42% 0,58% 0,100% 100%,0 100%);background:linear-gradient(180deg,rgba(255,206,143,.2),rgba(255,178,100,.08) 50%,transparent);filter:blur(12px);opacity:.9;transition:opacity .8s ease,background .8s ease;pointer-events:none}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-beam{opacity:.18;background:linear-gradient(180deg,rgba(143,170,255,.2),rgba(94,120,200,.05),transparent)}",
        ".sn-lamp-visual{position:absolute;z-index:2;left:38%;bottom:7%;width:310px;height:590px;transform:translateX(-50%);border:0;background:transparent;cursor:pointer;padding:0;outline:none;transition:filter .8s ease,transform .35s ease;filter:drop-shadow(0 22px 25px rgba(0,0,0,.26))}",
        ".sn-lamp-visual:hover{transform:translateX(-50%) translateY(-4px)}.sn-lamp-visual:focus-visible{outline:2px solid var(--lamp-gold);outline-offset:8px;border-radius:40px}",
        ".sn-lamp-shade{position:absolute;z-index:4;top:64px;left:50%;transform:translateX(-50%);width:210px;height:145px;clip-path:polygon(13% 0,87% 0,100% 94%,0 94%);border-radius:32px 32px 14px 14px;background:repeating-linear-gradient(90deg,rgba(255,239,202,.94) 0 9px,rgba(217,157,91,.92) 9px 15px,rgba(255,221,164,.96) 15px 23px);box-shadow:inset 0 -15px 22px rgba(115,65,30,.3),0 12px 28px rgba(255,184,99,.28);transition:filter .8s ease,background .8s ease}",
        ".sn-lamp-shade:before{content:'';position:absolute;left:0;right:0;top:0;height:14px;border-radius:50%;background:linear-gradient(90deg,#a96a35,#f5d49c 32%,#a96a35 68%,#f5d49c)}",
        ".sn-lamp-shade:after{content:'';position:absolute;left:5%;right:5%;bottom:0;height:14px;border-radius:50%;background:linear-gradient(90deg,rgba(125,74,35,.5),rgba(255,239,202,.7),rgba(125,74,35,.45))}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-shade{filter:saturate(.5) brightness(.65);background:repeating-linear-gradient(90deg,#9eabc9 0 9px,#68799f 9px 15px,#b2bdd7 15px 23px)}",
        ".sn-lamp-finial{position:absolute;z-index:5;top:47px;left:50%;width:8px;height:20px;transform:translateX(-50%);border-radius:8px 8px 2px 2px;background:linear-gradient(90deg,#8a5a2c,#f5d28d,#8a5a2c)}",
        ".sn-lamp-neck{position:absolute;z-index:3;top:194px;left:50%;width:17px;height:20px;transform:translateX(-50%);background:linear-gradient(90deg,#76502c,#e6c17d,#76502c)}",
        ".sn-lamp-stem{position:absolute;z-index:2;top:210px;left:50%;width:9px;height:315px;transform:translateX(-50%);background:linear-gradient(90deg,#5b3c23,#d8ad68 42%,#8d6338 75%,#4b321f);border-radius:8px}",
        ".sn-lamp-foot{position:absolute;z-index:2;left:50%;bottom:25px;width:20px;height:20px;transform:translateX(-50%);border-radius:50%;background:radial-gradient(circle at 35% 30%,#f6d995,#9a6a34 70%);box-shadow:0 3px 7px rgba(0,0,0,.35)}",
        ".sn-lamp-leg{position:absolute;z-index:1;top:510px;left:50%;width:7px;height:95px;transform-origin:top center;border-radius:8px;background:linear-gradient(90deg,#654323,#d4a66b,#704a2b)}",
        ".sn-lamp-leg.a{transform:translateX(-50%) rotate(16deg)}.sn-lamp-leg.b{transform:translateX(-50%) rotate(-16deg)}",
        ".sn-lamp-chain{position:absolute;z-index:6;top:190px;left:calc(50% + 16px);width:36px;height:105px;border-right:3px dotted rgba(245,218,171,.9);border-bottom:3px dotted rgba(245,218,171,.8);border-radius:0 0 30px 0;transform:rotate(8deg);filter:drop-shadow(0 1px 2px rgba(0,0,0,.45));transition:transform .4s ease}",
        ".sn-lamp-chain:after{content:'';position:absolute;right:-5px;bottom:-8px;width:10px;height:15px;border-radius:8px;background:linear-gradient(90deg,#76502c,#f0d094,#76502c)}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-chain{transform:rotate(-8deg) translateY(9px)}",
        ".sn-lamp-floor{position:absolute;left:5%;right:5%;bottom:6%;height:34px;border-radius:50%;background:radial-gradient(ellipse,rgba(0,0,0,.6),transparent 70%);filter:blur(5px)}",
        ".sn-lamp-instruction{position:absolute;left:8%;bottom:18%;z-index:3;color:rgba(255,226,190,.68);font:700 10px 'JetBrains Mono',monospace;letter-spacing:.2em;text-transform:uppercase;transition:color .8s ease}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-instruction{color:rgba(188,205,255,.62)}",
        ".sn-lamp-brand-note{position:absolute;right:5%;left:auto;top:8%;z-index:3;width:32%;max-width:200px;text-align:right;color:rgba(255,232,206,.7);font:700 10px 'JetBrains Mono',monospace;letter-spacing:.2em}",
        ".sn-lamp-brand-note b{display:block;margin-top:7px;color:#fff1de;font:500 clamp(19px,2.4vw,28px) Georgia,serif;letter-spacing:-.03em;line-height:1.12}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-brand-note{color:rgba(205,216,255,.65)}.sn-lamp-overlay[data-light='dim'] .sn-lamp-brand-note b{color:#e3eaff}",
        ".sn-lamp-card-wrap{display:flex;align-items:center;justify-content:center;padding:8px 10px 8px 0}",
        ".sn-lamp-card{position:relative;width:100%;max-width:460px;padding:clamp(25px,3.1vw,42px);border:1px solid rgba(255,224,193,.28);border-radius:27px;background:linear-gradient(145deg,rgba(89,68,68,.62),rgba(35,27,37,.66));backdrop-filter:blur(28px) saturate(125%);-webkit-backdrop-filter:blur(28px) saturate(125%);box-shadow:0 28px 85px rgba(0,0,0,.4),inset 0 1px 0 rgba(255,255,255,.16);overflow:hidden;transition:border-color .8s ease,background .8s ease,box-shadow .8s ease}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-card{border-color:rgba(167,190,255,.25);background:linear-gradient(145deg,rgba(43,58,87,.62),rgba(24,28,48,.72));box-shadow:0 28px 85px rgba(0,0,0,.5),inset 0 1px 0 rgba(225,235,255,.13)}",
        ".sn-lamp-card:before{content:'';position:absolute;inset:0;pointer-events:none;background:radial-gradient(circle at 92% 4%,rgba(255,213,165,.13),transparent 34%)}",
        ".sn-lamp-card-inner{position:relative;z-index:1}",
        ".sn-lamp-topline{display:flex;align-items:center;justify-content:space-between;margin-bottom:29px}",
        ".sn-lamp-brand{display:flex;align-items:center;gap:10px;color:#f5d9ae;font:800 10px 'JetBrains Mono',monospace;letter-spacing:.22em}",
        ".sn-lamp-brand-mark{display:grid;place-items:center;width:34px;height:34px;border-radius:11px;border:1px solid rgba(255,211,158,.32);background:rgba(255,191,112,.12);font-size:16px;color:#ffd08b;box-shadow:0 0 20px rgba(255,179,93,.12)}",
        ".sn-lamp-status{padding:6px 10px;border:1px solid rgba(255,228,203,.2);border-radius:999px;color:rgba(255,235,214,.73);font:700 9px 'JetBrains Mono',monospace;letter-spacing:.12em}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-brand{color:#cfdbff}.sn-lamp-overlay[data-light='dim'] .sn-lamp-brand-mark{color:#c9d8ff;border-color:rgba(174,194,255,.3);background:rgba(133,164,255,.1)}.sn-lamp-overlay[data-light='dim'] .sn-lamp-status{color:#c0cfff;border-color:rgba(174,194,255,.2)}",
        ".sn-lamp-heading{margin:0;color:#fff5e9;font:400 clamp(32px,3.2vw,42px)/1.04 Georgia,'Times New Roman',serif;letter-spacing:-.045em}",
        ".sn-lamp-subheading{margin:7px 0 27px;color:#e8bc8e;font:italic 400 clamp(20px,2.3vw,27px)/1.18 Georgia,'Times New Roman',serif}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-heading{color:#f1f4ff}.sn-lamp-overlay[data-light='dim'] .sn-lamp-subheading{color:#b9c9f5}",
        ".sn-lamp-fields{display:grid;gap:14px}",
        ".sn-lamp-field label{display:block;margin:0 0 7px 1px;color:rgba(255,232,210,.68);font:700 9px 'JetBrains Mono',monospace;letter-spacing:.19em}",
        ".sn-lamp-input-wrap{position:relative}",
        ".sn-lamp-input{width:100%;height:52px;padding:0 46px 0 15px;border-radius:13px;border:1px solid rgba(255,228,207,.13);background:rgba(16,13,19,.42);color:#fff4e7;font:500 13px 'Plus Jakarta Sans',system-ui,sans-serif;outline:none;transition:border-color .2s,box-shadow .2s,background .2s}",
        ".sn-lamp-input::placeholder{color:rgba(255,232,210,.35)}.sn-lamp-input:focus{border-color:rgba(255,195,127,.65);background:rgba(13,11,17,.62);box-shadow:0 0 0 3px rgba(255,187,111,.12)}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-field label{color:rgba(205,219,255,.7)}.sn-lamp-overlay[data-light='dim'] .sn-lamp-input{border-color:rgba(190,207,255,.16);background:rgba(8,12,24,.45);color:#f0f4ff}.sn-lamp-overlay[data-light='dim'] .sn-lamp-input:focus{border-color:rgba(163,188,255,.68);box-shadow:0 0 0 3px rgba(130,160,255,.13)}",
        ".sn-lamp-field-icon{position:absolute;top:50%;left:15px;transform:translateY(-50%);color:rgba(255,219,177,.64);font-size:15px;pointer-events:none}",
        ".sn-lamp-input.has-icon{padding-left:42px}.sn-lamp-eye{position:absolute;top:50%;right:10px;transform:translateY(-50%);border:0;background:transparent;color:rgba(255,232,210,.6);font-size:11px;font-weight:700;cursor:pointer;padding:8px}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-field-icon,.sn-lamp-overlay[data-light='dim'] .sn-lamp-eye{color:#b9c9f5}",
        ".sn-lamp-options{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:17px}",
        ".sn-lamp-session-note{color:rgba(255,232,210,.62);font-size:10px;line-height:1.4}",
        ".sn-lamp-link{border:0;background:transparent;padding:0;color:#f2c58e;font:700 11px 'Plus Jakarta Sans',system-ui,sans-serif;text-decoration:underline;text-underline-offset:3px;cursor:pointer}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-link{color:#c1d0ff}",
        ".sn-lamp-submit{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:54px;margin-top:24px;border:0;border-radius:14px;background:linear-gradient(100deg,#f5cc87,#ee9848);color:#382113;font:800 13px 'Plus Jakarta Sans',system-ui,sans-serif;cursor:pointer;box-shadow:0 10px 25px rgba(231,142,63,.22);transition:transform .2s,filter .2s,box-shadow .2s}",
        ".sn-lamp-submit:hover{transform:translateY(-2px);filter:brightness(1.06);box-shadow:0 14px 28px rgba(231,142,63,.3)}.sn-lamp-submit:disabled{opacity:.6;cursor:wait;transform:none}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-submit{background:linear-gradient(100deg,#b9caff,#849fe5);color:#121a32;box-shadow:0 10px 25px rgba(102,137,222,.2)}",
        ".sn-lamp-footer{margin:19px 0 0;text-align:center;color:rgba(255,232,210,.62);font-size:11px}.sn-lamp-footer button{margin-left:4px}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-footer{color:rgba(205,219,255,.64)}",
        ".sn-lamp-message{min-height:0}.sn-lamp-message:empty{display:none}.sn-lamp-message .sn-msg{margin-top:12px}",
        ".sn-lamp-close{position:fixed;top:18px;right:22px;z-index:5;width:40px;height:40px;border:1px solid rgba(255,232,210,.2);border-radius:50%;background:rgba(0,0,0,.2);color:#f8eee3;font-size:24px;line-height:1;cursor:pointer;backdrop-filter:blur(12px)}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-close{color:#e1e9ff;border-color:rgba(190,207,255,.2)}",
        ".sn-lamp-visual:after{content:'';position:absolute;left:50%;top:180px;width:11px;height:11px;transform:translateX(-50%);border-radius:50%;background:#fff5d8;box-shadow:0 0 18px 9px rgba(255,211,145,.9),0 0 78px 35px rgba(255,179,92,.5);opacity:.9;transition:all .8s ease;pointer-events:none}",
        ".sn-lamp-overlay[data-light='dim'] .sn-lamp-visual:after{background:#cbd8ff;box-shadow:0 0 10px 5px rgba(181,202,255,.55),0 0 45px 20px rgba(112,145,230,.25);opacity:.45}",
        ".sn-lamp-visual:active .sn-lamp-chain{transform:rotate(14deg) translateY(7px)}",
        "@media(max-width:900px){.sn-lamp-overlay{align-items:flex-start}.sn-lamp-layout{grid-template-columns:minmax(0,1fr) minmax(340px,.95fr);gap:12px;min-height:calc(100dvh - 30px)}.sn-lamp-scene{min-height:640px}.sn-lamp-visual{left:47%;transform:translateX(-50%) scale(.86);transform-origin:bottom center}.sn-lamp-visual:hover{transform:translateX(-50%) scale(.86) translateY(-4px)}.sn-lamp-instruction{left:4%;font-size:8px}.sn-lamp-brand-note{top:1%;right:4%;left:auto;width:34%;max-width:180px;font-size:7px;letter-spacing:.08em;line-height:1.25;text-align:right}.sn-lamp-brand-note b{font-size:15px;line-height:1.05;margin-top:3px}}",
        "@media(max-width:680px){.sn-lamp-overlay{padding:12px;align-items:flex-start}.sn-lamp-layout{display:flex;flex-direction:column;gap:12px;min-height:0}.sn-lamp-scene{min-height:300px;height:300px;flex:none;border-radius:19px}.sn-lamp-room-glow{width:300px;height:300px;left:50%;top:55%}.sn-lamp-beam{height:230px;top:12%;left:50%;width:360px}.sn-lamp-visual{left:50%;bottom:0;transform:translateX(-50%) scale(.45);transform-origin:bottom center}.sn-lamp-visual:hover{transform:translateX(-50%) scale(.45) translateY(-3px)}.sn-lamp-brand-note{top:9px;left:50%;right:auto;transform:translateX(-50%);width:94%;max-width:none;font-size:7px;letter-spacing:.08em;line-height:1.2;text-align:center}.sn-lamp-brand-note b{font-size:15px;line-height:1.05;margin-top:2px}.sn-lamp-instruction{left:12px;right:auto;bottom:13px;width:105px;font-size:6px;line-height:1.35;letter-spacing:.06em}.sn-lamp-floor{bottom:4%;height:16px}.sn-lamp-card-wrap{padding:0 0 8px}.sn-lamp-card{max-width:none;padding:24px 20px;border-radius:20px}.sn-lamp-topline{margin-bottom:22px}.sn-lamp-heading{font-size:34px}.sn-lamp-subheading{font-size:21px;margin-bottom:22px}.sn-lamp-close{top:16px;right:16px;width:34px;height:34px}}",
        "@media(prefers-reduced-motion:reduce){.sn-lamp-overlay,.sn-lamp-overlay *{transition:none!important;animation:none!important}}"
      ].join("");
      var mobileDevice = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || "") ||
        (navigator.maxTouchPoints > 1 && window.matchMedia && window.matchMedia("(hover: none)").matches);
      if (mobileDevice) {
        lampStyle.textContent +=
          ".sn-lamp-overlay{position:fixed!important;inset:0!important;overflow-y:auto!important;-webkit-overflow-scrolling:touch!important;align-items:flex-start!important;padding:12px!important}" +
          ".sn-lamp-overlay .sn-lamp-layout{display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:12px!important;width:100%!important;min-height:0!important}" +
          ".sn-lamp-overlay .sn-lamp-scene{display:block!important;visibility:visible!important;opacity:1!important;position:relative!important;width:100%!important;height:300px!important;min-height:300px!important;flex:0 0 300px!important}" +
          ".sn-lamp-overlay .sn-lamp-visual{display:block!important;visibility:visible!important;opacity:1!important;left:50%!important;bottom:0!important;transform:translateX(-50%) scale(.45)!important;transform-origin:bottom center!important}" +
          ".sn-lamp-overlay .sn-lamp-card-wrap{display:flex!important;width:100%!important;flex:none!important;padding:0 0 8px!important}" +
          ".sn-lamp-overlay .sn-lamp-card{width:100%!important;max-width:none!important}";
      }
      document.head.appendChild(lampStyle);
    }

    var closeButton = h("button", { class: "sn-lamp-close", type: "button", "aria-label": "Close sign in", onclick: close, text: "×" });
    var scene = h("section", { class: "sn-lamp-scene" },
      h("div", { class: "sn-lamp-room-glow" }),
      h("div", { class: "sn-lamp-beam" }),
      h("div", { class: "sn-lamp-brand-note" }, "A BRIGHTER WAY TO LEARN", h("b", { text: "Your classroom.\nYour light." })),
      h("div", { class: "sn-lamp-floor" }));
    var lamp = h("button", { class: "sn-lamp-visual", type: "button", "aria-label": "Toggle lamp lighting", "aria-pressed": "true", title: "Click to dim or brighten the lamp" },
      h("span", { class: "sn-lamp-finial" }),
      h("span", { class: "sn-lamp-shade" }),
      h("span", { class: "sn-lamp-neck" }),
      h("span", { class: "sn-lamp-stem" }),
      h("span", { class: "sn-lamp-leg a" }),
      h("span", { class: "sn-lamp-leg b" }),
      h("span", { class: "sn-lamp-foot" }),
      h("span", { class: "sn-lamp-chain" }));
    var instruction = h("div", { class: "sn-lamp-instruction", text: "PULL THE CHAIN TO CHANGE THE LIGHT" });
    scene.appendChild(lamp);
    scene.appendChild(instruction);

    lamp.addEventListener("click", function () {
      var dim = overlay.getAttribute("data-light") !== "dim";
      overlay.setAttribute("data-light", dim ? "dim" : "on");
      lamp.setAttribute("aria-pressed", String(!dim));
      instruction.textContent = dim ? "LIGHT DIMMED · CLICK TO BRIGHTEN" : "LIGHT ON · CLICK TO DIM";
    });

    var card = h("section", { class: "sn-lamp-card" });
    var cardInner = h("div", { class: "sn-lamp-card-inner" });
    var brand = h("div", { class: "sn-lamp-brand" },
      h("span", { class: "sn-lamp-brand-mark", text: "✦" }),
      h("span", { text: "SANAN EDU HUB" }));
    var status = h("span", { class: "sn-lamp-status", text: "● SECURE ACCESS" });
    var topLine = h("div", { class: "sn-lamp-topline" }, brand, status);
    var heading = h("h1", { class: "sn-lamp-heading" });
    var subheading = h("p", { class: "sn-lamp-subheading" });
    var formArea = h("div");
    cardInner.appendChild(topLine);
    cardInner.appendChild(heading);
    cardInner.appendChild(subheading);
    cardInner.appendChild(formArea);
    card.appendChild(cardInner);

    function render() {
      formArea.innerHTML = "";

      /* Returning members see the same lamp entrance, then continue with their
         existing Supabase session. A separate option lets them switch accounts. */
      if (entrance && session) {
        var signedInName = (S.profile && S.profile.full_name) || (session.user.email || "").split("@")[0] || "Student";
        heading.textContent = "Welcome back.";
        subheading.textContent = "Your learning space is ready.";
        var accountCard = h("div", { style: "padding:19px;border:1px solid rgba(255,220,190,.18);border-radius:14px;background:rgba(10,12,20,.28)" },
          h("div", { style: "font:700 9px 'JetBrains Mono',monospace;letter-spacing:.16em;color:rgba(255,232,210,.58);margin-bottom:8px", text: "SIGNED IN ACCOUNT" }),
          h("div", { style: "font-size:16px;font-weight:800;color:#fff2df;overflow-wrap:anywhere", text: signedInName }),
          h("div", { style: "font-size:11px;color:rgba(255,232,210,.62);margin-top:4px;overflow-wrap:anywhere", text: session.user.email || "" }));
        var continueButton = h("button", { class: "sn-lamp-submit", type: "button" }, "Continue to SANAN EDU HUB", h("span", { text: "→" }));
        continueButton.addEventListener("click", function () {
          overlay.remove();
          document.removeEventListener("keydown", esc);
          maybeWelcome();
        });
        var switchAccount = h("button", { class: "sn-lamp-link", type: "button", text: "Sign in with another account", onclick: async function () {
          try {
            var out = await sb.auth.signOut();
            if (out.error) throw out.error;
          } catch (error) {
            toast(niceError(error), "error");
          }
        } });
        formArea.appendChild(accountCard);
        formArea.appendChild(continueButton);
        formArea.appendChild(h("p", { class: "sn-lamp-footer" }, "You are securely signed in.", switchAccount));
        return;
      }

      var msg = h("div", { class: "sn-lamp-message", "aria-live": "polite" });
      var name = h("input", { class: "sn-lamp-input has-icon", type: "text", autocomplete: "name", placeholder: "Your full name" });
      var email = h("input", { class: "sn-lamp-input has-icon", type: "email", autocomplete: "email", placeholder: "you@example.com" });
      var pass = h("input", { class: "sn-lamp-input has-icon", type: "password", autocomplete: mode === "up" ? "new-password" : "current-password", placeholder: mode === "up" ? "At least 8 characters" : "Your password" });
      var eye = h("button", { class: "sn-lamp-eye", type: "button", "aria-label": "Show password", text: "SHOW" });
      eye.addEventListener("click", function () {
        var showing = pass.type === "password";
        pass.type = showing ? "text" : "password";
        eye.textContent = showing ? "HIDE" : "SHOW";
        eye.setAttribute("aria-label", showing ? "Hide password" : "Show password");
      });
      var go = h("button", { class: "sn-lamp-submit", type: "button" }, mode === "up" ? "Create account" : "Sign in", h("span", { text: "→" }));
      function say(text, ok) {
        msg.innerHTML = "";
        msg.appendChild(h("div", { class: "sn-msg " + (ok ? "ok" : "err"), text: text }));
      }
      async function submit() {
        var em = email.value.trim(), pw = pass.value;
        if (!em || !pw) return say("Please enter your email and password.");
        if (mode === "up" && pw.length < 8) return say("Password must be at least 8 characters.");
        if (mode === "up" && !name.value.trim()) return say("Please enter your full name.");
        go.disabled = true;
        go.textContent = mode === "up" ? "Creating your account…" : "Signing you in…";
        try {
          if (mode === "up") {
            var r = await sb.auth.signUp({
              email: em,
              password: pw,
              options: { data: { full_name: name.value.trim() }, emailRedirectTo: location.origin }
            });
            if (r.error) throw r.error;
            if (r.data.session) return location.reload();
            say("Your account has been created. Check your email and confirm your address, then sign in.", true);
          } else {
            var r2 = await sb.auth.signInWithPassword({ email: em, password: pw });
            if (r2.error) throw r2.error;
            return location.reload();
          }
        } catch (error) {
          say(niceError(error));
        }
        go.disabled = false;
        go.innerHTML = "";
        go.appendChild(document.createTextNode(mode === "up" ? "Create account" : "Sign in"));
        go.appendChild(h("span", { text: "→" }));
      }

      var fields = h("div", { class: "sn-lamp-fields" });
      if (mode === "up") {
        fields.appendChild(h("div", { class: "sn-lamp-field" },
          h("label", { text: "YOUR NAME" }),
          h("div", { class: "sn-lamp-input-wrap" }, h("span", { class: "sn-lamp-field-icon", text: "♙" }), name)));
      }
      fields.appendChild(h("div", { class: "sn-lamp-field" },
        h("label", { text: "EMAIL ADDRESS" }),
        h("div", { class: "sn-lamp-input-wrap" }, h("span", { class: "sn-lamp-field-icon", text: "✉" }), email)));
      fields.appendChild(h("div", { class: "sn-lamp-field" },
        h("label", { text: "PASSWORD" }),
        h("div", { class: "sn-lamp-input-wrap" }, h("span", { class: "sn-lamp-field-icon", text: "▣" }), pass, eye)));

      var options = h("div", { class: "sn-lamp-options" },
        h("span", { class: "sn-lamp-session-note", text: "Your session stays signed in on this device." }),
        mode === "in" ? h("button", { class: "sn-lamp-link", type: "button", text: "Forgot password?", onclick: async function () {
          var em = email.value.trim();
          if (!em) return say("Enter your email address first, then choose Forgot password.");
          try {
            var reset = await sb.auth.resetPasswordForEmail(em, { redirectTo: location.origin });
            if (reset.error) throw reset.error;
            say("Password reset link sent. Check your email.", true);
          } catch (error) { say(niceError(error)); }
        } }) : h("span", { class: "sn-lamp-session-note", text: "Use a valid email address." }));

      go.addEventListener("click", submit);
      [name, email, pass].forEach(function (input) {
        input.addEventListener("keydown", function (event) { if (event.key === "Enter") submit(); });
      });
      heading.textContent = mode === "up" ? "Join the academy." : "Welcome back.";
      subheading.textContent = mode === "up" ? "Your next chapter starts here." : "The light is on for you.";
      formArea.appendChild(fields);
      formArea.appendChild(options);
      formArea.appendChild(go);
      formArea.appendChild(msg);

      var footer = h("p", { class: "sn-lamp-footer" },
        mode === "up" ? "Already have an account?" : "New to SANAN EDU HUB?",
        h("button", { class: "sn-lamp-link", type: "button", text: mode === "up" ? "Sign in" : "Create an account", onclick: function () {
          mode = mode === "up" ? "in" : "up";
          render();
        } }));
      formArea.appendChild(footer);
    }

    render();
    var cardWrap = h("div", { class: "sn-lamp-card-wrap" }, card);
    if (!entrance) overlay.appendChild(closeButton);
    overlay.appendChild(h("div", { class: "sn-lamp-layout" }, scene, cardWrap));
    overlay.addEventListener("mousedown", function (event) { if (event.target === overlay) close(); });
    document.addEventListener("keydown", esc);
    document.body.appendChild(overlay);
    var first = overlay.querySelector("input");
    if (first) setTimeout(function () { first.focus(); }, 80);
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
      setTimeout(function () {
        whenBody(function () {
          var passwordRecovery = /type=recovery/i.test(location.hash || "");
          if (!passwordRecovery) openAuth("in", true);
          else maybeWelcome();
        });
      }, 900);
    });
  }
  window.addEventListener("beforeunload", function () { if (userTimer) { clearTimeout(userTimer); saveUser(); } });
})();
