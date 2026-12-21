import type * as React from "react";
import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import type {
  PendingShortcut,
  ShortcutGroup,
} from "../../hooks/useGoShortcuts";

const Kbd: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className="rounded-md bg-soft px-2 py-0.5 text-xs font-semibold uppercase">
    {children}
  </kbd>
);

interface Props {
  open: boolean;
  onClose: () => void;
  tree: ShortcutGroup[];
}

export const ShortcutsHelp: React.FC<Props> = ({ open, onClose, tree }) => {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[60] flex items-start justify-center bg-deep/60 p-3 pt-[8dvh] backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
        >
          <motion.div
            initial={{ y: -12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -12, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="flex max-h-[84dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-pop"
          >
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div>
                <h2 className="font-display text-base font-bold">
                  Keyboard shortcuts
                </h2>
                <p className="text-xs text-mute">
                  Press <Kbd>G</Kbd> then the section key, then the page key.
                </p>
              </div>
              <button
                onClick={onClose}
                aria-label="Close"
                className="text-mute hover:text-ink"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid gap-x-6 gap-y-5 overflow-y-auto p-5 sm:grid-cols-2">
              {tree.map((g) => (
                <section key={g.title}>
                  <h3 className="mb-1.5 flex items-center justify-between text-xs font-bold uppercase tracking-wide text-brand">
                    {g.title}
                    <span className="flex items-center gap-1 normal-case text-mute">
                      <Kbd>G</Kbd>
                      <Kbd>{g.key}</Kbd>
                    </span>
                  </h3>
                  {g.items.length > 1 && (
                    <ul className="space-y-0.5 text-sm">
                      {g.items.map((i) => (
                        <li
                          key={i.to}
                          className="flex items-center justify-between rounded-lg px-2 py-1 hover:bg-soft"
                        >
                          <span className="truncate font-semibold">
                            {i.label}
                          </span>
                          <span className="flex shrink-0 items-center gap-1">
                            <Kbd>G</Kbd>
                            <Kbd>{g.key}</Kbd>
                            <Kbd>{i.key}</Kbd>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
              <section>
                <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-brand">
                  General
                </h3>
                <ul className="space-y-0.5 text-sm">
                  <li className="flex items-center justify-between rounded-lg px-2 py-1 hover:bg-soft">
                    <span className="font-semibold">Search pages</span>
                    <Kbd>Ctrl K</Kbd>
                  </li>
                  <li className="flex items-center justify-between rounded-lg px-2 py-1 hover:bg-soft">
                    <span className="font-semibold">Show this help</span>
                    <Kbd>?</Kbd>
                  </li>
                </ul>
              </section>
            </div>
           
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export const ShortcutsHint: React.FC<{ pending: PendingShortcut | null }> = ({
  pending,
}) => (
  <AnimatePresence>
    {pending && (
      <motion.div
        initial={{ y: 16, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 16, opacity: 0 }}
        transition={{ duration: 0.12 }}
        className="fixed bottom-4 left-1/2 z-[55] w-[min(92vw,44rem)] -translate-x-1/2 rounded-2xl border border-line bg-panel p-3 shadow-pop"
        role="status"
      >
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-mute">
          {pending.keys.map((k, i) => (
            <Kbd key={i}>{k}</Kbd>
          ))}
          <span>then press…</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {pending.options.map((o) => (
            <span
              key={o.key + o.label}
              className="flex items-center gap-1.5 rounded-lg bg-soft px-2 py-1 text-xs font-semibold"
            >
              <Kbd>{o.key}</Kbd>
              {o.label}
            </span>
          ))}
        </div>
      </motion.div>
    )}
  </AnimatePresence>
);
