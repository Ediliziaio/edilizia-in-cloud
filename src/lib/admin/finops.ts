import { z } from "zod";
import { sogliaSpesa } from "./budgetServizi";

const n = z.number().finite().nonnegative().max(1e12);
const label = z.string().trim().min(1).max(80);
const month = z.string().regex(/^20\d\d-(0[1-9]|1[012])$/);
const account = z
  .object({
    id: label,
    piano: label,
    ricavo: n.nullable(),
    diretto: n,
    peso: n,
  })
  .strict();
const item = z
  .object({
    voce: label,
    euro: n,
    classe: z.enum(["condiviso", "generale", "non attribuito"]),
  })
  .strict();
const period = z
  .object({
    mese: month,
    fonte: label,
    natura: z.enum(["effettivo", "stima"]),
    giorni: z.number().int().min(1).max(31),
    budget: n.nullable(),
    utenti: n.int().nullable(),
    criterio: label,
    componenti: z.array(item).max(100),
    aziende: z.array(account).max(10000),
  })
  .strict()
  .refine(
    (p) =>
      p.giorni <= days(p.mese) &&
      new Set(p.aziende.map((a) => a.id)).size === p.aziende.length &&
      new Set(p.componenti.map((a) => a.voce)).size === p.componenti.length &&
      p.componenti.length + p.aziende.length > 0,
  );
const statement = z
  .object({
    id: z.string().regex(/^-?\d{1,22}$/),
    modulo: z.string().regex(/^[\w.]{1,90}$/),
    chiamate: n.int().positive(),
    ms: n,
    letture: n,
    temporanei: n,
  })
  .strict();
export const schemaFinOps = z
  .object({
    periodi: z.array(period).max(36).default([]),
    misure: z
      .object({
        dal: z.string().datetime({ offset: true }),
        al: z.string().datetime({ offset: true }),
        connessioni: n.int(),
        massimo: n.int().positive(),
        attese: n.int(),
        cpuP95: n.max(100).nullable(),
        ramLiberaMB: n.nullable(),
        query: z.array(statement).max(100),
      })
      .strict()
      .refine((m) => Date.parse(m.dal) < Date.parse(m.al))
      .optional(),
  })
  .strict()
  .refine(
    (x) =>
      (x.misure || x.periodi.length > 0) &&
      new Set(x.periodi.map((p) => p.mese)).size === x.periodi.length,
  );
export type Snapshot = z.infer<typeof schemaFinOps>;
type Period = z.infer<typeof period>;
function days(m: string) {
  const [year, number] = m.split("-").map(Number);
  return new Date(Date.UTC(year, number, 0)).getUTCDate();
}
const cents = (x: number) => Math.round(x * 100);
export function bilancio(p: Period) {
  const sum = (kind: string) =>
    p.componenti.reduce(
      (s, x) => s + (x.classe === kind ? cents(x.euro) : 0),
      0,
    );
  const shared = sum("condiviso");
  const totalWeight = p.aziende.reduce((s, a) => s + a.peso, 0);
  let cumulative = 0,
    allocated = 0;
  const plans = new Map<
    string,
    { costo: number; ricavo: number | null; aziende: number }
  >();
  const accounts = p.aziende
    .map((a) => {
      cumulative += a.peso;
      const quota = totalWeight
        ? Math.round(shared * (cumulative / totalWeight)) - allocated
        : 0;
      allocated += quota;
      const costo = quota + cents(a.diretto);
      const plan = plans.get(a.piano) ?? { costo: 0, ricavo: 0, aziende: 0 };
      plan.costo += costo;
      plan.aziende++;
      plan.ricavo =
        plan.ricavo === null || a.ricavo === null
          ? null
          : plan.ricavo + cents(a.ricavo);
      plans.set(a.piano, plan);
      return {
        ...a,
        quota,
        costo,
        margine: a.ricavo === null ? null : cents(a.ricavo) - costo,
      };
    })
    .sort((a, b) => b.costo - a.costo);
  const generale = sum("generale");
  const residuo = sum("non attribuito") + shared - allocated;
  const totale = accounts.reduce((s, a) => s + a.costo, 0) + generale + residuo;
  if (!Number.isSafeInteger(totale)) throw Error("Importi fuori scala");
  const ricavo = accounts.length
    ? accounts.reduce<number | null>(
        (s, a) =>
          s === null || a.ricavo === null ? null : s + cents(a.ricavo),
        0,
      )
    : null;
  if (ricavo !== null && !Number.isSafeInteger(ricavo))
    throw Error("Ricavi fuori scala");
  const proiezione = Math.round((totale * days(p.mese)) / p.giorni);
  const soglia = p.budget === null ? null : cents(p.budget);
  const livello = sogliaSpesa(totale, soglia);
  let avviso: string | null = null;
  if (soglia !== null) {
    if (totale > soglia) avviso = "Budget superato";
    else if (livello === 100) avviso = "Budget raggiunto";
    else if (proiezione > soglia) avviso = "Superamento previsto";
    else if (livello === 80) avviso = "Raggiunto l’80% del budget";
    else if (livello === 50) avviso = "Raggiunto il 50% del budget";
  }
  return {
    accounts,
    plans,
    generale,
    residuo,
    totale,
    ricavo,
    proiezione,
    avviso,
  };
}

export function scenarios(
  base: number,
  fixed: number,
  variable: number,
  growth: number,
  count: number,
) {
  if (
    ![base, fixed, variable, growth, count].every(Number.isFinite) ||
    base <= 0 ||
    count <= 0 ||
    growth < 0 ||
    growth > 1000 ||
    fixed < 0 ||
    variable < 0
  )
    return [];
  return [...new Set([25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, count])]
    .sort((a, b) => a - b)
    .map((n) => {
      const load = (n / base) * (1 + growth / 100);
      return {
        n,
        load,
        low: fixed + variable * load,
        high: fixed + variable * load * Math.max(1, load ** 0.2),
      };
    });
}
