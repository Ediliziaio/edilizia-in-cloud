import { forecastProbability, giorniChiusura } from "@/lib/reporting/commercialPerformanceReport";
import { richiamo, oraRoma } from "@/components/opportunities/regolePopup";
import { enrichCommercialOpportunities } from "@/lib/commercial/api";

import { ChevronDown, Handshake, PhoneForwarded } from "lucide-react";
import { Attesa, BarreConfronto, DatoNonLetto, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { SceltaConConto, TABELLA_REPORT, importoReport } from "@/components/reporting/PezziReport";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { usePercorsoArea } from "@/hooks/useAreaNavigate";
import { differenceInCalendarDays, parseISO, format, subDays } from "date-fns";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { gruppiPipeline, ordinaPriorita, leggiReport, type RigaPipeline } from "@/lib/reporting/reportRows";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const Scheda = lazy(() => import("./SchedaReport"));
type Riga = RigaPipeline & { pipeline_id?: string; value_visible?: boolean; probability?:number|null; fase?:{win_probability:number|null}|null; name: string; contact_id: string | null };
/** Una somma a cui manca un importo riservato è «—» tutta: parziale sembrerebbe quella vera. */
const totale = (rows: Riga[], peso: (r: Riga) => number = () => 1) => importoReport(rows.some((r) => r.value_visible === false) ? null : rows.reduce((n, r) => n + Math.round(r.value * 100 * peso(r)), 0));
const probabilita = (r: Riga) => forecastProbability({ probability: r.probability, stage_win_probability: r.fase?.win_probability });

export function usePipelineOggi(companyId?: string | null, pipelineId?: string | null, agentId?: string, team?: Set<string>, chiamate?: {operatore?:string}) {
  const { user, role, viewAsUserId } = useAuth();
  const permessi = usePermissions();
  const enabled = !!companyId && !!user && permessi.canViewMarketingOpportunities && !permessi.isLoading && !permessi.loadError;
  const query = useQuery({
    queryKey: ["pipeline-oggi", user?.id, role, viewAsUserId, companyId, pipelineId, agentId, chiamate?.operatore],
    enabled, staleTime: 60000,
    queryFn: async () => enrichCommercialOpportunities(await leggiReport<Riga>((da,a) => {
      let q = supabase.from("marketing_opportunities")
        .select("id,pipeline_id,name,contact_id,value,assigned_to,next_action,next_action_date,expected_close_date,last_activity_at,created_at,probability,fase:marketing_pipeline_stages!marketing_opportunities_stage_id_fkey(win_probability)")
        .eq("company_id", companyId!).eq("status","open").is("deleted_at", null);
      if (pipelineId) q = q.eq("pipeline_id",pipelineId);
      if (agentId) q = q.eq("assigned_to",agentId);
      if (chiamate?.operatore) q = q.eq("call_center_id",chiamate.operatore);
      return q.order("id").range(da,a);
    }),companyId!)
  });
  const oggi = new Date();
  const dati = enabled && query.data && !query.isError ? gruppiPipeline(query.data, format(oggi,"yyyy-MM-dd"),
    format(subDays(oggi,14),"yyyy-MM-dd"), agentId ? undefined : team) : null;
  if (dati && chiamate) {
    const [giorno,ora]=oraRoma(oggi.getTime());
    const telefonate=dati.tutte.filter(r=>richiamo(r.next_action ?? ""));
    const oraDi=(r:Riga)=>r.next_action?.split(" · ")[1]?.slice(0,5) ?? "";
    dati.gruppi={
      "Richiami scaduti":telefonate.filter(r=>r.next_action_date && (r.next_action_date < giorno || (r.next_action_date===giorno && !!oraDi(r) && oraDi(r)<ora))),
      "Oggi":telefonate.filter(r=>r.next_action_date===giorno && (!oraDi(r) || oraDi(r)>=ora)),
      "Prossimi":telefonate.filter(r=>r.next_action_date && r.next_action_date>giorno),
      "Senza data":telefonate.filter(r=>!r.next_action_date),
    };
  }
  return { silvio:permessi.canViewMarketingAiAgent, chiamate, azienda: permessi.canViewMarketingContacts ? companyId : undefined, enabled, dati, team: !!team && !agentId, retry: query.refetch, error: query.isError, contatti: permessi.canViewMarketingContacts };
}

function LinkContatto({ id, nome }: { id: string; nome: string }) {
  const percorso = usePercorsoArea();
  return <Link className="font-medium text-foreground hover:underline" to={percorso("/azienda/marketing/contatti/" + id)}>{nome}</Link>;
}

/** Le trattative aperte adesso, in gruppi: un clic su un gruppo mostra le sue righe. Nel call center, i richiami da fare. */
export function PipelineOggi({ stato }: { stato: ReturnType<typeof usePipelineOggi> }) {
  const t = useT();
  const [apri, scheda] = useState("");
  const [filtroNome, cerca] = useState("");
  const [selezione, scegli] = useState("");
  const [limite, mostra] = useState(10);
  const [previsione, setPrevisione] = useState(false);
  if (!stato.enabled) return null;
  const titolo = stato.chiamate ? t("Richiami da fare") : t("Trattative aperte oggi");
  const icona = stato.chiamate ? PhoneForwarded : Handshake;
  if (stato.error) return <Pannello icona={icona} titolo={titolo} tinta="oro"><DatoNonLetto testo={t("Le trattative non sono arrivate: non vuol dire che non ce ne sono.")} onRiprova={() => void stato.retry()} /></Pannello>;
  if (!stato.dati) return <Pannello icona={icona} titolo={titolo} tinta="oro"><Attesa righe={3} /></Pannello>;

  const { gruppi, senza, fuori, tutte } = stato.dati;
  const liste: Record<string, Riga[]> = { ...gruppi, "Senza venditore": senza, ...(stato.team ? { "Altri assegnatari": fuori } : {}) };
  if (!stato.chiamate) {
    for (const n of [7, 15, 30, 60]) liste[`Ferme da almeno ${n} giorni`] = gruppi.Aperte.filter((r) => differenceInCalendarDays(new Date(), parseISO(r.last_activity_at || r.created_at)) >= n);
    for (const n of [30, 60, 90]) liste[`Entro ${n} giorni`] = gruppi.Aperte.filter((r) => { const d = giorniChiusura(r.expected_close_date, new Date()); return d !== null && d >= 0 && d <= n; });
    liste["Senza chiusura prevista"] = gruppi.Aperte.filter((r) => !r.expected_close_date);
  }
  const elenco = ordinaPriorita((liste[selezione] ?? []).filter((r) => [r.name, r.next_action].join(" ").toLowerCase().includes(filtroNome.trim().toLowerCase())), format(new Date(), "yyyy-MM-dd"));
  if (stato.chiamate) elenco.sort((a, b) => [a.next_action_date, a.next_action].join(" ").localeCompare([b.next_action_date, b.next_action].join(" ")));
  const scelta = tutte.find((r) => r.id === apri);
  const gruppo = (nomi: string[]) => (
    <SceltaConConto voci={nomi.map((id) => ({ id, nome: t(id), conta: liste[id].length }))} scelta={selezione}
      onScegli={(id) => { scegli(id === selezione ? "" : id); cerca(""); mostra(10); }} />
  );
  const chiediASilvio = () => window.dispatchEvent(new CustomEvent("silvio:open-chat", { detail: { draft: [
    "Suggeriscimi tre azioni commerciali in ordine di priorità. Usa solo questi conteggi, che possono sovrapporsi.",
    "Aperte " + gruppi.Aperte.length, "Senza azione " + gruppi["Senza azione"].length,
    "Azioni scadute " + gruppi["Azioni scadute"].length, "Chiusure scadute " + gruppi["Chiusura scaduta"].length,
    "Senza venditore " + senza.length, "Ferme da oltre 14 giorni " + gruppi["Ferme da oltre 14 giorni"].length,
  ].join(". ") } }));

  return (
    <Pannello icona={icona} titolo={titolo} tinta="oro"
      nota={stato.chiamate ? t("trattative con una telefonata in programma") : t("situazione di adesso, non del periodo")}
      azione={!stato.chiamate && stato.silvio && <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={chiediASilvio}>{t("Chiedi a Silvio")}</Button>}>
      <div className="space-y-3 text-sm">
        {stato.chiamate ? gruppo(Object.keys(gruppi)) : (
          <>
            <p className="text-sm"><strong className="text-lg tabular-nums">{totale(gruppi.Aperte)}</strong> <span className="text-muted-foreground">{t("in {n} trattative", { n: gruppi.Aperte.length })}</span></p>
            {gruppo(["Aperte", "Priorità", "Azioni scadute", "Senza azione", "Azione senza data", "Ferme da oltre 14 giorni", "Chiusura scaduta", "Senza chiusura prevista", "In agenda oggi", "Programmate", "Senza venditore", ...(stato.team ? ["Altri assegnatari"] : [])])}
          </>
        )}

        {selezione && liste[selezione] && (
          <div aria-live="polite" className="border-t pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p><strong>{t(selezione)}</strong> <span className="text-muted-foreground">{elenco.length} · {totale(elenco)}</span></p>
              <Input type="search" value={filtroNome} aria-label={t("Cerca opportunità o azione")} placeholder={t("Cerca opportunità o azione")} onChange={(e) => { cerca(e.target.value); mostra(10); }} className="h-8 w-full text-xs sm:w-64" />
            </div>
            {elenco.length === 0 ? <Vuoto>{t("Nessuna trattativa in questo gruppo.")}</Vuoto> : (
              <div className={TABELLA_REPORT}>
                <table className="mt-1 w-full text-sm">
                  <tbody>{elenco.slice(0, limite).map((r) => (
                    <tr key={r.id} className="border-b border-border/60 last:border-0 [&_td]:pr-3">
                      <td>{r.contact_id && stato.contatti ? <LinkContatto id={r.contact_id} nome={r.name} /> : r.name}</td>
                      <td className="text-muted-foreground">{r.next_action || t("Nessuna azione prevista")}</td>
                      <td className="tabular-nums text-muted-foreground">{r.next_action_date?.slice(0, 10).split("-").reverse().join("/")}</td>
                      <td className="text-right font-semibold tabular-nums">{totale([r])}</td>
                      {stato.azienda && <td className="text-right"><Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => scheda(r.id)}>{t("Apri trattativa")}</Button></td>}
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
            {elenco.length > limite && <Button variant="outline" size="sm" className="mt-2" onClick={() => mostra(limite + 20)}>{t("Mostra altre")}</Button>}
          </div>
        )}

        {!stato.chiamate && (
          <div className="border-t pt-2">
            <button type="button" aria-expanded={previsione} onClick={() => setPrevisione(!previsione)} className="flex items-center gap-1.5 rounded-md text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <ChevronDown aria-hidden="true" className={cn("h-3.5 w-3.5 transition-transform", previsione && "rotate-180")} />{t("Cosa può chiudersi nei prossimi 90 giorni, e cosa è fermo")}
            </button>
            {previsione && (
              <div className="mt-2.5 space-y-3">
                <BarreConfronto righe={[30, 60, 90].map((n) => {
                  const righe = liste[`Entro ${n} giorni`], nascosto = righe.some((r) => r.value_visible === false);
                  return { id: String(n), nome: t(`Entro ${n} giorni`), valore: nascosto ? 0 : righe.reduce((s, r) => s + r.value * probabilita(r), 0), testo: totale(righe, probabilita), nota: t("su {totale} aperti", { totale: totale(righe) }) };
                })} />
                <p className="text-xs text-muted-foreground">{t("Ogni trattativa conta per la sua probabilità di chiudersi. Restano fuori quelle con la chiusura scaduta o senza data.")}</p>
                {gruppo([...[30, 60, 90].map((n) => `Entro ${n} giorni`), ...[7, 15, 30, 60].map((n) => `Ferme da almeno ${n} giorni`)])}
              </div>
            )}
          </div>
        )}
      </div>
      {scelta && stato.azienda && <Suspense fallback={null}><Scheda key={scelta.id} azienda={stato.azienda} id={scelta.id} chiudi={() => scheda("")} /></Suspense>}
    </Pannello>
  );
}
