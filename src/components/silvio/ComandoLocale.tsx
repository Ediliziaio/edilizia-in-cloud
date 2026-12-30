import { useContext } from "react";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { AssistenzaApp } from "@/lib/navigazione/assistenzaApp";
import { comandoLocale } from "@/lib/silvio/comandiLocali";

export function ComandoLocale({ testo, apri }: { testo: string; apri: (url: string | null, mostra?: boolean) => void }) {
  const supporto = useContext(AssistenzaApp);
  const t = useT();
  const p = usePermissions();
  const piano = useSubscriptionLimits({ includeUsageCounts: false });
  const accesso = useFeatureFlags();
  if (p.isLoading || p.loadError || accesso.isLoading || piano.isLoading) return null;
  const ordini = p.canViewOrders && piano.isModuleEnabled("orders");
  const comando = comandoLocale(testo, {
    scadenze: p.canViewScadenzario && accesso.getFeatureAccessLevel("fatturazione") !== "disabled",
    automazioni: p.canViewAutomazioni,
    ordini, creazione: ordini && p.canEditOrders && !p.solaLettura,
    attivita: p.isAdmin || p.canViewTeamTasks, assistenza: !!supporto,
  });
  if (!comando) return null;
  const prepara = comando.id === "orders.prepare" || comando.id === "tasks.prepare";
  return <><button type="button" className="mb-2 w-full rounded-lg border px-3 py-2 text-left text-sm hover:bg-muted"
    onClick={() => { apri(comando.url); if (!comando.url) supporto?.apri(); }}>
    <strong>{t(comando.nome)}</strong> · {t("Apri senza inviare il messaggio e senza usare crediti AI")}
  </button>
  {prepara && <div className="mb-2 flex items-start gap-4 text-sm">
    <details><summary className="cursor-pointer">Spiegami</summary>
      {comando.id === "orders.prepare" ? "Scegli cliente e cantiere, poi controlla importi e rate prima di salvare." : "Crea un’attività e verifica a chi è assegnata e quando scade."}
    </details>
    <button className="shrink-0 underline" type="button" onClick={() => apri(comando.url, true)}>Mostrami dove</button>
  </div>}
  {comando.id === "flows.open" && <button type="button" className="mb-2 min-h-11 underline"
    onClick={() => apri(comando.url, true)}>Mostrami le automazioni senza avviarle</button>}</>;
}
