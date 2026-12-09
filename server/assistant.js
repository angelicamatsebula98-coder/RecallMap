// RecallMap study coach.
//
// Deterministic and graph-grounded: keyword intent recognition plus parameterised
// Relate queries through the existing graph API. No external LLM and no API key,
// so answers work offline and stay inside data/recallmap.rl.
//
// The React app only calls POST /api/assistant; it never imports this file.

const MAX_MESSAGE = 500;
const STORE = "data/recallmap.rl";

const STOP = new Set(`
a an and are as at be been before but by can could did do does for from had has have how i if in into is it its
me my of on or our should so than that the their them then there these they this to too was we were what when where
which who why will with you your about after again all also any because been being between both each few from get
give help just know learn like make many more most much need new no not now one only other out over same see some
still such take tell than them then thing think time try two use very want way well what when where which while who
why work would
`.trim().split(/\s+/));

const normalise = (value) => String(value ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const tokenise = (value) => normalise(value).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w));
const stem = (word) => (word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word);
const pct = (n) => `${Math.round(n * 100)}%`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const listNames = (list, max = 4) => list.slice(0, max).map((x) => x.name).join(", ");

function masteryWeight(level) {
  return level === "confident" ? 1 : level === "learning" ? 0.5 : 0;
}

function band(score) {
  if (score >= 80) return "exam-ready";
  if (score >= 60) return "on track";
  if (score >= 35) return "needs work";
  return "early days";
}

export function createAssistant(graph) {
  const subjects = () => graph.listSubjects();
  const storePath = graph.storePath;

  function scopeLabel(scope) {
    return scope ? ` in ${scope.name}` : " across all modules";
  }

  function resolveScope(subjectId, message) {
    const all = subjects();
    const text = normalise(message);
    const named = [...all]
      .sort((a, b) => b.name.length - a.name.length)
      .find((s) => text.includes(normalise(s.name)));
    if (named) return named;
    return all.find((s) => s.id === subjectId) || null;
  }

  function frequencies() {
    return new Map(graph.getExamMap(null).concepts.map((c) => [c.id, c.frequency]));
  }

  /** Longest / strongest concept-name match, with a small preference for the current module and exam frequency. */
  function pickFocus(message, subjectId, conceptId, freq) {
    const text = normalise(message);
    const messageWords = new Set(tokenise(message).map(stem));
    const all = graph.getConcepts(null, 500);
    let best = null;

    for (const concept of all) {
      const name = normalise(concept.name);
      const nameWords = [...new Set(tokenise(concept.name).map(stem))];
      const matches = nameWords.filter((w) => messageWords.has(w)).length;
      let score = 0;
      if (text.includes(name)) score = 1000 + name.length;
      else if (matches && (nameWords.length === 1 || matches / nameWords.length >= 0.5)) {
        score = matches * 20 + (matches === nameWords.length ? 8 : 0) + (freq.get(concept.id) || 0) * 0.5;
      }
      if (!score) continue;
      if (subjectId && concept.subjectId === subjectId) score += 5;
      if (!best || score > best.score) best = { concept, score };
    }

    // "What about this / it?" uses the concept currently open in the app.
    if (conceptId && /\b(this|it|its|that|these|those)\b/.test(text)) {
      const context = all.find((c) => c.id === conceptId);
      if (context) {
        const score = 900 + (freq.get(context.id) || 0);
        if (!best || score > best.score) best = { concept: context, score };
      }
    }
    return best?.concept || null;
  }

  function detectIntent(message, focus) {
    const t = normalise(message);
    const has = (re) => re.test(t);

    if (has(/\b(help|what can you do|what do you do|commands|how do you work)\b/)) return "help";
    if (has(/\b(add|create|new|another|rename|delete)\b/) && has(/\b(module|subject)\b/)) return "module_help";
    if (has(/\b(import|csv|json|spreadsheet)\b/)) return "import_help";
    if (has(/\b(how far|progress|ready|prepared|prepare|pass|exam[- ]ready|am i (going to )?(pass|ready)|will i pass)\b/)) return "readiness";
    if (has(/\b(strength|strengths|strong|good at|best at|mastered|confident)\b/)) return "strengths";
    if (has(/\b(weak|weakness|weaknesses|struggle|bad at|gap|gaps|missing|forgot|behind|difficult)\b/)) return "weaknesses";

    const asksExplain = focus && has(/\b(explain|what is|what are|tell me about|describe|define)\b/);
    if (asksExplain && !has(/\b(before|prereq|need|require)\b/)) return "explain";
    if (focus && has(/\b(before|prerequisite|prerequisites|prereq|need to learn|learn first|require)\b/)) return "prerequisites";
    if (has(/\b(what should i study|study next|study plan|where do i start|revise|priority|focus on)\b/)) return "plan";
    if (has(/\b(exam|exams|test|tests|tested|frequent|often|past paper|past papers|important|likely|appears)\b/)) return "exams";
    if (has(/\b(module|modules|subject|subjects)\b/)) return "module_help";
    if (has(/\b(overview|summary|summarise|summarize|how many|stats|statistics|show me the graph)\b/)) return "overview";
    if (focus) return "explain";
    if (has(/^(hi|hello|hey|good (morning|afternoon|evening))\b/)) return "greeting";
    return "fallback";
  }

  /** Everything the readiness, strengths, weaknesses and overview answers need. */
  function buildReport(scope) {
    const subject = scope?.id || null;
    const overview = graph.getOverview(subject);
    const all = graph.getConcepts(null, 500);
    const concepts = subject ? all.filter((c) => c.subjectId === subject) : all;
    const map = graph.getExamMap(subject);
    const plan = graph.getStudyPlan(subject, 10);
    const byId = new Map(all.map((c) => [c.id, c]));
    const prereqIds = new Map(concepts.map((c) => [c.id, c.prerequisiteIds || []]));
    const masteryOf = (id) => byId.get(id)?.mastery || "not_started";

    const children = new Map();
    for (const concept of all) {
      for (const parent of concept.prerequisiteIds || []) {
        if (!children.has(parent)) children.set(parent, []);
        children.get(parent).push(concept.id);
      }
    }
    const unfinishedDependents = (id) => {
      const seen = new Set();
      const stack = [...(children.get(id) || [])];
      while (stack.length) {
        const next = stack.pop();
        if (seen.has(next)) continue;
        seen.add(next);
        for (const child of children.get(next) || []) stack.push(child);
      }
      return [...seen].filter((childId) => masteryOf(childId) !== "confident").length;
    };

    const tested = map.concepts.filter((c) => c.frequency > 0);
    const examCoverage = tested.length
      ? tested.reduce((sum, c) => sum + masteryWeight(c.mastery), 0) / tested.length
      : null;

    let links = 0, open = 0;
    for (const concept of tested) {
      for (const prerequisiteId of prereqIds.get(concept.id) || []) {
        links += 1;
        if (masteryOf(prerequisiteId) !== "confident") open += 1;
      }
    }
    const foundation = links ? 1 - open / links : 1;
    const progress = overview.progress / 100;
    const coverage = examCoverage ?? progress;
    const score = overview.concepts ? Math.round(100 * (0.55 * coverage + 0.30 * progress + 0.15 * foundation)) : 0;

    const strengths = map.concepts
      .filter((c) => c.mastery === "confident")
      .sort((a, b) => b.frequency - a.frequency || a.name.localeCompare(b.name));

    const weaknesses = map.concepts
      .filter((c) => c.mastery !== "confident")
      .map((c) => {
        const openPrereqs = (prereqIds.get(c.id) || []).filter((id) => masteryOf(id) !== "confident");
        const dependents = unfinishedDependents(c.id);
        const priority = c.frequency * 3 + dependents * 2 + openPrereqs.length * 2 + (c.mastery === "learning" ? 1 : 0);
        return {
          ...c,
          openPrereqs: openPrereqs.map((id) => byId.get(id)?.name || id),
          dependents,
          priority
        };
      })
      .sort((a, b) => b.priority - a.priority || b.frequency - a.frequency || a.name.localeCompare(b.name));

    return {
      subject: scope, overview, concepts, map, plan, tested, examCoverage, foundation, score,
      strengths, weaknesses, risk: map.concepts.filter((c) => c.atRisk), links, open, progress
    };
  }

  function reply(intent, answer, { chips = [], focus = null, scope = null, extra = {} } = {}) {
    const counts = graph.counts();
    return {
      answer,
      intent,
      subject: scope ? { id: scope.id, name: scope.name } : null,
      chips: chips.filter(Boolean),
      evidence: {
        engine: "Relate (embedded)",
        store: STORE,
        nodes: counts.nodes,
        relationships: counts.relationships,
        focus: focus?.name || null
      },
      ...extra
    };
  }

  function readinessAnswer(scope) {
    const r = buildReport(scope);
    const where = scopeLabel(scope);
    if (!r.overview.concepts) {
      return reply("readiness", `There are no concepts${where} yet. Create a module and add concepts, or import a CSV/JSON file, then ask me again.`, {
        scope,
        chips: [
          { label: "How do I add a module?", message: "How do I add another module?" },
          { label: "How does import work?", message: "How do I import concepts?" }
        ]
      });
    }

    const lines = [];
    lines.push(`You're ${r.score}% ready${where}. I'd call that ${band(r.score)}.`);
    lines.push(`${plural(r.overview.concepts, "concept")} · ${plural(r.overview.questions, "past question")} · ${r.overview.progress}% overall mastery (${r.overview.confident} confident, ${r.overview.learning} learning, ${r.overview.notStarted} not started).`);

    if (r.examCoverage === null) {
      lines.push("No past-paper questions are linked yet, so this score uses overall mastery only. Add questions under Exam mapper or Import to make it sharper.");
    } else {
      lines.push(`Exam coverage is ${pct(r.examCoverage)}: ${r.tested.length} concept${r.tested.length === 1 ? "" : "s"} appear in past papers, and "learning" counts half.`);
    }
    if (r.links) {
      lines.push(`Foundation health is ${pct(r.foundation)}: ${r.open} of ${r.links} prerequisite link${r.links === 1 ? "" : "s"} into exam-tested concepts ${r.open === 1 ? "is" : "are"} still open.`);
    }
    if (r.risk.length) {
      lines.push(`High-frequency but not confident: ${r.risk.slice(0, 5).map((c) => `${c.name} (${plural(c.frequency, "question")})`).join(", ")}.`);
    }
    if (r.strengths.length) {
      lines.push(`Strengths: ${r.strengths.slice(0, 4).map((c) => `${c.name}${c.frequency ? ` (tested ${c.frequency}×)` : ""}`).join(", ")}.`);
    } else {
      lines.push("No strengths recorded yet: mark a concept Confident after you revise it, then ask me again.");
    }
    if (r.weaknesses.length) {
      lines.push(`Biggest blockers:\n${r.weaknesses.slice(0, 3).map((c, i) => {
        const bits = [];
        if (c.frequency) bits.push(`tested ${c.frequency}×`);
        if (c.openPrereqs.length) bits.push(`open prerequisites: ${c.openPrereqs.slice(0, 3).join(", ")}`);
        if (c.dependents) bits.push(`${plural(c.dependents, "concept")} build${c.dependents === 1 ? "s" : ""} on it`);
        return `${i + 1}. ${c.name}${bits.length ? ` — ${bits.join("; ")}` : ""}.`;
      }).join("\n")}`);
    }
    if (r.plan.items.length) {
      lines.push(`Study next: ${r.plan.items.slice(0, 3).map((i) => i.name).join(" → ")}.`);
    }

    const chips = [
      ...r.plan.items.slice(0, 2).map((i) => ({ label: i.name, conceptId: i.id })),
      { label: "Show my weak spots", message: "What are my weak spots?" },
      { label: "Full study plan", message: "What should I study next?" }
    ];
    return reply("readiness", lines.join("\n\n"), { chips, scope });
  }

  function strengthsAnswer(scope) {
    const r = buildReport(scope);
    const where = scopeLabel(scope);
    if (!r.overview.concepts) {
      return reply("strengths", `There are no concepts${where} yet, so there is nothing to be strong at. Add or import concepts first.`, { scope });
    }
    const lines = [];
    if (r.strengths.length) {
      lines.push(`Your strengths${where}:`);
      lines.push(r.strengths.slice(0, 6).map((c, i) => `${i + 1}. ${c.name} — confident${c.frequency ? `, tested in ${plural(c.frequency, "past question")}${c.years.length ? ` (${c.years.join(", ")})` : ""}` : ", not tested yet"}.`).join("\n"));
      lines.push(`That is ${r.strengths.length} of ${r.overview.concepts} concepts marked confident. Exam-tested strengths are the ones to protect.`);
    } else {
      const nearly = r.map.concepts.filter((c) => c.mastery === "learning").sort((a, b) => b.frequency - a.frequency);
      lines.push(`Nothing is marked confident${where} yet, so I can't call out a strength.`);
      lines.push(nearly.length
        ? `Closest to strength: ${listNames(nearly, 4)}. Finish one and mark it Confident.`
        : `Start with the high-frequency concepts: ${listNames([...r.map.concepts].sort((a, b) => b.frequency - a.frequency), 4) || "add some concepts first"}.`);
    }
    if (r.risk.length) {
      lines.push(`The bigger opportunity is the other side: ${listNames(r.risk, 4)} ${r.risk.length === 1 ? "is" : "are"} high-frequency but not confident.`);
    }
    return reply("strengths", lines.join("\n\n"), {
      scope,
      chips: [...r.strengths.slice(0, 2).map((c) => ({ label: c.name, conceptId: c.id })), { label: "Show my weak spots", message: "What are my weak spots?" }]
    });
  }

  function weaknessesAnswer(scope) {
    const r = buildReport(scope);
    const where = scopeLabel(scope);
    if (!r.overview.concepts) {
      return reply("weaknesses", `There are no concepts${where} yet, so there are no gaps to report.`, { scope });
    }
    if (!r.weaknesses.length) {
      return reply("weaknesses", `No weak spots${where}: every concept is marked confident. Keep them warm by revisiting exam questions in Exam mapper.`, { scope });
    }
    const lines = [
      `Your weak spots${where}, in the order I would fix them:`,
      r.weaknesses.slice(0, 6).map((c, i) => {
        const bits = [];
        if (c.frequency) bits.push(`tested ${c.frequency}×`);
        if (c.openPrereqs.length) bits.push(`open prerequisites: ${c.openPrereqs.slice(0, 3).join(", ")}`);
        if (c.dependents) bits.push(`${plural(c.dependents, "concept")} you haven't mastered build${c.dependents === 1 ? "s" : ""} on it`);
        if (c.mastery === "learning") bits.push("already learning");
        return `${i + 1}. ${c.name} — ${bits.join("; ") || "not started"}.`;
      }).join("\n")
    ];
    if (r.risk.length) {
      lines.push(`Exam warning: ${listNames(r.risk, 4)} ${r.risk.length === 1 ? "is" : "are"} high-frequency and not confident.`);
    }
    lines.push(`Fix foundations before dependents: ${r.plan.items.slice(0, 3).map((i) => i.name).join(" → ") || "mark a concept confident to refresh the plan"}.`);
    return reply("weaknesses", lines.join("\n\n"), {
      scope,
      chips: [...r.weaknesses.slice(0, 3).map((c) => ({ label: c.name, conceptId: c.id })), { label: "Study plan", message: "What should I study next?" }]
    });
  }

  function planAnswer(scope) {
    const plan = graph.getStudyPlan(scope?.id || null, 8);
    if (!plan.items.length) {
      return reply("plan", `Nothing left to study${scopeLabel(scope)}: every concept is confident. Re-check the Exam mapper for past questions you still want to rehearse.`, { scope });
    }
    const lines = [
      `Study this next${scopeLabel(scope)}:`,
      plan.items.map((i) => `${i.rank}. ${i.name} — ${i.reason}`).join("\n"),
      `Ordering rule: a concept never appears before its unfinished prerequisites. Score = ${plan.weights.examFrequency}× exam frequency + ${plan.weights.dependents}× unfinished dependents + ${plan.weights.readyNow} when ready now + ${plan.weights.alreadyLearning} when already learning.`
    ];
    return reply("plan", lines.join("\n\n"), {
      scope,
      chips: [...plan.items.slice(0, 3).map((i) => ({ label: i.name, conceptId: i.id })), { label: "Am I ready?", message: "Am I ready for the exam?" }]
    });
  }

  function examsAnswer(scope) {
    const map = graph.getExamMap(scope?.id || null);
    if (!map.totalQuestions) {
      return reply("exams", `No past-paper questions are linked${scopeLabel(scope)} yet. Add them in Exam mapper, or import a CSV/JSON file with title, year, difficulty and the concepts each question tests.`, {
        scope,
        chips: [{ label: "How does import work?", message: "How do I import exam questions?" }, { label: "How do I add a module?", message: "How do I add another module?" }]
      });
    }
    const tested = map.concepts.filter((c) => c.frequency > 0);
    const lines = [
      `What past papers test${scopeLabel(scope)} (${map.totalQuestions} question${map.totalQuestions === 1 ? "" : "s"}):`,
      tested.slice(0, 8).map((c) => `${c.rank}. ${c.name} — ${plural(c.frequency, "question")}${c.years.length ? ` (${c.years.join(", ")})` : ""} · ${c.mastery.replace("_", " ")}${c.atRisk ? " ⚠ high frequency, not confident" : ""}.`).join("\n")
    ];
    if (map.unmappedQuestions) lines.push(`${map.unmappedQuestions} question${map.unmappedQuestions === 1 ? "" : "s"} test no concept yet, so they cannot appear in this ranking.`);
    if (map.concepts.some((c) => c.atRisk)) {
      lines.push(`Revise these first: ${map.concepts.filter((c) => c.atRisk).slice(0, 5).map((c) => c.name).join(", ")}.`);
    }
    return reply("exams", lines.join("\n\n"), {
      scope,
      chips: [...map.concepts.filter((c) => c.atRisk).slice(0, 3).map((c) => ({ label: c.name, conceptId: c.id })), { label: "Am I ready?", message: "Am I ready for the exam?" }]
    });
  }

  function prerequisitesAnswer(focus, scope) {
    const gaps = graph.findGaps(focus.id);
    if (!gaps) return fallbackAnswer("I couldn't find that concept in the graph.");
    const where = focus.subjectName ? ` in ${focus.subjectName}` : "";
    const lines = [];
    if (!gaps.gaps.length) {
      lines.push(`${focus.name}${where} has no unfinished prerequisites. You can study it now.`);
    } else {
      lines.push(`${focus.name}${where} has ${plural(gaps.gaps.length, "unfinished prerequisite")}. Study in this order: ${gaps.studyOrder.join(" → ")}.`);
      lines.push(gaps.gaps.map((g, i) => `${i + 1}. ${g.name} — ${g.depth} step${g.depth === 1 ? "" : "s"} away (${g.via.join(" → ")}), currently ${g.mastery.replace("_", " ")}.`).join("\n"));
    }
    if (gaps.questionsAtRisk.length) {
      lines.push(`Past questions that depend on this chain (${gaps.questionsAtRisk.length}):\n${gaps.questionsAtRisk.slice(0, 5).map((q) => `• ${q.title} (${q.year}, ${q.difficulty})`).join("\n")}`);
    }
    return reply("prerequisites", lines.join("\n\n"), {
      scope,
      focus,
      chips: [...gaps.gaps.slice(0, 3).map((g) => ({ label: g.name, conceptId: g.id })), { label: "Why does readiness look like this?", message: "Am I ready for the exam?" }]
    });
  }

  function explainAnswer(focus, scope) {
    const detail = graph.getConceptDetail(focus.id);
    const gaps = graph.findGaps(focus.id);
    if (!detail || !gaps) return fallbackAnswer(`I couldn't load ${focus.name} from the graph.`);
    const lines = [
      `${focus.name}${focus.subjectName ? ` · ${focus.subjectName}` : ""} · ${focus.level}`,
      focus.description || "No description has been added yet.",
      `Your mastery: ${focus.mastery.replace("_", " ")}.`
    ];
    if (gaps.gaps.length) {
      lines.push(`Missing prerequisites (${gaps.gaps.length}): ${gaps.gaps.map((g) => `${g.name} (${g.depth} step${g.depth === 1 ? "" : "s"} away)`).join(", ")}.`);
      lines.push(`Study order: ${gaps.studyOrder.join(" → ")}.`);
    } else {
      lines.push("No unfinished prerequisites: the graph says you can start this now.");
    }
    if (detail.questions.length) {
      lines.push(`Past-paper questions (${detail.questions.length}):\n${detail.questions.slice(0, 4).map((q) => `• ${q.title} (${q.year}, ${q.difficulty})`).join("\n")}`);
    } else {
      lines.push("No past-paper questions test this concept yet.");
    }
    const related = detail.related.filter((r) => r.type === "Concept").slice(0, 5);
    if (related.length) {
      lines.push(`Connected concepts: ${related.map((r) => `${r.name} (${r.relationship.toLowerCase().replaceAll("_", " ")})`).join(", ")}.`);
    }
    return reply("explain", lines.join("\n\n"), {
      scope,
      focus,
      chips: [...gaps.gaps.slice(0, 3).map((g) => ({ label: g.name, conceptId: g.id })), { label: "What should I study next?", message: "What should I study next?" }]
    });
  }

  function modulesAnswer(scope) {
    const all = subjects();
    const lines = [];
    if (!all.length) {
      lines.push("There are no modules yet. Click New module in the top bar, name it (for example \"Networks\"), then add concepts or import a CSV/JSON file into it.");
    } else {
      lines.push("Your modules:");
      lines.push(all.map((s) => `• ${s.name} — ${plural(s.concepts, "concept")}, ${plural(s.questions, "past question")}, ${s.progress}% done`).join("\n"));
      lines.push("To add another: click New module in the top bar (or Manage → New module), give it a name, then add its concepts or import a CSV/JSON file. Choose the module in the Import screen.");
      lines.push("Use the module filter in the top bar. It scopes the knowledge graph, dashboard, exam mapper, study plan, Manage and Import to that module. Prerequisites can still point across modules.");
    }
    return reply("module_help", lines.join("\n\n"), {
      scope,
      chips: [{ label: "How does import work?", message: "How do I import concepts?" }, { label: "What should I study next?", message: "What should I study next?" }]
    });
  }

  function importAnswer(scope) {
    const all = subjects();
    const target = scope?.name || all[0]?.name || "your module";
    const lines = [
      "Import in five steps:",
      `1. Open Import and choose the target module (${target}).`,
      "2. Choose JSON or CSV, then paste/upload your file or click Load example.",
      "3. Add a source label so every imported node keeps its provenance.",
      "4. Click Preview import. Nothing is written yet: it validates rows, checks duplicates and looped prerequisites, and rolls back.",
      "5. Click Confirm and import. The write is one Relate transaction, then the store is checkpointed.",
      "JSON: { \"concepts\": [{ \"name\", \"description\", \"level\", \"prerequisites\": [\"Name\"] }], \"questions\": [{ \"title\", \"year\", \"difficulty\", \"tests\": [\"Concept name\"] }] }.",
      "CSV: header name,description,level,prerequisites for concepts, or title,year,difficulty,tests for questions. Separate several names with ;.",
      "Prerequisites and tested concepts are matched by name, so you can link to concepts in another module. Duplicates are skipped and reported."
    ];
    return reply("import_help", lines.join("\n\n"), {
      scope,
      chips: [{ label: "Add a module first", message: "How do I add another module?" }, { label: "Exam mapper", message: "Which concepts appear most in past papers?" }]
    });
  }

  function overviewAnswer(scope) {
    const r = buildReport(scope);
    if (!r.overview.concepts) return readinessAnswer(scope);
    const lines = [
      `Graph overview${scopeLabel(scope)}:`,
      `• ${plural(r.overview.concepts, "concept")} and ${plural(r.overview.questions, "past question")} across ${plural(subjects().length, "module")}.`,
      `• Overall mastery: ${r.overview.progress}% (${r.overview.confident} confident, ${r.overview.learning} learning, ${r.overview.notStarted} not started).`,
      `• Readiness: ${r.score}% (${band(r.score)}).`,
      `• High-frequency concepts not yet confident: ${r.risk.length ? listNames(r.risk, 5) : "none"}.`,
      `• Next up: ${r.plan.items.slice(0, 3).map((i) => i.name).join(" → ") || "nothing left"}.`
    ];
    return reply("overview", lines.join("\n\n"), {
      scope,
      chips: [{ label: "Am I ready?", message: "Am I ready for the exam?" }, { label: "My strengths", message: "What are my strengths?" }, { label: "Study plan", message: "What should I study next?" }]
    });
  }

  function helpAnswer(scope) {
    return reply("help", [
      "I'm the local RecallMap study coach. I read your Relate graph (data/recallmap.rl) and answer with graph evidence. There is no external AI service, so nothing leaves this machine.",
      "Ask me things like:",
      "• \"Am I ready for the exam?\" — readiness score, exam coverage and the blockers.",
      "• \"What are my strengths?\" / \"What are my weak spots?\" — mastery plus exam frequency.",
      "• \"What should I study next?\" — your prerequisite-safe priority plan.",
      "• \"Explain heap trees\" or \"What do I need before heap trees?\" — concept detail, gaps and path.",
      "• \"Which concepts appear most in past papers?\" — Exam Mapper ranking.",
      "• \"How do I add another module?\" — modules, import and scoping.",
      `Right now we're looking at ${scope ? scope.name : "all modules"}. Use the module filter in the top bar to scope every answer.`
    ].join("\n\n"), {
      scope,
      chips: [{ label: "Am I ready?", message: "Am I ready for the exam?" }, { label: "What are my strengths?", message: "What are my strengths?" }, { label: "What should I study next?", message: "What should I study next?" }]
    });
  }

  function greetingAnswer(scope) {
    return reply("greeting", `Hi — I'm your graph-grounded study coach. I can see ${scope ? scope.name : "all your modules"} in Relate. Ask me if you're ready, what your strengths and weak spots are, or what to study next.`, {
      scope,
      chips: [{ label: "Am I ready?", message: "Am I ready for the exam?" }, { label: "My strengths", message: "What are my strengths?" }, { label: "What should I study next?", message: "What should I study next?" }]
    });
  }

  function fallbackAnswer(message) {
    return reply("fallback", [
      message,
      "I can assess exam readiness, list strengths and weak spots, build a study plan, explain a concept, show its missing prerequisites, rank past-paper frequency, or explain modules/import.",
      "Try: \"Am I ready for the exam?\", \"Explain heap trees\", \"What are my weak spots?\" or \"How do I add another module?\"."
    ].join("\n\n"), {
      chips: [{ label: "Am I ready?", message: "Am I ready for the exam?" }, { label: "Explain heap trees", message: "Explain heap trees" }, { label: "How do I add a module?", message: "How do I add another module?" }]
    });
  }

  function answer({ message, subjectId = null, conceptId = null } = {}) {
    const text = String(message ?? "").trim().slice(0, MAX_MESSAGE);
    if (!text) return fallbackAnswer("Ask me a question about your study graph.");
    const scope = resolveScope(subjectId, text);
    const focus = pickFocus(text, scope?.id, conceptId, frequencies());
    switch (detectIntent(text, focus)) {
      case "readiness": return readinessAnswer(scope);
      case "strengths": return strengthsAnswer(scope);
      case "weaknesses": return weaknessesAnswer(scope);
      case "plan": return planAnswer(scope);
      case "exams": return examsAnswer(scope);
      case "prerequisites": return prerequisitesAnswer(focus, scope);
      case "explain": return explainAnswer(focus, scope);
      case "module_help": return modulesAnswer(scope);
      case "import_help": return importAnswer(scope);
      case "overview": return overviewAnswer(scope);
      case "help": return helpAnswer(scope);
      case "greeting": return greetingAnswer(scope);
      default: return fallbackAnswer("I couldn't match that to a concept or a question type in this graph.");
    }
  }

  return { answer, storePath };
}
