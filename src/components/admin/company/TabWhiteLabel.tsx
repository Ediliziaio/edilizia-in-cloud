import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useBeforeUnload } from "@/hooks/useBeforeUnload";
import { useIncludedWhitelabel } from "@/hooks/useIncludedWhitelabel";
import { caricaProfiliPerId, nomeProfilo } from "@/lib/profilesLookup";
import { usesPlatformColors, isValidHexColor } from "@/lib/brandTheme";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Check, Loader2, Minus } from "lucide-react";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { AvvisoScheda } from "./AvvisoScheda";
import { ElencoDati, Riquadro, SchedaInAttesa, TabellaScheda } from "./Riquadro";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const TIER_LABELS: Record<string, string> = {
  none: "Nessuno",
  basic: "Basic",
  full: "Full",
  agency: "Agency",
};
function auditTier(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const payload = value as Record<string, unknown>;
  const tier = payload.manual_tier ?? payload.tier;
  return typeof tier === "string" ? (TIER_LABELS[tier] ?? tier) : null;
}
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Riprova tra qualche istante.";

export function TabWhiteLabel({ companyId }: { companyId: string }) {
  // Un cambio azienda deve scartare anche un eventuale editor ancora aperto.
  return <WhiteLabelCompany key={companyId} companyId={companyId} />;
}

function WhiteLabelCompany({ companyId }: { companyId: string }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [manualDraft, setManualDraft] = useState<string | null>(null);
  const brandingQuery = useQuery({
    queryKey: ["admin", "whitelabel", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_branding")
        .select("*")
        .eq("company_id", companyId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  // La piattaforma legge il marchio da companies: il riepilogo usa la stessa fonte.
  const companyQuery = useQuery({
    queryKey: ["admin", "whitelabel-company", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select(
          "name, subscription_plan_id, white_label_enabled, logo_url, brand_platform_name, brand_primary_color, brand_accent_color, brand_text_on_primary, brand_hide_powered_by, brand_favicon_url",
        )
        .eq("id", companyId)
        .single();
      if (error) throw error;
      return data;
    },
  });
  const plan = useIncludedWhitelabel(companyQuery.data?.subscription_plan_id);
  const tiersQuery = useQuery({
    queryKey: ["whitelabel-tiers"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("whitelabel_tiers")
        .select("*")
        .order("price_monthly");
      if (error) throw error;
      return data;
    },
    staleTime: 30 * 60 * 1000,
  });
  const auditQuery = useQuery({
    queryKey: ["admin", "whitelabel-audit", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("whitelabel_audit_log")
        .select("*")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      const profiles = await caricaProfiliPerId(
        (data ?? []).map((row) => row.actor_id),
      );
      return (data ?? []).map((row) => ({
        ...row,
        actor: row.actor_id ? profiles.get(row.actor_id) : null,
      }));
    },
  });
  const branding = brandingQuery.data;
  const company = companyQuery.data;
  const manualTier = branding?.whitelabel_manual_tier ?? "none";
  const effectiveTier = branding?.whitelabel_tier ?? "none";
  useBeforeUnload(manualDraft !== null && manualDraft !== manualTier);
  const previewTier =
    manualDraft === "agency"
      ? "agency"
      : plan.isIncluded
        ? "full"
        : (manualDraft ?? effectiveTier);
  const currentTier = tiersQuery.data?.find(
    (tier) => tier.slug === effectiveTier,
  );

  const save = useMutation({
    mutationFn: async (requestedTier: string) => {
      if (!user) throw new Error("Sessione scaduta. Accedi di nuovo.");
      // Il tier effettivo invariato attiva anche il trigger UPDATE OF che sincronizza
      // companies.white_label_enabled; il BEFORE trigger ricalcola il tier dalla concessione.
      // All'inserimento il trigger ricava la concessione dal tier richiesto.
      const request = branding
        ? supabase
            .from("company_branding")
            .update({
              whitelabel_manual_tier: requestedTier,
              whitelabel_tier: effectiveTier,
              is_active: plan.isIncluded || requestedTier !== "none",
            })
            .eq("company_id", companyId)
            .eq("whitelabel_manual_tier", manualTier)
        : supabase.from("company_branding").insert({
            company_id: companyId,
            whitelabel_tier: requestedTier,
            is_active: plan.isIncluded || requestedTier !== "none",
          });
      const { data, error } = await request
        .select("whitelabel_tier, whitelabel_manual_tier")
        .single();
      if (error) {
        if (error.code === "PGRST116") {
          throw new Error(
            "La concessione è cambiata o non è più modificabile. Ricarica la scheda e riprova.",
          );
        }
        throw new Error(error.message);
      }
      const audit = await supabase.from("whitelabel_audit_log").insert({
        company_id: companyId,
        actor_id: user.id,
        action: "tier_changed",
        old_value: { tier: effectiveTier, manual_tier: manualTier },
        new_value: {
          tier: data.whitelabel_tier,
          manual_tier: data.whitelabel_manual_tier,
        },
      });
      return { ...data, auditError: audit.error };
    },
    onSuccess: (data) => {
      setManualDraft(null);
      if (data.auditError)
        toast.warning("Livello salvato, ma lo storico non è stato aggiornato.");
      else
        toast.success(
          `White label ${TIER_LABELS[data.whitelabel_tier] ?? data.whitelabel_tier} salvato`,
        );
      for (const queryKey of [
        ["admin", "whitelabel", companyId],
        ["admin", "whitelabel-company", companyId],
        ["admin", "whitelabel-audit", companyId],
        ["company-detail", companyId],
        ["brand-settings", companyId],
        ["company-branding"],
        ["wl-branding-tier", companyId],
      ])
        void queryClient.invalidateQueries({ queryKey });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  if (brandingQuery.isLoading || companyQuery.isLoading || plan.isLoading)
    return <SchedaInAttesa />;
  const riprova = (rileggi: () => void) => <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={rileggi}>Riprova</Button>;
  if (brandingQuery.isError || companyQuery.isError || plan.isError)
    return (
      <AvvisoScheda tono="errore" azione={riprova(() => { void brandingQuery.refetch(); void companyQuery.refetch(); void plan.refetch(); })}>
        Impossibile caricare il white label. Nessuna modifica disponibile finché i dati non sono aggiornati.
      </AvvisoScheda>
    );
  if (!company) return null;
  const standardColors = usesPlatformColors({
    primaryColor: company.brand_primary_color ?? "#1E40AF",
    accentColor: company.brand_accent_color ?? "#DBEAFE",
    textOnPrimary: company.brand_text_on_primary ?? "#FFFFFF",
  });
  const active = company.white_label_enabled && effectiveTier !== "none";
  const capabilities: ReadonlyArray<readonly [boolean, string]> = currentTier
    ? ([
        [currentTier.can_change_logo, "Logo aziendale"],
        [currentTier.can_change_colors, "Colori personalizzati"],
        [currentTier.can_custom_domain, "Dominio personalizzato"],
        [currentTier.can_hide_powered_by, "Rimozione Powered by"],
        [currentTier.can_custom_email_branding, "Marchio nelle email"],
        [currentTier.can_custom_pdf_branding, "Marchio nei PDF"],
        [currentTier.can_custom_pwa, "App con marchio aziendale"],
        [currentTier.can_custom_css, "CSS personalizzato"],
        [currentTier.can_resell, "Rivendita"],
      ] as const)
    : [];

  const nomeLivello = (slug: string) => TIER_LABELS[slug] ?? slug;
  type Voce = NonNullable<typeof auditQuery.data>[number];
  const azione = (e: Voce) => (e.action === "tier_changed" ? "Livello modificato" : e.action);
  const livello = (e: Voce) => (auditTier(e.new_value) ? `${auditTier(e.old_value) ?? "—"} → ${auditTier(e.new_value)}` : "—");
  const chi = (e: Voce) => nomeProfilo(e.actor, "Operatore non disponibile");
  const quando = (e: Voce) => new Date(e.created_at).toLocaleString("it-IT");

  return (
    <div className="space-y-3">
      <div className="grid items-start gap-3 lg:grid-cols-3">
        <Riquadro titolo="White label dell’azienda" destra={manualDraft === null && (
          <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setManualDraft(manualTier)}>Gestisci concessione</Button>
        )}>
          <div className="space-y-2 p-3 text-sm">
            <ElencoDati className="border-b" dati={[
              ["Stato", <span key="s" className={cn(active && "text-emerald-700 dark:text-emerald-400")}>{active ? "Attivo" : "Non attivo"}</span>],
              ["Livello effettivo", nomeLivello(effectiveTier)],
              ["Concessione manuale", nomeLivello(manualTier)],
              plan.isIncluded && ["Origine", <span key="o">Incluso nel piano {plan.planName}</span>],
            ]} />
            <p className="text-xs text-muted-foreground">
              {plan.isIncluded
                ? `Il piano ${plan.planName} include Full automaticamente, senza supplemento White Label. Una concessione Agency mantiene le funzionalità aggiuntive.`
                : `Il piano ${plan.planName ?? "attuale"} non include il white label. L’accesso dipende dalla concessione manuale.`}
            </p>
            <p className="text-xs text-muted-foreground">
              Attivare il white label o cambiare livello non modifica il marchio: i colori cambiano solo quando l’azienda li personalizza e li salva.
            </p>
          </div>
        </Riquadro>

        <Riquadro titolo="Marchio salvato" nota="Gli stessi dati usati dalla piattaforma aziendale">
          <div className="space-y-2 p-3 text-sm">
            <ElencoDati className="border-b" dati={[
              ["Nome piattaforma", company.brand_platform_name || "EdiliziaInCloud"],
              ["Colori", (
                <span key="c" className="inline-flex items-center gap-2">
                  {!standardColors && isValidHexColor(company.brand_primary_color) && (
                    <span className="inline-block h-3 w-3 rounded-full border" style={{ backgroundColor: company.brand_primary_color }} />
                  )}
                  <span>{standardColors ? "Colori standard" : "Colori personalizzati"}</span>
                </span>
              )],
              ["Logo aziendale", company.logo_url ? "Caricato" : "Logo standard"],
              ["Icona browser", company.brand_favicon_url ? "Personalizzata" : "Standard"],
              ["Powered by", company.brand_hide_powered_by ? "Nascosto" : "Visibile"],
            ]} />
            {!active && (
              <p className="text-xs text-muted-foreground">
                Colori, nome e preferenza Powered by sono conservati e verranno applicati quando il white label sarà attivo.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Per modificare logo, colori e nome usa «Accedi come Admin» nella scheda azienda, poi Impostazioni → Marchio e colori.
            </p>
          </div>
        </Riquadro>

        <Riquadro titolo="Indirizzo web">
          <div className="space-y-2 p-3 text-sm">
            {branding?.custom_domain ? (
              <ElencoDati className="border-b" dati={[
                ["Dominio", branding.custom_domain],
                ["Stato", (
                  <span key="v" className={branding.custom_domain_verified ? "text-emerald-700 dark:text-emerald-400" : "text-orange-700 dark:text-orange-300"}>
                    {branding.custom_domain_verified ? "Dominio verificato" : "In attesa di verifica DNS"}
                  </span>
                )],
                !!branding.custom_domain_cname && ["Destinazione CNAME", <span key="d" title={branding.custom_domain_cname}>{branding.custom_domain_cname}</span>],
              ]} />
            ) : (
              <p className="text-muted-foreground">Nessun dominio personalizzato configurato.</p>
            )}
            <p className="text-xs text-muted-foreground">
              La verifica DNS conferma la proprietà del dominio; il collegamento e il certificato devono essere operativi prima dell’uso.
            </p>
          </div>
        </Riquadro>
      </div>

      {manualDraft !== null && (
        <Riquadro titolo="Gestisci concessione">
          <div className="space-y-3 p-3 text-sm">
            <p className="text-xs text-muted-foreground">
              La concessione non modifica il piano né gli addebiti. Resta valida anche passando a un piano che non include il white label.
              «Nessuno» rimuove soltanto la concessione manuale; il Full incluso in Pro o Enterprise resta disponibile.
            </p>
            {tiersQuery.isError ? (
              <AvvisoScheda tono="errore" azione={riprova(() => void tiersQuery.refetch())}>Livelli non disponibili.</AvvisoScheda>
            ) : (
              <RadioGroup
                aria-label="Concessione manuale white label"
                value={manualDraft}
                onValueChange={setManualDraft}
                disabled={save.isPending}
                className="grid grid-cols-2 gap-2 sm:grid-cols-4"
              >
                {["none", "basic", "full", "agency"].map((slug) => (
                  <Label key={slug} htmlFor={`wl-${slug}`} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2">
                    <RadioGroupItem id={`wl-${slug}`} value={slug} />
                    {TIER_LABELS[slug]}
                  </Label>
                ))}
              </RadioGroup>
            )}
            <p role="status">
              Livello dopo il salvataggio: <strong>{TIER_LABELS[previewTier]}</strong>. I colori salvati restano invariati.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                className={BOTTONE_NUOVO}
                onClick={() => save.mutate(manualDraft)}
                disabled={save.isPending || manualDraft === manualTier || tiersQuery.isError || tiersQuery.isLoading}
              >
                {save.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Salva concessione
              </Button>
              <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={save.isPending} onClick={() => setManualDraft(null)}>Annulla</Button>
            </div>
          </div>
        </Riquadro>
      )}

      <Riquadro titolo={`Funzionalità del livello ${nomeLivello(effectiveTier)}`}>
        {tiersQuery.isError ? (
          <AvvisoScheda tono="errore" className="m-3" azione={riprova(() => void tiersQuery.refetch())}>Impossibile caricare le funzionalità.</AvvisoScheda>
        ) : tiersQuery.isLoading ? <SchedaInAttesa /> : currentTier ? (
          <ul className="grid gap-x-4 gap-y-1 p-3 text-sm sm:grid-cols-3">
            {capabilities.map(([enabled, label]) => (
              <li key={label} className={cn("flex items-center gap-1.5", !enabled && "text-muted-foreground")}>
                {enabled ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-label="Inclusa" /> : <Minus className="h-3.5 w-3.5" aria-label="Non inclusa" />}
                {label}
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-3 text-sm text-muted-foreground">Nessuna funzionalità white label disponibile per questo livello.</p>
        )}
      </Riquadro>

      <Riquadro titolo="Storico White Label" nota="Ultime 20 operazioni registrate">
        {auditQuery.isLoading ? <SchedaInAttesa /> : auditQuery.isError ? (
          <AvvisoScheda tono="errore" className="m-3" azione={riprova(() => void auditQuery.refetch())}>Storico non disponibile.</AvvisoScheda>
        ) : !auditQuery.data?.length ? (
          <p className="p-3 text-sm text-muted-foreground">Nessuna operazione registrata.</p>
        ) : (
          <TabellaScheda
            righe={auditQuery.data}
            chiave={(e) => e.id}
            colonne={[
              { nome: "Operazione", cella: azione, classe: "font-medium" },
              { nome: "Livello", cella: livello },
              { nome: "Fatta da", cella: chi },
              { nome: "Quando", cella: quando, destra: true },
            ]}
            telefono={(e) => <><p className="font-medium">{azione(e)} · {livello(e)}</p><p className="text-xs text-muted-foreground">{chi(e)} · {quando(e)}</p></>}
          />
        )}
      </Riquadro>
    </div>
  );
}
