import { describe, expect, it } from "vitest";
import { FLOW_TEMPLATES } from "@/lib/flow-templates";
import { automationTemplateInScope } from "@/lib/automationTemplateScope";
import { ACTION_MAP, TRIGGER_MAP } from "@/lib/flow-node-catalog";

// Fino al 18/12/2026 dieci modelli (T36–T45) usavano nomi inglesi del motore
// (`facebook_lead_received`, `send_whatsapp`, `create_order`…): la galleria li
// scartava in silenzio, perché non li trovava nel catalogo. Un modello che non
// si vede è lavoro buttato: qui si pretende che ognuno sia offerto alle aziende.
describe("modelli pronti delle automazioni", () => {
  it("ogni modello usa solo trigger e azioni del catalogo, quindi compare nella galleria", () => {
    const nascosti = FLOW_TEMPLATES.filter((t) => !automationTemplateInScope(t, false)).map((t) => t.id);
    expect(nascosti).toEqual([]);
  });

  it("il trigger dichiarato dal modello è quello del suo primo passo ed esiste nel catalogo", () => {
    for (const t of FLOW_TEMPLATES) {
      const trigger = t.nodes.find((n) => n.nodeType === "trigger");
      expect(trigger, t.id).toBeTruthy();
      expect(String(trigger!.configJson.trigger_type), t.id).toBe(t.triggerTipo);
      expect(TRIGGER_MAP[t.triggerTipo], t.id).toBeTruthy();
    }
  });

  it("«Vai a» fa scegliere il passo da un elenco di questa automazione", () => {
    const campo = ACTION_MAP.vai_a.configSchema.find((f) => f.id === "target_node_id");
    expect(campo?.type).toBe("flow_node_select");
    expect(campo?.sameFlow).toBe(true);
  });

  it("gli eventi già emessi dal sistema hanno una voce nel catalogo", () => {
    for (const id of ["task_riaperto", "chiamata_registrata", "conversazione_ai_terminata", "appuntamento_prenotato_da_ai"]) {
      expect(TRIGGER_MAP[id], id).toBeTruthy();
    }
  });
});
