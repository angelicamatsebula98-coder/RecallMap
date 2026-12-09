import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createGraph, ValidationError } from "../server/graph.js";
import { parseCsv, parseRecords } from "../server/importer.js";

let dir, file, g;
const reopen = () => { g.close(); g = createGraph(file); };
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "recallmap-imp-")); file = path.join(dir, "t.rl"); g = createGraph(file); g.seed(); });
afterEach(() => { try { g.close(); } catch {} fs.rmSync(dir, { recursive: true, force: true }); });

const names = () => g.getConcepts(null, 500).map((c) => c.name);

describe("CSV parser", () => {
  it("handles quotes, commas, escaped quotes and newlines in fields", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\n"line1\nline2",z\n')).toEqual([["a", "b"], ["x, y", 'say "hi"'], ["line1\nline2", "z"]]);
  });
  it("skips blank lines and rejects an unclosed quote", () => {
    expect(parseCsv("a\n\n b \n")).toHaveLength(2);
    expect(() => parseCsv('a\n"oops')).toThrow(ValidationError);
  });
  it("validates structure before touching the database", () => {
    expect(() => parseRecords({ format: "csv", kind: "concepts", content: "description\nfoo" })).toThrow(/missing required column/);
    expect(() => parseRecords({ format: "json", content: "{nope" })).toThrow(/Invalid JSON/);
    expect(() => parseRecords({ format: "xml", content: "x" })).toThrow(ValidationError);
    expect(() => parseRecords({ format: "json", content: "[]" })).toThrow(ValidationError);
  });
});

const JSON_FILE = JSON.stringify({
  concepts: [
    { name: "Variables", description: "Named storage.", level: "Beginner" },
    { name: "Loops", description: "Repeat work.", level: "Beginner", prerequisites: ["Variables"] },
    { name: "Streams", description: "Pipelines.", level: "Intermediate", prerequisites: ["Loops", "Java Collections"] },   // existing + new
    { name: "Arrays", description: "duplicate of seed" },
    { name: "loops", description: "duplicate inside the file" },
    { name: "Bad", description: "x", level: "Wizard" },
    { name: "Orphan", description: "x", prerequisites: ["Ghost"] }
  ],
  questions: [
    { title: "Write a loop that sums 1..10.", year: 2026, difficulty: "Easy", tests: ["Loops", "Variables"] },
    { title: "Explain Streams.", year: "2026", tests: ["Streams"] },
    { title: "Bad year", year: "26", tests: ["Loops"] },
    { title: "Unknown concept", year: "2026", tests: ["Nothing"] },
    { title: "No tests", year: "2026", tests: [] }
  ]
});
const args = (extra = {}) => ({ format: "json", content: JSON_FILE, subjectId: "java", source: "week3.json", ...extra });

describe("JSON import", () => {
  it("preview reports everything but writes nothing", () => {
    const before = g.counts();
    const r = g.importRecords(args({ dryRun: true }));
    expect(r.committed).toBe(false);
    expect(r.counts).toMatchObject({ conceptsNew: 4, conceptsDuplicate: 2, conceptsError: 1, prerequisitesAdded: 3, prerequisitesError: 1, questionsNew: 2, questionsError: 3 });
    expect(r.rows.find((x) => x.label === "Bad").message).toMatch(/Level must be/);
    expect(r.rows.find((x) => x.status === "error" && x.kind === "prerequisite").message).toMatch(/Unknown prerequisite/);
    expect(g.counts()).toEqual(before);
    expect(names()).not.toContain("Variables");
  });
  it("commit writes valid rows, skips bad ones, attributes the source, and persists", () => {
    const r = g.importRecords(args({ dryRun: false }));
    expect(r.committed).toBe(true);
    reopen();
    const loops = g.getConcepts(null, 500).find((c) => c.name === "Loops");
    expect(loops).toMatchObject({ source: "import: week3.json", subjectId: "java" });
    expect(g.getConcepts(null, 500).find((c) => c.name === "Streams").prerequisiteIds).toContain("jcoll");   // links to an existing concept
    expect(names()).not.toContain("Bad");
    expect(names().filter((n) => n === "Arrays")).toHaveLength(1);                                           // duplicate not re-created
    const q = g.listQuestions("java").find((x) => x.title.startsWith("Write a loop"));
    expect(q).toMatchObject({ source: "import: week3.json", year: "2026" });
    expect(q.conceptNames.sort()).toEqual(["Loops", "Variables"]);
  });
  it("is idempotent: importing the same file again only reports duplicates", () => {
    g.importRecords(args({ dryRun: false }));
    const again = g.importRecords(args({ dryRun: false }));
    expect(again.counts).toMatchObject({ conceptsNew: 0, questionsNew: 0, prerequisitesAdded: 0, questionsDuplicate: 2 });
  });
  it("refuses a prerequisite loop inside the file but keeps the rest", () => {
    const content = JSON.stringify({ concepts: [
      { name: "Alpha", description: "a", prerequisites: ["Beta"] },
      { name: "Beta", description: "b", prerequisites: ["Alpha"] }] });
    const r = g.importRecords({ format: "json", content, subjectId: "ds", dryRun: false });
    expect(r.counts).toMatchObject({ conceptsNew: 2, prerequisitesAdded: 1, prerequisitesError: 1 });
    expect(r.rows.find((x) => x.status === "error").message).toMatch(/loop/);
  });
  it("needs a module when several exist and a valid one when given", () => {
    expect(() => g.importRecords({ format: "json", content: JSON_FILE })).toThrow(/Choose a module/);
    expect(() => g.importRecords({ format: "json", content: JSON_FILE, subjectId: "nope" })).toThrow(/Module not found/);
  });
});

describe("CSV import", () => {
  it("imports concepts with ';'-separated prerequisites and quoted commas", () => {
    const content = 'name,description,level,prerequisites\n"Hashing, basics","Keys map to slots, usually fast",Intermediate,Arrays\nHash Maps,Built on hashing,Advanced,"Hashing, basics"\n';
    const r = g.importRecords({ format: "csv", kind: "concepts", content, subjectId: "ds", source: "hashing.csv", dryRun: false });
    expect(r.counts).toMatchObject({ conceptsNew: 2, prerequisitesAdded: 2 });
    reopen();
    const hm = g.getConcepts("ds", 500).find((c) => c.name === "Hash Maps");
    expect(hm.source).toBe("import: hashing.csv");
    expect(hm.prerequisiteIds).toHaveLength(1);
  });
  it("imports past-paper questions linked to existing concepts", () => {
    const content = "title,year,difficulty,tests\nInsert into a max heap,2026,Medium,Max Heap;Heap Trees\nInsert into a max heap,2026,Medium,Max Heap\n";
    const r = g.importRecords({ format: "csv", kind: "questions", content, subjectId: "ds", source: "paper2026.csv", dryRun: false });
    expect(r.counts).toMatchObject({ questionsNew: 1, questionsDuplicate: 1, testsLinks: 2 });
    reopen();
    expect(g.getExamMap("ds").concepts.find((c) => c.id === "heap").frequency).toBe(3);
  });
});
