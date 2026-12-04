/* SANAN EDU HUB – study engine (runs entirely in the browser, free, no API key)
 *
 *  generateStudySet()  flashcards + quiz + summary from a lecture transcript
 *  respond()           drop-in backend for window.claude (study sets + tutor)
 *  classify()          picks a visual "template" from the lecture content
 *  buildTimeline()     splits the REAL video duration into scenes/chapters
 *  transcribe()        speech-to-text with Whisper, in the browser (free)
 *  probeDuration()     reads a video's duration from its audio track
 *
 * Honest limits: this is rule-based text analysis, not a large language model.
 * It only uses sentences that really exist in the transcript/notes, so it
 * creates FEWER items rather than inventing or repeating them.
 */
(function (root) {
  "use strict";

  var STOP = new Set(("a an the and or but if then than of in on at to for from by with without into about as is are was were be been being it its it's this that these those we you your our they them their he she his her i me my what which who whom whose when where why how does do did can could should would will may might must shall not no yes also very more most less such across through during after before between under over up down out all any each every other some many much few several one two three first second third new old main key core basic important called known using used use based make made makes get got going go goes like just really so because while there here than too only own same both again further once now let lets let's thing things way ways kind lot lots well still even ever yet already around within upon among per via etc however therefore thus hence okay ok right actually basically simply quite rather said say says see seen look looks want need needs come comes take takes put give gives know knows think thinks mean means").split(/\s+/));

  var FILLER = /^(?:um+|uh+|so,?\s+(?:yeah|um)|thank(?:s| you)(?: so much)?(?: for (?:watching|listening))?|welcome(?: back)?\b|hello\b.*\b(?:everyone|students|class|welcome)\b|hi\b.*\b(?:everyone|students|class|welcome)\b|hey\b.*\b(?:everyone|students|class|welcome)\b|(?:today|in this|in today's|in this very)\b.{0,100}\b(?:we(?:'re| are| will| shall)|i(?:'m| am))?\s*(?:going to\s+)?(?:learn|study|practice|practise|cover|discuss|explore|talk about|look at|revise|review)\b|let(?:'|’)s\s+(?:practice|practise|learn|study|get started|begin|start|move on|look at|talk about|discuss|review)\b|let us\s+(?:practice|practise|learn|study|get started|begin|start|move on|look at|talk about|discuss|review)\b|(?:we|i)(?:'re|'ll| are| will| am)\s+(?:going to\s+)?(?:learn|study|practice|practise|cover|discuss|explore|talk about|look at|revise|review)\b|before we begin\b|to get started\b|in this (?:lesson|video|lecture|class|course)\b.{0,120}\b(?:we(?:'ll| will| are going to)|i(?:'ll| will| am going to))\b|(?:please\s+)?(?:like|subscribe|share)\b|don't forget to\b|don'?t forget to\b|see you (?:next|in the)\b|that's (?:it|all for)\b|(?:thanks|thank you) for watching\b|i hope (?:you|this) (?:enjoy|found|find|helps)\b|(?:now\s+)?let(?:'|’)s move on to\b|now we can move on to\b)/i;
  var FACT_CUE = /\b(?:is|are|was|were|has|have|had|means|refers to|consists of|is called|are called|is known as|is defined as|can be defined as|contains|include|includes|produces|produce|occurs|occur|requires|require|causes|cause|results in|increases|increase|decreases|decrease|converts|convert|moves|move|divides|divide|forms|form|uses|use|depends on|classified as|located in|found in|allows|prevents|supports|regulates|controls|stimulates|inhibits|absorbs|releases|catalyzes|catalyses|diffuses|follows|begins|ends|changes|change|describes|describe|defines|define|adds|add|begins|begin|starts|start|ends|end|turns into|is used|are used)\b/i;
  var PLACEHOLDERS = [
    /Presentation of core concepts and detailed review/i,
    /Lecture presentation on .+?\. Discussion of key methodologies/i,
    /No transcript or detailed notes were supplied/i
  ];

  /* ------------------------------ text helpers ------------------------------ */
  function isPlaceholder(t) { return PLACEHOLDERS.some(function (r) { return r.test(String(t || "")); }); }
  function norm(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
  function truncate(s, n) {
    s = norm(s); if (s.length <= n) return s;
    var cut = s.slice(0, n - 1), sp = cut.lastIndexOf(" ");
    return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[,;:\s]+$/, "") + "…";
  }
  function cap(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }
  function words(s) { return String(s || "").toLowerCase().match(/[\p{L}][\p{L}\p{N}'’-]*/gu) || []; }
  function isContent(w) { return w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w); }
  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return "";
    sec = Math.floor(sec); var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? h + ":" + pad(m) + ":" + pad(s) : pad(m) + ":" + pad(s);
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function hash(str) { var h = 2166136261; str = String(str); for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function shuffle(arr, rand) { var a = arr.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

  /** "[01:23] text" lines -> [{t:seconds|null, text}] */
  function parseSegments(text) {
    var out = [];
    String(text || "").split(/\r?\n/).forEach(function (line) {
      var m = /^\s*\[(\d{1,2}):(\d{2})(?::(\d{2}))?\]\s*(.*)$/.exec(line);
      if (m) {
        var t = m[3] != null ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2]);
        if (norm(m[4])) out.push({ t: t, text: norm(m[4]) });
      } else if (norm(line)) out.push({ t: null, text: norm(line) });
    });
    return out;
  }

  /** Sentences with the timestamp of the line they start in. */
  function sentencesOf(text) {
    var segs = parseSegments(text), buf = "", marks = [];
    segs.forEach(function (s) { marks.push({ pos: buf.length, t: s.t }); buf += s.text + " "; });
    var out = [], re = /[^.!?\n]+(?:[.!?]+(?=\s|$)|$)/g, m;
    while ((m = re.exec(buf))) {
      var raw = norm(m[0]); if (!raw) continue;
      var startAt = m.index + (m[0].length - m[0].replace(/^\s+/, "").length); // first real character, not the space before it
      var t = null; for (var i = 0; i < marks.length; i++) { if (marks[i].pos <= startAt) t = marks[i].t; else break; }
      out.push({ text: raw, t: t });
    }
    return out;
  }

  function usable(s) {
    var w = s.text.split(/\s+/).length;
    if (w < 6 || w > 48 || s.text.length < 32 || s.text.length > 320) return false;
    if (/\?\s*$/.test(s.text) || /https?:|www\./i.test(s.text) || FILLER.test(s.text)) return false;
    if (/^(?:introduction|overview|lesson|lecture|topic|chapter|subject|key points|study notes|summary)\b/i.test(s.text)) return false;
    if (/^(?:this|today's)\s+(?:lesson|video|lecture|class|course|channel)\b/i.test(s.text)) return false;
    if (!FACT_CUE.test(s.text)) return false;
    var letters = (s.text.match(/\p{L}/gu) || []).length;
    return letters / s.text.length > 0.6;
  }

  function jaccard(a, b) {
    var A = new Set(a), B = new Set(b), i = 0;
    A.forEach(function (x) { if (B.has(x)) i++; });
    var u = A.size + B.size - i; return u ? i / u : 0;
  }

  /* ------------------------------ term analysis ------------------------------ */
  function analyse(sents, anchors) {
    var uni = {}, bi = {};
    sents.forEach(function (s) {
      var ws = words(s.text); s.tokens = ws.filter(isContent);
      ws.forEach(function (w, i) {
        if (!isContent(w)) return;
        uni[w] = (uni[w] || 0) + 1;
        var n = ws[i + 1]; if (n && isContent(n)) { var k = w + " " + n; bi[k] = (bi[k] || 0) + 1; }
      });
    });
    var weight = {};
    Object.keys(uni).forEach(function (w) {
      var c = uni[w], bonus = anchors.has(w) ? 3 : 0;
      if (c >= 2 || bonus || w.length >= 7) weight[w] = c + bonus + (w.length >= 8 ? 0.3 : 0);
    });
    Object.keys(bi).forEach(function (p) { if (bi[p] >= 2) weight[p] = bi[p] * 2.2; });
    return { uni: uni, bi: bi, weight: weight };
  }

  function termsIn(sentence, A) {
    var ws = words(sentence), found = [], seen = {};
    for (var i = 0; i < ws.length; i++) {
      if (!isContent(ws[i])) continue;
      var n = ws[i + 1], p = n && isContent(n) ? ws[i] + " " + n : null;
      if (p && A.weight[p] && !seen[p]) { seen[p] = 1; found.push({ term: p, w: A.weight[p] }); }
      if (A.weight[ws[i]] && !seen[ws[i]]) { seen[ws[i]] = 1; found.push({ term: ws[i], w: A.weight[ws[i]] }); }
    }
    return found.sort(function (a, b) { return b.w - a.w; });
  }

  function pickFacts(sents, A, anchors, limit) {
    var cand = sents.filter(usable).map(function (s, idx) {
      var uniq = new Set(s.tokens), score = 0, anchorHits = 0, recurringTerms = 0;
      uniq.forEach(function (t) {
        score += A.weight[t] || 0;
        if (anchors.has(t)) anchorHits++;
      });
      var terms = termsIn(s.text, A);
      terms.forEach(function (x) {
        if (x.term.indexOf(" ") > 0) score += x.w * 0.5;
        if ((A.uni[x.term] || A.bi[x.term] || 0) >= 2) recurringTerms++;
      });
      if (!anchorHits && !(FACT_CUE.test(s.text) && recurringTerms >= 1)) return null;
      score = score / Math.sqrt(1 + s.text.length / 40);
      if (/\b(is defined as|is called|refers to|means|are called|is known as|consists of|is a|is an|are)\b/i.test(s.text)) score += 2;
      if (/\d|=|formula|because|therefore|for example|such as/i.test(s.text)) score += 1;
      score += anchorHits * 2.5;
      return { sentence: s.text, t: s.t, pos: idx, score: score, tokens: s.tokens, terms: terms };
    }).filter(Boolean);
    var seenKey = {}, uniq = cand.filter(function (c) {
      var k = c.sentence.toLowerCase().replace(/[^a-z0-9\p{L}]+/gu, " ").trim();
      if (seenKey[k]) return false; seenKey[k] = 1; return true;
    });
    var chosen = [], pool = uniq.slice();
    while (chosen.length < limit && pool.length) {
      var bestI = -1, bestV = -1e9;
      for (var i = 0; i < pool.length; i++) {
        var maxSim = 0;
        for (var j = 0; j < chosen.length; j++) maxSim = Math.max(maxSim, jaccard(pool[i].tokens, chosen[j].tokens));
        if (maxSim > 0.7) continue;
        var v = pool[i].score - maxSim * 4;
        if (v > bestV) { bestV = v; bestI = i; }
      }
      if (bestI < 0 || bestV < 1.2) break;
      chosen.push(pool.splice(bestI, 1)[0]);
    }
    return chosen;
  }

  /* ------------------------------ item builders ------------------------------ */
  var DEF_RE = /^(?:(?:the|a|an)\s+)?([\p{L}][\p{L}\p{N}'’ -]{1,44}?)\s+(is|are|means|refers to|is called|are called|is known as|is defined as|can be defined as)\s+(.{14,})$/iu;
  var BAD_SUBJ = /^(?:it|this|that|they|he|she|we|you|there|these|those|which|who|what|here|one|some|many|most|all)\b/i;

  function definitionOf(sentence) {
    var m = DEF_RE.exec(sentence.replace(/[.!]+$/, ""));
    if (!m || BAD_SUBJ.test(m[1]) || m[1].split(/\s+/).length > 5) return null;
    var tw = words(m[1]).filter(isContent); if (!tw.length) return null;
    return { term: m[1].trim(), verb: m[2].toLowerCase(), def: m[3].trim() };
  }

  function blank(sentence, term) {
    var re = new RegExp("\\b" + esc(term).replace(/ /g, "\\s+") + "\\b", "i"), m = re.exec(sentence);
    if (!m) return null;
    var shown = sentence.slice(0, m.index) + "_____" + sentence.slice(m.index + m[0].length);
    if (words(shown).filter(isContent).length < 3) return null;
    return { text: shown, answer: m[0] };
  }

  function distractorsFor(answer, sentence, A, rand, pool) {
    var aw = answer.toLowerCase().split(/\s+/), aLen = aw.length, aCap = /^[A-Z]/.test(answer);
    var inSentence = new Set(words(sentence));
    var cands = pool.filter(function (p) {
      if (p === aw.join(" ")) return false;
      var pw = p.split(" ");
      if (pw.some(function (x) { return inSentence.has(x); })) return false;
      if (aw.some(function (x) { return pw.indexOf(x) >= 0; })) return false;
      return true;
    });
    var same = cands.filter(function (p) { return p.split(" ").length === aLen; });
    var base = (same.length >= 3 ? same : cands).slice(0, 14);
    var chosen = shuffle(base, rand).slice(0, 3);
    return chosen.map(function (p) { return aCap ? p.replace(/\b\p{L}/gu, function (c) { return c.toUpperCase(); }) : p; });
  }

  function makeStudySet(input) {
    var title = norm(input.title) || "This lecture", topic = norm(input.topic) || title;
    var diff = /^(Easy|Medium|Hard)$/i.test(input.difficulty) ? cap(String(input.difficulty).toLowerCase()) : "Medium";
    var want = Math.max(10, Math.min(20, +input.count || 10)), wantQ = Math.max(10, Math.min(20, +input.quizCount || want));
    var rawTranscript = isPlaceholder(input.transcript) ? "" : String(input.transcript || "");
    var rawDesc = isPlaceholder(input.description) ? "" : String(input.description || "");
    var text = rawTranscript + "\n" + rawDesc;
    var out = { summary: "", keyConcepts: [], flashcards: [], quiz: [], notice: "", stats: { requestedCards: want, requestedQuestions: wantQ, sentences: 0 } };

    var sents = sentencesOf(text);
    var contentSents = sents.filter(usable);
    out.stats.sentences = contentSents.length;
    var anchors = new Set(words(title + " " + topic).filter(isContent));
    if (out.stats.sentences < 3) {
      out.notice = "There is not enough subject-specific lecture content yet. Add the actual explanation or transcript, then try again.";
      out.summary = "No subject-specific lecture content could be identified, so no summary was generated.";
      return out;
    }
    var A = analyse(contentSents, anchors);
    var facts = pickFacts(contentSents, A, anchors, Math.max(want, wantQ) + 4);
    if (facts.length < 3) {
      out.notice = "I could not identify enough subject-specific facts in this transcript. Add the main lesson explanation or more detailed notes, then try again.";
      out.summary = "Introductory talk and general presentation text were excluded. More subject-specific content is needed.";
      return out;
    }
    var pool = Object.keys(A.weight).filter(function (k) { return A.weight[k] >= 1.5 || k.indexOf(" ") > 0; })
      .sort(function (a, b) { return A.weight[b] - A.weight[a]; }).slice(0, 80);
    var rand = rng(hash(title + "|" + topic + "|" + text.length));

    /* ---- flashcards: one distinct fact per card ---- */
    var used = {};
    facts.forEach(function (f) { f.def = definitionOf(f.sentence); });
    var order = facts.slice(), usedFront = {};
    function addCard(f, i, front, back, cat) {
      var k = front.toLowerCase(); if (usedFront[k]) return false; usedFront[k] = 1;
      out.flashcards.push({
        id: "fc_" + Date.now() + "_" + i, front: front, back: back, category: cat, difficulty: diff,
        mnemonic: "Key terms: " + f.terms.slice(0, 3).map(function (x) { return cap(x.term); }).join(" • ")
      });
      return true;
    }
    for (var i = 0; i < order.length && out.flashcards.length < want; i++) {
      var f = order[i], made = false;
      if (f.def && diff !== "Hard") {
        made = addCard(f, i, "What " + (f.def.verb === "are" || f.def.verb === "are called" ? "are " : "is ") + truncate(f.def.term, 60) + "?", truncate(f.sentence, 260), "Definition");
      }
      for (var ti = 0; ti < f.terms.length && !made; ti++) {
        var tm = f.terms[ti].term, bl = blank(f.sentence, tm);
        if (diff !== "Easy" && bl && !used["c:" + tm]) {
          made = addCard(f, i, "Fill in the blank: " + truncate(bl.text, 230), cap(bl.answer) + " — " + truncate(f.sentence, 230), "Recall");
          if (made) used["c:" + tm] = 1;
        }
        if (!made && !used["k:" + tm]) {
          made = addCard(f, i, "What does the lecture say about " + tm + "?", truncate(f.sentence, 260), "Key point");
          if (made) used["k:" + tm] = 1;
        }
      }
    }

    /* ---- quiz: real multiple choice with meaningful distractors ---- */
    var seenQ = {}, qi = 0;
    facts.forEach(function (f) {
      if (out.quiz.length >= wantQ) return;
      var r = rng(hash(f.sentence)), q = null, best = f.terms[0];
      if (f.def) {
        var correct = truncate(f.def.def, 105);
        var others = facts.filter(function (o) { return o !== f && o.def; }).map(function (o) { return truncate(o.def.def, 105); })
          .filter(function (d) { return d !== correct && Math.abs(d.length - correct.length) < correct.length * 0.8 + 25; });
        if (others.length >= 3) {
          var opts = shuffle([correct].concat(shuffle(others, r).slice(0, 3)), r);
          q = { question: "According to the lecture, what " + (/^are/.test(f.def.verb) ? "are " : "is ") + truncate(f.def.term, 55) + "?", options: opts, correctIndex: opts.indexOf(correct) };
        }
      }
      if (!q && best) {
        var b = blank(f.sentence, best.term);
        if (b) {
          var d = distractorsFor(b.answer, f.sentence, A, r, pool);
          if (d.length === 3) {
            var opts2 = shuffle([b.answer].concat(d), r);
            q = { question: "Which term completes this statement from the lecture?  “" + truncate(b.text, 230) + "”", options: opts2.map(function (x) { return x; }), correctIndex: opts2.indexOf(b.answer) };
          }
        }
      }
      if (!q) return;
      var key = q.question.toLowerCase(); if (seenQ[key]) return; seenQ[key] = 1;
      if (new Set(q.options.map(function (o) { return o.toLowerCase(); })).size !== 4 || q.correctIndex < 0) return;
      out.quiz.push({
        id: "qz_" + Date.now() + "_" + (qi++), question: q.question, options: q.options, correctIndex: q.correctIndex,
        explanation: "The lecture says: “" + truncate(f.sentence, 150) + "”", difficulty: diff, topicTag: truncate(topic, 50)
      });
    });

    /* ---- summary + key concepts ---- */
    var top = facts.slice(0, 5).sort(function (a, b) { return a.pos - b.pos; });
    out.summary = top.map(function (f) { return f.sentence; }).join(" ") + "\n\n(Automatically summarised from the lecture transcript.)";
    var shown = {};
    Object.keys(A.weight).filter(function (k) { return k.indexOf(" ") > 0 || A.weight[k] >= 2; })
      .sort(function (a, b) { return A.weight[b] - A.weight[a]; }).forEach(function (term) {
        if (out.keyConcepts.length >= 6) return;
        if (Object.keys(shown).some(function (s) { return s.indexOf(term) >= 0 || term.indexOf(s) >= 0; })) return;
        var f = facts.filter(function (x) { return x.sentence.toLowerCase().indexOf(term) >= 0; })[0]; if (!f) return;
        shown[term] = 1;
        out.keyConcepts.push({
          term: cap(term), definition: truncate(f.sentence, 210),
          importance: "Mentioned " + (A.uni[term] || A.bi[term] || 2) + " times in this lecture.",
          timestamp: f.t != null ? fmtTime(f.t) : undefined
        });
      });

    var gotC = out.flashcards.length, gotQ = out.quiz.length;
    if (!gotC && !gotQ) out.notice = "The lecture text was too short or too repetitive to build reliable study items. Add more transcript text and try again.";
    else if (gotC < want || gotQ < wantQ)
      out.notice = "Created " + gotC + " flashcards and " + gotQ + " quiz questions. That is all the lecture text supports without repeating itself (you asked for " + want + "). A longer transcript gives more.";
    return out;
  }

  /* ------------------------------ tutor ------------------------------ */
  function tutorAnswer(messages) {
    var all = (messages || []).map(function (m) { return String(m && m.content || ""); }).join("\n\n");
    var qm = all.match(/Student question:\s*([\s\S]*?)(?:\n\n|$)/i);
    var last = (messages || []).slice().reverse().filter(function (m) { return m && m.role === "user"; })[0];
    var question = norm(qm && qm[1] || last && last.content || "");
    var nm = all.match(/Notes:\s*([\s\S]*?)\s*Give clear, encouraging, focused answers\./i);
    var notes = nm && nm[1] || "";
    if (!norm(notes) || isPlaceholder(notes)) return "This lecture has no transcript or notes yet, so I cannot answer from the lesson. Ask your teacher to add a transcript (the site can create one automatically) and I will be able to help.";
    var qw = new Set(words(question).filter(isContent));
    var sents = sentencesOf(notes), idf = {};
    sents.forEach(function (s) { new Set(words(s.text)).forEach(function (w) { idf[w] = (idf[w] || 0) + 1; }); });
    var scored = sents.map(function (s) {
      var sc = 0; new Set(words(s.text)).forEach(function (w) { if (qw.has(w)) sc += 1 + 1 / idf[w]; });
      return { s: s, sc: sc };
    }).filter(function (x) { return x.sc >= 1.2 && x.s.text.length > 20; }).sort(function (a, b) { return b.sc - a.sc; }).slice(0, 3);
    if (!scored.length) return "I could not find that in this lecture's notes, and I will not guess. Try using a keyword from the lecture, or check the Interactive Transcript tab.";
    return "Here is what the lecture says:\n\n" + scored.map(function (x, i) { return (i + 1) + ". " + x.s.text + (x.s.t != null ? "  [" + fmtTime(x.s.t) + "]" : ""); }).join("\n\n") +
      "\n\n(Answered from this lecture's transcript only.)";
  }

  /* ------------------------------ backend for window.claude ------------------------------ */
  function field(text, label, next) {
    var lines = String(text || "").split(/\n/);
    var st = -1; for (var i = 0; i < lines.length; i++) if (lines[i].toLowerCase().indexOf(label.toLowerCase() + ":") === 0) { st = i; break; }
    if (st < 0) return "";
    var res = [lines[st].slice(label.length + 1).trim()];
    for (var j = st + 1; j < lines.length; j++) { if (next && lines[j].toLowerCase().indexOf(next.toLowerCase() + ":") === 0) break; res.push(lines[j]); }
    return res.join("\n").trim();
  }
  function respond(messages) {
    var list = Array.isArray(messages) ? messages : [];
    var prompt = list.map(function (m) { return String(m && m.content || ""); }).join("\n\n");
    if (/Create exactly\s+\d+\s+distinct flashcards/i.test(prompt)) {
      var cm = prompt.match(/exactly\s+(\d+)\s+distinct flashcards\s+and exactly\s+(\d+)\s+distinct/i) || [];
      var dm = prompt.match(/Overall difficulty:\s*(Easy|Medium|Hard)/i);
      var oneLine = prompt.replace(/\s+/g, " ");
      var tr = prompt.match(/Transcript\/notes:\s*([\s\S]*?)\s*Overall difficulty:/i);
      var t = field(prompt, "Lecture title", "Topic");
      var set = makeStudySet({
        title: (oneLine.match(/Lecture title:\s*(.*?)\s*Topic:/i) || [])[1] || t,
        topic: (oneLine.match(/Topic:\s*(.*?)\s*Description:/i) || [])[1],
        description: (oneLine.match(/Description:\s*(.*?)\s*Transcript\/notes:/i) || [])[1],
        transcript: tr ? tr[1] : "", count: cm[1], quizCount: cm[2], difficulty: dm && dm[1]
      });
      return JSON.stringify(set);
    }
    if (/Student question:|AI tutor/i.test(prompt)) return tutorAnswer(list);
    return "SANAN EDU HUB study assistant: I can build flashcards and quizzes from a lecture transcript and answer questions about it. Add a transcript to get started.";
  }

  /* ------------------------------ templates ------------------------------ */
  function lex(str) { var o = {}; str.split(/\s+/).forEach(function (w) { if (w) o[w] = 1; }); return o; }
  // Each template: exact words + word STEMS (so "biological", "biology" and "biologist" all count)
  var TEMPLATES = [
    { id: "language", label: "Language learning", icon: "🗣️", hue: 200, scenes: ["Warm-up", "New vocabulary", "Grammar in context", "Speaking practice", "Quick recap"],
      stems: "english grammar vocabul pronunc speaking listening writing reading ielts toefl spelling conversation translat preposition pronoun idiom accent fluen urdu arabic french spanish german tense verb noun adjective adverb sentence phrase language alphabet",
      words: lex("meaning article") },
    { id: "biology", label: "Biology & medicine", icon: "🧬", hue: 150, scenes: ["Introduction", "Structure", "Process", "Clinical / real-life example", "Recap"],
      stems: "biolog cellular respirat mitochond anatom cell dna rna protein organism enzyme gene genet tissue blood heart bacteri virus photosynth evolution species muscle nerve neuro immun hormon metabol chromosom mitosis medic patient diagnos symptom disease health nutrition physiolog ecolog plant animal botany zoology pharma nurs",
      words: lex("organ organs") },
    { id: "physics", label: "Physics & science", icon: "⚛️", hue: 260, scenes: ["Big idea", "Equations & laws", "Worked example", "Experiment / demo", "Recap"],
      stems: "physic quantum energ force velocity acceleration wave gravit newton electr magnet momentum relativ particle photon motion pressure temperature thermo circuit voltage current frequency orbit universe astronom cosmo optic mechanic nuclear science",
      words: lex("mass") },
    { id: "chemistry", label: "Chemistry", icon: "🧪", hue: 30, scenes: ["Introduction", "Atoms & bonds", "Reactions", "Lab example", "Recap"],
      stems: "chemi atom molecul reaction acid bond element compound periodic solution oxidation organic catalyst solvent titration",
      words: lex("base ion ions mole") },
    { id: "math", label: "Mathematics", icon: "📐", hue: 215, scenes: ["Concept", "Formula", "Worked example", "Practice problem", "Recap"],
      stems: "math algebra geometr calculus trigonom equation derivativ integral theorem probabil statistic arithmetic fraction matrix vector function proof triangle angle formula solving",
      words: lex("sum slope limit variable graph graphs") },
    { id: "history", label: "History", icon: "🏛️", hue: 35, scenes: ["Background", "Key events", "People & causes", "Impact", "Timeline recap"],
      stems: "histor empire dynast revolution ancient medieval civiliz colonial independ kingdom battle treaty rebellion monarch archaeolog heritage pakistan movement",
      words: lex("war century king queen era president government") },
    { id: "computing", label: "Computer science & tech", icon: "💻", hue: 190, scenes: ["Problem", "Concept", "Code walkthrough", "Demo", "Recap"],
      stems: "technolog comput program software algorithm python javascript coding code database cyber machine neural artificial html css java cloud internet web network server api compiler binary linux excel robot ai tech digital app",
      words: lex("data loop array class object security") },
    { id: "islamic", label: "Islamic studies", icon: "🕌", hue: 140, scenes: ["Introduction", "Evidence & text", "Explanation", "Lessons", "Dua / recap"],
      stems: "quran hadith islam prophet allah salah sunnah fiqh seerah dua ramadan sahaba muslim surah ayah iman zakat hajj tafsir naat nazm khutba",
      words: lex("") },
    { id: "business", label: "Business & economics", icon: "📈", hue: 45, scenes: ["Context", "Key concept", "Case study", "Strategy", "Takeaways"],
      stems: "business market econom financ account invest manag entrepreneur startup sales brand profit commerc marketing customer revenue company budget strateg inflation bank",
      words: lex("price demand supply") },
    { id: "interview", label: "Interview / discussion", icon: "🎙️", hue: 320, scenes: ["Introduction", "Questions", "Discussion", "Key advice", "Closing"],
      stems: "interview podcast guest debate discussion conversation talk panel qna",
      words: lex("host welcome advice story experience") },
    { id: "general", label: "General lecture", icon: "🎓", hue: 195, scenes: ["Introduction", "Core concepts", "Examples", "Practice", "Recap"], stems: "", words: {} }
  ];
  var GENERAL_ICONS = ["🎓", "📘", "🔭", "🧭", "🎯", "💡", "📚", "🌍"];
  function templateById(id) { return TEMPLATES.filter(function (t) { return t.id === id; })[0] || TEMPLATES[TEMPLATES.length - 1]; }
  function stemList(t) { return t._stems || (t._stems = String(t.stems || "").split(/\s+/).filter(Boolean)); }
  function matches(t, w) {
    if (t.words[w]) return true;
    var st = stemList(t);
    for (var i = 0; i < st.length; i++) {
      var x = st[i];
      if (x.length <= 4 ? (w === x || w === x + "s" || w === x + "es") : w.indexOf(x) === 0) return true;
    }
    return false;
  }

  /** Picks the template from the title (weighted x4), topic (x3), description and transcript. Unmatched videos get their own colour/icon. */
  function classify(o) {
    o = o || {};
    var parts = [[o.title, 4], [o.topic, 3], [o.description, 1], [isPlaceholder(o.transcript) ? "" : o.transcript, 1]];
    var scores = {}, tokensSeen = 0;
    parts.forEach(function (pt) {
      var counts = {};
      words(String(pt[0] || "").replace(/[_\-.]+/g, " ")).forEach(function (w) { counts[w] = (counts[w] || 0) + 1; tokensSeen++; });
      Object.keys(counts).forEach(function (w) {
        TEMPLATES.forEach(function (t) { if (t.id !== "general" && matches(t, w)) scores[t.id] = (scores[t.id] || 0) + Math.min(counts[w], 5) * pt[1]; });
      });
    });
    var qMarks = (String(o.transcript || "").match(/\?/g) || []).length;
    if (qMarks >= 6) scores.interview = (scores.interview || 0) + 6;
    var best = null, bestScore = 0;
    Object.keys(scores).forEach(function (id) { if (scores[id] > bestScore) { bestScore = scores[id]; best = id; } });
    var chosen = bestScore >= 3 ? templateById(best) : templateById("general");
    var hue = chosen.hue, icon = chosen.icon;
    if (chosen.id === "general") { // no clear subject: still give every video its own look
      var h0 = hash(String(o.title || "") + "|" + String(o.topic || ""));
      hue = h0 % 360; icon = GENERAL_ICONS[h0 % GENERAL_ICONS.length];
    }
    return { id: chosen.id, label: chosen.label, icon: icon, hue: hue, scenes: chosen.scenes, confidence: Math.min(1, bestScore / 16) };
  }

  /* ------------------------------ timeline ------------------------------ */
  function durationToSeconds(v) {
    if (typeof v === "number" && isFinite(v) && v > 0) return v;
    var m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(String(v || "").trim());
    if (!m) return null;
    return (m[1] ? +m[1] * 3600 : 0) + (+m[2]) * 60 + (+m[3]);
  }

  /** Splits the video's REAL length into scenes. Scene lengths always add up to the duration. */
  function buildTimeline(o) {
    var dur = durationToSeconds(o && o.durationSeconds);
    if (!dur) return null;
    var tpl = (o && o.template) || templateById("general");
    var n = Math.max(3, Math.min(12, Math.round(2.2 * Math.sqrt(dur / 60))));
    if (dur < 90) n = 3;
    var bounds = [0], i;
    var segs = parseSegments(o && o.transcript).filter(function (s) { return s.t != null && s.t <= dur; });
    for (i = 1; i < n; i++) {
      var target = dur * i / n, b = target;
      if (segs.length >= n) { // snap to the nearest real spoken-line boundary
        var near = segs.reduce(function (p, s) { return Math.abs(s.t - target) < Math.abs(p - target) ? s.t : p; }, segs[0].t);
        if (Math.abs(near - target) < dur / (n * 2.5) && near > bounds[bounds.length - 1] + 5) b = near;
      }
      bounds.push(Math.round(b));
    }
    bounds.push(Math.round(dur));
    var scenes = [];
    for (i = 0; i < n; i++) {
      var start = bounds[i], end = i === n - 1 ? Math.round(dur) : bounds[i + 1];
      var label = null;
      if (segs.length >= n) {
        var inside = segs.filter(function (s) { return s.t >= start && s.t < end; }).map(function (s) { return s.text; }).join(" ");
        var cw = {}; words(inside).filter(isContent).forEach(function (w) { cw[w] = (cw[w] || 0) + 1; });
        var tops = Object.keys(cw).filter(function (w) { return cw[w] >= 2; }).sort(function (a, b) { return cw[b] - cw[a]; }).slice(0, 2);
        if (tops.length) label = tops.map(cap).join(" · ");
      }
      var kind = tpl.scenes[Math.min(tpl.scenes.length - 1, Math.floor(i * tpl.scenes.length / n))];
      if (i === 0) kind = "Introduction"; if (i === n - 1 && n >= 4) kind = "Recap";
      scenes.push({ index: i, start: start, end: end, length: end - start, kind: kind, label: label ? label : kind });
    }
    var kindCount = {}; scenes.forEach(function (sc) { kindCount[sc.kind] = (kindCount[sc.kind] || 0) + 1; });
    var kindSeen = {};
    scenes.forEach(function (sc) {
      kindSeen[sc.kind] = (kindSeen[sc.kind] || 0) + 1;
      if (sc.label === sc.kind && kindCount[sc.kind] > 1) sc.label = sc.kind + " (" + kindSeen[sc.kind] + "/" + kindCount[sc.kind] + ")";
    });
    return { durationSeconds: Math.round(dur), template: tpl.id, scenes: scenes };
  }

  /* ------------------------------ speech-to-text (Whisper, free, in the browser) ------------------------------ */
  var TX_CDN = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js";
  var WORKER_SRC = [
    'import { pipeline, env } from "' + TX_CDN + '";',
    'env.allowLocalModels = false;',
    'let asr = null, loadedModel = null;',
    'self.onmessage = async (e) => {',
    '  try {',
    '    const { audio, model, seconds, language } = e.data;',
    '    if (!asr || loadedModel !== model) {',
    '      asr = await pipeline("automatic-speech-recognition", model, { progress_callback: (p) => self.postMessage({ type: "download", p }) });',
    '      loadedModel = model;',
    '    }',
    '    const total = Math.max(1, Math.ceil(seconds / 25)); let done = 0;',
    '    const options = { chunk_length_s: 30, stride_length_s: 5, return_timestamps: true, task: "transcribe",',
    '      chunk_callback: () => { done++; self.postMessage({ type: "chunk", done: Math.min(done, total), total }); } };',
    '    if (language) options.language = language;',
    '    const out = await asr(audio, options);',
    '    self.postMessage({ type: "result", text: out.text || "", chunks: out.chunks || [] });',
    '  } catch (err) { self.postMessage({ type: "error", message: String((err && err.message) || err) }); }',
    '};'
  ].join("\n");

  function decodeAudio(file) {
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return Promise.reject(new Error("This browser cannot read the video's audio."));
    return file.arrayBuffer().then(function (ab) {
      var ctx; try { ctx = new AC({ sampleRate: 16000 }); } catch (e) { ctx = new AC(); }
      return new Promise(function (res, rej) {
        var p = ctx.decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej);
      }).then(function (buf) { try { ctx.close(); } catch (e) {} return buf; });
    }).catch(function () { throw new Error("The video's audio could not be decoded (unsupported format or no audio track)."); });
  }
  function toMono16k(buf) {
    var ch = buf.numberOfChannels, len = buf.length, mono = new Float32Array(len), c, i;
    for (c = 0; c < ch; c++) { var d = buf.getChannelData(c); for (i = 0; i < len; i++) mono[i] += d[i] / ch; }
    if (Math.abs(buf.sampleRate - 16000) < 1) return mono;
    var ratio = buf.sampleRate / 16000, outLen = Math.floor(len / ratio), out = new Float32Array(outLen);
    for (i = 0; i < outLen; i++) { var s = Math.floor(i * ratio), e = Math.min(len, Math.floor((i + 1) * ratio)), sum = 0, k; for (k = s; k < e; k++) sum += mono[k]; out[i] = e > s ? sum / (e - s) : 0; }
    return out;
  }

  /** Reads the real duration from the audio track (used when the video tag cannot). */
  function probeDuration(file) {
    if (!file || file.size > 220 * 1024 * 1024) return Promise.resolve(null);
    return decodeAudio(file).then(function (b) { return b.duration; }).catch(function () { return null; });
  }

  function chunksToText(chunks, fallbackText) {
    var lines = [], cur = null;
    (chunks || []).forEach(function (c) {
      var t0 = c.timestamp && c.timestamp[0] != null ? c.timestamp[0] : null, txt = norm(c.text);
      if (!txt) return;
      if (!cur || (t0 != null && t0 - cur.t >= 14) || cur.text.length > 260) { cur = { t: t0 != null ? t0 : (cur ? cur.t : 0), text: txt }; lines.push(cur); }
      else cur.text += " " + txt;
    });
    if (!lines.length && norm(fallbackText)) return "[00:00] " + norm(fallbackText);
    return lines.map(function (l) { return "[" + fmtTime(l.t) + "] " + l.text; }).join("\n");
  }

  /**
   * Transcribes a video/audio File in the browser. First use downloads the speech model (about 40 MB, then cached).
   * onProgress(message) receives human-readable status text.
   */
  function transcribe(file, opts) {
    opts = opts || {};
    var say = opts.onProgress || function () {}, maxMin = opts.maxMinutes || 25;
    var selectedLanguage = opts.language || "en";
    var multilingual = selectedLanguage !== "en";
    var languageName = selectedLanguage === "ur" ? "urdu" : selectedLanguage === "ps" ? "pashto" : null;
    var model = opts.model || (multilingual ? "Xenova/whisper-tiny" : ((root.SANAN_CONFIG && root.SANAN_CONFIG.TRANSCRIBE_MODEL) || "Xenova/whisper-tiny.en"));
    say("Reading the video's audio…");
    return decodeAudio(file).then(function (buf) {
      var seconds = buf.duration;
      if (seconds > maxMin * 60) throw new Error("Automatic transcription supports videos up to " + maxMin + " minutes (this one is " + Math.round(seconds / 60) + "). Paste a transcript instead.");
      var audio = toMono16k(buf);
      return new Promise(function (resolve, reject) {
        var worker;
        try { worker = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" })), { type: "module" }); }
        catch (e) { return reject(new Error("This browser cannot run the speech model (module workers are unavailable).")); }
        var timer = setTimeout(function () { worker.terminate(); reject(new Error("Transcription timed out. Try a shorter video.")); }, 40 * 60 * 1000);
        worker.onerror = function () { clearTimeout(timer); worker.terminate(); reject(new Error("The speech model could not be loaded. Check your internet connection and try again.")); };
        worker.onmessage = function (e) {
          var m = e.data || {};
          if (m.type === "download") {
            var p = m.p || {};
            if (p.status === "progress" && p.total) say("Downloading the free speech model… " + Math.round(100 * p.loaded / p.total) + "% (one-time; cached in your browser)");
            else if (p.status === "ready") say("Speech model ready. Listening to the lecture…");
          } else if (m.type === "chunk") say("Listening to the lecture… " + Math.round(100 * m.done / m.total) + "%");
          else if (m.type === "result") { clearTimeout(timer); worker.terminate(); resolve({ text: chunksToText(m.chunks, m.text), durationSeconds: seconds }); }
          else if (m.type === "error") { clearTimeout(timer); worker.terminate(); reject(new Error(m.message || "Transcription failed.")); }
        };
        say("Preparing the free speech model…");
        worker.postMessage({ audio: audio, model: model, seconds: seconds, language: languageName }, [audio.buffer]);
      });
    });
  }

  root.SananStudy = {
    generateStudySet: makeStudySet, respond: respond, tutorAnswer: tutorAnswer,
    classify: classify, templateById: templateById, buildTimeline: buildTimeline,
    durationToSeconds: durationToSeconds, fmtTime: fmtTime, isPlaceholder: isPlaceholder,
    transcribe: transcribe, probeDuration: probeDuration, parseSegments: parseSegments
  };
  if (typeof module !== "undefined" && module.exports) module.exports = root.SananStudy;
})(typeof window !== "undefined" ? window : globalThis);
