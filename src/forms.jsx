import React, { useState } from "react";
import { Modal, Chips } from "./ui.jsx";

const toggle = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
const grouped = (concepts) => {
  const by = new Map();
  for (const c of concepts) { const k = c.subjectName || "No module"; by.set(k, [...(by.get(k) || []), c]); }
  return [...by.entries()];
};

export function ConceptForm({ initial, subjects, concepts, defaultSubject, onSave, onClose }) {
  const editing = Boolean(initial?.id);
  const [f, setF] = useState({
    name: initial?.name || "", description: initial?.description || "", level: initial?.level || "Beginner",
    subjectId: initial?.subjectId || defaultSubject || subjects[0]?.id || "", prerequisiteIds: initial?.prerequisiteIds || []
  });
  const options = concepts.filter((c) => c.id !== initial?.id);
  return <Modal title={editing ? "Edit concept" : "Add a concept"} onClose={onClose} wide>
    <form onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <label>Concept name<input required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Binary Search" /></label>
      <label>Description<textarea required maxLength={500} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
      <div className="two-col">
        <label>Module<select required value={f.subjectId} onChange={(e) => setF({ ...f, subjectId: e.target.value })}>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>Level<select value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></label>
      </div>
      <p className="hint">Prerequisites can come from any module. Links that would form a loop are rejected.</p>
      {grouped(options).map(([module, list]) => <Chips key={module} legend={`Prerequisites · ${module}`} items={list} selected={f.prerequisiteIds} onToggle={(id) => setF({ ...f, prerequisiteIds: toggle(f.prerequisiteIds, id) })} />)}
      <button className="primary" type="submit" disabled={!f.subjectId}>{editing ? "Save changes" : "Add to knowledge graph"}</button>
    </form></Modal>;
}

export function QuestionForm({ initial, subjects, concepts, defaultSubject, onSave, onClose }) {
  const editing = Boolean(initial?.id);
  const [f, setF] = useState({
    title: initial?.title || "", year: initial?.year || String(new Date().getFullYear()), difficulty: initial?.difficulty || "Medium",
    subjectId: initial?.subjectId || defaultSubject || subjects[0]?.id || "", conceptIds: initial?.conceptIds || []
  });
  return <Modal title={editing ? "Edit exam question" : "Add a past-paper question"} onClose={onClose} wide>
    <form onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <label>Question<textarea required maxLength={300} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Paste the question text" /></label>
      <div className="three-col">
        <label>Year<input required inputMode="numeric" pattern="(19|20)[0-9]{2}" value={f.year} onChange={(e) => setF({ ...f, year: e.target.value })} /></label>
        <label>Difficulty<select value={f.difficulty} onChange={(e) => setF({ ...f, difficulty: e.target.value })}><option>Easy</option><option>Medium</option><option>Hard</option></select></label>
        <label>Module<select required value={f.subjectId} onChange={(e) => setF({ ...f, subjectId: e.target.value })}>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      </div>
      <p className="hint">Tick every concept this question tests. This creates the TESTS links in Relate (at least one).</p>
      {grouped(concepts).map(([module, list]) => <Chips key={module} legend={`Tests · ${module}`} items={list} selected={f.conceptIds} onToggle={(id) => setF({ ...f, conceptIds: toggle(f.conceptIds, id) })} />)}
      <button className="primary" type="submit" disabled={!f.subjectId || f.conceptIds.length === 0}>{editing ? "Save changes" : "Add question"}</button>
    </form></Modal>;
}

export function SubjectForm({ initial, onSave, onClose }) {
  const [f, setF] = useState({ name: initial?.name || "", description: initial?.description || "" });
  return <Modal title={initial ? "Rename module" : "New module"} onClose={onClose}>
    <form onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <label>Module name<input required maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Java OOP" /></label>
      <label>Description (optional)<textarea maxLength={300} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
      <button className="primary" type="submit">{initial ? "Save" : "Create module"}</button>
    </form></Modal>;
}
