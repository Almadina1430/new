/* SANAN EDU HUB script loader.
 * Load Supabase first, then initialize authentication and Learning Resources.
 * This prevents a CDN fallback race from leaving the resources buttons inactive.
 */
(function () {
  "use strict";

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = function () { resolve(); };
      script.onerror = function () {
        script.remove();
        reject(new Error("Could not load " + src));
      };
      document.head.appendChild(script);
    });
  }

  async function start() {
    try {
      try { await loadScript("/polish.js?v=20261214-mobile-voice-lamp-3"); } catch (polishError) { console.warn("[SANAN] Visual finishing skipped.", polishError); }
      try { await loadScript("/liquid-glass.js?v=4"); } catch (themeError) { console.warn("[SANAN] Theme switch unavailable.", themeError); }
      try {
        await loadScript("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js");
      } catch (primaryError) {
        console.warn("[SANAN] Primary Supabase CDN failed. Trying fallback.", primaryError);
        await loadScript("https://unpkg.com/@supabase/supabase-js@2.119.0/dist/umd/supabase.js");
      }

      await loadScript("/study-engine.js");
      await loadScript("/sanan-layer.js?v=20261214-mobile-voice-lamp-3");
      await loadScript("/resources.js");
      await loadScript("/files.js");
      await loadScript("/muslim-archives.js");
      await loadScript("/study-language.js");

      if (window.SANAN && window.SANAN.ready) {
        try { await window.SANAN.ready; }
        catch (readyError) { console.error("[SANAN] Startup check failed.", readyError); }
      }

      await import("/app.js?v=20261215-quiz-state-fix-2");
      try { await loadScript("/new-members.js?v=20261214-mobile-voice-lamp-3"); }
      catch (welcomeError) { console.warn("[SANAN] New member welcome panel unavailable.", welcomeError); }
    } catch (error) {
      console.error("[SANAN] Website startup failed.", error);
      function showError() {
        var root = document.getElementById("root") || document.body;
        if (!root || document.getElementById("sanan-startup-error")) return;
        var message = document.createElement("div");
        message.id = "sanan-startup-error";
        message.style.cssText = "max-width:680px;margin:48px auto;padding:22px;border:1px solid #7f1d1d;border-radius:14px;background:#1c1014;color:#fecaca;font:14px/1.6 system-ui,sans-serif";
        message.textContent = "SANAN EDU HUB could not connect to its secure services. Check your internet connection, refresh the page, and try again.";
        root.appendChild(message);
      }
      if (document.body) showError();
      else document.addEventListener("DOMContentLoaded", showError, { once: true });
    }
  }

  window.SANAN_BOOTSTRAP_READY = start();
})();
