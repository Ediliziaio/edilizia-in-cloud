/**
 * Quanto costa l'intervento e quanto ci resta.
 *
 * Serve a rispondere a due domande che oggi non hanno risposta: l'intervento a
 * pagamento è andato in guadagno? E quanto ci costa la garanzia, che è costo
 * puro? Si registrano i numeri di partenza (ore, costo orario, trasferta,
 * materiale); totale e margine sono sempre ricalcolati.
 */
import { useId, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Calculator, Loader2, TrendingDown, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const eur = (n: number) => n.toLocaleString(intlCampo(), { style: "currency", currency: "EUR" });

export interface TicketCosti {
  assigned_to?: string | null;
  durata_ore?: number | null;
  ore_effettive?: number | null;
  costo_orario_applicato?: number | null;
  costo_trasferta?: number | null;
  costo_materiale?: number | null;
  a_pagamento?: boolean | null;
  motivo_gratuito?: string | null;
  importo_finale?: number | null;
  importo_preventivato?: number | null;
}

export function TicketCostiCard({
  ticketId, ticket, companyId, canEdit = true,
}: { ticketId: string; ticket: TicketCosti; companyId: string; canEdit?: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const campiId = useId();
  const [ore, setOre] = useState(
    (ticket.ore_effettive ?? "").toString(),
  );
  const [trasferta, setTrasferta] = useState((ticket.costo_trasferta ?? "").toString());
  const [materiale, setMateriale] = useState((ticket.costo_materiale ?? "").toString());

  // Costo orario del tecnico assegnato: si legge oggi, ma si SALVA sul ticket,
  // così un aumento di paga domani non riscrive il margine di ieri.
  const { data: costoOrarioTecnico } = useQuery({
    queryKey: ["costo-orario", ticket.assigned_to, companyId],
    enabled: !!ticket.assigned_to && !ticket.costo_orario_applicato,
    queryFn: async () => {
      const { data } = await supabase
        .from("employees").select("costo_orario")
        .eq("user_id", ticket.assigned_to!).eq("company_id", companyId)
        .maybeSingle();
      return (data as { costo_orario: number | null } | null)?.costo_orario ?? null;
    },
  });

  const oreRapportini = useQuery({
    queryKey: ["ticket-ore-rapportini", companyId, ticketId],
    enabled: !!ticketId && !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.from("rapportini_intervento")
        .select("ore_lavoro_effettive, ore_lavoro")
        .eq("company_id", companyId).eq("ticket_id", ticketId).eq("stato", "firmato");
      if (error) throw error;
      const righe = (data ?? []).filter((r) => r.ore_lavoro_effettive != null || r.ore_lavoro != null);
      return { numero: righe.length, ore: righe.reduce((totale, r) => totale + Number(r.ore_lavoro_effettive ?? r.ore_lavoro ?? 0), 0) };
    },
  });

  const orario = ticket.costo_orario_applicato ?? costoOrarioTecnico ?? 0;
  const orePreviste = ore === "" && ticket.durata_ore != null;
  const nOre = orePreviste ? Number(ticket.durata_ore) : Number(ore) || 0;
  const manodopera = nOre * Number(orario || 0);
  const costoTotale = manodopera + (Number(trasferta) || 0) + (Number(materiale) || 0);
  const ricavo = ticket.a_pagamento
    ? Number(ticket.importo_finale ?? ticket.importo_preventivato ?? 0)
    : 0;
  const margine = ricavo - costoTotale;

  const salva = useMutation({
    mutationFn: async () => {
      if (![ore, trasferta, materiale].every(v => v === "" || (Number.isFinite(Number(v)) && Number(v) >= 0))) throw new Error(t("Inserisci valori validi e non negativi."));
      const { data, error } = await supabase.from("tickets").update({
        ore_effettive: ore ? Number(ore) : null,
        costo_orario_applicato: orario || null,
        costo_trasferta: trasferta ? Number(trasferta) : null,
        costo_materiale: materiale ? Number(materiale) : null,
      } as never).eq("id", ticketId).eq("company_id", companyId).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error(t("Intervento non disponibile o non modificabile."));
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ticket", ticketId] });
      qc.invalidateQueries({ queryKey: queryKeys.adminTicket.detail(ticketId) });
      qc.invalidateQueries({ queryKey: queryKeys.companyTickets.all });
      qc.invalidateQueries({ queryKey: ["interventi-impianto"] });
      toast.success(t("Costi aggiornati"));
    },
    onError: (e: Error) => toast.error(e.message || t("Non sono riuscito a salvare i costi")),
  });

  return (
    <Card>
      <CardContent className="p-4">
        <fieldset disabled={!canEdit} className="space-y-3">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">{t("Costo dell'intervento")}</h3>
        </div>

        {oreRapportini.data && oreRapportini.data.numero > 0 && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50/50 p-2 text-xs">
          <span>{t("Ore dai rapportini firmati")}: <strong>{oreRapportini.data.ore.toLocaleString(intlCampo())} h</strong> · {oreRapportini.data.numero} {t("rapportini")}. {t("Controlla prima di riportarle nei costi.")}</span>
          <Button type="button" size="sm" variant="outline" disabled={!canEdit || !!ore} onClick={() => setOre(String(oreRapportini.data!.ore))}>{t("Usa queste ore")}</Button>
          {!!ore && <span className="text-muted-foreground">{t("Le ore già indicate non vengono sovrascritte. Svuota il campo per usare quelle dei rapportini.")}</span>}
        </div>}
        {oreRapportini.isError && <p role="alert" className="text-xs text-allerta-700">{t("Ore dei rapportini non disponibili.")} <button type="button" className="underline" onClick={() => void oreRapportini.refetch()}>{t("Riprova")}</button></p>}

        <div className="grid grid-cols-3 gap-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${campiId}-ore`} className="text-xs">{t("Ore")}</Label>
            <Input id={`${campiId}-ore`} type="number" min="0" step="0.5" inputMode="decimal" className="h-9"
                   value={ore} onChange={(e) => setOre(e.target.value)} />
            {ticket.ore_effettive == null && ticket.durata_ore != null && <p className="text-xs text-muted-foreground">{t("Durata prevista")}: {ticket.durata_ore} h</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${campiId}-trasferta`} className="text-xs">{t("Trasferta €")}</Label>
            <Input id={`${campiId}-trasferta`} type="number" min="0" step="0.01" inputMode="decimal" className="h-9"
                   value={trasferta} onChange={(e) => setTrasferta(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${campiId}-materiale`} className="text-xs">{t("Materiale €")}</Label>
            <Input id={`${campiId}-materiale`} type="number" min="0" step="0.01" inputMode="decimal" className="h-9"
                   value={materiale} onChange={(e) => setMateriale(e.target.value)} />
          </div>
        </div>

        <div className="space-y-1 rounded-lg bg-muted/60 p-3 text-xs">
          <div className="flex justify-between">
            <span className="text-muted-foreground">
              {t("Manodopera")} {orePreviste ? `(${t("stima su ore previste")}) ` : ""}{nOre ? `(${nOre} h × ${eur(Number(orario || 0))})` : ""}
            </span>
            <span className="font-medium">{eur(manodopera)}</span>
          </div>
          <div className="flex justify-between border-t border-border pt-1">
            <span className="text-muted-foreground">{t("Costo totale")}</span>
            <span className="font-semibold">{eur(costoTotale)}</span>
          </div>
          {ticket.a_pagamento ? (
            <>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("Incasso previsto")}</span>
                <span className="font-medium">{eur(ricavo)}</span>
              </div>
              <div className={`flex items-center justify-between border-t border-border pt-1 font-bold ${margine >= 0 ? "text-green-700" : "text-red-600"}`}>
                <span className="flex items-center gap-1">
                  {margine >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                  {t("Margine")}
                </span>
                <span>{eur(margine)}</span>
              </div>
            </>
          ) : (
            costoTotale > 0 && (
              <p className="border-t border-border pt-1 text-allerta-700">{ticket.motivo_gratuito === "garanzia" ? t("Intervento in garanzia: {costoTotale} è costo a carico nostro.", { costoTotale: String(eur(costoTotale) ?? "") }) : t("Costo indicato per l'intervento: {costoTotale}.", { costoTotale: String(eur(costoTotale) ?? "") })}</p>
            )
          )}
        </div>

        {!orario && ticket.assigned_to && (
          <p className="text-[11px] text-muted-foreground">
            {t("Il tecnico assegnato non ha un costo orario nella sua scheda: la manodopera resta a zero.")}
          </p>
        )}

        <Button size="sm" variant="outline" className="w-full"
                onClick={() => salva.mutate()} disabled={salva.isPending}>
          {salva.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : t("Salva costi")}
        </Button>
      </fieldset>
      </CardContent>
    </Card>
  );
}
