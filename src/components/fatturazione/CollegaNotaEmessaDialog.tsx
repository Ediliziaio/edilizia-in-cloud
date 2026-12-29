/**
 * Quale fattura storna questa nota di credito emessa, importata da XML.
 *
 * L'importazione collega da sola solo quando cliente, numero e data coincidono con una sola fattura. Tutto il
 * resto si decide qui, e qui si cambia o si toglie anche un collegamento fatto in automatico. Gli effetti su
 * fattura e scadenze li applica il database, che annota lo stato di prima e lo rimette quando si scollega.
 */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentOperativo as DialogContent } from "@/components/orders/generali/design/ContestoOperativo";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { leggiOriginaleEmessa } from "@/lib/fatturazione/originaleEmessaImportata";
import { numeroNormalizzato } from "@/lib/fatturazione/notaCreditoStorno";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { leggiFatturaPA } from "../../../supabase/functions/_shared/fatturapaReader";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface NotaEmessaDaCollegare {
  id: string;
  company_id: string;
  numero: string | null;
  totale: number;
  cliente: string | null;
  /** Il file originale: serve alle note entrate prima che l'importazione salvasse il riferimento. */
  xml: string | null;
}
interface Candidata { id: string; numero: string | null; data: string | null; totale: number; incassato: number; capienza: number }
type Motivo = "senza_riferimento" | "piu_riferimenti" | "emessa_dal_gestionale" | "cliente_diverso" | "non_trovata" | "piu_fatture" | "senza_data" | "data_diversa" | "supera_fattura";
interface Proposta {
  certezza: "certa" | "dubbia" | "nessuna";
  motivo: Motivo | null;
  fattura_id: string | null;
  riferimenti: { numero: string; data: string | null }[];
  riferimenti_salvati: boolean;
  collegata_a: string | null;
  candidate: Candidata[];
}

async function riferimentiDalFile(nota: NotaEmessaDaCollegare): Promise<{ numero: string; data: string | null }[]> {
  const { data, error } = await db.from("invoices").select("external_xml_body_index").eq("id", nota.id).eq("company_id", nota.company_id).maybeSingle();
  if (error) throw error;
  const { xml } = await leggiOriginaleEmessa(nota.xml!, nota.company_id);
  const letta = leggiFatturaPA(xml, new DOMParser(), data?.external_xml_body_index ?? 0);
  // Un file che non è questa nota non può dire quale fattura storna.
  if (!letta || letta.numero !== nota.numero) throw new Error("file diverso dalla nota");
  return letta.fattureCollegate ?? [];
}

async function leggiProposta(nota: NotaEmessaDaCollegare): Promise<Proposta & { fileNonLetto: boolean }> {
  const chiedi = async (riferimenti: unknown): Promise<Proposta> => {
    const { data, error } = await db.rpc("nota_emessa_proposta", { p_nota: nota.id, p_riferimenti: riferimenti });
    if (error) throw error;
    return data;
  };
  const prima = await chiedi(null);
  if (prima.riferimenti_salvati || prima.collegata_a || !nota.xml) return { ...prima, fileNonLetto: false };
  let riferimenti: { numero: string; data: string | null }[];
  try { riferimenti = await riferimentiDalFile(nota); } catch { return { ...prima, fileNonLetto: true }; }
  return { ...(riferimenti.length ? await chiedi(riferimenti) : prima), fileNonLetto: false };
}

export function CollegaNotaEmessaDialog({ nota, onChiudi }: { nota: NotaEmessaDaCollegare; onChiudi: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["nota-emessa-collega", nota.company_id, nota.id], staleTime: 0, retry: false,
    queryFn: () => leggiProposta(nota),
  });
  const [cerca, setCerca] = useState("");
  const [scelta, setScelta] = useState<string | null>(null);
  const [salvataggio, setSalvataggio] = useState(false);

  const candidate = useMemo(() => data?.candidate ?? [], [data?.candidate]);
  const attuale = data?.collegata_a ?? null;
  const selezionata = scelta ?? attuale ?? data?.fattura_id ?? null;
  const basta = (c: Candidata) => c.id === attuale || Number(c.capienza) >= nota.totale - 0.01;
  const valida = candidate.some((c) => c.id === selezionata && basta(c));
  const q = numeroNormalizzato(cerca);
  const elenco = candidate.filter((c) => c.id === selezionata || !q || numeroNormalizzato(c.numero).includes(q));
  const numero = data?.riferimenti[0]?.numero ?? "";

  const spiegazione = (p: Proposta): string => {
    if (p.certezza === "certa") return t("Il file cita la fattura «{numero}»: numero, data e cliente coincidono.", { numero });
    switch (p.motivo) {
      case "piu_riferimenti": return t("Il file cita più fatture: scegli quella giusta.");
      case "emessa_dal_gestionale": return t("La fattura «{numero}» è stata emessa da questo programma: da qui si collegano solo quelle importate.", { numero });
      case "cliente_diverso": return t("La fattura «{numero}» è intestata a un altro cliente.", { numero });
      case "non_trovata": return t("Il file cita la fattura «{numero}», ma tra quelle di questo cliente non c’è.", { numero });
      case "piu_fatture": return t("Più fatture hanno il numero «{numero}»: scegli quella giusta.", { numero });
      case "senza_data": return t("Il file cita la fattura «{numero}» senza la data: controlla che sia questa.", { numero });
      case "data_diversa": return t("Il file cita la fattura «{numero}», ma la data non torna: controlla che sia questa.", { numero });
      case "supera_fattura": return t("La nota supera quanto resta da stornare sulla fattura «{numero}».", { numero });
      default: return p.fattura_id
        ? t("Il documento non dice quale fattura storna. Questa ha lo stesso importo: controlla che sia lei.")
        : t("Il documento non dice quale fattura rettifica: scegli qui sotto.");
    }
  };

  const esegui = async (azione: () => Promise<void>, errore: string) => {
    setSalvataggio(true);
    try {
      await azione();
      refreshFinancialQueries(queryClient);
      for (const k of ["documenti-fiscali", "emessa-importata-dettaglio", "nota-emessa-collega", "fatture-emesse-importate"]) {
        void queryClient.invalidateQueries({ queryKey: [k] });
      }
      onChiudi();
    } catch (e) {
      toast.error(errore, { description: messaggioErrore(e) });
    } finally {
      setSalvataggio(false);
    }
  };
  const salva = () => esegui(async () => {
    const { data: r, error: e } = await db.rpc("nota_emessa_collega", { p_nota: nota.id, p_fattura: selezionata });
    if (e) throw e;
    toast.success(t("Nota di credito collegata"), {
      description: r?.fattura_stornata ? t("La fattura è stornata per intero: niente più da incassare.")
        : Number(r?.credito_cliente) > 0 ? t("Restano {importo} a credito del cliente.", { importo: formatCurrency(r.credito_cliente) }) : undefined,
    });
  }, t("Collegamento non salvato"));
  const togli = () => esegui(async () => {
    const { error: e } = await db.rpc("nota_emessa_scollega", { p_nota: nota.id });
    if (e) throw e;
    toast.success(t("Collegamento tolto: fattura e scadenze sono tornate come prima"));
  }, t("Collegamento non tolto"));

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onChiudi(); }}>
      <DialogContent ampiezza="conferma" struttura="scorrevole" className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Quale fattura storna?")}</DialogTitle>
          <DialogDescription>
            {nota.cliente ?? t("Cliente")} · {t("nota n. {numero}", { numero: nota.numero ?? "—" })} · <span className="font-medium text-foreground">{formatCurrency(nota.totale)}</span>
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : error || !data ? (
          <p role="alert" className="rounded-md border border-destructive/30 p-3 text-sm">{t("Non riesco a leggere le fatture di questo cliente.")}</p>
        ) : (
          <div className="space-y-3">
            {!attuale && (
              <p role="status" className={`rounded-md border p-2.5 text-sm ${data.certezza === "certa" ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100" : "bg-muted/40"}`}>
                {data.fileNonLetto ? t("Non riesco a leggere il file della nota: scegli tu la fattura.") : spiegazione(data)}
              </p>
            )}
            {candidate.length > 8 && (
              <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={t("Cerca per numero")} aria-label={t("Cerca la fattura per numero")} className="h-9" />
            )}
            {candidate.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("Questo cliente non ha fatture importate da stornare.")}</p>
            ) : (
              <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
                {elenco.map((c) => (
                  <li key={c.id}>
                    <label className={`flex items-start gap-2 px-2.5 py-2 text-sm ${basta(c) ? "cursor-pointer" : "opacity-60"}`}>
                      <input type="radio" name="fattura-stornata" className="mt-1 accent-primary" checked={selezionata === c.id} disabled={!basta(c) || salvataggio}
                        onChange={() => setScelta(c.id)} aria-label={t("Storna la fattura {numero}", { numero: c.numero ?? "" })} />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{c.numero ?? "s/n"}</span>
                        <span className="text-muted-foreground"> · {c.data ? formatDateShort(c.data) : "—"} · {formatCurrency(c.totale)}</span>
                        <span className="block text-xs text-muted-foreground">
                          {[Number(c.incassato) > 0 ? t("già incassati {importo}", { importo: formatCurrency(c.incassato) }) : null,
                            !basta(c) ? t("restano {importo} da stornare: la nota è più grande", { importo: formatCurrency(c.capienza) }) : null].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          {attuale ? <Button variant="ghost" disabled={salvataggio} onClick={() => void togli()}>{t("Togli il collegamento")}</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onChiudi}>{t("Annulla")}</Button>
            <Button disabled={salvataggio || isLoading || !valida || selezionata === attuale} onClick={() => void salva()}>
              {salvataggio && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              {attuale ? t("Salva") : t("Collega")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
