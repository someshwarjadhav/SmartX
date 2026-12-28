import { isFromBackend } from "../services/http/errors";

/** Used only when the backend sent no message of its own. */
export const BACKEND_WARNING = "The data could not be loaded.";

/** Technical text that only a server problem produces. */
const TECHNICAL =
  /server (answered|said|refused|rejected|reply|returned|sent)|the gateway|api error|exception|stack ?trace|\bsql\b|object reference|view engine|\\u00[0-9a-f]{2}|\{\s*"|<\/?[a-z!][^>]*>|refused every layout|encryption_key/i;

/** Plain-language server / network problems. */
const SERVER_ISSUE =
  /\bserver\b|\bgateway\b|\bAPI\b|could not be (loaded|read|saved|updated|deleted|frozen|unfrozen)|cannot reach|not reachable|requests? (failed|did not)|did not (answer|respond)|took (too long|longer)|internet connection|timed? ?out/i;
/** Messages the person must still read in their own words. */
const USER_ISSUE = /\bfile\b|\bpdf\b|sign in again|username|password|successfully/i;

/** true when the text is about a server / network problem (used for the warning colour of toasts). */
export function isBackendProblem(text: unknown): boolean {
  if (typeof text !== "string") return false;
  if (text === BACKEND_WARNING) return true;
  const serverIssue = SERVER_ISSUE.test(text) && !USER_ISSUE.test(text);
  return serverIssue || TECHNICAL.test(text) || isFromBackend(text);
}

/** Pulls "message" out of a JSON error body (also works when the body was cut short). */
function messageInBody(body: string): string {
  const t = body.trim();
  if (!t.startsWith("{")) return t;
  const found = t.match(
    /"(?:message|title|error|detail)"\s*:\s*"((?:[^"\\]|\\.)*)/i,
  )?.[1];
  if (!found) return t;
  try {
    return JSON.parse(`"${found}"`) as string;
  } catch {
    return found;
  }
}

/** Removes the wrapper added by the app, so only the words of the backend remain. */
export function backendMessage(text: string): string {
  const t = text.trim();

  const all = t.match(
    /^The server answered "([\s\S]*)" to all \d+ request layouts, so nothing was saved\.$/,
  );
  if (all) return backendMessage(all[1] ?? "");

  const refused = t.match(
    /^The server refused all \d+ request layouts[\s\S]*?Server said: \(1\) ([\s\S]*)$/,
  );
  if (refused)
    return [...new Set((refused[1] ?? "").split(/ \(\d+\) /).map(backendMessage))].join(" | ");

  const wrapped = t.match(/^([\s\S]*?)The server answered with error \d+: ([\s\S]*)$/);
  if (wrapped) return `${wrapped[1]}${messageInBody(wrapped[2] ?? "")}`;

  return messageInBody(t);
}

export function friendlyError<T>(text: T): T | string {
  if (typeof text !== "string" || !isBackendProblem(text)) return text;
  return backendMessage(text) || BACKEND_WARNING;
}
