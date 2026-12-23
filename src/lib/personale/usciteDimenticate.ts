/** Chi è entrato e non ha più timbrato l'uscita, nei giorni già finiti. */
export interface TimbraturaGiorno {
  profilo_id: string; data_evento: string; ora_evento: string | null; tipo: string;
  nome: string; orarioFine?: string | null;
}
export interface UscitaDimenticata {
  profiloId: string; nome: string; giorno: string;
  /** La prima entrata, da mostrare. */
  entrata: string;
  /** L'ultima timbratura: l'uscita non può venire prima. */
  ultima: string;
  /** La fine dell'orario della persona, quando ha senso come uscita. */
  proposta: string;
}
const giornoDopo = (g: string) => new Date(Date.parse(`${g}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);

/** `sistemate` = "persona|giorno" già corretti a mano; `mesiChiusi` = "AAAA-MM" che non si toccano più. */
export function usciteDimenticate(righe: readonly TimbraturaGiorno[], oggi: string, sistemate: ReadonlySet<string> = new Set(), mesiChiusi: ReadonlySet<string> = new Set()): UscitaDimenticata[] {
  const giorni = new Map<string, TimbraturaGiorno[]>();
  for (const r of righe) if (r.ora_evento) giorni.set(`${r.profilo_id}|${r.data_evento}`, [...(giorni.get(`${r.profilo_id}|${r.data_evento}`) ?? []), r]);
  for (const g of giorni.values()) g.sort((a, b) => a.ora_evento!.localeCompare(b.ora_evento!));
  const esito: UscitaDimenticata[] = [];
  for (const [chiave, g] of giorni) {
    const ultima = g.at(-1)!, giorno = ultima.data_evento;
    if (giorno >= oggi || ultima.tipo === "uscita" || sistemate.has(chiave) || mesiChiusi.has(giorno.slice(0, 7))) continue;
    // Turno di notte: l'uscita è la prima timbratura del giorno dopo.
    if (giorni.get(`${ultima.profilo_id}|${giornoDopo(giorno)}`)?.[0].tipo === "uscita") continue;
    const ora = ultima.ora_evento!.slice(0, 5), fine = ultima.orarioFine?.slice(0, 5) ?? "";
    esito.push({ profiloId: ultima.profilo_id, nome: ultima.nome, giorno, entrata: (g.find((x) => x.tipo === "entrata") ?? g[0]).ora_evento!.slice(0, 5), ultima: ora, proposta: fine > ora ? fine : "" });
  }
  return esito.sort((a, b) => b.giorno.localeCompare(a.giorno) || a.nome.localeCompare(b.nome, "it"));
}

/** Data e ora italiane → istante esatto, ora legale compresa. */
export function istanteRoma(giorno: string, ora: string): string {
  const base = Date.parse(`${giorno}T${ora}:00Z`);
  if (Number.isNaN(base)) throw new Error("Controlla l'orario");
  const visto = new Date(base).toLocaleString("sv-SE", { timeZone: "Europe/Rome" }).replace(" ", "T");
  return new Date(base - (Date.parse(`${visto}Z`) - base)).toISOString();
}
