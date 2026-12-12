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

export function friendlyError<T>(text: T): T | string {
  if (typeof text !== "string") return text;
  if (!TECHNICAL.test(text) && !isFromBackend(text)) return text;
  if (import.meta.env.DEV) console.warn("[backend message hidden]", text);
  return BACKEND_WARNING;
}
