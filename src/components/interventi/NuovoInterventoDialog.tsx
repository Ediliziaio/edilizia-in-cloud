import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyCustomers } from "@/hooks/useCompanyCustomers";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { AvvisoCommessaInAssistenza } from "@/components/tickets/AvvisoCommessaInAssistenza";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Loader2, Wrench, Tag } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { useTipiImpianto, useTipiIntervento } from "@/lib/manutenzione/tipiManutenzione";
import { usePrezzoIntervento } from "@/lib/manutenzione/prezzoIntervento";
import { useCopertura } from "@/hooks/useContrattoManutenzione";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Pre-selected customer id (es. from ImpiantoDetail) */
  defaultCustomerId?: string;
  /**
   * Nome del cliente pre-selezionato. Se il cliente non è nell'elenco del
   * selettore (elenco non ancora caricato, o l'impianto è intestato a un
   * profilo che non è tra i clienti) il campo restava vuoto e bloccato.
   */
  defaultCustomerLabel?: string;
  /** Pre-selected impianto id (es. from ImpiantoDetail) */
  defaultImpiantoId?: string;
  /** Called after successful creation (for cache invalidation) */
  onSuccess?: () => void;
  /** If true, do NOT navigate to the new intervento after creation */
  noNavigate?: boolean;
}

interface ImpiantoOption {
  id: string;
  tipo_impianto: string | null;
  marca: string | null;
  modello: string | null;
}

export function NuovoInterventoDialog({
  open,
  onClose,
  defaultCustomerId,
  defaultCustomerLabel,
  defaultImpiantoId,
  onSuccess,
  noNavigate,
}: Props) {
  const tr = useT();
  const { effectiveCompany, user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [customerId, setCustomerId] = useState(defaultCustomerId ?? "");
  const [orderId, setOrderId] = useState("");
  const [subject, setSubject] = useState("");
  const [tipo, setTipo] = useState<"intervento" | "emergenza">("intervento");
  const [priority, setPriority] = useState<"bassa" | "normale" | "alta" | "urgente">("normale");
  const [tecnicoId, setTecnicoId] = useState("");
  const [indirizzo, setIndirizzo] = useState("");
  const [dataOra, setDataOra] = useState("");
  const [durataOre, setDurataOre] = useState("");
  const [impiantoId, setImpiantoId] = useState(defaultImpiantoId ?? "");
  const [note, setNote] = useState("");
  // Il contratto propone, chi apre l'intervento decide: null = vale la proposta.
  const [compresoScelto, setCompresoScelto] = useState<boolean | null>(null);
  const { data: copertura } = useCopertura(impiantoId && impiantoId !== "none" ? impiantoId : null, open, dataOra.slice(0, 10) || null);
  const compreso = compresoScelto ?? copertura?.compreso ?? false;
  // #56 — Collegamento opzionale al listino di manutenzione: tipi a catalogo
  // (popolano tickets.tipo_impianto_id/tipo_intervento_id) + prezzo calcolato.
  const [tipoImpiantoListinoId, setTipoImpiantoListinoId] = useState("");
  const [tipoInterventoListinoId, setTipoInterventoListinoId] = useState("");

  const { data: clienti = [] } = useCompanyCustomers(effectiveCompany?.id, open);

  // ── Ordini del cliente selezionato ───────────────────────────────────────────
  const { data: ordini = [] } = useQuery({
    queryKey: ["ordini-cliente-dialog", customerId],
    queryFn: async () => {
      const { data } = await supabase
        .from("orders")
        .select("id, order_code, description")
        .eq("customer_id", customerId)
        .eq("company_id", effectiveCompany?.id ?? "")
        .order("created_at", { ascending: false })
        .limit(50);
      return data ?? [];
    },
    enabled: !!customerId && !!effectiveCompany?.id,
  });

  const { data: tecnici = [] } = useCompanyStaffUsers(open ? effectiveCompany?.id : null, "all");

  // ── #56 Listino manutenzione: cataloghi tipi + prezzo (RPC get_prezzo_intervento)
  //     Se l'azienda non ha configurato tipi a listino, tipiImpianto è vuoto e
  //     l'intera sezione "Tariffa" resta nascosta (integrazione opt-in).
  const { data: tipiImpianto = [] } = useTipiImpianto(open ? effectiveCompany?.id : null);
  const { data: tipiIntervento = [] } = useTipiIntervento(open ? effectiveCompany?.id : null);
  const { data: prezzoListino, isFetching: prezzoLoading } = usePrezzoIntervento({
    companyId: effectiveCompany?.id,
    tipoImpiantoId: tipoImpiantoListinoId || null,
    tipoInterventoId: tipoInterventoListinoId || null,
    clienteId: customerId || null,
  });

  // ── Impianti del cliente selezionato ─────────────────────────────────────────
  const { data: impianti = [] } = useQuery<ImpiantoOption[]>({
    queryKey: ["impianti-cliente-dialog", customerId],
    queryFn: async () => {
      const { data } = await supabase
        .from("impianti_cliente")
        .select("id, tipo_impianto, marca, modello")
        .eq("customer_id", customerId)
        .order("tipo_impianto");
      return (data ?? []) as ImpiantoOption[];
    },
    enabled: !!customerId,
  });

  // ── Mutation ─────────────────────────────────────────────────────────────────
  const mutation = useMutation({
    mutationFn: async () => {
      if (!customerId) throw new Error("Seleziona un cliente");
      if (!subject.trim()) throw new Error("L'oggetto è obbligatorio");
      if (!effectiveCompany?.id) throw new Error("Azienda non disponibile");
      if (note.trim() && !user?.id) throw new Error("Utente non autenticato");

      const { data: ticket, error } = await supabase
        .from("tickets")
        .insert({
          company_id: effectiveCompany.id,
          customer_id: customerId,
          order_id: (orderId && orderId !== "none") ? orderId : null,
          subject: subject.trim(),
          tipo,
          priority,
          status: "aperto",
          assigned_to: (tecnicoId && tecnicoId !== "none") ? tecnicoId : null,
          indirizzo_intervento: indirizzo.trim() || null,
          data_intervento_prevista: dataOra ? new Date(dataOra).toISOString() : null,
          durata_ore: durataOre ? parseFloat(durataOre) : null,
          impianto_id: (impiantoId && impiantoId !== "none") ? impiantoId : null,
          // #56 — chiavi listino: abilitano il pricing da get_prezzo_intervento.
          tipo_impianto_id: tipoImpiantoListinoId || null,
          tipo_intervento_id: tipoInterventoListinoId || null,
          ...(copertura && { a_pagamento: !compreso, motivo_gratuito: compreso ? "contratto_manutenzione" : null }),
        })
        .select("id")
        .single();

      if (error) throw error;

      if (note.trim()) {
        // Nota opzionale: non bloccante (il ticket è già creato)
        const { error: msgErr } = await supabase.from("ticket_messages").insert({
          ticket_id: ticket.id,
          sender_id: user!.id,
          message: note.trim(),
        });
        if (msgErr) console.error("Nota intervento non salvata:", msgErr);
      }

      return ticket.id;
    },
    onSuccess: (ticketId) => {
      void queryClient.invalidateQueries({ queryKey: ["programmazione", "uscite"] });
      toast.success(tr("Intervento creato con successo"));
      onSuccess?.();
      handleClose();
      if (!noNavigate) {
        navigate(`/azienda/assistenza/${ticketId}`);
      }
    },
    onError: (err: Error) => toast.error(err.message || tr("Errore nella creazione dell'intervento")),
  });

  const handleClose = () => {
    setCustomerId(defaultCustomerId ?? "");
    setOrderId("");
    setSubject("");
    setTipo("intervento");
    setPriority("normale");
    setTecnicoId("");
    setIndirizzo("");
    setDataOra("");
    setDurataOre("");
    setImpiantoId(defaultImpiantoId ?? "");
    setNote("");
    setCompresoScelto(null);
    setTipoImpiantoListinoId("");
    setTipoInterventoListinoId("");
    onClose();
  };

  const canSubmit = !!customerId && !!subject.trim();

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wrench className="h-5 w-5 text-orange-500 max-sm:hidden" />
            {tr("Nuovo Intervento")}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 max-sm:space-y-3">
          {/* Cliente */}
          <div className="space-y-1.5">
            <Label>{tr("Cliente *")}</Label>
            <Select
              value={customerId}
              onValueChange={(v) => { setCustomerId(v); setOrderId(""); setImpiantoId(defaultImpiantoId ?? ""); }}
              disabled={!!defaultCustomerId}
            >
              <SelectTrigger>
                <SelectValue placeholder={tr("Seleziona cliente...")} />
              </SelectTrigger>
              <SelectContent>
                {defaultCustomerId && !clienti.some((c) => c.id === defaultCustomerId) && (
                  <SelectItem value={defaultCustomerId}>{defaultCustomerLabel || tr("Cliente dell'impianto")}</SelectItem>
                )}
                {clienti.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {[c.first_name, c.last_name].filter(Boolean).join(" ")}
                    {c.email ? ` — ${c.email}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Oggetto */}
          <div className="space-y-1.5">
            <Label>{tr("Oggetto *")}</Label>
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={tr("Descrivi brevemente l'intervento...")}
              disabled={mutation.isPending}
            />
          </div>

          {/* Tipo + Priorità */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>{tr("Tipo")}</Label>
              <Select value={tipo} onValueChange={(v) => setTipo(v as "intervento" | "emergenza")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="intervento">{tr("Intervento tecnico")}</SelectItem>
                  <SelectItem value="emergenza">{tr("Emergenza")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{tr("Priorità")}</Label>
              <Select value={priority} onValueChange={value => { if (value === "bassa" || value === "normale" || value === "alta" || value === "urgente") setPriority(value); }}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bassa">{tr("Bassa")}</SelectItem>
                  <SelectItem value="normale">{tr("Normale")}</SelectItem>
                  <SelectItem value="alta">{tr("Alta")}</SelectItem>
                  <SelectItem value="urgente">{tr("Urgente")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Tecnico */}
          <div className="space-y-1.5">
            <Label>{tr("Tecnico assegnato")}</Label>
            <Select value={tecnicoId || "none"} onValueChange={(v) => setTecnicoId(v === "none" ? "" : v)}>
              <SelectTrigger>
                <SelectValue placeholder={tr("Seleziona tecnico...")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{tr("Nessuno")}</SelectItem>
                {tecnici.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {[t.first_name, t.last_name].filter(Boolean).join(" ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Indirizzo */}
          <div className="space-y-1.5">
            <Label htmlFor="nuovo-intervento-indirizzo">{tr("Indirizzo intervento")}</Label>
            <CampoIndirizzo
              id="nuovo-intervento-indirizzo"
              value={indirizzo}
              onChange={setIndirizzo}
              placeholder={tr("Via, città...")}
              disabled={mutation.isPending}
            />
          </div>

          {/* Data + Durata. Mobile: la durata stimata la mette chi pianifica al computer. */}
          <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
            <div className="space-y-1.5">
              <Label>{tr("Data e ora prevista")}</Label>
              <Input
                type="datetime-local"
                value={dataOra}
                onChange={(e) => setDataOra(e.target.value)}
                disabled={mutation.isPending}
              />
            </div>
            <div className="space-y-1.5 max-sm:hidden">
              <Label>{tr("Durata stimata (ore)")}</Label>
              <Input
                type="number"
                min="0.5"
                step="0.5"
                value={durataOre}
                onChange={(e) => setDurataOre(e.target.value)}
                placeholder={tr("Es. 2")}
                disabled={mutation.isPending}
              />
            </div>
          </div>

          {/* Impianto */}
          {customerId && (impianti.length > 0 || defaultImpiantoId) && (
            // Mobile: se si parte dall'impianto, è già il contesto della pagina.
            <div className={`space-y-1.5 ${defaultImpiantoId ? "max-sm:hidden" : ""}`}>
              <Label>{tr("Impianto collegato")}</Label>
              <Select
                value={impiantoId || "none"}
                onValueChange={(v) => setImpiantoId(v === "none" ? "" : v)}
                disabled={!!defaultImpiantoId}
              >
                <SelectTrigger>
                  <SelectValue placeholder={tr("Seleziona impianto...")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{tr("Nessun impianto")}</SelectItem>
                  {impianti.map((im) => (
                    <SelectItem key={im.id} value={im.id}>
                      {im.tipo_impianto?.replace("_", " ")}
                      {im.marca ? ` — ${im.marca}` : ""}
                      {im.modello ? ` ${im.modello}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {copertura && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-border" checked={compreso} onChange={(e) => setCompresoScelto(e.target.checked)} />
              <span>
                {tr("Compreso nel contratto «{nome}»", { nome: copertura.nome })}
                <span className="block text-xs text-muted-foreground">
                  {[copertura.comprese !== null && tr("Visite comprese: {usate} usate su {comprese}", { usate: copertura.usate, comprese: copertura.comprese }), !compreso && tr("Sarà a pagamento")].filter(Boolean).join(" · ")}
                </span>
              </span>
            </label>
          )}

          {/* #56 — Tariffa di manutenzione (opzionale): collega tipo impianto +
              tipo intervento del listino → prezzo da get_prezzo_intervento.
              Visibile solo se l'azienda ha configurato tipi a listino. */}
          {tipiImpianto.length > 0 && (
            <div className="space-y-3 rounded-lg border bg-muted/20 p-3 max-sm:hidden">
              <div className="flex items-center gap-2">
                <Tag className="h-4 w-4 text-teal-600" />
                <Label className="font-medium">{tr("Tariffa di manutenzione (opzionale)")}</Label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">{tr("Tipo impianto (listino)")}</Label>
                  <Select value={tipoImpiantoListinoId || "none"} onValueChange={(v) => setTipoImpiantoListinoId(v === "none" ? "" : v)}>
                    <SelectTrigger><SelectValue placeholder={tr("Seleziona...")} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">—</SelectItem>
                      {tipiImpianto.map((t) => <SelectItem key={t.id} value={t.id}>{t.nome}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">{tr("Tipo intervento (listino)")}</Label>
                  <Select value={tipoInterventoListinoId || "none"} onValueChange={(v) => setTipoInterventoListinoId(v === "none" ? "" : v)}>
                    <SelectTrigger><SelectValue placeholder={tr("Seleziona...")} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">—</SelectItem>
                      {tipiIntervento.map((t) => <SelectItem key={t.id} value={t.id}>{t.nome}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {tipoImpiantoListinoId && tipoInterventoListinoId && (
                <div className="text-sm">
                  {prezzoLoading ? (
                    <span className="flex items-center gap-2 text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> {tr("Calcolo prezzo da listino…")}
                    </span>
                  ) : prezzoListino ? (
                    <div className="flex items-center justify-between rounded-md border bg-background px-3 py-2">
                      <div className="flex flex-col">
                        <span className="font-medium">
                          {prezzoListino.prezzo.toLocaleString(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" })}
                          {prezzoListino.unita ? <span className="font-normal text-muted-foreground"> / {prezzoListino.unita}</span> : null}
                        </span>
                        {prezzoListino.iva != null && (
                          <span className="text-xs text-muted-foreground">IVA {prezzoListino.iva}%</span>
                        )}
                      </div>
                      {prezzoListino.da_override && (
                        <Badge variant="secondary" className="shrink-0">{tr("Prezzo personalizzato cliente")}</Badge>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {tr("Nessuna tariffa a listino per questa combinazione.")}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Ordine */}
          {customerId && ordini.length > 0 && (
            <div className="space-y-1.5 max-sm:hidden">
              <Label>{tr("Ordine collegato (opzionale)")}</Label>
              <Select value={orderId || "none"} onValueChange={(v) => setOrderId(v === "none" ? "" : v)}>
                <SelectTrigger>
                  <SelectValue placeholder={tr("Nessun ordine")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{tr("Nessun ordine")}</SelectItem>
                  {ordini.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.order_code ? `${o.order_code} — ` : ""}
                      {o.description?.substring(0, 60)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {customerId && <AvvisoCommessaInAssistenza companyId={effectiveCompany?.id} orderId={orderId} />}

          {/* Note */}
          <div className="space-y-1.5">
            <Label>{tr("Note iniziali (opzionale)")}</Label>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={tr("Descrivi il problema o istruzioni per il tecnico...")}
              rows={3}
              className="max-sm:min-h-[60px]"
              disabled={mutation.isPending}
            />
          </div>
        </div>

        <DialogFooter className="flex justify-end gap-3 pt-2 border-t max-sm:border-t-0 max-sm:pt-0">
          <Button variant="outline" className="max-sm:hidden" onClick={handleClose} disabled={mutation.isPending}>
            {tr("Annulla")}
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={!canSubmit || mutation.isPending}
            className="gap-2"
          >
            {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {tr("Crea Intervento")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
