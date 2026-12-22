import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BloccoCopia } from "@/components/integrations/ConnettoreAiPopup";
import { comandoClaudeCode, configClaudeDesktop } from "@/lib/aiConnector";
import { curlExample } from "@/lib/platformApi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Dove si incolla la chiave: gli stessi comandi con la chiave vera (appena creata) o col segnaposto (guida). */
export function IstruzioniChiave({ chiave }: { chiave: string }) {
  const t = useT();
  return (
    <Tabs defaultValue="code" className="min-w-0">
      <TabsList className="grid w-full grid-cols-3">
        <TabsTrigger value="code" className="px-1 text-xs sm:text-sm">Claude Code</TabsTrigger>
        <TabsTrigger value="desktop" className="px-1 text-xs sm:text-sm">Claude Desktop</TabsTrigger>
        <TabsTrigger value="altro" className="px-1 text-xs sm:text-sm">{t("Altro programma")}</TabsTrigger>
      </TabsList>
      <TabsContent value="code" className="mt-3 space-y-2">
        <p className="text-xs text-muted-foreground">{t("Incolla questo comando nel terminale (una volta):")}</p>
        <BloccoCopia testo={comandoClaudeCode(chiave)} />
      </TabsContent>
      <TabsContent value="desktop" className="mt-3 space-y-2">
        <p className="text-xs text-muted-foreground">
          {t("Claude Desktop → Impostazioni → Sviluppatore → Modifica config. Aggiungi (serve Node.js sul computer):")}
        </p>
        <BloccoCopia testo={configClaudeDesktop(chiave)} />
      </TabsContent>
      <TabsContent value="altro" className="mt-3 space-y-2">
        <p className="text-xs text-muted-foreground">
          {t("Il programma deve parlare il protocollo MCP. Questa prova chiede l'elenco degli strumenti che la chiave può usare:")}
        </p>
        <BloccoCopia testo={curlExample(chiave)} />
      </TabsContent>
    </Tabs>
  );
}
