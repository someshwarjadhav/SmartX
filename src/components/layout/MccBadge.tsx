import type * as React from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { Building2 } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useOutside } from "../../hooks/useOutside";
import { cn } from "../../lib/cn";


export const HoverTip: React.FC<{
  label: string;
  text: string;
  className?: string;
  children: React.ReactNode;
}> = ({ label, text, className, children }) => {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const pointer = useRef("");
  useOutside(wrap, () => setOpen(false), open);

  // full text already on screen -> no popup
  const needsTip = () => {
    const el = wrap.current?.querySelector<HTMLElement>("[data-full]");
    if (!el) return true;
    return (
      el.getBoundingClientRect().width <= 1 ||
      el.scrollWidth > el.clientWidth ||
      el.scrollHeight > el.clientHeight + 1
    );
  };

  // keep the popup inside the screen
  useLayoutEffect(() => {
    const el = tip.current;
    if (!el) return;
    el.style.marginLeft = "0px";
    const r = el.getBoundingClientRect();
    const max = document.documentElement.clientWidth - 8;
    const move = r.left < 8 ? 8 - r.left : r.right > max ? max - r.right : 0;
    el.style.marginLeft = `${move}px`;
  }, [open, text]);

  return (
    <span ref={wrap} className={cn("relative inline-flex", className)}>
      <button
        type="button"
        aria-label={`${label}: ${text}`}
        onPointerDown={(e) => (pointer.current = e.pointerType)}
        onPointerEnter={(e) => e.pointerType === "mouse" && setOpen(needsTip())}
        onPointerLeave={(e) => e.pointerType === "mouse" && setOpen(false)}
        onClick={() =>
          setOpen((o) => needsTip() && (pointer.current === "mouse" || !o))
        }
        onFocus={(e) =>
          e.currentTarget.matches(":focus-visible") && setOpen(needsTip())
        }
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        className="inline-flex min-w-0 max-w-full rounded-lg"
      >
        {children}
      </button>
      {open && (
        <span
          ref={tip}
          role="tooltip"
          className="absolute left-1/2 top-full z-50 mt-2 w-max max-w-[min(16rem,calc(100vw-1rem))] -translate-x-1/2 rounded-xl border border-line bg-panel px-3 py-2 text-left shadow-pop"
        >
          <span className="block text-[11px] font-semibold text-mute">{label}</span>
          <span className="block break-words text-sm font-bold text-ink">{text}</span>
        </span>
      )}
    </span>
  );
};


export const MccBadge: React.FC<{ className?: string }> = ({ className }) => {
  const { user } = useAuth();
  const name = user?.mccName?.trim();
  if (!name) return null;
  return (
    <HoverTip label="Logged in dairy" text={name} className={cn("min-w-0", className)}>
      <span className="inline-flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-lg border border-brand/30 bg-brand/10 px-2 text-left text-xs font-semibold leading-tight text-brand sm:h-10 xl:px-2.5">
        <Building2 size={14} className="shrink-0" aria-hidden />
        <span data-full className="hidden min-w-0 break-words md:line-clamp-2">
          {name}
        </span>
      </span>
    </HoverTip>
  );
};