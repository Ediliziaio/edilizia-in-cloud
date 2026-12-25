/**
 * AdAccountPickerDialog — scelta dell'account pubblicitario Meta dell'azienda.
 *
 * Un utente Meta "agenzia" porta in meta_assets decine di ad account di ALTRI
 * clienti: qui il company_admin sceglie QUALE usare per le campagne. La scelta
 * scrive meta_assets.selected (un solo selected per azienda) — le RLS
 * permettono l'update ai soli company_admin/super_admin, quindi il gating UI
 * a monte è una cortesia, non la barriera di sicurezza.
 */
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Megaphone, Search } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import type { MetaAsset } from "@/types/integrations";
import { queryKeys } from "@/lib/queryKeys";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface AdAccountPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | undefined;
  /** Tutti gli ad account (selected e non) visibili all'admin. */
  accounts: MetaAsset[];
  /** Nel wizard resta nello stesso popup e rinvia la pulizia alla conferma delle pagine. */
  embedded?: boolean;
}

/** Stato che Meta dà all'account (1 = attivo). Con gli altri le campagne non partono: va detto prima di sceglierlo. */
function problemaAccount(stato: unknown): "Pagamento da sistemare" | "Disattivato da Meta" | "In verifica" | "Chiuso" | null {
  switch (Number(stato)) {
    case 3: case 8: case 9: return "Pagamento da sistemare";
    case 2: return "Disattivato da Meta";
    case 7: return "In verifica";
    case 100: case 101: return "Chiuso";
    default: return null;
  }
}

export function AdAccountPickerDialog({ open, onOpenChange, companyId, accounts, embedded = false }: AdAccountPickerDialogProps) {
  const t = useT();
  const qc = useQueryClient();
  const [query, setQuery] = useState("");

  const currentSelectedId = accounts.find((a) => a.selected)?.asset_id ?? null;

  // L'account in uso sta in cima, ma si decide all'apertura: spostarlo a ogni clic
  // farebbe scappare la riga appena toccata.
  const [inCima] = useState(currentSelectedId);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [...accounts].sort((a, b) => {
      if ((a.asset_id === inCima) !== (b.asset_id === inCima)) return a.asset_id === inCima ? -1 : 1;
      return (a.asset_name || "").localeCompare(b.asset_name || "");
    });
    if (!q) return list;
    return list.filter(
      (a) =>
        (a.asset_name || "").toLowerCase().includes(q) ||
        (a.asset_id || "").toLowerCase().includes(q),
    );
  }, [accounts, query, inCima]);

  const selectMutation = useMutation({
    mutationKey: ["meta-account-selection", companyId],
    mutationFn: async (assetId: string | null) => {
      if (!companyId) throw new Error("companyId mancante");
      // Un solo account attivo per azienda: azzera tutti, poi attiva lo scelto.
      const { error: clearErr } = await supabase
        .from("meta_assets")
        .update({ selected: false, updated_at: new Date().toISOString() })
        .eq("company_id", companyId)
        .eq("asset_type", "ad_account");
      if (clearErr) throw clearErr;

      if (!assetId) return;

      const { error: setErr } = await supabase
        .from("meta_assets")
        .update({ selected: true, updated_at: new Date().toISOString() })
        .eq("company_id", companyId)
        .eq("asset_type", "ad_account")
        .eq("asset_id", assetId);
      if (setErr) throw setErr;

      // Scelto il proprio, gli account degli altri clienti dell'agenzia
      // spariscono da questa azienda. Per cambiarlo: "Collega con Facebook"
      // li reimporta, con la scelta attuale già spuntata.
      const integrationId = accounts.find((a) => a.asset_id === assetId)?.integration_id;
      if (integrationId && !embedded) {
        try {
          await supabase.functions.invoke("meta-api-proxy", {
            body: { action: "purge-unselected", company_id: companyId, integration_id: integrationId },
          });
        } catch {
          // best-effort: il proxy rifiuta comunque gli account non scelti
        }
      }
    },
    onSuccess: async (_data, assetId) => {
      const name = accounts.find((a) => a.asset_id === assetId)?.asset_name ?? assetId;
      toast.success(assetId ? t("Account pubblicitario attivo: {name}", { name: String(name ?? "") }) : t("Account pubblicitario deselezionato"));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ads-manager-beta", "meta-assets"] }),
        qc.invalidateQueries({ queryKey: queryKeys.metaAds.assetsAll }),
        qc.invalidateQueries({ queryKey: ["meta-ad-accounts", companyId] }),
      ]);
      if (!embedded) onOpenChange(false);
    },
    onError: async (err: unknown) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ads-manager-beta", "meta-assets"] }),
        qc.invalidateQueries({ queryKey: queryKeys.metaAds.assetsAll }),
        qc.invalidateQueries({ queryKey: ["meta-ad-accounts", companyId] }),
      ]);
      toast.error(t("Impossibile cambiare account"), {
        description: err instanceof Error ? err.message : t("Riprova (serve il ruolo amministratore)."),
      });
    },
  });

  const problemaScelto = problemaAccount((accounts.find((a) => a.selected)?.metadata as { account_status?: number } | null)?.account_status);

  const content = (
    <>
        {!embedded && <div>
          <h3 className="flex items-center gap-2 font-medium">
            <Megaphone className="h-4 w-4" />
            {t("Scegli l'account pubblicitario")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t("Le campagne di questa azienda verranno create e monitorate sull'account selezionato. Puoi deselezionarlo premendo di nuovo sul suo nome.")}
          </p>
        </div>}

        {problemaScelto && (
          <p role="alert" className="rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 text-sm text-orange-900">
            {t("Per Facebook l'account scelto ha un problema ({problema}): finché non lo sistemi lì, le campagne restano ferme.", { problema: t(problemaScelto) })}
          </p>
        )}

        {accounts.length > 6 && (
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Cerca per nome o ID account…")}
              className="pl-9"
              autoFocus
            />
          </div>
        )}

        <div className={cn("border rounded-lg divide-y", !embedded && "max-h-[340px] overflow-y-auto")}>
          {filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">{t("Nessun account corrisponde a “{query}”.", { query: String(query ?? "") })}</p>
          ) : (
            filtered.map((account) => {
              const isActive = account.asset_id === currentSelectedId;
              const meta = account.metadata as { currency?: string | null; account_status?: number | null } | null;
              const problema = problemaAccount(meta?.account_status);
              return (
                <button
                  key={account.id}
                  type="button"
                  disabled={selectMutation.isPending}
                  aria-pressed={isActive}
                  onClick={() => selectMutation.mutate(isActive ? null : account.asset_id)}
                  className={cn(
                    "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors",
                    isActive ? "bg-primary/5" : "hover:bg-muted/50",
                    selectMutation.isPending && "opacity-60",
                  )}
                >
                  <div
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                      isActive ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/30",
                    )}
                  >
                    {isActive && <Check className="h-3 w-3" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{account.asset_name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {account.asset_id}
                      {meta?.currency ? ` · ${meta.currency}` : ""}
                    </p>
                  </div>
                  {problema && (
                    <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-900">{t(problema)}</span>
                  )}
                  {isActive && (
                    <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                      {t("Scelto")}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {t("{n} account disponibili", { n: accounts.length })}
            {query && ` · ${t("{n} risultati", { n: filtered.length })}`}
          </span>
          {selectMutation.isPending && (
            <span className="flex items-center gap-1.5">
              <Loader2 className="h-3 w-3 animate-spin" /> {t("Salvataggio…")}
            </span>
          )}
        </div>
    </>
  );

  if (embedded) return <section className="space-y-3" aria-label={t("Account pubblicitario")}>{content}</section>;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader className="sr-only">
          <DialogTitle>{t("Account pubblicitario Meta")}</DialogTitle>
          <DialogDescription>{t("Scegli l’account per le campagne della tua azienda.")}</DialogDescription>
        </DialogHeader>
        {content}
      </DialogContent>
    </Dialog>
  );
}
