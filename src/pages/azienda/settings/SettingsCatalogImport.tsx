/**
 * Sprint C — Catalogo Esteso
 * Pagina «Importa» del Listino — combina wizard Excel/CSV e PDF con l'AI.
 *
 * Rotta: /azienda/impostazioni/listino/import
 *
 * Il titolo della pagina («Listino») lo mette il layout: qui il titolo è un `<h2>`. Le voci del primo menu dicono dove
 * vanno i dati (catalogo articoli, prodotti del Listino, manodopera e servizi: vedi `destinazioniImport.ts`).
 */
import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Upload, Sparkles } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { ListinoImportWizard } from "@/components/listino-import/ListinoImportWizard";
import { ListinoAIImport } from "@/components/listino-import/ListinoAIImport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useListinoAuthorization } from "@/hooks/useListinoAuthorization";

export default function SettingsCatalogImport() {
  const t = useT();
  // ?tab=ai: dal listino, «Listino fornitore in PDF» apriva la scheda dell'Excel.
  const [parametri] = useSearchParams();
  const [tab, setTab] = useState<"manual" | "ai">(() => (parametri.get("tab") === "ai" ? "ai" : "manual"));
  // «Importare listino» negata (o «Creare voce», che l'importazione usa): la pagina lo dice e non importa.
  const listino = useListinoAuthorization();
  if (!listino.loading && !(listino.importa && listino.crea)) {
    return (
      <div role="alert" className="max-w-xl rounded-md border p-4 text-sm">
        <p className="font-medium">{t("Importazione del listino non consentita")}</p>
        <p className="mt-1 text-muted-foreground">{t("Il titolare ti ha tolto l'importazione del listino. Chiedila a lui se ti serve.")}</p>
        <Button asChild variant="ghost" className="mt-2"><Link to="/azienda/impostazioni/listino"><ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" /> {t("Torna al listino")}</Link></Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{t("Importa da Excel, CSV o PDF")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("Scegli cosa stai importando: dove finiscono i dati dipende da questa scelta.")}
          </p>
        </div>
        <Button asChild variant="ghost">
          <Link to="/azienda/impostazioni/listino">
            <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" /> {t("Torna al listino")}
          </Link>
        </Button>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as "manual" | "ai")}>
        <TabsList>
          <TabsTrigger value="manual">
            <Upload className="h-4 w-4 mr-2" aria-hidden="true" /> {t("Excel o CSV")}
          </TabsTrigger>
          <TabsTrigger value="ai">
            <Sparkles className="h-4 w-4 mr-2" aria-hidden="true" /> {t("PDF con l'AI")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="manual" className="mt-4">
          <ListinoImportWizard />
        </TabsContent>
        <TabsContent value="ai" className="mt-4">
          <ListinoAIImport />
        </TabsContent>
      </Tabs>

      <p className="max-w-5xl text-xs text-muted-foreground">
        {t("Excel o CSV: scarica il modello e compila le colonne con l'asterisco; i campi personalizzati si configurano in Impostazioni → Campi personalizzati. PDF: funziona meglio con listini a tabelle; l'AI mostra sempre un'anteprima che puoi correggere prima di importare.")}
      </p>
    </div>
  );
}
