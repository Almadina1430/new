/* SANAN EDU HUB: lightweight, scroll-aware Mage UI interactions.
   Framework-free visual enhancement. Application state and data remain untouched. */
(function () {
  "use strict";

  if (window.__SANAN_MAGE_UI_EFFECTS__) return;
  window.__SANAN_MAGE_UI_EFFECTS__ = true;

  var reducedMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var finePointer = !!(window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches);
  var root = document.getElementById("root");
  var canvas = null;
  var context = null;
  var particles = [];
  var width = 0;
  var height = 0;
  var frame = 0;
  var lastFrame = 0;
  var scanTimer = 0;
  var activeShell = null;
  var pointerFrame = 0;
  var latestPointer = null;
  var scrollTimer = 0;
  var scrolling = false;

  function getShell() {
    return document.querySelector("#root > .min-h-screen.cyber-grid-bg");
  }

  function stopParticleLoop() {
    if (frame) window.cancelAnimationFrame(frame);
    frame = 0;
  }

  function startParticleLoop() {
    if (reducedMotion || !context || document.hidden || scrolling || frame) return;
    lastFrame = 0;
    frame = window.requestAnimationFrame(drawParticles);
  }

  function markScrolling() {
    if (!scrolling) {
      scrolling = true;
      document.documentElement.classList.add("sanan-motion-scrolling");
      stopParticleLoop();

      if (activeShell) {
        var tilted = activeShell.querySelectorAll(".mage-ui-tilt, .sanan-hd-card");
        for (var i = 0; i < tilted.length; i += 1) tilted[i].style.rotate = "none";

        var magnetic = activeShell.querySelectorAll(".sanan-hd-control");
        for (var j = 0; j < magnetic.length; j += 1) magnetic[j].style.translate = "none";
      }
    }

    window.clearTimeout(scrollTimer);
    scrollTimer = window.setTimeout(function () {
      scrolling = false;
      document.documentElement.classList.remove("sanan-motion-scrolling");
      startParticleLoop();
    }, 180);
  }

  function setPointerGlow(event) {
    if (scrolling || !activeShell || !event || event.pointerType === "touch") return;
    latestPointer = { x: event.clientX, y: event.clientY };
    if (pointerFrame) return;

    pointerFrame = window.requestAnimationFrame(function () {
      pointerFrame = 0;
      if (!latestPointer || !activeShell || scrolling) return;
      activeShell.style.setProperty("--mage-pointer-x", latestPointer.x + "px");
      activeShell.style.setProperty("--mage-pointer-y", latestPointer.y + "px");
    });
  }

  function resizeCanvas() {
    if (!canvas || !context) return;
    var ratio = Math.min(window.devicePixelRatio || 1, 1.2);
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    var count = Math.min(30, Math.max(14, Math.round((width * height) / 65000)));
    particles = [];
    for (var i = 0; i < count; i += 1) {
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.22,
        vy: (Math.random() - 0.5) * 0.18,
        radius: 0.6 + Math.random() * 1.25,
        phase: Math.random() * Math.PI * 2
      });
    }
  }

  function drawParticles(timestamp) {
    if (!context || !canvas || reducedMotion || document.hidden || scrolling) {
      frame = 0;
      return;
    }

    if (timestamp - lastFrame < 40) {
      frame = window.requestAnimationFrame(drawParticles);
      return;
    }

    lastFrame = timestamp;
    context.clearRect(0, 0, width, height);

    for (var i = 0; i < particles.length; i += 1) {
      var p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.phase += 0.012;

      if (p.x < -8) p.x = width + 8;
      if (p.x > width + 8) p.x = -8;
      if (p.y < -8) p.y = height + 8;
      if (p.y > height + 8) p.y = -8;
    }

    context.beginPath();
    var hasConnections = false;
    for (var a = 0; a < particles.length; a += 1) {
      var first = particles[a];
      for (var b = a + 1; b < particles.length; b += 1) {
        var second = particles[b];
        var dx = first.x - second.x;
        var dy = first.y - second.y;
        if ((dx * dx + dy * dy) < 12544) {
          context.moveTo(first.x, first.y);
          context.lineTo(second.x, second.y);
          hasConnections = true;
        }
      }
    }

    if (hasConnections) {
      context.strokeStyle = "rgba(45, 212, 191, 0.045)";
      context.lineWidth = 0.55;
      context.stroke();
    }

    for (var c = 0; c < particles.length; c += 1) {
      var dot = particles[c];
      var alpha = 0.22 + (Math.sin(dot.phase) + 1) * 0.13;
      context.beginPath();
      context.arc(dot.x, dot.y, dot.radius, 0, Math.PI * 2);
      context.fillStyle = "rgba(103, 232, 249, " + alpha.toFixed(3) + ")";
      context.fill();
    }

    frame = window.requestAnimationFrame(drawParticles);
  }

  function startParticleLayer() {
    if (reducedMotion || canvas || !document.body) return;
    canvas = document.createElement("canvas");
    canvas.id = "mage-ui-particles";
    canvas.setAttribute("aria-hidden", "true");
    canvas.setAttribute("role", "presentation");
    document.body.appendChild(canvas);
    context = canvas.getContext("2d", { alpha: true });

    if (!context) {
      canvas.remove();
      canvas = null;
      return;
    }

    resizeCanvas();
    startParticleLoop();
    window.addEventListener("resize", resizeCanvas, { passive: true });

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) stopParticleLoop();
      else startParticleLoop();
    });
  }

  function tiltCard(card) {
    if (!finePointer || card.dataset.mageTiltReady === "1") return;
    card.dataset.mageTiltReady = "1";
    card.classList.add("mage-ui-tilt");
    if (card.parentElement && !/perspective-/.test(card.parentElement.className || "")) {
      card.parentElement.classList.add("mage-ui-tilt-stage");
    }

    var pointerFrameForCard = 0;
    var latestCardPointer = null;

    card.addEventListener("pointermove", function (event) {
      if (event.pointerType === "touch" || scrolling) return;
      latestCardPointer = { x: event.clientX, y: event.clientY };
      if (pointerFrameForCard) return;

      pointerFrameForCard = window.requestAnimationFrame(function () {
        pointerFrameForCard = 0;
        if (!latestCardPointer || scrolling) return;
        var rect = card.getBoundingClientRect();
        if (!rect.width || !rect.height) return;

        var nx = (latestCardPointer.x - rect.left) / rect.width - 0.5;
        var ny = (latestCardPointer.y - rect.top) / rect.height - 0.5;
        var rx = -ny * 5.2;
        var ry = nx * 5.2;
        var angle = Math.sqrt(rx * rx + ry * ry);

        if (angle < 0.15) {
          card.style.rotate = "none";
          return;
        }
        card.style.rotate = (ry / angle).toFixed(4) + " " + (rx / angle).toFixed(4) + " 0 " + angle.toFixed(2) + "deg";
      });
    }, { passive: true });

    card.addEventListener("pointerleave", function () {
      latestCardPointer = null;
      if (pointerFrameForCard) window.cancelAnimationFrame(pointerFrameForCard);
      pointerFrameForCard = 0;
      card.style.rotate = "none";
    }, { passive: true });

    card.addEventListener("blur", function () {
      card.style.rotate = "none";
    }, true);
  }

  function enhanceCards(shell) {
    if (!finePointer) return;
    var selector = "main div[class*='rounded-2xl'][class*='border'], main div[class*='rounded-3xl'][class*='border'], main a[class*='rounded-2xl'][class*='border'], main article[class*='rounded-2xl'][class*='border']";
    var candidates = shell.querySelectorAll(selector);
    var enhanced = 0;

    for (var i = 0; i < candidates.length && enhanced < 18; i += 1) {
      var card = candidates[i];
      if (card.dataset.mageTiltReady === "1") continue;
      if (card.closest(".fixed, [role='dialog'], form, .sanan-header-inner")) continue;
      if (card.querySelector("input, textarea, select, video, iframe")) continue;
      var rect = card.getBoundingClientRect();
      if (rect.width < 210 || rect.width > 820 || rect.height < 112 || rect.height > 620) continue;
      if (card.classList.contains("absolute") || card.classList.contains("fixed")) continue;
      if (card.closest(".mage-ui-tilt")) continue;

      tiltCard(card);
      enhanced += 1;
    }

    var buttons = shell.querySelectorAll("button.btn-3d, a.btn-3d, button.sanan-add-video-btn");
    for (var j = 0; j < buttons.length && j < 14; j += 1) {
      buttons[j].classList.add("mage-ui-glow");
    }
  }

  function install() {
    var shell = getShell();
    if (!shell) return;
    activeShell = shell;
    shell.classList.add("mage-ui-effects-shell");

    if (!shell.dataset.magePointerReady) {
      shell.dataset.magePointerReady = "1";
      window.addEventListener("pointermove", setPointerGlow, { passive: true });
    }

    startParticleLayer();
    enhanceCards(shell);
  }

  function scheduleInstall() {
    window.clearTimeout(scanTimer);
    scanTimer = window.setTimeout(install, 320);
  }

  if (!root) return;
  scheduleInstall();

  var observer = new MutationObserver(function () {
    scheduleInstall();
  });
  observer.observe(root, { childList: true, subtree: true });

  document.addEventListener("scroll", markScrolling, { passive: true, capture: true });
  window.addEventListener("pageshow", scheduleInstall, { passive: true });
  window.addEventListener("load", scheduleInstall, { once: true });
})();
