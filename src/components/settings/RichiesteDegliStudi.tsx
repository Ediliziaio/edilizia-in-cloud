/**
 * Lato impresa, scheda «Commercialista» (solo l'amministratore; il database lo ricontrolla).
 * - Delega da confermare: lo studio ha creato l'azienda ed è entrato con una delega operativa. Il titolare la vede,
 *   sceglie il livello e conferma; per toglierla c'è «Revoca» nell'elenco delle deleghe.
 * - Richieste di collegamento: uno studio chiede di seguire l'azienda, per partita IVA. L'amministratore sceglie il
 *   livello e accetta, oppure rifiuta (lo studio non lo saprà: vede «in attesa» fino alla scadenza).
 * Proposta 20300119103000: senza le funzioni non compare niente.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";

interface DaConfermare { firm_id: string; studio: string; livello: string; creata_il: string; creata_da: string }
interface Richiesta {
  id: string; firm_id: string; studio: string; ragione_sociale?: string | null; partita_iva?: string | null; email?: string | null;
  chiesta_da: string; messaggio: string | null; creata_il: string; scade_il: string;
}

const assente = (e: unknown) => ["PGRST202", "42883"].includes(String((e as { code?: string } | null)?.code ?? ""));
async function chiama<T>(nome: string, argomenti: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(nome as never, argomenti as never);
  if (error) throw error;
  return data as T;
}
const LIVELLI = ["read_only", "approval_required", "operational"] as const;

export function RichiesteDegliStudi({ onCambio }: { onCambio?: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const { effectiveCompany } = useAuth();
  const azienda = effectiveCompany?.id ?? null;
  const etichetta = (l: string) => l === "operational" ? t("Operativo") : l === "approval_required" ? t("Con approvazione") : t("Solo lettura");
  const giorno = (iso: string) => new Intl.DateTimeFormat(intlCampo(), { dateStyle: "short" }).format(new Date(iso));
  const [scelte, setScelte] = useState<Record<string, string>>({});
  // «Accetta» apre i dati dell'azienda: prima si legge cosa vedrà lo studio, poi si conferma.
  const [daConfermareAccetta, setDaConfermareAccetta] = useState<string | null>(null);
  const cosaVedra = (l: string) => l === "operational"
    ? t("Vedrà fatture, banca, prima nota, scadenze, costi e dipendenti, e potrà registrare direttamente in contabilità, IVA, banca, prima nota e scadenze.")
    : l === "approval_required"
      ? t("Vedrà fatture, banca, prima nota, scadenze, costi e dipendenti, e potrà proporre modifiche che valgono solo se le approvi.")
      : t("Vedrà fatture, banca, prima nota, scadenze, costi e dipendenti, senza poter cambiare niente.");

  const conferme = useQuery({ queryKey: ["azienda", "deleghe-da-confermare", azienda], enabled: !!azienda, retry: retryAuthorizedRead,
    queryFn: () => chiama<DaConfermare[]>("azienda_deleghe_da_confermare", { p_azienda: azienda }) });
  const richieste = useQuery({ queryKey: ["azienda", "richieste-studi", azienda], enabled: !!azienda, retry: retryAuthorizedRead,
    queryFn: () => chiama<Richiesta[]>("azienda_richieste_studio", { p_azienda: azienda }) });
  const fatto = () => {
    void qc.invalidateQueries({ queryKey: ["azienda"] });
    onCambio?.();
  };
  const conferma = useMutation({
    mutationFn: (v: { studio: string; livello: string }) => chiama("azienda_conferma_delega", { p_azienda: azienda, p_studio: v.studio, p_livello: v.livello }),
    onSuccess: () => toast.success(t("Delega confermata")), onError: () => toast.error(t("Non sono riuscito a salvare la scelta.")), onSettled: fatto,
  });
  const rispondi = useMutation({
    mutationFn: (v: { id: string; accetta: boolean; livello: string | null }) => chiama<string>("azienda_rispondi_studio", { p_azienda: azienda, p_richiesta: v.id, p_accetta: v.accetta, p_livello: v.livello }),
    onSuccess: (r) => toast.success(r === "accettata" ? t("Studio collegato") : t("Richiesta rifiutata")),
    onError: () => toast.error(t("Non sono riuscito a salvare la scelta.")), onSettled: fatto,
  });

  const daConfermare = assente(conferme.error) ? [] : conferme.data ?? [];
  const inArrivo = assente(richieste.error) ? [] : richieste.data ?? [];
  if (!azienda || (!daConfermare.length && !inArrivo.length)) return null;
  const sceltaDi = (chiave: string, base: string) => scelte[chiave] ?? base;
  const scegli = (chiave: string, base: string, nome: string) => (
    <select aria-label={t("Livello per {studio}", { studio: nome })} className="h-8 rounded-md border bg-background px-2 text-sm"
      value={sceltaDi(chiave, base)} onChange={(e) => setScelte({ ...scelte, [chiave]: e.target.value })}>
      {LIVELLI.map((l) => <option key={l} value={l}>{etichetta(l)}</option>)}
    </select>
  );

  return (
    <Card className="border-orange-300 dark:border-orange-800">
      <CardHeader className="pb-2"><CardTitle className="text-base">{t("Studi che aspettano una tua decisione")}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {daConfermare.map((d) => (
          <div key={`c-${d.firm_id}`} className="space-y-2 rounded-lg border p-3 text-sm">
            <p>{t("{studio} ha creato la tua azienda il {giorno} ({persona}) e ci lavora con il livello «{livello}». Confermi o scegli un altro livello.", { studio: d.studio, giorno: giorno(d.creata_il), persona: d.creata_da, livello: etichetta(d.livello) })}</p>
            <div className="flex flex-wrap items-center gap-2">
              {scegli(`c-${d.firm_id}`, d.livello, d.studio)}
              <Button size="sm" disabled={conferma.isPending} onClick={() => conferma.mutate({ studio: d.firm_id, livello: sceltaDi(`c-${d.firm_id}`, d.livello) })}>{t("Conferma la delega")}</Button>
              <span className="text-xs text-muted-foreground">{t("Per toglierla usa «Revoca» nell’elenco qui sotto.")}</span>
            </div>
          </div>
        ))}
        {inArrivo.map((r) => (
          <div key={`r-${r.id}`} className="space-y-2 rounded-lg border p-3 text-sm">
            <p>{t("{studio} ({persona}) chiede di seguire la contabilità della tua azienda.", { studio: r.studio, persona: r.chiesta_da })}</p>
            <p className="text-xs text-muted-foreground">
              {[r.ragione_sociale && r.ragione_sociale !== r.studio ? r.ragione_sociale : null, r.partita_iva ? t("P.IVA {piva}", { piva: r.partita_iva }) : t("Partita IVA non indicata"), r.email]
                .filter(Boolean).join(" · ")}
            </p>
            {r.messaggio && <p className="whitespace-pre-wrap rounded bg-muted px-2 py-1">{r.messaggio}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {scegli(`r-${r.id}`, "approval_required", r.studio)}
              <Button size="sm" disabled={rispondi.isPending} aria-expanded={daConfermareAccetta === r.id} onClick={() => setDaConfermareAccetta(r.id)}>{t("Accetta")}</Button>
              <Button size="sm" variant="outline" disabled={rispondi.isPending} onClick={() => rispondi.mutate({ id: r.id, accetta: false, livello: null })}>{t("Rifiuta")}</Button>
              <span className="text-xs text-muted-foreground">{t("Scade il {giorno}", { giorno: giorno(r.scade_il) })}</span>
            </div>
            {daConfermareAccetta === r.id && (
              <div role="group" aria-label={t("Conferma l’accesso di {studio}", { studio: r.studio })} className="space-y-2 rounded-md border border-orange-300 bg-orange-50 p-2 text-orange-950 dark:bg-orange-950/30 dark:text-orange-100">
                <p>{t("Con il livello «{livello}» {studio}:", { livello: etichetta(sceltaDi(`r-${r.id}`, "approval_required")), studio: r.studio })} {cosaVedra(sceltaDi(`r-${r.id}`, "approval_required"))}</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={rispondi.isPending}
                    onClick={() => rispondi.mutate({ id: r.id, accetta: true, livello: sceltaDi(`r-${r.id}`, "approval_required") }, { onSettled: () => setDaConfermareAccetta(null) })}>
                    {t("Conferma l’accesso")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDaConfermareAccetta(null)}>{t("Annulla")}</Button>
                </div>
              </div>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
