/**
 * Evidenza live per i campi obbligatori nei pannelli specializzati del flow
 * builder: così un campo dimenticato si vede MENTRE si compila e non quando si accende.
 */
import type { ReactNode } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export const campoVuoto = (v: unknown): boolean =>
  Array.isArray(v) ? v.length === 0 : v == null || (typeof v === "string" && v.trim() === "");

export function EvidenzaObbligatoria({ mostra, children }: { mostra: boolean; children: ReactNode }) {
  const t = useT();
  // Sempre lo stesso contenitore (il campo non perde il cursore) e l'avviso accanto al nome: scrivendo niente si sposta.
  return (
    <div className="relative">
      {children}
      {mostra && <p className="absolute right-0 top-0 bg-background pl-2 text-xs leading-none text-orange-700 dark:text-orange-300">{t("Da compilare per accendere")}</p>}
    </div>
  );
}
