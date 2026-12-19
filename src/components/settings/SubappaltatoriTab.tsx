import { DEFAULT_PERMISSIONS, ROLE_PRESETS } from "@/components/users/permissionsDefaults";
/**
 * Tab Subappaltatori:
 *  – rimando alle Squadre (Impostazioni → Calendari lavori, dal 08/09/2026)
 *  – Account app cantiere dei subappaltatori (tabella subappaltatori) con
 *    collegamento a un account
 */
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import {
  Building2, ArrowRight,
  Link2, Link2Off, Loader2, HardHat,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { userErrorMessage } from "@/lib/userErrorMessage";

import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Link, useLocation } from "react-router-dom";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function SubappaltatoriTab({ soloLettura = false }: { soloLettura?: boolean } = {}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const dittaScelta=new URLSearchParams(useLocation().search).get("ditta");
  const queryClient = useQueryClient();
  const confirm = useConfirm();

  // ── Subappaltatori campo ────────────────────────────────────────────
  const { data: subCampo = [], isLoading: loadingSub, isError: elencoFallito, refetch: rileggi } = useQuery({
    queryKey: ["sub-campo-list", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("subappaltatori")
        .select("id, ragione_sociale, responsabile, user_id, user_email, is_active")
        .eq("company_id", companyId!)
        .order("ragione_sociale");
      // Prima l'errore veniva ignorato e comparivano «Nessuna anagrafica»: un
      // elenco che non si è caricato sembrava un elenco vuoto.
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!companyId,
  });

  // ── Campo access ────────────────────────────────────────────────────
  const [collegaDialogId, setCollegaDialogId] = useState<string | null>(null);
  const [collegaEmail, setCollegaEmail] = useState("");

  const collegaMutation = useMutation({
    mutationFn: async ({ subId, email }: { subId: string; email: string }) => {
      // Le email degli account sono minuscole: «Mario@…» non trovava nessuno.
      const indirizzo = email.trim().toLowerCase();
      const { data: profile, error: erroreProfilo } = await supabase
        .from("profiles").select("id").eq("company_id",companyId!).eq("email", indirizzo).maybeSingle();
      if(erroreProfilo)throw erroreProfilo;
      if (profile?.id) {
        const { error } = await supabase.from("subappaltatori")
          .update({ user_id: profile.id, user_email: indirizzo }).eq("company_id",companyId!).eq("id", subId);
        if (error) throw error;
        return { collegato: true };
      }
      const { error } = await supabase.from("subappaltatori")
        .update({ user_email: indirizzo }).eq("company_id",companyId!).eq("id", subId);
      if (error) throw error;
      return { collegato: false };
    },
    onSuccess: ({ collegato }) => {
      if (collegato) {
        toast.success(t("Accesso all'app cantiere collegato"));
      } else {
        // Il toast di successo diceva «collegato» anche quando c'era solo l'email.
        toast.info(t("Ho salvato l'email, ma non c'è ancora un account con questo indirizzo. Usa Invita nell’app per creare l’account e inviare il link."));
      }
      queryClient.invalidateQueries({queryKey:["subappaltatore-campo-access"]});
      queryClient.invalidateQueries({ queryKey: ["sub-campo-list", companyId] });
      setCollegaDialogId(null);
      setCollegaEmail("");
    },
    onError: (e: unknown) =>
      toast.error(userErrorMessage(e, t("Non sono riuscito a collegare l'accesso. Riprova tra un attimo."))),
  });

  type Ditta = { id: string; ragione_sociale: string; responsabile: string | null; user_id: string | null; user_email: string | null; is_active?: boolean | null };
  const invita = useMutation({
    networkMode:"always",retry:false,
    mutationFn:async (sub:Ditta)=>{
      const email=sub.user_email?.trim().toLowerCase();
      if(soloLettura||!companyId||!email||!sub.is_active) throw Error(t("Controlla la ditta e il destinatario."));
      if(!sub.user_id){
        const {data,error}=await supabase.functions.invoke("create-company-staff",{body:{
          company_id:companyId, ditta_id:sub.id, email_ditta:email,
          first_name:sub.responsabile?.trim()||sub.ragione_sociale,role_type:"subcontractor",
          permissions:{...DEFAULT_PERMISSIONS,...ROLE_PRESETS.subcontractor},inviaBenvenuto:false,
        }});
        if(error||!data?.success||!data?.user_id)throw Error(t("Creazione non confermata. Controlla se l’account esiste già prima di riprovare."));
      }else{
        const {data,error}=await supabase.from("profiles").select("id").eq("company_id",companyId)
          .eq("id",sub.user_id).eq("email",email).maybeSingle();
        if(error||!data)throw Error(t("L’indirizzo non corrisponde al profilo collegato."));
      }
      const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+"/reset-password"});
      if(error)throw Error(t("Account collegato. Invio non confermato, usa Reinvia link."));
    },
    onSuccess:()=>toast.success(t("Richiesta di invio del link registrata.")),
    onError:(e:Error)=>toast.error(e.message),
    onSettled:async()=>{await Promise.all(["sub-campo-list","subappaltatore-campo-access","scambi-ditta","company-users"].map(k=>queryClient.invalidateQueries({queryKey:[k]})));},
  });
  const chiediInvito=async(sub:Ditta)=>{
    const label=sub.user_id?t("Reinvia link"):t("Invita nell’app");
    if(await confirm({title:label,description:[sub.ragione_sociale,sub.user_email,
      sub.user_id?t("Invierai un link per cambiare la password dell’account esistente."):t("Creerai un account Subappaltatore collegato a questa ditta con accesso alle commesse assegnate. Il destinatario riceverà un link per scegliere la password.")].join(" · "),confirmLabel:label}))invita.mutate(sub);
  };

  const revocaMutation = useMutation({
    mutationFn: async (subId: string) => {
      const { error } = await supabase.from("subappaltatori")
        .update({ user_id: null, user_email: null }).eq("company_id",companyId!).eq("id", subId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({queryKey:["subappaltatore-campo-access"]});
      queryClient.invalidateQueries({queryKey:["scambi-ditta"]});
      toast.success(t("Collegamento alla ditta rimosso"));
      queryClient.invalidateQueries({ queryKey: ["sub-campo-list", companyId] });
    },
    onError: (e: unknown) =>
      toast.error(userErrorMessage(e, t("Non sono riuscito a togliere l'accesso. Riprova tra un attimo."))),
  });

  const chiediRevoca = async (sub: { id: string; ragione_sociale: string }) => {
    const ok = await confirm({
      title: t("Togliere l'accesso all'app cantiere a {ragione_sociale}?", { ragione_sociale: String(sub.ragione_sociale ?? "") }),
      description: t("La ditta verrà scollegata. L’account personale e gli eventuali altri accessi restano attivi."),
      confirmLabel: t("Togli l'accesso"),
      variant: "destructive",
    });
    if (ok) revocaMutation.mutate(sub.id);
  };

  return (
    <div className="space-y-6">
      {/* ── Squadre: vivono in Calendari lavori ─────────────────────── */}
      {/* 08/09/2026: il CRUD delle squadre è passato in Impostazioni →
          Calendari lavori, dove la squadra ha anche tipo, colore, accesso e
          calendario Google. Qui resta il rimando, così c'è un posto solo. */}
      <Card>
        <CardHeader>
          <h2 className="flex items-center gap-2 text-base font-semibold leading-none tracking-tight">
            <Building2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            {t("Squadre di posa")}
          </h2>
          <CardDescription>
            {t("Le squadre — interne o esterne, con il loro colore e il loro calendario Google — si gestiscono in un posto solo.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" className="gap-2">
            <Link to="/azienda/impostazioni/calendari-lavori?tab=squadre">
              {t("Vai a Calendari lavori → Squadre")} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </CardContent>
      </Card>

      {/* ── Accesso all'app cantiere ─────────────────────────────────── */}
      <Card>
        <CardHeader>
          <h2 className="flex items-center gap-2 text-base font-semibold leading-none tracking-tight">
            <HardHat className="h-5 w-5" aria-hidden="true" />
            {t("Account app cantiere")}
          </h2>
          <CardDescription>
            {t("Collega un account a ogni subappaltatore per dargli accesso all'app cantiere. Le anagrafiche create dal modulo Subappaltatori compaiono qui.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {loadingSub ? (
            <div role="status" className="flex justify-center py-4">
              <Loader2 className="animate-spin h-5 w-5" aria-hidden="true" />
              <span className="sr-only">{t("Caricamento dei subappaltatori…")}</span>
            </div>
          ) : elencoFallito ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 p-3 text-sm text-destructive">
              <span>{t("Non riesco a leggere i subappaltatori. Controlla la connessione e riprova.")}</span>
              <Button size="sm" variant="outline" onClick={() => void rileggi()}>{t("Riprova")}</Button>
            </div>
          ) : subCampo.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center">
              <HardHat className="mx-auto mb-2 h-8 w-8 text-muted-foreground/50" aria-hidden="true" />
              <p className="text-sm font-medium">{t("Nessun subappaltatore in anagrafica")}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("Crea un subappaltatore dalla sezione operativa: poi potrai dargli l'accesso all'app cantiere da qui.")}
              </p>
            </div>
          ) : (
            /* v8.6.73 — Card stack su mobile: prima icon+info+button erano in
                flex-row forzato → su 375px il badge "App attiva — email" si
                sovrapponeva al bottone Revoca/Collega. */
            subCampo.slice().sort((a,b)=>Number(b.id===dittaScelta)-Number(a.id===dittaScelta)).map((sub: Ditta) => (
                <div key={sub.id} data-selezionata={sub.id===dittaScelta} className="data-[selezionata=true]:border-primary data-[selezionata=true]:bg-blue-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3 rounded-lg border">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center shrink-0">
                      <Building2 className="h-4 w-4 text-slate-500" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{sub.ragione_sociale}</p>
                      {sub.responsabile && <p className="text-xs text-muted-foreground truncate">{sub.responsabile}</p>}
                      {sub.user_id ? (
                        <Badge className="mt-1 text-[10px] bg-green-100 text-green-800 border-green-200 max-w-full">
                          <Link2 className="h-2.5 w-2.5 mr-1 shrink-0" aria-hidden="true" />
                          <span className="truncate">{t("App attiva — {user_email}", { user_email: String(sub.user_email ?? "") })}</span>
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="mt-1 text-[10px] text-muted-foreground">
                          <Link2Off className="h-2.5 w-2.5 mr-1" aria-hidden="true" />{sub.user_email?t("In attesa")+" · "+sub.user_email:t("Nessun accesso")}
                        </Badge>
                      )}
                    </div>
                  </div>
                  {sub.user_email&&sub.is_active&&<Button size="sm" variant="outline" disabled={soloLettura||invita.isPending||revocaMutation.isPending} onClick={()=>void chiediInvito(sub)}>{sub.user_id?t("Reinvia link"):t("Invita nell’app")}</Button>}
                  {sub.user_id ? (
                    <Button size="sm" variant="outline"
                      className="text-destructive border-destructive/30 hover:bg-destructive/10 w-full sm:w-auto shrink-0"
                      aria-label={t("Togli l'accesso all'app cantiere a {ragione_sociale}", { ragione_sociale: String(sub.ragione_sociale ?? "") })}
                      onClick={() => void chiediRevoca(sub)}
                      disabled={soloLettura || revocaMutation.isPending || invita.isPending}>
                      <Link2Off className="h-3 w-3 mr-1" aria-hidden="true" />{t("Togli l'accesso")}
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline"
                      className="w-full sm:w-auto shrink-0"
                      aria-label={t("Collega un account a {ragione_sociale}", { ragione_sociale: String(sub.ragione_sociale ?? "") })}
                      disabled={soloLettura}
                      onClick={() => { setCollegaDialogId(sub.id); setCollegaEmail(sub.user_email ?? ""); }}>
                      <Link2 className="h-3 w-3 mr-1" aria-hidden="true" />{t("Collega")}
                    </Button>
                  )}
                </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* ── Dialogs ──────────────────────────────────────────────────── */}
      <Dialog open={!!collegaDialogId} onOpenChange={() => { setCollegaDialogId(null); setCollegaEmail(""); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("Collega un account all'app cantiere")}</DialogTitle>
            <DialogDescription>
              {t("Un account esistente viene collegato subito. Per un nuovo account salva l’indirizzo e poi scegli Invita nell’app.")}
            </DialogDescription>
          </DialogHeader>
          <form
            id="collega-subappaltatore"
            onSubmit={(e) => {
              e.preventDefault();
              if (collegaDialogId && collegaEmail.trim()) {
                collegaMutation.mutate({ subId: collegaDialogId, email: collegaEmail });
              }
            }}
          >
            <Label htmlFor="collega-email">Email</Label>
            <Input id="collega-email" type="email" value={collegaEmail}
              onChange={e => setCollegaEmail(e.target.value)} placeholder="email@subappaltatore.it" />
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCollegaDialogId(null)}>{t("Annulla")}</Button>
            <Button type="submit" form="collega-subappaltatore"
              disabled={!collegaEmail.trim() || collegaMutation.isPending}>
              {collegaMutation.isPending
                ? <Loader2 className="animate-spin h-4 w-4" aria-label={t("Collegamento in corso")} />
                : t("Collega")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
