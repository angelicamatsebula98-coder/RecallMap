import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createGraph } from "../server/graph.js";
import { createAssistant } from "../server/assistant.js";

let dir, file, graph, assistant;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "recallmap-coach-"));
  file = path.join(dir, "t.rl");
  graph = createGraph(file);
  graph.seed();
  assistant = createAssistant(graph);
});
afterEach(() => {
  try { graph.close(); } catch { /* already closed */ }
  fs.rmSync(dir, { recursive: true, force: true });
});

const ask = (message, extra = {}) => assistant.answer({ message, ...extra });

describe("Graph study coach: intent recognition", () => {
  it("assesses readiness with graph evidence", () => {
    const r = ask("Am I ready for the exam?");
    expect(r.intent).toBe("readiness");
    expect(r.answer).toMatch(/ready across all modules/i);
    expect(r.answer).toContain("Exam coverage");
    expect(r.evidence).toMatchObject({ store: "data/recallmap.rl", engine: "Relate (embedded)" });
    expect(r.evidence.nodes).toBe(27);
    expect(r.chips.length).toBeGreaterThan(0);
  });

  it("recognises a module named in the question and scopes the answer", () => {
    const r = ask("Am I ready for the Java OOP exam?");
    expect(r.intent).toBe("readiness");
    expect(r.subject).toEqual({ id: "java", name: "Java OOP" });
    expect(r.answer).toContain("Java OOP");
    expect(r.answer).not.toContain("Data Structures");
  });

  it("reports strengths from confident concepts after a mastery change", () => {
    graph.setMastery("array", "confident");
    const r = ask("What are my strengths?", { subjectId: "ds" });
    expect(r.intent).toBe("strengths");
    expect(r.answer).toContain("Arrays");
    expect(r.answer).toContain("confident");
  });

  it("reports weak spots with prerequisite and exam reasons", () => {
    graph.setMastery("array", "confident");
    const r = ask("What are my weak spots?", { subjectId: "ds" });
    expect(r.intent).toBe("weaknesses");
    expect(r.answer).toContain("Heap Trees");
    expect(r.answer).toContain("open prerequisites");
  });

  it("returns a prerequisite-safe study plan", () => {
    const r = ask("What should I study next?", { subjectId: "ds" });
    expect(r.intent).toBe("plan");
    expect(r.answer).toContain("Study this next in Data Structures");
    expect(r.answer).toContain("Recursion");
    expect(r.answer).toContain("1.");
    expect(r.answer).toContain("Ordering rule");
  });

  it("ranks exam frequency and flags high-frequency concepts", () => {
    const r = ask("Which concepts appear most in past papers?", { subjectId: "ds" });
    expect(r.intent).toBe("exams");
    expect(r.answer).toContain("Heap Trees");
    expect(r.answer).toMatch(/2 questions/);
    expect(r.answer).toContain("high frequency, not confident");
  });

  it("explains a named concept with gaps, path and questions", () => {
    const r = ask("Explain heap trees", { subjectId: "ds" });
    expect(r.intent).toBe("explain");
    expect(r.evidence.focus).toBe("Heap Trees");
    expect(r.answer).toContain("heap-order property");
    expect(r.answer).toContain("Missing prerequisites");
    expect(r.answer).toContain("Study order");
  });

  it("answers prerequisite questions with the traversal order", () => {
    const r = ask("What do I need before heap trees?", { subjectId: "ds" });
    expect(r.intent).toBe("prerequisites");
    expect(r.answer).toContain("Study in this order");
    expect(r.answer).toContain("Recursion → Tree Structures");
    expect(r.chips.some((c) => c.label === "Arrays")).toBe(true);
  });

  it("uses the currently selected concept for a pronoun follow-up", () => {
    const r = ask("What about this?", { subjectId: "ds", conceptId: "heap" });
    expect(r.intent).toBe("explain");
    expect(r.evidence.focus).toBe("Heap Trees");
    expect(r.answer).toContain("heap-order property");
  });

  it("explains modules, scoping and how to add another module", () => {
    const r = ask("How do I add another module?");
    expect(r.intent).toBe("module_help");
    expect(r.answer).toContain("New module");
    expect(r.answer).toContain("module filter");
    expect(r.answer).toContain("Data Structures");
    expect(r.answer).toContain("Java OOP");
  });

  it("explains the CSV/JSON import flow", () => {
    const r = ask("How do I import a CSV?");
    expect(r.intent).toBe("import_help");
    expect(r.answer).toContain("Preview import");
    expect(r.answer).toContain("Confirm and import");
    expect(r.answer).toContain("target module");
  });

  it("returns an overview and help text", () => {
    expect(ask("Show me the graph").intent).toBe("overview");
    expect(ask("What can you do?").intent).toBe("help");
    expect(ask("hello").intent).toBe("greeting");
  });

  it("falls back honestly for an unknown question", () => {
    const r = ask("What is the airspeed velocity of an unladen swallow?");
    expect(r.intent).toBe("fallback");
    expect(r.answer).toContain("I couldn't match that");
    expect(r.answer).toContain("Am I ready");
  });

  it("scopes weak spots to the selected module", () => {
    const r = ask("What are my weak spots?", { subjectId: "java" });
    expect(r.subject.id).toBe("java");
    expect(r.answer).toContain("Java OOP");
    expect(r.answer).not.toContain("Heap Trees");
  });
});

describe("Graph study coach: persistence after reopening the store", () => {
  it("keeps a new module, its concepts and mastery across a reopen", () => {
    const module = graph.createSubject({ name: "Networks", description: "Computer networking" });
    const concept = graph.addConcept({ name: "OSI Model", description: "Seven layers of networking.", level: "Beginner", subjectId: module.id });
    graph.setMastery(concept.id, "confident");
    graph.close();

    graph = createGraph(file);
    assistant = createAssistant(graph);
    const r = ask("What are my strengths in Networks?");
    expect(r.subject).toEqual({ id: module.id, name: "Networks" });
    expect(r.intent).toBe("strengths");
    expect(r.answer).toContain("OSI Model");
    expect(r.answer).toContain("confident");
  });
});
