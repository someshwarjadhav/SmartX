import { isFromBackend } from "../services/http/errors";

/**
 * Backend problems are never shown in their own words: the user sees this warning instead.
 * To change the wording, edit this one line. Success messages and form validation are untouched.
 */
export const BACKEND_WARNING =
  "Something went wrong. Please try again.";

/** Technical text that only a server problem produces. */
const TECHNICAL =
  /server (answered|said|refused|rejected|reply|returned|sent)|the gateway|api error|exception|stack ?trace|\bsql\b|object reference|view engine|\\u00[0-9a-f]{2}|\{\s*"|<\/?[a-z!][^>]*>|refused every layout|encryption_key/i;

/** Plain-language server / network problems. */
const SERVER_ISSUE =
  /\bserver\b|\bgateway\b|\bAPI\b|could not be (loaded|read|saved|updated|deleted|frozen|unfrozen)|cannot reach|not reachable|requests? (failed|did not)|did not (answer|respond)|took (too long|longer)|internet connection|timed? ?out/i;
/** Messages the person must still read in their own words. */
const USER_ISSUE = /\bfile\b|\bpdf\b|sign in again|username|password|successfully/i;

export function friendlyError<T>(text: T): T | string {
  if (typeof text !== "string") return text;
  const serverIssue = SERVER_ISSUE.test(text) && !USER_ISSUE.test(text);
  if (!serverIssue && !TECHNICAL.test(text) && !isFromBackend(text)) return text;
  if (import.meta.env.DEV) console.warn("[backend message hidden]", text);
  return BACKEND_WARNING;
}
