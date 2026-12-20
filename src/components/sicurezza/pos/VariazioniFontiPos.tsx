import { useQuery } from "@tanstack/react-query";
import { ChevronDown, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { chiamaServerPos } from "@/hooks/usePos";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { TestataRigaPos } from "./TestataRigaPos";
import type { VerificaVariazioniPos } from "../../../../supabase/functions/_shared/posVariazioni";

export interface VariazioniFontiPosProps {
  companyId: string; posId: string; revisione: number; approvato: boolean;
  puoScrivere: boolean; occupato: boolean; onRiesamina: (descrizione: string) => void;
}
/** Read-only source monitoring while this POS is open. It never updates an approved document or opens a revision itself. */
export function VariazioniFontiPos(p: VariazioniFontiPosProps) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const permessi = usePermissions();
  const consentito = companyId === p.companyId && !!companyId && (permessi.isAdmin || permessi.canViewSicurezzaCantiere);
  const q = useQuery({
    queryKey:["pos-variazioni-fonti",companyId,p.posId,p.revisione],
    enabled:consentito, retry:false, staleTime:60_000, gcTime:0,
    refetchInterval:5 * 60_000, refetchIntervalInBackground:false,
    queryFn:async () => {
      const r = await chiamaServerPos<VerificaVariazioniPos>({azione:"verifica_variazioni",company_id:companyId,pos_id:p.posId});
      if (!r || !["non_verificabile","nessuna_variazione","da_riesaminare"].includes(r.stato) || !Array.isArray(r.voci) ||
        r.voci.some(v => typeof v.id !== "string" || typeof v.titolo !== "string" || !Array.isArray(v.sezioni) || v.sezioni.some(s => typeof s !== "string"))) {
        throw new Error("Risposta del controllo non valida");
      }
      return r;
    },
  });
  if (!consentito) return null;
  // An unsuccessful refresh must not leave the previous green result on screen.
  if (q.isError) return <details className="px-4 py-3 text-xs text-muted-foreground">
    <summary className="w-fit cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span role="alert">{t("Controllo delle variazioni non disponibile.")}</span>
    </summary>
    <Button className="mt-1 h-7 px-2 text-xs" size="sm" variant="ghost" onClick={() => void q.refetch()}>{t("Riprova")}</Button>
  </details>;
  if (!q.data) return <span className="block px-4 py-3 text-xs text-muted-foreground" role="status">{t("Controllo delle fonti del POS…")}</span>;
  const d = q.data;
  if (d.stato === "non_verificabile") return <p className="px-4 py-3 text-xs text-muted-foreground">{t("Variazioni non confrontabili: manca una fonte conservata all’emissione.")}</p>;
  if (d.stato === "nessuna_variazione") return <p className="px-4 py-3 text-xs text-muted-foreground">{t("Nessuna variazione nelle fonti confrontate con l’emissione rev. {n}.",{n:d.revisione_base ?? 0})} {t("Il controllo non sostituisce il riesame tecnico del POS.")}</p>;
  return <details className="group/riga text-sm">
    <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
      <TestataRigaPos icona={History} daFare titolo={t("Dati del cantiere da riesaminare ({n})",{n:d.voci.length})}
        sotto={t("Confronto con le fonti conservate all’emissione rev. {n}. Il POS non è stato modificato.",{n:d.revisione_base ?? 0})} />
      <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open/riga:rotate-180" aria-hidden />
    </summary>
    <div className="px-4 pb-4 sm:pl-16">
    <ul className="mb-2 list-disc space-y-1 pl-5">{d.voci.map(v => <li key={v.id}>{t(v.titolo)} <span className="text-muted-foreground">· {v.sezioni.map(s => t(s)).join(", ")}</span></li>)}</ul>
    <p className="text-xs text-muted-foreground">{t("Il controllo riguarda anagrafiche, organico, formazione, mezzi, imprese, fasi e riferimento PSC; non certifica la validità di tutti gli allegati.")}</p>
    {p.puoScrivere && !permessi.solaLettura && <Button className="mt-3" size="sm" variant="outline" disabled={p.occupato || q.isFetching}
      onClick={() => p.onRiesamina(d.voci.map(v => t(v.titolo)).join("; "))}>{t(p.approvato ? "Prepara nuova revisione" : "Confronta con la bozza")}</Button>}
    </div>
  </details>;
}
