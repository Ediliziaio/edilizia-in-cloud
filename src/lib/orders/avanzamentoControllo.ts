/**
 * A che punto è il controllo di un periodo (28/12/2026), per Rapportini e Rendiconti: quanti documenti sono già
 * controllati, quanti cantieri sono finiti, e chi resta nelle tendine quando si guardano solo quelli da controllare.
 *
 * «Controllato» non è uno stato nuovo: è «approvato» per i rapportini e «confermato» per i rendiconti. Rifiutati,
 * annullati e bozze dell'operaio non sono da controllare né controllati: restano fuori (`null`).
 */
export interface VoceControllo {
  cantiere: string;
  nomeCantiere: string;
  committente: string;
  nomeCommittente: string;
  esito: "fatto" | "attesa" | null;
}

export interface Avanzamento {
  totale: number;
  fatti: number;
  attesa: number;
  /** Intero per difetto: 100 solo quando non resta davvero niente. */
  percento: number;
  cantieri: number;
  cantieriCompletati: number;
  committenti: number;
  committentiCompletati: number;
}

/** `null` se nel periodo non c'è niente da controllare: un 100% su zero documenti sarebbe falso. */
export function avanzamentoControllo(voci: readonly Pick<VoceControllo, "cantiere" | "committente" | "esito">[]): Avanzamento | null {
  const aperti = new Map<string, boolean>(), clienti = new Map<string, boolean>();
  let fatti = 0, attesa = 0;
  for (const v of voci) {
    if (!v.esito) continue;
    if (v.esito === "fatto") fatti += 1; else attesa += 1;
    aperti.set(v.cantiere, (aperti.get(v.cantiere) ?? false) || v.esito === "attesa");
    clienti.set(v.committente, (clienti.get(v.committente) ?? false) || v.esito === "attesa");
  }
  const totale = fatti + attesa;
  if (!totale) return null;
  return {
    totale, fatti, attesa, percento: Math.floor((fatti / totale) * 100),
    cantieri: aperti.size, cantieriCompletati: [...aperti.values()].filter((a) => !a).length,
    committenti: clienti.size, committentiCompletati: [...clienti.values()].filter((a) => !a).length,
  };
}

export interface OpzioneControllo {
  value: string; nome: string; label: string; attesa: number;
  /** Di chi è il cantiere: finito uno, si resta sullo stesso committente finché ne ha. */
  committente: string;
  /** Su quanti cantieri sono sparsi i documenti da controllare. */
  cantieriAperti: number;
}

/**
 * Le voci di una tendina. Con `soloAttesa` resta solo chi ha ancora documenti da controllare, col numero:
 * sparisce quando arriva a zero e torna da sé quando arriva un documento nuovo. Chi è scelto non sparisce mai
 * da sotto le mani: resta con «(0)», così si legge ancora su cosa si sta lavorando.
 */
export function opzioniControllo(voci: readonly VoceControllo[], di: "cantiere" | "committente", soloAttesa: boolean, scelto = ""): OpzioneControllo[] {
  const m = new Map<string, OpzioneControllo>();
  const aperti = new Map<string, Set<string>>();
  for (const v of voci) {
    const value = v[di], nome = di === "cantiere" ? v.nomeCantiere : v.nomeCommittente;
    const o = m.get(value) ?? { value, nome, label: nome, attesa: 0, committente: v.committente, cantieriAperti: 0 };
    if (v.esito === "attesa") {
      o.attesa += 1;
      const c = aperti.get(value) ?? new Set<string>();
      aperti.set(value, c.add(v.cantiere));
      o.cantieriAperti = c.size;
    }
    m.set(value, o);
  }
  return [...m.values()]
    .filter((o) => !soloAttesa || o.attesa > 0 || o.value === scelto)
    .map((o) => (soloAttesa ? { ...o, label: `${o.nome} (${o.attesa})` } : o))
    .sort((a, b) => a.nome.localeCompare(b.nome, "it"));
}

/**
 * Finito un cantiere, il prossimo con qualcosa da controllare: prima quelli dello stesso committente, poi gli altri;
 * nell'ordine dell'elenco, ripartendo da capo.
 */
export function prossimoDaControllare(opzioni: readonly OpzioneControllo[], scelto: string): OpzioneControllo | null {
  const i = opzioni.findIndex((o) => o.value === scelto);
  const giro = [...opzioni.slice(i + 1), ...opzioni.slice(0, Math.max(0, i))].filter((o) => o.attesa > 0);
  return giro.find((o) => o.committente === opzioni[i]?.committente) ?? giro[0] ?? null;
}
