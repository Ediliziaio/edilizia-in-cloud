import { RigheContiVisibili } from "@/components/fatturazione/RigheContiVisibili";
import type { ContoDocumento } from "@/hooks/useContiDocumenti";
import { ContoDocumentoCella } from "@/components/fatturazione/ContoDocumentoCella";
import { scadenzaDaFonte } from "@/lib/finance/fontiScadenzario";
import { commesseScadenza } from "@/lib/finance/commesseScadenza";
import { Fragment, useMemo } from "react";
import { format, isPast, isToday, differenceInDays } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertTriangle, CreditCard, ArrowUpRight, ArrowDownLeft, CalendarClock, Plus, Undo2, Pencil, Trash2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { type ColonnaTabella, colonneVisibili } from "@/lib/tabelle/colonneTabella";
import { DEF_SCADENZE, TESTA_A_DESTRA } from "@/lib/scadenzario/colonneScadenzario";
import { percheScadenzaNonModificabile } from "@/lib/finance/modificaScadenza";
import { controparteScadenza, type Scadenza } from "@/hooks/useScadenzario";
import { CLASSE_TONO, giorniDaOggi } from "@/lib/finance/collegamentiFinanza";
import { siAnnullaIncasso, siTogliePagamento } from "@/lib/finance/annulloIncassoScadenza";
import { formatCurrency } from "@/lib/formatters";
import { etichettaMetodo, gruppoMetodo } from "@/lib/finance/metodoScadenza";
import { eCoperta, statoConEffetti, testoBadgeEffetti, titoloBadgeEffetti, type Effetto } from "@/lib/finance/effettiScadenzario";

/** `null` = importo che chi guarda non può vedere. */
const fmtEur = (n: number | null) => n === null ? "—" : formatCurrency(n);
const conSegno = (s: Scadenza, n: number | null) => (n === null ? "" : s.direction === "uscita" ? "−" : "+") + fmtEur(n);

const TIPO_LABELS: Record<string, { label: string; color: string }> = {
  incasso_cliente: { label: "Incasso", color: "bg-green-100 text-green-800" },
  pagamento_fornitore: { label: "Fornitore", color: "bg-blue-100 text-blue-800" },
  costo_aziendale: { label: "Costo", color: "bg-orange-100 text-orange-800" },
  scadenza_fiscale: { label: "Fiscale", color: "bg-purple-100 text-purple-800" },
};

import { NotaRiga } from "@/components/shared/NotaRiga";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { EmailAlCliente } from "@/components/fatturazione/StoricoEmailDocumento";

interface Props {
  scadenze: Scadenza[];
  aziendaConti?: string | null;
  contiDocumenti?: { data?: ContoDocumento[]; isFetching: boolean; isError: boolean; refetch: () => unknown };
  /** Elenco vuoto ma altrove ci sono righe: un rimando invece del solo «Nessuna scadenza». */
  rimandoVuoto?: { testo: string; onClick: () => void };
  onMarkPaid: (s: Scadenza) => void;
  onCancel: (id: string) => void;
  /** Annulla l'incasso registrato dallo scadenzario: le righe di prima nota automatiche non si eliminano altrove. */
  onAnnullaIncasso?: (s: Scadenza) => void;
  onAdd?: () => void;
  /** Click su una riga (es. apri la fattura/commessa collegata). */
  onRowClick?: (s: Scadenza) => void;
  /** Scrive la nota della riga: vale anche sulle scadenze nate da una fattura. */
  onNota?: (s: Scadenza, nota: string | null) => Promise<unknown>;
  onModifica?: (s: Scadenza) => void;
  /** Chi consulta soltanto: note leggibili, niente incassi o pagamenti («Apri fonte» resta). */
  solaLettura?: boolean;
  selezionate?: Set<string>;
  onSeleziona?: (id: string) => void;
  onSelezionaPagina?: (attive: boolean) => void;
  tutteSelezionate?: boolean;
  selezioneParziale?: boolean;
  inCorso?: boolean;
  /** Elenco in rilettura: non si registra un pagamento su righe forse già cambiate. */
  aggiornando?: boolean;
  /** La riga si paga qui, anche se viene da un documento (23/11/2026: le rate dei fornitori). */
  pagaSulPosto?: (s: Scadenza) => boolean;
  /**
   * Le colonne scelte dall'azienda, nell'ordine scelto (`useColonneTabella` con `DEF_SCADENZE`).
   * Senza, valgono le predefinite: così chi usa questa tabella altrove non deve saperne niente.
   */
  colonne?: ColonnaTabella[];
  /** Gli effetti in attesa per id di riga (`effettiPerRiga`): badge sulla riga e «Coperta da assegno» al posto di «Scaduta». */
  effetti?: Map<string, Effetto[]>;
}

/** «Assegno al 15/12»: il badge della riga con effetti in attesa. */
function BadgeEffetti({ effetti, className = "" }: { effetti: Effetto[] | undefined; className?: string }) {
  const testo = testoBadgeEffetti(effetti);
  if (!testo) return null;
  // span e non <Badge>: il badge condiviso è un div, e qui sta dentro un <span> di tabella
  // (e prima dentro un <p>): annidamento HTML non valido, React lo segnala a ogni riga.
  return <span data-testid="badge-effetti" title={titoloBadgeEffetti(effetti)}
    className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-sky-300 bg-sky-50 px-1.5 text-[11px] font-medium text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300 ${className}`}>{testo}</span>;
}

const monthLabel = (d: Date | null) => {
  if (!d) return "Senza data";
  const s = format(d, "LLLL yyyy", { locale: dateFnsCampo() });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** I totali di un mese nella riga del titolo: quanto entra, quanto esce, quanto resta aperto. */
interface TotaliMese { incassi: number | null; pagamenti: number; apertoIn: number | null; apertoOut: number }


export default function ScadenzarioTable({ scadenze, onMarkPaid, onCancel, onAnnullaIncasso, onAdd, onRowClick, onNota, onModifica, solaLettura = false, selezionate, onSeleziona, onSelezionaPagina, tutteSelezionate, selezioneParziale, inCorso = false, aggiornando = false, pagaSulPosto, colonne, rimandoVuoto, effetti, aziendaConti, contiDocumenti: disponibili }: Props) {
  const mostrate = colonne ?? colonneVisibili(DEF_SCADENZE);
  const tTesto = useT();
  const azionePagamento = (s: Scadenza) => pagaSulPosto?.(s) ? tTesto("Paga") : scadenzaDaFonte(s) ? tTesto("Apri fonte") : s.direction === "entrata" ? tTesto("Incassa") : tTesto("Paga");
  /** Il comando per disfare ciò che è stato segnato da qui: l'incasso di un cliente, o un pagamento (stipendi, F24…). */
  const annullo = (s: Scadenza) => siAnnullaIncasso(s) ? { testo: tTesto("Annulla incasso"), nome: tTesto("Annulla l'incasso di {descrizione}", { descrizione: String(s.description ?? "") }) }
    : siTogliePagamento(s) ? { testo: tTesto("Togli il pagamento"), nome: tTesto("Togli il pagamento di {descrizione}", { descrizione: String(s.description ?? "") }) } : null;
  // «Senza data» fa anche da chiave del gruppo: si traduce solo quando si mostra.
  const meseMostrato = (d: Date | null) => d ? monthLabel(d) : tTesto("Senza data");
  // Totali per mese delle righe in pagina (16/11/2026): si legge il mese senza sommare a mente.
  const totaliMese = useMemo(() => {
    const m = new Map<string, TotaliMese>();
    for (const s of scadenze) {
      if (s.status === "annullata") continue;
      const k = monthLabel(s.due_date ? new Date(s.due_date) : null);
      const t = m.get(k) ?? { incassi: 0, pagamenti: 0, apertoIn: 0, apertoOut: 0 };
      const resto = Math.max(0, Number(s.amount) - Number(s.paid_amount || 0));
      // Una rata senza importo visibile: il totale del mese non è più piccolo, manca.
      if (s.direction === "entrata" && (s.amount === null || t.incassi === null)) { t.incassi = null; t.apertoIn = null; }
      else if (s.direction === "entrata") { t.incassi += Number(s.amount); t.apertoIn += s.status === "pagata" ? 0 : resto; }
      else { t.pagamenti += Number(s.amount); t.apertoOut += s.status === "pagata" ? 0 : resto; }
      m.set(k, t);
    }
    return m;
  }, [scadenze]);

  if (scadenze.length === 0) {
    return (
      // Mobile: una riga di testo, senza icona, spiegazione e bottone (c'è «Nuova» in testata).
      <div className="flex flex-col items-center justify-center py-16 gap-3 text-center border rounded-xl bg-card max-sm:py-4">
        <CalendarClock className="h-12 w-12 text-muted-foreground/40 max-md:hidden" aria-hidden="true" />
        <div>
          <p className="text-sm font-medium text-foreground max-sm:text-xs max-sm:font-normal max-sm:text-muted-foreground">{tTesto("Nessuna scadenza trovata")}</p>
          <p className="text-xs text-muted-foreground mt-0.5 max-md:hidden">
            {tTesto("Non ci sono scadenze per i filtri selezionati.")}
          </p>
        </div>
        {rimandoVuoto && <Button size="sm" variant="link" onClick={rimandoVuoto.onClick} className="h-auto p-0 text-xs">{rimandoVuoto.testo}</Button>}
        {onAdd && (
          <Button size="sm" variant="outline" onClick={onAdd} className="gap-1.5 max-md:hidden">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {tTesto("Nuova scadenza")}
          </Button>
        )}
      </div>
    );
  }

  return (
    <>
    {/* Sul telefono niente selezione multipla (le distinte si fanno da computer o tablet): una
        casella per riga e «Seleziona pagina» occupavano una colonna e una riga in più. */}
    {onSelezionaPagina && <label className="flex min-h-11 items-center gap-2 px-2 text-sm md:hidden max-sm:hidden">
      <Checkbox aria-label={tTesto("Seleziona le scadenze di questa pagina")} checked={tutteSelezionate ? true : selezioneParziale ? "indeterminate" : false} disabled={inCorso} onCheckedChange={v => onSelezionaPagina(v === true)} />
      {tTesto("Seleziona pagina")}
    </label>}
    {/* Mobile: una riga da ~52px per scadenza (descrizione; data, riferimento e
        giorni; importo e «Paga»), col mese come riga sottile. Prima: tre righe
        di testo, badge del tipo e bottone per ogni scadenza. */}
    <div className="md:hidden overflow-hidden rounded-lg border bg-card">
      {scadenze.map((s, idx) => {
        const dueDate = s.due_date ? new Date(s.due_date) : null;
        const showMonthHeader = idx === 0 || monthLabel(dueDate) !== monthLabel(scadenze[idx - 1].due_date ? new Date(scadenze[idx - 1].due_date!) : null);
        const remaining = s.amount === null ? null : s.amount - s.paid_amount;
        const daysLeft = dueDate ? differenceInDays(dueDate, new Date()) : NaN;
        const effettiRiga = effetti?.get(s.id);
        const coperta = eCoperta(effettiRiga, remaining);
        const isOverdue = !coperta && !!dueDate && isPast(dueDate) && !isToday(dueDate) && s.status !== "pagata" && s.status !== "annullata";
        const isDueToday = !!dueDate && isToday(dueDate) && s.status !== "pagata" && s.status !== "annullata";
        const isPaid = s.status === "pagata";
        const isCancelled = s.status === "annullata";
        const Apri = onRowClick ? "button" : "div";
        const refLabel = s.invoices?.invoice_number
          ? `Fatt. ${s.invoices.invoice_number}`
          : s.orders?.order_code
            ? `Ord. ${s.orders.order_code}`
            : s.suppliers?.name
              ? s.suppliers.name
              : s.marketing_contacts
                ? `${s.marketing_contacts.first_name} ${s.marketing_contacts.last_name}`
                : null;
        return (
          <Fragment key={s.id}>
            {showMonthHeader && (
              <div className={`bg-muted/60 px-3 py-1 text-[11px] font-semibold text-muted-foreground ${idx > 0 ? "border-t" : ""}`}>
                {meseMostrato(dueDate)}
              </div>
            )}
            <div
              className={`relative flex items-center gap-2.5 px-3 py-2 ${showMonthHeader ? "" : "border-t"} ${isOverdue ? "bg-destructive/5" : isDueToday ? "bg-amber-50 dark:bg-amber-950/20" : ""} ${isCancelled || isPaid ? "opacity-60" : ""}`}
            >
              {onSeleziona && <span className="relative z-10 max-sm:hidden" onClick={(e) => e.stopPropagation()}><Checkbox aria-label={tTesto("Seleziona {descrizione}", { descrizione: String(s.description ?? "") })} checked={selezionate?.has(s.id) ?? false} disabled={inCorso} onCheckedChange={() => onSeleziona(s.id)} /></span>}
              <div className="min-w-0 flex-1">
                {/* Si tocca tutta la riga, non solo le parole; i pulsanti a destra stanno sopra. */}
                <Apri className="block min-h-11 w-full text-left after:absolute after:inset-0 after:content-['']" {...(onRowClick ? { type: "button" as const, onClick: () => onRowClick(s) } : {})}>
                <span className="block truncate text-sm font-semibold leading-tight">{s.description}</span>
                <span className="mt-0.5 line-clamp-2 text-[11px] leading-tight text-muted-foreground">
                  {dueDate ? format(dueDate, "dd/MM", { locale: dateFnsCampo() }) : tTesto("Senza data")}
                  {/* Il ritardo subito dopo la data: in coda, con un nome di commessa lungo, veniva tagliato. */}
                  {isOverdue && <span className="font-medium text-destructive">{" · "}{tTesto("da {giorni} gg", { giorni: Math.abs(daysLeft) })}</span>}
                  {isDueToday && <span className="font-medium text-amber-600"> · {tTesto("oggi")}</span>}
                  {refLabel ? ` · ${refLabel}` : ""}
                  {etichettaMetodo(s.payment_method) ? ` · ${etichettaMetodo(s.payment_method)}` : ""}
                </span>
                </Apri>
                {/* div e non p: il badge dentro un paragrafo è HTML non valido (React lo segnala). */}
                {effettiRiga?.length ? <div className="mt-0.5 flex min-w-0 items-center gap-1"><BadgeEffetti effetti={effettiRiga} />{coperta && <span className="truncate text-[11px] text-sky-700 dark:text-sky-400">{tTesto("Coperta da assegno")}</span>}</div> : null}
              </div>
              {onModifica && !onRowClick && !percheScadenzaNonModificabile(s) && <Button size="icon" variant="ghost" className="size-11 shrink-0" disabled={inCorso} aria-label={tTesto("Modifica {descrizione}", { descrizione: String(s.description ?? "") })} onClick={(e) => { e.stopPropagation(); onModifica(s); }}><Pencil className="h-4 w-4" /></Button>}
              <div className="shrink-0 text-right">
                <p className={`text-[13px] font-semibold leading-tight tabular-nums ${s.direction === "entrata" ? "text-green-700" : ""}`}>
                  {conSegno(s, isPaid || isCancelled ? s.amount : remaining)}
                </p>
                {isPaid || isCancelled ? (
                  <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">{isPaid ? tTesto("Saldato") : tTesto("Annullata")}</p>
                ) : solaLettura && !scadenzaDaFonte(s) ? null : (
                  <button
                    type="button"
                    disabled={aggiornando && !(scadenzaDaFonte(s) && !pagaSulPosto?.(s))}
                    // «Apri fonte» sul telefono sta nel dettaglio che si apre toccando la riga.
                    className={`relative z-10 -mb-1.5 min-h-11 min-w-11 px-1 text-sm font-semibold leading-tight text-primary disabled:opacity-50 ${scadenzaDaFonte(s) && !pagaSulPosto?.(s) ? "max-sm:hidden" : ""}`}
                    onClick={(e) => { e.stopPropagation(); onMarkPaid(s); }}
                  >
                    {azionePagamento(s)}
                  </button>
                )}
                {onAnnullaIncasso && annullo(s) && (
                  <button
                    type="button"
                    // Sul telefono «Togli il pagamento» sta nel dettaglio che si apre toccando la riga.
                    className={`relative z-10 block min-h-11 w-full text-right text-xs font-medium leading-tight text-primary ${s.direction === "uscita" ? "max-sm:hidden" : ""}`}
                    aria-label={annullo(s)!.nome}
                    onClick={(e) => { e.stopPropagation(); onAnnullaIncasso(s); }}
                  >
                    {annullo(s)!.testo}
                  </button>
                )}
              </div>
            </div>
          </Fragment>
        );
      })}
    </div>
    {/* Desktop: una scadenza per riga, niente a capo. Controparte, documento,
        commessa e metodo hanno le loro colonne; il clic apre il dettaglio con
        pagamenti e bonifico abbinato. Fondo bianco e righe come nei Rapportini (24/12/2026):
        il ritardo lo dicono data e residuo in rosso, non il colore di tutta la riga. Se non
        ci sta, la tabella scorre di lato e la barra la mette `BarreTabelle`. */}
    <div className="relative hidden overflow-x-auto rounded-xl border bg-card md:block">
      <table className="w-full text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap [&_td]:px-3 [&_th]:px-3 [&_td]:py-1.5">
        <thead>
          <tr className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
            {onSeleziona && <th className="w-10">{onSelezionaPagina ? <Checkbox aria-label={tTesto("Seleziona le scadenze di questa pagina")} checked={tutteSelezionate ? true : selezioneParziale ? "indeterminate" : false} disabled={inCorso} onCheckedChange={v => onSelezionaPagina(v === true)} /> : <span className="sr-only">{tTesto("Selezione")}</span>}</th>}
            {mostrate.map(c => <th key={c.chiave}
              className={`py-2 font-medium ${TESTA_A_DESTRA.has(c.chiave) ? "text-right" : ""} ${c.chiave === "descrizione" ? "w-full" : ""}`}>
              {tTesto(c.etichetta)}
            </th>)}
            <th className="py-2"><span className="sr-only">{tTesto("Azioni")}</span></th>
          </tr>
        </thead>
        <RigheContiVisibili righe={scadenze} azienda={aziendaConti} disponibili={disponibili}
          abilitato={mostrate.some(c => c.chiave === "conto")}
          fonti={righe => ({
            ricevute: righe.flatMap(s => s.fattura_ricevuta_id ? [s.fattura_ricevuta_id] : []),
            emesse: righe.flatMap(s => s.invoice_id ? [s.invoice_id] : []),
            costi: righe.flatMap(s => s.cost_id ? [s.cost_id] : []),
          })}>
          {(s, idx, contiDocumenti) => {
            const dueDate = s.due_date ? new Date(s.due_date) : null;
            const showMonthHeader = idx === 0 || monthLabel(dueDate) !== monthLabel(scadenze[idx - 1].due_date ? new Date(scadenze[idx - 1].due_date!) : null);
            const remaining = s.amount === null ? null : Math.max(0, s.amount - s.paid_amount);
            const effettiRiga = effetti?.get(s.id);
            const stato = statoConEffetti(s, effettiRiga);
            const daysLeft = giorniDaOggi(s.due_date);
            const isPaid = stato.tono === "ok";
            const isCancelled = s.status === "annullata";
            const isOverdue = stato.tono === "scaduta";
            const isDueToday = !isPaid && !isCancelled && daysLeft === 0;
            const tipoInfo = TIPO_LABELS[s.tipo] || { label: s.tipo, color: "bg-muted text-muted-foreground" };
            const rowStyle = isCancelled ? "opacity-50" : isPaid ? "opacity-70" : "";
            const controparte = controparteScadenza(s);
            const documento = s.invoices?.invoice_number ? `Fatt. ${s.invoices.invoice_number}` : s.company_costs?.name ? "Costo" : null;
            const commesse = commesseScadenza(s);
            return (
              <Fragment key={s.id}>
                {showMonthHeader && (() => {
                  const t = totaliMese.get(monthLabel(dueDate));
                  return (
                    <tr className="bg-muted/30">
                      <td colSpan={mostrate.length + 1 + (onSeleziona ? 1 : 0)} className="!py-1.5 text-xs">
                        <span className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
                          <span className="font-semibold text-foreground">{meseMostrato(dueDate)}</span>
                          {t && (t.incassi === null || t.incassi > 0) && <span className="tabular-nums text-emerald-700 dark:text-emerald-400">{tTesto("↓ {incassi} da clienti", { incassi: fmtEur(t.incassi) })}</span>}
                          {t && t.pagamenti > 0 && <span className="tabular-nums text-rose-700 dark:text-rose-400">{tTesto("↑ {pagamenti} a fornitori", { pagamenti: fmtEur(t.pagamenti) })}</span>}
                          {/* «Ancora aperto» solo se non è tutto il mese: in «Aperte» ripeterebbe le stesse cifre. */}
                          {t && (t.apertoIn > 0 || t.apertoOut > 0) && (Math.abs(t.apertoIn - t.incassi) > 0.005 || Math.abs(t.apertoOut - t.pagamenti) > 0.005) && (
                            <span className="tabular-nums text-muted-foreground">{tTesto("ancora aperto: {valore}", { valore: [t.apertoIn > 0 ? tTesto("{importo} da incassare", { importo: fmtEur(t.apertoIn) }) : null, t.apertoOut > 0 ? tTesto("{importo} da pagare", { importo: fmtEur(t.apertoOut) }) : null].filter(Boolean).join(" · ") })}</span>
                          )}
                        </span>
                      </td>
                    </tr>
                  );
                })()}
              <tr
                className={`border-b hover:bg-muted/30 ${rowStyle} ${onRowClick ? "cursor-pointer" : ""}`}
                onClick={e => { if (!(e.target as HTMLElement).closest("button,a,input,[role=checkbox]")) onRowClick?.(s); }}
                >
                {onSeleziona && <td onClick={(e) => e.stopPropagation()}><Checkbox aria-label={tTesto("Seleziona {descrizione}", { descrizione: String(s.description ?? "") })} checked={selezionate?.has(s.id) ?? false} disabled={inCorso} onCheckedChange={() => onSeleziona(s.id)} /></td>}
                {(() => {
                  const celle: Record<string, React.ReactNode> = {
                    scadenza: <td key="scadenza">
                  <span className={`inline-flex items-center gap-1.5 tabular-nums ${isOverdue ? "font-semibold text-destructive" : ""}`}>
                    {isOverdue && <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
                    {dueDate ? format(dueDate, "dd/MM/yyyy", { locale: dateFnsCampo() }) : tTesto("Senza data")}
                  </span>
                  {dueDate && !isPaid && !isCancelled && (
                    <span className={`ml-1.5 text-xs tabular-nums ${isOverdue ? "text-destructive" : "text-muted-foreground"}`}
                      title={isOverdue ? tTesto("Scaduta da {giorni} giorni", { giorni: stato.giorniRitardo }) : undefined}>
                      {isOverdue ? tTesto("+{giorni} gg", { giorni: stato.giorniRitardo }) : isDueToday ? tTesto("oggi") : tTesto("fra {giorni} gg", { giorni: String(daysLeft ?? "") })}
                    </span>
                  )}
                </td>,
                    tipo: <td key="tipo">
                  <Badge variant="secondary" className={`text-xs ${tipoInfo.color}`}>
                    {s.direction === "entrata" ? <ArrowDownLeft className="mr-1 inline h-3 w-3" /> : <ArrowUpRight className="mr-1 inline h-3 w-3" />}
                    {tTesto(tipoInfo.label)}
                  </Badge>
                </td>,
                    controparte: <td key="controparte"><span className="block max-w-[220px] truncate" title={controparte ?? undefined}>{controparte ?? <span className="text-muted-foreground">—</span>}</span></td>,
                    descrizione: <td key="descrizione" className="w-full min-w-[360px] max-w-0"><span className="flex min-w-0 items-center gap-1.5">{onRowClick ? <button type="button" className="block min-w-0 truncate text-left font-medium hover:underline" title={s.description} onClick={e => { e.stopPropagation(); onRowClick(s); }}>{s.description}</button> : <span className="block min-w-0 truncate font-medium" title={s.description}>{s.description}</span>}<BadgeEffetti effetti={effettiRiga} /></span></td>,
                    conto: <td key="conto"><ContoDocumentoCella documenti={(contiDocumenti.data ?? []).filter(d => d.tipo === "emessa" ? d.id === s.invoice_id : d.id === s.fattura_ricevuta_id || (!!s.cost_id && d.costo_id === s.cost_id))} loading={contiDocumenti.isFetching} error={contiDocumenti.isError} retry={() => void contiDocumenti.refetch()} /></td>,
                    documento: <td key="documento">
                  <span className="block max-w-[300px] truncate text-xs" title={[documento === "Costo" ? `Costo · ${s.company_costs?.name}` : documento, commesse ? `Commesse ${commesse}` : null].filter(Boolean).join(" · ") || undefined}>
                    {[commesse, documento].filter(Boolean).join(" · ") || <span className="text-muted-foreground">—</span>}
                    {/* Se la fattura è stata mandata per email: busta aperta quando il
                        cliente l'ha letta. Serve a distinguere «non paga» da «non l'ha
                        nemmeno vista» (30/11/2026). */}
                    <EmailAlCliente fatturaId={s.invoice_id} />
                  </span>
                </td>,
                    metodo: <td key="metodo" className="text-xs" title={s.payment_method ?? undefined}>
                  {etichettaMetodo(s.payment_method)
                    ? <span className={gruppoMetodo(s.payment_method) === "riba" ? "rounded border border-sky-300 bg-sky-50 px-1.5 py-0.5 font-medium text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300" : ""}>{etichettaMetodo(s.payment_method)}</span>
                    : <span className="text-muted-foreground">—</span>}
                </td>,
                    importo: <td key="importo" className={`text-right tabular-nums ${s.direction === "entrata" ? "text-green-700" : ""}`}>
                  {conSegno(s, s.amount)}
                </td>,
                    residuo: <td key="residuo" className={`text-right tabular-nums ${isOverdue ? "font-semibold text-destructive" : "font-medium"}`}
                  title={s.status === "parziale" && s.amount > 0 ? `${fmtEur(s.paid_amount)} già ${s.direction === "entrata" ? "incassati" : "pagati"} (${Math.round((s.paid_amount / s.amount) * 100)}%)` : undefined}>
                  {isPaid || isCancelled ? <span className="font-normal text-muted-foreground">—</span> : <>
                    {fmtEur(remaining)}
                  </>}
                </td>,
                    stato: <td key="stato"><Badge variant="outline" className={`px-1.5 text-[11px] ${CLASSE_TONO[stato.tono]}`}>{tTesto(stato.label)}</Badge></td>,
                  };
                  return mostrate.map(c => celle[c.chiave] ?? null);
                })()}
                <td onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-end gap-1">
                    {onModifica && !percheScadenzaNonModificabile(s) && <>
                      <Button variant="ghost" size="icon" className="h-8 w-8" disabled={inCorso} aria-label={tTesto("Modifica {descrizione}", { descrizione: String(s.description ?? "") })} title={tTesto("Modifica scadenza")} onClick={() => onModifica(s)}><Pencil className="h-3.5 w-3.5" /></Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8" disabled={inCorso} aria-label={tTesto("Annulla scadenza {descrizione}", { descrizione: String(s.description ?? "") })} title={tTesto("Annulla scadenza")} onClick={() => onCancel(s.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                    </>}
                    {onNota && !scadenzaDaFonte(s) && (
                      <NotaRiga
                        nota={s.notes}
                        solaLettura={solaLettura}
                        titolo={`${dueDate ? format(dueDate, "dd/MM/yyyy", { locale: dateFnsCampo() }) : tTesto("Senza data")} · ${s.description}`}
                        onSalva={(nota) => onNota(s, nota)}
                      />
                    )}
                    {!isPaid && !isCancelled && !(solaLettura && !scadenzaDaFonte(s)) && (
                      <Button variant="ghost" size="sm" className="h-7 px-1.5 text-xs" disabled={aggiornando && !(scadenzaDaFonte(s) && !pagaSulPosto?.(s))} onClick={() => onMarkPaid(s)}>
                        <CreditCard className="mr-1 h-3.5 w-3.5" />{azionePagamento(s)}
                      </Button>
                    )}
                    {onAnnullaIncasso && annullo(s) && (
                      <Button variant="ghost" size="icon" className="h-7 w-7" title={annullo(s)!.testo}
                        aria-label={annullo(s)!.nome} onClick={() => onAnnullaIncasso(s)}>
                        <Undo2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
              </Fragment>
            );
          }}
        </RigheContiVisibili>
      </table>
    </div>
    </>
  );
}
