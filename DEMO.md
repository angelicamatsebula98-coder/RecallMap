# 2-minute demo script

Open http://localhost/Recall_Map/ (start it with `start-recallmap.bat` or `npm run serve` plus Apache). The API and the single-file Relate store are already running for this walkthrough.

1. **0:00 Problem (10s).** "Students learn topics in isolation and find missing foundations at exam time. RecallMap puts each module in a Relate graph."
2. **0:10 Dashboard (10s).** Show module progress bars (Data Structures, Java OOP). "Everything here is read from one file, `data/recallmap.rl`."
3. **0:20 Your own module (20s).** Click **New module** in the top bar, name it (for example "Networks"), and create it. The workspace scopes to the new module, ready for concepts or a CSV/JSON import. Delete it again or switch back to **All modules**.
4. **0:40 Gap detection (25s).** Knowledge graph, click **Heap Trees**. "Missing prerequisites, deepest first, with the chain for each, and the exam questions at risk." Click *Show the Cypher query*.
5. **1:05 Cross-module link (10s).** Click **Java Collections**. "Arrays from a different module shows up as a gap."
6. **1:15 Mastery changes the answer (10s).** Mark Binary Trees **Confident**: the chain below it disappears. Open **Exam mapper**: Heap Trees is flagged high-frequency and not confident.
7. **1:25 Study plan (10s).** "Ranked by past-paper frequency, how much builds on it, and whether I can start now, with a reason from the graph."
8. **1:35 Graph study coach (20s).** Open the floating coach. Ask **Am I ready for the exam?** Show the readiness score, exam coverage, strengths, blockers and study-next chain. Click a concept chip to jump to it in the graph. "No external model: every number is computed from Relate."
9. **1:55 Close (5s).** "A gap is a multi-hop question across prerequisites and exams. One traversal answers it, and the coach talks to the same graph."
