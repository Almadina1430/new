/* SANAN HYPERDEPTH ENGINE
   Bespoke interactive 3D presentation for the existing SANAN EDU HUB.
   No framework replacement, no data writes, no authentication changes. */
(function () {
  "use strict";

  if (window.__SANAN_HYPERDEPTH_ENGINE__) return;
  window.__SANAN_HYPERDEPTH_ENGINE__ = true;

  var root = document.getElementById("root");
  if (!root) return;

  var reducedMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var finePointer = !!(window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches);
  var scanTimer = 0;
  var pointerFrame = 0;
  var lastPointer = null;
  var shell = null;

  var cardSelector = [
    "#root main .card-3d",
    "#root main [class*='rounded-2xl'][class*='border']",
    "#root main [class*='rounded-3xl'][class*='border']",
    "#root main [class*='rounded-xl'][class*='border']",
    "#root .fixed.inset-0 > div[class*='rounded-2xl']",
    "#root .fixed.inset-0 > div[class*='rounded-3xl']"
  ].join(",");

  function getShell() {
    return root.querySelector(":scope > .min-h-screen.cyber-grid-bg") ||
      root.querySelector(".min-h-screen.cyber-grid-bg");
  }

  function updateAmbientPointer(event) {
    if (!shell || !event || event.pointerType === "touch") return;
    lastPointer = { x: event.clientX, y: event.clientY };
    if (pointerFrame) return;

    pointerFrame = window.requestAnimationFrame(function () {
      pointerFrame = 0;
      if (!shell || !lastPointer) return;
      shell.style.setProperty("--sanan-hd-pointer-x", lastPointer.x + "px");
      shell.style.setProperty("--sanan-hd-pointer-y", lastPointer.y + "px");
    });
  }

  function rotateCard(card, event) {
    if (!finePointer || reducedMotion || !event || event.pointerType === "touch") return;
    var rect = card.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    var nx = ((event.clientX - rect.left) / rect.width) - 0.5;
    var ny = ((event.clientY - rect.top) / rect.height) - 0.5;
    var rx = -ny * 7.2;
    var ry = nx * 7.2;
    var angle = Math.sqrt(rx * rx + ry * ry);

    card.style.setProperty("--sanan-hd-x", ((nx + 0.5) * 100).toFixed(1) + "%");
    card.style.setProperty("--sanan-hd-y", ((ny + 0.5) * 100).toFixed(1) + "%");

    if (angle < 0.12) {
      card.style.rotate = "none";
      return;
    }

    /* Use the independent CSS rotate property so existing React transforms survive. */
    card.style.rotate =
      (ry / angle).toFixed(4) + " " +
      (rx / angle).toFixed(4) + " 0 " +
      Math.min(7.2, angle).toFixed(2) + "deg";
  }

  function resetCard(card) {
    card.style.rotate = "none";
    card.style.setProperty("--sanan-hd-x", "50%");
    card.style.setProperty("--sanan-hd-y", "30%");
  }

  function shouldSkipCard(card) {
    if (!card || card.dataset.sananHdReady === "1") return true;
    if (card.closest(".sanan-hd-card")) return true;
    if (card.closest("form, [role='dialog'] form, .sanan-header-inner")) return true;
    if (card.querySelector("input, textarea, select, video, iframe, canvas")) return true;
    if (card.classList.contains("absolute") || card.classList.contains("fixed")) return true;

    var rect = card.getBoundingClientRect();
    if (rect.width < 205 || rect.height < 105) return true;
    if (rect.width > Math.max(window.innerWidth * 1.02, 1100)) return true;
    if (rect.height > Math.max(window.innerHeight * 1.2, 900)) return true;
    return false;
  }

  function addDepthLayers(card) {
    var nodes = card.querySelectorAll("h1, h2, h3, h4, img, svg, .text-2xl, .text-3xl");
    var count = 0;

    for (var i = 0; i < nodes.length && count < 12; i += 1) {
      var node = nodes[i];
      if (node.closest("button, a, input, textarea, select")) continue;
      if (node.dataset.sananHdLayer === "1") continue;

      var depth = node.tagName === "IMG" ? 22 : (node.tagName === "SVG" ? 17 : 12);
      node.dataset.sananHdLayer = "1";
      node.classList.add("sanan-hd-depth");
      node.style.setProperty("--sanan-hd-z", depth + "px");
      if (node.tagName === "IMG") node.classList.add("sanan-hd-depth-image");
      count += 1;
    }
  }

  function enhanceCard(card) {
    if (shouldSkipCard(card)) return;
    card.dataset.sananHdReady = "1";
    card.classList.add("sanan-hd-card");
    if (card.parentElement) card.parentElement.classList.add("sanan-hd-stage");
    addDepthLayers(card);

    if (!finePointer || reducedMotion) return;
    card.addEventListener("pointermove", function (event) {
      rotateCard(card, event);
    }, { passive: true });

    card.addEventListener("pointerleave", function () {
      resetCard(card);
    }, { passive: true });

    card.addEventListener("blur", function () {
      resetCard(card);
    }, true);
  }

  function shouldSkipControl(control) {
    if (!control || control.dataset.sananHdControl === "1") return true;
    if (control.matches("[disabled], [aria-disabled='true']")) return true;
    var rect = control.getBoundingClientRect();
    return rect.width < 22 || rect.height < 18;
  }

  function enhanceControl(control) {
    if (shouldSkipControl(control)) return;
    control.dataset.sananHdControl = "1";
    control.classList.add("sanan-hd-control");

    if (!finePointer || reducedMotion) return;
    control.addEventListener("pointermove", function (event) {
      if (event.pointerType === "touch") return;
      var rect = control.getBoundingClientRect();
      var dx = ((event.clientX - rect.left) / rect.width - 0.5) * 7;
      var dy = ((event.clientY - rect.top) / rect.height - 0.5) * 7;
      control.style.translate = dx.toFixed(1) + "px " + dy.toFixed(1) + "px";
    }, { passive: true });

    control.addEventListener("pointerleave", function () {
      control.style.translate = "none";
    }, { passive: true });

    control.addEventListener("blur", function () {
      control.style.translate = "none";
    }, true);
  }

  function enhanceBrand(shellNode) {
    var brand = shellNode.querySelector("header .sanan-header-inner > div:first-child");
    if (brand && brand.dataset.sananHdBrand !== "1") {
      brand.dataset.sananHdBrand = "1";
      brand.classList.add("sanan-hd-brand");
      if (finePointer && !reducedMotion) {
        brand.addEventListener("pointermove", function (event) {
          if (event.pointerType === "touch") return;
          var rect = brand.getBoundingClientRect();
          var nx = (event.clientX - rect.left) / rect.width - 0.5;
          var ny = (event.clientY - rect.top) / rect.height - 0.5;
          brand.style.rotate = (-ny * 3).toFixed(2) + "deg";
        }, { passive: true });
        brand.addEventListener("pointerleave", function () {
          brand.style.rotate = "none";
        }, { passive: true });
      }
    }
  }

  function install() {
    shell = getShell();
    if (!shell) return;

    if (shell.dataset.sananHdShell !== "1") {
      shell.dataset.sananHdShell = "1";
      shell.addEventListener("pointermove", updateAmbientPointer, { passive: true });
    }

    enhanceBrand(shell);

    var cards = shell.querySelectorAll(cardSelector);
    var newCards = 0;
    for (var i = 0; i < cards.length && newCards < 42; i += 1) {
      if (cards[i].dataset.sananHdReady === "1") continue;
      enhanceCard(cards[i]);
      if (cards[i].dataset.sananHdReady === "1") newCards += 1;
    }

    var controls = shell.querySelectorAll("button, a[href], [role='button']");
    for (var j = 0; j < controls.length && j < 180; j += 1) {
      enhanceControl(controls[j]);
    }

    var navItems = shell.querySelectorAll("header .sanan-header-nav > button, header .sanan-header-actions > button");
    for (var k = 0; k < navItems.length; k += 1) {
      enhanceControl(navItems[k]);
    }
  }

  function scheduleInstall() {
    window.clearTimeout(scanTimer);
    scanTimer = window.setTimeout(install, 170);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scheduleInstall, { once: true });
  } else {
    scheduleInstall();
  }

  var observer = new MutationObserver(function () {
    scheduleInstall();
  });
  observer.observe(root, { childList: true, subtree: true });

  window.addEventListener("pageshow", scheduleInstall, { passive: true });
  window.addEventListener("resize", scheduleInstall, { passive: true });
})();