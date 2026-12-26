/**
 * Preventivatore Verticalizzato Serramentisti — Catalogo listino.
 *
 * Area → tipologia → linea → prodotti (vedi FamilyCatalog e
 * lib/listino/lineeListino). Qui solo la guida (che sta nella barra del catalogo) e il dialog
 * delle tipologie; barra, navigazione e azioni stanno nel catalogo.
 *
 * Il titolo della pagina («Listino») lo mette il layout: qui non c'è un secondo titolo.
 *
 * Permessi: lo vede chi ha «Listino & Prezzi» in visualizzazione, lo modifica chi ce l'ha in modifica
 * (gli amministratori hanno tutto). Aree e tipologie le gestisce solo l'amministratore.
 */

import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FamilyCatalog } from "@/components/listino/FamilyCatalog";
import { MaterialiListino } from "@/components/listino/MaterialiListino";
import { useMaterialiListino } from "@/hooks/useMaterialiListino";
import { useFamilies } from "@/hooks/useFamilies";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { MacroCategorieManager } from "@/components/listino/MacroCategorieManager";
import { ListinoGuide } from "@/components/listino/ListinoGuide";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { FolderTree, ShieldAlert } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useListinoAuthorization } from "@/hooks/useListinoAuthorization";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function SettingsCatalog() {
  const t = useT();
  const [showCategorieDialog, setShowCategorieDialog] = useState(false);
  const [parametri, setParametri] = useSearchParams();
  const { role, effectiveCompany } = useAuth();
  const permissions = usePermissions();
  // 13/7/2026: la pagina rispetta il permesso Impostazioni dedicato (prima solo ruolo admin,
  // e il toggle dato dall'admin non apriva nulla). Modifica ⇒ tutte le azioni; Visualizza ⇒ accesso.
  // Le azioni di «Listino e prezzi»: un «nega» toglie la pagina (consultare) o le modifiche.
  const azioniListino = useListinoAuthorization();
  const isAdmin = (role === "company_admin" || role === "super_admin" || permissions.canEditSettingsPricing) && azioniListino.modifica;
  const canView = (isAdmin || permissions.canViewSettingsPricing || role === "company_admin" || role === "super_admin" || permissions.canEditSettingsPricing) && azioniListino.read;
  const materiali = useMaterialiListino(!!canView);
  const { families, isLoading: caricamentoProdotti } = useFamilies({ includeInactive: true });
  const tab = parametri.get("tab") === "materiali" ? "materiali"
    : !parametri.has("tab") && !parametri.has("area") && !caricamentoProdotti && families.length === 0 && !!materiali.data?.length ? "materiali" : "prodotti";
  // Crea e cancella tipologie solo l'amministratore: è la regola del database, e
  // con il solo permesso sui prezzi i bottoni del dialog davano un errore.
  const gestoreTipologie = role === "company_admin" || role === "super_admin";

  if (!canView) {
    return (
      <Card className="max-w-xl mx-auto mt-8">
        <CardContent
          className="py-10 flex flex-col items-center gap-4 text-center"
          role="alert"
          aria-live="polite"
        >
          <ShieldAlert className="h-12 w-12 text-orange-500" aria-hidden="true" />
          <div>
            <p className="font-medium">{t("Accesso riservato")}</p>
            <p className="text-sm text-muted-foreground mt-1">
              {t("Il listino lo vede chi ha il permesso «Listino & Prezzi». Chiedilo al titolare.")}
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <ErrorBoundary title={t("Errore nel listino")}>
        <Tabs value={tab} onValueChange={value => setParametri(prima => { const dopo = new URLSearchParams(prima); dopo.set("tab", value); return dopo; }, { replace: true })}>
          <TabsList><TabsTrigger value="prodotti">{t("Prodotti e varianti")}</TabsTrigger><TabsTrigger value="materiali">{t("Materiali e servizi")}{materiali.data ? ` (${materiali.data.length})` : ""}</TabsTrigger></TabsList>
          <TabsContent value="prodotti"><FamilyCatalog
            onGestisciTipologie={gestoreTipologie ? () => setShowCategorieDialog(true) : undefined}
            guida={<ListinoGuide />}
          /></TabsContent>
          <TabsContent value="materiali">
            {materiali.isLoading ? <p className="py-8 text-sm">{t("Caricamento materiali…")}</p> : materiali.isError ? <div role="alert" className="space-y-3 py-6"><p>{t("Non è stato possibile caricare i materiali.")}</p><Button variant="outline" onClick={() => void materiali.refetch()}>{t("Riprova")}</Button></div>
              : <MaterialiListino key={effectiveCompany?.id} righe={materiali.data ?? []} puoModificare={!!isAdmin} />}
          </TabsContent>
        </Tabs>
      </ErrorBoundary>

      <Dialog open={showCategorieDialog} onOpenChange={setShowCategorieDialog}>
        <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-start gap-3">
              <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-orange-500 to-eic-amber flex items-center justify-center shrink-0 shadow-sm">
                <FolderTree className="h-4.5 w-4.5 text-white" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <DialogTitle>{t("Tipologie del listino")}</DialogTitle>
                <DialogDescription>
                  {t("Ogni tipologia (serramenti, tapparelle, inverter…) appartiene a un'area, e l'area decide in quale preventivatore compaiono i suoi prodotti.")}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <MacroCategorieManager />
        </DialogContent>
      </Dialog>
    </div>
  );
}
