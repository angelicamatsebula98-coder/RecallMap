import { Database } from "@relate/relate";
import fs from "node:fs";
import path from "node:path";
import { SUBJECTS, CONCEPTS, QUESTIONS, NOTES, RELATIONSHIPS } from "./seed-data.js";
import { ValidationError } from "./errors.js";
import { parseRecords } from "./importer.js";

export { ValidationError };

// Relate API used here (checked against the installed package's index.d.ts, v1.6.0):
//   Database.open(path) · db.connect() · conn.query(cypher, params) -> { rows, stats, single() }
//   conn.begin() / commit() / rollback() · db.checkpoint() · db.close()

export const LEVELS = ["Beginner", "Intermediate", "Advanced"];
export const DIFFICULTIES = ["Easy", "Medium", "Hard"];
export const MASTERY_LEVELS = ["not_started", "learning", "confident"];
export const HIGH_FREQUENCY = 2;                            // a concept tested by >= 2 questions is "high frequency"
export const PLAN_WEIGHTS = { examFrequency: 3, dependents: 2, readyNow: 4, alreadyLearning: 1 };

const MAX_DEPTH = 8;          // longest prerequisite chain walked for gaps / paths / plan
const CYCLE_DEPTH = 25;       // longest chain walked when checking for loops
const DEFAULT_LIMIT = 50;
const IDENT = /^[A-Za-z_]+$/; // guards the few fixed labels/types we interpolate

const M = (a) => `coalesce(${a}.mastery, 'not_started')`;
const IN_SUBJECT = (a) => `($subject IS NULL OR EXISTS { (:Subject {id: $subject})-[:CONTAINS]->(${a}) })`;

// The Knowledge Gap query. Fully parameterised ($id, $limit).
// A gap = a prerequisite of the target, reachable through a chain of PREREQUISITE_FOR edges
// whose concepts are all not yet "confident". Reaching "confident" cuts the chain.
export const GAP_QUERY = `
MATCH p = (pre:Concept)-[:PREREQUISITE_FOR*1..${MAX_DEPTH}]->(t:Concept {id: $id})
WHERE ALL(n IN nodes(p) WHERE n.id = $id OR ${M("n")} <> 'confident')
WITH pre, p ORDER BY length(p)
WITH pre, collect(p)[0] AS shortest, max(length(p)) AS depth
RETURN pre.id AS id, pre.name AS name, pre.level AS level, ${M("pre")} AS mastery, depth,
       [n IN nodes(shortest) | n.name] AS via
ORDER BY depth DESC, name
LIMIT $limit`;

const CHAIN_QUERY = `
MATCH p = (pre:Concept)-[:PREREQUISITE_FOR*1..${MAX_DEPTH}]->(t:Concept {id: $id})
WITH pre, max(length(p)) AS depth
RETURN pre.id AS id, pre.name AS name, pre.level AS level, ${M("pre")} AS mastery, depth
ORDER BY depth DESC, name
LIMIT $limit`;

const num = (v) => Number(v);
const clampLimit = (n, fallback = DEFAULT_LIMIT, max = 500) => (Number.isInteger(n) && n > 0 ? Math.min(n, max) : fallback);
const newId = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

function text(value, label, max, { required = true } = {}) {
  const s = String(value ?? "").trim().replace(/[ \t]+/g, " ");
  if (!s) { if (required) throw new ValidationError(`${label} is required.`); return ""; }
  if (s.length > max) throw new ValidationError(`${label} must be ${max} characters or fewer.`);
  return s;
}
const oneOf = (value, allowed, label) => {
  if (!allowed.includes(value)) throw new ValidationError(`${label} must be one of: ${allowed.join(", ")}.`);
  return value;
};
const year = (value) => {
  const s = String(value ?? "").trim();
  if (!/^(19|20)\d{2}$/.test(s)) throw new ValidationError("Year must be a four-digit year such as 2025.");
  return s;
};

export function createGraph(storePath) {
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  const db = Database.open(storePath);
  const conn = db.connect();
  const q = (cypher, params) => conn.query(cypher, params);

  function transaction(work) {
    conn.begin();
    try { const out = work(); conn.commit(); return out; }
    catch (err) { try { conn.rollback(); } catch { /* already closed */ } throw err; }
  }

  // One-time upgrade of older stores: boolean `mastered` -> `mastery` level.
  const migrated = q("MATCH (c:Concept) WHERE c.mastery IS NULL SET c.mastery = CASE WHEN c.mastered = true THEN 'confident' ELSE 'not_started' END");
  if (migrated.stats.properties_set) db.checkpoint();

  // ---------- seeding ----------
  const isEmpty = () => num(q("MATCH (n) RETURN count(n) AS total").single().total) === 0;
  const counts = () => ({
    nodes: num(q("MATCH (n) RETURN count(n) AS n").single().n),
    relationships: num(q("MATCH ()-[r]->() RETURN count(r) AS n").single().n)
  });

  function mergeNodes(label, rows, props) {
    if (!IDENT.test(label)) throw new Error("bad label");
    const sets = props.map((p) => `n.${p} = r.${p}`).join(", ");
    const extra = label === "Concept" ? ", n.mastery = 'not_started'" : "";
    q(`UNWIND $rows AS r MERGE (n:${label} {id: r.id}) ON CREATE SET ${sets}${extra}, n.source = 'synthetic-demo'`, { rows });
  }
  function mergeRelationships(type, spec) {
    if (![type, spec.from, spec.to].every((s) => IDENT.test(s))) throw new Error("bad type");
    q(`UNWIND $pairs AS p MATCH (a:${spec.from} {id: p.a}), (b:${spec.to} {id: p.b}) MERGE (a)-[:${type}]->(b)`,
      { pairs: spec.pairs.map(([a, b]) => ({ a, b })) });
  }

  /** Additive and idempotent: MERGE on id, so existing and user-created data is never overwritten. */
  function seed() {
    const before = counts();
    transaction(() => {
      mergeNodes("Subject", SUBJECTS, ["name", "description"]);
      mergeNodes("Concept", CONCEPTS, ["name", "description", "level"]);
      mergeNodes("ExamQuestion", QUESTIONS, ["title", "difficulty", "year"]);
      mergeNodes("StudyNote", NOTES, ["title", "excerpt"]);
      for (const [type, specs] of Object.entries(RELATIONSHIPS)) for (const spec of specs) mergeRelationships(type, spec);
    });
    db.checkpoint();
    const after = counts();
    return { nodesAdded: after.nodes - before.nodes, relationshipsAdded: after.relationships - before.relationships, totalNodes: after.nodes, totalRelationships: after.relationships };
  }
  /** DESTRUCTIVE: deletes every node and relationship, then reseeds. Only for `npm run seed:reset`. */
  function reset() { transaction(() => q("MATCH (n) DETACH DELETE n")); return seed(); }

  // ---------- subjects (modules) ----------
  const subjectExists = (id) => q("MATCH (s:Subject {id: $id}) RETURN s.id AS id", { id }).rows.length > 0;
  function resolveSubject(subjectId) {
    if (subjectId) { if (!subjectExists(subjectId)) throw new ValidationError("Module not found.", 404); return subjectId; }
    const all = q("MATCH (s:Subject) RETURN s.id AS id LIMIT 2").rows;
    if (all.length === 1) return all[0].id;
    throw new ValidationError(all.length ? "Choose a module." : "Create a module first.");
  }
  function assertSubjectNameFree(name, exceptId = "") {
    const dup = q("MATCH (s:Subject) WHERE toLower(s.name) = toLower($name) AND s.id <> $exceptId RETURN s.id AS id", { name, exceptId }).rows[0];
    if (dup) throw new ValidationError(`A module named "${name}" already exists.`, 409);
  }

  function listSubjects() {
    const rows = q(
      `MATCH (s:Subject)
       OPTIONAL MATCH (s)-[:CONTAINS]->(c:Concept)
       RETURN s.id AS id, s.name AS name, s.description AS description, count(c) AS concepts,
              sum(CASE WHEN ${M("c")} = 'confident' THEN 1 ELSE 0 END) AS confident,
              sum(CASE WHEN ${M("c")} = 'learning' THEN 1 ELSE 0 END) AS learning
       ORDER BY s.name LIMIT $limit`, { limit: 100 }).rows;
    const questions = new Map(q(
      "MATCH (s:Subject)-[:CONTAINS]->(x:ExamQuestion) RETURN s.id AS id, count(x) AS n").rows.map((r) => [r.id, num(r.n)]));
    return rows.map((r) => {
      const concepts = num(r.concepts), confident = num(r.confident), learning = num(r.learning);
      return {
        id: r.id, name: r.name, description: r.description || "", concepts, confident, learning,
        notStarted: concepts - confident - learning, questions: questions.get(r.id) || 0,
        progress: concepts ? Math.round(((confident + 0.5 * learning) / concepts) * 100) : 0   // confident = 1, learning = 0.5
      };
    });
  }
  function createSubject({ name, description = "" }) {
    const n = text(name, "Module name", 60), d = text(description, "Description", 300, { required: false });
    assertSubjectNameFree(n);
    const id = newId("subj");
    q("CREATE (:Subject {id: $id, name: $name, description: $description, source: 'user'})", { id, name: n, description: d });
    db.checkpoint();
    return { id, name: n, description: d };
  }
  function updateSubject(id, { name, description }) {
    const cur = q("MATCH (s:Subject {id: $id}) RETURN s.name AS name, s.description AS description", { id }).rows[0];
    if (!cur) return null;
    const n = name === undefined ? cur.name : text(name, "Module name", 60);
    const d = description === undefined ? cur.description || "" : text(description, "Description", 300, { required: false });
    assertSubjectNameFree(n, id);
    q("MATCH (s:Subject {id: $id}) SET s.name = $name, s.description = $description", { id, name: n, description: d });
    db.checkpoint();
    return { id, name: n, description: d };
  }
  /** Deletes the module AND every concept, question and note filed under it (with all their edges). */
  function deleteSubject(id) {
    if (!subjectExists(id)) return null;
    const removed = q(
      `MATCH (s:Subject {id: $id})-[:CONTAINS]->(x)
       RETURN sum(CASE WHEN x:Concept THEN 1 ELSE 0 END) AS concepts,
              sum(CASE WHEN x:ExamQuestion THEN 1 ELSE 0 END) AS questions,
              sum(CASE WHEN x:StudyNote THEN 1 ELSE 0 END) AS notes`, { id }).rows[0] || {};
    transaction(() => {
      q("MATCH (s:Subject {id: $id})-[:CONTAINS]->(x) DETACH DELETE x", { id });
      q("MATCH (s:Subject {id: $id}) DETACH DELETE s", { id });
    });
    db.checkpoint();
    return { id, concepts: num(removed.concepts || 0), questions: num(removed.questions || 0), notes: num(removed.notes || 0) };
  }

  // ---------- concepts ----------
  function findConcept(id) {
    return q(
      `MATCH (c:Concept {id: $id})
       OPTIONAL MATCH (s:Subject)-[:CONTAINS]->(c)
       RETURN c.id AS id, c.name AS name, c.description AS description, c.level AS level,
              ${M("c")} AS mastery, s.id AS subjectId, s.name AS subjectName, c.source AS source`, { id }).rows[0] || null;
  }
  function assertConceptNameFree(name, exceptId = "") {
    const dup = q("MATCH (c:Concept) WHERE toLower(c.name) = toLower($name) AND c.id <> $exceptId RETURN c.id AS id", { name, exceptId }).rows[0];
    if (dup) throw new ValidationError(`A concept named "${name}" already exists.`, 409);
  }
  function assertConceptsExist(ids, label = "concept") {
    if (!ids.length) return;
    const found = new Set(q("MATCH (c:Concept) WHERE c.id IN $ids RETURN c.id AS id", { ids }).rows.map((r) => r.id));
    const missing = ids.filter((i) => !found.has(i));
    if (missing.length) throw new ValidationError(`Unknown ${label}: ${missing.join(", ")}`);
  }
  const idList = (v, label, { min = 0, max = 10 } = {}) => {
    if (v === undefined || v === null) v = [];
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new ValidationError(`${label} must be a list of ids.`);
    const out = [...new Set(v)];
    if (out.length < min) throw new ValidationError(`Choose at least ${min} ${label}.`);
    if (out.length > max) throw new ValidationError(`Choose at most ${max} ${label}.`);
    return out;
  };

  /** Would adding `from -PREREQUISITE_FOR-> to` close a loop? True if `to` already (transitively) leads to `from`. */
  function wouldCreateCycle(fromId, toId) {
    if (fromId === toId) return true;
    return num(q(
      `MATCH p = (:Concept {id: $to})-[:PREREQUISITE_FOR*1..${CYCLE_DEPTH}]->(:Concept {id: $from}) RETURN count(p) AS n`,
      { from: fromId, to: toId }).single().n) > 0;
  }
  /** Adds one prerequisite edge, refusing loops. Returns "added" | "exists". Call inside a transaction. */
  function linkPrerequisite(fromId, toId) {
    if (wouldCreateCycle(fromId, toId)) {
      const names = q("MATCH (c:Concept) WHERE c.id IN $ids RETURN c.id AS id, c.name AS name", { ids: [fromId, toId] }).rows;
      const nm = (id) => names.find((r) => r.id === id)?.name || id;
      throw new ValidationError(fromId === toId ? "A concept cannot be its own prerequisite." : `Rejected: ${nm(fromId)} → ${nm(toId)} would create a prerequisite loop.`);
    }
    const r = q("MATCH (a:Concept {id: $from}), (b:Concept {id: $to}) MERGE (a)-[:PREREQUISITE_FOR]->(b)", { from: fromId, to: toId });
    return r.stats.relationships_created ? "added" : "exists";
  }
  function insertConcept({ name, description, level, subjectId, source = "user", importedAt = null }) {
    const id = newId("c");
    q(`CREATE (c:Concept {id: $id, name: $name, description: $description, level: $level, mastery: 'not_started', source: $source})`,
      { id, name, description, level, source });
    if (importedAt) q("MATCH (c:Concept {id: $id}) SET c.importedAt = $importedAt", { id, importedAt });
    q("MATCH (s:Subject {id: $subjectId}), (c:Concept {id: $id}) MERGE (s)-[:CONTAINS]->(c)", { subjectId, id });
    return id;
  }

  function addConcept(input) {
    const name = text(input.name, "Name", 80), description = text(input.description, "Description", 500);
    const level = oneOf(input.level ?? "Beginner", LEVELS, "Level");
    const prereqs = idList(input.prerequisiteIds, "prerequisites");
    const subjectId = resolveSubject(input.subjectId);
    assertConceptNameFree(name);
    assertConceptsExist(prereqs, "prerequisite concept");
    const id = transaction(() => {
      const newConcept = insertConcept({ name, description, level, subjectId });
      for (const p of prereqs) linkPrerequisite(p, newConcept);
      return newConcept;
    });
    db.checkpoint();
    return { id, name, description, level, subjectId, prerequisiteIds: prereqs };
  }

  function updateConcept(id, input) {
    const cur = findConcept(id);
    if (!cur) return null;
    const name = input.name === undefined ? cur.name : text(input.name, "Name", 80);
    const description = input.description === undefined ? cur.description : text(input.description, "Description", 500);
    const level = input.level === undefined ? cur.level : oneOf(input.level, LEVELS, "Level");
    const subjectId = input.subjectId === undefined ? cur.subjectId : resolveSubject(input.subjectId);
    assertConceptNameFree(name, id);
    let desired = null;
    if (input.prerequisiteIds !== undefined) {
      desired = idList(input.prerequisiteIds, "prerequisites");
      assertConceptsExist(desired, "prerequisite concept");
    }
    transaction(() => {
      q("MATCH (c:Concept {id: $id}) SET c.name = $name, c.description = $description, c.level = $level", { id, name, description, level });
      if (subjectId !== cur.subjectId) {
        q("MATCH (:Subject)-[r:CONTAINS]->(c:Concept {id: $id}) DELETE r", { id });
        q("MATCH (s:Subject {id: $subjectId}), (c:Concept {id: $id}) MERGE (s)-[:CONTAINS]->(c)", { subjectId, id });
      }
      if (desired) {
        const current = q("MATCH (p:Concept)-[:PREREQUISITE_FOR]->(c:Concept {id: $id}) RETURN p.id AS id", { id }).rows.map((r) => r.id);
        const remove = current.filter((p) => !desired.includes(p));
        if (remove.length) q("UNWIND $remove AS pid MATCH (:Concept {id: pid})-[r:PREREQUISITE_FOR]->(:Concept {id: $id}) DELETE r", { remove, id });
        for (const p of desired.filter((p) => !current.includes(p))) linkPrerequisite(p, id);   // rolls everything back on a loop
      }
    });
    db.checkpoint();
    return findConcept(id);
  }

  /** Removes the concept and every edge attached to it, in one transaction. */
  function deleteConcept(id) {
    const cur = findConcept(id);
    if (!cur) return null;
    const edges = num(q("MATCH (c:Concept {id: $id})-[r]-() RETURN count(r) AS n", { id }).single().n);
    transaction(() => q("MATCH (c:Concept {id: $id}) DETACH DELETE c", { id }));
    db.checkpoint();
    return { id, name: cur.name, edgesRemoved: edges };
  }

  function setMastery(id, level) {
    oneOf(level, MASTERY_LEVELS, "Mastery level");
    const row = q("MATCH (c:Concept {id: $id}) SET c.mastery = $level RETURN c.id AS id, c.mastery AS mastery", { id, level }).rows[0];
    if (!row) return null;
    db.checkpoint();
    return row;
  }

  // ---------- exam questions ----------
  function assertQuestionFree(title, yr, exceptId = "") {
    const dup = q("MATCH (x:ExamQuestion) WHERE toLower(x.title) = toLower($title) AND x.year = $year AND x.id <> $exceptId RETURN x.id AS id", { title, year: yr, exceptId }).rows[0];
    if (dup) throw new ValidationError("That question is already recorded for that year.", 409);
  }
  const findQuestion = (id) => q(
    `MATCH (x:ExamQuestion {id: $id}) OPTIONAL MATCH (s:Subject)-[:CONTAINS]->(x)
     RETURN x.id AS id, x.title AS title, x.year AS year, x.difficulty AS difficulty, s.id AS subjectId`, { id }).rows[0] || null;

  function addQuestion(input) {
    const title = text(input.title, "Question", 300), yr = year(input.year);
    const difficulty = oneOf(input.difficulty ?? "Medium", DIFFICULTIES, "Difficulty");
    const conceptIds = idList(input.conceptIds, "concepts the question tests", { min: 1 });
    const subjectId = resolveSubject(input.subjectId);
    assertConceptsExist(conceptIds);
    assertQuestionFree(title, yr);
    const id = newId("eq");
    transaction(() => {
      q("CREATE (:ExamQuestion {id: $id, title: $title, year: $year, difficulty: $difficulty, source: 'user'})", { id, title, year: yr, difficulty });
      q("MATCH (s:Subject {id: $subjectId}), (x:ExamQuestion {id: $id}) MERGE (s)-[:CONTAINS]->(x)", { subjectId, id });
      q("UNWIND $conceptIds AS cid MATCH (x:ExamQuestion {id: $id}), (c:Concept {id: cid}) MERGE (x)-[:TESTS]->(c)", { conceptIds, id });
    });
    db.checkpoint();
    return { id, title, year: yr, difficulty, subjectId, conceptIds };
  }
  function updateQuestion(id, input) {
    const cur = findQuestion(id);
    if (!cur) return null;
    const title = input.title === undefined ? cur.title : text(input.title, "Question", 300);
    const yr = input.year === undefined ? cur.year : year(input.year);
    const difficulty = input.difficulty === undefined ? cur.difficulty : oneOf(input.difficulty, DIFFICULTIES, "Difficulty");
    const subjectId = input.subjectId === undefined ? cur.subjectId : resolveSubject(input.subjectId);
    const conceptIds = input.conceptIds === undefined ? null : idList(input.conceptIds, "concepts the question tests", { min: 1 });
    if (conceptIds) assertConceptsExist(conceptIds);
    assertQuestionFree(title, yr, id);
    transaction(() => {
      q("MATCH (x:ExamQuestion {id: $id}) SET x.title = $title, x.year = $year, x.difficulty = $difficulty", { id, title, year: yr, difficulty });
      if (subjectId !== cur.subjectId) {
        q("MATCH (:Subject)-[r:CONTAINS]->(x:ExamQuestion {id: $id}) DELETE r", { id });
        q("MATCH (s:Subject {id: $subjectId}), (x:ExamQuestion {id: $id}) MERGE (s)-[:CONTAINS]->(x)", { subjectId, id });
      }
      if (conceptIds) {
        q("MATCH (x:ExamQuestion {id: $id})-[r:TESTS]->() DELETE r", { id });
        q("UNWIND $conceptIds AS cid MATCH (x:ExamQuestion {id: $id}), (c:Concept {id: cid}) MERGE (x)-[:TESTS]->(c)", { conceptIds, id });
      }
    });
    db.checkpoint();
    return listQuestions(null, 500).find((x) => x.id === id);
  }
  function deleteQuestion(id) {
    const cur = findQuestion(id);
    if (!cur) return null;
    const edges = num(q("MATCH (x:ExamQuestion {id: $id})-[r]-() RETURN count(r) AS n", { id }).single().n);
    transaction(() => q("MATCH (x:ExamQuestion {id: $id}) DETACH DELETE x", { id }));
    db.checkpoint();
    return { id, title: cur.title, edgesRemoved: edges };
  }
  function listQuestions(subject = null, limit = 200) {
    return q(
      `MATCH (x:ExamQuestion)
       WHERE ${IN_SUBJECT("x")}
       OPTIONAL MATCH (s:Subject)-[:CONTAINS]->(x)
       OPTIONAL MATCH (x)-[:TESTS]->(c:Concept)
       RETURN x.id AS id, x.title AS title, x.year AS year, x.difficulty AS difficulty,
              s.id AS subjectId, s.name AS subjectName, x.source AS source,
              collect(c.id) AS conceptIds, collect(c.name) AS conceptNames
       ORDER BY year DESC, title LIMIT $limit`,
      { subject, limit: clampLimit(limit, 200) }).rows;
  }

  // ---------- reads ----------
  function getOverview(subject = null) {
    const p = { subject };
    const one = (cypher) => num(q(cypher, p).single().n);
    const conf = (level) => one(`MATCH (c:Concept) WHERE ${IN_SUBJECT("c")} AND ${M("c")} = '${level}' RETURN count(c) AS n`);
    const concepts = one(`MATCH (c:Concept) WHERE ${IN_SUBJECT("c")} RETURN count(c) AS n`);
    const confident = conf("confident"), learning = conf("learning");
    return {
      concepts,
      questions: one(`MATCH (x:ExamQuestion) WHERE ${IN_SUBJECT("x")} RETURN count(x) AS n`),
      notes: one(`MATCH (x:StudyNote) WHERE ${IN_SUBJECT("x")} RETURN count(x) AS n`),
      // relationships that start at this module's nodes (or all relationships when no module is chosen)
      relationships: subject
        ? one("MATCH (:Subject {id: $subject})-[:CONTAINS]->(a)-[r]->() RETURN count(r) AS n")
        : one("MATCH ()-[r]->() RETURN count(r) AS n"),
      confident, learning, notStarted: concepts - confident - learning,
      progress: concepts ? Math.round(((confident + 0.5 * learning) / concepts) * 100) : 0,
      untestedConcepts: one(`MATCH (c:Concept) WHERE ${IN_SUBJECT("c")} AND NOT (c)<-[:TESTS]-() RETURN count(c) AS n`)
    };
  }

  function getConcepts(subject = null, limit = 300) {
    return q(
      `MATCH (c:Concept) WHERE ${IN_SUBJECT("c")}
       OPTIONAL MATCH (s:Subject)-[:CONTAINS]->(c)
       RETURN c.id AS id, c.name AS name, c.description AS description, c.level AS level,
              ${M("c")} AS mastery, s.id AS subjectId, s.name AS subjectName, c.source AS source,
              [(p:Concept)-[:PREREQUISITE_FOR]->(c) | p.id] AS prerequisiteIds
       ORDER BY c.name LIMIT $limit`,
      { subject, limit: clampLimit(limit, 300) }).rows;
  }

  function getGraph(subject = null) {
    const all = q(
      `MATCH (n) WHERE n:Concept OR n:ExamQuestion OR n:StudyNote OR n:Subject
       OPTIONAL MATCH (s:Subject)-[:CONTAINS]->(n)
       RETURN labels(n)[0] AS type, n.id AS id, coalesce(n.name, n.title) AS label, n.description AS description,
              ${M("n")} AS mastery, s.id AS subjectId, s.name AS subjectName
       ORDER BY type, id LIMIT $limit`, { limit: 800 }).rows
      .map((r) => ({ ...r, description: r.description || "", mastery: r.type === "Concept" ? r.mastery : null }));
    const edges = q("MATCH (a)-[r]->(b) RETURN a.id AS source, b.id AS target, type(r) AS relation ORDER BY source, target LIMIT $limit", { limit: 2500 }).rows;
    if (!subject) return { nodes: all, edges };
    // Module view: its own nodes, plus concepts from OTHER modules directly linked to them (flagged external).
    const own = new Set(all.filter((n) => n.subjectId === subject || n.id === subject).map((n) => n.id));
    const external = new Set();
    for (const e of edges) {
      for (const [a, b] of [[e.source, e.target], [e.target, e.source]]) {
        if (own.has(a) && !own.has(b) && all.find((n) => n.id === b)?.type === "Concept") external.add(b);
      }
    }
    const keep = new Set([...own, ...external]);
    return {
      nodes: all.filter((n) => keep.has(n.id)).map((n) => ({ ...n, external: external.has(n.id) })),
      edges: edges.filter((e) => keep.has(e.source) && keep.has(e.target))
    };
  }

  function getConceptDetail(id) {
    const concept = findConcept(id);
    if (!concept) return null;
    const side = (pattern) => q(
      `MATCH ${pattern} RETURN o.id AS id, coalesce(o.name, o.title) AS name, labels(o)[0] AS type, type(r) AS relationship ORDER BY name LIMIT $limit`,
      { id, limit: 100 }).rows;
    const related = [
      ...side("(c:Concept {id: $id})<-[r]-(o)").map((r) => ({ ...r, direction: "in" })),
      ...side("(c:Concept {id: $id})-[r]->(o)").map((r) => ({ ...r, direction: "out" }))
    ].filter((r) => r.type !== "Subject");
    const questions = q(
      `MATCH (x:ExamQuestion)-[:TESTS]->(c:Concept {id: $id})
       RETURN x.id AS id, x.title AS title, x.difficulty AS difficulty, x.year AS year ORDER BY year DESC LIMIT $limit`, { id, limit: 50 }).rows;
    return { ...concept, related, questions };
  }

  function findLearningPath(targetId) {
    const target = findConcept(targetId);
    if (!target) return null;
    const chain = q(CHAIN_QUERY, { id: targetId, limit: 100 }).rows
      .map((r) => ({ id: r.id, name: r.name, level: r.level, mastery: r.mastery, depth: num(r.depth) }));
    const steps = [...chain, { id: target.id, name: target.name, level: target.level, mastery: target.mastery, depth: 0 }];
    return { targetId, path: steps.map((s) => s.name), ids: steps.map((s) => s.id), steps, source: "Relate graph traversal (PREREQUISITE_FOR*)" };
  }

  /** The Knowledge Gap Detector. */
  function findGaps(targetId, limit = DEFAULT_LIMIT) {
    const target = findConcept(targetId);
    if (!target) return null;
    const cap = clampLimit(limit);
    const gaps = q(GAP_QUERY, { id: targetId, limit: cap }).rows.map((r) => ({
      id: r.id, name: r.name, level: r.level, mastery: r.mastery, depth: num(r.depth), via: r.via
    }));
    const ids = [targetId, ...gaps.map((g) => g.id)];
    const questionsAtRisk = q(
      `MATCH (x:ExamQuestion)-[:TESTS]->(c:Concept) WHERE c.id IN $ids
       RETURN x.id AS id, x.title AS title, x.year AS year, x.difficulty AS difficulty, collect(c.name) AS tests
       ORDER BY year DESC, id LIMIT $limit`, { ids, limit: cap }).rows;
    return {
      target, gaps, studyOrder: [...gaps.map((g) => g.name), target.name], questionsAtRisk,
      evidence: { engine: "Relate", store: "data/recallmap.rl", query: GAP_QUERY.trim(), params: { id: targetId, limit: cap }, rows: gaps.length }
    };
  }

  /** Exam Mapper: how often each concept is tested, flagging frequent concepts that are not yet "confident". */
  function getExamMap(subject = null) {
    const rows = q(
      `MATCH (c:Concept) WHERE ${IN_SUBJECT("c")}
       OPTIONAL MATCH (x:ExamQuestion)-[:TESTS]->(c)
       OPTIONAL MATCH (s:Subject)-[:CONTAINS]->(c)
       WITH c, s, count(DISTINCT x) AS frequency, collect(DISTINCT x.year) AS years
       RETURN c.id AS id, c.name AS name, s.name AS subjectName, ${M("c")} AS mastery, frequency, years
       ORDER BY frequency DESC, name LIMIT $limit`, { subject, limit: 300 }).rows;
    const concepts = rows.map((r, i) => {
      const frequency = num(r.frequency);
      const high = frequency >= HIGH_FREQUENCY;
      return { rank: i + 1, id: r.id, name: r.name, subjectName: r.subjectName, mastery: r.mastery, frequency,
        years: [...r.years].sort().reverse(), highFrequency: high, atRisk: high && r.mastery !== "confident" };
    });
    const totals = q(
      `MATCH (x:ExamQuestion) WHERE ${IN_SUBJECT("x")}
       RETURN count(x) AS total, sum(CASE WHEN NOT (x)-[:TESTS]->() THEN 1 ELSE 0 END) AS unmapped`, { subject }).rows[0];
    return { concepts, highFrequencyThreshold: HIGH_FREQUENCY, totalQuestions: num(totals.total), unmappedQuestions: num(totals.unmapped || 0) };
  }

  /**
   * Priority Study Plan. score = 3*examFrequency + 2*dependents + 4*readyNow + 1*alreadyLearning, then ordered
   * greedily so a concept never appears before an unfinished prerequisite from the same plan.
   */
  function getStudyPlan(subject = null, limit = 15) {
    const W = PLAN_WEIGHTS;
    const rows = q(
      `MATCH (c:Concept) WHERE ${M("c")} <> 'confident' AND ${IN_SUBJECT("c")}
       OPTIONAL MATCH (x:ExamQuestion)-[:TESTS]->(c)
       WITH c, count(DISTINCT x) AS examFreq, collect(DISTINCT x.year) AS years
       OPTIONAL MATCH (c)-[:PREREQUISITE_FOR*1..${MAX_DEPTH}]->(d:Concept) WHERE ${M("d")} <> 'confident'
       WITH c, examFreq, years, count(DISTINCT d) AS dependents
       OPTIONAL MATCH (p:Concept)-[:PREREQUISITE_FOR]->(c) WHERE ${M("p")} <> 'confident'
       OPTIONAL MATCH (s:Subject)-[:CONTAINS]->(c)
       RETURN c.id AS id, c.name AS name, ${M("c")} AS mastery, s.name AS subjectName, examFreq, years, dependents,
              collect(DISTINCT p.id) AS openIds, collect(DISTINCT p.name) AS openNames
       ORDER BY name LIMIT $limit`, { subject, limit: 500 }).rows;

    const items = rows.map((r) => {
      const examFreq = num(r.examFreq), dependents = num(r.dependents), ready = r.openIds.length === 0;
      const score = W.examFrequency * examFreq + W.dependents * dependents + (ready ? W.readyNow : 0) + (r.mastery === "learning" ? W.alreadyLearning : 0);
      const why = [];
      if (examFreq) why.push(`Tested in ${examFreq} past question${examFreq > 1 ? "s" : ""} (${[...r.years].sort().reverse().join(", ")})`);
      if (dependents) why.push(`${dependents} concept${dependents > 1 ? "s" : ""} you haven't mastered build on it`);
      if (!examFreq && !dependents) why.push("No linked exam questions and nothing builds on it yet");
      why.push(ready ? "no unfinished prerequisites, so you can start now" : `first finish: ${r.openNames.join(", ")}`);
      return { id: r.id, name: r.name, mastery: r.mastery, subjectName: r.subjectName, examFreq, dependents, ready, score, openIds: r.openIds, reason: why.join("; ") + "." };
    });

    // Greedy topological ordering by score.
    const inPlan = new Set(items.map((i) => i.id));
    const done = new Set(), ordered = [];
    let pool = [...items];
    while (pool.length) {
      let avail = pool.filter((i) => i.openIds.every((p) => !inPlan.has(p) || done.has(p)));
      if (!avail.length) avail = pool;                       // defensive: cannot happen while the graph has no loops
      avail.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
      const next = avail[0];
      ordered.push(next); done.add(next.id); pool = pool.filter((i) => i !== next);
    }
    return { weights: W, items: ordered.slice(0, clampLimit(limit, 15, 100)).map(({ openIds, ...rest }, i) => ({ rank: i + 1, ...rest })), totalCandidates: items.length };
  }

  // ---------- CSV / JSON import ----------
  /**
   * Validates and (unless dryRun) writes concepts, prerequisites and questions. Rows that fail are skipped and
   * reported; valid rows still import. A dry run does the same work inside a transaction and rolls it back, so
   * the preview is exactly what a commit would do, including loop checks.
   */
  function importRecords({ format, kind, content, subjectId, source, dryRun = true }) {
    const parsed = parseRecords({ format, kind, content });
    const subject = resolveSubject(subjectId);
    const label = text(source || "import", "Source label", 80);
    const sourceTag = `import: ${label}`;
    const importedAt = new Date().toISOString();
    const report = [];
    const counts = { conceptsNew: 0, conceptsDuplicate: 0, conceptsError: 0, prerequisitesAdded: 0, prerequisitesError: 0, questionsNew: 0, questionsDuplicate: 0, questionsError: 0, testsLinks: 0 };
    const add = (kindName, labelText, status, message = "") => report.push({ kind: kindName, label: labelText, status, message });

    conn.begin();
    try {
      const byName = new Map(q("MATCH (c:Concept) RETURN toLower(c.name) AS n, c.id AS id").rows.map((r) => [r.n, r.id]));
      const created = [];                                         // { row, id }
      for (const row of parsed.concepts) {
        const lbl = row.name || "(no name)";
        try {
          const name = text(row.name, "Name", 80), description = text(row.description, "Description", 500, { required: false });
          const level = oneOf(row.level, LEVELS, "Level");
          if (byName.has(name.toLowerCase())) { counts.conceptsDuplicate++; add("concept", name, "duplicate", "Already exists; skipped."); continue; }
          const id = insertConcept({ name, description, level, subjectId: subject, source: sourceTag, importedAt });
          byName.set(name.toLowerCase(), id); created.push({ row, id, name });
          counts.conceptsNew++; add("concept", name, "new");
        } catch (e) { if (!(e instanceof ValidationError)) throw e; counts.conceptsError++; add("concept", lbl, "error", e.message); }
      }
      for (const { row, id, name } of created) {
        for (const pName of row.prerequisites) {
          const pid = byName.get(pName.toLowerCase());
          try {
            if (!pid) throw new ValidationError(`Unknown prerequisite "${pName}".`);
            if (linkPrerequisite(pid, id) === "added") { counts.prerequisitesAdded++; add("prerequisite", `${pName} → ${name}`, "new"); }
          } catch (e) { if (!(e instanceof ValidationError)) throw e; counts.prerequisitesError++; add("prerequisite", `${pName} → ${name}`, "error", e.message); }
        }
      }
      const seen = new Set(q("MATCH (x:ExamQuestion) RETURN toLower(x.title) + '|' + x.year AS k").rows.map((r) => r.k));
      for (const row of parsed.questions) {
        const lbl = row.title || "(no title)";
        try {
          const title = text(row.title, "Question", 300), yr = year(row.year), difficulty = oneOf(row.difficulty, DIFFICULTIES, "Difficulty");
          if (!row.tests.length) throw new ValidationError("Question must test at least one concept.");
          const ids = row.tests.map((n) => { const cid = byName.get(n.toLowerCase()); if (!cid) throw new ValidationError(`Unknown concept "${n}".`); return cid; });
          const key = `${title.toLowerCase()}|${yr}`;
          if (seen.has(key)) { counts.questionsDuplicate++; add("question", title, "duplicate", "Already recorded for that year; skipped."); continue; }
          seen.add(key);
          const id = newId("eq");
          q("CREATE (:ExamQuestion {id: $id, title: $title, year: $year, difficulty: $difficulty, source: $source, importedAt: $importedAt})", { id, title, year: yr, difficulty, source: sourceTag, importedAt });
          q("MATCH (s:Subject {id: $subject}), (x:ExamQuestion {id: $id}) MERGE (s)-[:CONTAINS]->(x)", { subject, id });
          q("UNWIND $ids AS cid MATCH (x:ExamQuestion {id: $id}), (c:Concept {id: cid}) MERGE (x)-[:TESTS]->(c)", { ids: [...new Set(ids)], id });
          counts.questionsNew++; counts.testsLinks += new Set(ids).size; add("question", title, "new");
        } catch (e) { if (!(e instanceof ValidationError)) throw e; counts.questionsError++; add("question", lbl, "error", e.message); }
      }
      if (dryRun) conn.rollback(); else conn.commit();
    } catch (err) { try { conn.rollback(); } catch { /* ignore */ } throw err; }
    if (!dryRun) db.checkpoint();
    return { committed: !dryRun, source: sourceTag, counts, rows: report.slice(0, 300), rowsTruncated: report.length > 300 };
  }

  // ---------- study assistant (deterministic, graph-grounded, no LLM) ----------
  function pickConcept(question) {
    const textQ = question.toLowerCase();
    let best = null;
    for (const c of getConcepts(null, 500)) {
      const name = c.name.toLowerCase();
      let score = 0;
      if (textQ.includes(name)) score = 100 + name.length;
      else score = name.split(/\s+/).filter((w) => w.length > 3).filter((w) => textQ.includes(w)).length;
      if (score > 0 && (!best || score > best.score)) best = { concept: c, score };
    }
    return best?.concept || null;
  }
  function askGraph(question) {
    const focus = pickConcept(question);
    if (!focus) {
      const o = getOverview();
      return { answer: `No concept in the graph matches that question. The graph currently holds ${o.concepts} concepts, ${o.questions} exam questions and ${o.relationships} relationships. Try naming a concept, for example "heap trees".`, evidence: { graphBacked: true, matchedConcept: null } };
    }
    const detail = getConceptDetail(focus.id), gapInfo = findGaps(focus.id);
    const wantsPrereqs = /\b(before|prerequisite|prereq|first|need|require|learn)\b/i.test(question);
    const lines = [`${focus.name}: ${focus.description}`];
    if (wantsPrereqs) lines.push(gapInfo.gaps.length
      ? `Study these first, in order: ${gapInfo.studyOrder.slice(0, -1).join(" → ")}, then ${focus.name}.`
      : `The graph shows no unfinished prerequisites for ${focus.name}.`);
    lines.push(`Connected in the graph: ${detail.related.map((r) => `${r.name} (${r.relationship.toLowerCase().replaceAll("_", " ")})`).join(", ") || "nothing recorded"}.`);
    lines.push(detail.questions.length ? `Exam questions that test it:\n${detail.questions.map((x) => `• ${x.title} (${x.year}, ${x.difficulty})`).join("\n")}` : "No exam questions are linked to this concept yet.");
    return { answer: lines.join("\n\n"), evidence: { graphBacked: true, concept: focus.name, relatedCount: detail.related.length, questionCount: detail.questions.length, gapCount: gapInfo.gaps.length } };
  }

  return {
    storePath, isEmpty, seed, reset, counts, checkpoint: () => db.checkpoint(),
    listSubjects, createSubject, updateSubject, deleteSubject,
    getOverview, getConcepts, getGraph, getConceptDetail, findLearningPath, findGaps, getExamMap, getStudyPlan,
    addConcept, updateConcept, deleteConcept, setMastery, wouldCreateCycle,
    listQuestions, addQuestion, updateQuestion, deleteQuestion,
    importRecords, askGraph,
    close: () => { try { conn.close(); } catch { /* ignore */ } db.close(); }
  };
}
