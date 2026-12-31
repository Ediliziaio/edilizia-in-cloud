import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Pause, Play } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { FraseInRiga } from "@/components/automazioni/FraseAutomazione";
import { PrimaDiAccendere } from "@/components/automazioni/PrimaDiAccendere";
import { useAutomationBuilder } from "@/hooks/useAutomationBuilder";
import { leggiAutomazione, riassuntoPasso } from "@/lib/automations/fraseAutomazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomeScelto, nomeVoce } from "./catalog/nomiPassi";
import { controllaFlusso } from "./controlliFlusso";
import { ramiSplit, type Grafo } from "./grafoPassi";

type Riga = { id: string; strada?: string; livello: number };

/** I passi uno sotto l'altro, nell'ordine in cui lavorano; chi sta su una strada sa quale. */
export function passiInFila(g: Grafo): Riga[] {
  const righe: Riga[] = [];
  const visti = new Set<string>();
  const segui = (id: string, livello: number, strada?: string) => {
    const n = g.nodes.find((x) => x.id === id);
    if (!n || visti.has(id)) return;
    visti.add(id);
    righe.push({ id, strada, livello });
    const uscite = g.connections.filter((c) => c.from_node_id === id);
    const bivio = n.node_type === "condition" || n.node_type === "split";
    const ordine = n.node_type === "condition" ? ["Sì", "No"] : ramiSplit((n.config_json ?? {}) as Record<string, unknown>);
    if (bivio) uscite.sort((a, b) => ordine.indexOf(a.label ?? "") - ordine.indexOf(b.label ?? ""));
    for (const c of uscite) segui(c.to_node_id, livello + (bivio ? 1 : 0), bivio ? c.label ?? undefined : undefined);
  };
  const veri = g.nodes.filter((n) => (n.node_type as string) !== "note" && (n.config_json as Record<string, unknown> | null)?.item_id !== "note");
  veri.filter((n) => n.node_type === "trigger").forEach((n) => segui(n.id, 0));
  veri.forEach((n) => segui(n.id, 0));
  return righe;
}

/** Dal telefono un'automazione si legge, si mette in pausa e si guarda com'è andata. Il disegno si cambia da computer o tablet. */
export function AutomazioneDalTelefono({ flowId, elenco }: { flowId: string; elenco: string }) {
  const t = useT();
  const { flow, nodes, connections, letto, erroreLettura, rileggi, togglePublish, updateFlowMutation, effectiveCompany } = useAutomationBuilder(flowId);
  const [conferma, setConferma] = useState(false);
  const companyId = effectiveCompany?.id;
  const esiti = useQuery({
    queryKey: ["step-results", companyId, flowId], enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("flow_step_results", { p_company: companyId!, p_flow: flowId });
      if (error) throw error;
      return data;
    },
  });
  const g: Grafo = { nodes, connections };
  const pronta = letto && !!flow;
  const accesa = flow?.status === "published";
  const frase = leggiAutomazione(nodes, connections, t);
  const errori = pronta ? controllaFlusso(g, t) : [];
  const mancano = errori.filter((e) => e.tipo === "errore").map((e) => `${e.nodeLabel}: ${e.messaggio}`);
  const stato = accesa ? t("Accesa") : flow?.status === "archived" ? t("Archiviata") : t("Spenta");

  return (
    <div className="mx-auto max-w-xl space-y-4 p-4 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
      <Link to={elenco} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground"><ArrowLeft className="h-4 w-4" />{t("Automazioni")}</Link>
      {erroreLettura ? (
        <div role="alert" className="space-y-3 text-sm text-destructive"><p>{t("L'automazione non è stata letta.")}</p><Button variant="outline" onClick={() => rileggi()}>{t("Riprova")}</Button></div>
      ) : !pronta ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("Caricamento...")}</p>
      ) : (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="break-words text-lg font-semibold leading-tight">{flow.name}</h1>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground"><span aria-hidden="true" className={`h-2 w-2 rounded-full ${accesa ? "bg-emerald-500" : "bg-muted-foreground"}`} />{stato}</p>
            </div>
            {flow.status !== "archived" && (
              <Button className="h-11 shrink-0" variant={accesa ? "outline" : "default"} disabled={updateFlowMutation.isPending} onClick={() => (accesa ? void togglePublish() : setConferma(true))}>
                {accesa ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}{accesa ? t("Metti in pausa") : t("Accendi")}
              </Button>
            )}
          </div>
          <p className="text-[15px] leading-6"><FraseInRiga frase={frase} /></p>
          <section>
            <h2 className="text-sm font-semibold">{t("I passi")}</h2>
            <p className="text-xs text-muted-foreground">{esiti.isError ? t("Gli esiti non sono stati letti.") : t("Com'è andata negli ultimi 30 giorni.")}</p>
            <ol className="mt-1 divide-y">
              {passiInFila(g).map(({ id, strada, livello }) => {
                const n = nodes.find((x) => x.id === id)!;
                const voce = String((n.config_json as Record<string, unknown> | null)?.item_id ?? "");
                const e = esiti.data?.find((x) => x.node_id === id);
                const guasto = errori.find((x) => x.nodeId === id && x.tipo === "errore");
                const riassunto = riassuntoPasso(n, t);
                const suo = nomeScelto(voce, n.label);
                // «Se città è Verona», «Aspetta 3 giorni»: il riassunto è già il nome del passo.
                const parola = n.node_type === "condition" ? t("Se") : n.node_type === "delay" ? t("Aspetta") : "";
                const intero = !suo && !guasto && parola && riassunto ? `${parola} ${riassunto}` : "";
                const riga = guasto?.messaggio ?? (intero ? "" : riassunto);
                return (
                  <li key={id} className="py-3" style={{ paddingLeft: Math.min(livello, 3) * 16 }}>
                    {strada && <p className="text-xs font-medium text-orange-700 dark:text-orange-300">{t("Strada {strada}", { strada: t(strada) })}</p>}
                    <p className="text-sm font-medium">{intero || (suo ?? t(nomeVoce(voce)))}</p>
                    {riga && <p className={`break-words text-sm ${guasto ? "text-orange-700 dark:text-orange-300" : "text-muted-foreground"}`}>{riga}</p>}
                    {e && Number(e.ok) + Number(e.errors) > 0 && (
                      <p className="text-xs tabular-nums text-muted-foreground">{t("{n} riusciti", { n: Number(e.ok) })}{Number(e.errors) > 0 && <span className="text-destructive"> · {t("{n} non riusciti", { n: Number(e.errors) })}</span>}</p>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
          {flow.draft_graph && <p className="text-sm">{t("Stai guardando una bozza. Le modifiche non sono ancora pubblicate.")}</p>}
          <p className="border-t pt-3 text-xs text-muted-foreground">{t("I passi si cambiano da computer o tablet.")}</p>
          <PrimaDiAccendere aperta={conferma} onChiudi={() => setConferma(false)} nome={flow.name} frase={frase} mancano={mancano} onAccendi={() => { setConferma(false); void togglePublish(); }} />
        </>
      )}
    </div>
  );
}
