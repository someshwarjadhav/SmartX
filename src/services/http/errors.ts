export type ApiErrorKind = 'timeout' | 'network' | 'auth' | 'server' | 'parse' | 'config' | 'cancelled';

/** Messages of failed server calls, remembered so the screen can swap them for one common warning. */
const backendMessages = new Set<string>();
/** These are meant for the user to read (login, import and row checks), so they are shown as they are. */
const KEEP = /username|password|^Farmers were imported|^Farmer \S+:|^The entries could not be loaded|^Something went wrong while loading/i;

export const isFromBackend = (text: string): boolean =>
  backendMessages.has(text) ||
  [...backendMessages].some((m) => m.length >= 12 && text.includes(m));

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  constructor(message: string, kind: ApiErrorKind = 'server') {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    if (kind === 'server' && message && !KEEP.test(message)) backendMessages.add(message);
  }
}

export class EmptyReplyError extends ApiError {
  constructor(message = 'The server sent an empty reply.') {
    super(message, 'parse');
    this.name = 'EmptyReplyError';
  }
}

export const isEmptyReply = (e: unknown): e is EmptyReplyError => e instanceof EmptyReplyError;

/** A request that was dropped on purpose (the person left the page or changed the filters). Never shown as an error. */
export const isCancelled = (e: unknown): boolean => e instanceof ApiError && e.kind === 'cancelled';
