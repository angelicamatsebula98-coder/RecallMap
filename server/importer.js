// Pure parsing for the CSV/JSON importer: no database access here.
import { ValidationError } from "./errors.js";

export const MAX_IMPORT_ROWS = 1000;
export const MAX_IMPORT_CHARS = 500_000;

/** Minimal RFC-4180 CSV parser: quoted fields, escaped quotes (""), commas and newlines inside quotes. */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", inQuotes = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; }
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (inQuotes) throw new ValidationError("CSV has an unclosed quote.");
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  return rows;
}

const list = (v) => (Array.isArray(v) ? v : String(v ?? "").split(/[;|]/)).map((x) => String(x).trim()).filter(Boolean);

function normaliseConcept(r) {
  return { name: String(r.name ?? "").trim(), description: String(r.description ?? "").trim(), level: String(r.level || "Beginner").trim(), prerequisites: list(r.prerequisites) };
}
function normaliseQuestion(r) {
  return { title: String(r.title ?? "").trim(), year: String(r.year ?? "").trim(), difficulty: String(r.difficulty || "Medium").trim(), tests: list(r.tests) };
}

/** Returns { concepts: [...], questions: [...] } of normalised, still-unvalidated rows. */
export function parseRecords({ format, kind, content }) {
  if (typeof content !== "string" || !content.trim()) throw new ValidationError("There is no file content to import.");
  if (content.length > MAX_IMPORT_CHARS) throw new ValidationError("The import is too large (limit 500,000 characters).");
  let concepts = [], questions = [];
  if (format === "json") {
    let data;
    try { data = JSON.parse(content); } catch (e) { throw new ValidationError(`Invalid JSON: ${e.message}`); }
    if (Array.isArray(data)) {
      if (kind === "questions") questions = data; else if (kind === "concepts") concepts = data;
      else throw new ValidationError('A top-level JSON array needs kind "concepts" or "questions".');
    } else if (data && typeof data === "object") {
      concepts = data.concepts ?? []; questions = data.questions ?? [];
    } else throw new ValidationError("JSON must be an object with concepts/questions arrays.");
    if (!Array.isArray(concepts) || !Array.isArray(questions)) throw new ValidationError('"concepts" and "questions" must be arrays.');
  } else if (format === "csv") {
    if (kind !== "concepts" && kind !== "questions") throw new ValidationError('CSV import needs kind "concepts" or "questions".');
    const rows = parseCsv(content);
    if (rows.length < 2) throw new ValidationError("CSV needs a header row and at least one data row.");
    const headers = rows[0].map((h) => h.trim().toLowerCase());
    const need = kind === "concepts" ? ["name"] : ["title", "year", "tests"];
    const missing = need.filter((h) => !headers.includes(h));
    if (missing.length) throw new ValidationError(`CSV is missing required column(s): ${missing.join(", ")}.`);
    const objects = rows.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ""])));
    if (kind === "concepts") concepts = objects; else questions = objects;
  } else throw new ValidationError('Format must be "json" or "csv".');

  if (concepts.length + questions.length > MAX_IMPORT_ROWS) throw new ValidationError(`Too many rows (limit ${MAX_IMPORT_ROWS}).`);
  if (!concepts.length && !questions.length) throw new ValidationError("The file contains no concepts or questions.");
  const obj = (r) => (r && typeof r === "object" && !Array.isArray(r) ? r : {});
  return { concepts: concepts.map((r) => normaliseConcept(obj(r))), questions: questions.map((r) => normaliseQuestion(obj(r))) };
}
