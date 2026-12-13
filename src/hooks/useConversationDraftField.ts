import { segnalaBozza } from '@/lib/conversazioni/bozze';
import { useState, type SetStateAction } from 'react';

/** Tab-local drafts: never sent to the server and isolated by the caller's full context. */
export function useConversationDraftField(key: string | undefined, initial = '') {
  const read = () => {
    try { return key ? sessionStorage.getItem(key) ?? initial : initial; }
    catch { return initial; }
  };
  const [stored, setStored] = useState(() => ({ key, value: read() }));
  const value = stored.key === key ? stored.value : read();
  if (stored.key !== key) setStored({ key, value });
  const setValue = (next: SetStateAction<string>) => {
    const updated = typeof next === 'function' ? next(value) : next;
    try {
      if (key) {
        if (updated) sessionStorage.setItem(key, updated);
        else sessionStorage.removeItem(key);
      }
    } catch { /* Continue with the in-memory draft if storage is unavailable. */ }
    setStored({ key, value: updated });
    if (key) segnalaBozza();
  };
  return [value, setValue] as const;
}
