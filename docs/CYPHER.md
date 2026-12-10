# Cypher cookbook

Every query below is the parameterised Cypher that actually runs in
`server/graph.js`. Values marked `$name` are passed as parameters; no user text
is ever concatenated into a query. All queries run on the embedded Relate store
at `data/recallmap.rl`.

## 1. Knowledge gap detector

A *gap* is a prerequisite of the target that is reachable through a chain of
concepts that are **not confident**. Marking a concept confident cuts the chain,
so the result shrinks as you study.

```cypher
MATCH p = (pre:Concept)-[:PREREQUISITE_FOR*1..8]->(t:Concept {id: $id})
WHERE ALL(n IN nodes(p) WHERE n.id = $id OR coalesce(n.mastery, 'not_started') <> 'confident')
WITH pre, p ORDER BY length(p)
WITH pre, collect(p)[0] AS shortest, max(length(p)) AS depth
RETURN pre.id AS id, pre.name AS name, pre.level AS level,
       coalesce(pre.mastery, 'not_started') AS mastery, depth,
       [n IN nodes(shortest) | n.name] AS via
ORDER BY depth DESC, name
LIMIT $limit
```

Why it is graph-native: a relational schema would need a recursive CTE plus an
extra filter on every intermediate row. Relate walks the path once and returns
the shortest chain to each gap.

## 2. Loop check before writing a prerequisite

Before inserting `from -[:PREREQUISITE_FOR]-> to`, ask whether `to` already
leads back to `from`. If it does, the edge would create a cycle.

```cypher
MATCH p = (:Concept {id: $to})-[:PREREQUISITE_FOR*1..25]->(:Concept {id: $from})
RETURN count(p) AS n
```

A non-zero `n` rejects the write with a validation error. This is why study-plan
ordering can assume an acyclic prerequisite graph.

## 3. Exam frequency and at-risk concepts

`TESTS` edges connect past-paper questions to the concepts they examine.
Counting them ranks concepts and flags frequent topics that are still not
confident.

```cypher
MATCH (c:Concept)
OPTIONAL MATCH (x:ExamQuestion)-[:TESTS]->(c)
OPTIONAL MATCH (s:Subject)-[:CONTAINS]->(c)
WITH c, s, count(DISTINCT x) AS frequency, collect(DISTINCT x.year) AS years
RETURN c.id AS id, c.name AS name, s.name AS subjectName,
       coalesce(c.mastery, 'not_started') AS mastery, frequency, years
ORDER BY frequency DESC, name
LIMIT $limit
```

`atRisk = frequency >= 2 AND mastery <> 'confident'` is applied in JavaScript so
the threshold stays a documented constant (`HIGH_FREQUENCY`).

## 4. Priority study plan

The score blends exam frequency, how many unfinished concepts depend on this
one, whether it can be started now, and whether it is already in progress:

```
score = 3 * examFrequency + 2 * dependents + 4 * readyNow + 1 * alreadyLearning
```

```cypher
MATCH (c:Concept)
WHERE coalesce(c.mastery, 'not_started') <> 'confident'
OPTIONAL MATCH (x:ExamQuestion)-[:TESTS]->(c)
WITH c, count(DISTINCT x) AS examFreq, collect(DISTINCT x.year) AS years
OPTIONAL MATCH (c)-[:PREREQUISITE_FOR*1..8]->(d:Concept)
WHERE coalesce(d.mastery, 'not_started') <> 'confident'
WITH c, examFreq, years, count(DISTINCT d) AS dependents
OPTIONAL MATCH (p:Concept)-[:PREREQUISITE_FOR]->(c)
WHERE coalesce(p.mastery, 'not_started') <> 'confident'
OPTIONAL MATCH (s:Subject)-[:CONTAINS]->(c)
RETURN c.id AS id, c.name AS name, coalesce(c.mastery, 'not_started') AS mastery,
       s.name AS subjectName, examFreq, years, dependents,
       collect(DISTINCT p.id) AS openIds, collect(DISTINCT p.name) AS openNames
ORDER BY name
LIMIT $limit
```

The greedy topological sort that turns these rows into a prerequisite-safe order
lives in `getStudyPlan()`; the query supplies the scores and the open
prerequisite ids.

## Running these yourself

```bash
npm run inspect        # totals, modules and the longest prerequisite chain
npm test               # 62 tests, including these traversals on temporary stores
```

The API exposes the same work at `/api/graph`, `/api/exam-map`,
`/api/study-plan`, `/api/concepts/:id/gaps` and `/api/assistant`, and every
response includes `evidence` (the query text and its parameters) where a number
is shown in the UI.
