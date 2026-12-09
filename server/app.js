import express from "express";
import cors from "cors";
import { ValidationError } from "./errors.js";
import { createAssistant } from "./assistant.js";
import { LICENSE, OWNER, WORK_ID } from "../shared/ownership.js";

const ID = /^[A-Za-z0-9_-]{1,64}$/;

function validId(value, label = "id") {
  if (typeof value !== "string" || !ID.test(value)) throw new ValidationError(`Invalid ${label}.`);
  return value;
}
const subjectParam = (req) => (req.query.subject ? validId(String(req.query.subject), "module id") : null);
const found = (value, what = "Item") => { if (!value) throw new ValidationError(`${what} not found.`, 404); return value; };
const body = (req) => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {});

/** Builds the Express app around a graph store. The React app only ever talks to these REST routes. */
export function createApp(graph) {
  const app = express();
  const assistant = createAssistant(graph);
  app.use(cors());
  app.use(express.json({ limit: "700kb" }));
  // Ownership marker on every API response. This identifies the original deployment;
  // it is attribution, not an access control or a secret.
  app.use((_req, res, next) => {
    res.set("X-RecallMap-Work-ID", WORK_ID);
    res.set("X-RecallMap-License", LICENSE);
    next();
  });

  app.get("/api/health", (_req, res) => res.json({ ok: true, database: "Relate (embedded)", store: "data/recallmap.rl", owner: OWNER, workId: WORK_ID, license: LICENSE, ...graph.counts() }));

  // modules
  app.get("/api/subjects", (_req, res) => res.json(graph.listSubjects()));
  app.post("/api/subjects", (req, res) => res.status(201).json(graph.createSubject(body(req))));
  app.patch("/api/subjects/:id", (req, res) => res.json(found(graph.updateSubject(validId(req.params.id), body(req)), "Module")));
  app.delete("/api/subjects/:id", (req, res) => res.json(found(graph.deleteSubject(validId(req.params.id)), "Module")));

  // reads (all accept ?subject=<module id>)
  app.get("/api/overview", (req, res) => res.json(graph.getOverview(subjectParam(req))));
  app.get("/api/concepts", (req, res) => res.json(graph.getConcepts(subjectParam(req))));
  app.get("/api/graph", (req, res) => res.json(graph.getGraph(subjectParam(req))));
  app.get("/api/exam-map", (req, res) => res.json(graph.getExamMap(subjectParam(req))));
  app.get("/api/study-plan", (req, res) => res.json(graph.getStudyPlan(subjectParam(req))));
  app.get("/api/questions", (req, res) => res.json(graph.listQuestions(subjectParam(req))));

  // concepts
  app.post("/api/concepts", (req, res) => res.status(201).json(graph.addConcept(body(req))));
  app.get("/api/concepts/:id", (req, res) => res.json(found(graph.getConceptDetail(validId(req.params.id)), "Concept")));
  app.patch("/api/concepts/:id", (req, res) => res.json(found(graph.updateConcept(validId(req.params.id), body(req)), "Concept")));
  app.delete("/api/concepts/:id", (req, res) => res.json(found(graph.deleteConcept(validId(req.params.id)), "Concept")));
  app.get("/api/concepts/:id/gaps", (req, res) => res.json(found(graph.findGaps(validId(req.params.id)), "Concept")));  // Knowledge Gap Detector
  app.post("/api/concepts/:id/mastery", (req, res) => res.json(found(graph.setMastery(validId(req.params.id), body(req).level), "Concept")));
  app.get("/api/learning-path/:id", (req, res) => res.json(found(graph.findLearningPath(validId(req.params.id)), "Concept")));

  // exam questions
  app.post("/api/questions", (req, res) => res.status(201).json(graph.addQuestion(body(req))));
  app.patch("/api/questions/:id", (req, res) => res.json(found(graph.updateQuestion(validId(req.params.id), body(req)), "Question")));
  app.delete("/api/questions/:id", (req, res) => res.json(found(graph.deleteQuestion(validId(req.params.id)), "Question")));

  // import: preview never writes; commit writes
  const importArgs = (req, dryRun) => {
    const b = body(req);
    return { format: b.format, kind: b.kind, content: b.content, source: b.source, dryRun, subjectId: b.subjectId ? validId(b.subjectId, "module id") : undefined };
  };
  app.post("/api/import/preview", (req, res) => res.json(graph.importRecords(importArgs(req, true))));
  app.post("/api/import/commit", (req, res) => res.json(graph.importRecords(importArgs(req, false))));

  app.post("/api/ask", (req, res) => {
    const question = String(body(req).question || "").trim();
    if (!question) throw new ValidationError("Enter a question first.");
    if (question.length > 500) throw new ValidationError("Keep your question under 500 characters.");
    res.json(graph.askGraph(question));
  });

  // Graph-grounded AI study coach: keyword intent recognition plus parameterised Relate queries.
  app.post("/api/assistant", (req, res) => {
    const b = body(req);
    const message = String(b.message || "").trim();
    if (!message) throw new ValidationError("Enter a question first.");
    if (message.length > 500) throw new ValidationError("Keep your question under 500 characters.");
    res.json(assistant.answer({
      message,
      subjectId: b.subjectId ? validId(String(b.subjectId), "module id") : null,
      conceptId: b.conceptId ? validId(String(b.conceptId), "concept id") : null
    }));
  });

  app.use("/api", (_req, res) => res.status(404).json({ error: "Unknown API route." }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof ValidationError) return res.status(err.status).json({ error: err.message });
    if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "Request body is not valid JSON." });
    if (err?.type === "entity.too.large") return res.status(413).json({ error: "Request is too large." });
    console.error("Unhandled error:", err);
    res.status(500).json({ error: "The graph database returned an error. Check the server log." });
  });
  return app;
}
