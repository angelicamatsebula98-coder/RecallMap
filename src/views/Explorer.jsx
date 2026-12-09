import React, { useEffect, useMemo, useState } from "react";
import { ChevronRight, CircleHelp, FileQuestion, GitBranch, Search, ShieldAlert, Sparkles, Target } from "lucide-react";
import { request, send, pretty } from "../api.js";
import { MasteryControl, Empty } from "../ui.jsx";

export default function Explorer({ graph, concepts, selected, setSelected, version, act, setError }) {
  const [detail, setDetail] = useState(null);
  const [gaps, setGaps] = useState(null);
  const [path, setPath] = useState(null);
  const [showQuery, setShowQuery] = useState(false);
  const [question, setQuestion] = useState("What should I learn before heap trees?");
  const [answer, setAnswer] = useState(null);

  useEffect(() => {
    if (!selected) { setDetail(null); setGaps(null); setPath(null); return; }
    Promise.all([request(`/concepts/${selected}`), request(`/concepts/${selected}/gaps`), request(`/learning-path/${selected}`)])
      .then(([d, g, p]) => { setDetail(d); setGaps(g); setPath(p); })
      .catch((e) => setError(e.message));
  }, [selected, version]);

  const nodes = useMemo(() => graph.nodes.filter((n) => n.type !== "Subject"), [graph]);
  const edges = useMemo(() => graph.edges.filter((e) => e.relation !== "CONTAINS"), [graph]);
  const gapIds = useMemo(() => new Set(gaps?.gaps.map((g) => g.id) || []), [gaps]);
  const connected = useMemo(() => new Set(edges.filter((e) => e.source === selected || e.target === selected).flatMap((e) => [e.source, e.target])), [edges, selected]);
  const clickable = useMemo(() => new Set(concepts.map((c) => c.id)), [concepts]);

  const positions = useMemo(() => {
    const coords = {};
    const ring = (list, rx, ry, offset) => list.forEach((n, i) => {
      const a = (Math.PI * 2 * i) / Math.max(list.length, 1) - Math.PI / 2 + offset;
      coords[n.id] = { x: 380 + Math.cos(a) * rx, y: 270 + Math.sin(a) * ry };
    });
    ring(nodes.filter((n) => n.type === "Concept"), 250, 150, 0);
    ring(nodes.filter((n) => n.type !== "Concept"), 358, 240, 0.25);
    return coords;
  }, [nodes]);

  const setMastery = (id, level) => act(() => request(`/concepts/${id}/mastery`, send("POST", { level })));
  async function ask(e) { e.preventDefault(); try { setAnswer(await request("/ask", send("POST", { question }))); } catch (err) { setError(err.message); } }

  if (!concepts.length) return <Empty>No concepts in this view yet. Add one under Manage, or import a CSV/JSON file.</Empty>;
  return <>
    <section className="content-grid">
      <div className="panel graph-panel">
        <div className="panel-head"><div><span className="eyebrow">EXPLORE</span><h2>Knowledge graph</h2><p>Select a concept. Amber = gap for it. Dashed = from another module.</p></div></div>
        <div className="graph-wrap">
          <svg viewBox="0 0 760 540" role="group" aria-label="Knowledge graph of concepts, exam questions and notes">
            {edges.map((e, i) => {
              const a = positions[e.source], b = positions[e.target]; if (!a || !b) return null;
              const hot = e.source === selected || e.target === selected;
              return <g key={i} opacity={hot ? 1 : 0.3}><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={`edge ${e.relation === "PREREQUISITE_FOR" ? "prereq" : ""} ${hot ? "hot" : ""}`} />{hot && <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 5} className="edge-label">{pretty(e.relation)}</text>}</g>;
            })}
            {nodes.map((n) => {
              const p = positions[n.id]; if (!p) return null;
              const chosen = selected === n.id, gap = gapIds.has(n.id), dim = !chosen && !gap && !connected.has(n.id), click = clickable.has(n.id);
              return <g key={n.id} className="node" opacity={dim ? 0.45 : 1} role={click ? "button" : undefined} tabIndex={click ? 0 : -1}
                aria-label={`${n.type}: ${n.label}${gap ? " (gap)" : ""}${n.external ? " (other module)" : ""}`}
                onClick={() => click && setSelected(n.id)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && click && (e.preventDefault(), setSelected(n.id))}>
                <circle cx={p.x} cy={p.y} r={chosen ? 22 : 15} className={`node-circle ${n.type.toLowerCase()} ${chosen ? "chosen" : ""} ${gap ? "gap" : ""} ${n.mastery === "confident" ? "known" : ""} ${n.external ? "external" : ""}`} />
                <text x={p.x} y={p.y + 4} textAnchor="middle" className="node-initial">{(n.label || "?").slice(0, 1)}</text>
                <text x={p.x} y={p.y + (chosen ? 36 : 29)} textAnchor="middle" className="node-label">{n.label.length > 20 ? n.label.slice(0, 19) + "…" : n.label}</text>
              </g>;
            })}
          </svg>
          <div className="graph-legend"><span><i className="legend concept" /> Concept</span><span><i className="legend gap" /> Gap</span><span><i className="legend known" /> Confident</span><span><i className="legend exam" /> Question</span><span><i className="legend note" /> Note</span></div>
        </div>
      </div>

      <div className="panel detail-panel">
        <div className="panel-head"><div><span className="eyebrow">KNOWLEDGE GAP DETECTOR</span><h2>{detail?.name || "Choose a concept"}</h2><p>{detail?.subjectName}</p></div><span className="level">{detail?.level || "—"}</span></div>
        <p className="description">{detail?.description}</p>
        {detail && <MasteryControl value={detail.mastery} onChange={(m) => setMastery(detail.id, m)} label={`Mastery of ${detail.name}`} />}
        <div className="detail-section"><h3><ShieldAlert size={15} /> Missing prerequisites ({gaps?.gaps.length ?? 0})</h3>
          {gaps && gaps.gaps.length === 0 && <p className="muted">No gaps: every prerequisite is confident (or this concept has none).</p>}
          {gaps?.gaps.map((g) => <div className="gap-row" key={g.id}>
            <button className="link" onClick={() => setSelected(g.id)}><b>{g.name}</b><small>{g.mastery === "learning" ? "learning · " : ""}{g.depth} step{g.depth > 1 ? "s" : ""} away · {g.via.join(" → ")}</small></button>
            <button className="known-btn" onClick={() => setMastery(g.id, "confident")} aria-label={`Mark ${g.name} confident`}>Confident</button>
          </div>)}
        </div>
        <div className="detail-section"><h3><FileQuestion size={15} /> Exam questions at risk ({gaps?.questionsAtRisk.length ?? 0})</h3>
          {gaps?.questionsAtRisk.length ? gaps.questionsAtRisk.map((x) => <div className="question-row" key={x.id}><b>{x.title}</b><small>{x.year} · {x.difficulty} · tests {x.tests.join(", ")}</small></div>) : <p className="muted">No linked questions.</p>}
        </div>
        <div className="detail-section"><h3><GitBranch size={15} /> Direct connections</h3>
          {detail?.related.length ? detail.related.map((r) => <button className="related-row" key={`${r.id}-${r.relationship}-${r.direction}`} onClick={() => clickable.has(r.id) && setSelected(r.id)}><span className="related-dot" /><span>{r.name}<small>{r.direction === "in" ? `${r.type} ${pretty(r.relationship)} this` : `this ${pretty(r.relationship)} ${r.type}`}</small></span><ChevronRight size={15} /></button>) : <p className="muted">No connections yet.</p>}
        </div>
        <button className="query-toggle" onClick={() => setShowQuery((s) => !s)} aria-expanded={showQuery}>{showQuery ? "Hide" : "Show"} the Cypher query behind this</button>
        {showQuery && gaps && <pre className="query-box">{gaps.evidence.query}{"\n\n// params: "}{JSON.stringify(gaps.evidence.params)}{"\n// "}{gaps.evidence.rows} rows from {gaps.evidence.store}</pre>}
      </div>
    </section>

    <section className="bottom-grid">
      <div className="panel path-panel"><div className="panel-head"><div><span className="eyebrow">STUDY IN THIS ORDER</span><h2>Learning path to {detail?.name}</h2></div><Target size={20} className="accent-icon" /></div>
        <div className="path-list">{(path?.steps || []).map((s, i) => <div className={`path-step ${s.mastery === "confident" ? "done" : ""}`} key={s.id}><span className="step-number">{i + 1}</span><span>{s.name}{s.mastery === "confident" ? " ✓" : s.mastery === "learning" ? " …" : ""}</span>{i < path.steps.length - 1 && <span className="step-line" />}</div>)}</div>
        <small className="source-note">Source: {path?.source}</small></div>
      <div className="panel assistant-panel"><div className="panel-head"><div><span className="eyebrow">ASK THE GRAPH</span><h2>Study assistant</h2></div><Sparkles size={20} className="accent-icon" /></div>
        <form onSubmit={ask}><label htmlFor="question">Ask about a concept (no AI model: answers are read from Relate)</label><div className="ask-box"><input id="question" value={question} maxLength={500} onChange={(e) => setQuestion(e.target.value)} /><button type="submit"><Search size={16} /> Ask</button></div></form>
        {answer ? <div className="answer" aria-live="polite"><div className="answer-title"><Sparkles size={14} /> Graph-grounded response</div><p>{answer.answer}</p><small>Evidence: {answer.evidence?.relatedCount ?? "—"} relationships · {answer.evidence?.questionCount ?? "—"} linked questions · {answer.evidence?.gapCount ?? "—"} gaps</small></div> : <div className="suggestion"><CircleHelp size={15} /> Try: “What should I learn before heap trees?”</div>}
      </div>
    </section>
  </>;
}
