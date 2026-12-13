import {
  contrattoAllaData,
  minutiPrevisti,
  oreInMinuti,
  type ContrattoApplicabile,
} from "./contrattoApplicabile.ts";
import {
  dataValida,
  ultimeVersioni,
  type RigaRegistro,
  type MovimentoEdile,
} from "./registroEdile.ts";
export interface RichiestaFonte {
  id: string;
  company_id: string;
  profilo_id: string | null;
  tipo: string;
  stato: string;
  data_inizio: string;
  data_fine: string;
  ore_richieste: number | null;
  consumo_permessi?: number | null;
  consumo_calendario?: string[] | null;
  consumo_registro?: boolean;
  consumo_minuti?: {data:string;minuti:number;orderId:null}[] | null;
  updated_at: string | null;
  created_at: string | null;
}
export function richiesteNelRegistro(
  rows: RigaRegistro[],
  richieste: RichiestaFonte[],
  configurazioni: unknown[],
  company: string,
  profile: string | null,
): RigaRegistro[] {
  if (!profile) return rows;
  const out = [...rows];
  const contratti: ContrattoApplicabile[] = (
    configurazioni as {
      id: string;
      company_id: string;
      profilo_id: string | null;
      valido_dal: string;
      revisione: number;
      dati: Omit<
        ContrattoApplicabile,
        "id" | "companyId" | "profiloId" | "dal" | "al" | "revisione"
      >;
    }[]
  ).map(
    (r): ContrattoApplicabile => ({
      ...r.dati,
      id: r.id,
      companyId: r.company_id,
      profiloId: r.profilo_id,
      dal: r.valido_dal,
      al: null,
      revisione: r.revisione,
    }),
  );
  for (const r of richieste) {
    if (
      r.company_id !== company ||
      r.profilo_id !== profile ||
      !["ferie", "permesso"].includes(r.tipo)
    )
      continue;
    const causale = r.tipo === "ferie" ? "ferie" : "permesso_retribuito";
    const active = ultimeVersioni(
      rows.filter(
        (x) => x.tipo === "movimento",
      ) as RigaRegistro<MovimentoEdile>[],
    ).find(
      (x) =>
        x.dati.origine === "hr_richieste:" + r.id &&
        x.dati.stato !== "annullata",
    );
    const base = {
      id: r.id,
      entita_id: r.id,
      company_id: company,
      profilo_id: profile,
      revisione: 0,
      richiesta_id: r.id,
      created_at: r.updated_at ?? r.created_at ?? "",
      created_by: null as string | null,
    };
    const avviso = (nota: string) =>
      out.push({
        ...base,
        tipo: "avviso",
        dati: {
          causale,
          dal: r.data_inizio,
          al: r.data_fine,
          nota,
          richiesta: r.id,
        },
      });
    if (active) {
      if (
        r.stato !== "approvata" ||
        active.dati.origineVersione !== (r.updated_at ?? null)
      )
        avviso(
          "Richiesta HR modificata dopo la consuntivazione: verifica " +
            r.data_inizio,
        );
      continue;
    }
    if (r.stato !== "approvata") continue;
    try {
      const dates = r.consumo_calendario?.length
        ? [...new Set(r.consumo_calendario)].sort()
        : r.data_inizio === r.data_fine
          ? [r.data_inizio]
          : [];
      if (dates.length > 366)
        throw new Error("Calendario approvato da verificare");
      for (const d of dates) {
        dataValida(d);
        if (d < r.data_inizio || d > r.data_fine)
          throw new Error("Calendario approvato fuori periodo");
      }
      if (!dates.length) throw new Error("Calendario approvato da verificare");
      const explicit =
        r.tipo === "permesso"
          ? (r.consumo_permessi ?? r.ore_richieste)
          : r.ore_richieste;
      let giorni: { data: string; minuti: number; orderId: string | null }[];
      if (r.consumo_registro && r.consumo_minuti) {
        giorni = dates.map(data => {
          const g = r.consumo_minuti!.find(g => g.data === data);
          if (!g || !Number.isSafeInteger(g.minuti)) throw new Error("Durata approvata da verificare");
          return { ...g };
        });
      } else if (dates.length === 1 && explicit !== null) {
        giorni = [
          {
            data: dates[0],
            minuti: oreInMinuti(Number(explicit)),
            orderId: null,
          },
        ];
      } else {
        giorni = dates.map((data) => {
          const c = contrattoAllaData(contratti, company, profile, data);
          if (!c) throw new Error("Contratto con decorrenza da configurare");
          return {
            data,
            minuti: minutiPrevisti(c, data),
            orderId: null as string | null,
          };
        });
        if (
          explicit !== null &&
          giorni.reduce((n, g) => n + g.minuti, 0) !==
            oreInMinuti(Number(explicit))
        )
          throw new Error("Durata su più giornate da ripartire");
      }
      if (giorni.some((g) => g.minuti <= 0 || g.minuti > 1440))
        throw new Error("Durata approvata da verificare");
      out.push({
        ...base,
        tipo: "movimento",
        dati: {
          causale,
          tipo: "assenza",
          stato: "approvata",
          giorni,
          nota:
            "Richiesta HR approvata · " + r.data_inizio + " / " + r.data_fine,
          origine: "hr_richieste:" + r.id,
          origineVersione: r.updated_at ?? null,
        },
      });
    } catch (e) {
      avviso(
        (e as Error).message + " · " + r.data_inizio + " / " + r.data_fine,
      );
    }
  }
  return out;
}
