import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useNavGroups, type NavGroup } from "../config/nav";

export interface ShortcutItem {
  key: string;
  to: string;
  label: string;
}
export interface ShortcutGroup {
  key: string;
  title: string;
  items: ShortcutItem[];
}
export interface PendingShortcut {
  keys: string[];
  /** title of the section whose page keys are now expected (second key) */
  group?: string;
  options: { key: string; label: string }[];
}

const SLOTS = "abcdefghijklmnopqrstuvwxyz0123456789";
const WAIT_MS = 2000;

// gives every label its own key: first letter of a word first, then any other letter of it
function pickKeys(labels: string[]): string[] {
  const used = new Set<string>();
  return labels.map((label) => {
    const words = label
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    const candidates = [
      ...words.map((w) => w[0]!),
      ...words.join("").split(""),
    ];
    const key =
      candidates.find((c) => !used.has(c)) ??
      [...SLOTS].find((c) => !used.has(c)) ??
      "";
    used.add(key);
    return key;
  });
}

/** One shortcut for every page of the user's menu: G, then the section key, then the page key.
 *  A section with only one page (like Dashboard) needs just G + the section key. */
export function buildShortcuts(groups: NavGroup[]): ShortcutGroup[] {
  const list = groups.map((g) => ({ title: g.title, items: g.items }));
  // the Dashboard must always be reachable
  if (!list.some((g) => g.items.some((i) => i.to === "/"))) {
    list.unshift({
      title: "Dashboard",
      items: [{ to: "/", label: "Dashboard" } as NavGroup["items"][number]],
    });
  }
  const groupKeys = pickKeys(list.map((g) => g.title));
  return list.map((g, gi) => {
    const itemKeys = pickKeys(g.items.map((i) => i.label));
    return {
      key: groupKeys[gi]!,
      title: g.title,
      items: g.items.map((i, ii) => ({
        key: itemKeys[ii]!,
        to: i.to,
        label: i.label,
      })),
    };
  });
}

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
};

export function useGoShortcuts(onHelp: () => void) {
  const navigate = useNavigate();
  const groups = useNavGroups();
  const tree = useMemo(() => buildShortcuts(groups), [groups]);
  const treeRef = useRef(tree);
  treeRef.current = tree;
  const helpRef = useRef(onHelp);
  helpRef.current = onHelp;
  const [pending, setPending] = useState<PendingShortcut | null>(null);

  useEffect(() => {
    let armed = false;
    let prefix: ShortcutGroup | null = null;
    let timer: number | undefined;

    const disarm = () => {
      armed = false;
      prefix = null;
      window.clearTimeout(timer);
      setPending(null);
    };
    const wait = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(disarm, WAIT_MS);
    };

    const onKey = (e: KeyboardEvent) => {
      if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTyping(e.target))
        return;
      const k = e.key.toLowerCase();

      if (!armed) {
        if (k === "g" && !e.shiftKey) {
          armed = true;
          setPending({
            keys: ["G"],
            options: treeRef.current.map((g) => ({
              key: g.key,
              label: g.title,
            })),
          });
          wait();
        } else if (e.key === "?") {
          e.preventDefault();
          helpRef.current();
        }
        return;
      }

      e.preventDefault();
      if (e.key === "Escape") return disarm();

      if (!prefix) {
        const grp = treeRef.current.find((g) => g.key === k);
        if (!grp) return disarm();
        if (grp.items.length === 1) {
          disarm();
          navigate(grp.items[0]!.to);
          return;
        }
        prefix = grp;
        setPending({
          keys: ["G", grp.key],
          group: grp.title,
          options: grp.items.map((i) => ({ key: i.key, label: i.label })),
        });
        wait();
        return;
      }

      const item = prefix.items.find((i) => i.key === k);
      disarm();
      if (item) navigate(item.to);
    };

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(timer);
    };
  }, [navigate]);

  return { tree, pending };
}
