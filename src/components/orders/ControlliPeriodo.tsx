import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { anomaliePeriodo } from "@/lib/rendiconti/controlliBozza";
import type { RendicontoAzienda } from "@/lib/rendiconti/rendicontiAzienda";
import { formatCurrency } from "@/lib/formatters";

export function ControlliPeriodo({
  dati,
  companyId,
  cerca,
}: {
  dati: RendicontoAzienda[];
  companyId: string;
  cerca: (s: string) => void;
}) {
  const t = useT();
  const gruppi = useMemo(() => anomaliePeriodo(dati), [dati]);
  const [filtro, seleziona] = useState<keyof typeof gruppi | "campo" | null>(
    null,
  );
  const [limite, mostra] = useState(20);
  const campo = useQuery({
    queryKey: [
      "appalto-rendiconto",
      "rapportini-incompleti",
      companyId,
      limite,
    ],
    queryFn: async () => {
      const { data, error, count } = await supabase
        .from("campo_rapportini_visibili")
        .select("id,order_id,data_lavoro,stato", { count: "exact" })
        .eq("company_id", companyId)
        .is("annullato_at", null)
        .in("stato", ["bozza", "rifiutato"])
        .order("data_lavoro")
        .order("id")
        .limit(limite);
      if (error) throw error;
      return { elenco: data, totale: count ?? data.length };
    },
  });
  const pulsanti = [
    [
      "prezzi",
      t("Righe senza prezzo"),
      gruppi.prezzi.reduce((n, r) => n + r.senza_prezzo, 0),
    ],
    [
      "campo",
      t("Rapportini in bozza o rifiutati"),
      campo.isError ? "!" : (campo.data?.totale ?? "…"),
    ],
    ["giornalieri", t("Giornalieri da verificare"), gruppi.giornalieri.length],
    ["senzaCliente", t("Senza committente"), gruppi.senzaCliente.length],
    ["attesa", t("Giornate e gruppi da rendicontare"), gruppi.attesa.length],
  ] as const;
  const righe = filtro && filtro !== "campo" ? gruppi[filtro] : [];
  return (
    <section
      aria-label={t("Controlli prima della fatturazione")}
      className="rounded-xl border bg-white p-3 text-xs"
    >
      <h3 className="mb-2 font-semibold">
        {t("Controlli prima della fatturazione")} · {t("Tutte le commesse")}
      </h3>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {pulsanti.map(([id, nome, n]) => (
          <button
            key={id}
            type="button"
            aria-label={`${n} ${nome}`}
            aria-pressed={filtro === id}
            className="rounded-lg bg-slate-50 p-2 text-left aria-pressed:ring-2 aria-pressed:ring-orange-500"
            onClick={() => {
              seleziona(filtro === id ? null : id);
              mostra(20);
            }}
          >
            <strong
              className={
                n && id !== "attesa"
                  ? "block text-base text-amber-800"
                  : "block text-base"
              }
            >
              {n}
            </strong>
            {nome}
          </button>
        ))}
      </div>
      {campo.isError && (
        <p role="alert">
          {t("Rapportini non disponibili")} ·{" "}
          <button className="underline" onClick={() => void campo.refetch()}>
            {t("Riprova")}
          </button>
        </p>
      )}
      {filtro && (
        <div className="mt-2 max-h-56 divide-y overflow-auto">
          {filtro === "campo"
            ? campo.data?.elenco?.map((r) => (
                <div key={r.id} className="flex justify-between gap-2 py-2">
                  <span>
                    {r.data_lavoro} ·{" "}
                    {r.stato === "bozza" ? t("In bozza") : t("Rifiutato")}
                  </span>
                  {r.order_id ? (
                    <Link
                      className="underline"
                      to={`/azienda/ordini/${r.order_id}`}
                    >
                      {t("Apri la commessa")}
                    </Link>
                  ) : (
                    t("Senza commessa")
                  )}
                </div>
              ))
            : righe.slice(0, limite).map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap justify-between gap-2 py-2"
                >
                  <span>
                    {r.data} · {r.commessa_codice ?? r.commessa_nome} ·{" "}
                    {r.committente_nome}
                    {filtro === "prezzi" && (
                      <>
                        {" "}
                        · {r.senza_prezzo} {t("senza prezzo")}
                      </>
                    )}
                    {filtro === "giornalieri" && (
                      <>
                        {" "}
                        · {r.stato === "bozza" && t("In bozza")}{" "}
                        {r.righe === 0 && t("Nessuna riga")}{" "}
                        {r.rapportini_nuovi > 0 && t("Nuovi rapportini")}{" "}
                        {r.rapportini_ritirati > 0 && t("Rapportini ritirati")}
                      </>
                    )}
                    {filtro === "attesa" && <> · {formatCurrency(r.totale)}</>}
                  </span>
                  {filtro === "attesa" && r.committente_id ? (
                    <button
                      className="underline"
                      onClick={() => {
                        cerca(r.commessa_codice || r.commessa_nome);
                        seleziona(null);
                      }}
                    >
                      {t("Filtra elenco")}
                    </button>
                  ) : (
                    <Link
                      className="underline"
                      to={`/azienda/ordini/${r.order_id}`}
                    >
                      {t("Apri la commessa")}
                    </Link>
                  )}
                </div>
              ))}
          {(filtro === "campo" ? (campo.data?.totale ?? 0) : righe.length) >
            limite && (
            <button
              className="py-2 underline"
              onClick={() => mostra(limite + 20)}
            >
              {t("Mostra altri")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
