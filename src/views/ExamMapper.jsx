import React, { useEffect, useState } from "react";
import { Pencil, Plus, Trash2, TriangleAlert } from "lucide-react";
import { request, send } from "../api.js";
import { Empty, ConfirmDialog } from "../ui.jsx";
import { QuestionForm } from "../forms.jsx";

export default function ExamMapper({ subjects, concepts, subject, version, act, openConcept }) {
  const [map, setMap] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [form, setForm] = useState(null);       // null | {} (new) | question (edit)
  const [confirm, setConfirm] = useState(null);
  const qs = subject ? `?subject=${subject}` : "";
  useEffect(() => { Promise.all([request(`/exam-map${qs}`), request(`/questions${qs}`)]).then(([m, q]) => { setMap(m); setQuestions(q); }).catch(() => {}); }, [qs, version]);
  if (!map) return <div className="loading">Loading exam map…</div>;
  const max = Math.max(1, ...map.concepts.map((c) => c.frequency));
  const atRisk = map.concepts.filter((c) => c.atRisk);
  const save = (data) => act(() => form.id ? request(`/questions/${form.id}`, send("PATCH", data)) : request("/questions", send("POST", data)), form.id ? "Question updated." : "Question added.").then(() => setForm(null));
  return <>
    <section className="panel">
      <div className="panel-head"><div><span className="eyebrow">EXAM MAPPER</span><h2>Which concepts keep coming up?</h2><p>{map.totalQuestions} past questions · concepts tested {map.highFrequencyThreshold}+ times are “high frequency”.{map.unmappedQuestions ? ` ${map.unmappedQuestions} question(s) test no concept.` : ""}</p></div></div>
      {atRisk.length > 0 && <div className="alert-box" role="status"><TriangleAlert size={16} /> <span><b>{atRisk.length} high-frequency concept{atRisk.length > 1 ? "s" : ""} not yet confident:</b> {atRisk.map((c) => c.name).join(", ")}</span></div>}
      {map.concepts.length === 0 ? <Empty>No concepts in this view.</Empty> :
        <div className="table-wrap"><table className="data-table"><thead><tr><th>#</th><th>Concept</th><th>Module</th><th>Tested in</th><th>Years</th><th>Mastery</th></tr></thead>
          <tbody>{map.concepts.map((c) => <tr key={c.id} className={c.atRisk ? "risk" : ""}>
            <td>{c.rank}</td><td><button className="link-btn" onClick={() => openConcept(c.id)}>{c.name}</button>{c.atRisk && <span className="badge warn">high frequency · not confident</span>}</td>
            <td>{c.subjectName}</td><td><span className="freq"><span className="freq-bar"><i style={{ width: `${(c.frequency / max) * 100}%` }} /></span>{c.frequency}</span></td>
            <td>{c.years.join(", ") || "—"}</td><td><span className={`badge m-${c.mastery}`}>{c.mastery.replace("_", " ")}</span></td></tr>)}</tbody></table></div>}
    </section>
    <section className="panel" style={{ marginTop: 15 }}>
      <div className="panel-head"><div><span className="eyebrow">PAST PAPERS</span><h2>Exam questions</h2></div><button className="primary-sm" onClick={() => setForm({})} disabled={!subjects.length || !concepts.length}><Plus size={15} /> Add question</button></div>
      {questions.length === 0 ? <Empty>No past-paper questions yet. Add one or import a CSV/JSON file.</Empty> : questions.map((x) => <div className="q-card" key={x.id}>
        <div><b>{x.title}</b><small>{x.year} · {x.difficulty} · {x.subjectName || "no module"}{x.source && x.source !== "user" ? ` · source: ${x.source}` : ""}</small>
          <div className="tag-row">{x.conceptNames.length ? x.conceptNames.map((n, i) => <span className="badge" key={x.conceptIds[i]}>{n}</span>) : <span className="badge warn">tests no concept</span>}</div></div>
        <div className="row-actions inline"><button className="icon-btn" aria-label={`Edit question: ${x.title}`} onClick={() => setForm(x)}><Pencil size={15} /></button><button className="icon-btn danger" aria-label={`Delete question: ${x.title}`} onClick={() => setConfirm(x)}><Trash2 size={15} /></button></div></div>)}
    </section>
    {form && <QuestionForm initial={form.id ? form : null} subjects={subjects} concepts={concepts} defaultSubject={subject} onSave={save} onClose={() => setForm(null)} />}
    {confirm && <ConfirmDialog title="Delete this question?" onCancel={() => setConfirm(null)} onConfirm={() => act(() => request(`/questions/${confirm.id}`, send("DELETE")), "Question deleted.").then(() => setConfirm(null))}>
      <p>“{confirm.title}” and its links to the concepts it tests will be removed from Relate. The concepts themselves are not affected.</p></ConfirmDialog>}
  </>;
}
