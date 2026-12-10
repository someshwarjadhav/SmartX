import type * as React from "react";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ChevronsUpDown,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { Card } from "../ui/Card";
import { Button } from "../ui/Button";
import { Select } from "../ui/Fields";
import { cn } from "../../../lib/portal/cn";
import {
  byId,
  type AdjustAccount,
} from "../../../services/billing/adjustMaster.api";

const th =
  "sticky top-0 z-10 whitespace-nowrap border-b border-line bg-soft px-3 py-3 text-left text-xs font-bold uppercase tracking-wide text-mute sm:px-4";
const td = "border-b border-line/70 px-3 py-3 text-sm sm:px-4";
const SIZES = [10, 25, 50];

type SortKey = "id" | "name";
type Dir = "asc" | "desc";

interface PaneProps {
  title: string;
  rows: AdjustAccount[];
  picked: Set<string>;
  onToggle: (id: string) => void;
  empty: string;
}

const Pane: React.FC<PaneProps> = ({
  title,
  rows,
  picked,
  onToggle,
  empty,
}) => {
  const [sort, setSort] = useState<{ key: SortKey; dir: Dir } | null>(null);
  const [size, setSize] = useState(SIZES[0]);
  const [page, setPage] = useState(1);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const m = sort.dir === "asc" ? 1 : -1;
    return rows
      .slice()
      .sort((a, b) =>
        sort.key === "id"
          ? m * byId(a, b)
          : m *
            a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
      );
  }, [rows, sort]);

  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const cur = Math.min(page, pages);
  const visible = sorted.slice((cur - 1) * size, cur * size);
  const from = sorted.length === 0 ? 0 : (cur - 1) * size + 1;
  const to = Math.min(sorted.length, cur * size);

  useEffect(() => {
    if (page > pages) setPage(pages);
  }, [page, pages]);

  const flip = (key: SortKey) =>
    setSort((s) =>
      !s || s.key !== key
        ? { key, dir: "asc" }
        : s.dir === "asc"
          ? { key, dir: "desc" }
          : null,
    );

  const SortIcon = ({ k }: { k: SortKey }) =>
    sort?.key !== k ? (
      <ChevronsUpDown size={12} className="opacity-60" />
    ) : sort.dir === "asc" ? (
      <ArrowUp size={12} className="text-brand" />
    ) : (
      <ArrowDown size={12} className="text-brand" />
    );

  const Head: React.FC<{ k: SortKey; label: string; cls?: string }> = ({
    k,
    label,
    cls,
  }) => (
    <th
      scope="col"
      className={cn(th, cls)}
      aria-sort={
        sort?.key === k
          ? sort.dir === "asc"
            ? "ascending"
            : "descending"
          : "none"
      }
    >
      <button
        type="button"
        onClick={() => flip(k)}
        className="inline-flex items-center gap-1.5 uppercase tracking-wide"
      >
        {label}
        <SortIcon k={k} />
      </button>
    </th>
  );

  return (
    <Card className="flex min-w-0 flex-col overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3.5 sm:px-5">
        <h3 className="font-display text-sm font-bold">{title}</h3>
        <span className="tnum grid h-7 min-w-7 place-items-center rounded-full bg-soft px-2 text-xs font-bold">
          {rows.length}
        </span>
      </div>

      <div className="h-[22rem] overflow-auto border-t border-line">
        <table className="w-full border-separate border-spacing-0">
          <thead>
            <tr>
              <Head k="id" label="ID" cls="w-24" />
              <Head k="name" label="Name" />
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const on = picked.has(r.id);
              return (
                <tr
                  key={r.id}
                  tabIndex={0}
                  aria-selected={on}
                  onClick={() => onToggle(r.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onToggle(r.id);
                    }
                  }}
                  className={cn(
                    "cursor-pointer outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/50",
                    on ? "bg-brand/15" : "hover:bg-brand/[0.06]",
                  )}
                >
                  <td
                    className={cn(
                      td,
                      "tnum",
                      on && "shadow-[inset_4px_0_0_0_rgb(var(--brand))]",
                    )}
                  >
                    {r.id}
                  </td>
                  <td className={cn(td, "break-words")}>{r.name}</td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td
                  colSpan={2}
                  className="px-4 py-10 text-center text-sm text-mute"
                >
                  {empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line bg-soft/50 px-4 py-2.5 text-sm text-mute sm:px-5">
        <label className="flex items-center gap-2">
          <span>Rows</span>
          <div className="w-20">
            <Select
              value={String(size)}
              onChange={(e) => {
                setSize(Number(e.target.value));
                setPage(1);
              }}
              className="h-9"
              aria-label={`${title} rows per page`}
            >
              {SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </div>
        </label>
        <span className="tnum">
          {from} - {to} of {sorted.length}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Previous page"
            disabled={cur <= 1}
            onClick={() => setPage(cur - 1)}
            className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-panel text-ink transition hover:border-brand hover:text-brand disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="tnum px-1">
            Page {cur} / {pages}
          </span>
          <button
            type="button"
            aria-label="Next page"
            disabled={cur >= pages}
            onClick={() => setPage(cur + 1)}
            className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-panel text-ink transition hover:border-brand hover:text-brand disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </Card>
  );
};

interface Props {
  auto: AdjustAccount[];
  manual: AdjustAccount[];
  onChange: (auto: AdjustAccount[], manual: AdjustAccount[]) => void;
}

export const AdjustTransfer: React.FC<Props> = ({ auto, manual, onChange }) => {
  const [pickA, setPickA] = useState<Set<string>>(new Set());
  const [pickM, setPickM] = useState<Set<string>>(new Set());

  const flip = (s: Set<string>, id: string) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  };

  const toManual = (items: AdjustAccount[]) => {
    if (items.length === 0) return;
    const ids = new Set(items.map((i) => i.id));
    onChange(
      auto.filter((a) => !ids.has(a.id)),
      [...manual, ...items],
    );
    setPickA(new Set());
  };

  const toAuto = (items: AdjustAccount[]) => {
    if (items.length === 0) return;
    const ids = new Set(items.map((i) => i.id));
    onChange(
      [...auto, ...items].sort(byId),
      manual.filter((m) => !ids.has(m.id)),
    );
    setPickM(new Set());
  };

  const rot = "[&_svg]:rotate-90 lg:[&_svg]:rotate-0";
  const btn = cn("h-10 w-full", rot);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_7rem_minmax(0,1fr)]">
      <Pane
        title="Auto Deduction"
        rows={auto}
        picked={pickA}
        onToggle={(id) => setPickA((s) => flip(s, id))}
        empty="No auto deduction farmers."
      />

      <div className="grid grid-cols-4 content-center gap-2 lg:grid-cols-1 lg:gap-3">
        <Button
          className={btn}
          aria-label="Move all to Manual"
          title="Move all to Manual"
          disabled={auto.length === 0}
          onClick={() => toManual(auto)}
          icon={<ChevronsRight size={16} />}
        />
        <Button
          className={btn}
          aria-label="Move all to Auto"
          title="Move all to Auto"
          disabled={manual.length === 0}
          onClick={() => toAuto(manual)}
          icon={<ChevronsLeft size={16} />}
        />
        <Button
          className={btn}
          aria-label="Move selected to Manual"
          title="Move selected to Manual"
          disabled={pickA.size === 0}
          onClick={() => toManual(auto.filter((a) => pickA.has(a.id)))}
          icon={<ArrowRight size={16} />}
        />
        <Button
          className={btn}
          aria-label="Move selected to Auto"
          title="Move selected to Auto"
          disabled={pickM.size === 0}
          onClick={() => toAuto(manual.filter((m) => pickM.has(m.id)))}
          icon={<ArrowLeft size={16} />}
        />
      </div>

      <Pane
        title="Manual Deduction"
        rows={manual}
        picked={pickM}
        onToggle={(id) => setPickM((s) => flip(s, id))}
        empty="No manual deduction farmers."
      />
    </div>
  );
};
