import type { ScenarioArredi } from "./confrontoArredi";
import { pianteDaPlanimetria } from "./tred/adattatore";
import { preparaVistaCliente } from "./tred/vistaCliente";
import { ASPETTO_PREDEFINITO } from "./tred/aspettoOpzioni";

export async function anteprimaScenarioArredi(scenario: ScenarioArredi, scelte: {livelloId: string; propostaId: string; localeId: string}, larghezza=640) {
  const { catturaVistaProgetto } = await import("@/components/planimetrie/tred/fotogramma");
  const pianta = pianteDaPlanimetria(scenario.documento, { ...scelte, materialiAmbito: `progetto:${scelte.propostaId}` }).progetto;
  const locale = pianta.locali.find(l => l.id===scelte.localeId);
  if (!locale) throw new Error("Ambiente non disponibile.");
  const vista = preparaVistaCliente(pianta, { tipo: "spaccato", localeId: locale.id, vista: "progetto",
    rotazione: locale.destinazione==="bagno"?95:0, paretiBasse: true, aspetto:1.6 });
  return catturaVistaProgetto({ ...vista, vista: "progetto", soffitto:false, elementi:true, larghezza, altezza:Math.round(larghezza/1.6),
    aspetto:{...ASPETTO_PREDEFINITO,luce:"diffusa",alberi:false,effetti:false,sfondoNeutro:true} });
}
