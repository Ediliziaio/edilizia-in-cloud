/** Cosa manca o non torna in un'automazione, passo per passo, in parole semplici. Solo lettura. */
import { filterErrors, automationTriggerConfigErrors } from "../../../supabase/functions/_shared/automationFilters";
import { actionConfigErrors, conditionConfigErrors, delayConfigErrors, graphHasCycle } from "../../../supabase/functions/_shared/automationValidation";
import { campiObbligatoriMancanti, emailSenzaOggettoOTesto, TRIGGER_MAP } from "@/lib/flow-node-catalog";
import { connectionsToEdges, nodesToReactFlow } from "./hooks/useFlowAdapter";
import { nomeScelto, nomeVoce } from "./catalog/nomiPassi";
import type { WorkflowError } from "./panels/WorkflowErrorsPanel";
import { daQuiInPoi, type Grafo } from "./grafoPassi";

type Traduci = (frase: string, valori?: Record<string, string | number>) => string;
const TOCCA_CONTATTO = [["contatto_aggiornato", "contact_updated", "tag_aggiunto", "tag_rimosso"], ["aggiorna_campo", "update_field", "update_contact", "aggiungi_tag", "rimuovi_tag", "add_tag", "remove_tag"]];
const TOCCA_TRATTATIVA = [["opportunita_stage_cambiato", "pipeline_stage_change", "opportunity_updated", "opportunita_aggiornata"], ["sposta_opportunita", "move_opportunity", "aggiorna_campo", "update_field"]];

export function controllaFlusso(g: Grafo, t: Traduci): WorkflowError[] {
  const errori: WorkflowError[] = [];
  const passi = nodesToReactFlow(g.nodes).filter((n) => n.type !== "note" && n.type !== "end");
  const archi = connectionsToEdges(g.connections);
  const partenze = passi.filter((n) => n.type === "trigger" && n.data.itemId);
  const operativi = passi.filter((n) => n.type !== "trigger");
  const generale = (tipo: WorkflowError["tipo"], messaggio: string) => errori.push({ nodeId: "", nodeLabel: t("Automazione"), tipo, messaggio });

  if (!passi.length) { generale("errore", t("Scegli da cosa parte e aggiungi almeno un passo.")); return errori; }
  if (!partenze.length) generale("avviso", t("Non ha una partenza: comincia solo quando un'altra automazione ci manda qualcuno."));
  if (!operativi.length) generale("errore", t("Aggiungi almeno un'azione dopo la partenza."));
  if (graphHasCycle(archi)) generale("errore", t("Un collegamento torna a un passo precedente: le azioni si ripeterebbero senza fine."));
  if (partenze.length > 1) generale("avviso", t("Ci sono più partenze: controlla che non facciano entrare la stessa persona due volte."));
  const usa = (voci: string[], tra: typeof passi) => tra.some((n) => voci.includes(String(n.data.itemId)));
  if ([TOCCA_CONTATTO, TOCCA_TRATTATIVA].some(([da, a]) => usa(da, partenze) && usa(a, operativi))) {
    generale("avviso", t("La partenza e un passo toccano gli stessi dati: controlla le condizioni, altrimenti può ripartire di continuo."));
  }

  const raggiunti = new Set<string>();
  const isolate = new Set<string>();
  const validi = new Set(passi.map(n => n.id));
  const percorso = { nodes: g.nodes, connections: g.connections.filter(c => validi.has(c.from_node_id) && validi.has(c.to_node_id)) };
  for (const p of partenze) {
    const visitati = daQuiInPoi(percorso, p.id);
    if (!operativi.some(n => visitati.has(n.id))) isolate.add(p.id);
    visitati.forEach(id => raggiunti.add(id));
  }
  for (const n of passi) {
    const dati = n.data as Record<string, any>;
    const id = String(dati.itemId ?? "");
    const nome = nomeScelto(id, dati.label) ?? t(nomeVoce(id));
    const metti = (tipo: WorkflowError["tipo"], grezzo: string, mancante?: boolean) => {
      const messaggio = grezzo === "Configura almeno un criterio per la condizione." ? t("Scegli cosa controllare.") : grezzo;
      if (!errori.some((e) => e.nodeId === n.id && e.messaggio === messaggio)) errori.push({ nodeId: n.id, nodeLabel: nome, tipo, messaggio, mancante });
    };
    if (n.type === "trigger" && !id) { metti("errore", t("Scegli da cosa parte.")); continue; }
    if (n.type === "action" && !id) metti("errore", t("Scegli cosa deve fare questo passo."));

    const mancano = campiObbligatoriMancanti(id, dati);
    if (mancano.length) metti("errore", t("Manca: {campi}.", { campi: mancano.map((f) => t(f.label)).join(", ") }), true);
    else if (n.type === "action" && emailSenzaOggettoOTesto(id, dati)) metti("errore", t("Manca: {campi}.", { campi: t("oggetto o testo dell'email") }), true);

    if (n.type === "trigger") automationTriggerConfigErrors(dati).forEach((m) => metti("errore", m));
    filterErrors(dati.trigger_filters ?? dati.filters).forEach((m) => metti("errore", m));
    if (n.type === "action" && !mancano.length) actionConfigErrors(dati).forEach((m) => metti("errore", m));
    if ((n.type === "condition" || n.type === "goal") && !mancano.length) conditionConfigErrors(dati).forEach((m) => metti("errore", m));
    if (n.type === "delay") delayConfigErrors(dati).forEach((m) => metti("errore", m));

    if (n.type === "action" && id.includes("sms") && ![dati.testo, dati.sms_body, dati.message].some(v => typeof v === "string" && v.trim()))
      metti("errore", t("Manca il testo del messaggio SMS."));
    if (isolate.has(n.id)) metti("errore", t("Da questa partenza non si raggiunge nessun passo. Collegala a un’azione."));
    if (n.type !== "trigger" && partenze.length && !raggiunti.has(n.id)) metti("errore", t("È staccato dal resto: nessuno ci arriva. Collegalo o eliminalo."));
    if (["condition", "split"].includes(String(n.type)) && !archi.some((e) => e.source === n.id)) metti("avviso", t("Nessuna delle sue strade fa ancora qualcosa."));
    if (id === "invia_email" && !String(dati.destinatario ?? dati.email_to ?? dati.to ?? "").trim() && partenze.length
      && partenze.every((p) => ["magazzino", "hr"].includes(TRIGGER_MAP[String(p.data.itemId)]?.categoria ?? ""))) {
      metti("avviso", t("Questa partenza non riguarda un cliente: scrivi a chi mandare l'email."));
    }
  }
  return errori;
}
