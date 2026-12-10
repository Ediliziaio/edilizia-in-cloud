import { CAUSALI_EDILI, contrattoAllaData, type ContrattoApplicabile, type CausaleEdile } from "./contrattoApplicabile.ts";
export type TipoRegistro =
  | "cassa"
  | "movimento"
  | "export"
  | "documento"
  | "regole"
  | "avviso";
export interface RigaRegistro<T = unknown> {
  id: string;
  company_id: string;
  profilo_id: string | null;
  tipo: TipoRegistro;
  entita_id: string;
  revisione: number;
  dati: T;
  richiesta_id: string;
  created_at: string;
  created_by: string | null;
}
export interface CassaConfigurata {
  id?: string;
  dal: string;
  al: string | null;
  orderId: string | null;
  nome: string;
  codice: string;
  matricolaAzienda: string;
  matricolaLavoratore: string;
  piattaforma: string;
  versione: string;
  mappatura: Partial<Record<string, string>>;
  nonApplicabile: boolean;
  motivo: string;
}
export interface MovimentoEdile {
  causale: CausaleEdile;
  tipo: "saldo_iniziale" | "maturazione" | "rettifica" | "assenza";
  stato: "approvata" | "consuntivata" | "annullata";
  giorni: { data: string; minuti: number; orderId: string | null }[];
  nota: string;
  origine: string | null;
  origineVersione?: string | null;
}
export interface DocumentoLocale {
  originale?: {
    file_path: string | null;
    file_name: string | null;
    updated_at: string;
  };
  id: string;
  company_id: string;
  hr_profilo_id: string;
  categoria: string;
  titolo: string | null;
  ente: string | null;
  data_rilascio: string | null;
  data_scadenza: string | null;
  alert_giorni_prima: number;
  file_path: string | null;
  file_name: string | null;
  note: string | null;
  archiviato?: boolean;
  scadenza_tipo?: "data" | "da_verificare" | "non_prevista";
  created_at: string;
  updated_at: string;
  created_by: string | null;
}
export function dataValida(data: string) {
  if (
    typeof data !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(data) ||
    !Number.isFinite(Date.parse(data)) ||
    new Date(data + "T12:00:00Z").toISOString().slice(0, 10) !== data
  )
    throw new Error("Data non valida");
  return data;
}
export function ultimeVersioni<T>(rows: readonly RigaRegistro<T>[]) {
  const map = new Map<string, RigaRegistro<T>>();
  for (const r of rows) {
    const old = map.get(r.entita_id);
    if (!old || r.revisione > old.revisione) map.set(r.entita_id, r);
  }
  return [...map.values()];
}
export function validaCassa(c: CassaConfigurata) {
  dataValida(c.dal);
  if (c.al && dataValida(c.al) < c.dal)
    throw new Error("Periodo Cassa non valido");
  if (c.orderId && !/^[\da-f-]{36}$/i.test(c.orderId))
    throw new Error("Commessa non valida");
  if (c.nonApplicabile) {
    if (!c.motivo?.trim())
      throw new Error("Indica perché la Cassa non è applicabile");
    return;
  }
  if (!c.nome?.trim() || !c.codice?.trim() || !c.matricolaAzienda?.trim())
    throw new Error("Completa Cassa, codice e matricola aziendale");
  if (
    !c.mappatura ||
    typeof c.mappatura !== "object" ||
    Array.isArray(c.mappatura)
  )
    throw new Error("Mappatura causali non valida");
  if (c.mappatura.permesso_virtuale)
    throw new Error(
      "I permessi virtuali non hanno una destinazione ufficiale finché non definiti",
    );
  for (const [k, v] of Object.entries(c.mappatura)) {
    if (
      !/^[a-z][a-z0-9_]{0,60}$/.test(k) ||
      typeof v !== "string" ||
      v.length > 80
    )
      throw new Error("Corrispondenza causale non valida");
  }
}
export function validaMovimento(m: MovimentoEdile) {
  if (
    !Object.hasOwn(CAUSALI_EDILI, m.causale) ||
    !["saldo_iniziale", "maturazione", "rettifica", "assenza"].includes(
      m.tipo,
    ) ||
    !["approvata", "consuntivata", "annullata"].includes(m.stato)
  )
    throw new Error("Movimento non valido");
  if (m.causale === "permesso_virtuale")
    throw new Error(
      "Permessi virtuali da configurare: nessun movimento contabile",
    );
  if (!CAUSALI_EDILI[m.causale].saldo && m.tipo !== "assenza")
    throw new Error("Questa causale non ha un saldo");
  if (!m.nota?.trim() || m.nota.length > 1000)
    throw new Error("Indica una nota breve per il registro");
  if (!Array.isArray(m.giorni) || !m.giorni.length || m.giorni.length > 366)
    throw new Error("Indica le giornate del movimento");
  if (m.tipo === "saldo_iniziale" && m.giorni.length !== 1)
    throw new Error("Il saldo iniziale richiede una sola decorrenza");
  const dates = new Set<string>();
  for (const g of m.giorni) {
    dataValida(g.data);
    if (dates.has(g.data)) throw new Error("Giornata duplicata");
    dates.add(g.data);
    if (
      !Number.isSafeInteger(g.minuti) ||
      Math.abs(g.minuti) > 10000000 ||
      (m.tipo === "assenza" && (g.minuti <= 0 || g.minuti > 1440)) ||
      (m.tipo === "maturazione" && g.minuti < 0)
    )
      throw new Error("Durata non valida: usa minuti interi");
    if (g.orderId && !/^[\da-f-]{36}$/i.test(g.orderId))
      throw new Error("Commessa non valida");
  }
}
export function saldiEdili(
  rows: readonly RigaRegistro<MovimentoEdile>[],
  al: string,
) {
  dataValida(al);
  const latest = ultimeVersioni(rows);
  return (Object.keys(CAUSALI_EDILI) as CausaleEdile[])
    .filter((c) => CAUSALI_EDILI[c].saldo)
    .map((causale) => {
      const opening = latest.find(
        (r) =>
          r.dati.causale === causale &&
          r.dati.tipo === "saldo_iniziale" &&
          r.dati.stato !== "annullata" &&
          r.dati.giorni[0].data <= al,
      );
      const dal = opening?.dati.giorni[0].data ?? null;
      let maturato = 0,
        fruito = 0,
        prenotato = 0;
      for (const { dati: m } of latest) {
        if (m.causale !== causale || m.stato === "annullata") continue;
        for (const g of m.giorni) {
          if (dal && g.data < dal) continue;
          if (m.tipo === "assenza") {
            if (m.stato === "approvata" || g.data > al) prenotato += g.minuti;
            else fruito += g.minuti;
          } else if (g.data <= al) maturato += g.minuti;
        }
      }
      return {
        causale,
        dal,
        configurato: !!opening,
        maturato,
        fruito,
        prenotato,
        residuo: opening ? maturato - fruito - prenotato : null,
      };
    });
}
export function verificaSovrapposizioni(
  rows: readonly RigaRegistro<MovimentoEdile>[],
) {
  const totali = new Map<string, number>();
  for (const { dati: m } of ultimeVersioni(rows)) {
    if (m.tipo !== "assenza" || m.stato === "annullata") continue;
    for (const g of m.giorni)
      totali.set(g.data, (totali.get(g.data) ?? 0) + g.minuti);
  }
  if ([...totali.values()].some((n) => n > 1440))
    throw new Error("Le assenze superano 24 ore nella stessa giornata");
}
export function cassaPerGiorno(
  rows: readonly RigaRegistro<CassaConfigurata>[],
  data: string,
  orderId: string | null,
) {
  const candidates = ultimeVersioni(rows).filter(
    (r) =>
      r.dati.dal <= data &&
      (!r.dati.al || r.dati.al >= data) &&
      (r.dati.orderId === null || r.dati.orderId === orderId),
  );
  const specifici = candidates.filter((r) => r.dati.orderId !== null);
  const scoped = specifici.length ? specifici : candidates;
  const personali = scoped.filter((r) => r.profilo_id !== null);
  const result = personali.length ? personali : scoped;
  if (result.length > 1)
    throw new Error("Più destinazioni Cassa valide per la stessa giornata");
  return result[0]?.dati ?? null;
}
export interface SnapshotEdile {
  versione: 1;
  mese: string;
  persona: string;
  movimenti: RigaRegistro<MovimentoEdile>[];
  casse: RigaRegistro<CassaConfigurata>[];
  contratti: unknown[];
  generatoIl: string;
  avvisi?: string[];
  personaNome?: string;
  aziendaNome?: string;
  presenzeHr?: {
    id: string;
    data: string;
    ore_lavorate: number | null;
    ore_straordinario: number | null;
    stato: string | null;
    anomalia: boolean | null;
  }[];
  richiesteHr?: {
    id: string;
    tipo: string;
    data_inizio: string;
    data_fine: string;
    ore_richieste: number | null;
    stato: string;
  }[];
}
export function preparaExportEdile(snapshot: SnapshotEdile) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(snapshot.mese))
    throw new Error("Mese non valido");
  const righe: {
    data: string;
    causale: string;
    minuti: number | null;
    ore: string;
    stato: string;
    commessa: string;
    cassa: string;
    codiceCassa: string;
    matricolaAzienda: string;
    matricolaLavoratore: string;
    piattaforma: string;
    versione: string;
    codiceDestinazione: string;
    fonte: string;
    straordinarioMinuti: number | null;
    qualifica: string;
    ccnl: string;
    versioneCcnl: string;
    livello: string;
    integrativoTerritoriale: string;
    motivoNonApplicabile: string;
  }[] = [];
  const anomalie = new Set<string>(snapshot.avvisi ?? []);
  const aggiungi = (
    data: string,
    causale: string,
    minuti: number | null,
    stato: string,
    commessa: string | null,
    fonte: string,
    extra: number | null = null,
  ) => {
    let contratto: ContrattoApplicabile | null = null;
    try {
      const configurazioni = snapshot.contratti as {
        id: string; company_id: string; profilo_id: string | null;
        valido_dal: string; revisione: number; dati: ContrattoApplicabile;
      }[];
      const aziende = new Set(configurazioni.map(r => r.company_id));
      if (aziende.size > 1) throw new Error("Contratti di aziende diverse nella copia storica");
      const company = configurazioni[0]?.company_id;
      if (company) contratto = contrattoAllaData(configurazioni.map((r): ContrattoApplicabile => ({
        ...r.dati, id: r.id, companyId: r.company_id, profiloId: r.profilo_id,
        dal: r.valido_dal, al: null, revisione: r.revisione,
      })), company, snapshot.persona, data);
      if (!contratto) anomalie.add("Contratto e calendario non configurati per " + data);
    } catch (e) {
      anomalie.add("Contratto da verificare per " + data + ": " + (e as Error).message);
    }
    let c: CassaConfigurata | null = null;
    try {
      c = cassaPerGiorno(snapshot.casse, data, commessa);
    } catch (e) {
      anomalie.add((e as Error).message);
    }
    if (!c) anomalie.add("Destinazione Cassa mancante per " + data);
    if (
      c &&
      !c.nonApplicabile &&
      (!c.nome?.trim() || !c.codice?.trim() || !c.matricolaAzienda?.trim() ||
        !c.piattaforma?.trim() ||
        !c.versione?.trim() ||
        !c.matricolaLavoratore?.trim() ||
        !c.mappatura?.[causale]?.trim())
    )
      anomalie.add(
        "Completa piattaforma, versione, matricola lavoratore e causale per " +
          data +
          " (" +
          causale +
          ")",
      );
    if (c?.nonApplicabile && !c.motivo?.trim())
      anomalie.add("Motivazione Cassa non applicabile mancante per " + data);
    if (minuti === null)
      anomalie.add("Durata da verificare: " + data + " · " + causale);
    righe.push({
      data,
      causale,
      minuti,
      ore: minuti === null ? "" : (minuti / 60).toFixed(4),
      stato,
      commessa: commessa ?? "",
      cassa: c?.nonApplicabile ? "Non applicabile" : (c?.nome ?? ""),
      codiceCassa: c?.codice ?? "",
      matricolaAzienda: c?.matricolaAzienda ?? "",
      matricolaLavoratore: c?.matricolaLavoratore ?? "",
      piattaforma: c?.piattaforma ?? "",
      versione: c?.versione ?? "",
      codiceDestinazione: c?.mappatura[causale] ?? "",
      fonte,
      straordinarioMinuti: extra,
      qualifica: contratto?.qualifica ?? "",
      ccnl: contratto?.ccnl ?? "",
      versioneCcnl: contratto?.versioneCcnl ?? "",
      livello: contratto?.livello ?? "",
      integrativoTerritoriale: contratto?.integrativoTerritoriale ?? "",
      motivoNonApplicabile: c?.nonApplicabile ? c.motivo : "",
    });
  };
  const covered = new Set<string>();
  for (const row of ultimeVersioni(snapshot.movimenti)) {
    const m = row.dati;
    if (m.tipo !== "assenza" || m.stato === "annullata") continue;
    for (const g of m.giorni) {
      if (!g.data.startsWith(snapshot.mese)) continue;
      if (m.causale === "permesso_virtuale") {
        anomalie.add("Permessi virtuali esclusi");
        continue;
      }
      covered.add(g.data + "|" + m.causale);
      aggiungi(
        g.data,
        m.causale,
        g.minuti,
        m.stato,
        g.orderId,
        "Registro · " + row.entita_id,
      );
    }
  }
  const minutiDaOre = (value: number | null) => {
    if (value === null || !Number.isFinite(Number(value)) || Number(value) < 0)
      return null;
    const n = Number(value) * 60;
    return Math.abs(n - Math.round(n)) < 1e-8 ? Math.round(n) : null;
  };
  const giornate = new Set<string>();
  for (const g of snapshot.presenzeHr ?? []) {
    if (!g.data.startsWith(snapshot.mese)) continue;
    if (giornate.has(g.data)) {
      anomalie.add("Più giornate HR per " + g.data);
      continue;
    }
    giornate.add(g.data);
    if (g.anomalia) anomalie.add("Giornata HR da verificare: " + g.data);
    const minutes = minutiDaOre(g.ore_lavorate);
    const extra = minutiDaOre(g.ore_straordinario);
    if (extra !== null && minutes !== null && extra > minutes)
      anomalie.add("Straordinario maggiore del totale: " + g.data);
    aggiungi(
      g.data,
      "lavoro_totale_hr",
      minutes,
      g.stato ?? "da verificare",
      null,
      "Presenze HR · " + g.id,
      extra,
    );
  }
  const origini = new Set(
    ultimeVersioni(snapshot.movimenti)
      .filter((x) => x.dati.stato !== "annullata")
      .map((x) => x.dati.origine),
  );
  for (const r of snapshot.richiesteHr ?? []) {
    if (r.stato !== "approvata" || origini.has("hr_richieste:" + r.id))
      continue;
    const fineMese =
      snapshot.mese +
      "-" +
      new Date(
        Number(snapshot.mese.slice(0, 4)),
        Number(snapshot.mese.slice(5, 7)),
        0,
      ).getDate();
    if (r.data_inizio > fineMese || r.data_fine < snapshot.mese + "-01")
      continue;
    const causale = r.tipo === "permesso" ? "permesso_retribuito" : r.tipo;
    if (r.data_inizio === r.data_fine) {
      if (!r.data_inizio.startsWith(snapshot.mese)) continue;
      if (covered.has(r.data_inizio + "|" + causale)) {
        anomalie.add(
          "Registro prioritario sulla richiesta HR: " +
            r.data_inizio +
            " · " +
            causale,
        );
        continue;
      }
      aggiungi(
        r.data_inizio,
        causale,
        minutiDaOre(r.ore_richieste),
        "approvata",
        null,
        "Richiesta HR · " + r.id,
      );
    } else {
      anomalie.add("Richiesta su più giorni da ripartire: " + r.id);
      aggiungi(
        r.data_inizio < snapshot.mese + "-01"
          ? snapshot.mese + "-01"
          : r.data_inizio,
        causale,
        null,
        "da ripartire",
        null,
        "Richiesta HR · " + r.id,
      );
    }
  }
  const perGiorno = new Map<string, number>();
  for (const r of righe)
    if (r.minuti !== null)
      perGiorno.set(r.data, (perGiorno.get(r.data) ?? 0) + r.minuti);
  for (const [data, n] of perGiorno)
    if (n > 1440) anomalie.add("Ore complessive oltre 24 ore: " + data);
  if (!snapshot.contratti.length)
    anomalie.add("Contratto e calendario non presenti nella copia storica");
  const saldi = saldiEdili(
    snapshot.movimenti,
    snapshot.mese +
      "-" +
      new Date(
        Number(snapshot.mese.slice(0, 4)),
        Number(snapshot.mese.slice(5, 7)),
        0,
      ).getDate(),
  );
  return { righe, anomalie: [...anomalie], saldi: snapshot.avvisi?.length ? saldi.map(s=>({...s,residuo:null as number|null})) : saldi };
}
export function csvEdile(snapshot: SnapshotEdile) {
  const { righe } = preparaExportEdile(snapshot);
  const columns = [
    "data",
    "causale",
    "minuti",
    "ore",
    "stato",
    "commessa",
    "cassa",
    "codiceCassa",
    "matricolaAzienda",
    "matricolaLavoratore",
    "piattaforma",
    "versione",
    "codiceDestinazione",
    "fonte",
    "straordinarioMinuti",
    "qualifica", "ccnl", "versioneCcnl", "livello", "integrativoTerritoriale", "motivoNonApplicabile",
  ] as const;
  const cell = (v: unknown) => {
    let s = String(v ?? "");
    if (/^[\s]*[=+@\-\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  return (
    "\ufeff" +
    [
      columns.join(";"),
      ...righe.map((r) => columns.map((c) => cell(r[c])).join(";")),
    ].join("\r\n")
  );
}
