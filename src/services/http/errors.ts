export type ApiErrorKind =
  | "timeout"
  | "network"
  | "auth"
  | "server"
  | "parse"
  | "config"
  | "cancelled";

const backendMessages = new Set<string>();

const KEEP =
  /username|password|freeze milk bill|^Farmers were imported|^Farmer \S+:|^The entries could not be loaded|^Something went wrong while loading/i;

export const isFromBackend = (text: string): boolean =>
  backendMessages.has(text) ||
  [...backendMessages].some((m) => m.length >= 12 && text.includes(m));

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  constructor(message: string, kind: ApiErrorKind = "server") {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    if (kind === "server" && message && !KEEP.test(message))
      backendMessages.add(message);
  }
}

export class EmptyReplyError extends ApiError {
  constructor(message = "The server sent an empty reply.") {
    super(message, "parse");
    this.name = "EmptyReplyError";
  }
}

export const isEmptyReply = (e: unknown): e is EmptyReplyError =>
  e instanceof EmptyReplyError;

export const isCancelled = (e: unknown): boolean =>
  e instanceof ApiError && e.kind === "cancelled";
