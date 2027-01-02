import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { lazy, Suspense, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { leggiImporto } from "@/lib/campo/spese";
import { partiUguali, type QuotaCommessa } from "@/lib/costi/usciteSenzaFattura";
import { imponibileDaTotale, riparti } from "@/lib/costi/controlliSpese";
import { centesimiSpesa, type VoceArchivio } from "@/lib/costi/speseRicevute";

const Collega = lazy(() =>
  import("@/components/fatturazione/CollegaUscitaAFattura").then((m) => ({ default: m.CollegaUscitaAFattura })),
);
export function AzioniSpesa({
  r,
  company,
  modifica,
  fatture,
  commesse,
  chiudi,
  storico,
}: {
  r: VoceArchivio;
  company: string;
  modifica: boolean;
  fatture: boolean;
  storico: boolean;
  commesse: { id: string; nome: string }[];
  chiudi: () => void;
}) {
  const qc = useQueryClient();
  const [versione] = useState(r.updated_at);
  const [edit, modificaForm] = useState(false),
    [collega, fattura] = useState(false),
    [log, apriLog] = useState(false);
  const [nome, descrivi] = useState(r.name),
    [note, annota] = useState(r.notes ?? "");
  const [totale, importo] = useState((centesimiSpesa(r) / 100).toFixed(2).replace(".", ","));
  const [quote, dividi] = useState<QuotaCommessa[]>(() =>
    r.order_id
      ? [{ id: r.order_id, pct: "100" }]
      : Array.isArray(r.allocations)
        ? r.allocations.map((q) => ({ id: q.order_id, pct: String(q.pct) }))
        : [],
  );
  const [cambio, assegna] = useState(false);
  const cronologia = useQuery({
    queryKey: ["cronologia-spesa", company, r.id],
    enabled: storico && log,
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("user_action_log")
        .select("id,created_at,azione,campi_modificati")
        .eq("company_id", company)
        .eq("tabella", "company_costs")
        .eq("record_id", r.id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data;
    },
  });
  const aggiorna = () => {
    refreshFinancialQueries(qc);
    void qc.invalidateQueries({ queryKey: ["cronologia-spesa", company, r.id] });
    void qc.invalidateQueries({ queryKey: ["fattura-allegati", "archivio-spese", company] });
    chiudi();
  };
  const salva = useMutation({
    mutationFn: async () => {
      if (!modifica || !versione || r.category === "spese_cantiere") throw Error("Modifica non consentita");
      if (versione !== r.updated_at) throw Error("La spesa è cambiata. Riaprila prima di modificarla.");
      const valore = leggiImporto(totale);
      if (!valore || !nome.trim()) throw Error("Controlla il totale e la descrizione.");
      if (cambio && quote.some((q) => !commesse.some((c) => c.id === q.id))) throw Error("Seleziona le commesse.");
      const patch = {
        name: nome.trim(),
        notes: note.trim() || null,
        ...(Math.round(valore * 100) !== centesimiSpesa(r)
          ? { amount: imponibileDaTotale(valore, Number(r.vat_rate ?? 0)) }
          : {}),
        ...(cambio ? { ...riparti(quote), mezzo_id: null } : {}),
      };
      const { data, error } = await supabase
        .from("company_costs")
        .update(patch)
        .eq("company_id", company)
        .eq("id", r.id)
        .eq("updated_at", versione)
        .eq("senza_fattura", true)
        .is("annullato_il", null)
        .select("id")
        .single();
      if (error || !data) {
        void qc.invalidateQueries({ queryKey: ["spese-ricevute", company] });
        throw Error("Modifica non confermata. Riapri la spesa e verifica eventuali aggiornamenti.");
      }
    },
    onSuccess: aggiorna,
  });
  function ridistribuisci(v: QuotaCommessa[]) {
    const parti = partiUguali(v.length);
    dividi(v.map((q, i) => ({ ...q, pct: parti[i] })));
    assegna(true);
  }
  return (
    <>
      <div className="sr-gruppo">
        {modifica && r.category !== "spese_cantiere" && r.updated_at && (
          <button className="sr-btn" disabled={salva.isPending} onClick={() => modificaForm(!edit)}>
            {edit ? "Chiudi modifica" : "Modifica"}
          </button>
        )}
        {fatture && modifica && !edit && r.category !== "spese_cantiere" && (
          <button className="sr-btn" onClick={() => fattura(true)}>
            Collega a una fattura
          </button>
        )}
        {storico && (
          <button className="sr-btn" aria-expanded={log} onClick={() => apriLog(!log)}>
            Cronologia
          </button>
        )}
      </div>
      {edit && (
        <fieldset className="sr-col sr-editor" disabled={salva.isPending}>
          <label>
            Descrizione
            <input maxLength={200} value={nome} onChange={(e) => descrivi(e.target.value)} />
          </label>
          <label>
            Totale IVA inclusa
            <input inputMode="decimal" value={totale} onChange={(e) => importo(e.target.value)} />
          </label>
          <label>
            Note
            <textarea value={note} onChange={(e) => annota(e.target.value)} />
          </label>
          {!!commesse.length && (
            <>
              {quote.map((q, i) => (
                <div className="sr-quote" key={i}>
                  <select
                    aria-label="Commessa"
                    value={q.id}
                    onChange={(e) => {
                      assegna(true);
                      dividi(quote.map((x, j) => (i === j ? { ...x, id: e.target.value } : x)));
                    }}
                  >
                    <option value="">Seleziona</option>
                    {commesse.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label="Percentuale"
                    inputMode="decimal"
                    value={q.pct}
                    onChange={(e) => {
                      assegna(true);
                      dividi(quote.map((x, j) => (i === j ? { ...x, pct: e.target.value } : x)));
                    }}
                  />
                  %
                  <button
                    aria-label="Rimuovi quota"
                    onClick={() => ridistribuisci(quote.filter((_, j) => i !== j))}
                  >
                    ×
                  </button>
                </div>
              ))}
              <div className="sr-gruppo">
                <button className="sr-btn" onClick={() => ridistribuisci([...quote, { id: "", pct: "" }])}>
                  + Commessa
                </button>
                <button className="sr-btn" onClick={() => ridistribuisci([])}>
                  Sposta nelle spese generali
                </button>
              </div>
              {cambio && (
                <p>
                  {quote.length ? "Ripartizione su commessa" : "Destinazione: spese generali"}
                  {r.mezzo_id ? " · Il mezzo sarà scollegato" : ""}
                </p>
              )}
            </>
          )}
          {salva.error && <p role="alert">{salva.error.message}</p>}
          <button className={"sr-btn sr-primario "+BOTTONE_NUOVO} onClick={() => salva.mutate()}>
            Salva modifiche
          </button>
        </fieldset>
      )}
      {log && storico && (
        <div>
          {cronologia.isLoading
            ? "Caricamento…"
            : cronologia.isError
              ? "Cronologia non disponibile"
              : cronologia.data?.length
                ? cronologia.data.map((a) => (
                    <p key={a.id}>
                      {new Date(a.created_at).toLocaleString("it-IT")} ·{" "}
                      {a.azione === "insert" ? "Registrazione" : "Modifica"} {a.campi_modificati?.join(", ")}
                    </p>
                  ))
                : "Nessuna variazione visibile"}
        </div>
      )}
      {collega && fatture && modifica && (
        <Suspense fallback="Caricamento…">
          <Collega costo={r} aperto onChiudi={() => fattura(false)} collegata={aggiorna} />
        </Suspense>
      )}
    </>
  );
}
