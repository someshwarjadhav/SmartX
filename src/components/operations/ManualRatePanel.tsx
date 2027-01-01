import type * as React from "react";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Lock, Plus, X } from "lucide-react";
import { Button } from "./ui/Button";
import { Modal } from "./ui/Modal";
import { Field, Input } from "./ui/Fields";
import { cn } from "../../lib/portal/cn";
import type { ManualRate, RateStep } from "../../services/master/manualRate";

const MAX_VALUE = 20;
const digits = (v: string) => v.replace(/[^\d.]/g, "");

const StepList: React.FC<{
  name: "FAT" | "SNF";
  steps: RateStep[];
  onChange: (steps: RateStep[]) => void;
}> = ({ name, steps, onChange }) => {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [inc, setInc] = useState("");
  const [error, setError] = useState("");
  const last = steps[steps.length - 1];

  const openDialog = () => {
    setValue("");
    setInc("");
    setError("");
    setOpen(true);
  };

  const add = () => {
    if (!/^\d+(\.\d)?$/.test(value) || Number(value) > MAX_VALUE)
      return setError(
        `Enter a ${name} value up to ${MAX_VALUE}, with one decimal at most.`,
      );
    if (last && Number(value) <= last.value)
      return setError(
        `${name} value must be more than ${last.value.toFixed(2)}.`,
      );
    if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(inc))
      return setError("Enter the rate increment, for example 1.00.");
    onChange([...steps, { value: Number(value), inc: Number(inc) }]);
    setOpen(false);
  };

  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    add();
  };

  return (
    <div className="rounded-2xl border border-line bg-panel p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-display text-base font-bold">{name}</p>
          <p className="text-xs text-mute">{name} increments</p>
        </div>
        <Button type="button" size="sm" icon={<Plus />} onClick={openDialog}>
          Add
        </Button>
      </div>

      <div className="mt-3 grid grid-cols-[1fr_1fr_2rem] rounded-xl bg-soft px-3 py-2 text-xs font-bold uppercase text-mute">
        <span>{name} value</span>
        <span>Increment</span>
      </div>
      {!steps.length && (
        <p className="py-4 text-center text-sm text-mute">
          No {name} values added
        </p>
      )}
      <ul className="max-h-48 overflow-y-auto">
        {steps.map((s, i) => (
          <li
            key={s.value}
            className="grid grid-cols-[1fr_1fr_2rem] items-center border-b border-line/60 px-3 py-1.5 text-sm font-semibold"
          >
            <span>{s.value.toFixed(2)}</span>
            <span className="text-brand">{s.inc.toFixed(2)}</span>
            {i === steps.length - 1 ? (
              <button
                type="button"
                aria-label={`Delete ${name} ${s.value.toFixed(2)}`}
                className="grid h-8 w-8 place-items-center rounded-lg text-danger hover:bg-danger/10"
                onClick={() => onChange(steps.slice(0, -1))}
              >
                <X size={16} />
              </button>
            ) : (
              <span className="grid h-8 w-8 place-items-center text-mute">
                <Lock size={14} />
              </span>
            )}
          </li>
        ))}
      </ul>
      {steps.length > 1 && (
        <p className="mt-2 text-xs text-mute">
          Only the latest entry can be deleted.
        </p>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Add ${name} Rate`}
        subtitle={`Increment applies for every 0.1 ${name} value.`}
        width="max-w-sm"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" onClick={add}>
              Add
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={`${name} starting value`}>
            <Input
              autoFocus
              inputMode="decimal"
              placeholder={name === "FAT" ? "Example: 3.0" : "Example: 7.0"}
              value={value}
              onChange={(e) => setValue(digits(e.target.value))}
              onKeyDown={onEnter}
            />
          </Field>
          <Field label="Rate increment">
            <Input
              inputMode="decimal"
              placeholder="Example: 1.00"
              value={inc}
              onChange={(e) => setInc(digits(e.target.value))}
              onKeyDown={onEnter}
            />
          </Field>
          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
};

/** Collapsible "starting rate + FAT / SNF increments" panel of Manual Rate. */
export const ManualRatePanel: React.FC<{
  value: ManualRate;
  onChange: (v: ManualRate) => void;
}> = ({ value, onChange }) => {
  const [open, setOpen] = useState(true);
  const ready =
    value.fats.length >= 2 && value.snfs.length >= 2 && Number(value.start) > 0;

  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      className="overflow-hidden rounded-2xl border border-line bg-soft/40"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span className="font-display font-bold">Manual Rate</span>
        <ChevronDown
          size={18}
          className={cn("transition-transform", open && "rotate-180")}
        />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="space-y-4 px-4 pb-4">
              <Field
                label="Starting Rate (₹)"
                hint="Base rate at the first FAT and SNF values."
                className="max-w-xs"
              >
                <Input
                  inputMode="decimal"
                  placeholder="Example: 10"
                  value={value.start}
                  onChange={(e) =>
                    onChange({ ...value, start: digits(e.target.value) })
                  }
                />
              </Field>
              <div className="grid gap-4 md:grid-cols-2 md:items-start">
                <StepList
                  name="FAT"
                  steps={value.fats}
                  onChange={(fats) => onChange({ ...value, fats })}
                />
                <StepList
                  name="SNF"
                  steps={value.snfs}
                  onChange={(snfs) => onChange({ ...value, snfs })}
                />
              </div>
              {!ready && (
                <p className="text-sm text-mute">
                  Enter the starting rate and at least two FAT and two SNF
                  entries to generate the rate chart.
                </p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};
