import type { VocePiano } from "./pianoConti";
import type { UnitaGenerale } from "./unita";

type Voce = Pick<VocePiano, "id" | "descrizione" | "importo" | "tipo" | "categoria" | "figliaId">;
type Unita = Pick<UnitaGenerale, "orderId" | "scheda" | "divisaIl" | "sigla" | "listino" | "codice">;
export type LinkVendita = {
  voce: string; figlia: string; descrizione: string; sigla: string; piano: number; listino: number;
};
const chiave = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
export const centesimi = (n: number) => Math.round(n * 100);

export function proposteVendite(voci: Voce[], unita: Unita[]) {
  const vendite = voci.filter(v => v.tipo === "ricavo" && v.categoria === "vendite");
  const libere = vendite.filter(v => !v.figliaId);
  const occupate = new Set(vendite.map(v => v.figliaId));
  const disponibili = unita.filter(u => u.scheda && !u.divisaIl && u.listino != null && !occupate.has(u.orderId));
  const iniziali: Record<string, string> = {};
  for (const v of libere) {
    const nome = chiave(v.descrizione);
    const candidate = disponibili.filter(u => chiave(u.sigla) === nome);
    if (nome && nome !== "—" && candidate.length === 1 && libere.filter(x => chiave(x.descrizione) === nome).length === 1)
      iniziali[v.id] = candidate[0].orderId;
  }
  return { libere, disponibili, iniziali };
}
