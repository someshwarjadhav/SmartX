import { decryptPayload, encryptPayload } from "./crypto";

export const LOGIN_KEY = "smartX-login";
export const DATA_KEY = "smartX-session-data";

export const MENU_KEY = "smartX-menu";
export const PLANT_KEY = "smartX-plant-settings";

const LEGACY_KEYS = ["smartX-user"];

export function vaultSave(key: string, value: unknown): void {
  try {
    sessionStorage.setItem(key, encryptPayload(value));
  } catch {}
}

export function vaultLoad<T>(key: string): T | null {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const value = decryptPayload(raw);
    return value && typeof value === "object" ? (value as T) : null;
  } catch {
    if (raw) sessionStorage.removeItem(key);
    return null;
  }
}

export function vaultClear(): void {
  draftClearAll();
  for (const k of [LOGIN_KEY, DATA_KEY, MENU_KEY, PLANT_KEY, ...LEGACY_KEYS]) {
    try {
      sessionStorage.removeItem(k);
    } catch {}
  }
}

export function vaultDropLegacy(): void {
  for (const k of LEGACY_KEYS) {
    try {
      sessionStorage.removeItem(k);
    } catch {}
  }
}


const DRAFT_PREFIX = "smartX-draft:";

export function draftSave(key: string, v: unknown): void {
  try {
    sessionStorage.setItem(DRAFT_PREFIX + key, encryptPayload({ v }));
  } catch {
   
    draftRemove(key);
  }
}

export function draftLoad<T>(key: string): { v: T } | null {
  const saved = vaultLoad<{ v: T }>(DRAFT_PREFIX + key);
  return saved && "v" in saved ? saved : null;
}

export function draftRemove(key: string): void {
  try {
    sessionStorage.removeItem(DRAFT_PREFIX + key);
  } catch {}
}

export function draftClearAll(): void {
  try {
    Object.keys(sessionStorage)
      .filter((k) => k.startsWith(DRAFT_PREFIX))
      .forEach((k) => sessionStorage.removeItem(k));
  } catch {}
}