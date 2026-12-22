export type Paga = {
  id: string;
  employee_id: string;
  netto: number | null;
  lordo: number | null;
  contributi_datore: number | null;
  ore_lavorate: number | null;
  scadenza_id: string | null;
  stato: string;
};
export type Movimento = {
  id: string;
  amount: number;
  booking_date: string;
  creditor_name: string | null;
  counterparty_name: string | null;
  description: string | null;
  reference: string | null;
};
export type Ore = {
  order_id: string;
  presenze_registrate: unknown;
  data_lavoro: string;
  costo_manodopera: number | null;
};
const cents = (v: number) => Math.round(v * 100);
const normal = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
export function abbina(
  paghe: Paga[],
  persone: Map<string, string>,
  movimenti: Movimento[],
  occupati: Set<string>,
  gestiti: Set<string>,
  anno: number,
  mese: number,
) {
  const mesi =
    "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre".split(
      " ",
    );
  const periodo = mesi[mese - 1];
  const assegnazioni = new Map<string, number>();
  const perImporto = new Map<number, Movimento[]>();
  for (const m of movimenti) {
    if (m.amount >= 0 || occupati.has(m.id)) continue;
    const n = cents(-m.amount);
    const list = perImporto.get(n) ?? [];
    list.push(m);
    perImporto.set(n, list);
  }
  const righe = paghe.map((h) => {
    const nome = persone.get(h.employee_id) ?? "";
    const tokens = normal(nome)
      .split(" ")
      .filter((t) => t.length > 1);
    const gestito = h.stato === "pagato" || gestiti.has(h.id);
    const possibili = gestito
      ? []
      : (perImporto.get(cents(h.netto ?? 0)) ?? []);
    const proposte = possibili.filter((m) => {
      const testo = normal(
        [m.description, m.reference, m.creditor_name, m.counterparty_name].join(
          " ",
        ),
      );
      const parole = new Set(testo.split(" "));
      const beneficiario = normal(m.creditor_name || m.counterparty_name || "");
      if (
        beneficiario &&
        !tokens.every((t) => beneficiario.split(" ").includes(t))
      )
        return false;
      const causale = normal([m.description, m.reference].join(" ")).split(" ");
      if (
        mesi.some(
          (meseTesto) => meseTesto !== periodo && causale.includes(meseTesto),
        )
      )
        return false;
      const riferito =
        causale.includes(periodo) ||
        (" " + testo + " ").includes(
          " " + String(mese).padStart(2, "0") + " " + anno + " ",
        );
      return (
        new Set(tokens).size >= 2 &&
        tokens.every((t) => parole.has(t)) &&
        riferito &&
        /\b(stipendio|stipendi|salario|retribuzione|paga|emolumenti)\b/.test(
          testo,
        ) &&
        !/\b(storno|anticipo|acconto|rimborso|giroconto)\b/.test(testo) &&
        !testo.split(" ").some((t) => /^20\d\d$/.test(t) && t !== String(anno))
      );
    });
    for (const m of proposte)
      assegnazioni.set(m.id, (assegnazioni.get(m.id) ?? 0) + 1);
    return { h, nome, gestito, proposte, uguali: possibili.length };
  });
  return righe.map(({ h, nome, gestito, proposte, uguali }) => {
    const unico =
      proposte.length === 1 && assegnazioni.get(proposte[0].id) === 1
        ? proposte[0]
        : null;
    return {
      h,
      nome,
      unico,
      gestito,
      stato: gestito
        ? "Già collegato o pagato · verifica saldo"
        : unico
          ? "Corrispondenza da confermare"
          : proposte.length
            ? "Abbinamento ambiguo"
            : uguali
              ? "Solo importo compatibile"
              : "Nessun riscontro",
    };
  });
}
export function costiMese(paghe: Paga[], rapporti: Ore[]) {
  const ore = new Map<string, number>(),
    giorni = new Map<string, number>();
  const lavori = new Map<
    string,
    {
      ore: number;
      registrato: number;
      stimato: number;
      scoperte: number;
      incompleto: boolean;
      anomalia: boolean;
    }
  >();
  const unici = new Map<string, Paga>(),
    doppi = new Set<string>(),
    ripetute = new Set<string>(),
    viste = new Set<string>();
  for (const p of paghe) {
    if (unici.has(p.employee_id)) doppi.add(p.employee_id);
    unici.set(p.employee_id, p);
  }
  const collegamenti = new Map<string, Set<string>>();
  const giorniLavoro = new Map<string, Set<string>>();
  let mancanti = 0;
  for (const r of rapporti) {
    const l = lavori.get(r.order_id) ?? {
      ore: 0,
      registrato: 0,
      stimato: 0,
      scoperte: 0,
      incompleto: false,
      anomalia: false,
    };
    lavori.set(r.order_id, l);
    if (r.costo_manodopera == null) l.incompleto = true;
    else l.registrato += cents(r.costo_manodopera);
    if (
      !Array.isArray(r.presenze_registrate) ||
      !r.presenze_registrate.length
    ) {
      mancanti++;
      l.incompleto = true;
      continue;
    }
    for (const v of r.presenze_registrate) {
      const id = v?.employee_id,
        n = Number(v?.ore);
      if (!id || !Number.isFinite(n) || n <= 0) {
        mancanti++;
        l.incompleto = true;
        continue;
      }
      l.ore += n;
      ore.set(id, (ore.get(id) ?? 0) + n);
      const k = id + "/" + r.data_lavoro;
      giorni.set(k, (giorni.get(k) ?? 0) + n);
      const chiave = k + "/" + r.order_id + "/" + n;
      if (viste.has(chiave)) {
        ripetute.add(chiave);
        l.anomalia = true;
      }
      if (!collegamenti.has(id)) collegamenti.set(id, new Set());
      collegamenti.get(id)?.add(r.order_id);
      if (!giorniLavoro.has(k)) giorniLavoro.set(k, new Set());
      giorniLavoro.get(k)?.add(r.order_id);
      viste.add(chiave);
      const p = unici.get(id);
      if (
        !p ||
        !(Number(p.ore_lavorate) > 0) ||
        p.lordo == null ||
        p.contributi_datore == null ||
        doppi.has(id)
      )
        l.scoperte += n;
      else {
        // Differenza fra progressivi in centesimi: nessuna perdita a fine mese.
        const totale = ore.get(id) ?? n;
        const tariffa =
          (p.lordo + p.contributi_datore) / Number(p.ore_lavorate);
        l.stimato += cents(totale * tariffa) - cents((totale - n) * tariffa);
      }
    }
  }
  function segnala(ids?: Set<string>) {
    ids?.forEach((id) => {
      const l = lavori.get(id);
      if (l) l.anomalia = true;
    });
  }
  for (const [k, n] of giorni) if (n > 24) segnala(giorniLavoro.get(k));
  const scoperti: { id: string; ore: number }[] = [];
  for (const [id, p] of unici) {
    const saldo = Number(p.ore_lavorate) - (ore.get(id) ?? 0);
    if (doppi.has(id) || (Number(p.ore_lavorate) > 0 && saldo < -0.001))
      segnala(collegamenti.get(id));
    else if (saldo > 0.001) scoperti.push({ id, ore: saldo });
  }
  return {
    scoperti,
    multipli: doppi.size,
    ripetute: ripetute.size,
    lavori: [...lavori],
    mancanti,
    senzaOre: paghe.filter((p) => !(Number(p.ore_lavorate) > 0)).length,
    eccessi: paghe.filter(
      (p) =>
        Number(p.ore_lavorate) > 0 &&
        (ore.get(p.employee_id) ?? 0) > Number(p.ore_lavorate) + 0.001,
    ).length,
    impossibili: [...giorni.values()].filter((n) => n > 24).length,
  };
}
