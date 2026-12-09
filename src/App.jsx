import React, { useCallback, useEffect, useState } from "react";
import { Activity, Brain, FileUp, GitBranch, ListChecks, Plus, Settings2, Target } from "lucide-react";
import { request, send } from "./api.js";
import { NOTICE, WORK_ID } from "../shared/ownership.js";
import Assistant from "./Assistant.jsx";
import { SubjectForm } from "./forms.jsx";
import Dashboard from "./views/Dashboard.jsx";
import Explorer from "./views/Explorer.jsx";
import ExamMapper from "./views/ExamMapper.jsx";
import StudyPlan from "./views/StudyPlan.jsx";
import Manage from "./views/Manage.jsx";
import ImportView from "./views/ImportView.jsx";

const NAV = [["dashboard", "Dashboard", Activity], ["graph", "Knowledge graph", GitBranch], ["exams", "Exam mapper", ListChecks], ["plan", "Study plan", Target], ["manage", "Manage", Settings2], ["import", "Import", FileUp]];
const TITLES = {
  dashboard: ["Find what you're missing before the exam", "Progress, gaps and what to study next, read from your Relate graph."],
  graph: ["Knowledge graph", "Select a concept to see missing prerequisites and exam questions at risk."],
  exams: ["Exam mapper", "Which concepts past papers test most, and which of those you haven't mastered."],
  plan: ["Study plan", "A ranked, prerequisite-safe list of what to study next."],
  manage: ["Manage", "Modules, concepts and mastery."],
  import: ["Import", "Bring in concepts and past-paper questions from CSV or JSON."]
};

export default function App() {
  const [view, setView] = useState("dashboard");
  const [subject, setSubject] = useState(null);          // module filter (null = all)
  const [subjects, setSubjects] = useState([]);
  const [overview, setOverview] = useState(null);
  const [allConcepts, setAllConcepts] = useState([]);    // for pickers (every module)
  const [concepts, setConcepts] = useState([]);          // filtered by module
  const [graph, setGraph] = useState({ nodes: [], edges: [] });
  const [selected, setSelected] = useState("heap");
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [newModule, setNewModule] = useState(false);

  const qs = subject ? `?subject=${subject}` : "";
  const load = useCallback(async () => {
    try {
      const [s, o, all, c, g] = await Promise.all([request("/subjects"), request(`/overview${qs}`), request("/concepts"), request(`/concepts${qs}`), request(`/graph${qs}`)]);
      setSubjects(s); setOverview(o); setAllConcepts(all); setConcepts(c); setGraph(g); setOnline(true); setVersion((v) => v + 1);
    } catch (e) { setError(e.message); if (e.message.startsWith("Cannot reach")) setOnline(false); }
    finally { setLoading(false); }
  }, [qs]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(""), 4000); return () => clearTimeout(t); }, [notice]);

  // keep the selected concept valid (e.g. after a delete or a module switch)
  useEffect(() => {
    if (!concepts.length) { setSelected(null); return; }
    if (!concepts.some((c) => c.id === selected) && !allConcepts.some((c) => c.id === selected && subject === null)) setSelected(concepts[0].id);
  }, [concepts, allConcepts, selected, subject]);

  /** Runs a write, reloads everything, reports problems in the banner. Never throws. */
  const act = useCallback(async (fn, okMessage) => {
    try { await fn(); await load(); if (okMessage) setNotice(okMessage); setError(""); return true; }
    catch (e) { setError(e.message); return false; }
  }, [load]);
  const openConcept = (id) => { setSelected(id); setView("graph"); };

  /** Creates a module, scopes the whole workspace to it, and drops the user on Manage to add topics. */
  const saveModule = async (data) => {
    const ok = await act(async () => {
      const created = await request("/subjects", send("POST", data));
      setSubject(created.id);
      setView("manage");
    }, "Module created. Add concepts or import a CSV/JSON file into it.");
    if (ok) setNewModule(false);
  };

  const [title, subtitle] = TITLES[view];
  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-icon"><Brain size={21} /></div><div><b>RecallMap</b><small>YOUR KNOWLEDGE, CONNECTED</small></div></div>
      <nav aria-label="Pages"><div className="nav-label">WORKSPACE</div>
        {NAV.map(([key, label, Icon]) => <button key={key} className={`nav-item ${view === key ? "active" : ""}`} aria-current={view === key ? "page" : undefined} onClick={() => setView(key)}><Icon size={17} />{label}</button>)}
      </nav>
      <div className="sidebar-bottom"><div className="relate-mark"><span className={`dot ${online ? "" : "off"}`} /> {online ? "Relate store connected" : "API offline"}</div><small>data/recallmap.rl · demo data is synthetic</small><small className="ownership-id" title={`Original work · Work ID ${WORK_ID}`}>© 2026 RecallMap · {WORK_ID}</small></div>
    </aside>

    <main className="main">
      <header className="topbar"><div><span className="eyebrow">LEARNING WORKSPACE</span><h1>{title}</h1><p>{subtitle}</p></div>
        <div className="top-actions"><label className="module-select"><span className="sr-only">Module filter</span>
          <select value={subject || ""} onChange={(e) => setSubject(e.target.value || null)} aria-label="Module filter"><option value="">All modules</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <button className="primary-sm" onClick={() => setNewModule(true)}><Plus size={15} /> New module</button>
        </div></header>

      {error && <div className="error-banner" role="alert">{error}<button onClick={() => setError("")}>Dismiss</button></div>}
      {notice && <div className="notice" role="status">{notice}</div>}
      {loading ? <div className="loading">Connecting to your Relate knowledge graph…</div> : <>
        {view === "dashboard" && <Dashboard overview={overview} subjects={subjects} subject={subject} setSubject={setSubject} version={version} openConcept={openConcept} goto={setView} onCreateModule={() => setNewModule(true)} />}
        {view === "graph" && <Explorer graph={graph} concepts={allConcepts} selected={selected} setSelected={setSelected} version={version} act={act} setError={setError} />}
        {view === "exams" && <ExamMapper subjects={subjects} concepts={allConcepts} subject={subject} version={version} act={act} openConcept={openConcept} />}
        {view === "plan" && <StudyPlan subject={subject} version={version} act={act} openConcept={openConcept} />}
        {view === "manage" && <Manage subjects={subjects} concepts={concepts} allConcepts={allConcepts} subject={subject} setSubject={setSubject} act={act} goto={setView} />}
        {view === "import" && <ImportView subjects={subjects} subject={subject} act={act} />}
        <footer><span>RecallMap · Powered by <b>Relate</b> · Graph coach runs locally · Demo data is synthetic.</span><small className="ownership">{NOTICE}</small></footer>
      </>}
    </main>

    <Assistant subjects={subjects} subject={subject} selected={selected} openConcept={openConcept} />
    {newModule && <SubjectForm initial={null} onSave={saveModule} onClose={() => setNewModule(false)} />}
  </div>;
}
