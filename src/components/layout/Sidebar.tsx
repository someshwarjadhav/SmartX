import type * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeftRight, Banknote, ChevronDown, Database, FileBarChart, LayoutDashboard, LayoutGrid, Milk, PanelLeftClose, PanelLeftOpen, Receipt, Settings, ShieldCheck, Wallet, X, type LucideIcon } from 'lucide-react';
import { findNavIn, useNavGroups } from '../../config/nav';
import { useAuth } from '../../context/AuthContext';
import { LogoMark, Wordmark } from '../brand/Logo';
import { cn } from '../../lib/cn';
import type { PendingShortcut, ShortcutGroup } from '../../hooks/useGoShortcuts';


/** Icon in front of every menu heading (the menu API only gives the names) */
const GROUP_ICON: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  collection: Milk,
  report: FileBarChart,
  reports: FileBarChart,
  master: Database,
  masters: Database,
  transactions: ArrowLeftRight,
  transaction: ArrowLeftRight,
  billing: Receipt,
  account: Wallet,
  accounts: Wallet,
  administrator: ShieldCheck,
  admin: ShieldCheck,
  settings: Settings,
  setting: Settings,
  payment: Banknote,
};
const groupIcon = (title: string, fallback: LucideIcon): LucideIcon => GROUP_ICON[title.trim().toLowerCase()] ?? fallback ?? LayoutGrid;

interface Props {
  collapsed: boolean;
  onToggle: () => void;
  mobile?: boolean;
  onNavigate?: () => void;
  tree?: ShortcutGroup[];
  pending?: PendingShortcut | null;
}

export const Sidebar: React.FC<Props> = ({ collapsed, onToggle, mobile, onNavigate, pending = null }) => {
  const { pathname } = useLocation();
  useAuth();
  const NAV = useNavGroups();
  const activeGroup = findNavIn(NAV, pathname)?.group.id;
  const [open, setOpen] = useState<Set<string>>(() => new Set(['dashboard', activeGroup ?? 'dashboard']));

  useEffect(() => {
    if (activeGroup) setOpen((prev) => (prev.has(activeGroup) ? prev : new Set(prev).add(activeGroup)));
  }, [activeGroup]);

  
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = window.setTimeout(() => {
      const box = listRef.current;
      const el = box?.querySelector<HTMLElement>('[aria-current="page"]');
      if (!box || !el) return;
      const top = box.scrollTop + (el.getBoundingClientRect().top - box.getBoundingClientRect().top) - box.clientHeight / 2 + el.offsetHeight / 2;
      box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }, 300); 
    return () => window.clearTimeout(t);
  }, [pathname, collapsed, NAV]);

  
  useEffect(() => {
    if (!pending?.group) return undefined;
    const t = window.setTimeout(() => {
      document
        .querySelector(`[data-nav-group="${CSS.escape(pending.group!)}"]`)
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 340);
    return () => window.clearTimeout(t);
  }, [pending?.group]);

  const toggleGroup = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rail = collapsed && !mobile;

  return (
    <nav
      aria-label="Main"
      className="relative flex h-full flex-col overflow-hidden text-deep-ink"
      style={{ background: 'linear-gradient(185deg, rgb(var(--deep)) 0%, rgb(var(--deep) / .96) 55%, rgb(var(--brand) / .55) 220%)' }}
    >
      <div className="pointer-events-none absolute -left-16 -top-16 h-56 w-56 rounded-full bg-glow/25 blur-3xl" aria-hidden />

      <div className={cn('relative flex h-16 shrink-0 items-center gap-3 px-4', rail && 'justify-center px-0')}>
        <LogoMark size={34} />
        {!rail && <Wordmark tone="light" />}
        {mobile && (
          <button onClick={onNavigate} aria-label="Close menu" className="ml-auto grid h-9 w-9 place-items-center rounded-lg text-deep-ink/70 hover:bg-white/10 hover:text-white">
            <X size={18} />
          </button>
        )}
      </div>

      <div ref={listRef} className="thin-scrollbar relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4 pt-2">
        {NAV.map((group) => {
          const single = group.items.length === 1 && group.items[0].label.trim().toLowerCase() === group.title.trim().toLowerCase();
          const picked = pending?.group === group.title;
          const isOpen = rail || single || open.has(group.id) || picked;
          const hasActive = group.id === activeGroup;
          const GroupIcon = groupIcon(group.title, group.icon);

          /* ---------- Collapsed rail: icons only, divider between groups ---------- */
          if (rail) {
            return (
              <div key={group.id} className="mb-1">
                <div className="mx-3 my-2 h-px bg-white/10" aria-hidden />
                <ul className="space-y-1">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.id}>
                        <NavLink
                          to={item.to}
                          end
                          title={item.label}
                          onClick={onNavigate}
                          className={({ isActive }) =>
                            cn(
                              'mx-auto grid h-10 w-10 place-items-center rounded-xl transition-colors duration-200',
                              isActive ? 'bg-brand/40 text-white ring-1 ring-glow/40' : 'text-white/80 hover:bg-white/10 hover:text-white',
                            )
                          }
                        >
                          <Icon size={18} />
                        </NavLink>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          }

          /* ---------- Single top-level link (Dashboard, Profile ...) ---------- */
          if (single) {
            const item = group.items[0];
            const Icon = item.icon ?? GroupIcon;
            return (
              <div key={group.id} className="mb-1">
                <NavLink
                  to={item.to}
                  end
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'group flex items-center gap-3 rounded-xl px-2.5 py-2 text-sm font-semibold transition-colors duration-200',
                      isActive ? 'bg-brand/35 text-white ring-1 ring-glow/30' : 'text-white/90 hover:bg-white/10 hover:text-white',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-colors', isActive ? 'bg-glow/30 text-white' : 'bg-white/8 text-glow/90 group-hover:bg-white/12')}>
                        <Icon size={17} aria-hidden />
                      </span>
                      <span className="min-w-0 truncate">{item.label}</span>
                    </>
                  )}
                </NavLink>
              </div>
            );
          }

          /* ---------- Parent group with sub-menu ---------- */
          return (
            <div key={group.id} className="mb-1" data-nav-group={group.title}>
              <button
                onClick={() => toggleGroup(group.id)}
                aria-expanded={isOpen}
                className={cn(
                  'group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm font-semibold transition-colors duration-200',
                  isOpen ? 'bg-white/[0.06] text-white' : 'text-white/90 hover:bg-white/10 hover:text-white',
                  picked && 'ring-1 ring-glow/70',
                )}
              >
                <span
                  className={cn(
                    'grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-colors',
                    hasActive ? 'bg-glow/30 text-white' : 'bg-white/8 text-glow/90 group-hover:bg-white/12',
                  )}
                >
                  <GroupIcon size={17} aria-hidden />
                </span>
                <span className="min-w-0 flex-1 truncate">{group.title}</span>
                <ChevronDown size={15} className={cn('shrink-0 text-white/60 transition-transform duration-300 ease-out', isOpen ? 'rotate-0' : '-rotate-90')} />
              </button>

              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    key="items"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ height: { duration: 0.32, ease: [0.22, 1, 0.36, 1] }, opacity: { duration: 0.22 } }}
                    className="overflow-hidden"
                  >
                    {/* the vertical guide line sits under the parent icon: this is what shows "these belong to the group above" */}
                    <ul className="ml-[26px] mt-1 space-y-0.5 border-l border-white/15 pb-1 pl-2">
                      {group.items.map((item) => (
                        <li key={item.id}>
                          <NavLink
                            to={item.to}
                            end
                            onClick={onNavigate}
                            className={({ isActive }) =>
                              cn(
                                'group/sub relative flex min-h-9 items-center gap-2.5 rounded-lg py-1.5 pl-2.5 pr-2 text-[13px] transition-colors duration-200',
                                isActive ? 'bg-brand/30 font-semibold text-white' : 'font-normal text-white/70 hover:bg-white/8 hover:text-white',
                              )
                            }
                          >
                            {({ isActive }) => (
                              <>
                                {/* active marker replaces the grey guide line segment */}
                                {isActive && <span className="absolute -left-[9px] top-1.5 bottom-1.5 w-[3px] rounded-full bg-glow" aria-hidden />}
                                <item.icon size={15} className={cn('shrink-0 transition-colors', isActive ? 'text-glow' : 'text-white/45 group-hover/sub:text-white/80')} aria-hidden />
                                <span className="min-w-0 break-words leading-snug">{item.label}</span>
                              </>
                            )}
                          </NavLink>
                        </li>
                      ))}
                    </ul>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>

      <div className="relative shrink-0 border-t border-white/10 p-3">
        {!rail && (
          <div className="mb-2 flex items-center gap-3 rounded-xl bg-white/8 px-3 py-2.5">
            <span className="relative grid h-2.5 w-2.5 place-items-center" aria-hidden>
              <span className="absolute h-2.5 w-2.5 animate-pulseDot rounded-full bg-ok" />
              <span className="h-2.5 w-2.5 rounded-full bg-ok" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-white">SmartX</p>
              <p className="text-xs text-white/75">Live · portal API</p>
            </div>
          </div>
        )}
        {!mobile && (
          <button
            onClick={onToggle}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={cn('flex h-10 w-full items-center gap-3 rounded-xl text-sm font-medium text-white/85 transition hover:bg-white/8 hover:text-white', rail ? 'justify-center' : 'px-3')}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            {!rail && 'Collapse'}
          </button>
        )}
      </div>
    </nav>
  );
};