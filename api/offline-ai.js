const STOP = new Set(("a an the and or but if then than of in on at to for from by with without into about as is are was were be been being it its this that these those we you your our they them their he she his her i me my what which who when where why how does do did can could should would will may might must not no yes also very more most less such across through during after before between under over up down out all any each every other some many much few several one two three first second third new old main key core basic important called known using used use based make made").split(/\s+/));

const STUDY_FILLER = /^(?:um+|uh+|so,?\s+(?:yeah|um)|thank(?:s| you)(?: so much)?(?: for (?:watching|listening))?|welcome(?: back)?\b|hello\b.*\b(?:everyone|students|class|welcome)\b|hi\b.*\b(?:everyone|students|class|welcome)\b|hey\b.*\b(?:everyone|students|class|welcome)\b|(?:today|in this|in today's)\b.{0,100}\b(?:we(?:'re| are| will)|i(?:'m| am))?\s*(?:going to\s+)?(?:learn|study|practice|practise|cover|discuss|explore|talk about|look at|revise|review)\b|let(?:'|’)s\s+(?:practice|practise|learn|study|get started|begin|start|move on|look at|talk about|discuss|review)\b|let us\s+(?:practice|practise|learn|study|get started|begin|start|move on|look at|talk about|discuss|review)\b|(?:we|i)(?:'re|'ll| are| will| am)\s+(?:going to\s+)?(?:learn|study|practice|practise|cover|discuss|explore|talk about|look at|revise|review)\b|before we begin\b|to get started\b|in this (?:lesson|video|lecture|class|course)\b.{0,120}\b(?:we(?:'ll| will| are going to)|i(?:'ll| will| am going to))\b|(?:please\s+)?(?:like|subscribe|share)\b|don't forget to\b|don'?t forget to\b|see you (?:next|in the)\b|that's (?:it|all for)\b|(?:thanks|thank you) for watching\b|i hope (?:you|this) (?:enjoy|found|find|helps)\b|(?:now\s+)?let(?:'|’)s move on to\b|now we can move on to\b)/i;
const FACT_CUE = /\b(?:is|are|was|were|has|have|had|means|refers to|consists of|is called|are called|is known as|is defined as|can be defined as|contains|include|includes|produces|produce|occurs|occur|requires|require|causes|cause|results in|increases|increase|decreases|decrease|converts|convert|moves|move|divides|divide|forms|form|uses|use|depends on|classified as|located in|found in|allows|prevents|supports|regulates|controls|stimulates|inhibits|absorbs|releases|catalyzes|catalyses|diffuses|follows|begins|ends|changes|change|describes|describe|defines|define|adds|add|begins|begin|starts|start|ends|end|turns into|is used|are used)\b/i;

function clean(value) {
  return String(value || "").replace(/\r/g, "\n").replace(/\[[0-9]{1,2}:[0-9]{2}(?::[0-9]{2})?\]/g, " ").replace(/\s+/g, " ").trim();
}
function words(value) {
  return clean(value).toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) || [];
}
function truncate(value, limit) {
  const text = clean(value);
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit - 1);
  const end = cut.lastIndexOf(" ");
  return (end > limit * 0.6 ? cut.slice(0, end) : cut) + "…";
}
function splitSentences(value) {
  return clean(value).split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(s => s.length >= 24 && s.length <= 420);
}
function usableFact(sentence) {
  const text = clean(sentence);
  const count = text.split(/\s+/).filter(Boolean).length;
  if (count < 6 || count > 48 || text.length < 32 || text.length > 320) return false;
  if (/\?\s*$/.test(text) || /https?:|www\./i.test(text) || STUDY_FILLER.test(text)) return false;
  if (/^(?:introduction|overview|lesson|lecture|topic|chapter|subject|key points|study notes|summary)\b/i.test(text)) return false;
  if (/^(?:this|today's)\s+(?:lesson|video|lecture|class|course|channel)\b/i.test(text)) return false;
  return FACT_CUE.test(text);
}
function field(text, label, nextLabel) {
  const lines = String(text || "").split(/\n/);
  const start = lines.findIndex(line => line.toLowerCase().startsWith(label.toLowerCase() + ":"));
  if (start < 0) return "";
  const result = [lines[start].slice(label.length + 1).trim()];
  for (let i = start + 1; i < lines.length; i++) {
    if (nextLabel && lines[i].toLowerCase().startsWith(nextLabel.toLowerCase() + ":")) break;
    result.push(lines[i]);
  }
  return result.join("\n").trim();
}
function studyInput(prompt) {
  const title = field(prompt, "Lecture title", "Topic") || "This lecture";
  const topic = field(prompt, "Topic", "Description") || title;
  const description = field(prompt, "Description", "Transcript/notes");
  const transcriptValue = field(prompt, "Transcript/notes", "Overall difficulty");
  const transcriptPlaceholder = /^Lecture presentation on .+?\. Discussion of key methodologies, core formulas, practical examples, and future research directions\.?$/i;
  const transcript = transcriptPlaceholder.test(clean(transcriptValue)) ? "" : transcriptValue;
  const countMatch = String(prompt).match(/exactly\s+(\d+)\s+distinct flashcards\s+and exactly\s+(\d+)\s+distinct/i);
  const count = Math.max(10, Math.min(20, Number(countMatch && countMatch[1]) || 10));
  const quizCount = Math.max(10, Math.min(20, Number(countMatch && countMatch[2]) || count));
  const difficultyMatch = String(prompt).match(/Overall difficulty:\s*(Easy|Medium|Hard)/i);
  return {
    title, topic, description, transcript,
    sourceText: [transcript, description].filter(Boolean).join("\n"),
    count, quizCount,
    difficulty: difficultyMatch ? difficultyMatch[1] : "Medium"
  };
}
function keywords(value, limit) {
  const counts = new Map();
  for (const word of words(value)) {
    if (STOP.has(word) || /^\d+$/.test(word)) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(item => item[0]);
}
function pickFacts(input) {
  const source = splitSentences(input.sourceText).filter(usableFact);
  const seen = new Set();
  const terms = words(input.topic + " " + input.title).filter(w => !STOP.has(w));
  const frequencies = new Map();
  for (const sentence of source) {
    for (const word of new Set(words(sentence).filter(w => !STOP.has(w)))) {
      frequencies.set(word, (frequencies.get(word) || 0) + 1);
    }
  }
  return source.map((sentence, index) => {
    const normalized = sentence.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const sentenceWords = new Set(words(sentence));
    let score = 0, anchorHits = 0, recurringTerms = 0;
    for (const term of terms) {
      if (sentenceWords.has(term)) {
        score += 2;
        anchorHits++;
      }
    }
    for (const word of sentenceWords) {
      if ((frequencies.get(word) || 0) >= 2) recurringTerms++;
    }
    const hasFactCue = FACT_CUE.test(sentence);
    if (!anchorHits && !(hasFactCue && (recurringTerms >= 1 || sentenceWords.size >= 10))) return null;
    if (/\b(is defined as|is called|refers to|means|consists of|are called|is known as)\b/i.test(sentence)) score += 3;
    if (/\d|=|->|formula|process|function|because|therefore/i.test(sentence)) score += 1;
    score += Math.min(sentence.length / 250, 1) + anchorHits * 2.5;
    return { sentence, index, score, normalized };
  }).filter(item => {
    if (!item || seen.has(item.normalized)) return false;
    seen.add(item.normalized);
    return true;
  }).sort((a, b) => b.score - a.score || a.index - b.index);
}
function makeStudySet(prompt) {
  const input = studyInput(prompt);
  const facts = pickFacts(input);
  const available = facts.length > 0;
  const selected = facts.slice(0, input.count);
  const cards = selected.map((fact, index) => {
    const term = available ? keywords(fact.sentence, 3).join(" ") || input.topic : input.topic;
    const isDefinition = /\b(is defined as|is called|refers to|means)\b/i.test(fact.sentence);
    return {
      id: "fc_offline_" + Date.now() + "_" + index,
      front: available
        ? (isDefinition ? "What is " : "What does the lecture state about ") + truncate(term, 65) + "?" + (index >= facts.length ? " (review " + (index + 1) + ")" : "")
        : "What should you add to make accurate " + truncate(input.topic, 60) + " flashcards?",
      back: available
        ? truncate(fact.sentence, 260)
        : "Add the lecture transcript or detailed class notes. This site can then build cards from the actual lesson content.",
      category: available ? (/\d|=|->/i.test(fact.sentence) ? "Formula or detail" : "Core concept") : "Review prompt",
      difficulty: input.difficulty,
      mnemonic: available
        ? "Recall: " + (keywords(term, 3).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" • ") || "Review the key idea")
        : "Start with the lecture notes."
    };
  });
  const uniqueAnswers = [...new Set(selected.map(f => truncate(f.sentence, 110)))];
  const quiz = Array.from({ length: Math.min(input.quizCount, selected.length) }, (_, index) => {
    const fact = selected[index];
    const questionTerm = keywords(fact.sentence, 3).join(" ") || input.topic;
    const correct = truncate(fact.sentence, 110);
    const distractors = available
      ? uniqueAnswers.filter(answer => answer !== correct).slice(0, 3)
      : ["An unrelated video", "Only the lecture title", "A random topic"];
    const generic = ["The supplied lecture notes do not state this.", "This is not explained in the supplied notes.", "The notes provide no evidence for this option."];
    while (distractors.length < 3) distractors.push(generic[distractors.length]);
    return {
      id: "qz_offline_" + Date.now() + "_" + index,
      question: "Which statement matches the supplied lecture notes about " + truncate(questionTerm, 55) + "?",
      options: [correct, ...distractors],
      correctIndex: 0,
      explanation: available
        ? "This answer is taken from the supplied lecture text."
        : "The title alone does not contain enough lesson detail.",
      difficulty: input.difficulty,
      topicTag: truncate(input.topic, 55)
    };
  });
  const summary = available
    ? facts.slice(0, 5).map(f => f.sentence).join(" ") + "\n\nCreated locally from the supplied transcript or notes. No external AI service was used."
    : "This lecture is titled " + input.title + " and is listed under " + input.topic + ". No transcript or detailed notes were supplied. These are title-based review prompts, not fact-checked study cards. Add lecture notes or a transcript for content-specific cards. No AI API key or external AI service is used.";
  const keyConcepts = (available ? facts.slice(0, 6) : []).map(f => ({
    term: truncate(keywords(f.sentence, 3).join(" ") || input.topic, 70),
    definition: truncate(f.sentence, 220),
    importance: "This point appears in the supplied lecture text. Review it and connect it to the rest of the lesson."
  }));
  const notice = !available
    ? "Add a lecture transcript or detailed notes. The generator needs lesson content to create accurate study items."
    : cards.length < input.count || quiz.length < input.quizCount
      ? "Created " + cards.length + " flashcards and " + quiz.length + " quiz questions. The supplied notes support this many distinct items without repetition. Add more lesson text to reach the requested minimum."
      : "";
  return { summary, keyConcepts, flashcards: cards, quiz, notice };
}
function researchBrief(prompt) {
  const match = String(prompt).match(/research dossier on:\s*["“]?([^"”\n]+)["”]?/i);
  const query = (match && match[1] || "the requested topic").trim();
  return {
    title: query + " Study Brief",
    summary: "This offline brief organizes a study plan for " + query + ". It does not perform a live web search or verify recent developments.",
    keyFindings: [
      "Define the central terms used in " + query + ".",
      "Identify the main principles and processes associated with " + query + ".",
      "Separate established information from claims that require current verification.",
      "Use textbooks, lecture notes, and primary sources to check details about " + query + "."
    ],
    suggestedLecture: {
      title: "Introduction to " + query,
      topic: query,
      description: "A structured overview of the key terms, principles, and questions related to " + query + ".",
      sampleTranscript: "This lesson introduces " + query + ". Start by defining its main terms. Then identify major principles, review examples from trusted course material, and note questions that need verification."
    },
    suggestedFlashcards: [
      { front: "What is the central idea of " + query + "?", back: "Use your course material to write a precise definition of " + query + ".", category: "Definition", difficulty: "Easy", mnemonic: "Define the term first." },
      { front: "Which principles explain " + query + "?", back: "List the main principles from a trusted textbook or lecture and explain each one.", category: "Core concept", difficulty: "Medium", mnemonic: "Principles explain the process." },
      { front: "Which details about " + query + " need current verification?", back: "Check dates, statistics, laws, and recent developments against up-to-date sources.", category: "Critical review", difficulty: "Hard", mnemonic: "Check claims and dates." }
    ],
    suggestedQuiz: [
      { question: "What should you do first when studying " + query + "?", options: ["Define its central terms", "Assume every claim is current", "Ignore the course material", "Memorize without understanding"], correctIndex: 0, explanation: "Clear definitions establish the foundation for further study.", difficulty: "Easy", topicTag: query }
    ],
    sources: []
  };
}
function tutorAnswer(messages) {
  const all = (messages || []).map(m => String(m && m.content || "")).join("\n\n");
  const questionMatch = all.match(/Student question:\s*([\s\S]*?)(?:\n\n|$)/i);
  const lastUser = (messages || []).slice().reverse().find(m => m && m.role === "user");
  const question = (questionMatch && questionMatch[1] || lastUser && lastUser.content || "").trim();
  const notesMatch = all.match(/Notes:\s*([\s\S]*?)\nGive clear, encouraging, focused answers\./i);
  const notes = notesMatch && notesMatch[1] || "";
  const queryWords = keywords(question, 12);
  const relevant = splitSentences(notes).map(sentence => {
    const set = new Set(words(sentence).filter(w => !STOP.has(w)));
    return { sentence, score: queryWords.reduce((sum, word) => sum + (set.has(word) ? 1 : 0), 0) };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
  if (relevant.length) {
    return "Based on the supplied lecture notes:\n\n" + relevant.map((item, i) => (i + 1) + ". " + item.sentence).join("\n\n") +
      "\n\nThis answer uses only the notes supplied with the lecture. Check your textbook for extra detail not covered here.";
  }
  if (notes.trim()) return "I could not find a direct answer to that question in the supplied notes. The offline tutor does not invent missing lecture facts. Add the relevant transcript section or ask about one of the listed concepts.";
  return "There is no lecture transcript or note text attached to this question. Add notes or a transcript so the offline tutor can answer from the lesson. It cannot watch or transcribe a video automatically.";
}
export function generateOfflineResponse(messages) {
  const list = Array.isArray(messages) ? messages : [];
  const prompt = list.map(m => String(m && m.content || "")).join("\n\n");
  if (/Create exactly\s+\d+\s+distinct flashcards/i.test(prompt) || /flashcards array must contain exactly/i.test(prompt)) return JSON.stringify(makeStudySet(prompt));
  if (/academic research assistant|research dossier on:/i.test(prompt)) return JSON.stringify(researchBrief(prompt));
  if (/Student question:|You are SANAN EDU HUB's AI tutor/i.test(prompt)) return tutorAnswer(list);
  const last = list.slice().reverse().find(m => m && m.role === "user");
  return "SANAN EDU HUB is running in offline mode. No external AI API key is required. I received your request: \"" +
    truncate(last && last.content || "", 220) +
    "\". Include lecture notes or a transcript for lecture-specific answers. Live web research and automatic video transcription are not available in this mode.";
}
