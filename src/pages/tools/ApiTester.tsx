import type * as React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
  Send,
  Square,
  Trash2,
  X,
  Zap,
} from "lucide-react";

type Method = "GET" | "POST";
interface Pair {
  id: number;
  key: string;
  value: string;
  on: boolean;
}
interface Result {
  status: number;
  statusText: string;
  ms: number;
  size: number;
  body: string;
  headers: Array<[string, string]>;
  truncated: boolean;
}
interface ReqTab {
  id: number;
  name: string;
  reqId: string;
  method: Method;
  url: string;
  params: Pair[];
  headers: Pair[];
  body: string;
  bodyType: "none" | "raw";
  rawType: "json" | "text";
  auth: boolean;
  secret: string[];
  capture: boolean;
  sub: "params" | "auth" | "headers" | "body";
  view: "body" | "headers";
  fmt: "pretty" | "raw";
  busy: boolean;
  error: string;
  note: string;
  result: Result | null;
}

interface Req {
  kind: "request";
  id: string;
  name: string;
  method: Method;
  path: string;
  params: string[];
  auth: boolean;
  secret: string[];
  capture: boolean;
}
interface Box {
  kind: "collection" | "folder";
  id: string;
  name: string;
  open: boolean;
  items: Node[];
}
type Node = Req | Box;

const SERVER = "https://dpu.shivinfotech.co.in";
const TOKEN_KEY = "apitester.token";
const TOKEN_ORIGIN_KEY = "apitester.tokenorigin";
const COLS_KEY = "apitester.collections.v2";
const MAX_SHOWN = 400_000;
const MAX_HIGHLIGHT_LINES = 3000;
const TIMEOUT_MS = 90_000;
const MASK = "••••••";
const METHODS: Method[] = ["GET", "POST"];

const DEFAULT_TREE: Node[] = [
  {
    kind: "collection",
    id: "c-smartx",
    name: "SmartX",
    open: true,
    items: [
      {
        kind: "folder",
        id: "f-bond",
        name: "STIPLBOND",
        open: true,
        items: [
          {
            kind: "request",
            id: "login",
            name: "Login",
            method: "GET",
            path: "/api/stiplbond/Login",
            params: ["username", "password"],
            auth: false,
            secret: ["password"],
            capture: true,
          },
        ],
      },
      {
        kind: "folder",
        id: "f-dpu",
        name: "STIPLDPU",
        open: true,
        items: [
          {
            kind: "request",
            id: "ratelist",
            name: "RateList",
            method: "GET",
            path: "/api/STIPLDpu/RateList",
            params: ["stationid"],
            auth: true,
            secret: [],
            capture: false,
          },
          {
            kind: "request",
            id: "ratefatlistdata",
            name: "RateFatListData",
            method: "GET",
            path: "/api/STIPLDpu/RateFatListData",
            params: ["stationid", "fromfat", "tofat", "date", "milktype", "flag"],
            auth: true,
            secret: [],
            capture: false,
          },
          {
            kind: "request",
            id: "ratesnflistdata",
            name: "RateSNFListData",
            method: "GET",
            path: "/api/STIPLDpu/RateSNFListData",
            params: ["stationid", "fromsnf", "tosnf", "date", "milktype", "flag"],
            auth: true,
            secret: [],
            capture: false,
          },
          {
            kind: "request",
            id: "farmerdata",
            name: "FarmerData",
            method: "GET",
            path: "/api/stipldpu/FarmerData",
            params: ["stationid"],
            auth: true,
            secret: [],
            capture: false,
          },
          {
            kind: "request",
            id: "farmernames",
            name: "FarmerNames",
            method: "GET",
            path: "/api/STIPLDpu/FarmerNames",
            params: ["stationid", "fromid", "toid"],
            auth: true,
            secret: [],
            capture: false,
          },
          {
            kind: "request",
            id: "dpusettings",
            name: "DPUsettings",
            method: "GET",
            path: "/api/STIPLDpu/DPUsettings",
            params: ["stationid", "deviceid"],
            auth: true,
            secret: [],
            capture: false,
          },
        ],
      },
    ],
  },
];

const nid = () => `n${Math.random().toString(36).slice(2, 10)}`;
let uid = 1;
const pair = (key = "", value = ""): Pair => ({
  id: uid++,
  key,
  value,
  on: true,
});

const store = {
  get: (k: string) => {
    try {
      return sessionStorage.getItem(k) ?? "";
    } catch {
      return "";
    }
  },
  set: (k: string, v: string) => {
    try {
      if (v) sessionStorage.setItem(k, v);
      else sessionStorage.removeItem(k);
    } catch {
      /* storage blocked */
    }
  },
};

const loadCols = (): Node[] => {
  try {
    const raw = store.get(COLS_KEY);
    if (!raw) return DEFAULT_TREE;
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? (v as Node[]) : DEFAULT_TREE;
  } catch {
    return DEFAULT_TREE;
  }
};

const detectDark = (): boolean => {
  if (typeof document === "undefined") return false;
  const els = [document.documentElement, document.body];
  const flagged = els.some(
    (el) =>
      el.classList.contains("dark") ||
      el.getAttribute("data-theme") === "dark" ||
      el.getAttribute("data-mode") === "dark" ||
      el.getAttribute("data-bs-theme") === "dark",
  );
  return (
    flagged || getComputedStyle(document.documentElement).colorScheme === "dark"
  );
};
const useIsDark = (): boolean => {
  const [dark, setDark] = useState(detectDark);
  useEffect(() => {
    const read = () => setDark(detectDark());
    read();
    const mo = new MutationObserver(read);
    for (const el of [document.documentElement, document.body])
      mo.observe(el, {
        attributes: true,
        attributeFilter: [
          "class",
          "data-theme",
          "data-mode",
          "data-bs-theme",
          "style",
        ],
      });
    return () => mo.disconnect();
  }, []);
  return dark;
};

const mapTree = (nodes: Node[], f: (n: Node) => Node | null): Node[] =>
  nodes.flatMap((n): Node[] => {
    const r = f(n);
    if (!r) return [];
    return r.kind === "request" ? [r] : [{ ...r, items: mapTree(r.items, f) }];
  });
const addChild = (nodes: Node[], parentId: string, child: Node): Node[] =>
  mapTree(nodes, (n) =>
    n.id === parentId && n.kind !== "request"
      ? { ...n, open: true, items: [...n.items, child] }
      : n,
  );
const dupIn = (nodes: Node[], id: string): Node[] =>
  nodes.flatMap((n): Node[] => {
    if (n.id === id) return [n, cloneNode(n)];
    return n.kind === "request" ? [n] : [{ ...n, items: dupIn(n.items, id) }];
  });
const cloneNode = (n: Node, top = true): Node => {
  const name = top ? `${n.name} copy` : n.name;
  return n.kind === "request"
    ? { ...n, id: nid(), name, params: [...n.params], secret: [...n.secret] }
    : { ...n, id: nid(), name, items: n.items.map((c) => cloneNode(c, false)) };
};
const collectIds = (n: Node): string[] =>
  n.kind === "request" ? [n.id] : n.items.flatMap(collectIds);
const findPath = (
  nodes: Node[],
  id: string,
  trail: string[] = [],
): string[] | null => {
  for (const n of nodes) {
    const p = [...trail, n.name];
    if (n.id === id) return p;
    if (n.kind !== "request") {
      const r = findPath(n.items, id, p);
      if (r) return r;
    }
  }
  return null;
};
const firstReq = (nodes: Node[]): Req | null => {
  for (const n of nodes) {
    if (n.kind === "request") return n;
    const r = firstReq(n.items);
    if (r) return r;
  }
  return null;
};

const cleanServer = (s: string) => s.trim().replace(/\/+$/, "");
const originOf = (u: string): string | null => {
  try {
    return new URL(u).origin;
  } catch {
    return null;
  }
};
const bytes = (n: number) =>
  n < 1024
    ? `${n} B`
    : n < 1048576
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1048576).toFixed(2)} MB`;
const pretty = (t: string) => {
  try {
    return JSON.stringify(JSON.parse(t), null, 2);
  } catch {
    return t;
  }
};
const dec = (s: string) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
};

const extractToken = (text: string): string => {
  try {
    const entries = Object.entries(JSON.parse(text) as Record<string, unknown>);
    const ok = entries.find(([k]) => k.toLowerCase() === "success")?.[1];
    const msg = entries.find(([k]) =>
      ["message", "token", "access_token"].includes(k.toLowerCase()),
    )?.[1];
    return ok !== false && typeof msg === "string" ? msg.trim() : "";
  } catch {
    return "";
  }
};

const composeUrl = (path: string, params: Pair[], secret: string[]): string => {
  const q = params
    .filter((p) => p.on && p.key.trim())
    .map(
      (p) =>
        `${p.key}=${secret.includes(p.key.trim().toLowerCase()) && p.value ? MASK : p.value}`,
    )
    .join("&");
  return q ? `${path}?${q}` : path;
};
const pathOf = (url: string) => url.split("?")[0] ?? "";

const makeTab = (p: Req | null, carry: Record<string, string>): ReqTab => {
  const params = (p?.params ?? []).map((k) =>
    pair(k, p?.secret.includes(k) ? "" : (carry[k] ?? "")),
  );
  const secret = p?.secret ?? [];
  const path = `${cleanServer(SERVER)}${p?.path ?? "/api/"}`;
  return {
    id: uid++,
    name: p?.name ?? "New Request",
    reqId: p?.id ?? "",
    method: p?.method ?? "GET",
    url: composeUrl(path, params, secret),
    params,
    headers: [],
    body: "",
    bodyType: "none",
    rawType: "json",
    auth: p?.auth ?? true,
    secret,
    capture: !!p?.capture,
    sub: "params",
    view: "body",
    fmt: "pretty",
    busy: false,
    error: "",
    note: "",
    result: null,
  };
};

const METHOD_TONE: Record<Method, string> = {
  GET: "text-emerald-600 dark:text-emerald-400",
  POST: "text-amber-600 dark:text-amber-400",
};

const field =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[13px] text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:ring-blue-500/30";

const TOKEN =
  /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
const highlightLine = (line: string): React.ReactNode[] => {
  const out: React.ReactNode[] = [];
  let last = 0;
  let i = 0;
  let m: RegExpExecArray | null;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(line)) !== null) {
    if (m.index > last) out.push(line.slice(last, m.index));
    const cls = m[1]
      ? m[2]
        ? "text-rose-700 dark:text-rose-400"
        : "text-emerald-700 dark:text-emerald-400"
      : m[3]
        ? "text-orange-600 dark:text-orange-400"
        : "text-blue-700 dark:text-sky-400";
    out.push(
      <span key={i++} className={cls}>
        {m[1] ?? m[0]}
      </span>,
    );
    if (m[2]) out.push(m[2]);
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push(line.slice(last));
  return out;
};

const CodeView: React.FC<{ text: string; highlight: boolean }> = ({
  text,
  highlight,
}) => {
  const lines = useMemo(() => text.split("\n"), [text]);
  const hl = highlight && lines.length <= MAX_HIGHLIGHT_LINES;
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/70 py-2 font-mono text-[12.5px] leading-5 dark:border-slate-700 dark:bg-slate-950/60">
      {lines.map((l, i) => (
        <div key={i} className="flex">
          <span className="w-10 shrink-0 select-none pr-3 text-right text-slate-400 dark:text-slate-600 sm:w-12">
            {i + 1}
          </span>
          <span className="min-w-0 flex-1 whitespace-pre-wrap break-all pr-3 text-slate-800 dark:text-slate-200">
            {hl ? highlightLine(l) : l}
          </span>
        </div>
      ))}
    </div>
  );
};

const CopyBtn: React.FC<{ text: string }> = ({ text }) => {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        });
      }}
      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
    >
      {done ? (
        <Check size={13} className="text-emerald-600 dark:text-emerald-400" />
      ) : (
        <Copy size={13} />
      )}
      {done ? "Copied" : "Copy"}
    </button>
  );
};

const MenuItem: React.FC<{
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}> = ({ icon, label, onClick, danger = false }) => (
  <button
    type="button"
    role="menuitem"
    onClick={onClick}
    className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left ${danger ? "text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10" : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"}`}
  >
    <span className="shrink-0 opacity-80">{icon}</span>
    {label}
  </button>
);

const KV: React.FC<{
  rows: Pair[];
  onChange: (r: Pair[]) => void;
  secret?: string[];
  kp: string;
}> = ({ rows, onChange, secret = [], kp }) => {
  const upd = (id: number, patch: Partial<Pair>) =>
    onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const cell =
    "w-full min-w-0 bg-transparent px-2.5 py-2 text-[13px] text-slate-800 outline-none placeholder:text-slate-400 focus:bg-blue-50/60 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-blue-500/10";
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white text-[13px] dark:border-slate-700 dark:bg-slate-900">
      <div className="grid grid-cols-[36px_1fr_1.3fr_36px] border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-400">
        <span />
        <span className="border-l border-slate-200 px-2.5 py-2 dark:border-slate-700">
          Key
        </span>
        <span className="border-l border-slate-200 px-2.5 py-2 dark:border-slate-700">
          Value
        </span>
        <span />
      </div>
      {rows.map((r) => {
        const isSecret = secret.includes(r.key.trim().toLowerCase());
        return (
          <div
            key={r.id}
            className="grid grid-cols-[36px_1fr_1.3fr_36px] items-center border-b border-slate-100 last:border-b-0 dark:border-slate-800"
          >
            <input
              type="checkbox"
              checked={r.on}
              onChange={(e) => upd(r.id, { on: e.target.checked })}
              aria-label="Enable row"
              className="mx-auto h-4 w-4 rounded accent-blue-600"
            />
            <input
              className={`${cell} border-l border-slate-100 dark:border-slate-800`}
              placeholder={kp}
              value={r.key}
              onChange={(e) => upd(r.id, { key: e.target.value })}
              spellCheck={false}
            />
            <input
              className={`${cell} border-l border-slate-100 dark:border-slate-800`}
              placeholder="Value"
              value={r.value}
              spellCheck={false}
              type={isSecret ? "password" : "text"}
              autoComplete={isSecret ? "current-password" : "off"}
              onChange={(e) => upd(r.id, { value: e.target.value })}
            />
            <button
              type="button"
              onClick={() => onChange(rows.filter((x) => x.id !== r.id))}
              aria-label="Remove row"
              className="mx-auto rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:text-slate-500 dark:hover:bg-red-500/10 dark:hover:text-red-400"
            >
              <Trash2 size={14} />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => onChange([...rows, pair()])}
        className="flex w-full items-center gap-1.5 border-t border-slate-100 px-3 py-2.5 text-xs font-medium text-blue-600 hover:bg-blue-50/60 dark:border-slate-800 dark:text-blue-400 dark:hover:bg-blue-500/10"
      >
        <Plus size={13} /> Add row
      </button>
    </div>
  );
};

const BodyEditor: React.FC<{
  value: string;
  onChange: (v: string) => void;
  json: boolean;
  placeholder?: string;
  label: string;
}> = ({ value, onChange, json, placeholder, label }) => {
  const lines = useMemo(() => value.split("\n"), [value]);
  const hl = json && lines.length <= MAX_HIGHLIGHT_LINES;
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Tab" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey)
      return;
    e.preventDefault();
    const el = e.currentTarget;
    const s = el.selectionStart;
    if (document.execCommand("insertText", false, "  ")) return;
    onChange(`${value.slice(0, s)}  ${value.slice(el.selectionEnd)}`);
    requestAnimationFrame(() => {
      el.selectionStart = s + 2;
      el.selectionEnd = s + 2;
    });
  };
  const shared =
    "font-mono text-[12.5px] leading-5 whitespace-pre-wrap break-all";
  return (
    <div className="max-h-80 overflow-auto rounded-lg border border-slate-300 bg-white transition focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100 dark:border-slate-600 dark:bg-slate-900 dark:focus-within:border-blue-400 dark:focus-within:ring-blue-500/30">
      <div className="relative min-h-[170px]">
        <div
          aria-hidden="true"
          className={`pointer-events-none py-2 ${shared}`}
          style={{ tabSize: 2 }}
        >
          {lines.map((l, i) => (
            <div key={i} className="flex">
              <span className="w-12 shrink-0 select-none pr-3 text-right text-slate-400 dark:text-slate-600">
                {i + 1}
              </span>
              <span className="min-w-0 flex-1 pr-3 text-slate-800 dark:text-slate-200">
                {hl ? highlightLine(l) : l}
                {l === "" ? " " : ""}
              </span>
            </div>
          ))}
        </div>
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap="soft"
          aria-label={label}
          placeholder={placeholder}
          style={{ tabSize: 2 }}
          className={`absolute inset-0 h-full w-full resize-none overflow-hidden bg-transparent py-2 pl-12 pr-3 text-transparent caret-slate-800 outline-none selection:bg-blue-500/25 placeholder:text-slate-400 dark:caret-slate-100 dark:placeholder:text-slate-600 ${shared}`}
        />
      </div>
    </div>
  );
};

const ApiTester: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const isDark = useIsDark();
  const [token, setToken] = useState(() => store.get(TOKEN_KEY));
  const [tokenOrigin, setTokenOrigin] = useState(() =>
    store.get(TOKEN_ORIGIN_KEY),
  );
  const [showToken, setShowToken] = useState(false);
  const [cols, setCols] = useState<Node[]>(loadCols);
  const [tabs, setTabs] = useState<ReqTab[]>(() => [
    makeTab(firstReq(cols), {}),
  ]);
  const [activeId, setActiveId] = useState(() => tabs[0]!.id);
  const [filter, setFilter] = useState("");
  const [side, setSide] = useState(() =>
    typeof window === "undefined" ? true : window.innerWidth >= 768,
  );
  const [menu, setMenu] = useState<{ x: number; y: number; node: Node } | null>(
    null,
  );
  const [confirmDel, setConfirmDel] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [methodOpen, setMethodOpen] = useState(false);
  const [reqH, setReqH] = useState<number | null>(null);
  const secRef = useRef<HTMLElement>(null);
  const reqRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; h: number } | null>(null);
  const cancelRename = useRef(false);
  const ctrls = useRef(new Map<number, AbortController>());
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  useEffect(() => {
    store.set(TOKEN_KEY, token);
  }, [token]);
  useEffect(() => {
    store.set(TOKEN_ORIGIN_KEY, tokenOrigin);
  }, [tokenOrigin]);
  useEffect(() => {
    store.set(COLS_KEY, JSON.stringify(cols));
  }, [cols]);
  useEffect(() => {
    const c = ctrls.current;
    return () => c.forEach((x) => x.abort());
  }, []);
  useEffect(() => {
    if (!menu && !methodOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenu(null);
        setMethodOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu, methodOpen]);

  const tab = tabs.find((t) => t.id === activeId) ?? tabs[0]!;
  const patch = (id: number, p: Partial<ReqTab>) =>
    setTabs((all) => all.map((t) => (t.id === id ? { ...t, ...p } : t)));

  const carry = () => {
    const out: Record<string, string> = {};
    for (const p of tab.params)
      if (p.value && !tab.secret.includes(p.key.toLowerCase()))
        out[p.key] = p.value;
    return out;
  };

  const hideSideOnMobile = () => {
    if (typeof window !== "undefined" && window.innerWidth < 768)
      setSide(false);
  };

  const openReq = (r: Req, closeSide = true) => {
    const existing = tabsRef.current.find((t) => t.reqId === r.id);
    if (existing) {
      setActiveId(existing.id);
    } else {
      const t = makeTab(r, carry());
      setTabs((all) => [...all, t]);
      setActiveId(t.id);
    }
    if (closeSide) hideSideOnMobile();
  };

  const newTab = () => {
    const t = makeTab(null, carry());
    setTabs((all) => [...all, t]);
    setActiveId(t.id);
  };

  const closeTabs = (ids: number[]) => {
    ids.forEach((id) => {
      ctrls.current.get(id)?.abort();
      ctrls.current.delete(id);
    });
    const rest = tabs.filter((t) => !ids.includes(t.id));
    if (!rest.length) {
      const t = makeTab(null, {});
      setTabs([t]);
      setActiveId(t.id);
      return;
    }
    setTabs(rest);
    if (ids.includes(activeId)) setActiveId(rest[rest.length - 1]!.id);
  };
  const closeTab = (id: number) => closeTabs([id]);

  const startRename = (id: string) => {
    cancelRename.current = false;
    setRenaming(id);
  };
  const commitRename = (id: string, val: string) => {
    setRenaming(null);
    const v = val.trim();
    if (!v) return;
    setCols((c) => mapTree(c, (n) => (n.id === id ? { ...n, name: v } : n)));
    setTabs((all) => all.map((t) => (t.reqId === id ? { ...t, name: v } : t)));
  };
  const newCollection = () => {
    const b: Box = {
      kind: "collection",
      id: nid(),
      name: "New Collection",
      open: true,
      items: [],
    };
    setCols((c) => [...c, b]);
    setSide(true);
    startRename(b.id);
  };
  const addFolder = (parentId: string) => {
    const b: Box = {
      kind: "folder",
      id: nid(),
      name: "New Folder",
      open: true,
      items: [],
    };
    setCols((c) => addChild(c, parentId, b));
    startRename(b.id);
  };
  const addReq = (parentId: string) => {
    const r: Req = {
      kind: "request",
      id: nid(),
      name: "New Request",
      method: "GET",
      path: "/api/",
      params: [],
      auth: true,
      secret: [],
      capture: false,
    };
    setCols((c) => addChild(c, parentId, r));
    openReq(r, false);
    startRename(r.id);
  };
  const duplicate = (id: string) => setCols((c) => dupIn(c, id));
  const removeNode = (n: Node) => {
    const ids = collectIds(n);
    const tabIds = tabs
      .filter((t) => t.reqId && ids.includes(t.reqId))
      .map((t) => t.id);
    if (tabIds.length) closeTabs(tabIds);
    setCols((c) => mapTree(c, (x) => (x.id === n.id ? null : x)));
  };
  const toggle = (id: string) =>
    setCols((c) =>
      mapTree(c, (n) =>
        n.id === id && n.kind !== "request" ? { ...n, open: !n.open } : n,
      ),
    );
  const openMenu = (x: number, y: number, node: Node) => {
    setConfirmDel(false);
    setMenu({ x, y, node });
  };

  const changeMethod = (m: Method) => {
    patch(tab.id, { method: m });
    if (tab.reqId)
      setCols((c) =>
        mapTree(c, (n) =>
          n.id === tab.reqId && n.kind === "request" ? { ...n, method: m } : n,
        ),
      );
    setMethodOpen(false);
  };

  const clampH = (h: number) =>
    Math.min(
      Math.max(120, (secRef.current?.clientHeight ?? 600) - 170),
      Math.max(120, h),
    );
  const onSplitDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, h: reqRef.current?.offsetHeight ?? 300 };
  };
  const onSplitMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current)
      setReqH(clampH(drag.current.h + e.clientY - drag.current.y));
  };
  const onSplitUp = () => {
    drag.current = null;
  };
  const onSplitKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      setReqH(
        clampH(
          (reqRef.current?.offsetHeight ?? 300) +
            (e.key === "ArrowDown" ? 24 : -24),
        ),
      );
    } else if (e.key === "Home") setReqH(null);
  };

  const onParams = (rows: Pair[]) =>
    patch(tab.id, {
      params: rows,
      url: composeUrl(pathOf(tab.url), rows, tab.secret),
    });
  const onUrl = (text: string) => {
    const [path, ...qs] = text.split("?");
    const query = qs.join("?");
    const old = tab.params;
    const parsed: Pair[] =
      query === ""
        ? []
        : query
            .split("&")
            .filter((x) => x !== "")
            .map((kv, i) => {
              const eq = kv.indexOf("=");
              const key = dec(eq < 0 ? kv : kv.slice(0, eq));
              let value = eq < 0 ? "" : dec(kv.slice(eq + 1));
              if (value === MASK)
                value = old.find((o) => o.key === key)?.value ?? "";
              const prev = old.filter((o) => o.on)[i];
              return { id: prev?.id ?? uid++, key, value, on: true };
            });
    patch(tab.id, {
      url: text,
      params: [...parsed, ...old.filter((o) => !o.on)],
    });
    void path;
  };

  const send = async (t: ReqTab) => {
    const fail = (error: string) =>
      patch(t.id, { error, note: "", result: null });
    patch(t.id, { error: "", note: "", result: null });
    const base = cleanServer(SERVER);
    let raw = pathOf(t.url).trim();
    if (!/^https?:\/\//i.test(raw))
      raw = `${base}${raw.startsWith("/") ? "" : "/"}${raw}`;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return fail(
        "The URL is not valid. It should look like https://server/api/…",
      );
    }
    if (url.protocol !== "http:" && url.protocol !== "https:")
      return fail("Only http:// and https:// URLs are allowed.");
    if (window.location.protocol === "https:" && url.protocol === "http:")
      return fail(
        "This page is opened over https, so the browser blocks http:// calls (mixed content). Use the https:// base URL, or open this tool from an http:// address on the office network.",
      );
    for (const p of t.params)
      if (p.on && p.key.trim()) url.searchParams.append(p.key.trim(), p.value);

    const h = new Headers();
    for (const r of t.headers)
      if (r.on && r.key.trim()) {
        try {
          h.set(r.key.trim(), r.value);
        } catch {
          return fail(`Invalid header name: ${r.key}`);
        }
      }
    if (t.auth && !h.has("Authorization")) {
      if (!token)
        return fail(
          "No token yet. Send the Login request first, or paste a token in the Authorization tab.",
        );
      const allowed = tokenOrigin || originOf(base);
      if (url.origin !== allowed)
        return fail(
          `This token belongs to ${allowed}. It is not sent to ${url.origin}. Send the Login request for this server first.`,
        );
      h.set("Authorization", `Bearer ${token}`);
    }
    h.set("Accept", "application/json, text/plain, */*");
    const hasBody =
      t.method !== "GET" && t.bodyType === "raw" && t.body.trim() !== "";
    if (hasBody && !h.has("Content-Type"))
      h.set(
        "Content-Type",
        t.rawType === "json" ? "application/json" : "text/plain",
      );

    const ctl = new AbortController();
    ctrls.current.set(t.id, ctl);
    const timer = setTimeout(() => ctl.abort("timeout"), TIMEOUT_MS);
    patch(t.id, { busy: true });
    const t0 = performance.now();
    try {
      const res = await fetch(url.toString(), {
        method: t.method,
        headers: h,
        body: hasBody ? t.body : undefined,
        signal: ctl.signal,
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        redirect: "follow",
      });
      const text = await res.text();
      const result: Result = {
        status: res.status,
        statusText: res.statusText,
        ms: Math.round(performance.now() - t0),
        size: new Blob([text]).size,
        body: text.length > MAX_SHOWN ? text.slice(0, MAX_SHOWN) : text,
        truncated: text.length > MAX_SHOWN,
        headers: Array.from(res.headers.entries()),
      };
      let note = "";
      if (t.capture && res.ok) {
        const tk = extractToken(text);
        if (tk) {
          setToken(tk);
          setTokenOrigin(url.origin);
          note =
            "Token saved. It is attached automatically to your other requests.";
        } else
          note = "Login responded, but no token was found in the response.";
      }
      patch(t.id, { result, note, view: "body" });
    } catch {
      fail(
        ctl.signal.aborted
          ? ctl.signal.reason === "timeout"
            ? "Request timed out after 90 seconds."
            : "Request cancelled."
          : "Could not reach the server (network error, CORS block, VPN not connected, or wrong address). Check the URL and that the VPN is on.",
      );
    } finally {
      clearTimeout(timer);
      ctrls.current.delete(t.id);
      patch(t.id, { busy: false });
    }
  };

  const q = filter.trim().toLowerCase();
  const visible = (n: Node): boolean =>
    !q ||
    n.name.toLowerCase().includes(q) ||
    (n.kind !== "request" && n.items.some(visible));
  const r = tab.result;
  const statusTone = r
    ? r.status < 300
      ? "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30"
      : r.status < 500
        ? "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30"
        : "bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30"
    : "";
  const body = r ? (tab.fmt === "pretty" ? pretty(r.body) : r.body) : "";
  const enabledParams = tab.params.filter((p) => p.on && p.key.trim()).length;
  const enabledHeaders = tab.headers.filter((p) => p.on && p.key.trim()).length;
  const crumb = tab.reqId
    ? (findPath(cols, tab.reqId) ?? [tab.name]).slice(0, -1)
    : [];

  const subTabs: Array<{
    id: ReqTab["sub"];
    label: string;
    dot: boolean;
    count?: number;
  }> = [
    { id: "params", label: "Params", dot: enabledParams > 0 },
    { id: "auth", label: "Authorization", dot: tab.auth && !!token },
    {
      id: "headers",
      label: "Headers",
      dot: enabledHeaders > 0,
      count: enabledHeaders,
    },
    {
      id: "body",
      label: "Body",
      dot: tab.bodyType === "raw" && tab.body.trim() !== "",
    },
  ];

  const renderNode = (n: Node, depth: number): React.ReactNode => {
    const isReq = n.kind === "request";
    const isRenaming = renaming === n.id;
    const active = isReq && tab.reqId === n.id;
    const hit = n.name.toLowerCase().includes(q);
    const kids = isReq ? [] : q && !hit ? n.items.filter(visible) : n.items;
    const isOpen = !isReq && (n.open || !!q);
    const menuOn = menu?.node.id === n.id;
    return (
      <div key={n.id}>
        <div
          style={{ paddingLeft: 6 + depth * 14 }}
          onContextMenu={(e) => {
            e.preventDefault();
            openMenu(e.clientX, e.clientY, n);
          }}
          className={`group flex items-center gap-0.5 rounded-md pr-1 ${active ? "bg-blue-100/80 dark:bg-blue-500/20" : menuOn ? "bg-slate-200/70 dark:bg-slate-700/60" : "hover:bg-slate-200/60 dark:hover:bg-slate-700/50"}`}
        >
          {isRenaming ? (
            <input
              autoFocus
              defaultValue={n.name}
              spellCheck={false}
              aria-label="Rename"
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => {
                if (e.key === "Enter")
                  commitRename(n.id, e.currentTarget.value);
                if (e.key === "Escape") {
                  cancelRename.current = true;
                  setRenaming(null);
                }
              }}
              onBlur={(e) => {
                if (cancelRename.current) {
                  cancelRename.current = false;
                  return;
                }
                commitRename(n.id, e.target.value);
              }}
              className="my-0.5 min-w-0 flex-1 rounded border border-blue-500 bg-white px-1.5 py-1 text-[13px] text-slate-900 outline-none ring-2 ring-blue-100 dark:bg-slate-800 dark:text-white dark:ring-blue-500/30"
            />
          ) : (
            <button
              type="button"
              onClick={() => (n.kind === "request" ? openReq(n) : toggle(n.id))}
              className={`flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left ${active ? "font-medium text-slate-900 dark:text-white" : "text-slate-700 dark:text-slate-300"}`}
            >
              {n.kind === "request" ? (
                <>
                  <span className="w-4 shrink-0" />
                  <span
                    className={`w-8 shrink-0 text-[10px] font-bold ${METHOD_TONE[n.method]}`}
                  >
                    {n.method}
                  </span>
                </>
              ) : (
                <>
                  {isOpen ? (
                    <ChevronDown
                      size={14}
                      className="shrink-0 text-slate-500 dark:text-slate-400"
                    />
                  ) : (
                    <ChevronRight
                      size={14}
                      className="shrink-0 text-slate-500 dark:text-slate-400"
                    />
                  )}
                  {n.kind === "folder" &&
                    (isOpen ? (
                      <FolderOpen
                        size={14}
                        className="shrink-0 text-slate-500 dark:text-slate-400"
                      />
                    ) : (
                      <Folder
                        size={14}
                        className="shrink-0 text-slate-500 dark:text-slate-400"
                      />
                    ))}
                </>
              )}
              <span
                className={`truncate ${n.kind === "collection" ? "font-semibold text-slate-800 dark:text-slate-100" : ""}`}
              >
                {n.name}
              </span>
            </button>
          )}
          {!isRenaming && (
            <span
              className={`flex shrink-0 items-center ${menuOn ? "" : "md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100"}`}
            >
              {n.kind === "collection" && (
                <button
                  type="button"
                  onClick={() => addReq(n.id)}
                  title="Add request"
                  aria-label="Add request"
                  className="rounded p-1 text-slate-500 hover:bg-slate-300/60 dark:text-slate-400 dark:hover:bg-slate-600/50"
                >
                  <Plus size={14} />
                </button>
              )}
              <button
                type="button"
                title="More actions"
                aria-label="More actions"
                onClick={(e) => {
                  e.stopPropagation();
                  const b = e.currentTarget.getBoundingClientRect();
                  openMenu(b.left, b.bottom + 4, n);
                }}
                className="rounded p-1 text-slate-500 hover:bg-slate-300/60 dark:text-slate-400 dark:hover:bg-slate-600/50"
              >
                <MoreHorizontal size={14} />
              </button>
            </span>
          )}
        </div>
        {isOpen && kids.map((k) => renderNode(k, depth + 1))}
        {isOpen && !isReq && n.items.length === 0 && !q && (
          <p
            style={{ paddingLeft: 30 + depth * 14 }}
            className="py-1 text-xs text-slate-400 dark:text-slate-500"
          >
            Empty. Use ⋯ to add a request.
          </p>
        )}
      </div>
    );
  };

  return (
    <div
      className={isDark ? "contents dark" : "contents"}
      data-theme={isDark ? "dark" : "light"}
    >
      <div
        style={{ colorScheme: isDark ? "dark" : "light" }}
        className={`flex flex-col overflow-hidden border border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 ${embedded ? "h-[calc(100vh-8.5rem)] min-h-[640px] rounded-2xl shadow-sm" : "h-screen"}`}
      >
        {/* top bar */}
        <header className="flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-900 sm:gap-3 sm:px-4">
          <button
            type="button"
            onClick={() => setSide((s) => !s)}
            aria-label={side ? "Hide collections" : "Show collections"}
            title={side ? "Hide collections" : "Show collections"}
            className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {side ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </button>
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-600 text-white">
              <Zap size={16} />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-50">
                SmartX API Tester
              </p>
              <p className="hidden truncate text-[11px] text-slate-500 dark:text-slate-400 sm:block">
                Send requests and inspect responses
              </p>
            </div>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* collections */}
          {side && (
            <aside className="flex max-h-[42%] w-full shrink-0 flex-col border-b border-slate-200 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-950/40 md:max-h-none md:w-72 md:border-b-0 md:border-r">
              <div className="p-3 pb-1">
                <div className="relative">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                  />
                  <input
                    className={`${field} pl-9`}
                    placeholder="Search requests"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    aria-label="Search requests"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between px-4 pb-1 pt-2">
                <p className="text-[11px] font-semibold tracking-wide text-slate-500 dark:text-slate-400">
                  COLLECTIONS
                </p>
                <button
                  type="button"
                  onClick={newCollection}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/10"
                >
                  <Plus size={13} /> New
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 text-[13px]">
                {cols.filter(visible).map((n) => renderNode(n, 0))}
                {cols.length === 0 && (
                  <div className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    <p className="mb-3">No collections yet.</p>
                    <button
                      type="button"
                      onClick={newCollection}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700"
                    >
                      <FolderPlus size={13} /> Create collection
                    </button>
                  </div>
                )}
                {cols.length > 0 && q && !cols.some(visible) && (
                  <p className="px-3 py-4 text-xs text-slate-400 dark:text-slate-500">
                    No requests match “{filter.trim()}”.
                  </p>
                )}
              </div>
            </aside>
          )}

          {/* workspace */}
          <section
            ref={secRef}
            className="flex min-h-0 min-w-0 flex-1 flex-col"
          >
            {/* request tabs */}
            <div className="flex items-end overflow-x-auto border-b border-slate-200 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-950/40">
              {tabs.map((t) => (
                <div
                  key={t.id}
                  className={`flex shrink-0 items-center gap-2 border-r border-slate-200 px-3 py-2.5 text-xs dark:border-slate-700 ${t.id === tab.id ? "border-t-2 border-t-blue-500 bg-white font-medium text-slate-900 dark:bg-slate-900 dark:text-white" : "border-t-2 border-t-transparent text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"}`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveId(t.id)}
                    className="flex items-center gap-2"
                  >
                    <span
                      className={`text-[10px] font-bold ${METHOD_TONE[t.method]}`}
                    >
                      {t.method}
                    </span>
                    <span className="max-w-[120px] truncate sm:max-w-[160px]">
                      {t.name}
                    </span>
                    {t.busy && (
                      <Loader2
                        size={11}
                        className="animate-spin text-blue-500"
                      />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => closeTab(t.id)}
                    aria-label={`Close ${t.name}`}
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={newTab}
                aria-label="New tab"
                title="New request tab"
                className="px-3 py-2.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
              >
                <Plus size={15} />
              </button>
            </div>

            {/* request */}
            <div
              ref={reqRef}
              style={reqH === null ? undefined : { height: reqH }}
              className={`shrink-0 overflow-y-auto px-3 pt-3 [scrollbar-width:none] sm:px-5 sm:pt-4 [&::-webkit-scrollbar]:hidden ${reqH === null ? "max-h-[60%]" : ""}`}
            >
              <p className="mb-2.5 truncate text-xs text-slate-500 dark:text-slate-400">
                {crumb.length > 0 && <>{crumb.join(" / ")} / </>}
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  {tab.name}
                </span>
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative min-w-0 flex-1">
                  <div className="flex rounded-lg border border-slate-300 bg-white shadow-sm transition focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100 dark:border-slate-600 dark:bg-slate-800 dark:focus-within:border-blue-400 dark:focus-within:ring-blue-500/30">
                    <button
                      type="button"
                      aria-haspopup="listbox"
                      aria-expanded={methodOpen}
                      aria-label="Method"
                      onClick={() => setMethodOpen((o) => !o)}
                      className={`inline-flex shrink-0 items-center gap-2 rounded-l-lg border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px] font-bold hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 ${METHOD_TONE[tab.method]}`}
                    >
                      {tab.method}
                      <ChevronDown
                        size={14}
                        className={`text-slate-500 transition dark:text-slate-400 ${methodOpen ? "rotate-180" : ""}`}
                      />
                    </button>
                    <input
                      className="min-w-0 flex-1 rounded-r-lg bg-white px-3 py-2.5 font-mono text-[13px] text-slate-800 outline-none placeholder:text-slate-400 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                      value={tab.url}
                      onChange={(e) => onUrl(e.target.value)}
                      spellCheck={false}
                      placeholder="Enter URL or paste text"
                      aria-label="Request URL"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !tab.busy) void send(tab);
                      }}
                    />
                  </div>
                  {methodOpen && (
                    <>
                      <button
                        type="button"
                        aria-label="Close method list"
                        className="fixed inset-0 z-30 cursor-default"
                        onClick={() => setMethodOpen(false)}
                      />
                      <ul
                        role="listbox"
                        className="absolute left-0 top-full z-40 mt-1.5 w-36 rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-600 dark:bg-slate-800"
                      >
                        {METHODS.map((m) => (
                          <li key={m}>
                            <button
                              type="button"
                              role="option"
                              aria-selected={m === tab.method}
                              onClick={() => changeMethod(m)}
                              className={`flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[13px] font-bold ${m === tab.method ? "bg-slate-100 dark:bg-slate-700" : "hover:bg-slate-50 dark:hover:bg-slate-700/60"} ${METHOD_TONE[m]}`}
                            >
                              <span className="grid w-4 place-items-center text-slate-600 dark:text-slate-300">
                                {m === tab.method && <Check size={14} />}
                              </span>
                              {m}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
                {tab.busy ? (
                  <button
                    type="button"
                    onClick={() => ctrls.current.get(tab.id)?.abort("user")}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-red-600 px-6 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-red-700"
                  >
                    <Square size={13} /> Cancel
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void send(tab)}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-blue-600 px-7 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-blue-700"
                  >
                    <Send size={13} /> Send
                  </button>
                )}
              </div>

              <div className="mt-4 flex items-center gap-4 overflow-x-auto border-b border-slate-200 text-[13px] dark:border-slate-700 sm:gap-6">
                {subTabs.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => patch(tab.id, { sub: s.id })}
                    className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 pb-2.5 ${tab.sub === s.id ? "border-blue-600 font-semibold text-slate-900 dark:border-blue-400 dark:text-white" : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"}`}
                  >
                    {s.label}
                    {s.count ? ` (${s.count})` : ""}
                    {s.dot && (
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    )}
                  </button>
                ))}
              </div>

              <div className="py-4">
                {tab.sub === "params" && (
                  <>
                    <p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                      Query Params
                    </p>
                    <KV
                      rows={tab.params}
                      onChange={onParams}
                      secret={tab.secret}
                      kp="Key"
                    />
                  </>
                )}
                {tab.sub === "headers" && (
                  <>
                    <p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                      Headers
                    </p>
                    <KV
                      rows={tab.headers}
                      onChange={(rows) => patch(tab.id, { headers: rows })}
                      kp="Key"
                    />
                  </>
                )}
                {tab.sub === "body" && (
                  <div className="text-[13px]">
                    <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
                      {(["none", "raw"] as const).map((bt) => (
                        <label
                          key={bt}
                          className="flex cursor-pointer items-center gap-2 text-slate-700 dark:text-slate-200"
                        >
                          <input
                            type="radio"
                            name={`body-type-${tab.id}`}
                            checked={tab.bodyType === bt}
                            onChange={() => patch(tab.id, { bodyType: bt })}
                            className="h-3.5 w-3.5 accent-blue-600"
                          />
                          {bt}
                        </label>
                      ))}
                      {tab.bodyType === "raw" && (
                        <select
                          value={tab.rawType}
                          aria-label="Raw body format"
                          onChange={(e) =>
                            patch(tab.id, {
                              rawType: e.target.value as "json" | "text",
                            })
                          }
                          className="cursor-pointer rounded-md bg-transparent py-1 pl-1 pr-2 text-xs font-medium text-blue-600 outline-none hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/10"
                        >
                          <option value="json" className="text-slate-800">
                            JSON
                          </option>
                          <option value="text" className="text-slate-800">
                            Text
                          </option>
                        </select>
                      )}
                    </div>
                    {tab.bodyType === "none" ? (
                      <p className="rounded-lg border border-dashed border-slate-300 px-3 py-6 text-center text-xs text-slate-500 dark:border-slate-600 dark:text-slate-400">
                        This request does not have a body.
                      </p>
                    ) : (
                      <BodyEditor
                        key={tab.id}
                        label="Request body"
                        json={tab.rawType === "json"}
                        value={tab.body}
                        onChange={(v) => patch(tab.id, { body: v })}
                        placeholder={
                          tab.rawType === "json"
                            ? '{ "key": "value" }'
                            : "Enter text"
                        }
                      />
                    )}
                  </div>
                )}
                {tab.sub === "auth" && (
                  <div className="grid max-w-xl gap-3 text-[13px]">
                    <label className="grid gap-1.5 sm:grid-cols-[110px_1fr] sm:items-center sm:gap-3">
                      <span className="text-slate-500 dark:text-slate-400">
                        Auth Type
                      </span>
                      <select
                        className={field}
                        value={tab.auth ? "bearer" : "none"}
                        onChange={(e) =>
                          patch(tab.id, { auth: e.target.value === "bearer" })
                        }
                      >
                        <option value="bearer">Bearer Token</option>
                        <option value="none">No Auth</option>
                      </select>
                    </label>
                    {tab.auth ? (
                      <>
                        <label className="grid gap-1.5 sm:grid-cols-[110px_1fr] sm:items-center sm:gap-3">
                          <span className="text-slate-500 dark:text-slate-400">
                            Token
                          </span>
                          <span className="flex items-center gap-2">
                            <input
                              className={`${field} font-mono text-xs`}
                              type={showToken ? "text" : "password"}
                              value={token}
                              autoComplete="off"
                              spellCheck={false}
                              onChange={(e) => {
                                setToken(e.target.value.trim());
                                setTokenOrigin("");
                              }}
                              placeholder="Filled automatically after Login (or paste one)"
                            />
                            <button
                              type="button"
                              onClick={() => setShowToken((s) => !s)}
                              aria-label={
                                showToken ? "Hide token" : "Show token"
                              }
                              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                            >
                              {showToken ? (
                                <EyeOff size={15} />
                              ) : (
                                <Eye size={15} />
                              )}
                            </button>
                            {token && (
                              <button
                                type="button"
                                onClick={() => {
                                  setToken("");
                                  setTokenOrigin("");
                                }}
                                className="rounded-lg px-2 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                              >
                                Clear
                              </button>
                            )}
                          </span>
                        </label>
                        <p className="text-xs text-slate-500 dark:text-slate-400 sm:pl-[122px]">
                          The token is shared by every request. It is sent as{" "}
                          <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">
                            Authorization: Bearer …
                          </code>{" "}
                          and kept only until you close this tab.
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400 sm:pl-[122px]">
                        This request will be sent without an Authorization
                        header.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div
              role="separator"
              aria-orientation="horizontal"
              tabIndex={0}
              aria-label="Resize request and response"
              title="Drag to resize. Double-click to reset."
              onPointerDown={onSplitDown}
              onPointerMove={onSplitMove}
              onPointerUp={onSplitUp}
              onPointerCancel={onSplitUp}
              onDoubleClick={() => setReqH(null)}
              onKeyDown={onSplitKey}
              className="group relative h-2 shrink-0 cursor-row-resize touch-none select-none outline-none"
            >
              <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-slate-200 transition-colors group-hover:bg-blue-500 group-focus-visible:bg-blue-500 group-active:bg-blue-500 dark:bg-slate-700" />
              <div className="absolute left-1/2 top-1/2 h-1 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-300 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 group-active:opacity-100 dark:bg-slate-600" />
            </div>

            {/* response */}
            <div
              className="flex min-h-0 flex-1 flex-col bg-white dark:bg-slate-900"
              aria-live="polite"
            >
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-3 pt-3 text-[13px] sm:px-5">
                <span className="font-semibold text-slate-900 dark:text-slate-50">
                  Response
                </span>
                {r &&
                  (["body", "headers"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => patch(tab.id, { view: v })}
                      className={`-mb-px border-b-2 pb-1.5 capitalize ${tab.view === v ? "border-blue-600 font-semibold text-slate-900 dark:border-blue-400 dark:text-white" : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"}`}
                    >
                      {v === "headers" ? `Headers (${r.headers.length})` : v}
                    </button>
                  ))}
                {r && (
                  <span className="flex w-full items-center gap-2 text-xs sm:ml-auto sm:w-auto">
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-semibold ring-1 ring-inset ${statusTone}`}
                    >
                      {r.status} {r.statusText}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {r.ms} ms
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {bytes(r.size)}
                    </span>
                  </span>
                )}
              </div>
              {r && tab.view === "body" && (
                <div className="flex items-center gap-2 px-3 py-2 sm:px-5">
                  <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                    {(["pretty", "raw"] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => patch(tab.id, { fmt: f })}
                        className={`rounded-md px-3 py-1 text-xs capitalize ${tab.fmt === f ? "bg-white font-semibold text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"}`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <span className="ml-auto">
                    <CopyBtn text={body} />
                  </span>
                </div>
              )}
              {tab.error && (
                <p
                  role="alert"
                  className="mx-3 mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300 sm:mx-5"
                >
                  {tab.error}
                </p>
              )}
              {tab.note && (
                <p className="mx-3 mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300 sm:mx-5">
                  {tab.note}
                </p>
              )}

              <div className="min-h-0 flex-1 overflow-auto px-3 pb-4 pt-2 sm:px-5">
                {tab.busy && (
                  <p className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500 dark:text-slate-400">
                    <Loader2 size={16} className="animate-spin" /> Sending
                    request…
                  </p>
                )}
                {!tab.busy && !r && !tab.error && (
                  <p className="flex items-center justify-center gap-2 py-8 text-[13px] text-slate-400 dark:text-slate-500">
                    <Send size={14} /> Click Send to see the response here.
                  </p>
                )}
                {r && tab.view === "body" && (
                  <>
                    {body ? (
                      <CodeView text={body} highlight={tab.fmt === "pretty"} />
                    ) : (
                      <p className="py-6 text-sm text-slate-400 dark:text-slate-500">
                        (empty response)
                      </p>
                    )}
                    {r.truncated && (
                      <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                        Showing only the first {bytes(MAX_SHOWN)} of the
                        response.
                      </p>
                    )}
                  </>
                )}
                {r && tab.view === "headers" && (
                  <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-700">
                    {r.headers.map(([k, v]) => (
                      <div
                        key={k}
                        className="grid gap-1 px-3 py-2 sm:grid-cols-[180px_1fr] sm:gap-3"
                      >
                        <dt className="font-medium text-slate-700 dark:text-slate-200">
                          {k}
                        </dt>
                        <dd className="break-all font-mono text-slate-500 dark:text-slate-400">
                          {v}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </div>
          </section>
        </div>

        {menu && (
          <>
            <div
              className="fixed inset-0 z-40"
              onClick={() => setMenu(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu(null);
              }}
            />
            <div
              role="menu"
              style={{
                left: Math.max(
                  8,
                  Math.min(
                    menu.x,
                    (typeof window === "undefined" ? 1000 : window.innerWidth) -
                      208,
                  ),
                ),
                top: Math.max(
                  8,
                  Math.min(
                    menu.y,
                    (typeof window === "undefined" ? 800 : window.innerHeight) -
                      240,
                  ),
                ),
              }}
              className="fixed z-50 w-48 rounded-lg border border-slate-200 bg-white p-1 text-[13px] shadow-xl dark:border-slate-600 dark:bg-slate-800"
            >
              {menu.node.kind !== "request" && (
                <>
                  <MenuItem
                    icon={<Plus size={14} />}
                    label="Add request"
                    onClick={() => {
                      const id = menu.node.id;
                      setMenu(null);
                      addReq(id);
                    }}
                  />
                  <MenuItem
                    icon={<FolderPlus size={14} />}
                    label="Add folder"
                    onClick={() => {
                      const id = menu.node.id;
                      setMenu(null);
                      addFolder(id);
                    }}
                  />
                  <div className="my-1 border-t border-slate-100 dark:border-slate-700" />
                </>
              )}
              <MenuItem
                icon={<Pencil size={14} />}
                label="Rename"
                onClick={() => {
                  const id = menu.node.id;
                  setMenu(null);
                  startRename(id);
                }}
              />
              <MenuItem
                icon={<Copy size={14} />}
                label="Duplicate"
                onClick={() => {
                  const id = menu.node.id;
                  setMenu(null);
                  duplicate(id);
                }}
              />
              <div className="my-1 border-t border-slate-100 dark:border-slate-700" />
              <MenuItem
                danger
                icon={<Trash2 size={14} />}
                label={confirmDel ? "Click again to delete" : "Delete"}
                onClick={() => {
                  if (!confirmDel) {
                    setConfirmDel(true);
                    return;
                  }
                  const n = menu.node;
                  setMenu(null);
                  removeNode(n);
                }}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default ApiTester;