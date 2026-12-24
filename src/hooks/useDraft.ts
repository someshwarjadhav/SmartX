import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { draftLoad, draftRemove, draftSave } from '../lib/portal/vault';


const keyFor = (name: string) => `${window.location.hash.split('?')[0]}|${name}`;

export const hasDraft = (name: string): boolean => draftLoad(keyFor(name)) !== null;
export const clearDraft = (name: string): void => draftRemove(keyFor(name));


export function useDraft<T>(name: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [key] = useState(() => keyFor(name));
  const [value, setValue] = useState<T>(() => {
    const saved = draftLoad<T>(key);
    if (saved) return saved.v;
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });
  const latest = useRef(value);
  latest.current = value;

  const set = useCallback<Dispatch<SetStateAction<T>>>(
    (next) => {
      const result = typeof next === 'function' ? (next as (prev: T) => T)(latest.current) : next;
      if (Object.is(result, latest.current)) return;
      latest.current = result;
     
      draftSave(key, result);
      setValue(result);
    },
    [key],
  );
  return [value, set];
}
