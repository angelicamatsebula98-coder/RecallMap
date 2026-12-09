// The browser never talks to Relate directly: every call is an Express REST endpoint.
// BASE_URL is "/" during `npm start` and "/Recall_Map/" in the XAMPP production build.
const API = `${import.meta.env.BASE_URL}api`;

export async function request(path, options) {
  let response;
  try { response = await fetch(`${API}${path}`, { headers: { "Content-Type": "application/json" }, ...options }); }
  catch { throw new Error("Cannot reach the RecallMap API on port 3001. Is the server running?"); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}
export const send = (method, body) => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
export const pretty = (s) => String(s).replaceAll("_", " ").toLowerCase();
