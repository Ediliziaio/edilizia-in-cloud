import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Eye, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomeRuolo } from "@/lib/permessi/ruoliUtente";
import { sembraErrorePostgresGrezzo } from "@/lib/userErrorMessage";
import { entraCome, motivoRifiuto } from "@/lib/visita/entra";
import { riepilogoPersona } from "@/lib/visita/riepilogo";
import type { StaffPermissions } from "@/components/users/PermissionsDialog";
import { PERMISSION_CATEGORIES } from "@/components/users/UserRolesPermissionsTab";

export interface PersonaDaVedere { id: string; nome: string; ruolo: string | null | undefined }

/** «Vedi come»: prima che cosa può e non può fare, poi si entra. */
export default function FinestraVediCome({ persona, onChiudi }: { persona: PersonaDaVedere; onChiudi: () => void }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const [entro, setEntro] = useState(false);

  const lettura = useQuery({
    queryKey: ["vedi-come", companyId, persona.id],
    enabled: !!companyId,
    staleTime: 0,
    gcTime: 0,
    retry: 1,
    meta: { silent: true },
    queryFn: async () => {
      const [motivo, permessi] = await Promise.all([
        motivoRifiuto(companyId!, persona.id),
        supabase.from("staff_permissions").select("*").eq("user_id", persona.id).eq("company_id", companyId!).maybeSingle(),
      ]);
      if (permessi.error) throw permessi.error;
      return { motivo, permessi: permessi.data as unknown as StaffPermissions | null };
    },
  });
  const r = lettura.data ? riepilogoPersona(persona.ruolo, lettura.data.permessi, PERMISSION_CATEGORIES) : null;

  const entra = async () => {
    if (!companyId) return;
    setEntro(true);
    try {
      await entraCome({
        companyId, personaId: persona.id,
        testi: (nome, scade) => ({
          fascia: t("Stai vedendo come {nome} — sola lettura", { nome }),
          fino: t("Si chiude da sola alle {ora}", { ora: scade.toLocaleTimeString(intlCampo(), { hour: "2-digit", minute: "2-digit" }) }),
          esci: t("Esci"),
          bloccato: t("Sola lettura: stai vedendo come {nome}, qui non si può cambiare niente.", { nome }),
          personaleTitolo: t("Questa parte è personale"),
          personale: t("Posta, chat tra colleghi e conversazioni con Silvio sono di {nome}: con «Vedi come» non si aprono.", { nome }),
        }),
      });
    } catch (e) {
      setEntro(false);
      const messaggio = (e as { message?: string } | null)?.message;
      toast.error(messaggio && !sembraErrorePostgresGrezzo(messaggio) && (e as { code?: string }).code === "42501"
        ? t(messaggio) : t("Non è stato possibile entrare. Riprova."));
    }
  };

  return (
    <Dialog open onOpenChange={(aperta) => { if (!aperta && !entro) onChiudi(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Vedi come {nome}", { nome: persona.nome })}</DialogTitle>
          <DialogDescription>
            {persona.ruolo ? `${t(nomeRuolo(persona.ruolo))} · ` : ""}{t("Apri il gestionale con le sue pagine e i suoi dati. Non puoi cambiare niente.")}
          </DialogDescription>
        </DialogHeader>
        {lettura.isPending ? (
          <div role="status" className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /><span className="sr-only">{t("Carico…")}</span></div>
        ) : lettura.isError || !r ? (
          <div role="alert" className="flex items-center justify-between gap-3 text-sm">
            {t("Non è stato possibile leggere i permessi di questa persona.")}
            <Button size="sm" variant="outline" onClick={() => void lettura.refetch()}>{t("Riprova")}</Button>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
              {([["Può", r.puo, Check, "text-emerald-600"], ["Non può", r.nonPuo, X, "text-red-600"]] as const).map(([titolo, righe, Icona, colore]) => (
                <section key={titolo} aria-label={t(titolo)}>
                  <h3 className="mb-1 text-xs font-semibold text-muted-foreground">{t(titolo)}</h3>
                  <ul className="space-y-1">
                    {righe.map((frase) => (
                      <li key={frase} className="flex gap-1.5"><Icona className={`mt-0.5 h-4 w-4 shrink-0 ${colore}`} aria-hidden="true" />{t(frase)}</li>
                    ))}
                    {righe.length === 0 && <li className="text-muted-foreground">—</li>}
                  </ul>
                </section>
              ))}
            </div>
            {r.sezioni.length > 0 && <p className="text-xs text-muted-foreground">{t("Sezioni che trova nel menu")}: {r.sezioni.map((s) => t(s)).join(", ")}</p>}
            {lettura.data.motivo
              ? <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-950">{t(lettura.data.motivo)}</p>
              : <p className="text-xs text-muted-foreground">{t("Posta, chat e conversazioni con Silvio restano private. Ogni visita dura al massimo 30 minuti e resta nel registro.")}</p>}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={entro} onClick={onChiudi}>{t("Annulla")}</Button>
          <Button disabled={entro || !r || !!lettura.data?.motivo} onClick={() => void entra()}>
            {entro ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Eye className="mr-2 h-4 w-4" aria-hidden="true" />}
            {t("Entra")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
