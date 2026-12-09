import React, { useEffect, useRef } from "react";

export const MASTERY = [["not_started", "Not started"], ["learning", "Learning"], ["confident", "Confident"]];
export const masteryLabel = (m) => MASTERY.find(([k]) => k === m)?.[1] || m;

export function Modal({ title, onClose, children, wide }) {
  const ref = useRef(null);
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    ref.current?.querySelector("input,textarea,select,button.primary,button")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
      <div className="modal-head"><h2>{title}</h2><button type="button" aria-label="Close" onClick={onClose}>×</button></div>
      {children}
    </div></div>;
}

export function ConfirmDialog({ title, children, confirmLabel = "Delete", onConfirm, onCancel }) {
  return <Modal title={title} onClose={onCancel}>
    <div className="confirm-body">{children}</div>
    <div className="row-actions"><button type="button" className="ghost" onClick={onCancel}>Cancel</button><button type="button" className="danger" onClick={onConfirm}>{confirmLabel}</button></div>
  </Modal>;
}

export function MasteryControl({ value, onChange, label }) {
  return <div className="segmented" role="radiogroup" aria-label={label || "Mastery"}>
    {MASTERY.map(([key, text]) => <button key={key} type="button" role="radio" aria-checked={value === key} className={`seg seg-${key} ${value === key ? "on" : ""}`} onClick={() => value !== key && onChange(key)}>{text}</button>)}
  </div>;
}

export function ProgressBar({ value, label }) {
  return <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label={label || "Progress"}><span style={{ width: `${value}%` }} /></div>;
}

export function Chips({ items, selected, onToggle, legend }) {
  return <fieldset><legend>{legend}</legend><div className="chips">
    {items.map((c) => <label key={c.id} className={`chip ${selected.includes(c.id) ? "on" : ""}`}><input type="checkbox" checked={selected.includes(c.id)} onChange={() => onToggle(c.id)} />{c.name}</label>)}
  </div></fieldset>;
}

export const Empty = ({ children }) => <div className="empty">{children}</div>;
