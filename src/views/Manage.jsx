import React, { useState } from "react";
import { Pencil, Plus, Trash2, Upload } from "lucide-react";
import { request, send } from "../api.js";
import { Empty, ConfirmDialog, ProgressBar, MasteryControl } from "../ui.jsx";
import { ConceptForm, SubjectForm } from "../forms.jsx";

export default function Manage({ subjects, concepts, allConcepts, subject, setSubject, act, goto }) {
  const [conceptForm, setConceptForm] = useState(null);   // null | {} | concept
  const [subjectForm, setSubjectForm] = useState(null);   // null | {} | subject
  const [confirm, setConfirm] = useState(null);           // { kind, item }

  const saveConcept = (data) => act(() => conceptForm.id ? request(`/concepts/${conceptForm.id}`, send("PATCH", data)) : request("/concepts", send("POST", data)),
    conceptForm.id ? "Concept updated." : "Concept added.").then(() => setConceptForm(null));
  const saveSubject = (data) => act(() => subjectForm.id ? request(`/subjects/${subjectForm.id}`, send("PATCH", data)) : request("/subjects", send("POST", data)),
    subjectForm.id ? "Module renamed." : "Module created.").then(() => setSubjectForm(null));
  const doDelete = () => {
    const { kind, item } = confirm;
    const url = kind === "module" ? `/subjects/${item.id}` : `/concepts/${item.id}`;
    return act(async () => { await request(url, send("DELETE")); if (kind === "module" && subject === item.id) setSubject(null); }, kind === "module" ? "Module deleted." : "Concept deleted.").then(() => setConfirm(null));
  };

  return <>
    <section className="panel">
      <div className="panel-head"><div><span className="eyebrow">MODULES</span><h2>Your modules</h2><p>A module groups concepts and exam questions. Prerequisites may link across modules.</p></div><button className="primary-sm" onClick={() => setSubjectForm({})}><Plus size={15} /> New module</button></div>
      {subjects.length === 0 ? <Empty>No modules yet. Create one to start adding concepts.</Empty> : subjects.map((s) => <div className="q-card" key={s.id}>
        <div><b>{s.name}</b><small>{s.description || "No description"} · {s.concepts} concepts · {s.questions} questions</small><ProgressBar value={s.progress} label={`${s.name} progress`} /></div>
        <div className="row-actions inline"><button className="icon-btn" aria-label={`Rename ${s.name}`} onClick={() => setSubjectForm(s)}><Pencil size={15} /></button><button className="icon-btn danger" aria-label={`Delete module ${s.name}`} onClick={() => setConfirm({ kind: "module", item: s })}><Trash2 size={15} /></button></div></div>)}
    </section>

    <section className="panel" style={{ marginTop: 15 }}>
      <div className="panel-head"><div><span className="eyebrow">CONCEPTS</span><h2>{subject ? subjects.find((s) => s.id === subject)?.name : "All concepts"}</h2></div><button className="primary-sm" onClick={() => setConceptForm({})} disabled={!subjects.length}><Plus size={15} /> Add concept</button></div>
      {concepts.length === 0 ? <div className="empty module-onboarding">
        <b>{subject ? "This module has no concepts yet." : "No concepts here yet."}</b>
        <p>A module is a container, not a graph. The knowledge graph is created by the <b>concepts</b> inside it, the <b>prerequisite links</b> between them, and the <b>exam questions</b> that test them.</p>
        <div className="row-actions inline">
          <button className="primary-sm" onClick={() => setConceptForm({})} disabled={!subjects.length}><Plus size={15} /> Add first concept</button>
          <button type="button" className="ghost" onClick={() => goto?.("import")}><Upload size={15} /> Import CSV/JSON</button>
        </div>
      </div> : <div className="table-wrap"><table className="data-table"><thead><tr><th>Concept</th><th>Module</th><th>Level</th><th>Prereqs</th><th>Mastery</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{concepts.map((c) => <tr key={c.id}><td><b>{c.name}</b>{c.source && c.source !== "user" && <small className="src">source: {c.source}</small>}</td><td>{c.subjectName}</td><td>{c.level}</td><td>{c.prerequisiteIds.length}</td>
          <td><MasteryControl value={c.mastery} onChange={(level) => act(() => request(`/concepts/${c.id}/mastery`, send("POST", { level })))} label={`Mastery of ${c.name}`} /></td>
          <td className="actions"><button className="icon-btn" aria-label={`Edit ${c.name}`} onClick={() => setConceptForm(c)}><Pencil size={15} /></button><button className="icon-btn danger" aria-label={`Delete ${c.name}`} onClick={() => setConfirm({ kind: "concept", item: c })}><Trash2 size={15} /></button></td></tr>)}</tbody></table></div>}
    </section>

    {conceptForm && <ConceptForm initial={conceptForm.id ? conceptForm : null} subjects={subjects} concepts={allConcepts} defaultSubject={subject} onSave={saveConcept} onClose={() => setConceptForm(null)} />}
    {subjectForm && <SubjectForm initial={subjectForm.id ? subjectForm : null} onSave={saveSubject} onClose={() => setSubjectForm(null)} />}
    {confirm && <ConfirmDialog title={confirm.kind === "module" ? `Delete module “${confirm.item.name}”?` : `Delete “${confirm.item.name}”?`} onCancel={() => setConfirm(null)} onConfirm={doDelete}>
      {confirm.kind === "module"
        ? <p>This permanently deletes the module <b>and its {confirm.item.concepts} concept(s) and {confirm.item.questions} exam question(s)</b>, together with every link attached to them. Other modules are kept. This cannot be undone.</p>
        : <p>This deletes the concept and every link attached to it: prerequisites, the questions that test it, and notes. Exam questions stay in the graph but will no longer test this concept. This cannot be undone.</p>}
    </ConfirmDialog>}
  </>;
}
