/**
 * Quale fattura storna questa nota di credito.
 *
 * La proposta arriva da `nota_credito_proposta`, che legge il riferimento dell'XML e la frase del documento
 * («STORNO TOTALE FATT. NR. 822 DEL 23/06/26»), e dice con quale PERCORSO l'ha trovata: si mostra, perché una
 * proposta senza il suo perché non si può controllare. Quando lo storno è totale e provato (un riferimento, una
 * sola fattura di quel fornitore, importo uguale al centesimo) la trova già pronta da confermare; negli altri
 * casi si vede la proposta e si sceglie. In ogni caso conferma una persona: qui niente si collega da solo.
 */
import { useSaldiRicevute } from "@/hooks/useSaldiRicevute";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentOperativo as DialogContent } from "@/components/orders/generali/design/ContestoOperativo";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { leggiImporto } from "@/lib/fatturazione/quoteOrdini";
import {
  capienza, importoNotaCredito, numeroNormalizzato, problemaQuote, quotaIniziale,
  type FatturaCandidata,
} from "@/lib/fatturazione/notaCreditoStorno";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface NotaDaCollegare {
  id: string;
  company_id: string;
  numero_fattura: string | null;
  data_fattura: string | null;
  cedente_ragione_sociale: string | null;
  totale_documento: number | string | null;
  imponibile_totale?: number | string | null;
  iva_totale?: number | string | null;
}

/** Cosa risponde `nota_credito_proposta`. */
interface PropostaStorno {
  fattura_id: string;
  numero: string | null;
  importo: number | string;
  /** «dal riferimento nel file della nota», «dalla frase: STORNO TOTALE FATT. NR. 822». */
  percorso: string;
  motivo: "importo_maggiore" | null;
}
interface Irrisolto {
  numero: string | null;
  motivo: "non_trovata" | "piu_fatture" | "data_diversa" | "niente_da_stornare";
  percorso: string;
}
interface EsitoProposta {
  certezza: "certa" | "proposta" | "nessuna";
  proposte: PropostaStorno[];
  irrisolti: Irrisolto[];
}

const testoImporto = (n: number) => (Math.round(n * 100) / 100).toString().replace(".", ",");

export function CollegaNotaCreditoDialog({ nota, onChiudi }: { nota: NotaDaCollegare; onChiudi: () => void }) {
  const t = useT();
  const saldi = useSaldiRicevute(nota.company_id, "all");
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["nota-credito-collega", nota.id],
    staleTime: 0,
    queryFn: async () => {
      const [candidate, proposta, doc, storni] = await Promise.all([
        db.rpc("nota_credito_candidate", { p_nota: nota.id }),
        db.rpc("nota_credito_proposta", { p_nota: nota.id }),
        db.from("fatture_ricevute").select("ritenuta_importo").eq("id", nota.id).eq("company_id", nota.company_id).maybeSingle(),
        db.from("note_credito_storni").select("fattura_id, importo").eq("nota_id", nota.id).eq("company_id", nota.company_id),
      ]);
      if (candidate.error) throw candidate.error;
      if (proposta.error) throw proposta.error;
      if (doc.error) throw doc.error;
      if (storni.error) throw storni.error;
      return {
        candidate: (candidate.data ?? []) as FatturaCandidata[],
        esito: (proposta.data ?? { certezza: "nessuna", proposte: [], irrisolti: [] }) as EsitoProposta,
        ritenuta: doc.data?.ritenuta_importo as number | null,
        storni: (storni.data ?? []) as { fattura_id: string; importo: number }[],
      };
    },
  });

  const importoNota = importoNotaCredito({ ...nota, ritenuta_importo: data?.ritenuta });
  const esito = data?.esito;
  const proposte = esito?.proposte ?? [];

  const [cerca, setCerca] = useState("");
  const [salvataggio, setSalvataggio] = useState(false);
  // Quello che ha scritto una persona; finché non scrive niente valgono gli importi
  // di partenza. Si calcolano, non si copiano in uno stato dentro un effetto: una
  // copia va aggiornata quando la fonte cambia, e ci si dimentica sempre.
  const [modifiche, setModifiche] = useState<Record<string, string> | null>(null);

  // Si parte da com'è ora; se non c'è ancora niente, da quello che dice la fattura.
  const iniziali = useMemo(() => {
    if (!data) return {};
    const base = data.storni.length > 0
      ? data.storni.map((s) => [s.fattura_id, Number(s.importo)] as const)
      : data.esito.proposte.map((p) => [p.fattura_id, Number(p.importo)] as const);
    return Object.fromEntries(base.map(([id, v]) => [id, testoImporto(v)]));
  }, [data]);
  const importi = modifiche ?? iniziali;
  const setImporti = (v: Record<string, string> | ((prima: Record<string, string>) => Record<string, string>)) =>
    setModifiche(typeof v === "function" ? v(importi) : v);

  const collegata = (data?.storni.length ?? 0) > 0;
  const candidate = useMemo(() => data?.candidate ?? [], [data?.candidate]);
  const scelte = candidate.filter((c) => importi[c.id] !== undefined);
  const assegnato = scelte.reduce((s, c) => s + Math.round((leggiImporto(importi[c.id]) || 0) * 100), 0) / 100;
  const nonAssegnato = Math.max(0, Math.round((importoNota - assegnato) * 100) / 100);
  const problema = problemaQuote(scelte.map((c) => ({ importo: leggiImporto(importi[c.id]), capienza: capienza(c) })), importoNota);
  const daContabilizzare = scelte.filter((c) => !c.company_cost_id && !c.storico_esterno);
  const soloStorico = scelte.filter((c) => !c.company_cost_id && c.storico_esterno);
  const q = numeroNormalizzato(cerca);
  const elenco = candidate.filter((c) => importi[c.id] !== undefined || !q || numeroNormalizzato(c.numero_fattura).includes(q));

  const scegli = (c: FatturaCandidata, si: boolean) => setImporti((prima) => {
    if (!si) {
      const { [c.id]: _tolta, ...resto } = prima;
      return resto;
    }
    return { ...prima, [c.id]: testoImporto(quotaIniziale(c, importoNota, assegnato)) };
  });

  const aggiorna = () => {
    refreshFinancialQueries(queryClient);
    for (const k of ["fatture-ricevute", "fattura-ricevuta-riepilogo", "note-credito-storni", "nota-credito-collega", "fattura-collegamenti", "fatture-ricevute-pagamento", "oda-contabilita", "margin"]) {
      void queryClient.invalidateQueries({ queryKey: [k] });
    }
  };

  const salva = async () => {
    setSalvataggio(true);
    try {
      const { data: r, error: e } = await db.rpc("nota_credito_collega", {
        p_nota: nota.id,
        p_quote: scelte.map((c) => ({ fattura_id: c.id, importo: leggiImporto(importi[c.id]) })),
      });
      if (e) throw e;
      const parti: string[] = [];
      if (r.fatture_chiuse?.length) parti.push(t("Chiusa: {fatture}.", { fatture: r.fatture_chiuse.join(", ") }));
      if (Number(r.credito_residuo) > 0) parti.push(t("{importo} non hanno trovato rate aperte: sono un credito verso il fornitore.", { importo: formatCurrency(r.credito_residuo) }));
      if (Number(r.non_assegnato) > 0) parti.push(t("{importo} della nota restano da assegnare.", { importo: formatCurrency(r.non_assegnato) }));
      toast.success(t("Debito ridotto di {stornato}", { stornato: formatCurrency(r.stornato) }), { description: parti.join(" ") || undefined });
      if (r.riba_avvisate?.length) {
        toast.warning(t("Ridotto un addebito già avvisato o vicino alla scadenza"), {
          description: t("La banca addebita l'importo pieno finché nessuno la blocca, e se la scadenza è passata può averlo già fatto: controlla, poi avvisa il fornitore o blocca la RiBa."),
          duration: 12_000,
        });
      }
      aggiorna();
      onChiudi();
    } catch (e) {
      toast.error(t("Collegamento non salvato"), { description: messaggioErrore(e) });
    } finally {
      setSalvataggio(false);
    }
  };

  const togli = async () => {
    setSalvataggio(true);
    try {
      const { data: r, error: e } = await db.rpc("nota_credito_scollega", { p_nota: nota.id });
      if (e) throw e;
      const restano: string[] = r.fatture_restano_contabilizzate ?? [];
      toast.success(t("Collegamento tolto: costo e rate sono tornati come prima"), {
        description: restano.length ? t(restano.length === 1 ? "{fatture} resta contabilizzata: ci sono pagamenti o altri documenti sopra." : "{fatture} restano contabilizzate: ci sono pagamenti o altri documenti sopra.", { fatture: restano.join(", ") }) : undefined,
      });
      aggiorna();
      onChiudi();
    } catch (e) {
      toast.error(t("Collegamento non tolto"), { description: messaggioErrore(e) });
    } finally {
      setSalvataggio(false);
    }
  };

  const nomeCandidata = (id: string) => candidate.find((c) => c.id === id)?.numero_fattura ?? "";
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onChiudi(); }}>
      <DialogContent ampiezza="conferma" struttura="scorrevole" className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Quale fattura storna?")}</DialogTitle>
          <DialogDescription>
            {nota.cedente_ragione_sociale ?? t("Fornitore")} · {t("nota n. {numero}", { numero: nota.numero_fattura ?? "—" })} · <span className="font-medium text-foreground">{formatCurrency(importoNota)}</span>
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : error ? (
          <p role="alert" className="rounded-md border border-destructive/30 p-3 text-sm">{t("Non riesco a leggere le fatture di questo fornitore.")}</p>
        ) : (
          <div className="space-y-3">
            {/* La proposta e il suo PERCORSO: la frase del documento o il riferimento del file,
                così chi conferma vede su cosa si regge e può cambiarla. */}
            {!collegata && proposte.length > 0 && (
              <div className={`rounded-md border p-2.5 text-sm ${esito?.certezza === "certa" ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100" : "bg-muted/40"}`}>
                <p>
                  {esito?.certezza === "certa"
                    ? t("Questa nota storna {fatture} per intero, e gli importi coincidono: l’ho già scelta, controlla e conferma.", { fatture: proposte.map((p) => p.numero ?? nomeCandidata(p.fattura_id)).join(", ") })
                    : t("Credo che storni {fatture}: l’ho scelta qui sotto, ma decidi tu.", { fatture: proposte.map((p) => p.numero ?? nomeCandidata(p.fattura_id)).join(", ") })}
                </p>
                <ul className="mt-1 space-y-0.5 text-xs opacity-80">
                  {proposte.map((p) => (
                    <li key={p.fattura_id}>
                      {p.percorso}
                      {p.motivo === "importo_maggiore" && ` · ${t("la nota vale più di quella fattura: quello che resta va su un’altra, o è un credito")}`}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!collegata && (esito?.irrisolti ?? []).map((x) => (
              <p key={`${x.numero}-${x.motivo}`} role="status" className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-sm text-amber-900">
                {x.motivo === "non_trovata"
                  ? t("Il documento cita la fattura «{numero}», ma tra quelle di questo fornitore non c’è: scegli qui sotto, se è un’altra.", { numero: x.numero ?? "" })
                  : x.motivo === "data_diversa"
                    ? t("Il documento cita la fattura «{numero}», ma la data non torna con quella di questo fornitore: può essere un altro anno. Scegli tu.", { numero: x.numero ?? "" })
                    : x.motivo === "niente_da_stornare"
                      ? t("La fattura «{numero}» è già stornata del tutto da un’altra nota: scegli tu di quale si tratta.", { numero: x.numero ?? "" })
                      : t("Più fatture di questo fornitore hanno il numero «{numero}»: scegli tu quella giusta.", { numero: x.numero ?? "" })}
                <span className="mt-0.5 block text-xs opacity-80">{x.percorso}</span>
              </p>
            ))}
            {!collegata && proposte.length === 0 && (esito?.irrisolti ?? []).length === 0 && (
              <p className="text-sm text-muted-foreground">{t("Il documento non dice quale fattura rettifica: scegli qui sotto.")}</p>
            )}

            {candidate.length > 8 && (
              <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={t("Cerca per numero")} aria-label={t("Cerca la fattura per numero")} className="h-9" />
            )}
            {candidate.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("Questo fornitore non ha fatture registrate da stornare.")}</p>
            ) : (
              <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
                {elenco.map((c) => {
                  const residuo = saldi.data?.get(c.id)?.residuo;
                  const scelta = importi[c.id] !== undefined;
                  const piena = capienza(c) <= 0;
                  return (
                    <li key={c.id} className="flex items-center gap-2 px-2.5 py-2 text-sm">
                      <Checkbox
                        id={`storno-${c.id}`}
                        checked={scelta}
                        disabled={piena && !scelta}
                        onCheckedChange={(v) => scegli(c, v === true)}
                        aria-label={t("Storna la fattura {numero}", { numero: c.numero_fattura ?? "" })}
                      />
                      <label htmlFor={`storno-${c.id}`} className="min-w-0 flex-1 cursor-pointer">
                        <span className="font-medium">{c.numero_fattura ?? "s/n"}</span>
                        <span className="text-muted-foreground"> · {c.data_fattura ? formatDateShort(c.data_fattura) : "—"} · {formatCurrency(Math.abs(Number(c.totale_documento) || 0))}</span>
                        <span className="block text-xs text-muted-foreground">
                          {c.storico_esterno && !c.company_cost_id
                            ? t("Storico: pagata fuori dal gestionale")
                            : !c.company_cost_id
                              ? t("Non ancora contabilizzata")
                              : residuo == null || saldi.isError ? t("Saldo da verificare")
                              : Number(residuo) > 0 ? t("Da pagare {aperto}", { aperto: formatCurrency(residuo) }) : t("Niente da pagare")}
                          {Number(c.stornato) > 0 ? ` · ${t("già stornati {stornato}", { stornato: formatCurrency(c.stornato) })}` : ""}
                        </span>
                      </label>
                      {scelta && (
                        <div className="w-24 shrink-0">
                          <CampoNumeroIT
                            testo={importi[c.id]}
                            onTesto={(testo) => setImporti((p) => ({ ...p, [c.id]: testo }))}
                            aria-label={t("Importo da stornare sulla fattura {numero}", { numero: c.numero_fattura ?? "" })}
                            className="h-8 text-right tabular-nums"
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {scelte.length > 0 && !problema && (
              <div className="space-y-1 text-sm text-muted-foreground">
                {nonAssegnato > 0.01 && <p className="text-amber-700 dark:text-amber-400">{t("{nonAssegnato} della nota restano senza fattura.", { nonAssegnato: formatCurrency(nonAssegnato) })}</p>}
                {daContabilizzare.length > 0 && <p>{t("{fatture} non è ancora tra i costi: la contabilizzo insieme.", { fatture: daContabilizzare.map((c) => c.numero_fattura).join(", ") })}</p>}
                {soloStorico.length > 0 && <p>{t("{fatture}: è storico, resta solo il collegamento senza toccare costi e rate.", { fatture: soloStorico.map((c) => c.numero_fattura).join(", ") })}</p>}
              </div>
            )}
            {scelte.length > 0 && problema && <p role="alert" className="text-sm text-destructive">{problema}</p>}
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          {collegata ? (
            <Button variant="ghost" disabled={salvataggio} onClick={() => void togli()}>{t("Togli il collegamento")}</Button>
          ) : <span />}
          <div className="flex gap-2">
            {/* «Lascia stare» chiude senza toccare niente: una proposta si deve poter rifiutare
                senza prima disfarla a mano. */}
            <Button variant="outline" onClick={onChiudi}>{collegata || proposte.length === 0 ? t("Annulla") : t("Lascia stare")}</Button>
            {!collegata && proposte.length > 0 && scelte.length > 0 && (
              <Button variant="outline" disabled={salvataggio} onClick={() => setImporti({})}>{t("Scegli un’altra")}</Button>
            )}
            <Button disabled={salvataggio || isLoading || !!problema} onClick={() => void salva()}>
              {salvataggio && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              {collegata ? t("Salva") : proposte.length > 0 && scelte.length > 0 ? t("Collega e riduci il debito") : t("Riduci il debito")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
