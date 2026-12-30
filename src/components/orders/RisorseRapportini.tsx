import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomeCantiere, personeDi, statoDi, type RapportinoRiga } from "@/lib/orders/rapportiniMese";
import { leggiValori } from "../../../supabase/functions/_shared/moduliCantiere";
import { conImpieghi, colonneImpieghi, type Impiego } from "../../../supabase/functions/_shared/mezziGiornale";

type Voce = { tipo: string; nome: string; quantita: number | null; unita: string };
function risorse(r: RapportinoRiga): Voce[] {
  const voci: Voce[] = personeDi(r).map((p) => ({
    tipo: p.ditta ? "Ditte" : "Persone",
    nome: p.nome,
    quantita: p.ore,
    unita: "h",
  }));
  for (const m of Array.isArray(r.mezzi_usati) ? r.mezzi_usati : []) {
    if (m?.nome)
      voci.push({ tipo: "Mezzi", nome: m.nome, quantita: m.ore == null ? null : Number(m.ore), unita: "h" });
  }
  for (const f of Array.isArray(r.fasi_lavorate) ? r.fasi_lavorate : []) {
    for (const v of Array.isArray(f?.sottofasi_avanzate) ? f.sottofasi_avanzate : []) {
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
  const validi = righe.filter((r) => ["inviato", "approvato"].includes(statoDi(r)));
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
        const stato = leggiValori(r.campi_extra).find((c) => c.chiave === "stato_lavoro")?.valore;
        const autore = r.compilatore || [r.operaio?.first_name, r.operaio?.last_name].filter(Boolean).join(" ");
        return risorse(r)
          .filter(
            (v) =>
              v.tipo === tipo && v.nome.toLocaleLowerCase("it").includes(filtro.trim().toLocaleLowerCase("it")),
          )
          .map((v) => ({ r, v, autore, stato }));
      })
    : [];
  return (
    <details onToggle={(e) => mostra(e.currentTarget.open)} className="rounded-xl border bg-card px-4">
      <summary className="cursor-pointer py-3 text-sm font-semibold">
        {t("Persone, ditte, mezzi e quantità")}
      </summary>
      {aperto && (
        <div className="space-y-3 pb-3">
          <div className="flex flex-wrap gap-2">
            {["Persone", "Ditte", "Mezzi", "Lavorazioni"].map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={tipo === k}
                className="rounded-full border px-3 py-2 text-xs font-medium aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary"
                onClick={() => {
                  scegli(k);
                  cerca("");
                }}
              >
                {t(k)}
              </button>
            ))}
            <input
              aria-label={t("Cerca risorsa")}
              placeholder={t("Cerca per nome")}
              value={filtro}
              onChange={(e) => cerca(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2 text-sm max-sm:basis-full"
            />
          </div>
          {tipo === "Mezzi" && registro.isError ? (
            <button type="button" onClick={() => void registro.refetch()}>
              {t("Registro mezzi non disponibile. Riprova")}
            </button>
          ) : tipo === "Mezzi" && registro.isLoading ? (
            <p role="status">{t("Caricamento…")}</p>
          ) : !righeVisibili.length ? (
            <p className="text-sm">{t("Nessuna voce nei rapportini inviati o approvati.")}</p>
          ) : (
            <div className="max-h-80 divide-y overflow-auto">
              {righeVisibili.map(({ r, v, autore, stato }, i) => (
                <button
                  key={r.id + i}
                  type="button"
                  onClick={() => apri(r.id)}
                  className="grid w-full grid-cols-[1fr_auto] items-center gap-3 p-2 text-left text-sm hover:bg-muted"
                >
                  <span className="min-w-0 break-words">
                    <strong>{v.nome}</strong> · {nomeCantiere(r)}
                    <span className="block text-xs text-muted-foreground">
                      {r.data_lavoro.split("-").reverse().join("/")} · {t("Compilato da")} {autore || "—"}{" "}
                      {typeof stato === "string" && " · " + stato}
                    </span>
                  </span>
                  <span className="text-right font-semibold tabular-nums">
                    {v.quantita == null || !Number.isFinite(v.quantita)
                      ? "—"
                      : v.quantita.toLocaleString("it-IT", { maximumFractionDigits: 4 }) + " " + v.unita}
                    <span className="block text-xs font-normal">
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
    </details>
  );
}
