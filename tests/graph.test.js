import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Database } from "@relate/relate";
import { createGraph, ValidationError } from "../server/graph.js";

let dir, file, g;
const reopen = () => { g.close(); g = createGraph(file); };
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "recallmap-")); file = path.join(dir, "t.rl"); g = createGraph(file); g.seed(); });
afterEach(() => { try { g.close(); } catch {} fs.rmSync(dir, { recursive: true, force: true }); });

const concept = (id) => g.getConcepts(null, 500).find((c) => c.id === id);
const gapIds = (id) => g.findGaps(id).gaps.map((x) => x.id);

describe("seeding and persistence", () => {
  it("seeds two synthetic modules and is idempotent", () => {
    const first = g.counts();
    expect(first.nodes).toBe(27);
    expect(g.listSubjects().map((s) => s.id).sort()).toEqual(["ds", "java"]);
    expect(g.seed().nodesAdded).toBe(0);
    expect(g.counts()).toEqual(first);
  });
  it("includes a cross-module prerequisite (Arrays -> Java Collections)", () => {
    expect(concept("jcoll").prerequisiteIds).toContain("array");
    expect(gapIds("jcoll")).toContain("array");
  });
  it("keeps everything after the store is closed and reopened", () => {
    const before = g.counts();
    reopen();
    expect(g.isEmpty()).toBe(false);
    expect(g.counts()).toEqual(before);
  });
  it("upgrades a legacy store: boolean `mastered` becomes a mastery level", () => {
    const legacy = path.join(dir, "legacy.rl");
    const db = Database.open(legacy);
    const c = db.connect();
    c.query("CREATE (:Concept {id:'old1', name:'Old A', mastered:true}), (:Concept {id:'old2', name:'Old B', mastered:false})");
    c.close(); db.close();
    const lg = createGraph(legacy);
    expect(lg.getConcepts(null).map((x) => [x.id, x.mastery])).toEqual([["old1", "confident"], ["old2", "not_started"]]);
    lg.close();
  });
});

describe("subjects (modules)", () => {
  it("creates, renames and persists a module; rejects duplicates", () => {
    const s = g.createSubject({ name: "Networks", description: "Computer networks" });
    expect(() => g.createSubject({ name: "networks" })).toThrow(/already exists/);
    g.updateSubject(s.id, { name: "Computer Networks" });
    expect(() => g.updateSubject(s.id, { name: "Java OOP" })).toThrow(ValidationError);
    reopen();
    expect(g.listSubjects().find((x) => x.id === s.id).name).toBe("Computer Networks");
  });
  it("filters concepts, overview, questions and graph by module", () => {
    expect(g.getConcepts("java").map((c) => c.id).sort()).toEqual(["jcoll", "jclass", "jenc", "jiface", "jinh", "jpoly"].sort());
    expect(g.getOverview("ds")).toMatchObject({ concepts: 9, questions: 5, notes: 1 });
    expect(g.getOverview().concepts).toBe(15);
    expect(g.listQuestions("java")).toHaveLength(4);
    const graph = g.getGraph("java");
    const arrays = graph.nodes.find((n) => n.id === "array");
    expect(arrays.external).toBe(true);                                   // cross-module neighbour shown
    expect(graph.nodes.find((n) => n.id === "heap")).toBeUndefined();     // unrelated DS concept hidden
    expect(graph.edges).toContainEqual({ source: "array", target: "jcoll", relation: "PREREQUISITE_FOR" });
  });
  it("deletes a module with its contents and edges, leaving other modules intact", () => {
    const removed = g.deleteSubject("java");
    expect(removed).toMatchObject({ concepts: 6, questions: 4 });
    reopen();
    expect(g.listSubjects().map((s) => s.id)).toEqual(["ds"]);
    expect(g.getOverview().concepts).toBe(9);
    expect(g.getOverview().questions).toBe(5);
    expect(concept("array")).toBeTruthy();
    expect(g.deleteSubject("java")).toBeNull();
  });
});

describe("concept CRUD", () => {
  it("requires a module when several exist, then files the concept under it", () => {
    expect(() => g.addConcept({ name: "X", description: "d" })).toThrow(/Choose a module/);
    const c = g.addConcept({ name: "Streams", description: "Java streams", subjectId: "java", prerequisiteIds: ["jcoll", "array"] });
    reopen();
    expect(concept(c.id)).toMatchObject({ subjectId: "java", source: "user" });
    expect(concept(c.id).prerequisiteIds.sort()).toEqual(["array", "jcoll"]);
  });
  it("updates fields, moves module, replaces prerequisites, and persists", () => {
    g.updateConcept("min", { name: "Minimum Heap", level: "Advanced", subjectId: "java", prerequisiteIds: ["array"] });
    reopen();
    expect(concept("min")).toMatchObject({ name: "Minimum Heap", level: "Advanced", subjectId: "java", prerequisiteIds: ["array"] });
    expect(() => g.updateConcept("min", { name: "Arrays" })).toThrow(/already exists/);
    expect(() => g.updateConcept("min", { level: "Wizard" })).toThrow(ValidationError);
    expect(g.updateConcept("nope", { name: "x" })).toBeNull();
  });
  it("deletes a concept and all its edges in one step; questions survive", () => {
    const edges = g.counts().relationships;
    const r = g.deleteConcept("heap");
    expect(r.edgesRemoved).toBeGreaterThan(5);
    reopen();
    expect(concept("heap")).toBeUndefined();
    expect(g.counts().relationships).toBe(edges - r.edgesRemoved);
    expect(g.listQuestions().find((q) => q.id === "q2").conceptIds).toEqual([]);   // question kept, link gone
    expect(gapIds("sort")).toEqual([]);                                            // chain through heap is gone
    expect(g.deleteConcept("heap")).toBeNull();
  });
});

describe("prerequisite loop check", () => {
  it("rejects self, direct and indirect loops and rolls the whole update back", () => {
    expect(g.wouldCreateCycle("recursion", "sort")).toBe(false);   // forward direction is fine
    expect(g.wouldCreateCycle("sort", "recursion")).toBe(true);    // sort already depends on recursion
    expect(g.wouldCreateCycle("tree", "tree")).toBe(true);
    expect(() => g.updateConcept("recursion", { name: "Changed", prerequisiteIds: ["sort"] })).toThrow(/loop/);
    expect(concept("recursion").name).toBe("Recursion");           // nothing was written
    expect(concept("recursion").prerequisiteIds).toEqual([]);
    expect(() => g.updateConcept("tree", { prerequisiteIds: ["tree"] })).toThrow(ValidationError);
  });
  it("catches loops that cross modules", () => {
    expect(() => g.updateConcept("array", { prerequisiteIds: ["jcoll"] })).toThrow(/loop/);
  });
  it("allows swapping a prerequisite in one update", () => {
    g.updateConcept("bintree", { prerequisiteIds: ["recursion"] });
    expect(concept("bintree").prerequisiteIds).toEqual(["recursion"]);
  });
});

describe("mastery levels and module progress", () => {
  it("stores three levels, rejects others, and persists", () => {
    g.setMastery("array", "learning");
    expect(() => g.setMastery("array", "expert")).toThrow(ValidationError);
    expect(g.setMastery("nope", "learning")).toBeNull();
    reopen();
    expect(concept("array").mastery).toBe("learning");
  });
  it("treats 'learning' as still a gap, and 'confident' as cutting the chain", () => {
    g.setMastery("bintree", "learning");
    expect(gapIds("heap")).toContain("bintree");
    g.setMastery("bintree", "confident");
    expect(gapIds("heap")).not.toContain("bintree");
    expect(gapIds("heap")).not.toContain("recursion");    // beyond a confident link
    g.setMastery("array", "confident");
    expect(gapIds("heap")).toEqual([]);
  });
  it("computes module progress (confident = 1, learning = 0.5)", () => {
    for (const id of ["jclass", "jenc"]) g.setMastery(id, "confident");
    g.setMastery("jinh", "learning");
    reopen();
    const java = g.listSubjects().find((s) => s.id === "java");
    expect(java).toMatchObject({ concepts: 6, confident: 2, learning: 1, notStarted: 3, progress: Math.round((2.5 / 6) * 100) });
    expect(g.getOverview("java").progress).toBe(java.progress);
    expect(g.listSubjects().find((s) => s.id === "ds").progress).toBe(0);
  });
});

describe("exam question CRUD", () => {
  it("adds a past-paper question with TESTS links and persists it", () => {
    const x = g.addQuestion({ title: "Explain heapify.", year: "2026", difficulty: "Hard", subjectId: "ds", conceptIds: ["heap", "array"] });
    reopen();
    const saved = g.listQuestions("ds").find((q) => q.id === x.id);
    expect(saved).toMatchObject({ year: "2026", difficulty: "Hard", subjectId: "ds", source: "user" });
    expect(saved.conceptIds.sort()).toEqual(["array", "heap"]);
    expect(g.getConceptDetail("heap").questions.map((q) => q.id)).toContain(x.id);
  });
  it("validates input and rejects duplicates", () => {
    const base = { title: "T", year: "2025", subjectId: "ds", conceptIds: ["heap"] };
    expect(() => g.addQuestion({ ...base, year: "25" })).toThrow(/four-digit/);
    expect(() => g.addQuestion({ ...base, difficulty: "Brutal" })).toThrow(ValidationError);
    expect(() => g.addQuestion({ ...base, conceptIds: [] })).toThrow(/at least 1/);
    expect(() => g.addQuestion({ ...base, conceptIds: ["ghost"] })).toThrow(/Unknown/);
    expect(() => g.addQuestion({ ...base, title: "show how to insert a value into a binary heap.", year: "2024" })).toThrow(/already recorded/);
  });
  it("updates and deletes a question (with edges) and persists", () => {
    g.updateQuestion("q3", { title: "Describe heap-based priority queues.", conceptIds: ["pq", "heap"] });
    reopen();
    expect(g.listQuestions().find((q) => q.id === "q3").conceptIds.sort()).toEqual(["heap", "pq"]);
    const r = g.deleteQuestion("q3");
    expect(r.edgesRemoved).toBe(3);                         // CONTAINS + two TESTS
    reopen();
    expect(g.listQuestions().find((q) => q.id === "q3")).toBeUndefined();
    expect(g.deleteQuestion("q3")).toBeNull();
  });
});

describe("Exam Mapper", () => {
  it("ranks concepts by how often they are tested and flags frequent, unfinished ones", () => {
    const map = g.getExamMap("ds");
    expect(map.concepts[0]).toMatchObject({ id: "heap", frequency: 2, highFrequency: true, atRisk: true, rank: 1 });
    expect(map.concepts[0].years).toEqual(["2024", "2023"]);
    expect(map.totalQuestions).toBe(5);
    g.setMastery("heap", "confident");
    expect(g.getExamMap("ds").concepts[0]).toMatchObject({ id: "heap", highFrequency: true, atRisk: false });
  });
  it("updates when questions are added, and counts unmapped questions", () => {
    g.addQuestion({ title: "New heap question", year: "2026", subjectId: "ds", conceptIds: ["heap"] });
    expect(g.getExamMap("ds").concepts.find((c) => c.id === "heap").frequency).toBe(3);
    g.deleteConcept("min"); g.deleteConcept("max");           // q1 tested only these two
    expect(g.getExamMap("ds").unmappedQuestions).toBe(1);
  });
});

describe("Priority Study Plan", () => {
  it("puts a ready, high-impact concept first and explains why from the graph", () => {
    const plan = g.getStudyPlan("ds");
    expect(plan.items[0]).toMatchObject({ id: "recursion", ready: true, rank: 1 });
    expect(plan.items[0].reason).toMatch(/Tested in 1 past question/);
    expect(plan.items[0].reason).toMatch(/7 concepts/);
    expect(plan.weights.examFrequency).toBe(3);
  });
  it("never lists a concept before an unfinished prerequisite from the same plan", () => {
    const order = g.getStudyPlan("ds", 100).items.map((i) => i.id);
    const pos = (id) => order.indexOf(id);
    for (const [a, b] of [["recursion", "tree"], ["tree", "bintree"], ["bintree", "heap"], ["array", "heap"], ["heap", "sort"]]) expect(pos(a)).toBeLessThan(pos(b));
  });
  it("updates as mastery changes and persists", () => {
    g.setMastery("recursion", "confident");
    reopen();
    const plan = g.getStudyPlan("ds", 100);
    expect(plan.items.find((i) => i.id === "recursion")).toBeUndefined();
    expect(plan.items.find((i) => i.id === "tree").ready).toBe(true);
  });
  it("respects the module filter", () => {
    const names = new Set(g.getStudyPlan("java", 100).items.map((i) => i.subjectName));
    expect([...names]).toEqual(["Java OOP"]);
  });
});

describe("gap detection and learning path (unchanged behaviour)", () => {
  it("finds transitive prerequisites, deepest first, with evidence", () => {
    const r = g.findGaps("heap");
    expect(new Set(r.gaps.map((x) => x.id))).toEqual(new Set(["recursion", "tree", "bintree", "array"]));
    expect(r.gaps[0].id).toBe("recursion");
    expect(r.evidence.query).toContain("PREREQUISITE_FOR");
    expect(g.findGaps("x' OR 1=1 //")).toBeNull();
  });
  it("orders the learning path so prerequisites come first", () => {
    const { ids } = g.findLearningPath("sort");
    expect(ids.indexOf("recursion")).toBeLessThan(ids.indexOf("tree"));
    expect(ids.at(-1)).toBe("sort");
  });
  it("assistant picks the best-matching concept", () => {
    const a = g.askGraph("What should I learn before heap trees?");
    expect(a.evidence.concept).toBe("Heap Trees");
    expect(a.answer).toContain("Recursion");
  });
});
