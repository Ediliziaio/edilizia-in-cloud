import { scadenzaDaFonte, linkFonteScadenza } from "@/lib/finance/fontiScadenzario";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, CreditCard, ExternalLink, Landmark, Undo2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import {
  CLASSE_TONO, giorniDaOggi, linkCommessa, linkDistinta, linkFattura, linkFornitore, linkTesoreriaMovimento, statoScadenza,
} from "@/lib/finance/collegamentiFinanza";
import { NotaRiga } from "@/components/shared/NotaRiga";
import { notaLeggibile, tempoScadenza } from "@/lib/finance/dettaglioScadenza";
import { etichettaMetodo } from "@/lib/finance/metodoScadenza";
import { controparteScadenza, type Scadenza } from "@/hooks/useScadenzario";
import { siAnnullaIncasso } from "@/lib/finance/annulloIncassoScadenza";
import { percheScadenzaNonModificabile } from "@/lib/finance/modificaScadenza";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { copertoRiga, eDaConfermare, nomeTipoEffetto, statoConEffetti, testoBadgeEffetti, titoloBadgeEffetti, type Effetto } from "@/lib/finance/effettiScadenzario";

interface Pagamento { id: string; entry_date: string; amount: number; payment_method: string | null; description: string | null; reversal_of: string | null }
interface Abbinamento {
  id: string; matched_amount: number; matched_at: string | null; match_type: string | null;
  bank_transactions: { id: string; booking_date: string | null; amount: number; description: string | null; creditor_name: string | null; debtor_name: string | null } | null;
}

/**
 * Tutto quel che sta attorno a una scadenza: il documento da cui nasce, la
 * commessa, gli incassi o pagamenti registrati e il bonifico abbinato. Ogni
 * voce porta alla sua scheda; il bonifico si apre in Tesoreria.
 */
export function ScadenzaDettaglio({ scadenza: originale, onClose, onMarkPaid, onAnnullaIncasso, onNota, onModifica, onAnnullaScadenza, pagaSulPosto, effetti, solaLettura = false, puoAprireFatture = true, fonteAccessibile = true }: {
  scadenza: Scadenza;
  solaLettura?: boolean;
  puoAprireFatture?: boolean;
  fonteAccessibile?: boolean;
  onClose: () => void;
  onMarkPaid: (s: Scadenza) => void;
  onAnnullaIncasso?: (s: Scadenza) => void;
  /** Scrive la nota dal dettaglio (16/11/2026): prima si poteva solo dall'elenco. */
  onNota?: (s: Scadenza, nota: string | null) => Promise<unknown>;
  onModifica?: (s: Scadenza) => void;
  onAnnullaScadenza?: (s: Scadenza) => void;
  /** La rata si paga qui anche se viene da un documento (23/11/2026: le rate dei fornitori). */
  pagaSulPosto?: (s: Scadenza) => boolean;
  /** Gli effetti in attesa di QUESTA riga (`effettiPerRiga(...).get(s.id)`): assegni, Ri.Ba. e RID con data futura. */
  effetti?: Effetto[];
}) {
  const tr = useT();
  const richiedeSaldo = !scadenzaDaFonte(originale) && !!originale.invoice_id && originale.direction === "entrata";
  const saldoCanonico = useQuery({
    queryKey: ["scadenza-dettaglio", "saldo-canonico", originale.company_id, originale.id],
    enabled: richiedeSaldo,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("scadenze_saldi_per_id" as never, { p_company_id: originale.company_id, p_ids: [originale.id] } as never).abortSignal(signal).maybeSingle();
      if (error) throw error;
      return data as unknown as Partial<Scadenza> | null;
    },
  });
  const s = saldoCanonico.data?.id === originale.id && saldoCanonico.data?.company_id === originale.company_id ? { ...originale, ...saldoCanonico.data } : originale;
  const pianoNcDaVerificare = s.piano_nc_da_verificare === true;
  const saldoNonDisponibile = pianoNcDaVerificare || richiedeSaldo && (saldoCanonico.isPending || saldoCanonico.isError || !saldoCanonico.data);
  const leggeIncassiDaScadenza = richiedeSaldo && !!onAnnullaIncasso && !solaLettura && puoAprireFatture;
  const incassiDaScadenza = useQuery({
    queryKey: ["scadenza-dettaglio", "incassi-registrati", originale.company_id, originale.id],
    enabled: leggeIncassiDaScadenza,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("scadenza_incassi_registrati" as never, { p_scadenza_id: originale.id } as never);
      if (error) throw error;
      const righe = data as unknown;
      if (!Array.isArray(righe) || righe.some((item: unknown) => {
        if (!item || typeof item !== "object") return true;
        const p = item as Record<string, unknown>;
        return typeof p.id !== "string" || typeof p.data !== "string" || !Number.isFinite(Number(p.importo)) || Number(p.importo) <= 0;
      })) throw new Error("Risposta incassi non valida");
      return righe as Array<{ id: string; data: string; importo: number }>;
    },
    retry: false,
  });
  const daFonte = scadenzaDaFonte(s);
  const entrata = s.direction === "entrata";
  const residuo = Math.max(0, Math.round((s.amount - s.paid_amount) * 100) / 100);
  const stato = statoConEffetti(s, effetti);
  const coperto = copertoRiga(effetti, residuo);
  const badgeEffetti = testoBadgeEffetti(effetti);

  // Documento nativo o importato: stesso id in due tabelle, conta dove esiste.
  const nativa = useQuery({
    queryKey: ["scadenza-dettaglio", "nativa", s.invoice_id],
    enabled: !!s.invoice_id && puoAprireFatture,
    queryFn: async () => {
      const { data, error } = await supabase.from("documenti_fiscali").select("id").eq("id", s.invoice_id!).maybeSingle();
      if (error) throw error;
      return !!data;
    },
  });
  const pagamenti = useQuery({
    queryKey: ["scadenza-dettaglio", "pagamenti", s.id],
    enabled: !daFonte,
    queryFn: async () => {
      const ors = [`scadenza_id.eq.${s.id}`];
      if (s.prima_nota_entry_id) ors.push(`id.eq.${s.prima_nota_entry_id}`);
      const { data, error } = await supabase.from("prima_nota_entries")
        .select("id, entry_date, amount, payment_method, description, reversal_of")
        .eq("company_id", s.company_id).or(ors.join(",")).order("entry_date", { ascending: true }).limit(50);
      if (error) throw error;
      return (data ?? []) as Pagamento[];
    },
  });
  const bonifici = useQuery({
    queryKey: ["scadenza-dettaglio", "bonifici", s.id, s.invoice_id],
    enabled: !daFonte,
    queryFn: async () => {
      const ors = [`scadenza_id.eq.${s.id}`];
      if (s.invoice_id) ors.push(`invoice_id.eq.${s.invoice_id}`, `documento_id.eq.${s.invoice_id}`);
      const { data, error } = await supabase.from("bank_reconciliations")
        .select("id, matched_amount, matched_at, match_type, bank_transactions(id, booking_date, amount, description, creditor_name, debtor_name)")
        .eq("company_id", s.company_id).is("unmatched_at", null).or(ors.join(",")).limit(20);
      if (error) throw error;
      return (data ?? []) as unknown as Abbinamento[];
    },
  });

  /* Il movimento abbinato c'è già, ma non dice di essere una distinta: senza
     questo, da una fattura pagata in Ri.Ba. si finisce nell'estratto conto, su
     una riga da 148.321,05 € in cui la propria da 10.580 € non si trova.
     Una chiamata sola per tutti i movimenti della scheda, mai una per riga. */
  const movimentiAbbinati = (bonifici.data ?? []).map((b) => b.bank_transactions?.id).filter((id): id is string => !!id);
  const distinte = useQuery({
    queryKey: ["scadenza-dettaglio", "distinte", s.company_id, movimentiAbbinati.join(",")],
    enabled: movimentiAbbinati.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as unknown as {
        rpc: (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
      }).rpc("distinte_dei_movimenti", { p_company: s.company_id, p_movimenti: movimentiAbbinati });
      if (error) throw new Error(error.message);
      return (data ?? {}) as Record<string, { data: string | null; strumento: string; riba_nostre: number }>;
    },
  });

  // Le altre rate dello stesso documento (stessa fattura o stesso costo): si vede subito il quadro.
  const altre = useQuery({
    queryKey: ["scadenza-dettaglio", "altre", s.id, s.invoice_id, s.cost_id],
    enabled: !daFonte && !!(s.invoice_id || s.cost_id),
    queryFn: async ({ signal }) => {
      // Select only the nearby IDs under the native table RLS, then request
      // their bounded financial DTOs. Never evaluate every company balance.
      let q = supabase.from("scadenze").select("id")
        .eq("company_id", s.company_id).neq("id", s.id).neq("status", "annullata");
      q = s.invoice_id ? q.eq("invoice_id", s.invoice_id) : q.eq("cost_id", s.cost_id!);
      const { data: selected, error: selectionError } = await q.order("due_date", { ascending: true }).limit(24).abortSignal(signal);
      if (selectionError) throw selectionError;
      const ids = [...new Set((selected ?? []).map(row => row.id))].slice(0, 24);
      if (!ids.length) return [];
      const { data, error } = await supabase.rpc("scadenze_saldi_per_id" as never, { p_company_id: s.company_id, p_ids: ids } as never).abortSignal(signal);
      if (error) throw error;
      type AltraRata = { id: string; company_id: string; due_date: string | null; amount: number; paid_amount: number; status: Scadenza["status"]; direction: Scadenza["direction"] };
      const rows = (data ?? []) as AltraRata[];
      if (rows.some(row => row.company_id !== s.company_id || !ids.includes(row.id))) throw new Error("Risposta scadenze non valida");
      return rows.filter(row => row.status !== "annullata").sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.id.localeCompare(b.id));
    },
  });
  const pagamentiVisibili = [
    ...(pagamenti.data ?? []),
    ...(incassiDaScadenza.data ?? []).map<Pagamento>(p => ({ id: p.id, entry_date: p.data, amount: Number(p.importo), payment_method: null, description: "", reversal_of: null })),
  ];
  const tempo = tempoScadenza(s);
  const pct = s.amount > 0 ? Math.min(100, Math.max(0, (Number(s.paid_amount || 0) / s.amount) * 100)) : 0;
  const nota = notaLeggibile(s.notes);

  const controparte = controparteScadenza(s);
  const voci: [string, React.ReactNode][] = [
    [entrata ? "Cliente" : "Fornitore", s.supplier_id && controparte
      ? <Link to={linkFornitore(s.supplier_id)} className="text-primary hover:underline">{controparte}</Link>
      : controparte ?? "—"],
    ["Documento", s.invoice_id && s.invoices
      ? (nativa.isPending ? tr("Fatt. {numero}", { numero: String(s.invoices.invoice_number ?? "") }) : <Link to={linkFattura(s.invoice_id, !!nativa.data)} className="text-primary hover:underline">{tr("Fatt. {numero}", { numero: String(s.invoices.invoice_number ?? "") })}</Link>)
      : s.company_costs?.name ? <Link to={linkFonteScadenza(s) ?? "/azienda/costi"} className="text-primary hover:underline">{tr("Costo · {nome}", { nome: String(s.company_costs.name ?? "") })}</Link> : "—"],
    ["Data documento", s.invoices?.issue_date ? formatDateIt(s.invoices.issue_date) : "—"],
    ["Commessa", s.order_id && s.orders
      ? <Link to={linkCommessa(s.order_id)} className="text-primary hover:underline">{s.orders.order_code}</Link> : "—"],
    ["Scadenza", (s.due_date ? formatDateIt(s.due_date) : tr("Senza data"))],
    ["Modalità", etichettaMetodo(s.payment_method) ?? "—"],
    // Incassato e residuo stanno nella barra qui sopra: non si ripetono.
    [entrata ? "Incassata il" : "Pagata il", s.paid_date ? formatDateIt(s.paid_date) : "—"],
  ];
  const aperta = s.status !== "pagata" && s.status !== "annullata" && residuo > 0;

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent ampiezza="spazio" struttura="scorrevole" className="rounded-xl max-sm:w-full max-sm:rounded-none">
        <DialogHeader className="pr-8">
          <DialogTitle className="flex items-center gap-2">
            {entrata ? <ArrowDownLeft className="h-5 w-5 text-emerald-600" /> : <ArrowUpRight className="h-5 w-5 text-red-600" />}
            <span className="truncate">{s.description}</span>
          </DialogTitle>
          <DialogDescription>{pianoNcDaVerificare ? tr("Piano scadenze da verificare") : s.due_date ? (entrata ? tr("Incasso in scadenza il {data}", { data: formatDateIt(s.due_date) }) : tr("Pagamento in scadenza il {data}", { data: formatDateIt(s.due_date) })) : tr("Data da definire nella commessa o nel costo")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <section className="space-y-3 rounded-xl border bg-muted/30 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className={`text-2xl font-semibold tabular-nums ${entrata ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>
                  {saldoNonDisponibile ? "—" : <>{entrata ? "+" : "−"}{formatCurrency(s.amount)}</>}
                </p>
                {!pianoNcDaVerificare && <p className={`text-sm ${tempo.tono === "cattivo" ? "font-medium text-destructive" : tempo.tono === "attenzione" ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>{tempo.testo}</p>}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {badgeEffetti && <Badge variant="outline" data-testid="badge-effetti" title={titoloBadgeEffetti(effetti)} className="border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300">{badgeEffetti}</Badge>}
                <Badge variant="outline" role={saldoNonDisponibile ? "status" : undefined} className={saldoNonDisponibile ? "border-amber-300 text-amber-800" : CLASSE_TONO[stato.tono]}>{saldoNonDisponibile ? tr("Da verificare") : tr(stato.label)}</Badge>
              </div>
            </div>
            {!saldoNonDisponibile && s.status !== "annullata" && (
              <div>
                <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={entrata ? tr("Quanto è incassato") : tr("Quanto è pagato")}>
                  <div className={`h-full rounded-full ${entrata ? "bg-emerald-500" : "bg-rose-500"}`} style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1 flex justify-between text-xs tabular-nums text-muted-foreground">
                  <span>{entrata ? tr("Incassati {importo}", { importo: formatCurrency(s.paid_amount) }) : tr("Pagati {importo}", { importo: formatCurrency(s.paid_amount) })}</span>
                  <span>{residuo > 0 ? tr("restano {importo}", { importo: formatCurrency(residuo) }) : tr("saldata")}</span>
                </p>
              </div>
            )}
          </section>
          {pianoNcDaVerificare && s.invoice_id && puoAprireFatture && <p className="text-sm text-amber-800"><Link to={linkFattura(s.invoice_id, false)} className="font-medium underline">{tr("Apri fattura")}</Link></p>}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
            {voci.map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{tr(k)}</dt>
                <dd className="break-words">{v}</dd>
              </div>
            ))}
          </dl>
          {(nota || (onNota && !daFonte && !solaLettura)) && (
            <div className="flex items-start gap-2 rounded-lg border p-3 text-sm">
              <p className="min-w-0 flex-1 whitespace-pre-wrap">
                <span className="text-xs text-muted-foreground">{tr("Nota")} · </span>
                {nota || <span className="text-muted-foreground">{tr("nessuna")}</span>}
              </p>
              {onNota && !daFonte && !solaLettura && <NotaRiga nota={s.notes} titolo={tr("Scadenza {data} · {descrizione}", { data: s.due_date ? formatDateIt(s.due_date) : tr("Senza data"), descrizione: s.description ?? "" })} onSalva={(n) => onNota(s, n)} />}
            </div>
          )}

          {effetti && effetti.length > 0 && (
            <section className="space-y-2" data-testid="dettaglio-effetti">
              <h3 className="text-sm font-semibold">{tr("Assegni ed effetti")}</h3>
              <ul className="divide-y rounded-lg border text-sm">
                {effetti.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2">
                    <span className="tabular-nums">{e.data_scadenza ? formatDateIt(e.data_scadenza) : tr("Senza data")}</span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">{nomeTipoEffetto(e.tipo)}{e.numero ? ` n. ${e.numero}` : ""}{e.banca ? ` · ${e.banca}` : ""}</span>
                    {eDaConfermare(e) && <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800">{tr("Da confermare")}</Badge>}
                    <span className="font-medium tabular-nums">{formatCurrency(Number(e.importo))}</span>
                  </li>
                ))}
              </ul>
              {coperto > 0 && <p className="text-xs text-muted-foreground">{tr("{importo} sono coperti da questi effetti: escono (o entrano) in banca alla loro data, non alla scadenza.", { importo: formatCurrency(coperto) })}</p>}
            </section>
          )}

          {altre.data && altre.data.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">{tr("Altre rate dello stesso documento")}</h3>
              <ul className="divide-y rounded-lg border text-sm">
                {altre.data.map((r) => {
                  const st = statoScadenza(r);
                  const ritardo = st.tono === "scaduta" ? -giorniDaOggi(r.due_date) : 0;
                  return (
                    <li key={r.id} className="flex items-center gap-3 px-3 py-2 whitespace-nowrap">
                      <span className="tabular-nums">{formatDateIt(r.due_date)}</span>
                      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{ritardo > 0 ? tr("scaduta da {giorni} gg", { giorni: ritardo }) : ""}</span>
                      <span className="font-medium tabular-nums">{formatCurrency(r.amount)}</span>
                      <Badge variant="outline" className={`px-1.5 text-[11px] ${CLASSE_TONO[st.tono]}`}>{st.label}</Badge>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {!daFonte && <><section className="space-y-2">
            <h3 className="text-sm font-semibold">{entrata ? tr("Incassi registrati") : tr("Pagamenti registrati")}</h3>
            {(pagamenti.isPending || (leggeIncassiDaScadenza && incassiDaScadenza.isPending)) ? <p role="status" className="text-sm text-muted-foreground">{tr("Caricamento…")}</p>
              : (pagamenti.isError || (leggeIncassiDaScadenza && incassiDaScadenza.isError)) ? <p role="alert" className="text-sm text-destructive">{tr("Non riesco a leggere i pagamenti.")}</p>
              : !pagamentiVisibili.length ? <p className="text-sm text-muted-foreground">{entrata ? s.paid_amount > 0 ? tr("Il saldo include incassi non elencati in questa vista.") : tr("Nessun incasso registrato in Prima nota.") : tr("Nessun pagamento registrato in Prima nota.")}</p>
              : <ul className="divide-y rounded-lg border text-sm">
                  {pagamentiVisibili.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 px-3 py-2 whitespace-nowrap">
                      <span className="tabular-nums">{formatDateIt(p.entry_date)}</span>
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">{p.description}{p.payment_method ? ` · ${p.payment_method}` : ""}</span>
                      {p.reversal_of && <Badge variant="outline">{tr("Storno")}</Badge>}
                      <span className="font-medium tabular-nums">{formatCurrency(p.amount)}</span>
                    </li>
                  ))}
                </ul>}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">{tr("Movimento bancario abbinato")}</h3>
            {bonifici.isPending ? <p role="status" className="text-sm text-muted-foreground">{tr("Caricamento…")}</p>
              : bonifici.isError ? <p role="alert" className="text-sm text-destructive">{tr("Non riesco a leggere gli abbinamenti bancari.")}</p>
              : !bonifici.data.length ? <p className="text-sm text-muted-foreground">{tr("Nessun abbinamento bancario visibile in questa vista.")}</p>
              : <ul className="divide-y rounded-lg border text-sm">
                  {bonifici.data.map((b) => {
                    const t = b.bank_transactions;
                    return (
                      <li key={b.id} className="flex items-center gap-3 px-3 py-2 whitespace-nowrap">
                        <Landmark className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <span className="tabular-nums">{formatDateIt(t?.booking_date ?? b.matched_at)}</span>
                        <span className="min-w-0 flex-1 truncate text-muted-foreground">{t?.description ?? tr("Movimento")}</span>
                        <span className="font-medium tabular-nums">{formatCurrency(b.matched_amount)}</span>
                        {t && <Link to={linkTesoreriaMovimento(t.id)} className="inline-flex items-center gap-1 text-primary hover:underline">{tr("Apri")}<ExternalLink className="h-3 w-3" /></Link>}
                        {t && distinte.data?.[t.id] && (
                          <Link to={linkDistinta(t.id)} className="inline-flex items-center gap-1 text-primary hover:underline">
                            {distinte.data[t.id].strumento === "rid" ? tr("Distinta RID") : tr("Distinta Ri.Ba.")}
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>}
          </section>

          </>}
          {daFonte && fonteAccessibile && <p className="text-sm text-muted-foreground">{tr("Importo aggiornato dalla fonte. Aprila per completare la data e gestire lo storico dei pagamenti.")}</p>}
          <div className="flex flex-wrap gap-2 border-t pt-3">
            {!solaLettura && onModifica && !percheScadenzaNonModificabile(s) && <Button variant="outline" onClick={() => onModifica(s)}>{tr("Modifica scadenza")}</Button>}
            {!solaLettura && onAnnullaScadenza && !percheScadenzaNonModificabile(s) && <Button variant="outline" onClick={() => onAnnullaScadenza(s)}>{tr("Annulla scadenza")}</Button>}
            {/* Per le scadenze da fonte la frase sopra dice già dove si modifica: niente doppione. */}
            {percheScadenzaNonModificabile(s) && !daFonte && <p className="w-full text-xs text-muted-foreground">{percheScadenzaNonModificabile(s)}</p>}
            {((aperta && !daFonte && !solaLettura) || (daFonte && fonteAccessibile)) && <Button disabled={saldoNonDisponibile} onClick={() => onMarkPaid(s)}><CreditCard className="mr-1 h-4 w-4" />{pagaSulPosto?.(s) ? tr("Paga") : daFonte ? tr("Apri fonte") : entrata ? tr("Incassa") : tr("Paga")}</Button>}
            {!solaLettura && onAnnullaIncasso && (siAnnullaIncasso(s) || (!saldoNonDisponibile && !incassiDaScadenza.isError && !!incassiDaScadenza.data?.length)) && <Button variant="outline" onClick={() => onAnnullaIncasso(s)}><Undo2 className="mr-1 h-4 w-4" />{tr("Annulla incasso")}</Button>}
            {puoAprireFatture && s.invoice_id && !nativa.isPending && <Button variant="outline" asChild><Link to={linkFattura(s.invoice_id, !!nativa.data)}>{tr("Apri la fattura")}</Link></Button>}
            {s.order_id && <Button variant="outline" asChild><Link to={linkCommessa(s.order_id)}>{tr("Apri la commessa")}</Link></Button>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
