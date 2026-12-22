/**
 * Un corso rinnovato non è più «scaduto» (22/12/2026). Su un'azienda vera 74 documenti scaduti su 91 avevano già il
 * loro aggiornamento valido: l'elenco diceva 91 e ogni settimana ripartivano gli avvisi per tutti.
 *
 * Un documento è SOSTITUITO quando la stessa persona ne ha uno con la scadenza più avanti che copre le stesse cose.
 * Nel dubbio (un livello più basso, una parte sola del corso, un titolo che non lo dice) resta scaduto e si segnala:
 * nascondere un corso davvero scaduto è peggio che mostrarne uno di troppo.
 *
 * Sta qui, e non in src/, perché la usa anche hr-check-scadenze: il deploy riparte solo se cambia questa cartella.
 */
export interface DocumentoDatato {
  id: string;
  hr_profilo_id?: string | null;
  categoria: string;
  titolo: string | null;
  data_scadenza: string | null;
  archiviato?: boolean | null;
}

/** Di che cosa parla il documento. `grado` = livello del corso (0 = non scritto); `parti` = abilitazioni dentro la voce. */
interface Voce { chiave: string; grado: number; parti: string[]; rinnovo?: boolean }

const PER_CATEGORIA: Record<string, string> = {
  visita_medica: "visita", idoneita: "visita", permesso_soggiorno: "permesso_soggiorno", durc: "durc",
  // La proroga prende il posto dell'assunzione: conta l'ultimo Unilav.
  unilav: "unilav",
};
const VOCI: [RegExp, string][] = [
  [/ponteggi|\bpimus\b/, "ponteggi"],
  [/primo soccorso|\bblsd?\b/, "primo_soccorso"],
  [/antincendio/, "antincendio"],
  [/\brspp\b/, "rspp"],
  [/\baspp\b/, "aspp"],
  [/\brls\b|rappresentante dei lavoratori/, "rls"],
  [/gru a torre/, "gru_torre"],
  [/gru (su|per) autocarro/, "gru_autocarro"],
  [/gru mobil|autogru/, "gru_mobili"],
  [/escavator|\bterne?\b|pale caricatric/, "macchine_terra"],
  [/carrell|mulett/, "carrelli"],
  [/\bple\b|piattaform/, "ple"],
  [/quota/, "quota"],
  [/trabattell/, "trabattelli"],
  [/linee vita/, "linee_vita"],
  [/spazi confinati|sospetti di inquinamento/, "confinati"],
  [/\bpes\b|\bpav\b|\bpei\b/, "elettrico"],
  [/\bf ?gas\b/, "fgas"],
  [/permesso di soggiorno/, "permesso_soggiorno"],
];
/** Parole che non dicono di che cosa parla il documento: servono solo a riconoscere due titoli uguali. */
const DI_CONTORNO = /\b(corso|corsi|attestato|certificato|aggiornamento|rinnovo|proroga|addett[oiae]|scadenza|da elenco|personale|demo|copia|scansione|pdf|jpe?g|png|ore?|h|di|del|della|per|al|alla|\d+h?)\b/g;

const pulito = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function grado(chiave: string, x: string): number {
  if (chiave === "primo_soccorso") return /\b(gruppo|classe) a\b/.test(x) ? 2 : /\b(gruppo|classe) [bc]\b/.test(x) ? 1 : 0;
  if (!["antincendio", "rspp", "lavoratori"].includes(chiave)) return 0;
  if (/livello 3|rischio (alto|elevato)|alto rischio/.test(x)) return 3;
  if (/livello 2|rischio medio|medio rischio/.test(x)) return 2;
  return /livello 1|rischio basso|basso rischio/.test(x) ? 1 : 0;
}

export function vociDocumento(d: Pick<DocumentoDatato, "categoria" | "titolo">): Voce[] {
  const fissa = PER_CATEGORIA[d.categoria];
  if (fissa) return [{ chiave: fissa, grado: 0, parti: [] }];
  const x = pulito(d.titolo ?? "");
  if (d.categoria === "documento_identita" && !/patente|passaporto/.test(x)) return [{ chiave: "documento_identita", grado: 0, parti: [] }];
  if (!x) return [];
  const trovate = VOCI.filter(([re]) => re.test(x)).map(([, chiave]) => chiave);
  if (/\bdpi\b/.test(x)) trovate.push(/\b(iii|3|terza)\b/.test(x) ? "dpi_terza" : "dpi");
  // «Ponteggi per lavoratori e preposti» è un corso ponteggi, non quello del preposto.
  if (/prepost/.test(x) && !trovate.includes("ponteggi")) trovate.push("preposto");
  if (!trovate.length && /lavorator|formazione (generale|specifica)|corso sicurezza|sicurezza (alto|medio|basso) rischio/.test(x)) trovate.push("lavoratori");
  if (trovate.length) return trovate.map((chiave) => ({
    chiave, grado: grado(chiave, x), rinnovo: /aggiornament|quinquennal/.test(x),
    parti: chiave === "gru_torre" ? [...(/\balt[oa]\b/.test(x) ? ["alta"] : []), ...(/\bbass[oa]\b/.test(x) ? ["bassa"] : [])] : [],
  }));
  const resto = x.replace(DI_CONTORNO, " ").replace(/\s+/g, " ").trim();
  return resto ? [{ chiave: `${d.categoria}:${resto}`, grado: 0, parti: [] }] : [];
}

/** Il documento nuovo copre questa voce del vecchio? Null = parla d'altro. */
function copre(nuovo: Voce, vecchio: Voce): "si" | "forse" | null {
  if (nuovo.chiave !== vecchio.chiave) return null;
  if (!vecchio.parti.every((p) => nuovo.parti.includes(p))) return "forse";
  if (nuovo.grado >= vecchio.grado) return "si";
  // L'aggiornamento dei lavoratori è lo stesso per ogni rischio; altrimenti un livello non scritto vale solo il minimo.
  return nuovo.grado === 0 && ((vecchio.chiave === "lavoratori" && nuovo.rinnovo) || vecchio.grado <= 1) ? "si" : "forse";
}

export interface Sostituzione<D> { certa: boolean; da: D }

/**
 * Per ogni documento con una scadenza, quello più recente che lo sostituisce (certa) o che forse lo fa. Si guarda solo
 * dentro la stessa persona e solo verso scadenze più lontane: l'ultimo della fila non è mai sostituito, scaduto o no.
 */
export function sostituzioniDocumenti<D extends DocumentoDatato>(documenti: readonly D[]): Map<string, Sostituzione<D>> {
  const perPersona = new Map<string, { d: D; voci: Voce[] }[]>();
  for (const d of documenti) {
    if (d.archiviato || !d.data_scadenza) continue;
    const chi = d.hr_profilo_id ?? "";
    perPersona.set(chi, [...(perPersona.get(chi) ?? []), { d, voci: vociDocumento(d) }]);
  }
  const esito = new Map<string, Sostituzione<D>>();
  for (const suoi of perPersona.values()) {
    for (const { d, voci } of suoi) {
      if (!voci.length) continue;
      const dopo = suoi.filter((x) => x.d.data_scadenza! > d.data_scadenza!).sort((a, b) => b.d.data_scadenza!.localeCompare(a.d.data_scadenza!));
      const certi = voci.map((v) => dopo.find((x) => x.voci.some((n) => copre(n, v) === "si")));
      const certa = certi.every(Boolean);
      const da = certi.find(Boolean) ?? dopo.find((x) => voci.some((v) => x.voci.some((n) => copre(n, v))));
      if (da) esito.set(d.id, { certa, da: da.d });
    }
  }
  return esito;
}
