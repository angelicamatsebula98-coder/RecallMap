import path from "node:path";
import { fileURLToPath } from "node:url";
import { createGraph } from "./graph.js";
import { createApp } from "./app.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const STORE = path.resolve(here, "../data/recallmap.rl");
const PORT = Number(process.env.PORT) || 3001;

let graph;
try {
  graph = createGraph(STORE);
} catch (err) {
  console.error(`Could not open the Relate store at ${STORE}:\n  ${err.message}`);
  console.error("Relate allows one writer process per store. Stop any other RecallMap server or seed script and try again.");
  process.exit(1);
}

// Seed ONLY an empty store, so existing and user-created data is never touched.
if (graph.isEmpty()) console.log("Empty store — seeded synthetic demo data:", graph.seed());
else console.log("Existing Relate store kept as-is:", graph.counts());

const server = createApp(graph).listen(PORT, () => console.log(`RecallMap API on http://localhost:${PORT}  (store: ${STORE})`));
server.on("error", (err) => { console.error(err.code === "EADDRINUSE" ? `Port ${PORT} is already in use.` : err.message); graph.close(); process.exit(1); });

function shutdown() {
  server.close();
  graph.close(); // checkpoints the store and releases the writer lock
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
