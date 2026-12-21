import {
  modelloPaghe,
  contoPaghe,
  propostePaghe,
} from "@/lib/contabilita/standardPaghe";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { StoricoPaghe } from "./StoricoPaghe";
import { modelloConti, leggiConti } from "@/lib/paghe/modelloConti";
import { UniformSelect } from "@/components/ui/uniform-select";
import { FileUp, ListChecks } from "lucide-react";
import { useBusteMese } from "@/lib/paghe/useBusteMese";
import { ScartoPaghe } from "./BusteSospese";
import { ControlloStipendi } from "./ControlloStipendi";
import { lazy, Suspense, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { formatCurrency } from "@/lib/formatters";
import { leggiPrimaNota } from "@/lib/paghe/primaNotaConsulente";
import type { ContoContabile } from "@/lib/contabilita/libroGiornale";
const Nuovo = lazy(() =>
  import("@/components/contabilita/NuovoContoVeloce").then((m) => ({
    default: m.NuovoContoVeloce,
  })),
);
type Nota = ReturnType<typeof leggiPrimaNota>;
type Doc = { nota: Nota; hash: string; pdf?: string };
type Riga = {
  nome: string;
  key: string;
  cent: number;
  codice: string | null;
  natura: string;
};
type Importi = Record<string, number>;
const verifiche = {
  compenso: "Qualifica del collaboratore o amministratore e conto di costo",
  tfr: "TFR e ratei, periodo di rilevazione e fondo",
  inail: "INAIL e quota collaboratori",
  cassa: "Cassa Edile, anticipi e PREVEDI senza duplicazioni",
  pagamenti: "Scadenze, movimenti bancari e compensazioni F24",
  commesse: "Costi di commessa distinti dalle registrazioni generali",
};
type Preview = {
  blocchi: string[];
  creditiErario: number;
  residuoCxx: number;
  scarto: number;
  pagamento: null | { stato: string; pagato: number; collegato: boolean };
  voci: Riga[];
  coerente: boolean;
  tributi: Importi | null;
  attesi: Importi;
};
type Stato = {
  solaLettura?: boolean;
  diagnosi: {
    totale: number;
    aperte: number;
    difformi: number;
    mancanti: number;
    pagato: number;
    irpef: number | null;
  };
  accessi?: { autore: string; azione: string; istante: string }[];
  storico?: {
    hash: string;
    data: string;
    registrata: boolean;
    motivo: string;
  }[];
  invertite?: {
    conto_id: string;
    dare: number;
    avere: number;
    descrizione: string;
  }[];
  versione: { id: string | null };
  fonte: string;
  scadenzeAutomatiche?: boolean;
  successiva: string | null;
  netti: number;
  esistente: number;
  numero: number;
  registrata: boolean;
  mappa: Record<string, string>;
  bozza: null | (Doc & { motivo: string; f24: string });
  f24: { id: string; saldo: number; ok: boolean }[];
};
const euro = (v: number) => formatCurrency(v / 100);
const field = "rounded-md border bg-background p-2 text-sm";
const primary =
  "rounded-md bg-primary text-primary-foreground px-4 py-2 disabled:opacity-40";
export function PrimaNotaMese({
  company,
  anno,
  mese,
}: {
  company: string;
  anno: number;
  mese: number;
}) {
  const client = useQueryClient();
  const [vista, V] = useState("Confronto PDF");

  const [simulaConti, setSimulaConti] = useState(false);
  const [panel, showPanel] = useState("Conti");
  const [filename, setFilename] = useState("");
  const [soloMancanti, filtra] = useState(false);
  const [fonte, F] = useState("");
  const [msg, M] = useState("");
  const [busy, B] = useState(false);
  const [doc, D] = useState<Doc | null>();
  const [f24, A] = useState<string>();
  const [noteExcel, setNoteExcel] = useState<Record<string, string>>({});
  const periodoExcel = [company, anno, mese].join("/");
  const [map, S] = useState<Record<string, string>>({});
  const [motivo, R] = useState<string>();
  const [decisioni, decidi] = useState<Record<string, string>>({});
  const [controlli, setControlli] = useState<Record<string, boolean>>({});
  const [riferimento, setRif] = useState("");
  const [ok, O] = useState(false);
  const [replace, X] = useState(false);
  const [batch, setBatch] = useState<string[]>();
  const [newRow, N] = useState<Riga & { ricerca?: string }>();
  const [revision, U] = useState(0);
  async function rpc<T>(action: string, input: object = {}): Promise<T> {
    const { data, error } = await supabase.rpc(
      "paghe_mese" as never,
      {
        p_company: company,
        p_anno: anno,
        p_mese: mese,
        p_azione: action,
        p_input: input,
      } as never,
    );
    if (error) throw new Error(error.message);
    return data as T;
  }
  const key = ["paghe-mese", company, anno, mese, revision];
  const opts = {
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    gcTime: 0,
  };
  const state = useQuery({
    ...opts,
    queryKey: key,
    queryFn: () => rpc<Stato>("leggi"),
    enabled: mese >= 1 && mese <= 12,
  });
  const s = state.data;
  const archivio = useBusteMese(
    company,
    anno,
    mese,
    !!s && vista === "Riepilogo",
  );
  const attivo = s?.fonte === "consulente" && !s.solaLettura;
  const mostraConto = !!s && s.fonte !== "archivio";
  const file = doc === undefined ? s?.bozza : doc;
  const conti = useQuery({
    ...opts,
    queryKey: ["paghe-conti", company],
    enabled: !!s && (!!file || vista === "Scrittura"),
    queryFn: async () => {
      const rows: ContoContabile[] = [];
      for (let i = 0; ; i += 500) {
        const { data, error } = await supabase
          .from("contabilita_conti")
          .select("*")
          .eq("company_id", company)
          .order("codice")
          .range(i, i + 499);
        if (error) throw new Error(error.message);
        rows.push(...(data as ContoContabile[]));
        if (data.length < 500) return rows;
      }
    },
  });
  const valid = s?.f24.filter((x) => x.ok) ?? [];
  const id = f24 ?? s?.bozza?.f24 ?? (valid.length === 1 ? valid[0].id : "");
  const input = {
    nota: file?.nota,
    hash: file?.hash,
    versione: s?.versione,
    f24: id || null,
  };
  const pre = useQuery({
    ...opts,
    queryKey: [...key, file?.hash, id, s?.versione],
    enabled: !!s && !!file,
    queryFn: () => rpc<Preview>("anteprima", input),
  });
  function reset() {
    O(false);
    X(false);
    M("");
  }
  async function run(fn: () => Promise<void>) {
    B(true);
    reset();
    try {
      await fn();
    } catch (e) {
      M(e instanceof Error ? e.message : "Operazione non riuscita");
    } finally {
      B(false);
    }
  }
  async function read(pdf: File) {
    if (pdf.size > 10485760) throw new Error("Seleziona un PDF entro 10 MB");
    const { data } = await supabase
      .from("companies")
      .select("fiscal_code")
      .eq("id", company)
      .single();
    if (!data?.fiscal_code)
      throw new Error("Controlla il codice fiscale aziendale");
    const { righePerPagina } = await import("@/lib/paghe/pdfBustePaga");
    const bytes = new Uint8Array(await pdf.arrayBuffer());
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (n) => n.toString(16).padStart(2, "0"),
    ).join("");
    const pdf64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(new Error("PDF non leggibile"));
      reader.readAsDataURL(pdf);
    });
    decidi({});
    setControlli({});
    setRif("");
    D({
      pdf: pdf64,
      hash,
      nota: leggiPrimaNota(
        await righePerPagina(bytes),
        data.fiscal_code,
        anno,
        mese,
      ),
    });
    R("");
    S({});
    setNoteExcel({});
  }
  if (!mese) return <p>Seleziona un mese.</p>;
  if (!s)
    return (
      <p role="status">
        {state.error?.message ?? "Caricamento della prima nota…"}
      </p>
    );
  const p = pre.data;
  const rows = p?.voci ?? [];
  const accounts = conti.data ?? [];
  const eligible = (r: Riga) =>
    accounts.filter(
      (c) => c.attivo && c.movimentabile && c.natura === r.natura,
    );
  const mappa = Object.fromEntries(
    rows.map((r) => {
      return [r.key, contoPaghe(r, accounts, map[r.key] ?? s.mappa[r.key])];
    }),
  );
  const proposte = propostePaghe(rows, accounts, mappa);
  // Le destinazioni virtuali restano fuori dalla mappa usata per salvare e registrare.
  const virtuali =
    simulaConti && panel === "Mastrini" && mostraConto
      ? proposte.map(({ modello, chiavi }) => ({
          id: "simulazione:" + modello.codice,
          codice: modello.codice,
          descrizione: modello.nome + " (simulato)",
          chiavi,
        }))
      : [];
  const contoSimulato = (key: string) =>
    mappa[key] || virtuali.find((v) => v.chiavi.includes(key))?.id || "";
  const contiSimulati = [...accounts, ...virtuali];
  const selezionate = proposte.filter((g) => batch?.includes(g.modello.codice));
  function creaGruppo() {
    if (
      !batch ||
      !batch.length ||
      !mostraConto ||
      s?.solaLettura ||
      busy ||
      selezionate.length !== batch.length
    )
      return;
    void run(async () => {
      const { data, error } = await supabase.rpc(
        "paghe_crea_conti_standard" as never,
        { p_company: company, p_codici: batch } as never,
      );
      if (error) throw new Error(error.message);
      const ids = data as unknown as Record<string, string>;
      const nuovi: Record<string, string> = {};
      for (const { modello, chiavi } of selezionate) {
        if (!ids?.[modello.codice])
          throw new Error("Aggiorna il piano e controlla i conti creati.");
        for (const k of chiavi) nuovi[k] = ids[modello.codice];
      }
      setBatch(undefined);
      S((prev) => ({ ...prev, ...nuovi }));
      const [aggiornati] = await Promise.all([
        conti.refetch(),
        client.invalidateQueries({
          queryKey: ["contabilita-generale", company, "conti"],
        }),
      ]);
      if (aggiornati.isError)
        throw new Error("Conti creati. Aggiorna il piano prima di proseguire.");
      M(
        "Conti assegnati. Verifica i mastrini e salva la bozza per ricordare le associazioni. Nessuna scrittura registrata.",
      );
    });
  }
  const reason = motivo ?? s.bozza?.motivo ?? "";
  const dare = rows.reduce((v, r) => v + Math.max(0, r.cent), 0);
  const avere = rows.reduce((v, r) => v - Math.min(0, r.cent), 0);
  const missing = rows.filter((r) => !mappa[r.key]).length;
  const changed = !s.solaLettura && !!fonte && fonte !== s.fonte;
  const diagnosi = s.diagnosi;
  const nuoveScadenze = s.scadenzeAutomatiche ?? s.fonte === "cedolini";
  const origineScrittura = s.registrata
    ? "PDF del consulente"
    : "Scrittura precedente";
  const apriProspetto = () => {
    F("");
    V("Confronto PDF");
    showPanel("Conti");
  };
  const squilibrio = (s.invertite ?? []).reduce(
    (n, r) => n + Math.round(r.dare * 100) - Math.round(r.avere * 100),
    0,
  );
  const sospese = archivio.data?.filter((d) => !d.cedolino_id).length;
  const passaggi = [
    [
      archivio.isError
        ? "Archivio da ricontrollare"
        : sospese === undefined
          ? "Verifica dei documenti in corso…"
          : sospese
            ? "Buste senza cedolino collegato · " + sospese
            : "",
      "Scrittura",
    ],
    [
      !diagnosi?.totale
        ? "Verifica i cedolini emessi"
        : diagnosi.mancanti || diagnosi.difformi
          ? "Correggi le scadenze mancanti o difformi"
          : "",
      "Scadenze e banca",
    ],
    [
      (s.versione.id && (!s.invertite?.length || squilibrio !== 0)) ||
      (!s.versione.id && s.fonte === "cedolini")
        ? "Verifica la scrittura e la quadratura Dare/Avere"
        : "",
      "Scrittura",
    ],
    [changed ? "Completa la scelta della fonte" : "", "Impostazioni"],
    [
      p
        ? missing ||
          p.blocchi.length ||
          dare !== avere ||
          !p.coerente ||
          p.scarto ||
          !rows.length
          ? "Risolvi le differenze del prospetto"
          : !s.registrata
            ? "Verifica la proposta prima di registrare"
            : ""
        : file || (s.fonte !== "archivio" && !s.registrata)
          ? file
            ? "Completa il confronto con il consulente"
            : "Importa la prima nota del consulente"
          : "",
      "Confronto PDF",
    ],
    [
      diagnosi?.aperte || Math.round((diagnosi?.pagato ?? 0) * 100) !== s.netti
        ? "Verifica i pagamenti e le distinte in banca"
        : "",
      "Scadenze e banca",
    ],
  ].filter(([titolo]) => titolo);
  function download(blob: Blob, name: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  const saldo = rows.reduce(
    (n, r) => n + (["costo", "ricavo"].includes(r.natura) ? r.cent : 0),
    0,
  );
  function exportRows() {
    const data = [
      ["Voce", "Conto", "Dare", "Avere"],
      ...rows.map((r) => [
        r.nome,
        accounts.find((c) => c.id === mappa[r.key])?.codice ?? "Da scegliere",
        Math.max(0, r.cent) / 100,
        Math.max(0, -r.cent) / 100,
      ]),
      ["Totali", "", dare / 100, avere / 100],
    ];
    download(
      new Blob(
        [
          "\ufeff" +
            data
              .map((row) =>
                row
                  .map((v) =>
                    typeof v === "number"
                      ? v.toFixed(2).replace(".", ",")
                      : '"' +
                        v.replace(/^[\s=+@-]+/, "").replaceAll('"', '""') +
                        '"',
                  )
                  .join(";"),
              )
              .join("\r\n"),
        ],
        { type: "text/csv" },
      ),
      "verifica-" + anno + "-" + mese + ".csv",
    );
  }
  function save(action: string) {
    void run(async () => {
      await rpc(action, {
        ...input,
        pdf: action === "fonte" ? undefined : doc?.pdf,
        mappa,
        motivo: reason,
        fonte,
        verificato: ok,
        controlli,
        decisioni,
        riferimento,
        sostituisci: replace ? s?.versione.id : null,
      });
      M(
        action === "fonte"
          ? "Fonte aggiornata"
          : action === "bozza"
            ? "Bozza salvata"
            : "Prima nota registrata",
      );
      showPanel("Conti");
      filtra(false);
      O(false);
      X(false);
      decidi({});
      setControlli({});
      setRif("");
      F("");
      D(undefined);
      S({});
      setNoteExcel({});
      R(undefined);
      A(undefined);
      U((n) => n + 1);
      void refreshFinancialQueries(client);
    });
  }
  return (
    <fieldset
      disabled={busy}
      className="min-w-0 space-y-3 rounded-xl bg-white border p-4 text-sm"
    >
      <header className="flex items-center gap-3 overflow-x-auto whitespace-nowrap">
        <h2 className="font-semibold text-base">Prima nota paghe</h2>
        <span className="text-xs text-muted-foreground">
          {String(mese).padStart(2, "0")}/{anno}
        </span>
        {s.solaLettura && (
          <span className="rounded border px-2 py-1 text-xs text-muted-foreground">
            Sola lettura
          </span>
        )}
        <div className="ml-auto flex items-center gap-3">
          {vista !== "Confronto PDF" && (
            <button
              type="button"
              className="text-primary"
              onClick={() => {
                F("");
                V("Confronto PDF");
              }}
            >
              Torna al PDF
            </button>
          )}
          <select
            aria-label="Altre funzioni"
            className="rounded-md border bg-white px-2 py-1.5 text-sm"
            value={vista}
            onChange={(e) => {
              F("");
              V(e.target.value);
            }}
          >
            <option value="Confronto PDF">Altre funzioni</option>
            <option value="Scrittura">Scrittura registrata</option>
            <option value="Riepilogo">Chiusura guidata</option>
            <option>Scadenze e banca</option>
            <option>Commesse</option>
            <option>Storico</option>
            <option>Impostazioni</option>
          </select>
        </div>
      </header>
      <div role="status" className="font-medium empty:hidden">
        {busy
          ? "Operazione in corso…"
          : msg || pre.error?.message || conti.error?.message}
      </div>
      {vista === "Storico" && (
        <StoricoPaghe company={company} anno={anno} mese={mese} />
      )}
      {vista === "Riepilogo" && (
        <section aria-label="Controlli del mese">
          <div className="mt-4 flex items-center gap-2">
            <ListChecks size={16} aria-hidden="true" />
            <h3 className="font-semibold">Chiusura guidata</h3>
            <span className="rounded-full bg-slate-100 px-2 py-1 text-xs">
              {passaggi.length
                ? "Da verificare · " + passaggi.length
                : "Controlli preliminari completati"}
            </span>
          </div>
          <div className="mt-1 divide-y overflow-x-auto">
            {passaggi.map(([titolo, tab], i) => (
              <button
                type="button"
                key={titolo}
                onClick={() =>
                  tab === "Confronto PDF" ? apriProspetto() : V(tab)
                }
                className="flex w-full min-w-max items-center gap-3 whitespace-nowrap px-2 py-2 text-left hover:bg-muted"
              >
                <span className="text-xs tabular-nums text-slate-500">
                  {String(i + 1).padStart(2, "0")}
                </span>
                {titolo}
                <span className="ml-auto text-xs text-primary">Apri</span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Controlla anche presenze, F24 e banca. La guida non blocca il mese e
            non registra movimenti.
          </p>
        </section>
      )}
      {vista === "Impostazioni" && (
        <>
          {" "}
          <div className="flex flex-wrap items-center gap-3">
            {s.solaLettura && (
              <p className="rounded-md bg-blue-50 p-2 text-blue-900">
                Assistenza · sola lettura. Puoi simulare il mese. Le modifiche e
                gli originali sono riservati all’amministratore aziendale.
              </p>
            )}
            <label htmlFor="fonte-paghe">Fonte della prima nota</label>
            <UniformSelect
              id="fonte-paghe"
              disabled={s.solaLettura}
              className={field}
              aria-label="Fonte contabile"
              value={fonte || s.fonte}
              onChange={(e) => {
                reset();
                F(e.target.value);
              }}
            >
              <option value="consulente">PDF del consulente</option>
              <option value="cedolini">Genera dai cedolini</option>
              <option value="archivio">Solo archivio</option>
            </UniformSelect>
            {changed && (
              <button
                type="button"
                className={primary}
                onClick={() => save("fonte")}
              >
                Applica da {mese}/{anno}
              </button>
            )}
          </div>
          <p>
            La scelta vale da questo mese{" "}
            {s.successiva
              ? "fino alla modifica del " + s.successiva
              : "in avanti"}
            . Le scritture e le scadenze esistenti restano invariate.{" "}
            {(changed ? fonte === "cedolini" : nuoveScadenze)
              ? "I cedolini emessi generano le scadenze degli stipendi."
              : "Non verranno generate nuove scadenze dai cedolini."}{" "}
            Il PDF genera la scrittura solo dopo la conferma.
          </p>
          {!!s.storico?.length && (
            <details>
              <summary>Versioni e originali PDF</summary>
              {s.storico.map((v, i) => (
                <div className="p-2" key={i}>
                  {new Date(v.data).toLocaleString("it-IT")} ·{" "}
                  {v.registrata ? "Registrazione" : "Bozza"} · {v.motivo}{" "}
                  <button
                    type="button"
                    className={field}
                    onClick={() =>
                      void run(async () => {
                        const b = await rpc<string>("originale", {
                          hash: v.hash,
                        });
                        if (!b) throw new Error("Originale non disponibile");
                        download(
                          new Blob(
                            [Uint8Array.from(atob(b), (c) => c.charCodeAt(0))],
                            { type: "application/pdf" },
                          ),
                          "paghe-" + v.hash.slice(0, 10) + ".pdf",
                        );
                      })
                    }
                  >
                    Scarica PDF
                  </button>
                </div>
              ))}
            </details>
          )}
          {s.accessi && (
            <details>
              <summary>Ultimi accessi alla prima nota del mese</summary>
              {s.accessi.map((a, i) => (
                <div key={i}>
                  {new Date(a.istante).toLocaleString("it-IT")} · {a.azione} ·{" "}
                  {a.autore.slice(0, 8)}
                </div>
              ))}
            </details>
          )}
        </>
      )}
      {vista === "Scadenze e banca" && s.diagnosi && (
        <>
          <div className="flex flex-wrap justify-between gap-2">
            <b>
              {s.diagnosi.totale} cedolini ·{" "}
              {s.diagnosi.aperte - s.diagnosi.mancanti} scadenze aperte ·{" "}
              {s.diagnosi.mancanti} mancanti
            </b>
            <a
              href="/azienda/scadenzario"
              target="_blank"
              rel="noreferrer"
              className="text-primary underline"
            >
              Apri scadenzario ↗
            </a>
          </div>
          <p className="text-muted-foreground">
            {nuoveScadenze
              ? "Il cedolino emesso genera una scadenza per il netto."
              : "Le nuove scadenze dei netti non sono automatiche."}
            Cambiare fonte mantiene le scadenze esistenti. Il confronto PDF non
            crea pagamenti né aggiorna le scadenze. L’F24 segue una scadenza
            separata.
          </p>
          {!!s.diagnosi.difformi && (
            <p role="alert" className="text-orange-800">
              Scadenze mancanti o con importo diverso dal netto ·{" "}
              {s.diagnosi.difformi}
            </p>
          )}
        </>
      )}
      {(vista === "Scadenze e banca" || vista === "Commesse") && (
        <ControlloStipendi
          key={[company, anno, mese, vista].join("/")}
          solaLettura={!!s.solaLettura}
          commesse={vista === "Commesse"}
          company={company}
          anno={anno}
          mese={mese}
        />
      )}
      {vista === "Scrittura" &&
        (s.versione.id && s.invertite?.length ? (
          <>
            <div className="overflow-auto rounded-lg border">
              <table className="w-full text-left tabular-nums [&_td]:p-3 [&_th]:p-3">
                <thead className="bg-muted text-xs">
                  <tr>
                    <th>Conto</th>
                    <th>Descrizione</th>
                    <th className="text-right">Dare</th>
                    <th className="text-right">Avere</th>
                  </tr>
                </thead>
                <tbody>
                  {s.invertite.map((v, i) => (
                    <tr key={i} className="border-t">
                      <td>
                        {accounts.find((c) => c.id === v.conto_id)?.codice ??
                          "—"}
                      </td>
                      <td>{v.descrizione}</td>
                      {[v.avere, v.dare].map((x, j) => (
                        <td key={j} className="text-right whitespace-nowrap">
                          {x ? formatCurrency(x) : "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-800 text-white">
                  <tr>
                    <th colSpan={2}>Totale registrato</th>
                    {(["avere", "dare"] as const).map((k) => (
                      <th key={k} className="text-right whitespace-nowrap">
                        {formatCurrency(
                          s.invertite!.reduce((a, v) => a + Number(v[k]), 0),
                        )}
                      </th>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="text-muted-foreground">
              Il totale della scrittura comprende anche gli oneri. Per
              verificare i pagamenti dei netti apri «Scadenze e banca».
            </p>
          </>
        ) : (
          <p>
            {s.versione.id
              ? "Dettaglio non disponibile"
              : "Nessuna scrittura registrata per il mese."}
          </p>
        ))}
      {(vista === "Scadenze e banca" || vista === "Scrittura") && (
        <ScartoPaghe
          company={company}
          anno={anno}
          mese={mese}
          netti={s.netti}
          diagnosi={s.diagnosi}
          pdf={file?.nota.netto}
        />
      )}
      {vista === "Confronto PDF" && !changed && (
        <>
          <div
            className={
              file
                ? "flex flex-wrap gap-3 items-center"
                : "flex flex-wrap items-center gap-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5"
            }
          >
            {!file && (
              <div className="min-w-0 flex-1 basis-64">
                <h3 className="font-semibold text-slate-900">
                  Prima nota del consulente
                </h3>
                <p className="mt-1 text-slate-600">
                  Carica il PDF per vedere le voci e i conti in Dare e Avere.
                  Solo la conferma registra la prima nota.
                </p>
                <p className="mt-2 text-xs text-muted-foreground">
                  PDF STPRIM generale del mese · fino a 10 MB
                </p>
              </div>
            )}
            <label className="inline-flex cursor-pointer items-center rounded-md bg-blue-600 px-4 h-10 text-white gap-2 focus-within:ring-2 focus-within:ring-offset-2 hover:bg-blue-700">
              <FileUp size={16} />
              {file ? "Cambia PDF" : "Carica PDF del consulente"}
              <input
                type="file"
                className="sr-only"
                aria-label="Prima nota PDF (STPRIM)"
                accept=".pdf"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) {
                    setFilename(f.name);
                    showPanel("Conti");
                    filtra(false);
                    D(null);
                    S({});
                    setNoteExcel({});
                    void run(() => read(f));
                  }
                }}
              />
            </label>

            {file && (
              <>
                <span
                  className="min-w-0 flex-1 truncate text-sm"
                  title={filename}
                >
                  {filename || "Bozza del mese"}
                </span>
                <div className="w-full sm:w-56">
                  <UniformSelect
                    aria-label="Versamento F24"
                    className="h-9 w-full"
                    disabled={busy || !valid.length}
                    value={id}
                    onChange={(e) => {
                      reset();
                      showPanel("Conti");
                      A(e.target.value);
                    }}
                  >
                    <option value="">
                      {valid.length ? "Senza F24" : "F24 non disponibile"}
                    </option>
                    {valid.map((v, i) => (
                      <option key={v.id} value={v.id}>
                        F24 {valid.length > 1 ? "n. " + (i + 1) : ""} ·{" "}
                        {formatCurrency(v.saldo)}
                      </option>
                    ))}
                  </UniformSelect>
                </div>
              </>
            )}
          </div>
          {s.versione.id && (
            <div className="flex flex-wrap items-center gap-2 border-b pb-3 text-sm">
              <button
                type="button"
                className="font-medium text-primary"
                onClick={() => V("Scrittura")}
              >
                {origineScrittura} · n. {s.numero} · {s.invertite?.length ?? 0}{" "}
                righe
              </button>
              <span className="text-muted-foreground">
                {file
                  ? "Per sostituirla devi confermare lo storno."
                  : "Resta attiva anche se carichi un altro PDF."}
              </span>
            </div>
          )}
          {!attivo && (
            <p className="text-sm text-muted-foreground">
              {s.solaLettura ? (
                "Assistenza in sola lettura. Puoi simulare il confronto."
              ) : (
                <>
                  Per registrare il PDF seleziona la fonte del consulente in{" "}
                  <button
                    type="button"
                    className="text-primary underline"
                    onClick={() => V("Impostazioni")}
                  >
                    Impostazioni
                  </button>
                  .
                </>
              )}
            </p>
          )}
          {pre.isFetching && <p>Controllo del prospetto…</p>}
          {file && p && (
            <>
              <div className="grid grid-cols-3 divide-x rounded-lg border bg-slate-50 text-slate-900">
                {[
                  ["Netto del PDF", file.nota.netto],
                  ["Netto dei cedolini", s.netti],
                  ["Differenza da verificare", p.scarto],
                ].map(([label, val]) => (
                  <div
                    key={label}
                    className={
                      "px-2 py-2 sm:px-4 " +
                      (label === "Differenza da verificare" && p.scarto
                        ? "text-red-700"
                        : "")
                    }
                  >
                    <div className="text-xs">{label}</div>
                    <b className="tabular-nums text-xs sm:text-lg">
                      {euro(Number(val))}
                    </b>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {panel !== "Conti" && (
                  <button
                    type="button"
                    className="font-medium text-primary"
                    onClick={() => showPanel("Conti")}
                  >
                    Torna alle voci
                  </button>
                )}
                <select
                  aria-label="Dettagli della verifica"
                  className="rounded-md border px-2 py-1.5 bg-white"
                  value={["Conti", "Conferma"].includes(panel) ? "" : panel}
                  onChange={(e) => {
                    setSimulaConti(false);
                    showPanel(e.target.value || "Conti");
                  }}
                >
                  <option value="">Dettagli</option>
                  <option value="Esito">Controlli e differenze</option>
                  <option>Mastrini</option>
                  <option>F24</option>
                </select>
                {!!p.blocchi?.length && panel !== "Esito" && (
                  <button
                    type="button"
                    className="text-red-700 underline"
                    onClick={() => showPanel("Esito")}
                  >
                    Verifiche richieste ({p.blocchi.length})
                  </button>
                )}
                {attivo && panel !== "Conferma" && (
                  <button
                    type="button"
                    className={primary + " ml-auto"}
                    onClick={() => showPanel("Conferma")}
                  >
                    Vai alla conferma
                  </button>
                )}
              </div>
              {panel === "Esito" && (
                <>
                  <ScartoPaghe
                    company={company}
                    anno={anno}
                    mese={mese}
                    netti={s.netti}
                    diagnosi={s.diagnosi}
                    pdf={file?.nota.netto}
                  />

                  <div className="grid gap-3 lg:grid-cols-[3fr_2fr]">
                    <div className="space-y-2 rounded-lg border p-3">
                      <strong>
                        {p.blocchi?.length
                          ? "Verifiche necessarie prima di registrare il PDF"
                          : "Controlli del mese"}
                      </strong>
                      {p.blocchi?.map((b) => (
                        <p
                          key={b}
                          className="border-l-2 border-orange-400 pl-3 text-orange-900"
                        >
                          {b}
                        </p>
                      ))}

                      {missing > 0 && (
                        <button
                          type="button"
                          className="font-medium text-primary"
                          onClick={() => {
                            filtra(true);
                            showPanel("Conti");
                          }}
                        >
                          Assegna i conti mancanti ({missing})
                        </button>
                      )}
                    </div>
                    <div className="space-y-2 rounded-lg border p-3">
                      <strong>Effetti della conferma</strong>
                      <p>
                        {s.versione.id
                          ? "Storno della scrittura n. " +
                            s.numero +
                            " e sostituzione con il prospetto."
                          : "Nuova scrittura del mese."}
                      </p>
                      <p>Scadenze e pagamenti invariati.</p>
                      <button
                        type="button"
                        className="text-primary underline"
                        onClick={() => V("Scadenze e banca")}
                      >
                        Controlla scadenze e pagamenti
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 text-xs">
                    <button
                      className="text-primary"
                      type="button"
                      onClick={() => showPanel("F24")}
                    >
                      {p.coerente
                        ? "F24 · importi coerenti"
                        : "F24 da verificare"}
                    </button>
                    <p>
                      {p.pagamento
                        ? "F24 · " +
                          p.pagamento.stato +
                          " · " +
                          formatCurrency(p.pagamento.pagato ?? 0) +
                          (p.pagamento.collegato
                            ? " · prima nota collegata"
                            : " · collegamento da verificare")
                        : "Scadenza F24 non collegata"}
                    </p>
                  </div>
                </>
              )}
              {panel === "Mastrini" && (
                <section>
                  <p className="my-2 text-xs text-muted-foreground">
                    Solo la scrittura paghe del mese. Importi positivi in Dare,
                    negativi in Avere. I pagamenti e gli altri movimenti restano
                    esclusi.
                  </p>
                  {mostraConto && proposte.length > 0 && (
                    <label className="my-2 flex items-center gap-2 rounded-md bg-muted p-2 text-sm">
                      <input
                        type="checkbox"
                        checked={simulaConti}
                        onChange={(e) => setSimulaConti(e.target.checked)}
                      />
                      Simula i conti mancanti ({proposte.length}) senza crearli
                    </label>
                  )}
                  {virtuali.some((v) => v.codice === "30.15") && (
                    <p className="mb-2 text-sm">
                      Il conto 30.15 presuppone che il compenso sia
                      dell’amministratore.
                    </p>
                  )}
                  {rows.some((r) => !contoSimulato(r.key)) && (
                    <p className="mb-2 text-orange-800">
                      Simulazione parziale. Assegna i conti nella proposta per
                      completare il confronto.
                    </p>
                  )}
                  <h4 className="font-semibold">
                    Movimenti proposti · {rows.length} voci
                  </h4>
                  <div className="max-h-[36vh] overflow-auto rounded-lg border">
                    <table className="w-full text-right tabular-nums [&_td]:p-2 [&_th]:p-2">
                      <thead className="sticky top-0 bg-muted">
                        <tr>
                          <th className="text-left">Mastrino</th>
                          <th className="text-left">Riga di prima nota</th>
                          <th>Dare</th>
                          <th>Avere</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows
                          .map((r, i) => ({
                            r,
                            i,
                            c: contiSimulati.find(
                              (a) => a.id === contoSimulato(r.key),
                            ),
                          }))
                          .sort((a, b) =>
                            (a.c?.codice ?? "").localeCompare(
                              b.c?.codice ?? "",
                            ),
                          )
                          .map(({ r, i, c }) => (
                            <tr key={r.key} className="border-t">
                              <td className="text-left">
                                {c ? (
                                  c.codice + " · " + c.descrizione
                                ) : (
                                  <span className="text-orange-800">
                                    Da assegnare
                                  </span>
                                )}
                              </td>
                              <td className="text-left">
                                {i + 1} · {r.nome}
                              </td>
                              <td>{r.cent > 0 ? euro(r.cent) : "—"}</td>
                              <td>{r.cent < 0 ? euro(-r.cent) : "—"}</td>
                            </tr>
                          ))}
                      </tbody>
                      <tfoot className="sticky bottom-0 bg-muted">
                        <tr>
                          <th colSpan={2}>Totale proposta</th>
                          <th>{euro(dare)}</th>
                          <th>{euro(avere)}</th>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  <h4 className="mt-4 font-semibold">
                    Variazione netta per conto
                  </h4>
                  {s.versione.id && !s.invertite?.length ? (
                    <p>Scrittura di partenza non disponibile.</p>
                  ) : (
                    <div className="max-h-[42vh] overflow-auto">
                      <table className="w-full text-right tabular-nums [&_td]:p-2 [&_th]:p-2">
                        <thead className="bg-muted">
                          <tr>
                            <th className="text-left">Conto</th>
                            <th>Attuale</th>
                            <th>Proposta</th>
                            <th>Variazione</th>
                          </tr>
                        </thead>
                        <tbody>
                          {Array.from(
                            new Set([
                              ...(s.invertite ?? []).map((v) => v.conto_id),
                              ...rows
                                .map((r) => contoSimulato(r.key))
                                .filter(Boolean),
                            ]),
                          ).map((cid) => {
                            const c = contiSimulati.find((a) => a.id === cid);
                            const prima = (s.invertite ?? [])
                              .filter((v) => v.conto_id === cid)
                              .reduce(
                                (a, v) =>
                                  a +
                                  Math.round(v.avere * 100) -
                                  Math.round(v.dare * 100),
                                0,
                              );
                            const dopo = rows
                              .filter((r) => contoSimulato(r.key) === cid)
                              .reduce((a, r) => a + r.cent, 0);
                            return (
                              <tr key={cid} className="border-t">
                                <td className="text-left">
                                  {!cid
                                    ? "Da assegnare"
                                    : c
                                      ? c.codice + " · " + c.descrizione
                                      : "Conto non disponibile"}
                                </td>
                                <td>{euro(prima)}</td>
                                <td>{euro(dopo)}</td>
                                <td>{cid ? euro(dopo - prima) : "—"}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
              {panel === "F24" && (
                <section className="space-y-2">
                  <p>
                    {p.coerente
                      ? "Importi F24 coerenti per codice"
                      : "F24 mancante o diverso"}
                  </p>
                  <dl className="divide-y tabular-nums">
                    <div className="flex justify-between py-2">
                      <dt>Crediti F24 già in Avere sul conto 13.12</dt>
                      <dd>{euro(p.creditiErario)}</dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt>Scarto contributi collaboratori / CXX</dt>
                      <dd>{euro(p.residuoCxx)}</dd>
                    </div>
                  </dl>{" "}
                  <p>
                    {p.pagamento
                      ? "F24 · " +
                        p.pagamento.stato +
                        " · " +
                        formatCurrency(p.pagamento.pagato ?? 0) +
                        (p.pagamento.collegato
                          ? " · prima nota collegata"
                          : " · collegamento da verificare")
                      : "Scadenza F24 non collegata"}
                  </p>
                  <div className="max-h-[42vh] overflow-auto rounded-lg border">
                    <table className="w-full text-right tabular-nums [&_td]:p-2">
                      <thead className="sticky top-0 z-10 bg-muted text-xs [&_th]:p-2">
                        <tr>
                          <th className="text-left">Codice</th>
                          <th>Prospetto</th>
                          <th>F24</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Array.from(
                          new Set([
                            ...Object.keys(p.attesi),
                            ...Object.keys(p.tributi ?? {}),
                          ]),
                        ).map((k) => (
                          <tr className="border-t" key={k}>
                            <td className="text-left">{k}</td>
                            <td>{euro(p.attesi[k] ?? 0)}</td>
                            <td>
                              {p.tributi?.[k] == null
                                ? "—"
                                : euro(p.tributi[k])}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>{" "}
                  <div className="text-xs text-muted-foreground">
                    Verifica separatamente ratei ({euro(file.nota.ratei)}) e
                    INAIL ({euro(file.nota.inail)}), esclusi come voci autonome.
                    Il debito collaboratori include{" "}
                    {euro(file.nota.contabilita.quotaInail)} di INAIL.
                    Arrotondamento CXX{" "}
                    {euro(
                      (p.attesi.CXX ?? 0) -
                        file.nota.dettaglio.cxx -
                        file.nota.contabilita.quotaCxx,
                    )}
                    .
                  </div>
                </section>
              )}
              {panel === "Conti" && (
                <>
                  <details>
                    <summary className="cursor-pointer text-primary text-xs">
                      Conti da Excel
                    </summary>
                    <div className="mt-2 flex flex-wrap gap-3 items-center">
                      <button
                        type="button"
                        className="text-primary"
                        disabled={busy || !conti.isSuccess}
                        onClick={() =>
                          void run(async () => {
                            const codici = Object.fromEntries(
                              rows.map((r) => [
                                r.key,
                                accounts.find((c) => c.id === mappa[r.key])
                                  ?.codice ?? "",
                              ]),
                            );
                            download(
                              new Blob([
                                await modelloConti(periodoExcel, rows, codici),
                              ]),
                              "paghe-" + anno + "-" + mese + ".xlsx",
                            );
                          })
                        }
                      >
                        Scarica modello Excel
                      </button>
                      <label className="cursor-pointer rounded border px-3 py-1 focus-within:ring-2">
                        Importa conti da Excel
                        <input
                          className="sr-only"
                          type="file"
                          accept=".xlsx"
                          disabled={busy || !conti.isSuccess}
                          onChange={(e) => {
                            const x = e.target.files?.[0];
                            e.target.value = "";
                            if (x)
                              void run(async () => {
                                if (x.size > 1048576)
                                  throw new Error(
                                    "Modello Excel troppo grande (massimo 1 MB)",
                                  );
                                const risultato = await leggiConti(
                                  await x.arrayBuffer(),
                                  periodoExcel,
                                  rows,
                                  accounts,
                                );
                                S(risultato.mappa);
                                setNoteExcel(risultato.note);
                                filtra(false);
                                M(
                                  "Conti importati in simulazione. Verifica le assegnazioni prima di salvare.",
                                );
                              });
                          }}
                        />
                      </label>
                      <p className="text-xs text-muted-foreground">
                        Usa il modello di questo mese. Compila Codice conto e
                        Note. Scrivi “DA CREARE” per lasciare la voce da
                        assegnare. Le note restano in anteprima. Il salvataggio
                        della bozza memorizza i conti.
                      </p>
                    </div>
                  </details>
                  <div className="flex items-center justify-between gap-2">
                    <strong>Voci del PDF · {rows.length} voci</strong>
                    {mostraConto && proposte.length > 0 && (
                      <button
                        className="text-sm font-medium text-primary"
                        type="button"
                        disabled={busy || conti.isFetching || conti.isError}
                        onClick={() =>
                          setBatch(proposte.map((g) => g.modello.codice))
                        }
                      >
                        {s.solaLettura
                          ? "Anteprima conti"
                          : "Crea conti mancanti"}{" "}
                        ({proposte.length})
                      </button>
                    )}
                    {batch && mostraConto && (
                      <Dialog
                        open
                        onOpenChange={(open) => {
                          if (!open && !busy) setBatch(undefined);
                        }}
                      >
                        <DialogContent className="max-h-[90dvh] overflow-y-auto">
                          <DialogTitle>Conti proposti per il mese</DialogTitle>
                          <DialogDescription>
                            {s.solaLettura
                              ? "Solo anteprima. Nessuna modifica consentita."
                              : "Verifica i conti e le voci CEE con il consulente. La conferma aggiunge i conti selezionati al piano aziendale. Non registra paghe o scadenze."}
                          </DialogDescription>
                          {proposte.map(({ modello: m, chiavi }) => (
                            <label
                              key={m.codice}
                              className="flex items-center gap-2 text-sm"
                            >
                              <input
                                type="checkbox"
                                disabled={busy || s.solaLettura}
                                checked={batch.includes(m.codice)}
                                onChange={(e) =>
                                  setBatch(
                                    e.target.checked
                                      ? [...batch, m.codice]
                                      : batch.filter((x) => x !== m.codice),
                                  )
                                }
                              />
                              <span>
                                <strong>
                                  {m.codice} · {m.nome}
                                </strong>
                                <span className="block text-xs text-muted-foreground">
                                  {m.natura} · {m.voce} ·{" "}
                                  {rows
                                    .filter((r) => chiavi.includes(r.key))
                                    .map((r) => r.nome)
                                    .join(", ")}
                                </span>
                              </span>
                            </label>
                          ))}
                          {batch.includes("30.15") && (
                            <p className="text-xs">
                              Seleziona 30.15 solo se il compenso è
                              dell’amministratore.
                            </p>
                          )}
                          {msg && <p role="status">{msg}</p>}
                          {!s.solaLettura && (
                            <button
                              type="button"
                              className={primary}
                              disabled={
                                busy ||
                                !batch.length ||
                                selezionate.length !== batch.length ||
                                conti.isFetching ||
                                conti.isError
                              }
                              onClick={creaGruppo}
                            >
                              Crea e assegna ({selezionate.length})
                            </button>
                          )}
                        </DialogContent>
                      </Dialog>
                    )}
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={soloMancanti}
                        onChange={(e) => filtra(e.target.checked)}
                      />
                      Solo da assegnare ({missing})
                    </label>
                  </div>
                  <div className="overflow-auto max-h-[45vh] rounded-lg border">
                    <table className="w-full whitespace-nowrap text-left tabular-nums [&_td]:px-2 [&_td]:py-2 [&_th]:py-2 [&_tr>*:nth-last-child(-n+2)]:text-right">
                      <thead className="sticky top-0 z-10 bg-muted text-xs [&_th]:p-2">
                        <tr>
                          <th>Voce</th>
                          <th>Conto aziendale · {missing} da scegliere</th>
                          <th>Dare</th>
                          <th>Avere</th>
                        </tr>
                      </thead>
                      <tbody>
                        {soloMancanti && !missing && (
                          <tr>
                            <td colSpan={4}>Tutti i conti sono assegnati.</td>
                          </tr>
                        )}
                        {rows
                          .filter((r) => !soloMancanti || !mappa[r.key])
                          .map((r) => (
                            <tr className="border-t" key={r.key}>
                              <td>
                                {r.nome}
                                {noteExcel[r.key] && (
                                  <small className="block max-w-xs whitespace-normal break-words text-muted-foreground">
                                    {noteExcel[r.key]}
                                  </small>
                                )}
                              </td>
                              <td>
                                <UniformSelect
                                  className={
                                    "h-8 w-56 text-xs " +
                                    (!mappa[r.key]
                                      ? "border-blue-300 text-blue-900"
                                      : "")
                                  }
                                  disabled={busy}
                                  createAction={
                                    mostraConto &&
                                    !busy &&
                                    !conti.isFetching &&
                                    !conti.isError
                                      ? {
                                          label: s.solaLettura
                                            ? "Anteprima nuovo conto"
                                            : "Crea conto",
                                          onCreate: (ricerca) => {
                                            reset();
                                            N({ ...r, ricerca });
                                          },
                                        }
                                      : undefined
                                  }
                                  aria-label={r.nome}
                                  value={mappa[r.key]}
                                  onChange={(e) => {
                                    reset();
                                    S({ ...map, [r.key]: e.target.value });
                                  }}
                                >
                                  <option value="">
                                    Scegli conto · {r.natura}
                                  </option>
                                  {eligible(r).map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.codice} · {c.descrizione}
                                    </option>
                                  ))}
                                </UniformSelect>
                                {mostraConto && (
                                  <button
                                    type="button"
                                    className="p-2 text-primary"
                                    disabled={
                                      busy || conti.isFetching || conti.isError
                                    }
                                    aria-label={
                                      (s.solaLettura
                                        ? "Anteprima conto per "
                                        : "Crea conto per ") + r.nome
                                    }
                                    onClick={() => {
                                      reset();
                                      N(r);
                                    }}
                                  >
                                    {mappa[r.key]
                                      ? "＋"
                                      : s.solaLettura
                                        ? "+ Anteprima"
                                        : "+ Crea conto"}
                                  </button>
                                )}{" "}
                              </td>
                              <td>{r.cent > 0 && euro(r.cent)}</td>
                              <td>{r.cent < 0 && euro(-r.cent)}</td>
                            </tr>
                          ))}
                      </tbody>
                      <tfoot className="sticky bottom-0 bg-background">
                        <tr className="border-t font-semibold">
                          <td colSpan={2}>Totale di tutte le voci</td>
                          <td>{euro(dare)}</td>
                          <td>{euro(avere)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  {newRow && mostraConto && (
                    <Dialog
                      open
                      onOpenChange={(open) => {
                        if (!open) N(undefined);
                      }}
                    >
                      <DialogContent className="max-h-[90dvh] overflow-y-auto">
                        <DialogTitle>
                          {newRow.nome} · {newRow.natura}
                        </DialogTitle>
                        <DialogDescription>
                          {s.solaLettura
                            ? "Solo anteprima. La creazione è riservata agli amministratori dell’azienda."
                            : "“Crea e usa” aggiunge il conto al piano aziendale e lo seleziona per questa voce. La prima nota resta in simulazione."}
                          {newRow.key === "compensi" &&
                            " Per il compenso amministratore verifica che la voce CEE sia B.7."}
                        </DialogDescription>
                        <Suspense fallback="Caricamento…">
                          <Nuovo
                            companyId={company}
                            tutti={accounts}
                            naturaPaghe={newRow.natura}
                            solaLettura={s.solaLettura}
                            modello={modelloPaghe(newRow.key, newRow.natura)}
                            nome={
                              newRow.ricerca ||
                              (newRow.key === "compensi"
                                ? newRow.nome
                                : (modelloPaghe(newRow.key, newRow.natura)
                                    ?.nome ?? newRow.nome))
                            }
                            onAnnulla={() => N(undefined)}
                            onCreato={(cid) => {
                              S((previous) => ({
                                ...previous,
                                [newRow.key]: cid,
                              }));
                              N(undefined);
                              void conti.refetch();
                            }}
                          />
                        </Suspense>
                      </DialogContent>
                    </Dialog>
                  )}
                </>
              )}
              {(panel === "Conti" || panel === "Esito") && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <p>
                    Saldo economico {euro(saldo)} · Differenza Dare / Avere{" "}
                    {euro(dare - avere)} · Il confronto F24 non certifica il
                    pagamento.
                  </p>
                  <button type="button" className={field} onClick={exportRows}>
                    Esporta per verifica (CSV)
                  </button>
                </div>
              )}
              {attivo && panel === "Conferma" && (
                <>
                  <strong>Verifiche prima della registrazione</strong>
                  {(!!missing || !!p.blocchi?.length) && (
                    <p role="alert">
                      Controlla l’esito e completa le assegnazioni prima di
                      registrare.
                    </p>
                  )}
                  <div className="grid gap-3 md:grid-cols-3 my-3">
                    {["tfr", "inail", "compenso"].map((k) => (
                      <label key={k}>
                        {k === "compenso"
                          ? "Qualifica del compenso"
                          : k.toUpperCase() + " · rilevazione separata"}
                        <UniformSelect
                          value={decisioni[k] ?? ""}
                          className={field + " w-full"}
                          onChange={(e) => {
                            reset();
                            setControlli({});
                            decidi({ ...decisioni, [k]: e.target.value });
                          }}
                        >
                          <option value="">Da verificare</option>
                          {k === "compenso" ? (
                            <>
                              <option value="amministratore">
                                Amministratore · B7
                              </option>
                              <option value="collaboratore">
                                Collaboratore
                              </option>
                              <option value="altro">Altro documentato</option>
                            </>
                          ) : (
                            <>
                              <option value="periodica">Periodica</option>
                              <option value="chiusura">In chiusura</option>
                            </>
                          )}
                          <option
                            disabled={
                              Number(
                                k === "compenso"
                                  ? file.nota.contabilita.compensi
                                  : k === "tfr"
                                    ? file.nota.ratei
                                    : file.nota.inail,
                              ) > 0
                            }
                            value="assente"
                          >
                            Voce assente
                          </option>
                        </UniformSelect>
                      </label>
                    ))}
                  </div>
                  <p>
                    Queste scelte documentano la verifica. Le rilevazioni
                    separate restano a carico dell’amministrazione.
                  </p>
                  {Object.entries(verifiche).map(([k, label]) => (
                    <label key={k} className="block my-2">
                      <input
                        type="checkbox"
                        checked={!!controlli[k]}
                        onChange={(e) => {
                          reset();
                          setControlli({
                            ...controlli,
                            [k]: e.target.checked,
                          });
                        }}
                      />{" "}
                      {label}
                    </label>
                  ))}
                  <input
                    className={field + " w-full"}
                    placeholder="Data e riferimento della verifica del consulente"
                    value={riferimento}
                    onChange={(e) => {
                      reset();
                      setRif(e.target.value);
                    }}
                  />
                  <textarea
                    className={field + " w-full"}
                    placeholder="Documenta le differenze e le verifiche concordate con il consulente"
                    value={reason}
                    onChange={(e) => {
                      reset();
                      R(e.target.value);
                    }}
                  />
                  <label className="block">
                    <input
                      type="checkbox"
                      checked={ok}
                      onChange={(e) => O(e.target.checked)}
                    />{" "}
                    Ho verificato conti, scostamenti, ratei e contributi con il
                    consulente
                  </label>
                  {s.versione.id && (
                    <label className="block">
                      <input
                        type="checkbox"
                        checked={replace}
                        onChange={(e) => X(e.target.checked)}
                      />{" "}
                      Autorizzo lo storno della scrittura n. {s.numero} e la
                      sostituzione con questa prima nota
                    </label>
                  )}
                  <div className="flex gap-3">
                    <button
                      type="button"
                      className={field}
                      onClick={() => save("bozza")}
                    >
                      Salva bozza
                    </button>
                    <button
                      type="button"
                      className={primary}
                      disabled={
                        !ok ||
                        !decisioni.tfr ||
                        !decisioni.inail ||
                        !decisioni.compenso ||
                        (decisioni.compenso === "amministratore" &&
                          accounts
                            .find((c) => c.id === mappa.compensi)
                            ?.voce_cee?.replaceAll(".", "")
                            .toUpperCase() !== "B7") ||
                        !p.blocchi ||
                        !!p.blocchi.length ||
                        riferimento.trim().length < 5 ||
                        Object.keys(verifiche).some((k) => !controlli[k]) ||
                        !!missing ||
                        !p.coerente ||
                        !dare ||
                        dare !== avere ||
                        reason.trim().length < 5 ||
                        (!!s.versione.id && !replace)
                      }
                      onClick={() => save("conferma")}
                    >
                      Registra prima nota
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </fieldset>
  );
}
