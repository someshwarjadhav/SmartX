import type * as React from 'react';
import { useRef, useState } from 'react';
import { Input } from './Fields';
import { billRangeOf } from '../../../lib/billPeriod';
import { earliestPastDate } from '../../../lib/dateRange';

interface Props {
  value: string;
  /** bill period of the plant, in days */
  days: number;
  onPick: (iso: string) => void;
}


export const PeriodDateInput: React.FC<Props> = ({ value, days, onPick }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const typing = useRef(false);
  const lowest = billRangeOf(earliestPastDate(), days).from;

  const commit = (v: string) => {
    typing.current = false;
    setDraft(null);
    if (v) onPick(v < lowest ? lowest : v);
  };

  return (
    <Input
      type="date"
      value={draft ?? value}
      min={lowest}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit(e.currentTarget.value);
        else if (e.key !== 'Tab') typing.current = true;
      }}
      onPointerDown={() => { typing.current = false; }}
      onChange={(e) => {
        if (typing.current) setDraft(e.target.value);
        else commit(e.target.value);
      }}
      onBlur={(e) => commit(e.currentTarget.value)}
    />
  );
};
