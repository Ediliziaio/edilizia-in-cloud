import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { BloccoCopia } from "@/components/integrations/ConnettoreAiPopup";
import { IstruzioniChiave } from "@/components/api/IstruzioniChiave";
import { API_SCOPE_GROUPS, PERMESSI_SENSIBILI } from "@/types/apiKeys";
import { MCP_ENDPOINT } from "@/lib/aiConnector";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Come si usa davvero una chiave: il collegamento MCP (edge function platform-mcp).
 *
 * Fino al 22/12/2026 qui c'era la bozza di un'API REST su api.ediliziaincloud.com, un dominio che non esiste.
 * Le risposte d'errore sono quelle che il server dà: se cambiano in platform-mcp/index.ts vanno cambiate qui.
 */
export function ApiDocsTab() {
  const t = useT();
  const errori: { codice: string; motivo: string; rimedio: string }[] = [
    { codice: "401", motivo: t("Chiave mancante o sbagliata, oppure collegamento non più autorizzato"), rimedio: t("Controlla di averla copiata tutta. Se è giusta, guarda nell'elenco se è segnata come ferma.") },
    { codice: "403", motivo: t("Chiave revocata o scaduta"), rimedio: t("Creane una nuova e aggiornala dove la usavi.") },
    { codice: "200", motivo: t("La risposta contiene un errore scritto per esteso"), rimedio: t("Succede se manca un permesso, un dato non è valido o hai raggiunto un limite di richieste: il testo dice quale.") },
  ];
  return (
    <div className="space-y-4">
      <section className="min-w-0 space-y-3 rounded-lg border bg-card p-4">
        <h3 className="font-medium">{t("Collegare un programma")}</h3>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>{t("Crea una chiave dalla scheda «Chiavi» e copiala: si vede una volta sola.")}</li>
          <li>{t("Mettila al posto di LA_TUA_CHIAVE in uno di questi esempi.")}</li>
          <li>{t("Fai una domanda di prova, per esempio «quante commesse aperte ho?», e controlla la scheda «Utilizzo».")}</li>
        </ol>
        <IstruzioniChiave chiave="LA_TUA_CHIAVE" />
        <BloccoCopia testo={MCP_ENDPOINT} etichetta={t("Indirizzo del collegamento")} />
        <p className="text-xs text-muted-foreground">
          {t("Claude sul sito e ChatGPT non usano le chiavi: si collegano da")}{" "}
          <Link to="/azienda/impostazioni/integrazioni" className="text-primary underline">{t("Integrazioni")}</Link>.
        </p>
      </section>

      <section className="space-y-3 rounded-lg border bg-card p-4">
        <h3 className="font-medium">{t("Cosa apre ogni permesso")}</h3>
        <div className="divide-y">
          {API_SCOPE_GROUPS.map((g) => (
            <div key={g.id} className="grid gap-1 py-2 first:pt-0 last:pb-0 sm:grid-cols-[11rem_1fr]">
              <p className="text-sm font-medium">{t(g.label)}</p>
              <ul className="space-y-1">
                {g.scopes.map((s) => (
                  <li key={s.id} className="text-sm">
                    {t(s.label)}
                    {PERMESSI_SENSIBILI.has(s.id) && (
                      <Badge variant="outline" className="ml-2 border-amber-400 text-xs text-amber-700 dark:text-amber-400">{t("agisce davvero")}</Badge>
                    )}
                    <span className="block text-xs text-muted-foreground">{t(s.description)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t("Chi può modificare una sezione può anche leggerla.")}</p>
      </section>

      <section className="space-y-3 rounded-lg border bg-card p-4">
        <h3 className="font-medium">{t("Se non risponde")}</h3>
        <div className="divide-y">
          {errori.map((e) => (
            <div key={e.codice} className="flex gap-3 py-2 first:pt-0 last:pb-0">
              <Badge variant="secondary" className="h-fit font-mono">{e.codice}</Badge>
              <div className="min-w-0 text-sm">
                <p>{e.motivo}</p>
                <p className="text-xs text-muted-foreground">{e.rimedio}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
