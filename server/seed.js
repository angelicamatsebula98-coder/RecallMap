// npm run seed         -> additive, idempotent: adds missing demo nodes, keeps everything else
// npm run seed:reset   -> DESTRUCTIVE: wipes the whole store, then reseeds
// Stop the API server first: Relate allows one writer process per store.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createGraph } from "./graph.js";

const STORE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../data/recallmap.rl");
const reset = process.argv.includes("--reset");

let graph;
try { graph = createGraph(STORE); }
catch (err) { console.error(`Could not open ${STORE}: ${err.message}\nIs the API server still running?`); process.exit(1); }

try {
  if (reset) console.log("RESET: deleting all nodes and relationships in", STORE);
  console.log(reset ? graph.reset() : graph.seed());
} finally {
  graph.close();
}
