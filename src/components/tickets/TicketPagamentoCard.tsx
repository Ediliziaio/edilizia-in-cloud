/**
 * Pagamento dell'assistenza: se l'intervento si fa pagare, quanto, e se è stato
 * incassato. Prima queste informazioni vivevano solo nelle note interne, quindi
 * non erano né filtrabili né sommabili.
 */
import { useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Euro, Check, Loader2, CalendarClock, Receipt, FileText } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TICKET_MOTIVI_GRATUITO } from "@/types/tickets";
import { CreaFatturaAssistenzaDialog } from "@/components/tickets/CreaFatturaAssistenzaDialog";
import { FatturaClienteIntervento } from "@/components/tickets/FatturaClienteIntervento";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const METODI = ["Bonifico", "Contanti", "Carta", "Assegno", "Altro"];
type FiltroPagamento = {
  eq: (campo: string, valore: string | number | boolean) => FiltroPagamento;
  is: (campo: string, valore: null) => FiltroPagamento;
  select: (campi: string) => { maybeSingle: () => PromiseLike<{ data: { id: string } | null; error: Error | null }> };
};

export interface TicketPagamento {
  customer_id?: string | null;
  order_id?: string | null;
  subject?: string | null;
  scadenza_id?: string | null;
  a_pagamento?: boolean | null;
  motivo_gratuito?: string | null;
  importo_preventivato?: number | null;
  importo_finale?: number | null;
  pagato?: boolean | null;
  data_pagamento?: string | null;
  metodo_pagamento?: string | null;
  note_pagamento?: string | null;
  /** Fattura già creata da questo intervento. */
  documento_fiscale_id?: string | null;
  customer?: { first_name?: string | null; last_name?: string | null } | null;
}

export function TicketPagamentoCard({ ticketId, ticket, companyId, canEdit = true, canViewBilling = false }: { ticketId: string; ticket: TicketPagamento; companyId: string; canEdit?: boolean; canViewBilling?: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const campiId = useId();
  // La bozza del modulo conserva la versione da cui è stata aperta, anche
  // se un aggiornamento in background riceve dati più recenti.
  const versione = useRef({
    a_pagamento: ticket.a_pagamento ?? null, motivo_gratuito: ticket.motivo_gratuito ?? null,
    importo_preventivato: ticket.importo_preventivato ?? null, importo_finale: ticket.importo_finale ?? null,
    metodo_pagamento: ticket.metodo_pagamento ?? null, note_pagamento: ticket.note_pagamento ?? null,
    pagato: ticket.pagato ?? null, scadenza_id: ticket.scadenza_id ?? null,
    documento_fiscale_id: ticket.documento_fiscale_id ?? null,
  });
  const [aPagamento, setAPagamento] = useState(!!ticket.a_pagamento);
  const [motivo, setMotivo] = useState(ticket.motivo_gratuito ?? "garanzia");
  const [preventivato, setPreventivato] = useState(ticket.importo_preventivato?.toString() ?? "");
  const [finale, setFinale] = useState(ticket.importo_finale?.toString() ?? "");
  const [metodo, setMetodo] = useState(ticket.metodo_pagamento ?? "");
  const [note, setNote] = useState(ticket.note_pagamento ?? "");
  const [fatturaOpen, setFatturaOpen] = useState(false);
  const [fatturaCreata, setFatturaDaCollegare] = useState<string | null>(null);
  const fatturaDaCollegare = fatturaCreata === ticket.documento_fiscale_id ? null : fatturaCreata;
  const [collegamentoInCorso, setCollegamentoInCorso] = useState(false);
  const [collegamentoCompletato, setCollegamentoCompletato] = useState(false);
  const [collegatoLocalmente, setCollegatoLocalmente] = useState(false);
  const pagato = !!ticket.pagato;
  const corrispettivoBloccato = pagato || !!ticket.scadenza_id || !!ticket.documento_fiscale_id || !!fatturaDaCollegare || collegatoLocalmente;
  const importoScelto = Number(finale || preventivato || 0);
  const campiValidi = [preventivato, finale].every((valore) => valore === "" || (Number.isFinite(Number(valore)) && Number(valore) >= 0));
  const importoValido = campiValidi && Number.isFinite(importoScelto) && importoScelto > 0;
  const importoSalvato = Number(ticket.importo_finale ?? ticket.importo_preventivato ?? 0);
  const scadenzaPronta = ticket.a_pagamento === true && importoValido && Math.abs(importoScelto - importoSalvato) < 0.005;
  const incassoPronto = scadenzaPronta && aPagamento && (preventivato ? Number(preventivato) : null) === (ticket.importo_preventivato ?? null) && (finale ? Number(finale) : null) === (ticket.importo_finale ?? null) && (metodo || null) === (ticket.metodo_pagamento ?? null) && (note.trim() || null) === (ticket.note_pagamento ?? null);
  const clienteNome = [ticket.customer?.first_name, ticket.customer?.last_name].filter(Boolean).join(" ").trim();
  const aggiornaAssistenza = () => {
    qc.invalidateQueries({ queryKey: ["ticket", ticketId] });
    qc.invalidateQueries({ queryKey: queryKeys.adminTicket.detail(ticketId) });
    qc.invalidateQueries({ queryKey: queryKeys.companyTickets.all });
    qc.invalidateQueries({ queryKey: ["interventi-impianto"] });
  };

  /** Dopo aver creato la fattura, la lega al ticket: la scheda mostra "Fattura creata". */
  const collegaFattura = async (documentoId: string) => {
    setFatturaDaCollegare(documentoId);
    const { data, error } = await supabase
      .from("tickets")
      .update({ documento_fiscale_id: documentoId } as never)
      .eq("id", ticketId).eq("company_id", companyId).is("documento_fiscale_id", null)
      .select("id").maybeSingle();
    if (error) throw error;
    if (!data) {
      const { data: attuale, error: erroreLettura } = await supabase.from("tickets").select("documento_fiscale_id").eq("id", ticketId).eq("company_id", companyId).maybeSingle();
      if (erroreLettura) throw erroreLettura;
      if (!attuale || attuale.documento_fiscale_id !== documentoId) throw new Error("Intervento non accessibile o già collegato a un'altra fattura.");
    }
    versione.current.documento_fiscale_id = documentoId;
    setCollegatoLocalmente(true);
    setCollegamentoCompletato(true);
    aggiornaAssistenza();
    qc.invalidateQueries({ queryKey: ["tickets"] });
  };

  const salva = useMutation({
    mutationFn: async (extra: Record<string, unknown> = {}) => {
      if (aPagamento && !campiValidi) throw new Error(t("Inserisci importi validi e non negativi."));
      const valori = {
        a_pagamento: aPagamento,
        motivo_gratuito: aPagamento ? null : motivo,
        importo_preventivato: aPagamento && preventivato ? Number(preventivato) : null,
        importo_finale: aPagamento && finale ? Number(finale) : null,
        metodo_pagamento: aPagamento ? (metodo || null) : null,
        note_pagamento: note.trim() || null,
        ...extra,
      };
      let richiesta = supabase
        .from("tickets")
        .update(valori as never)
        .eq("id", ticketId).eq("company_id", companyId) as unknown as FiltroPagamento;
      for (const [campo, valore] of Object.entries(versione.current)) {
        richiesta = valore === null ? richiesta.is(campo, null) : richiesta.eq(campo, valore);
      }
      const { data, error } = await richiesta.select("id").maybeSingle();
      if (error) throw error;
      if (!data) {
        aggiornaAssistenza();
        throw new Error(t("I dati del pagamento potrebbero essere cambiati. Riapri l'intervento e verifica prima di salvare."));
      }
      versione.current = { ...versione.current, ...valori };
    },
    onSuccess: () => {
      aggiornaAssistenza();
      qc.invalidateQueries({ queryKey: ["tickets"] });
      toast.success(t("Pagamento aggiornato"));
    },
    onError: (e: Error) => toast.error(e.message || t("Non sono riuscito a salvare il pagamento")),
  });

  /**
   * Porta l'importo nello scadenzario come incasso atteso. Senza questo passo
   * il "da incassare" resta un'annotazione sul ticket: non entra nei conti
   * dell'azienda e nessuno lo insegue.
   */
  const mandaAScadenzario = useMutation({
    mutationFn: async () => {
      const importo = Number(finale || preventivato || 0);
      if (!Number.isFinite(importo) || importo <= 0) throw new Error(t("Indica prima un importo positivo per l'intervento"));
      if (!scadenzaPronta) throw new Error(t("Salva prima le condizioni e l'importo dell'intervento."));
      const { data, error } = await (supabase.rpc as unknown as (nome: string, args: { p_ticket: string; p_importo: number }) => Promise<{ data: string; error: Error | null }>)("assistenza_crea_scadenza", { p_ticket: ticketId, p_importo: importo });
      if (error) throw error;
      versione.current.scadenza_id = data;
      setCollegatoLocalmente(true);
    },
    onSuccess: () => {
      aggiornaAssistenza();
      qc.invalidateQueries({ queryKey: ["scadenze"] });
      toast.success(t("Incasso messo a scadenzario (30 giorni)"));
    },
    onError: (e: Error) => toast.error(e.message || t("Non sono riuscito a creare la scadenza")),
  });

  const incassa = useMutation({
    mutationFn: async () => {
      if (!incassoPronto) throw new Error(t("Salva prima le condizioni e l'importo dell'intervento."));
      const { error } = await (supabase.rpc as unknown as (nome: string, args: { p_ticket: string; p_importo: number }) => Promise<{ error: Error | null }>)("assistenza_segna_incassato", { p_ticket: ticketId, p_importo: importoScelto });
      if (error) throw error;
      versione.current.pagato = true;
      versione.current.importo_finale ??= importoScelto;
      setCollegatoLocalmente(true);
      setFinale(valore => valore || String(importoScelto));
    },
    onSuccess: () => { aggiornaAssistenza(); qc.invalidateQueries({ queryKey: ["tickets"] }); toast.success(t("Intervento segnato come incassato")); },
    onError: (e: Error) => toast.error(e.message || t("Non sono riuscito ad aggiornare l'intervento")),
  });

  return (
    <Card>
      <CardContent className="p-4">
        <fieldset disabled={!canEdit} className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Euro className="h-4 w-4 text-muted-foreground" />
            <h3 className="text-sm font-semibold">{t("Fattura e incasso dell'intervento")}</h3>
          </div>
          {ticket.a_pagamento && (
            ticket.documento_fiscale_id
              ? <Badge className="bg-blue-100 text-blue-700">{t("Fattura collegata")}</Badge>
              : ticket.scadenza_id
                ? <Badge className="bg-blue-100 text-blue-700">{t("Scadenza collegata")}</Badge>
              : pagato
              ? <Badge className="bg-green-100 text-green-700">{t("Incassato")}</Badge>
              : <Badge className="bg-allerta-100 text-allerta-700">{t("Da incassare")}</Badge>
          )}
        </div>

        <div className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
          <div><p className="text-xs text-muted-foreground">{t("Corrispettivo salvato")}</p><p className="mt-1 text-sm font-semibold">{ticket.a_pagamento === false ? t("Non a pagamento") : ticket.importo_finale != null || ticket.importo_preventivato != null ? Number(ticket.importo_finale ?? ticket.importo_preventivato).toLocaleString(intlCampo(), { style: "currency", currency: "EUR" }) : t("Da definire")}</p></div>
          <div><p className="text-xs text-muted-foreground">{t("Fattura cliente")}</p><p className="mt-1 text-sm font-semibold">{ticket.documento_fiscale_id ? t("Documento collegato") : t("Nessuna fattura collegata")}</p></div>
          <div><p className="text-xs text-muted-foreground">{t("Stato sull'intervento")}</p><p className="mt-1 text-sm font-semibold">{ticket.pagato ? t("Segnato come incassato") : ticket.a_pagamento === true ? t("Non segnato come incassato") : ticket.a_pagamento === false ? t("Non previsto") : t("Da definire")}</p></div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={`${campiId}-pagamento`} className="text-xs text-muted-foreground">{t("Intervento a pagamento")}</Label>
          <Switch id={`${campiId}-pagamento`} checked={aPagamento} onCheckedChange={setAPagamento} disabled={corrispettivoBloccato} />
        </div>

        {!aPagamento ? (
          <div className="space-y-1.5">
            <Label className="text-xs">{t("Perché non si paga")}</Label>
            <Select value={motivo} onValueChange={setMotivo}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {TICKET_MOTIVI_GRATUITO.map(m => (
                  <SelectItem key={m.value} value={m.value}>{t(m.label)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor={`${campiId}-preventivato`} className="text-xs">{t("Preventivato (€)")}</Label>
                <Input id={`${campiId}-preventivato`} type="number" min="0" step="0.01" inputMode="decimal" className="h-9"
                       value={preventivato} onChange={e => setPreventivato(e.target.value)} disabled={corrispettivoBloccato} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${campiId}-finale`} className="text-xs">{t("Finale (€)")}</Label>
                <Input id={`${campiId}-finale`} type="number" min="0" step="0.01" inputMode="decimal" className="h-9"
                       value={finale} onChange={e => setFinale(e.target.value)} disabled={corrispettivoBloccato} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("Metodo")}</Label>
              <Select value={metodo} onValueChange={setMetodo}>
                <SelectTrigger className="h-9"><SelectValue placeholder={t("Da definire")} /></SelectTrigger>
                <SelectContent>
                  {METODI.map(m => <SelectItem key={m} value={m}>{t(m)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {pagato && ticket.data_pagamento && (
              <p className="text-xs text-muted-foreground">
                {t("Incassato il {data}", { data: new Date(ticket.data_pagamento).toLocaleDateString(intlCampo()) })}
                {ticket.metodo_pagamento ? ` · ${ticket.metodo_pagamento}` : ""}
              </p>
            )}
          </>
        )}

        {corrispettivoBloccato && <p className="text-xs text-muted-foreground">{t("Corrispettivo collegato a fattura, scadenza o incasso: riconcilia il documento prima di modificarlo.")}</p>}

        <div className="space-y-1.5">
          <Label htmlFor={`${campiId}-note`} className="text-xs">{t("Note")}</Label>
          <Input id={`${campiId}-note`} className="h-9" value={note} onChange={e => setNote(e.target.value)}
                 placeholder={t("Es. da fatturare a fine mese")} />
        </div>

        <div className="flex gap-2">
          <Button size="sm" variant="outline" className="flex-1"
                  onClick={() => salva.mutate({})} disabled={salva.isPending}>
            {salva.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : t("Salva")}
          </Button>
          {aPagamento && !pagato && (
            <Button size="sm" className="flex-1" onClick={() => incassa.mutate()} disabled={salva.isPending || incassa.isPending || !incassoPronto || !!ticket.scadenza_id || !!ticket.documento_fiscale_id || !!fatturaDaCollegare}>
              <Check className="mr-1 h-4 w-4" /> {t("Segna incassato")}
            </Button>
          )}
        </div>
        {aPagamento && <p className="text-xs text-muted-foreground">{ticket.documento_fiscale_id || ticket.scadenza_id ? t("Per evitare doppioni, registra l'incasso sulla fattura o sulla scadenza collegata.") : t("Segna incassato aggiorna lo stato dell'intervento. Il movimento bancario e la fattura si gestiscono separatamente.")}</p>}
        {aPagamento && !pagato && !ticket.documento_fiscale_id && !ticket.scadenza_id && importoValido && !incassoPronto && <p className="text-xs text-muted-foreground">{t("Salva le modifiche prima di segnare l'intervento come incassato.")}</p>}

        {aPagamento && !pagato && (
          ticket.scadenza_id ? (
            <p className="text-center text-[11px] text-muted-foreground">
              {t("Incasso già a scadenzario.")}
            </p>
          ) : (
            <Button size="sm" variant="ghost" className="w-full text-xs"
                    onClick={() => mandaAScadenzario.mutate()} disabled={mandaAScadenzario.isPending || !scadenzaPronta || !!ticket.documento_fiscale_id || !!fatturaDaCollegare}>
              {mandaAScadenzario.isPending
                ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                : <CalendarClock className="mr-1 h-3.5 w-3.5" />}
              {t("Metti a scadenzario (30 gg)")}
            </Button>
          )
        )}
        {aPagamento && !ticket.scadenza_id && ticket.documento_fiscale_id && <p className="text-xs text-muted-foreground">{t("Per evitare duplicati, gestisci le scadenze dalla fattura collegata.")}</p>}
        {aPagamento && ticket.scadenza_id && !ticket.documento_fiscale_id && <p className="text-xs text-muted-foreground">{t("È già presente una scadenza manuale. Verificala nello scadenzario prima di creare una fattura.")}</p>}
        {aPagamento && !ticket.scadenza_id && !ticket.documento_fiscale_id && importoValido && !scadenzaPronta && <p className="text-xs text-muted-foreground">{t("Salva le condizioni e l'importo prima di creare la scadenza.")}</p>}

        {/* Fattura: crea il documento fiscale dall'intervento, o riapri quello
            già creato. Come nelle commesse, ma con una riga sola. */}
        {aPagamento && (
          ticket.documento_fiscale_id ? (
            <Button asChild size="sm" variant="outline" className="w-full text-xs">
              <Link to={`/azienda/documenti/${ticket.documento_fiscale_id}`}>
                <FileText className="mr-1.5 h-3.5 w-3.5" /> {t("Apri la fattura")}
              </Link>
            </Button>
          ) : fatturaDaCollegare ? (
            <div className="space-y-2 rounded-lg border border-allerta-300 bg-allerta-50 p-3 text-sm" role="alert">
              <p>{collegamentoCompletato ? t("Fattura collegata. Aggiornamento della scheda in corso.") : t("La fattura è stata creata, ma non è ancora collegata all'intervento. Non crearne un'altra.")}</p>
              <div className="flex flex-wrap gap-2"><Button asChild size="sm" variant="outline"><Link to={`/azienda/documenti/${fatturaDaCollegare}`}>{t("Apri fattura creata")}</Link></Button>{!collegamentoCompletato && <Button size="sm" variant="outline" disabled={collegamentoInCorso} onClick={async () => { setCollegamentoInCorso(true); try { await collegaFattura(fatturaDaCollegare); toast.success(t("Fattura collegata")); } catch { toast.error(t("Collegamento non riuscito. Riprova o apri la fattura creata.")); } finally { setCollegamentoInCorso(false); } }}>{t("Riprova collegamento")}</Button>}</div>
            </div>
          ) : (
            <Button size="sm" variant="outline" className="w-full text-xs"
                    onClick={() => setFatturaOpen(true)}
                    disabled={!scadenzaPronta || !!ticket.scadenza_id || pagato}>
              <Receipt className="mr-1.5 h-3.5 w-3.5" /> {t("Crea fattura")}
            </Button>
          )
        )}
        {aPagamento && !importoValido && <p className="text-xs text-muted-foreground">{t("Indica un importo positivo per creare la fattura o registrare l'incasso.")}</p>}
      </fieldset>
      {canViewBilling && ticket.documento_fiscale_id && <div className="mt-4"><FatturaClienteIntervento companyId={companyId} documentoId={ticket.documento_fiscale_id} /></div>}
      </CardContent>

      <CreaFatturaAssistenzaDialog
        open={fatturaOpen}
        onOpenChange={setFatturaOpen}
        ticketId={ticketId}
        customerId={ticket.customer_id ?? null}
        customerName={clienteNome || "Cliente"}
        defaultDescrizione={ticket.subject ? `Assistenza — ${ticket.subject}` : "Intervento di assistenza"}
        defaultImporto={Number(finale || preventivato || 0)}
        orderId={ticket.order_id ?? null}
        defaultNota={ticket.subject ? `Rif. assistenza — ${ticket.subject}` : "Rif. assistenza"}
        onCreated={collegaFattura}
      />
    </Card>
  );
}
