import React, { useRef, useState } from "react";
import { FileUp } from "lucide-react";
import { request, send } from "../api.js";

const EXAMPLE_JSON = JSON.stringify({
  concepts: [
    { name: "Hash Tables", description: "Keys map to array slots through a hash function.", level: "Intermediate", prerequisites: ["Arrays"] },
    { name: "Collision Handling", description: "Resolving two keys that hash to the same slot.", level: "Advanced", prerequisites: ["Hash Tables"] }
  ],
  questions: [{ title: "Explain how a hash table handles collisions.", year: 2026, difficulty: "Medium", tests: ["Hash Tables", "Collision Handling"] }]
}, null, 2);
const EXAMPLE_CSV = {
  concepts: "name,description,level,prerequisites\nHash Tables,Keys map to array slots through a hash function.,Intermediate,Arrays\nCollision Handling,Resolving two keys that share a slot.,Advanced,Hash Tables\n",
  questions: "title,year,difficulty,tests\nExplain how a hash table handles collisions.,2026,Medium,Hash Tables;Collision Handling\n"
};

export default function ImportView({ subjects, subject, act }) {
  const [format, setFormat] = useState("json");
  const [kind, setKind] = useState("concepts");
  const [subjectId, setSubjectId] = useState(subject || subjects[0]?.id || "");
  const [source, setSource] = useState("");
  const [content, setContent] = useState("");
  const [report, setReport] = useState(null);     // preview result for the CURRENT inputs
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const invalidate = (fn) => (v) => { fn(v); setReport(null); setError(""); };
  const payload = () => ({ format, kind, content, subjectId, source: source || "pasted data" });
  async function onFile(e) {
    const f = e.target.files?.[0]; if (!f) return;
    if (f.size > 500_000) { setError("That file is over 500,000 characters."); return; }
    setContent(await f.text()); setSource(f.name); setReport(null); setError("");
    setFormat(f.name.toLowerCase().endsWith(".csv") ? "csv" : "json");
  }
  async function preview() {
    setBusy(true); setError("");
    try { setReport(await request("/import/preview", send("POST", payload()))); } catch (e) { setReport(null); setError(e.message); } finally { setBusy(false); }
  }
  async function commit() {
    setBusy(true);
    try { const r = await request("/import/commit", send("POST", payload())); await act(async () => {}, `Imported ${r.counts.conceptsNew} concepts, ${r.counts.questionsNew} questions.`); setReport(r); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const c = report?.counts;
  const nothing = c && c.conceptsNew + c.questionsNew + c.prerequisitesAdded === 0;
  return <section className="panel">
    <div className="panel-head"><div><span className="eyebrow">IMPORT</span><h2>Import CSV or JSON</h2><p>Preview first: nothing is written until you confirm. Every imported node records its source.</p></div></div>
    {!subjects.length ? <p className="muted">Create a module first (Manage page).</p> : <>
      <div className="form-grid">
        <label>Import into module<select value={subjectId} onChange={(e) => invalidate(setSubjectId)(e.target.value)}>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>Format<select value={format} onChange={(e) => invalidate(setFormat)(e.target.value)}><option value="json">JSON</option><option value="csv">CSV</option></select></label>
        {format === "csv" && <label>CSV contains<select value={kind} onChange={(e) => invalidate(setKind)(e.target.value)}><option value="concepts">Concepts</option><option value="questions">Exam questions</option></select></label>}
        <label>Source label<input value={source} maxLength={80} onChange={(e) => invalidate(setSource)(e.target.value)} placeholder="e.g. Week 3 notes.csv" /></label>
      </div>
      <div className="import-tools">
        <input ref={fileRef} type="file" accept=".csv,.json,text/csv,application/json" onChange={onFile} hidden />
        <button className="ghost" onClick={() => fileRef.current?.click()}><FileUp size={15} /> Choose file</button>
        <button className="ghost" onClick={() => { setContent(format === "json" ? EXAMPLE_JSON : EXAMPLE_CSV[kind]); setSource("example (synthetic)"); setReport(null); setError(""); }}>Load example</button>
      </div>
      <label className="grow">Content<textarea className="code-area" rows={10} value={content} onChange={(e) => invalidate(setContent)(e.target.value)} placeholder={format === "json" ? '{ "concepts": [...], "questions": [...] }' : "name,description,level,prerequisites"} spellCheck={false} /></label>
      <p className="hint">{format === "json" ? "JSON: concepts need name (description, level, prerequisites optional); questions need title, year, tests (concept names). Prerequisites and tests are matched by concept name, existing or in the same file." : "CSV: first row is the header. Separate several prerequisites or tested concepts with ;"}</p>
      {error && <div className="error-banner" role="alert">{error}</div>}
      <div className="row-actions"><button className="ghost" onClick={preview} disabled={busy || !content.trim() || !subjectId}>Preview import</button>
        <button className="primary-sm" onClick={commit} disabled={busy || !report || report.committed || nothing}>Confirm and import</button></div>
      {report && <div className="report" aria-live="polite">
        <h3>{report.committed ? "Imported" : "Preview (nothing saved yet)"} · {report.source}</h3>
        <div className="tag-row">
          <span className="badge ok">{c.conceptsNew} new concepts</span><span className="badge ok">{c.prerequisitesAdded} prerequisite links</span><span className="badge ok">{c.questionsNew} new questions</span><span className="badge ok">{c.testsLinks} TESTS links</span>
          <span className="badge">{c.conceptsDuplicate + c.questionsDuplicate} duplicates skipped</span>
          <span className={`badge ${c.conceptsError + c.prerequisitesError + c.questionsError ? "warn" : ""}`}>{c.conceptsError + c.prerequisitesError + c.questionsError} rows with errors (skipped)</span></div>
        {nothing && !report.committed && <p className="muted">Nothing new to import.</p>}
        <div className="table-wrap"><table className="data-table"><thead><tr><th>Type</th><th>Item</th><th>Result</th></tr></thead>
          <tbody>{report.rows.map((r, i) => <tr key={i}><td>{r.kind}</td><td>{r.label}</td><td><span className={`badge ${r.status === "new" ? "ok" : r.status === "error" ? "warn" : ""}`}>{r.status}</span>{r.message && <small className="src">{r.message}</small>}</td></tr>)}</tbody></table></div>
        {report.rowsTruncated && <small className="source-note">Only the first 300 rows are listed.</small>}
      </div>}
    </>}
  </section>;
}
