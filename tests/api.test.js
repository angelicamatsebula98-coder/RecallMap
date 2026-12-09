import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createGraph } from "../server/graph.js";
import { createApp } from "../server/app.js";

let dir, g, server, base;
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "recallmap-api-"));
  g = createGraph(path.join(dir, "t.rl")); g.seed();
  server = createApp(g).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => { server.close(); g.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const send = (method, url, body) => fetch(base + url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const post = (url, body) => fetch(base + url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("REST API", () => {
  it("GET /api/concepts/:id/gaps returns missing prerequisites", async () => {
    const res = await fetch(`${base}/api/concepts/heap/gaps`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.gaps.length).toBe(4);
    expect(body.target.id).toBe("heap");
  });
  it("404s unknown items and 400s malformed ids", async () => {
    expect((await fetch(`${base}/api/concepts/nope/gaps`)).status).toBe(404);
    expect((await fetch(`${base}/api/concepts/${encodeURIComponent("a b;")}/gaps`)).status).toBe(400);
    expect((await fetch(`${base}/api/graph?subject=${encodeURIComponent("x y")}`)).status).toBe(400);
  });
  it("mastery levels change the gap result and reject bad levels", async () => {
    expect((await post("/api/concepts/array/mastery", { level: "confident" })).status).toBe(200);
    expect((await post("/api/concepts/array/mastery", { level: "expert" })).status).toBe(400);
    const body = await (await fetch(`${base}/api/concepts/heap/gaps`)).json();
    expect(body.gaps.map((x) => x.id)).not.toContain("array");
  });
  it("module CRUD with module filtering", async () => {
    const created = await (await post("/api/subjects", { name: "Networks" })).json();
    expect((await post("/api/subjects", { name: "networks" })).status).toBe(409);
    expect((await send("PATCH", `/api/subjects/${created.id}`, { name: "Computer Networks" })).status).toBe(200);
    const list = await (await fetch(`${base}/api/subjects`)).json();
    expect(list.find((s) => s.id === created.id).name).toBe("Computer Networks");
    const concepts = await (await fetch(`${base}/api/concepts?subject=java`)).json();
    expect(concepts.every((c) => c.subjectId === "java")).toBe(true);
    expect((await send("DELETE", `/api/subjects/${created.id}`)).status).toBe(200);
    expect((await send("DELETE", `/api/subjects/${created.id}`)).status).toBe(404);
  });
  it("concept create / update / loop rejection / delete", async () => {
    expect((await post("/api/concepts", { name: "", description: "x", subjectId: "ds" })).status).toBe(400);
    const res = await post("/api/concepts", { name: "Hashing", description: "Maps keys.", subjectId: "ds", prerequisiteIds: ["array"] });
    expect(res.status).toBe(201);
    const c = await res.json();
    expect((await post("/api/concepts", { name: "hashing", description: "dup", subjectId: "ds" })).status).toBe(409);
    expect((await send("PATCH", `/api/concepts/${c.id}`, { description: "Maps keys to slots." })).status).toBe(200);
    expect((await send("PATCH", "/api/concepts/array", { prerequisiteIds: [c.id] })).status).toBe(400);   // loop
    expect((await send("DELETE", `/api/concepts/${c.id}`)).status).toBe(200);
    expect((await send("DELETE", `/api/concepts/${c.id}`)).status).toBe(404);
  });
  it("question create / delete", async () => {
    const res = await post("/api/questions", { title: "Explain heapify.", year: "2026", difficulty: "Hard", subjectId: "ds", conceptIds: ["heap"] });
    expect(res.status).toBe(201);
    expect((await post("/api/questions", { title: "x", year: "2026", subjectId: "ds", conceptIds: [] })).status).toBe(400);
    const q = await res.json();
    expect((await send("DELETE", `/api/questions/${q.id}`)).status).toBe(200);
  });
  it("exam map and study plan endpoints", async () => {
    const map = await (await fetch(`${base}/api/exam-map?subject=ds`)).json();
    expect(map.concepts[0].id).toBe("heap");
    const plan = await (await fetch(`${base}/api/study-plan?subject=ds`)).json();
    expect(plan.items.length).toBeGreaterThan(0);
    expect(plan.items[0].reason).toBeTruthy();
  });
  it("import preview does not write; commit does", async () => {
    const content = JSON.stringify({ concepts: [{ name: "Queues", description: "FIFO structure." }] });
    const prev = await (await post("/api/import/preview", { format: "json", content, subjectId: "ds", source: "q.json" })).json();
    expect(prev).toMatchObject({ committed: false, counts: { conceptsNew: 1 } });
    expect((await (await fetch(`${base}/api/concepts?subject=ds`)).json()).some((c) => c.name === "Queues")).toBe(false);
    const done = await (await post("/api/import/commit", { format: "json", content, subjectId: "ds", source: "q.json" })).json();
    expect(done.committed).toBe(true);
    expect((await (await fetch(`${base}/api/concepts?subject=ds`)).json()).find((c) => c.name === "Queues").source).toBe("import: q.json");
    expect((await post("/api/import/preview", { format: "json", content: "{bad", subjectId: "ds" })).status).toBe(400);
  });
  it("POST /api/assistant answers from Relate and validates input", async () => {
    const res = await post("/api/assistant", { message: "Am I ready for the exam?", subjectId: "ds" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.intent).toBe("readiness");
    expect(body.subject.id).toBe("ds");
    expect(body.answer).toContain("Data Structures");
    expect(body.evidence.store).toBe("data/recallmap.rl");
    expect((await post("/api/assistant", { message: "" })).status).toBe(400);
    expect((await post("/api/assistant", { message: "Explain", subjectId: "bad id!" })).status).toBe(400);
  });
});
