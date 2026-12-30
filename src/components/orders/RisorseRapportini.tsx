import { Building2, Ruler, Search, Truck, UsersRound } from "lucide-react";
import { SezioneCantiere } from "./SezioneCantiere";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  nomeCantiere,
  personeDi,
  statoDi,
  type RapportinoRiga,
} from "@/lib/orders/rapportiniMese";
import { leggiValori } from "../../../supabase/functions/_shared/moduliCantiere";
import {
  conImpieghi,
  colonneImpieghi,
  type Impiego,
} from "../../../supabase/functions/_shared/mezziGiornale";

type Voce = {
  tipo: string;
  nome: string;
  quantita: number | null;
  unita: string;
};
function risorse(r: RapportinoRiga): Voce[] {
  const voci: Voce[] = personeDi(r).map((p) => ({
    tipo: p.ditta ? "Ditte" : "Persone",
    nome: p.nome,
    quantita: p.ore,
    unita: "h",
  }));
  for (const m of Array.isArray(r.mezzi_usati) ? r.mezzi_usati : []) {
    if (m?.nome)
      voci.push({
        tipo: "Mezzi",
        nome: m.nome,
        quantita: m.ore == null ? null : Number(m.ore),
        unita: "h",
      });
  }
  for (const f of Array.isArray(r.fasi_lavorate) ? r.fasi_lavorate : []) {
    for (const v of Array.isArray(f?.sottofasi_avanzate)
      ? f.sottofasi_avanzate
      : []) {
      if (v?.quantita != null)
        voci.push({
          tipo: "Lavorazioni",
          nome: [f.nome, v.nome].filter(Boolean).join(" · "),
          quantita: Number(v.quantita),
          unita: v.unita ?? "",
        });
    }
  }
  return voci;
}

export function RisorseRapportini({
  righe,
  azienda,
  apri,
}: {
  righe: RapportinoRiga[];
  azienda: string;
  apri: (id: string) => void;
}) {
  const t = useT();
  const [aperto, mostra] = useState(false);
  const [tipo, scegli] = useState("Persone");
  const [filtro, cerca] = useState("");
  const validi = righe.filter((r) =>
    ["inviato", "approvato"].includes(statoDi(r)),
  );
  const registro = useQuery({
    queryKey: ["rapportini-impieghi", azienda, validi.map((r) => r.id)],
    enabled: aperto && tipo === "Mezzi" && !!azienda,
    queryFn: async () => {
      const dati: Impiego[] = [];
      for (let i = 0; i < validi.length; i += 100) {
        const ids = validi.slice(i, i + 100).map((r) => r.id);
        for (let da = 0; ; da += 500) {
          const { data, error } = await supabase
            .from("mezzi_giornate")
            .select(colonneImpieghi)
            .eq("company_id", azienda)
            .eq("usato", true)
            .in("rapportino_id", ids)
            .order("id")
            .range(da, da + 499);
          if (error) throw error;
          dati.push(...((data ?? []) as unknown as Impiego[]));
          if (!data || data.length < 500) break;
        }
      }
      return dati;
    },
  });
  const righeVisibili = aperto
    ? conImpieghi(validi, registro.data ?? []).flatMap((r) => {
        const stato = leggiValori(r.campi_extra).find(
          (c) => c.chiave === "stato_lavoro",
        )?.valore;
        const autore =
          r.compilatore ||
          [r.operaio?.first_name, r.operaio?.last_name]
            .filter(Boolean)
            .join(" ");
        return risorse(r)
          .filter(
            (v) =>
              v.tipo === tipo &&
              v.nome
                .toLocaleLowerCase("it")
                .includes(filtro.trim().toLocaleLowerCase("it")),
          )
          .map((v) => ({ r, v, autore, stato }));
      })
    : [];
  return (
    <SezioneCantiere
      icona={UsersRound}
      titolo={t("Persone, ditte, mezzi e quantità")}
      onToggle={mostra}
    >
      {aperto && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <div className="grid w-full grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:w-auto sm:grid-cols-4 dark:bg-muted">
              {Object.entries({
                Persone: UsersRound,
                Ditte: Building2,
                Mezzi: Truck,
                Lavorazioni: Ruler,
              }).map(([k, Icona]) => (
                <button
                  type="button"
                  key={k}
                  aria-pressed={tipo === k}
                  className="flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-1.5 text-xs font-medium text-slate-600 hover:bg-card aria-pressed:bg-orange-50 aria-pressed:font-semibold aria-pressed:text-[color:var(--blu)] aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-orange-200 aria-pressed:[&_svg]:text-orange-600 dark:text-white dark:aria-pressed:bg-background dark:aria-pressed:text-white"
                  onClick={() => {
                    scegli(k);
                    cerca("");
                  }}
                >
                  <Icona aria-hidden className="size-4 shrink-0" />
                  {t(k)}
                </button>
              ))}
            </div>
            <label className="relative flex min-w-0 flex-1 items-center max-sm:basis-full sm:min-w-44">
              <Search
                aria-hidden
                className="absolute left-3 size-4 text-slate-500"
              />
              <input
                type="search"
                aria-label={t("Cerca risorsa")}
                placeholder={t("Cerca per nome")}
                value={filtro}
                onChange={(e) => cerca(e.target.value)}
                className="h-11 w-full rounded-xl border bg-background pl-9 pr-2 text-base sm:text-sm"
              />
            </label>
          </div>
          {tipo === "Mezzi" && registro.isError ? (
            <button type="button" onClick={() => void registro.refetch()}>
              {t("Registro mezzi non disponibile. Riprova")}
            </button>
          ) : tipo === "Mezzi" && registro.isLoading ? (
            <p role="status">{t("Caricamento…")}</p>
          ) : !righeVisibili.length ? (
            <p role="status" className="rounded-lg bg-muted p-3 text-sm">
              {filtro.trim()
                ? t("Nessun risultato")
                : t("Nessuna voce nei rapportini inviati o approvati.")}
            </p>
          ) : (
            <div className="max-h-80 divide-y overflow-auto border-t">
              {righeVisibili.map(({ r, v, autore, stato }, i) => (
                <button
                  key={r.id + i}
                  type="button"
                  onClick={() => apri(r.id)}
                  className="grid w-full grid-cols-[minmax(0,1fr)_fit-content(45%)] items-center gap-2 px-1 py-3 text-left text-sm hover:bg-muted"
                >
                  <span className="min-w-0 break-words">
                    <strong className="font-semibold text-[color:var(--blu)] dark:text-white">
                      {v.nome}
                    </strong>
                    <span className="block text-xs leading-5">
                      {nomeCantiere(r)} ·{" "}
                      {r.data_lavoro.split("-").reverse().join("/")}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {t("Compilato da")} {autore || "—"}{" "}
                      {typeof stato === "string" && " · " + stato}
                    </span>
                  </span>
                  <span className="min-w-0 break-words text-right font-semibold tabular-nums">
                    {v.quantita == null || !Number.isFinite(v.quantita)
                      ? "—"
                      : v.quantita.toLocaleString("it-IT", {
                          maximumFractionDigits: 4,
                        }) +
                        " " +
                        v.unita}
                    <span
                      className={`mt-1 block rounded-md px-2 py-1 text-[11px] font-medium leading-tight ${r.da_ricontrollare ? "bg-orange-100 text-orange-900" : statoDi(r) === "approvato" ? "bg-emerald-50 text-emerald-800" : "bg-blue-50 text-blue-800"}`}
                    >
                      {t(
                        r.da_ricontrollare
                          ? "Da ricontrollare"
                          : statoDi(r) === "approvato"
                            ? "Approvato"
                            : "Dichiarato",
                      )}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </SezioneCantiere>
  );
}
