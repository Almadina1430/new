import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const read = (file) => readFileSync(resolve(root, file), "utf8");
const html = read("index.html");
const app = read("app.js");
const quickCards = read("notebooklm-studio.js");
const offlineAI = read("api/offline-ai.js");
const sql = read("supabase/setup.sql");

const scriptRefs = Array.from(html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/gi))
  .map((match) => match[1])
  .filter((src) => src.startsWith("/") && !src.startsWith("//"));
for (const src of scriptRefs) {
  const file = resolve(root, src.replace(/^\//, "").split(/[?#]/)[0]);
  assert.ok(existsSync(file), "Missing local script referenced by index.html: " + src);
}

const bootstrap = read("bootstrap.js");
const resources = read("resources.js");
assert.ok(html.includes('<script src="/bootstrap.js"></script>'));
assert.ok(bootstrap.includes("cdn.jsdelivr.net/npm/@supabase/supabase-js"));
assert.ok(bootstrap.includes("unpkg.com/@supabase/supabase-js"));
assert.ok(bootstrap.indexOf('await loadScript("/sanan-layer.js")') < bootstrap.indexOf('await loadScript("/resources.js")'));
assert.ok(bootstrap.includes("await window.SANAN.ready"));
assert.ok(bootstrap.includes('await import("/app.js")'));
assert.ok(html.includes("notebooklm-studio.js"));
assert.ok(!html.includes("/vendor/supabase.js"));
assert.ok(resources.includes("sanan-resources-upload-launcher"));
assert.ok(resources.includes("openLibrary(true)"));
assert.ok(resources.includes("function openLibrary(focusUpload)"));
assert.ok(resources.includes("if (focusUpload) input.click()"));
assert.ok(resources.includes("Upload failed:"));
assert.ok(resources.includes("Your materials are now in Learning Resources."));
const authLayer = read("sanan-layer.js");
assert.ok(authLayer.includes('document.readyState === "loading"'));
assert.ok(authLayer.includes("function observeAppHeader()"));
assert.ok(authLayer.includes("Member checking"));
assert.ok(authLayer.includes('openAdmin("members")'));
new Function(authLayer);
new Function(bootstrap);
new Function(resources);

assert.ok(app.includes('[aiCount,setAiCount]=J.useState(3)'));
for (const count of [1, 2, 3]) {
  const label = count === 1 ? "1 item each" : count + " items each";
  assert.ok(app.includes('value:' + count + ',children:"' + label + '"'), "Lecture form must offer " + label);
}
assert.ok(!/10 items each|15 items each|20 items each/.test(app));

assert.ok(quickCards.includes("Quick Cards"));
assert.ok(app.includes("sanan-header-inner"));
assert.ok(app.includes("sanan-header-nav"));
assert.ok(app.includes("sanan-header-actions"));
assert.ok(app.includes("sanan-add-video-btn"));
assert.ok(html.includes(".sanan-header-inner{height:auto;"));
assert.ok(html.includes(".sanan-header-nav{order:3;flex:1 1 100%;"));
assert.ok(html.includes("white-space:nowrap;max-width:100%"));
assert.ok(/Math\.max\(1, Math\.min\(3,/.test(offlineAI));
assert.ok(/Users insert own data[\s\S]*?p\.blocked = false/.test(sql));
assert.ok(/Users update own data[\s\S]*?p\.blocked = false/.test(sql));

console.log("SANAN EDU HUB source checks passed.");
