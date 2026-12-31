import { createContext, useContext, type RefCallback } from "react";

/** Il menu monta la stella solo nella testata principale della pagina corrente. */
export const PostoStella = createContext<RefCallback<HTMLSpanElement> | null>(null);

export function StellaAccantoAlTitolo() {
  const posto = useContext(PostoStella);
  return posto ? <span ref={posto} className="inline-flex shrink-0 empty:hidden print:hidden" /> : null;
}
