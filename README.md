# RecallMap
A multi-module study tool that finds the prerequisites you're missing before the exam, by connecting concepts, prerequisites and past-paper questions in an embedded Relate graph.

![Dashboard](docs/screenshots/dashboard.png)

| Knowledge graph | Graph study coach |
|---|---|
| ![Knowledge graph with prerequisite gaps](docs/screenshots/graph.png) | ![Graph coach answering an exam-readiness question](docs/screenshots/coach.png) |

![Exam mapper ranking concepts by past-paper frequency](docs/screenshots/exam-map.png)

## Verify in 60 seconds

```bash
npm install
npm test          # expected: 4 files, 62 tests passed
npm run inspect   # read the Relate store directly (stop the API first)
npm start         # open http://localhost:5173
```

`npm run inspect` opens `data/recallmap.rl` read-only and prints node and
relationship totals, a per-label and per-type breakdown, the modules, and the
longest prerequisite chain. Relate permits only one writer per store, so stop
the API before running it (or read the same totals from `/api/health`).

Expected current store: **27 nodes, 62 relationships** — 2 modules, 15 concepts,
9 past questions, 1 study note. The demo data is **synthetic**; mastery levels
are set to tell a realistic mid-semester story (5 confident, 5 learning,
5 not started).

## Use case

Students revise topics as isolated lists, so they discover too late what a topic depends on, and which of those foundations the exam keeps testing. RecallMap models each module as a graph and answers questions that need several hops: *"For this concept, which prerequisites do I still not know, which past questions are at risk, and what should I study next?"*

The relationships that matter:

- `PREREQUISITE_FOR` (concept to concept, allowed across modules). Walking it transitively finds gaps, orders the learning path and the study plan, and is checked for loops before every write.
- `TESTS` (exam question to concept). Counting it ranks concepts by how often past papers test them.
- `CONTAINS` (module to concept, question or note). Scopes every page to a module.
- `EXPLAINS`, `HAS_VARIANT`, `LEADS_TO`, `USED_BY`, `USED_IN`, `CONTRASTS_WITH` add context to the explorer.

A gap is a transitive prerequisite of the selected concept that you have not marked **confident**, reachable through a chain of unfinished concepts. Mastery has three levels: not started, learning, confident. Only confident cuts the chain.

## How it uses Relate

- **Mode:** single file (`data/recallmap.rl`), embedded in the Express server through `@relate/relate`.
- **Why this mode:** persistence for judges to inspect. The whole graph is one portable file that survives restarts and can be opened read-only with the Relate CLI.
- **What the graph models:** Subjects (modules), Concepts, Prerequisites, Exams (`Subject`, `Concept`, `ExamQuestion`, `StudyNote` nodes joined by the relationships above).

Relate API used (checked against the installed package's `index.d.ts`): `Database.open(path)`, `db.connect()`, `conn.query(cypher, params)` with `$parameters` only, `conn.begin()/commit()/rollback()`, `db.checkpoint()`, `db.close()`. The React app never imports Relate; it only calls the Express REST endpoints. All graph logic is parameterised Cypher in `server/graph.js`.

Annotated copies of the four traversals that matter most (gap detection, loop check, exam frequency, priority plan) are in [`docs/CYPHER.md`](docs/CYPHER.md).

What each feature asks the graph:

| Feature | Graph work |
|---|---|
| Knowledge Gap Detector | variable-length `PREREQUISITE_FOR*` traversal with an `ALL(...)` filter on mastery |
| Exam Mapper | `count(DISTINCT question)` over `TESTS`, per concept |
| Study Plan | exam frequency, count of unfinished dependents (`PREREQUISITE_FOR*`) and open prerequisites, then a prerequisite-safe ordering |
| Loop check | a path query from the new target back to the new source before any edge is written |
| Module progress | `CONTAINS` plus mastery counts per module |
| Graph study coach | keyword intent recognition over the same gap, exam-map, plan and overview queries; every number comes from the graph |
| Import | one transaction; a preview runs it and rolls back |

## Setup and run

Prerequisites: Node.js 20 or 22 LTS recommended (tested on Node 26), and npm. The XAMPP deployment also needs XAMPP's Apache.

### Quick start (development)

```bash
npm install
npm start
```

Open http://localhost:5173. The first start seeds a small **synthetic** demo (Data Structures and Java OOP, with one cross-module prerequisite: Arrays to Java Collections) into `data/recallmap.rl`. Select **Heap Trees** on the Knowledge graph page to see its missing prerequisites and the exam questions at risk.

### Run at http://localhost/Recall_Map/ (XAMPP)

This checkout is installed at `C:\xampp\htdocs\Recall_Map` and is served by XAMPP Apache, with the Express API reverse-proxied so the browser only talks to `localhost/Recall_Map`.

One-time build:

```bash
npm install
npm run build
```

Apache reads `C:\xampp\apache\conf\extra\httpd-recallmap.conf` (included from `httpd.conf`). It aliases `/Recall_Map/` to the Vite build in `dist/` and proxies `/Recall_Map/api/*` to the Express server on `http://127.0.0.1:3002/api/*`. `mod_proxy_http` was enabled for this; a backup of the original `httpd.conf` is at `C:\xampp\apache\conf\httpd.conf.recallmap.bak`.

Start the API and Apache, then open http://localhost/Recall_Map/:

```bash
npm run serve
C:\xampp\apache\bin\httpd.exe
```

Or run `start-recallmap.bat`, which starts both and opens the page. Port 3002 is used because `npm start` uses 3001 for development. Re-run `npm run build` after frontend changes. Stop this API before `npm run seed` or `npm run seed:reset`, because Relate allows one writer per store.

Pages: Dashboard (module progress), Knowledge graph, Exam mapper (rankings and past-paper CRUD), Study plan, Manage (modules and concepts), Import (CSV/JSON with preview).

**Working in more than one module.** Click **New module** in the top bar (or on the Dashboard) to create a separate knowledge graph, then add concepts under Manage or import a CSV/JSON file into it. A new module starts as an empty container: it creates only a `Subject` node. The graph itself is built when you add `Concept` nodes, link prerequisites and attach `ExamQuestion` nodes. The Manage page shows this onboarding when a module has no concepts yet. The module filter in the top bar scopes the dashboard, knowledge graph, exam mapper, study plan, Manage and Import. Prerequisites can still point across modules: when a concept in one module needs a concept in another, it appears as a dashed node and as a gap. Every dashboard and coach answer respects the selected module.

**Graph study coach.** The floating **Graph study coach** (bottom right) is a chatbox over your graph. It recognises questions about exam readiness, strengths, weak spots, prerequisites, past-paper frequency, the study plan and general graph questions, then answers from parameterised Relate queries. It also understands module names in the question (for example "Am I ready for the Java OOP exam?") and can jump to a concept from a suggestion chip. There is no external model or API key: answers are deterministic and cite the store, node count and relationship count.

The coach is also a small REST API, so another agent or script can use the same graph-grounded answers:

```bash
curl -s http://localhost:3002/api/assistant \
  -H "Content-Type: application/json" \
  -d '{"message":"Am I ready for the exam?","subjectId":"ds"}'
```

It returns `intent`, `answer`, `chips` (suggested follow-ups with `message` or `conceptId`) and `evidence` (the query results behind the answer). Valid `intent` values include `readiness`, `strengths`, `weaknesses`, `exam-frequency`, `study-next`, `explain`, `prerequisites` and `help`.

```bash
npm test               # 62 tests against real temporary Relate stores
npm run inspect        # read data/recallmap.rl (stop the API first)
npm run seed           # additive: adds missing demo nodes, keeps all other data
npm run seed:reset     # DESTRUCTIVE: wipes the store, then reseeds
```

Stop the server before `seed` or `seed:reset`: Relate allows one writer process per store.

Upgrading an older store: start the app once. Concepts that only had the old yes/no `mastered` flag are converted to a mastery level automatically. Run `npm run seed` to add the Java demo module.

### Import formats

JSON: `{ "concepts": [{ "name", "description", "level", "prerequisites": ["Name"] }], "questions": [{ "title", "year", "difficulty", "tests": ["Concept name"] }] }`

CSV (choose Concepts or Exam questions in the UI): header `name,description,level,prerequisites` or `title,year,difficulty,tests`; separate several names with `;`. Prerequisites and tested concepts are matched by name, against existing concepts or the same file. Duplicates are skipped, rows with errors are skipped and reported, and every imported node stores `source: "import: <your label>"`.

## Where the data lives

`data/recallmap.rl` in this repo. Inspect it read-only (stop the server first, or use a copy):

```bash
npm run inspect        # totals, node/relationship breakdown, modules, longest chain
```

## Ownership and license

RecallMap is original work by the RecallMap author, first published in 2026 under the MIT license (`LICENSE`). The stable Work ID **RM-2026-7F3A9C2E** appears in the app footer, in `index.html` metadata, on every API response as `X-RecallMap-Work-ID`, and in `/api/health`. Keep the `LICENSE`, `NOTICE` and visible footer attribution when you deploy or fork the project.

This is attribution, not technical copy protection. A public web app can always be copied; the MIT notice, the public commit history and the Work ID are what establish authorship. Do not add an access-key gate to a hackathon submission: judges must be able to clone and run it without asking you for anything.

## Judging notes

- GitHub topic required by the hackathon: `relate` (set it under the repository's About settings).
- All demo content is synthetic and labelled as such. There is no LLM: the Graph study coach recognises keywords and answers by running parameterised Cypher, so it cannot invent a concept or a score.
- Limits: gap, path and plan traversals walk chains up to 8 links deep; the loop check walks 25. Deleting a concept leaves exam questions in place with that link removed. Deleting a module deletes its concepts, questions and notes.
- Single-user local deployment: Apache serves the built app at `http://localhost/Recall_Map/` and proxies the API to Express on port 3002. No authentication, multiple users or internet hosting.
- Demo script: see `DEMO.md`.
- `npm audit` reports 6 advisories, all in **dev-only** tooling (`vitest` and the old `vite`/`esbuild` copies it nests). `npm audit --omit=dev` reports **0 vulnerabilities**; none of that tooling is shipped or reachable at runtime.
- `npm install` on npm 11 warns that 4 install scripts are not on the `allowScripts` list. Nothing is missing: `esbuild` and `koffi` ship prebuilt binaries as optional packages, so build and tests work without those scripts.
