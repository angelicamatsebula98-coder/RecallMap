# 2-minute demo script

Open http://localhost/Recall_Map/ (start it with `start-recallmap.bat` or `npm run serve` plus Apache). The API and the single-file Relate store are already running for this walkthrough.

1. **0:00 Problem (10s).** "Students learn topics in isolation and find missing foundations at exam time. RecallMap puts each module in a Relate graph."
2. **0:10 Dashboard (15s).** Show module progress bars (Data Structures, Java OOP). "Everything here is read from one file, `data/recallmap.rl`."
3. **0:25 Gap detection (30s).** Knowledge graph, click **Heap Trees**. "Four missing prerequisites, deepest first, with the chain for each, and the exam questions at risk." Click *Show the Cypher query*.
4. **0:55 Cross-module link (15s).** Click **Java Collections**. "Arrays from a different module shows up as a gap."
5. **1:10 Mastery changes the answer (15s).** Mark Binary Trees **Confident**: the chain below it disappears. Open **Exam mapper**: Heap Trees is flagged high-frequency and not confident.
6. **1:25 Study plan (15s).** "Ranked by past-paper frequency, how much builds on it, and whether I can start now, with a reason from the graph."
7. **1:40 Your own module (15s).** Import page: Load example, Preview, Confirm. Try to make Arrays depend on Java Collections: rejected as a loop.
8. **1:55 Close (5s).** "A gap is a multi-hop question across prerequisites and exams. One traversal answers it."
