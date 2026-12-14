import assert from "node:assert/strict";
import vm from "node:vm";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import "../study-engine.js";
import { generateOfflineResponse } from "../api/offline-ai.js";

const root = process.cwd();
const read = (file) => readFileSync(resolve(root, file), "utf8");
const html = read("index.html");
const app = read("app.js");
const quickCards = read("notebooklm-studio.js");
const offlineAI = read("api/offline-ai.js");
const studyEngine = read("study-engine.js");
const studyLanguage = read("study-language.js");
const sql = read("supabase/setup.sql");
const fileStorageSql = read("supabase/fix-storage.sql");

const scriptRefs = Array.from(html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/gi))
  .map((match) => match[1])
  .filter((src) => src.startsWith("/") && !src.startsWith("//"));
for (const src of scriptRefs) {
  const file = resolve(root, src.replace(/^\//, "").split(/[?#]/)[0]);
  assert.ok(existsSync(file), "Missing local script referenced by index.html: " + src);
}

const stylesheetRefs = Array.from(html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"[^>]*>/gi))
  .map((match) => match[1])
  .filter((href) => href.startsWith("/") && !href.startsWith("//"));
for (const href of stylesheetRefs) {
  const file = resolve(root, href.replace(/^\//, "").split(/[?#]/)[0]);
  assert.ok(existsSync(file), "Missing local stylesheet referenced by index.html: " + href);
}

const bootstrap = read("bootstrap.js");
const resources = read("resources.js");
assert.ok(/<script src="\/bootstrap\.js(?:\?[^"]*)?"><\/script>/.test(html), "Bootstrap must load with or without a cache-busting query.");
assert.ok(bootstrap.includes("cdn.jsdelivr.net/npm/@supabase/supabase-js"));
assert.ok(bootstrap.includes("unpkg.com/@supabase/supabase-js"));
assert.ok(bootstrap.indexOf('await loadScript("/sanan-layer.js")') < bootstrap.indexOf('await loadScript("/resources.js")'));
assert.ok(bootstrap.includes("await window.SANAN.ready"));
assert.ok(bootstrap.includes('await loadScript("/study-language.js")'));
assert.ok(bootstrap.indexOf('await loadScript("/study-language.js")') < bootstrap.indexOf("await import("));
assert.ok(/await import\("\/app\.js(?:\?[^"]*)?"\)/.test(bootstrap), "The app module must load with an optional cache-busting query.");
assert.ok(studyLanguage.includes("translate.googleapis.com"));
assert.ok(studyLanguage.includes("unofficial endpoint"));
assert.ok(studyLanguage.includes('var LANGUAGES = { en: "English", ur: "Urdu", ps: "Pashto" }'));
assert.ok(studyLanguage.includes("translateCards"));
assert.ok(studyLanguage.includes("translateQuiz"));
new Function(studyLanguage);
assert.ok(app.includes("setTranslatedCards"));
assert.ok(app.includes('flex flex-col items-stretch gap-4'));
assert.ok(app.includes('flex items-center gap-2.5 flex-wrap w-full min-w-0'));
assert.ok(app.includes("setTranslatedQuiz"));
assert.ok(app.includes("translateTexts([answer]"));
assert.ok(app.includes("studyConcepts.map"));
assert.ok(app.includes('children:"Urdu / اردو"'));
assert.ok(app.includes('children:"Pashto / پښتو"'));
assert.ok(quickCards.includes("sfc-language"));
assert.ok(quickCards.includes("service.translateCards"));
new Function(app);
new Function(quickCards);
assert.ok(app.includes("correctIndexOf=item=>"), "Quiz answers must normalize numeric and string answer indexes.");
assert.ok(app.includes('B($=>({...$,[V]:selectedIndex})),Q(!0);try{correctIndex===selectedIndex?Tu():Ng()}catch(soundError)'), "Quiz feedback state must update before optional sound effects.");
assert.ok(app.includes('"aria-live":"polite"'), "Quiz answer feedback must be announced to assistive technology.");
assert.ok(app.includes("Time expired. Correct answer:"), "Timed-out quiz questions must reveal the correct answer.");
assert.ok(app.includes("You selected:"), "Incorrect quiz answers must show both selected and correct answers.");
assert.ok(app.includes('item.correctIndex=Number.isInteger(index)&&index>=0&&index<options.length?index:0'), "Generated quiz answer keys must be normalized.");


// Verify translated choices preserve the stored answer index and original source cards.
const translationStore = new Map();
const translationContext = {
  window: { dispatchEvent() {} },
  localStorage: {
    getItem(key) { return translationStore.has(key) ? translationStore.get(key) : null; },
    setItem(key, value) { translationStore.set(key, String(value)); }
  },
  CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
  URLSearchParams,
  AbortController,
  fetch: async (url) => {
    const query = new URL(url).searchParams.get("q") || "";
    const translated = query.split("ZXQSNANSTUDYSEP9QXZ").map((part) => "translated:" + part.trim()).join("ZXQSNANSTUDYSEP9QXZ");
    return { ok: true, async json() { return [[[translated, query]]]; } };
  },
  setTimeout,
  clearTimeout,
  Promise,
  Map,
  Object,
  JSON,
  String,
  Math,
  Array,
  Error
};
vm.runInNewContext(studyLanguage, translationContext);
const languageService = translationContext.window.SananStudyLanguage;
languageService.setLanguage("ur");
const sourceCardsForTranslation = [{ front: "What is osmosis?", back: "Water moves across a selectively permeable membrane.", category: "Biology" }];
const translatedCardsForTest = await languageService.translateCards(sourceCardsForTranslation, "ur");
assert.equal(translatedCardsForTest[0].front, "translated:What is osmosis?");
assert.equal(translatedCardsForTest[0].back, "translated:Water moves across a selectively permeable membrane.");
assert.equal(sourceCardsForTranslation[0].front, "What is osmosis?", "Translation must not mutate stored English cards.");
const sourceQuizForTranslation = [{ question: "What is osmosis?", options: ["Water movement", "Glucose synthesis", "Protein breakdown", "Cell division"], correctIndex: 0, explanation: "Water moves across a selectively permeable membrane." }];
const translatedQuizForTest = await languageService.translateQuiz(sourceQuizForTranslation, "ps");
assert.equal(translatedQuizForTest[0].correctIndex, 0, "Translation must preserve the correct answer index.");
assert.equal(translatedQuizForTest[0].options[0], "translated:Water movement");
assert.equal(translatedQuizForTest[0].explanation, "translated:Water moves across a selectively permeable membrane.");
assert.equal(sourceQuizForTranslation[0].options[0], "Water movement", "Translation must not mutate stored English quiz options.");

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
assert.ok(authLayer.includes("function chooseProfilePhoto()"));
assert.ok(authLayer.includes('text: "📷 " + (S.profile && S.profile.avatar_url ? "Change profile photo" : "Add profile photo")'));
assert.ok(authLayer.includes('sb.storage.from("profile-avatars").upload'));
assert.ok(authLayer.includes('file.size > 3 * 1024 * 1024'));
assert.ok(authLayer.includes('update({ avatar_url: publicUrl })'));
assert.ok(authLayer.includes('class: "sn-avatar", src: avatar'));
assert.ok(sql.includes("caller.blocked = false"), "Blocked accounts must not access the new member welcome feed.");
const profilePhotoSql = read("supabase/profile-photos.sql");
assert.ok(profilePhotoSql.includes("add column if not exists avatar_url text"));
assert.ok(profilePhotoSql.includes("grant update (avatar_url)"));
assert.ok(profilePhotoSql.includes("p.blocked = false"), "Blocked accounts must not update or delete profile photo files.");
assert.ok(profilePhotoSql.includes("(storage.foldername(name))[1] = auth.uid()::text"));
assert.ok(profilePhotoSql.includes("file_size_limit = 3145728"));
assert.ok(authLayer.includes('openAdmin("members")'));
assert.ok(authLayer.includes("function showTalkingWelcome()"));
assert.ok(authLayer.includes("SpeechSynthesisUtterance"));
assert.ok(authLayer.includes("sanan_talking_welcome_shown"));
assert.ok(authLayer.includes("avatars.githubusercontent.com/u/223660319?v=4"));
assert.ok(authLayer.includes("showTalkingWelcome(); setTimeout(function () { ov.remove(); }, 380)"), "Closing the welcome card must open the talking welcome.");
assert.ok(authLayer.includes("function selectVoice(voices)"));
assert.ok(authLayer.includes("/\\b(?:guy|david|mark|alex|daniel"));
assert.ok(authLayer.includes("natural|online|neural"));
assert.ok(authLayer.includes("utterance.pitch = mobileWelcomeVoice ? 1.0 : 1.07"), "Welcome voice pitch must use device-aware settings.");
assert.ok(authLayer.includes("Playing a young male English voice"));
new Function(authLayer);
new Function(bootstrap);
new Function(resources);
new Function(studyEngine);

assert.ok(app.includes('[aiCount,setAiCount]=J.useState(10)'));
assert.ok(app.includes('[10,15,20].includes(Number(o.count))?Number(o.count):10'));
for (const count of [10, 15, 20]) {
  const label = count + " items each";
  assert.ok(app.includes('value:' + count + ',children:"' + label + '"'), "Lecture form must offer " + label);
}
assert.ok(studyEngine.includes('var want = Math.max(10, Math.min(20, +input.count || 10)), wantQ = Math.max(10, Math.min(20, +input.quizCount || want));'));
assert.ok(offlineAI.includes('Math.max(10, Math.min(20, Number(countMatch && countMatch[1]) || 10))'));
assert.ok(offlineAI.includes('Math.max(10, Math.min(20, Number(countMatch && countMatch[2]) || count))'));
assert.ok(offlineAI.includes('const selected = facts.slice(0, input.count);'));
assert.ok(offlineAI.includes('Math.min(input.quizCount, selected.length)'));
assert.ok(offlineAI.includes('Add more lesson text to reach the requested minimum.'));
assert.ok(!offlineAI.includes('facts[i % facts.length]'));
assert.ok(!offlineAI.includes('selected[index % selected.length]'));

const studySamples = [
  "Photosynthesis is defined as the process by which green plants convert light energy into chemical energy.",
  "Cellular respiration is defined as the process by which cells release chemical energy stored in glucose.",
  "Diffusion is defined as the movement of particles from a region of higher concentration to lower concentration.",
  "Osmosis is defined as the movement of water across a selectively permeable membrane.",
  "Enzymes are defined as biological catalysts that speed up chemical reactions without being consumed.",
  "Mitosis is defined as the division of a cell nucleus into two genetically identical nuclei.",
  "Meiosis is defined as a type of cell division that produces four haploid daughter cells.",
  "Homeostasis is defined as the maintenance of stable internal conditions within an organism.",
  "Active transport is defined as the movement of substances against a concentration gradient using energy.",
  "DNA is defined as the molecule that stores hereditary information in living organisms.",
  "RNA is defined as a nucleic acid involved in expressing genetic information and protein synthesis.",
  "Transpiration is defined as the loss of water vapour from the aerial parts of plants.",
  "Filtration is defined as the movement of fluid and small solutes across a pressure-driven membrane.",
  "Fermentation is defined as an anaerobic process that releases energy from organic molecules.",
  "Ecology is defined as the study of relationships between organisms and their environment."
].join(" ");
const subjectStudyText = [
  "Hello everyone and welcome back to SANAN EDU HUB.",
  "Today we are going to practice your English and learn some useful things.",
  "Let's practice your English with a few simple sentences.",
  "Before we begin, please like the video and subscribe to the channel.",
  "The Roman Empire was an ancient civilization that controlled a large part of Europe.",
  "The solar system contains eight planets that orbit the Sun.",
  studySamples,
  "Now let's move on to the next part of our lesson.",
  "Thank you so much for watching this lecture."
].join(" ");
const generated = globalThis.SananStudy.generateStudySet({
  title: "Biology fundamentals",
  topic: "Biology",
  description: "Biology basics and key examples.",
  transcript: subjectStudyText,
  count: 1,
  quizCount: 1,
  difficulty: "Medium"
});
assert.equal(generated.stats.requestedCards, 10, "The generator must enforce at least 10 flashcards.");
assert.equal(generated.stats.requestedQuestions, 10, "The generator must enforce at least 10 quiz questions.");
assert.equal(generated.flashcards.length, 10, "A sufficiently detailed lesson must generate 10 flashcards.");
assert.equal(generated.quiz.length, 10, "A sufficiently detailed lesson must generate 10 quiz questions.");
assert.equal(generated.notice, "", "A complete 10+ item set should not show a shortfall notice.");
const generatedText = [
  ...generated.flashcards.flatMap((item) => [item.front, item.back]),
  ...generated.quiz.flatMap((item) => [item.question, ...item.options, item.explanation])
].join(" ");
assert.doesNotMatch(generatedText, /welcome back|practice your english|subscribe to the channel|thank you so much for watching|going to practice your english/i);
assert.doesNotMatch(generatedText, /roman empire|solar system/i, "Unrelated subject facts must not enter biology study items.");
assert.match(generatedText, /photosynthesis|mitosis|osmosis|cellular respiration/i);

const offlinePrompt = `Lecture title: Biology fundamentals
Topic: Biology
Description: Biology basics and key examples.
Transcript/notes: ${subjectStudyText}
Overall difficulty: Medium.
Create exactly 1 distinct flashcards and exactly 1 distinct multiple-choice quiz questions.`;
const offlineGenerated = JSON.parse(generateOfflineResponse([{ role: "user", content: offlinePrompt }]));
assert.equal(offlineGenerated.flashcards.length, 10, "Offline generation must also enforce at least 10 flashcards.");
assert.equal(offlineGenerated.quiz.length, 10, "Offline generation must also enforce at least 10 quiz questions.");
assert.equal(new Set(offlineGenerated.quiz.map((item) => item.question)).size, 10, "Offline quiz questions must be distinct.");
assert.equal(offlineGenerated.notice, "", "Sufficient offline lesson text should produce a complete set.");
const offlineGeneratedText = [
  ...offlineGenerated.flashcards.flatMap((item) => [item.front, item.back]),
  ...offlineGenerated.quiz.flatMap((item) => [item.question, ...item.options, item.explanation])
].join(" ");
assert.doesNotMatch(offlineGeneratedText, /welcome back|practice your english|subscribe to the channel|thank you so much for watching|going to practice your english/i);
assert.doesNotMatch(offlineGeneratedText, /roman empire|solar system/i, "Unrelated subject facts must not enter offline biology study items.");
assert.match(offlineGeneratedText, /photosynthesis|mitosis|osmosis|cellular respiration/i);

assert.ok(quickCards.includes("Quick Cards"));
assert.ok(app.includes("sanan-header-inner"));
assert.ok(app.includes("sanan-header-nav"));
assert.ok(app.includes("sanan-header-actions"));
assert.ok(app.includes("sanan-add-video-btn"));
assert.ok(html.includes(".sanan-header-inner{height:auto;"));
assert.ok(html.includes(".sanan-header-nav{order:3;flex:1 1 100%;"));
assert.ok(html.includes("white-space:nowrap;max-width:100%"));
assert.ok(/Users insert own data[\s\S]*?p\.blocked = false/.test(sql));
assert.ok(/Users update own data[\s\S]*?p\.blocked = false/.test(sql));

console.log("SANAN EDU HUB source checks passed.");


// Student leaderboard checks.
const leaderboardLayer = read("sanan-layer.js");
const leaderboardSql = read("supabase/leaderboard.sql");
assert.ok(leaderboardLayer.includes("function openLeaderboard()"));
assert.ok(leaderboardLayer.includes("function recordQuizResult(score)"));
assert.ok(leaderboardLayer.includes("10 + value"), "Quiz XP must use the actual completed quiz percentage.");
assert.ok(leaderboardLayer.includes("added.length * 2"), "First-time mastered cards must award XP.");
assert.ok(leaderboardLayer.includes("Leave leaderboard"));
assert.ok(leaderboardLayer.includes("data-sanan-leaderboard"));
assert.ok(leaderboardLayer.includes("Your email, notes, and private learning data stay hidden."));
assert.ok(app.includes('typeof window.SANAN.recordQuizResult==="function"'));
assert.ok(leaderboardSql.includes("alter table public.sanan_leaderboard enable row level security"));
assert.ok(leaderboardSql.includes("user_id = auth.uid()"), "Leaderboard writes must remain limited to each member's own row.");
assert.ok(leaderboardSql.includes("p.blocked = false"), "Blocked accounts must not access leaderboard rows or mutations.");
assert.ok(!leaderboardSql.toLowerCase().includes("email text"));
new Function(leaderboardLayer);
console.log("SANAN EDU HUB leaderboard checks passed.");


// Urdu and Pashto speech transcription.
assert.ok(app.includes('value:videoLanguage,onChange:M=>setVideoLanguage(M.target.value)'));
assert.ok(app.includes('children:"Urdu / اردو"'));
assert.ok(app.includes('children:"Pashto / پښتو"'));
assert.ok(app.includes('language:videoLanguage'));
assert.ok(studyEngine.includes('"Xenova/whisper-tiny"'));
assert.ok(studyEngine.includes('selectedLanguage === "ur" ? "urdu"'));
assert.ok(studyEngine.includes('selectedLanguage === "ps" ? "pashto"'));
assert.ok(studyEngine.includes("if (language) options.language = language;"));
assert.ok(authLayer.includes('language: o.language || "en"'));
assert.ok(authLayer.includes('language: data.language || l.language || "en"'));
new Function(studyEngine);
new Function(authLayer);
console.log("SANAN EDU HUB Urdu and Pashto transcription checks passed.");

assert.ok(fileStorageSql.includes("sanan-files"), "The private File Library bucket must be configured.");
assert.ok(fileStorageSql.includes("Members view private library files"), "Signed-in members must be able to view private library files.");
assert.ok(fileStorageSql.includes("Admins upload private library files"), "Only administrators may upload library files.");
assert.ok(fileStorageSql.includes("Admins delete private library files"), "Only administrators may delete library files.");
assert.ok(sql.includes("sanan-files"), "Fresh database setup must create the private File Library bucket.");

