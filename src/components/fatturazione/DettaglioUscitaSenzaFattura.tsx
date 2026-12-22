import { assegnaConto, nomeConto, risolviConto, type ContoUscita } from "@/lib/costi/contoUscita";
import { SelettoreContoPiano } from "./SelettoreContoPiano";
/**
 * Il dettaglio di un'uscita senza fattura (11/12/2026), impostato come quello della fattura
 * ricevuta: a cosa è collegata (fornitore, conto, commessa con le quote, mezzo, banca), pagamenti
 * e residuo, importi, note e documenti. Conto, commesse, mezzo e fornitore si cambiano da qui,
 * un campo alla volta, senza riaprire il modulo completo.
 */
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark, Link2, Pencil, Plus, Receipt, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ViaggioSelect } from "@/components/mezzi/ViaggioSelect";
import { SupplierSelect } from "@/components/orders/SupplierSelect";
import { AllegatiFattura } from "@/components/fatturazione/AllegatiFattura";
import { CollegaUscitaAFattura } from "@/components/fatturazione/CollegaUscitaAFattura";
import { ExpensePaymentDialog } from "@/components/orders/ExpensePaymentDialog";
import { ExpensePaymentSummary } from "@/components/orders/ExpensePaymentSummary";
import { useExpensePaymentDetail } from "@/hooks/useExpensePaymentDetail";
import { usePermissions } from "@/hooks/usePermissions";
import { avvisiUscita, colonneRipartizione, daClassificare, leggiNoteUscita, noteDaSalvare, righeRipartizione, totaleConIva } from "@/lib/costi/dettaglioUscita";
import { erroreUscita, formDaUscita, partiUguali, quoteInEuro, quoteInPercentuale, type FormUscita, type QuotaCommessa } from "@/lib/costi/usciteSenzaFattura";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const NESSUNO = "__nessuno__";

export interface UscitaDettaglio {
  conto_generale_id?: string | null;
  category: string | null;
  id: string; name: string; amount: number; vat_rate: number | null; documento_data: string | null; due_date: string; paid_date?: string | null;
  documento_riferimento: string | null; mese_competenza: string | null; is_paid: boolean; notes: string | null; allocations: Array<{ order_id: string; pct: number }> | null;
  supplier_id: string | null; order_id: string | null; mezzo_id: string | null; updated_at?: string | null;
  suppliers: { name: string } | null; orders: { order_code: string | null } | null; mezzi: { nome: string } | null;
}

export interface OpzioneScelta { value: string; label: string }

export function DettaglioUscitaSenzaFattura({ costo, companyId, puoModificare, piano, statoPiano, conti, opzioniCommesse, nomiCommesse, mezzi, onModifica, onElimina, onChiudi, aggiorna, simili = [], onApplicaASimili, suggerimento = null }: {
  costo: UscitaDettaglio; companyId: string; puoModificare: boolean;
  piano?: ContoUscita[] | null; statoPiano?: React.ReactNode;
  conti: string[]; opzioniCommesse: OpzioneScelta[]; nomiCommesse: Map<string, string>; mezzi: OpzioneScelta[];
  onModifica: () => void; onElimina: () => void; onChiudi: () => void; aggiorna: () => void;
  /** Le altre uscite con lo stesso nome-tipo ancora da classificare: dopo aver scelto il conto, si offre di dargli lo stesso. */
  simili?: Array<{ id: string }>; onApplicaASimili?: (ids: string[], conto: string) => void;
  /** Il conto che di solito prendono le uscite come questa, dalla storia dell'azienda. */
  suggerimento?: { conto: string; volte: number } | null;
}) {
  const t = useT();
  const qc = useQueryClient();
  const permessi = usePermissions();
  const vediCosti = !!permessi.canViewCosts;
  const modifica = puoModificare && !permessi.solaLettura;
  const note = leggiNoteUscita(costo.notes);
  const form = formDaUscita(costo);
  const { iva, totale } = totaleConIva(costo.amount, costo.vat_rate);
  const pagamento = useExpensePaymentDetail(costo.id, vediCosti);
  const [pagamentiAperti, setPagamentiAperti] = useState(false);
  const sezionePagamenti = useRef<HTMLElement>(null);
  const [testoNote, setTestoNote] = useState<string | null>(null);
  const [collegaAperto, setCollegaAperto] = useState(false);

  // Il movimento di banca da cui nasce, se c'è.
  const banca = useQuery({
    queryKey: ["uscita-origine-banca", companyId, note.movimentoBancaId],
    enabled: !!note.movimentoBancaId,
    queryFn: async () => {
      const { data } = await db.from("bank_transactions").select("id, booking_date, amount, description, counterparty_name").eq("company_id", companyId).eq("id", note.movimentoBancaId).maybeSingle();
      return (data ?? null) as { id: string; booking_date: string | null; amount: number | null; description: string | null; counterparty_name: string | null } | null;
    },
  });

  const salva = useMutation({
    mutationFn: async (patch: Record<string, unknown>) => {
      const { data, error } = await db.from("company_costs").update(patch).eq("id", costo.id).eq("company_id", companyId).eq("senza_fattura", true).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error(t("Non hai i permessi per questa operazione. Chiedi al titolare dell'azienda di darti l'accesso."));
    },
    onSuccess: () => { toast.success(t("Uscita aggiornata")); aggiorna(); void qc.invalidateQueries({ queryKey: ["pagamento-costo", costo.id] }); },
    onError: (e) => toast.error(t("Uscita non salvata"), { description: userErrorMessage(e, t("Non sono riuscito a salvarla. Riprova.")) }),
  });

  // Ripartizione su commesse: modifica inline.
  const [bozza, setBozza] = useState<{ commesse: QuotaCommessa[]; euro: boolean } | null>(null);
  const { righe, residuoCentesimi } = righeRipartizione(form.commesse, costo.amount);
  const percentuale = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 4 }) + "%";
  const nomeCommessa = (id: string) => nomiCommesse.get(id) ?? (id === costo.order_id && costo.orders?.order_code) ?? id;
  const apriRipartizione = () => setBozza({ commesse: form.commesse.length ? form.commesse : [{ id: "", pct: "100" }], euro: false });
  const formBozza = (): FormUscita | null => bozza ? { ...form, commesse: bozza.commesse, modoQuota: bozza.euro ? "euro" : "percentuale" } : null;
  const erroreBozza = formBozza() ? erroreUscita(formBozza()!) : null;
  const ridividi = (c: QuotaCommessa[]) => { const p = partiUguali(c.length); const q = c.map((x, i) => ({ ...x, pct: p[i] })); return bozza?.euro ? quoteInEuro(q, String(costo.amount).replace(".", ",")) : q; };
  const salvaRipartizione = () => {
    if (!bozza || erroreBozza) return;
    const commesse = bozza.euro ? quoteInPercentuale(bozza.commesse, String(costo.amount).replace(".", ",")) : bozza.commesse;
    salva.mutate(colonneRipartizione(commesse), { onSuccess: () => setBozza(null) });
  };

  const corrente = piano && risolviConto(piano, costo.category, costo.conto_generale_id);
  const etichetta = corrente ? nomeConto(corrente) : costo.category || t("Da scegliere");
  const cambiaConto = (v: string, conto?: ContoUscita) => {
    const c = conto ?? (piano && risolviConto(piano, v));
    if (piano && !c) return;
    if (c ? c.id === costo.conto_generale_id : v === costo.category) return;
    salva.mutate(c ? assegnaConto(c) : { category: v }, { onSuccess: () => {
      if (simili.length > 0 && onApplicaASimili) toast(t("Dai «{conto}» anche alle altre {n} simili?", { conto: v, n: simili.length }), { duration: 12000, action: { label: t("Applica a tutte"), onClick: () => onApplicaASimili(simili.map((x) => x.id), v) } });
    } });
  };
  const avvisi = avvisiUscita({
    amount: costo.amount, isPaid: costo.is_paid,
    quotePct: righe.reduce((n, r) => n + r.pct, 0),
    pagamenti: vediCosti && pagamento.data ? { totale: pagamento.data.totale, pagato: pagamento.data.pagato, residuo: pagamento.data.residuo } : null,
  });
  const fraseAvviso = (a: (typeof avvisi)[number]) => {
    const v = a.valore ?? 0;
    switch (a.chiave) {
      case "importo": return t("L'importo è zero o negativo: controlla l'uscita.");
      case "quoteOltre100": return t("Le quote sulle commesse fanno {n}%: più del 100%.", { n: v.toLocaleString(intlCampo(), { maximumFractionDigits: 2 }) });
      case "quoteGenerale": return t("Il {n}% resta costo generale, non su una commessa.", { n: v.toLocaleString(intlCampo(), { maximumFractionDigits: 2 }) });
      case "pagatoOltre": return t("I pagamenti superano il totale di {importo}.", { importo: formatCurrency(v) });
      case "pagataConResiduo": return t("Risulta pagata ma restano {importo} da pagare.", { importo: formatCurrency(v) });
      default: return t("Risulta da pagare ma i pagamenti coprono già il totale.");
    }
  };

  const testoNoteMostrato = testoNote ?? note.testo;
  const noteModificate = testoNote !== null && testoNote.trim() !== note.testo.trim();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline">{t("Senza fattura")}</Badge>
          {note.movimentoBancaId && <Badge variant="secondary"><Landmark className="mr-1 h-3 w-3" />{t("Da banca")}</Badge>}
          {daClassificare(costo.category) && <Badge variant="secondary" className="bg-amber-100 text-amber-900">{t("Da classificare")}</Badge>}
          {costo.documento_riferimento && <span className="text-xs text-muted-foreground">{t("Riferimento")} {costo.documento_riferimento}</span>}
        </div>
        {modifica && <div className="flex items-center gap-1.5">
          <Button variant="outline" size="sm" className="h-8 gap-1 px-2 text-xs" onClick={onModifica}><Pencil className="h-3.5 w-3.5" />{t("Modifica")}</Button>
          <Button variant="outline" size="sm" className="h-8 gap-1 px-2 text-xs text-destructive hover:text-destructive" onClick={onElimina}><Trash2 className="h-3.5 w-3.5" />{t("Elimina")}</Button>
        </div>}
      </div>

      {modifica && suggerimento && (piano === null || (piano && risolviConto(piano, suggerimento.conto))) && daClassificare(costo.category) && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
          <span>{suggerimento.volte > 0 ? t("Le uscite come questa vanno di solito su «{conto}» ({n} volte).", { conto: suggerimento.conto, n: suggerimento.volte }) : t("Proposto dalla descrizione: puoi cambiarlo.")}</span>
          <Button size="sm" className="h-7" disabled={salva.isPending} onClick={() => cambiaConto(suggerimento.conto)}>{t("Usa «{conto}»", { conto: suggerimento.conto })}</Button>
        </div>
      )}
      {avvisi.length > 0 && (
        <ul role="alert" aria-label={t("Cose da controllare")} className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {avvisi.map((a) => <li key={a.chiave}>{fraseAvviso(a)}</li>)}
        </ul>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <section className="space-y-2 rounded-lg border p-3">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Link2 className="h-4 w-4" />{t("A cosa è collegata")}</h3>
        <dl className="grid grid-cols-1 items-baseline gap-x-3 gap-y-0.5 text-sm sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-y-2 [&>dd]:mb-2 sm:[&>dd]:mb-0">
          <dt className="text-muted-foreground">{t("Fornitore o ente")}</dt>
          <dd>{modifica
            ? <SupplierSelect value={costo.supplier_id ?? ""} onValueChange={(v) => salva.mutate({ supplier_id: v || null })} fallbackCompanyId={companyId} searchable allowCreate />
            : <span>{costo.suppliers?.name ?? t("Nessuno")}</span>}</dd>

          <dt className="text-muted-foreground">{t("Conto di costo")}</dt>
          <dd className="min-w-0">{piano === undefined && statoPiano ? statoPiano : !modifica ? <span>{etichetta}</span> : piano
            ? <SelettoreContoPiano conti={piano} corrente={corrente?.id} etichetta={etichetta} disabled={salva.isPending} scegli={c => cambiaConto(nomeConto(c), c)} />
            : <ViaggioSelect label={t("Conto di costo")} value={costo.category ?? ""} onValueChange={cambiaConto}
                options={conti.map((c) => ({ value: c, label: c }))} emptyMessage={t("Nessun conto trovato.")} />}
            {piano === null && modifica && <p className="mt-1 text-xs text-muted-foreground">{t("Contabilità generale disattivata. Il conto scelto viene salvato come categoria.")}</p>}
            {piano?.length === 0 && <p className="text-xs text-amber-700">{t("Nel piano aziendale non risultano conti di costo attivi e movimentabili.")}</p>}
          </dd>

          <dt className="text-muted-foreground">{righe.length > 1 ? t("Dove va") : t("Commessa")}</dt>
          <dd className="min-w-0 space-y-2">
            {!bozza ? (
              <>
                <div className="overflow-hidden rounded-lg border bg-muted/20">
                  <table aria-label={t("Ripartizione del costo")} className="w-full text-sm">
                    <thead><tr className="text-[11px] text-muted-foreground">
                      <th scope="col" className="px-2 py-1 text-left font-normal">{t("Commessa o macrocommessa")}</th>
                      <th scope="col" className="px-2 py-1 text-right font-normal">{t("Quota")}</th>
                      <th scope="col" className="px-2 py-1 text-right font-normal">{t("Importo")}</th>
                    </tr></thead>
                    <tbody>
                      {righe.map((r) => <tr key={r.id}>
                        <td className="px-2 py-1"><Link className="text-primary hover:underline" to={`/azienda/ordini/${r.id}`}>{nomeCommessa(r.id)}</Link></td>
                        <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">{percentuale(r.pct)}</td>
                        <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums">{formatCurrency(r.centesimi / 100)}</td>
                      </tr>)}
                      {(residuoCentesimi > 0 || !righe.length) && <tr>
                        <td className="px-2 py-1">{t("Costo generale")}</td>
                        <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">{percentuale(100 - righe.reduce((n, r) => n + r.pct, 0))}</td>
                        <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums">{formatCurrency(residuoCentesimi / 100)}</td>
                      </tr>}
                    </tbody>
                  </table>
                </div>
                {modifica && <Button variant="link" size="sm" className="h-auto min-h-0 p-0 text-xs" onClick={apriRipartizione}>
                  {righe.length ? t("Modifica ripartizione") : t("Ripartisci imponibile")}
                </Button>}
              </>
            ) : (
              <div className="space-y-2 rounded-lg border p-2">
                {bozza.commesse.length > 1 && <div role="group" aria-label={t("Unità delle quote")} className="flex gap-1">
                  <Button type="button" size="sm" className="h-7" variant={bozza.euro ? "ghost" : "secondary"} aria-pressed={!bozza.euro}
                    onClick={() => bozza.euro && setBozza({ euro: false, commesse: quoteInPercentuale(bozza.commesse, String(costo.amount).replace(".", ",")) })}>{t("Percentuale")}</Button>
                  <Button type="button" size="sm" className="h-7" variant={bozza.euro ? "secondary" : "ghost"} aria-pressed={bozza.euro}
                    onClick={() => !bozza.euro && setBozza({ euro: true, commesse: quoteInEuro(bozza.commesse, String(costo.amount).replace(".", ",")) })}>{t("Importo €")}</Button>
                </div>}
                {bozza.commesse.map((c, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <ViaggioSelect label={t("Commessa {i}", { i: i + 1 })} value={c.id || NESSUNO} emptyMessage={t("Nessuna corrispondenza.")}
                        onValueChange={(v) => setBozza({ ...bozza, commesse: bozza.commesse.map((x, j) => j === i ? { ...x, id: v === NESSUNO ? "" : v } : x) })}
                        options={[{ value: NESSUNO, label: t("Nessuna") }, ...opzioniCommesse]} />
                    </div>
                    {bozza.commesse.length > 1 && <>
                      <Input aria-label={t("Quota commessa {i}", { i: i + 1 })} inputMode="decimal" className="w-20" value={bozza.euro ? c.euro ?? "" : c.pct}
                        onChange={(e) => setBozza({ ...bozza, commesse: bozza.commesse.map((x, j) => j === i ? { ...x, [bozza.euro ? "euro" : "pct"]: e.target.value } : x) })} />
                      <span className="text-xs text-muted-foreground">{bozza.euro ? "€" : "%"}</span>
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={t("Togli commessa {i}", { i: i + 1 })}
                        onClick={() => setBozza({ ...bozza, commesse: ridividi(bozza.commesse.filter((_, j) => j !== i)) })}><X className="h-4 w-4" /></Button>
                    </>}
                  </div>
                ))}
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setBozza({ ...bozza, commesse: ridividi([...bozza.commesse, { id: "", pct: "" }]) })}><Plus className="mr-1 h-3 w-3" />{t("Dividi su un'altra commessa")}</Button>
                {erroreBozza && <p role="alert" className="text-xs text-amber-800">{erroreBozza}</p>}
                <div className="flex gap-2">
                  <Button size="sm" disabled={!!erroreBozza || salva.isPending} onClick={salvaRipartizione}>{t("Salva ripartizione")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => setBozza(null)}>{t("Annulla")}</Button>
                </div>
              </div>
            )}
          </dd>

          <dt className="text-muted-foreground">{t("Mezzi")}</dt>
          <dd>{modifica
            ? <ViaggioSelect label={t("Mezzo")} value={costo.mezzo_id || NESSUNO} emptyMessage={t("Nessuna corrispondenza.")}
                onValueChange={(v) => { const nuovo = v === NESSUNO ? null : v; if (nuovo !== costo.mezzo_id) salva.mutate({ mezzo_id: nuovo }); }}
                options={[{ value: NESSUNO, label: t("Nessuno") }, ...mezzi]} />
            : <span>{costo.mezzi?.nome ?? t("Nessuno")}</span>}</dd>

          {note.movimentoBancaId && <>
            <dt className="text-muted-foreground">{t("Banca")}</dt>
            <dd className="text-sm">
              {banca.data
                ? <Link className="underline underline-offset-2" title={banca.data.description ?? undefined} to="/azienda/tesoreria">
                    {[banca.data.booking_date ? formatDateShort(banca.data.booking_date) : null, banca.data.amount != null ? formatCurrency(Math.abs(banca.data.amount)) : null, banca.data.counterparty_name].filter(Boolean).join(" · ")}
                  </Link>
                : <span className="text-muted-foreground">{banca.isLoading ? t("Caricamento…") : t("Nato da un movimento di banca")}</span>}
            </dd>
          </>}
        </dl>
      </section>
      {vediCosti && (
        <section ref={sezionePagamenti} aria-label={t("Pagamenti del costo")} className="scroll-mt-4 space-y-3 rounded-lg border p-3">
          <h3 className="text-sm font-semibold">{t("Pagamenti e residuo")}</h3>
          {pagamento.data && <ExpensePaymentSummary totale={pagamento.data.totale} pagato={pagamento.data.pagato} residuo={pagamento.data.residuo} />}
          {pagamento.isError && <p role="alert" className="text-xs text-destructive">{t("Pagamenti non disponibili.")} <Button variant="link" size="sm" onClick={() => void pagamento.refetch()}>{t("Riprova")}</Button></p>}
          <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
            <dt className="text-muted-foreground">{t("Scadenza pagamento")}</dt>
            <dd><strong>{formatDateShort(costo.due_date)}</strong></dd>
            <dt className="text-muted-foreground">{t("Pagamento")}</dt>
            <dd>{costo.is_paid ? <><span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">{t("Pagata")}</span>{costo.paid_date && <span className="ml-2 text-xs text-muted-foreground">{t("Pagata il {data}", { data: formatDateShort(costo.paid_date) })}</span>}</> : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200">{t("Da pagare")}</span>}</dd>
          </dl>
          {pagamentiAperti
            ? <ExpensePaymentDialog inline costId={costo.id} onClose={() => { setPagamentiAperti(false); aggiorna(); }} />
            : <Button variant="outline" size="sm" onClick={() => setPagamentiAperti(true)}>{t("Vedi movimenti e registra pagamento")}</Button>}
        </section>
      )}
      </div>

      <dl className="grid grid-cols-3 gap-3 text-sm">
        <div className="rounded-lg bg-muted/40 px-3 py-2"><dt className="text-xs text-muted-foreground">{t("Imponibile")}</dt><dd className="text-base font-semibold tabular-nums">{formatCurrency(costo.amount)}</dd></div>
        <div className="rounded-lg bg-muted/40 px-3 py-2"><dt className="text-xs text-muted-foreground">{t("IVA")}</dt><dd className="text-base font-semibold tabular-nums">{formatCurrency(iva)}</dd></div>
        <div className="rounded-lg bg-muted/40 px-3 py-2"><dt className="text-xs text-muted-foreground">{t("Totale")}</dt><dd className="text-base font-semibold tabular-nums">{formatCurrency(totale)}</dd></div>
      </dl>

      <section className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Receipt className="h-4 w-4" />{t("Cosa comprende")}</h3>
        <div className="overflow-hidden rounded-lg border">
          <table className="w-full text-sm">
            <thead><tr className="bg-muted/40 text-xs text-muted-foreground">
              <th scope="col" className="px-2 py-1.5 text-left font-normal">{t("Descrizione")}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-normal">{t("Importo")}</th>
              <th scope="col" className="px-2 py-1.5 text-right font-normal">{t("IVA")}</th>
              <th scope="col" className="px-2 py-1.5 text-left font-normal">{t("Conto di costo")}</th>
            </tr></thead>
            <tbody><tr>
              <td className="px-2 py-2">{costo.name}</td>
              <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{formatCurrency(costo.amount)}</td>
              <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{Number(costo.vat_rate ?? 0)}%</td>
              <td className="px-2 py-2 text-muted-foreground">{etichetta}</td>
            </tr></tbody>
          </table>
        </div>
      </section>

      <section className="space-y-1">
        <label htmlFor="us-det-note" className="text-sm font-semibold">{t("Note")}</label>
        {modifica ? <>
          <Textarea id="us-det-note" rows={2} maxLength={2000} value={testoNoteMostrato} onChange={(e) => setTestoNote(e.target.value)} placeholder={t("A cosa si riferisce, chi l'ha pagata…")} />
          {noteModificate && <div className="flex gap-2">
            <Button size="sm" disabled={salva.isPending} onClick={() => salva.mutate({ notes: noteDaSalvare(costo.notes, testoNote ?? "") }, { onSuccess: () => setTestoNote(null) })}>{t("Salva note")}</Button>
            <Button size="sm" variant="ghost" onClick={() => setTestoNote(null)}>{t("Annulla")}</Button>
          </div>}
        </> : <p className="whitespace-pre-wrap text-sm">{note.testo || "—"}</p>}
      </section>

      <AllegatiFattura companyId={companyId} madre={{ costoId: costo.id }} sola_lettura={!modifica} />

      <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
        <Button variant="outline" onClick={onChiudi}>{t("Chiudi riepilogo")}</Button>
        {modifica && <Button variant="outline" onClick={() => setCollegaAperto(true)}><Link2 className="mr-1.5 h-4 w-4" />{t("Collega a una fattura")}</Button>}
        {vediCosti && <Button onClick={() => { setPagamentiAperti(true); setTimeout(() => sezionePagamenti.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); }}>{t("Pagamenti e residuo")}</Button>}
      </div>

      <CollegaUscitaAFattura costo={costo} aperto={collegaAperto} onChiudi={() => setCollegaAperto(false)} collegata={() => { aggiorna(); onChiudi(); }} />
    </div>
  );
}
