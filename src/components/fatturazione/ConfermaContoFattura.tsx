import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { ContoGenerale } from "@/hooks/useContoGeneraleFattura";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Anteprima { token: string; fornitore_id: string | null; regola_conto: string | null; righe: { id: string; numero: string | null; data: string | null; conto: ContoGenerale | null }[]; escluse: number }
type Ambito = "singola" | "future" | "storico";
const api = supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> };
export function ConfermaContoFattura({ companyId, fatturaId, conto, onClose, onSaved }: { companyId: string; fatturaId: string; conto: ContoGenerale; onClose: () => void; onSaved: (changed: boolean) => void }) {
  const t = useT(); const qc = useQueryClient();
  const [ambito, setAmbito] = useState<Ambito>("singola"); const [confermato, setConfermato] = useState<string | null>(null);
  const attivo = useRef(true); useEffect(() => { attivo.current = true; return () => { attivo.current = false; }; }, []);
  const preview = useQuery({ queryKey: ["fattura-conto-fornitore-anteprima", companyId, fatturaId, conto.id, ambito === "storico"], staleTime: 0,
    queryFn: async () => {
      const { data, error } = await api.rpc("fattura_conto_fornitore_anteprima", { p_company: companyId, p_fattura: fatturaId, p_conto: conto.id, p_storico: ambito === "storico" });
      if (error) throw error;
      if (!data || typeof (data as Anteprima).token !== "string" || !Array.isArray((data as Anteprima).righe)) throw new Error("Anteprima non disponibile");
      return data as Anteprima;
    },
  });
  const salva = useMutation({ mutationFn: async () => {
    if (!preview.data || preview.isFetching || (ambito === "storico" && confermato !== preview.data?.token)) throw new Error("Verifica prima l’anteprima");
    const { data, error } = await api.rpc("fattura_conto_fornitore_salva", { p_company: companyId, p_fattura: fatturaId, p_conto: conto.id, p_ambito: ambito, p_token: preview.data.token });
    if (error) throw error;
    if (!data || typeof (data as { aggiornate?: unknown }).aggiornate !== "number" || typeof (data as { regola_aggiornata?: unknown }).regola_aggiornata !== "boolean") throw new Error("Esito non verificato: ricarica la fattura prima di riprovare");
    const esito = data as { aggiornate: number; regola_aggiornata: boolean };
    return esito.aggiornate > 0 || esito.regola_aggiornata;
  }, onSuccess: async changed => { if (changed) await refreshFinancialQueries(qc); else await qc.invalidateQueries({ queryKey: ["fattura-conto-generale", companyId, fatturaId] }); if (attivo.current) onSaved(changed); }, onError: () => { if (attivo.current) { setConfermato(null); void preview.refetch(); } } });
  const cambia = (value: Ambito) => { setAmbito(value); setConfermato(null); salva.reset(); };
  return <Dialog open onOpenChange={v => { if (!v && !salva.isPending) onClose(); }}><DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
    <DialogHeader><DialogTitle>{t("Dove applicare il conto?")}</DialogTitle><DialogDescription>{conto.codice} · {conto.descrizione}</DialogDescription></DialogHeader>
    <fieldset disabled={salva.isPending} className="space-y-3 text-sm">
      <label className="flex gap-2"><input type="radio" name="ambito-conto" checked={ambito === "singola"} onChange={() => cambia("singola")} /><span>{t("Solo questa fattura")}<small className="block text-muted-foreground">{t("Le altre fatture e il conto abituale restano invariati.")}</small></span></label>
      <label className="flex gap-2"><input type="radio" name="ambito-conto" disabled={!preview.data?.fornitore_id} checked={ambito === "future"} onChange={() => cambia("future")} /><span>{t("Questa fattura e le prossime del fornitore")}<small className="block text-muted-foreground">{t("Usa questo conto come abituale. Lo storico resta invariato.")}</small></span></label>
      <label className="flex gap-2"><input type="radio" name="ambito-conto" disabled={!preview.data?.fornitore_id} checked={ambito === "storico"} onChange={() => cambia("storico")} /><span>{t("Rivedi anche le fatture precedenti del fornitore")}</span></label>
    </fieldset>
    {!preview.data?.fornitore_id && !preview.isPending && !preview.isError && <p className="text-xs text-muted-foreground">{t("Collega il fornitore in anagrafica per memorizzare il conto abituale.")}</p>}
    {preview.isFetching && <p role="status">{t("Caricamento…")}</p>}
    {preview.isError && <p role="alert" className="text-sm">{messaggioErrore(preview.error)} <Button variant="link" onClick={() => void preview.refetch()}>{t("Riprova")}</Button></p>}
    {ambito === "storico" && preview.data && !preview.isFetching && !preview.isError && <div className="space-y-3 rounded-md border p-3 text-sm">
      <p>{t("Fatture da aggiornare")}: <strong>{preview.data.righe.length}</strong>. {t("Escluse perché ripartite, condivise o in periodi chiusi")}: {preview.data.escluse}.</p>
      <ul className="max-h-48 overflow-y-auto divide-y">{preview.data.righe.map(f => <li key={f.id} className="py-2">{f.numero || "—"} · {f.data || "—"}<span className="block text-xs text-muted-foreground">{f.conto ? `${f.conto.codice} · ${f.conto.descrizione}` : t("Da classificare")} → {conto.codice}</span></li>)}</ul>
      <p>{t("I pagamenti e i movimenti bancari non cambiano. Le scritture contabili vengono rettificate conservando lo storico.")}</p>
      <label className="flex gap-2"><input type="checkbox" checked={confermato === preview.data.token} disabled={salva.isPending} onChange={e => setConfermato(e.target.checked ? preview.data!.token : null)} />{t("Ho verificato l’elenco e confermo la riclassificazione dello storico e il conto per le prossime fatture.")}</label>
    </div>}
    {salva.isError && <p role="alert" className="text-sm text-destructive">{messaggioErrore(salva.error)}</p>}
    <div className="flex justify-end gap-2"><Button variant="outline" disabled={salva.isPending} onClick={onClose}>{t("Annulla")}</Button><Button disabled={salva.isPending || preview.isFetching || !preview.data || preview.isError || (ambito === "storico" && confermato !== preview.data?.token)} onClick={() => salva.mutate()}>{salva.isPending ? t("Salvataggio…") : t("Conferma conto")}</Button></div>
  </DialogContent></Dialog>;
}
