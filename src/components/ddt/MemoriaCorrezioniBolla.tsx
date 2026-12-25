import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import type { DDTRigaNuova } from "@/hooks/useDDTRicezione";
import { applicaCorrezione, chiaveCorrezione, correzioniDaRicordare, proposteCorrezioni, type RegolaCorrezione } from "@/lib/ddt/memoriaCorrezioni";
import { leggiMemoriaCorrezioni, salvaMemoriaCorrezione, togliMemoriaCorrezione } from "@/lib/ddt/memoriaCorrezioniApi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { RigaApribile } from "@/components/ui/riga-apribile";

const NOMI = { codice_articolo: "Codice", descrizione: "Descrizione", unita_misura: "Unità" };
const NESSUNA_REGOLA: RegolaCorrezione[] = [];
export function MemoriaCorrezioniBolla({ companyId, supplierId, righe, onRigheChange, disabled = false, documento = "bolla" }: {
  companyId?: string | null; supplierId?: string | null; righe: DDTRigaNuova[];
  onRigheChange: (righe: DDTRigaNuova[]) => void; disabled?: boolean; documento?: "bolla" | "ordine";
}) {
  const t = useT();
  const qc = useQueryClient();
  const contesto = `${companyId ?? ""}:${supplierId ?? ""}`;
  const corrente = useRef(contesto);
  useLayoutEffect(() => { corrente.current = contesto; }, [contesto]);
  const [azione, setAzione] = useState<string | null>(null);
  const [messaggio, setMessaggio] = useState<{ per: string; testo: string; errore?: boolean } | null>(null);
  const queryKey = ["ocr-correzioni", companyId, supplierId];
  const memoria = useQuery({ queryKey, enabled: !!companyId && !!supplierId,
    queryFn: ({ signal }) => leggiMemoriaCorrezioni(companyId!, supplierId!, signal), staleTime: 30_000, retry: false });
  const regole = memoria.data ?? NESSUNA_REGOLA;
  const correzioni = useMemo(() => correzioniDaRicordare(righe).filter(c => !regole.some(r =>
    r.campo === c.campo && chiaveCorrezione(r.originale) === chiaveCorrezione(c.originale) && r.corretto === c.corretto)), [righe, regole]);
  const proposte = useMemo(() => proposteCorrezioni(righe, regole, companyId ?? "", supplierId ?? ""), [righe, regole, companyId, supplierId]);
  if (!companyId || !supplierId) return null;
  const esegui = async (id: string, lavoro: () => Promise<void>, testo: string) => {
    if (azione || disabled) return;
    const per = contesto;
    setAzione(id); setMessaggio(null);
    try {
      await lavoro();
      await qc.invalidateQueries({ queryKey });
      if (corrente.current === per) setMessaggio({ per, testo });
    } catch {
      if (corrente.current === per) setMessaggio({ per, testo: "Operazione non riuscita: controlla i permessi sugli acquisti e riprova.", errore: true });
    } finally { setAzione(null); }
  };
  return <details className="rounded-lg border p-3 text-sm">
    <RigaApribile className="font-medium">{t("Correzioni ricordate per questo fornitore")}{proposte.length ? ` · ${proposte.length} ${t("proposte")}` : ""}</RigaApribile>
    <p className="mt-2 text-xs text-muted-foreground">{t("Ricorda solo codici, descrizioni e unità che hai corretto. Quantità e prezzi restano quelli del documento. Ogni proposta si applica con un clic.")}</p>
    {memoria.isPending && <p role="status" className="mt-2 text-xs">{t("Carico le regole…")}</p>}
    {memoria.isError && <div className="mt-2 text-xs"><p role="alert">{t(documento === "ordine" ? "Memoria non disponibile: puoi continuare a verificare l’ordine." : "Memoria non disponibile: puoi continuare a verificare la bolla.")}</p><Button type="button" variant="outline" size="sm" onClick={() => void memoria.refetch()}>{t("Riprova")}</Button></div>}
    <ul className="mt-2 space-y-2">
      {proposte.map(p => <li key={`${p.indice}:${p.regola.id}`} className="flex flex-wrap items-center gap-2 rounded border p-2 text-xs">
        <span>{t("Riga")} {p.indice + 1} · {t(NOMI[p.regola.campo])}: {p.regola.originale} → <strong>{p.regola.corretto}</strong></span>
        <Button type="button" size="sm" variant="outline" disabled={disabled || !!azione} onClick={() => onRigheChange(applicaCorrezione(righe, p, companyId, supplierId))}>{t("Applica proposta")}</Button>
      </li>)}
      {correzioni.map(c => <li key={c.chiave} className="flex flex-wrap items-center gap-2 text-xs">
        <span>{t(NOMI[c.campo])}: {c.originale} → <strong>{c.corretto}</strong></span>
        <Button type="button" size="sm" variant="outline" disabled={disabled || !!azione || memoria.isError || memoria.isPending}
          onClick={() => void esegui(c.chiave, () => salvaMemoriaCorrezione(companyId, supplierId, c), "Correzione ricordata per il fornitore.")}>{t("Ricorda questa correzione")}</Button>
      </li>)}
    </ul>
    {!!regole.length && <details className="mt-3 text-xs"><summary className="cursor-pointer">{t("Consulta o rimuovi le regole")} · {regole.length}</summary>
      <ul className="mt-2 space-y-1">{regole.map(r => <li key={r.id} className="flex items-center gap-2"><span className="min-w-0 flex-1">{t(NOMI[r.campo])}: {r.originale} → {r.corretto}</span><Button type="button" size="sm" variant="ghost" disabled={disabled || !!azione} onClick={() => void esegui(r.id, () => togliMemoriaCorrezione(companyId, supplierId, r.id), "Regola rimossa.")}>{t("Rimuovi regola")}</Button></li>)}</ul>
    </details>}
    {!memoria.isPending && !memoria.isError && !regole.length && !correzioni.length && <p className="mt-2 text-xs text-muted-foreground">{t("Nessuna regola. Dopo aver corretto una riga potrai scegliere cosa ricordare.")}</p>}
    {messaggio?.per === contesto && <p role={messaggio.errore ? "alert" : "status"} className="mt-2 text-xs">{t(messaggio.testo)}</p>}
  </details>;
}
