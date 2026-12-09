import React, { useEffect, useState } from "react";
import { request, send } from "../api.js";
import { Empty, MasteryControl } from "../ui.jsx";

export default function StudyPlan({ subject, version, act, openConcept }) {
  const [plan, setPlan] = useState(null);
  useEffect(() => { request(`/study-plan${subject ? `?subject=${subject}` : ""}`).then(setPlan).catch(() => {}); }, [subject, version]);
  if (!plan) return <div className="loading">Building your study plan…</div>;
  const w = plan.weights;
  return <section className="panel">
    <div className="panel-head"><div><span className="eyebrow">PRIORITY STUDY PLAN</span><h2>Study this next</h2>
      <p>Score = {w.examFrequency}×past questions + {w.dependents}×unfinished concepts that build on it + {w.readyNow} if you can start now + {w.alreadyLearning} if already learning. A concept never appears before its unfinished prerequisites.</p></div></div>
    {plan.items.length === 0 ? <Empty>Nothing to study here: every concept is marked confident.</Empty> :
      <ol className="plan-list">{plan.items.map((i) => <li key={i.id} className={`plan-item ${i.ready ? "ready" : "blocked"}`}>
        <span className="plan-rank">{i.rank}</span>
        <div className="plan-main"><div className="plan-title"><button className="link-btn" onClick={() => openConcept(i.id)}><b>{i.name}</b></button><span className={`badge ${i.ready ? "ok" : "warn"}`}>{i.ready ? "start now" : "blocked"}</span><span className="badge">{i.subjectName}</span><span className="badge">score {i.score}</span></div>
          <p>{i.reason}</p>
          <MasteryControl value={i.mastery} onChange={(level) => act(() => request(`/concepts/${i.id}/mastery`, send("POST", { level })))} label={`Mastery of ${i.name}`} /></div>
      </li>)}</ol>}
    {plan.totalCandidates > plan.items.length && <small className="source-note">Showing the top {plan.items.length} of {plan.totalCandidates} unfinished concepts.</small>}
  </section>;
}
