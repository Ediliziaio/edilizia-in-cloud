import { useState } from "react";

/**
 * Adopt a newly loaded form input before React commits the old form values.
 * The callback may only update state owned by the calling component: requests,
 * storage and other external effects belong in effects or event handlers.
 * A stable source identity means ordinary edits are never rehydrated.
 */
export function useQuoteInputHydration<T>(source: T, adopt: (value: T) => void): void {
  const [previous, setPrevious] = useState<{ value: T } | null>(null);
  if (previous === null || !Object.is(previous.value, source)) {
    setPrevious({ value: source });
    adopt(source);
  }
}
