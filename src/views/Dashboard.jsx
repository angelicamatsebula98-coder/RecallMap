import React, { useEffect, useState } from "react";
import { BookOpen, FileQuestion, GitBranch, Layers3, Plus } from "lucide-react";
import { request } from "../api.js";
import { ProgressBar, Empty } from "../ui.jsx";

function Stat({ icon: Icon, label, value, note }) {
  return <div className="stat-card"><div className="stat-icon"><Icon size={17} /></div><span>{label}</span><strong>{value}</strong><small>{note}</small></div>;
}

export default function Dashboard({ overview, subjects, subject, setSubject, version, openConcept, goto, onCreateModule }) {
  const [plan, setPlan] = useState(null);
  useEffect(() => { request(`/study-plan${subject ? `?subject=${subject}` : ""}`).then(setPlan).catch(() => setPlan(null)); }, [subject, version]);
  if (!subjects.length) return <Empty>
    <div className="empty-module">
      <b>No modules yet.</b>
      <p>Create your first module, then add concepts or import a CSV/JSON file. The demo from <code>npm run seed</code> is synthetic.</p>
      <button className="primary-sm" onClick={onCreateModule}><Plus size={15} /> New module</button>
    </div>
  </Empty>;
  return <>
    <section className="stats" aria-label="Statistics">
      <Stat icon={Layers3} label="Concepts" value={overview?.concepts ?? 0} note={`${overview?.confident ?? 0} confident · ${overview?.learning ?? 0} learning`} />
      <Stat icon={GitBranch} label="Relationships" value={overview?.relationships ?? 0} note="Stored in Relate" />
      <Stat icon={FileQuestion} label="Exam questions" value={overview?.questions ?? 0} note={`${overview?.untestedConcepts ?? 0} concepts never tested`} />
      <Stat icon={BookOpen} label="Overall progress" value={`${overview?.progress ?? 0}%`} note="Confident = 1, learning = ½" />
    </section>
    <section className="panel">
      <div className="panel-head"><div><span className="eyebrow">MODULES</span><h2>Progress by module</h2><p>Select a module to filter every page.</p></div><button className="ghost" onClick={onCreateModule}><Plus size={14} /> New module</button></div>
      <div className="module-grid">
        {subjects.map((s) => <button key={s.id} className={`module-card ${subject === s.id ? "active" : ""}`} onClick={() => setSubject(subject === s.id ? null : s.id)} aria-pressed={subject === s.id}>
          <b>{s.name}</b><small>{s.concepts} concepts · {s.questions} past questions</small>
          <ProgressBar value={s.progress} label={`${s.name} progress`} />
          <span className="module-stats"><i>{s.progress}% done</i><i>{s.confident} confident</i><i>{s.learning} learning</i><i>{s.notStarted} not started</i></span>
        </button>)}
        <button type="button" className="module-card new" onClick={onCreateModule}>
          <span className="new-module-icon"><Plus size={18} /></span>
          <b>New module</b>
          <small>Create a separate knowledge graph with its own concepts, exam mapper and study plan.</small>
        </button>
      </div>
    </section>
    <section className="panel" style={{ marginTop: 15 }}>
      <div className="panel-head"><div><span className="eyebrow">STUDY NEXT</span><h2>Top of your study plan</h2><p>Ranked from the graph: exam frequency, what builds on it, and whether you can start now.</p></div><button className="ghost" onClick={() => goto("plan")}>Full plan</button></div>
      {plan?.items.length ? <ol className="mini-plan">{plan.items.slice(0, 3).map((i) => <li key={i.id}><button className="link-btn" onClick={() => openConcept(i.id)}><b>{i.name}</b></button><small>{i.reason}</small></li>)}</ol> : <p className="muted">Nothing left to study here. Every concept is confident.</p>}
    </section>
  </>;
}
