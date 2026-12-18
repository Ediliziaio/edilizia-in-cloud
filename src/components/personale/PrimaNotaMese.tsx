import { ControlloStipendi } from "./ControlloStipendi";
import { lazy, Suspense, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { formatCurrency } from "@/lib/formatters";
import { leggiPrimaNota } from "@/lib/paghe/primaNotaConsulente";
import type { ContoContabile } from "@/lib/contabilita/libroGiornale";
const Nuovo = lazy(() =>
  import("@/components/contabilita/ContabilitaGenerale").then((m) => ({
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
  const [fonte, F] = useState("");
  const [msg, M] = useState("");
  const [busy, B] = useState(false);
  const [doc, D] = useState<Doc>();
  const [f24, A] = useState<string>();
  const [map, S] = useState<Record<string, string>>({});
  const [motivo, R] = useState<string>();
  const [decisioni, decidi] = useState<Record<string, string>>({});
  const [controlli, setControlli] = useState<Record<string, boolean>>({});
  const [riferimento, setRif] = useState("");
  const [ok, O] = useState(false);
  const [replace, X] = useState(false);
  const [newRow, N] = useState<Riga>();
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
  const attivo = s?.fonte === "consulente" && !s.solaLettura;
  const conti = useQuery({
    ...opts,
    queryKey: ["paghe-conti", company],
    enabled: !!s,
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
  const file = doc ?? s?.bozza;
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
      const list = eligible(r);
      const saved = map[r.key] ?? s.mappa[r.key];
      return [
        r.key,
        (saved != null
          ? list.find((c) => c.id === saved)
          : list.find((c) => c.codice === r.codice)
        )?.id ?? "",
      ];
    }),
  );
  const reason = motivo ?? s.bozza?.motivo ?? "";
  const dare = rows.reduce((v, r) => v + Math.max(0, r.cent), 0);
  const avere = rows.reduce((v, r) => v - Math.min(0, r.cent), 0);
  const missing = rows.filter((r) => !mappa[r.key]).length;
  const changed = !s.solaLettura && !!fonte && fonte !== s.fonte;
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
      decidi({});
      setControlli({});
      setRif("");
      F("");
      D(undefined);
      S({});
      R(undefined);
      A(undefined);
      U((n) => n + 1);
      void refreshFinancialQueries(client);
    });
  }
  return (
    <fieldset
      disabled={busy}
      className="space-y-4 rounded-xl border p-4 text-sm"
    >
      <h2 className="text-lg font-semibold">
        Prima nota paghe · {mese}/{anno}
      </h2>
      <div className="flex flex-wrap items-center gap-3">
        {s.solaLettura && (
          <p className="rounded-md bg-blue-50 p-2 text-blue-900">
            Assistenza · sola lettura. Puoi simulare il mese. Le modifiche e gli
            originali sono riservati all’amministratore aziendale.
          </p>
        )}
        <select
          disabled={s.solaLettura}
          className={field}
          aria-label="Fonte contabile"
          value={fonte || s.fonte}
          onChange={(e) => {
            reset();
            F(e.target.value);
          }}
        >
          <option value="cedolini">Automatica dai cedolini</option>
          <option value="consulente">Prima nota del consulente</option>
          <option value="archivio">Solo archivio</option>
        </select>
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
        {s.successiva ? "fino alla modifica del " + s.successiva : "in avanti"}.
        Le registrazioni esistenti restano invariate. Solo la modalità
        automatica genera scritture e nuove scadenze dai cedolini.
      </p>
      <p>
        Netti cedolini <b>{euro(s.netti)}</b> ·{" "}
        {s.versione.id
          ? "Scrittura n. " +
            s.numero +
            " · " +
            formatCurrency(s.esistente) +
            (s.registrata ? " · consulente" : "")
          : "Nessuna scrittura attiva"}
      </p>
      <div role="status" className="font-medium">
        {busy
          ? "Operazione in corso…"
          : msg || pre.error?.message || conti.error?.message}
      </div>
      {s.storico?.length && (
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
                    const b = await rpc<string>("originale", { hash: v.hash });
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
      <ControlloStipendi company={company} anno={anno} mese={mese} />
      {s.diagnosi && (
        <section className="grid gap-2 sm:grid-cols-3">
          {[
            ["Cedolini", s.diagnosi.totale + " · " + euro(s.netti)],
            [
              "Scadenze aperte o assenti",
              s.diagnosi.aperte +
                " · pagato " +
                formatCurrency(s.diagnosi.pagato),
            ],
            [
              "Ritenute dai cedolini",
              s.diagnosi.irpef == null
                ? "Da verificare"
                : formatCurrency(s.diagnosi.irpef),
            ],
          ].map(([label, val]) => (
            <div key={label} className="rounded-lg border p-3">
              <p className="text-muted-foreground">{label}</p>
              <strong>{val}</strong>
            </div>
          ))}
          {!!s.diagnosi.difformi && (
            <p className="sm:col-span-3 text-orange-800">
              Scadenze assenti o di importo diverso dal netto ·{" "}
              {s.diagnosi.difformi}
            </p>
          )}
        </section>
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
      {s.invertite && (
        <details>
          <summary>Scrittura attiva · dettaglio Dare / Avere</summary>
          {s.invertite.map((v, i) => (
            <p key={i}>
              {accounts.find((c) => c.id === v.conto_id)?.codice}{" "}
              {v.descrizione} · {formatCurrency(v.avere)} /{" "}
              {formatCurrency(v.dare)}
            </p>
          ))}
        </details>
      )}
      {!changed && (
        <>
          {!attivo && (
            <p className="rounded-lg bg-blue-50 text-blue-900 p-3">
              Simulazione · Puoi confrontare il PDF con i cedolini e l’F24 senza
              cambiare la fonte né registrare movimenti.
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <label>
              Prima nota PDF (STPRIM){" "}
              <input
                type="file"
                accept=".pdf"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void run(() => read(f));
                }}
              />
            </label>
            <select
              aria-label="Versamento F24"
              className={field}
              value={id}
              onChange={(e) => {
                reset();
                A(e.target.value);
              }}
            >
              <option value="">Seleziona F24</option>
              {valid.map((v) => (
                <option key={v.id} value={v.id}>
                  F24 · {formatCurrency(v.saldo)} · {v.id.slice(0, 6)}
                </option>
              ))}
            </select>
          </div>
          {pre.isFetching && <p>Controllo del prospetto…</p>}
          {file && p && (
            <>
              <p>
                {doc ? "Nuovo PDF" : s.registrata ? "Ultima versione" : "Bozza"}{" "}
                · {file.hash.slice(0, 10)} ·{" "}
                {p.coerente
                  ? "Importi F24 coerenti per codice"
                  : "F24 mancante o diverso. Puoi salvare una bozza."}
              </p>
              <div className="space-y-2 rounded-lg border p-3">
                <strong>
                  {p.blocchi?.length
                    ? "Registrazione sospesa · verifica con il consulente"
                    : "Controlli del mese"}
                </strong>
                {p.blocchi?.map((b) => (
                  <p key={b} className="text-red-700">
                    {b}
                  </p>
                ))}
                <p>
                  Scarto netti {euro(p.scarto)} · Avere su 13.12 collegato
                  all’F24 {euro(p.creditiErario)} · Differenza collaboratori /
                  CXX {euro(p.residuoCxx)}
                </p>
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
              <details>
                <summary>Confronto per codice · prospetto / F24</summary>
                {Array.from(
                  new Set([
                    ...Object.keys(p.attesi),
                    ...Object.keys(p.tributi ?? {}),
                  ]),
                ).map((k) => (
                  <p key={k}>
                    {k} · {euro(p.attesi[k] ?? 0)} / {euro(p.tributi?.[k] ?? 0)}
                  </p>
                ))}
              </details>
              <div className="rounded-lg bg-orange-50 p-3 text-orange-950">
                Netto prospetto {euro(file.nota.netto)} · differenza dai
                cedolini {euro(file.nota.netto - s.netti)}. Verifica
                separatamente ratei ({euro(file.nota.ratei)}) e INAIL (
                {euro(file.nota.inail)}), esclusi come voci autonome. Il debito
                collaboratori include {euro(file.nota.contabilita.quotaInail)}{" "}
                di INAIL. Arrotondamento CXX{" "}
                {euro(
                  (p.attesi.CXX ?? 0) -
                    file.nota.dettaglio.cxx -
                    file.nota.contabilita.quotaCxx,
                )}
                .
              </div>
              <div className="overflow-auto">
                <table className="w-full text-left tabular-nums">
                  <thead>
                    <tr>
                      <th>Voce</th>
                      <th>Conto aziendale · {missing} da scegliere</th>
                      <th>Dare</th>
                      <th>Avere</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr className="border-t" key={r.key}>
                        <td>{r.nome}</td>
                        <td>
                          <select
                            className={field + " max-w-72"}
                            aria-label={r.nome}
                            value={mappa[r.key]}
                            onChange={(e) => {
                              reset();
                              S({ ...map, [r.key]: e.target.value });
                            }}
                          >
                            <option value="">Scegli conto · {r.natura}</option>
                            {eligible(r).map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.codice} · {c.descrizione}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="p-2 text-primary"
                            disabled={!attivo}
                            aria-label={"Crea conto per " + r.nome}
                            onClick={() => {
                              reset();
                              N(r);
                            }}
                          >
                            ＋
                          </button>
                        </td>
                        <td>{r.cent > 0 && euro(r.cent)}</td>
                        <td>{r.cent < 0 && euro(-r.cent)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t font-semibold">
                      <td colSpan={2}>Totali · {rows.length} righe</td>
                      <td>{euro(dare)}</td>
                      <td>{euro(avere)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              {newRow && (
                <Suspense fallback="Caricamento…">
                  <Nuovo
                    companyId={company}
                    tutti={accounts}
                    nome={newRow.nome}
                    onAnnulla={() => N(undefined)}
                    onCreato={(cid) => {
                      S({ ...map, [newRow.key]: cid });
                      N(undefined);
                      void conti.refetch();
                    }}
                  />
                </Suspense>
              )}
              <p>
                Saldo economico {euro(saldo)} · Differenza Dare / Avere{" "}
                {euro(dare - avere)} · Il confronto F24 non certifica il
                pagamento.
              </p>
              <button type="button" className={field} onClick={exportRows}>
                Esporta per verifica (CSV)
              </button>
              {attivo && (
                <>
                  <details open>
                    <summary>Verifiche prima della registrazione</summary>
                    <div className="grid gap-3 md:grid-cols-3 my-3">
                      {["tfr", "inail", "compenso"].map((k) => (
                        <label key={k}>
                          {k === "compenso"
                            ? "Qualifica del compenso"
                            : k.toUpperCase() + " · rilevazione separata"}
                          <select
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
                          </select>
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
                  </details>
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
