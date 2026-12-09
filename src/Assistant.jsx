import React, { useEffect, useRef, useState } from "react";
import { Bot, RotateCcw, Send, Sparkles, X } from "lucide-react";
import { request, send as sendRequest } from "./api.js";

const STARTERS = [
  { label: "Am I ready for the exam?", message: "Am I ready for the exam?" },
  { label: "What are my strengths?", message: "What are my strengths?" },
  { label: "What are my weak spots?", message: "What are my weak spots?" },
  { label: "What should I study next?", message: "What should I study next?" },
  { label: "Explain Heap Trees", message: "Explain heap trees" },
  { label: "How do I add a module?", message: "How do I add another module?" }
];

export default function Assistant({ subjects, subject, selected, openConcept }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const scopeName = subject ? subjects.find((s) => s.id === subject)?.name : null;

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy, open]);

  async function ask(value) {
    const question = String(value ?? input).trim();
    if (!question || busy) return;
    setInput("");
    setMessages((m) => [...m, { role: "user", text: question }]);
    setBusy(true);
    try {
      const reply = await request("/assistant", sendRequest("POST", { message: question, subjectId: subject, conceptId: selected }));
      setMessages((m) => [...m, { role: "assistant", text: reply.answer, intent: reply.intent, chips: reply.chips, evidence: reply.evidence }]);
    } catch (e) {
      setMessages((m) => [...m, { role: "assistant", text: `I couldn't reach the Relate graph: ${e.message}`, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  function chooseChip(chip) {
    if (chip.conceptId) {
      openConcept(chip.conceptId);
      setOpen(false);
      return;
    }
    ask(chip.message);
  }

  if (!open) {
    return <button className="coach-fab" type="button" onClick={() => setOpen(true)} aria-expanded="false" aria-controls="coach-panel">
      <Bot size={19} /><span>Graph study coach</span>
    </button>;
  }

  return <aside className="coach-panel" id="coach-panel" aria-label="Graph study coach">
    <header className="coach-head">
      <div><span className="coach-eyebrow"><Sparkles size={12} /> GRAPH-GROUNDED</span><h2>Graph study coach</h2></div>
      <div className="coach-head-actions">
        <button type="button" className="coach-icon" onClick={() => setMessages([])} aria-label="Start a new chat" title="New chat"><RotateCcw size={15} /></button>
        <button type="button" className="coach-icon" onClick={() => setOpen(false)} aria-label="Close study coach"><X size={17} /></button>
      </div>
    </header>
    <div className="coach-scope">Reading <b>{scopeName || "all modules"}</b> · ask about readiness, strengths, gaps or past papers</div>

    <div className="coach-body" aria-live="polite">
      {messages.length === 0 && <div className="coach-intro">
        <div className="coach-hero"><div className="coach-hero-icon"><Bot size={20} /></div><div><b>Ask your knowledge graph</b><p>I recognise questions about readiness, strengths, weak spots, prerequisites and past papers, then answer from your Relate store.</p></div></div>
        <div className="coach-starters">{STARTERS.map((s) => <button type="button" key={s.label} className="coach-starter" onClick={() => ask(s.message)}>{s.label}</button>)}</div>
        <small className="coach-hint">No external AI service. Every answer is computed from <code>data/recallmap.rl</code>.</small>
      </div>}

      {messages.map((m, i) => <div key={i} className={`coach-msg ${m.role} ${m.error ? "error" : ""}`}>
        {m.role === "assistant" && <span className="coach-role"><Sparkles size={11} /> Study coach</span>}
        <p>{m.text}</p>
        {m.chips?.length ? <div className="coach-chips">{m.chips.map((chip, j) => <button type="button" key={`${chip.label}-${j}`} className="coach-chip" onClick={() => chooseChip(chip)}>{chip.label}</button>)}</div> : null}
        {m.evidence && <small className="coach-evidence">Relate · {m.evidence.nodes} nodes · {m.evidence.relationships} relationships</small>}
      </div>)}

      {busy && <div className="coach-typing"><span /><span /><span /> Reading your Relate graph…</div>}
      <div ref={endRef} />
    </div>

    <form className="coach-form" onSubmit={(e) => { e.preventDefault(); ask(); }}>
      <label htmlFor="coach-input" className="sr-only">Ask the study coach</label>
      <textarea id="coach-input" ref={inputRef} rows={2} maxLength={500} value={input} placeholder="Ask about readiness, strengths, a concept…" onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(); } }} />
      <button type="submit" disabled={busy || !input.trim()} aria-label="Send question"><Send size={16} /></button>
    </form>
    <div className="coach-foot">Answers use mastery, prerequisites and TESTS links. Not a generic chatbot.</div>
  </aside>;
}
