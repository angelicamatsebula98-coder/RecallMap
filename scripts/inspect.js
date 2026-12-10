// Read-only inspection of the persistent Relate store.
//
//   npm run inspect
//
// Opens data/recallmap.rl with Database.open(path, { readOnly: true }), which
// Relate allows even while the API server holds the single writer lease. It
// prints the same node/relationship totals as /api/health plus the module
// breakdown and the longest prerequisite chain, so a reviewer can confirm the
// graph really is stored in Relate without installing a CLI.
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { Database } from "@relate/relate";

const here = path.dirname(fileURLToPath(import.meta.url));
const STORE = path.resolve(here, "../data/recallmap.rl");

if (!fs.existsSync(STORE)) {
  console.error(`No Relate store at ${STORE}. Run "npm run seed" first.`);
  process.exit(1);
}

// Relate allows one writer per store. If the API server is running it holds
// that lease, so the live file is locked (Windows refuses even a read) and the
// only honest options are to stop the server or inspect through the API.
let db;
try {
  db = Database.open(STORE, { readOnly: true });
} catch (err) {
  if (!/locked|busy/i.test(String(err.message))) throw err;
  console.error(`The store is held by the running API (Relate allows one writer).`);
  console.error(`Stop the server, then run "npm run inspect" again.`);
  console.error(`Or leave it running and use: curl http://localhost:3002/api/health`);
  process.exit(2);
}
const conn = db.connect();
const rows = (cypher, params) => conn.query(cypher, params).rows;
const one = (cypher, params) => rows(cypher, params)[0];

try {
  const nodes = Number(one("MATCH (n) RETURN count(n) AS n").n);
  const relationships = Number(one("MATCH ()-[r]->() RETURN count(r) AS n").n);

  console.log("RecallMap store inspection (read-only)");
  console.log(`Store:          ${STORE}`);
  console.log(`Size:           ${(fs.statSync(STORE).size / 1024).toFixed(1)} KB`);
  console.log(`Nodes:          ${nodes}`);
  console.log(`Relationships:  ${relationships}`);

  console.log("\nNodes by label");
  for (const label of ["Subject", "Concept", "ExamQuestion", "StudyNote"]) {
    const n = Number(one(`MATCH (n:${label}) RETURN count(n) AS n`).n);
    console.log(`  ${label.padEnd(14)} ${n}`);
  }

  console.log("\nRelationships by type");
  for (const r of rows("MATCH ()-[r]->() RETURN type(r) AS type, count(r) AS n ORDER BY n DESC")) {
    console.log(`  ${String(r.type).padEnd(20)} ${Number(r.n)}`);
  }

  console.log("\nModules");
  const modules = rows(`
    MATCH (s:Subject)
    OPTIONAL MATCH (s)-[:CONTAINS]->(c:Concept)
    RETURN s.name AS name, count(c) AS concepts,
           sum(CASE WHEN c.mastery = 'confident' THEN 1 ELSE 0 END) AS confident
    ORDER BY s.name`);
  const questions = new Map(rows(`
    MATCH (s:Subject)-[:CONTAINS]->(q:ExamQuestion)
    RETURN s.name AS name, count(q) AS n`).map((r) => [r.name, Number(r.n)]));
  for (const m of modules) {
    console.log(`  ${String(m.name).padEnd(20)} ${Number(m.concepts)} concepts, ${Number(m.confident)} confident, ${questions.get(m.name) || 0} past questions`);
  }

  console.log("\nLongest prerequisite chain");
  const chain = rows(`
    MATCH p = (:Concept)-[:PREREQUISITE_FOR*1..8]->(:Concept)
    RETURN [n IN nodes(p) | n.name] AS names, length(p) AS depth
    ORDER BY depth DESC, names LIMIT 1`)[0];
  console.log(chain ? `  ${chain.names.join("  ->  ")}  (${Number(chain.depth)} hops)` : "  No prerequisite links yet.");

  console.log("\nThis data is synthetic demo content plus any changes made in the app.");
} finally {
  try { conn.close(); } catch { /* already closed */ }
  db.close();
}
