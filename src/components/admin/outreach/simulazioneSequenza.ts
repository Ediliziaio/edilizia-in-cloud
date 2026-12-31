import { entryNode, isGraphSequence, isSendNode, nextNode, nodeType, type FlowNode } from "../../../../supabase/functions/_shared/outreach-flow";
import { ritardoDalPrecedente } from "../../../../supabase/functions/_shared/outreach-sequence";
import { contactToVars, htmlToPlainText, renderTemplate } from "../../../../supabase/functions/_shared/outreach-template";

export type Scenario = "silenzio" | "apertura" | "risposta" | "automatico" | "uscita" | "rimbalzo";
const stop = { risposta: "Risposta umana", uscita: "Disiscrizione", rimbalzo: "Rimbalzo definitivo" };
const canali = { email: "Email", call: "Chiamata", whatsapp: "WhatsApp", sms: "SMS" };
const condizioni = { opened: "Apertura", not_opened: "Nessuna apertura", replied: "Risposta", not_replied: "Nessuna risposta" };

export function simulaSequenza(nodi: FlowNode[], scenario: Scenario, tracking: boolean, dopo = 1) {
  const passi: { ore: number; titolo: string; testo: string }[] = [];
  const grafo = isGraphSequence(nodi);
  const ordine = [...nodi].filter(n => grafo || n.channel === "email").sort((a,b) => a.step_order - b.step_order);
  const mappa = new Map(ordine.map(n => [n.id, n]));
  const visti = new Set<string>();
  const vars = contactToVars({ first_name: "Anna", company_name: "Edile Esempio", email: "anna@example.org", province: "MI" });
  const render = (s?: string | null) => renderTemplate(s ?? "", vars, { seed: 42 });
  let n = grafo ? entryNode(ordine) : ordine[0];
  let ore = 0, email = 0;
  let precedente: FlowNode | null = null;
  let fine = n ? "Fine sequenza" : "Nessun passo disponibile";
  while (n) {
    if (visti.has(n.id)) { fine = "Ciclo nel percorso. Verifica i collegamenti."; break; }
    visti.add(n.id);
    const tipo = nodeType(n);
    if (tipo === "end") break;
    const scelta = nextNode(n, { lastEmailOpened: tracking && scenario === "apertura" && email > 0, hasReply: false });
    if (tipo === "condition") {
      const nome = n.condition_type ? condizioni[n.condition_type] : "Condizione mancante";
      passi.push({ ore, titolo: nome + (scelta.branch ? " · sì" : " · no"), testo: "" });
    } else {
      const delta = ritardoDalPrecedente(grafo ? null : precedente, n);
      ore += delta.giorni * 24 + delta.ore;
      if (isSendNode(tipo)) {
        const oggetto = tipo === "email" ? " · " + (render(n.subject) || "Senza oggetto") : "";
        passi.push({ ore, titolo: canali[tipo as keyof typeof canali] + oggetto,
          testo: htmlToPlainText(render(n.body)) || n.template_name || "" });
        if (tipo === "email" && ++email === dopo) {
          if (scenario === "risposta" || scenario === "uscita" || scenario === "rimbalzo") {
            fine = stop[scenario] + " · sequenza interrotta";
            break;
          }
          if (scenario === "automatico") passi.push({ ore, titolo: "Risposta automatica · la sequenza continua", testo: "" });
        }
      } else passi.push({ ore, titolo: "Fine attesa", testo: "" });
    }
    precedente = n;
    if (grafo && scelta.nextId && !mappa.has(scelta.nextId)) { fine = "Collegamento mancante"; break; }
    n = grafo ? mappa.get(scelta.nextId ?? "") : ordine[visti.size];
  }
  return { passi, fine };
}
