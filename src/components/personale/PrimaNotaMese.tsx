import { useDoveCosto, usePagheAltrove, type DoveCosto } from "@/hooks/usePagheScoperte";
import { CostoAltrove } from "./CostoAltrove";
import {
  contoInsolito,
  contoPaghe,
  propostePaghe,
} from "@/lib/contabilita/standardPaghe";
import { StoricoPaghe } from "./StoricoPaghe";
import { UniformSelect } from "@/components/ui/uniform-select";
import { FileUp, ListChecks } from "lucide-react";
import { useBusteMese } from "@/lib/paghe/useBusteMese";
import { ScartoPaghe } from "./BusteSospese";
import { ControlloStipendi } from "./ControlloStipendi";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { formatCurrency } from "@/lib/formatters";
import { leggiPrimaNota } from "@/lib/paghe/primaNotaConsulente";
import {
  leggiModelloPrimaNota,
  modelloPrimaNota,
  quadratureModello,
  tipoOriginale,
} from "@/lib/paghe/modelloPrimaNota";
import type { ContoContabile } from "@/lib/contabilita/libroGiornale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { PassoPrimaNota } from "@/lib/paghe/spiegaBlocchi";
import {
  controlliConferma,
  controlliPerServer,
} from "@/lib/paghe/controlliConferma";
import { PassiPrimaNota } from "./primaNota/PassiPrimaNota";
import { PassoVoci } from "./primaNota/PassoVoci";
import { PassoConti } from "./primaNota/PassoConti";
import { PassoAnteprima } from "./primaNota/PassoAnteprima";
import { PassoConferma } from "./primaNota/PassoConferma";
import { MessaggioServer } from "./primaNota/MessaggioServer";
import type {
  Doc,
  EsitoConferma,
  Preview,
} from "./primaNota/tipi";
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
  /** `personale` falso: un F24 senza tributi delle paghe, per esempio la sola IVA. */
  f24: { id: string; saldo: number; ok: boolean; personale?: boolean }[];
  // Mesi con cedolini e senza prima nota paghe: bloccano la chiusura dell'esercizio.
  scoperti?: { anno: number; mese: number; cedolini: number; netti: number }[];
  altrove?: { motivo: string; data: string; dove: DoveCosto } | null;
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
  const t = useT();
  const [vista, V] = useState("Confronto PDF");

  const [panel, showPanel] = useState<PassoPrimaNota>("Voci");
  const [filename, setFilename] = useState("");
  const [fonte, F] = useState("");
  const [msg, M] = useState("");
  const [errore, E] = useState("");
  const [busy, B] = useState(false);
  const [doc, D] = useState<Doc | null>();
  const [f24, A] = useState<string>();
  const periodoExcel = [company, anno, mese].join("/");
  const [map, S] = useState<Record<string, string>>({});
  const [motivo, R] = useState<string>();
  const [decisioni, decidi] = useState<Record<string, string>>({});
  const [manuali, setManuali] = useState<Record<string, boolean>>({});
  const [riferimento, setRif] = useState("");
  const [ok, O] = useState(false);
  const [replace, X] = useState(false);
  const [revision, U] = useState(0);
  const [segnaAltrove, setSegnaAltrove] = useState(false);
  const altrove = usePagheAltrove(company, anno);
  const doveCosto = useDoveCosto();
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
  // L'F24 delle paghe si sceglie da solo quando è uno. Quello della bozza vale finché c'è: una correzione lo sostituisce.
  const paghe = valid.filter((x) => x.personale !== false);
  const id =
    f24 ??
    s?.f24.find((x) => x.id === s.bozza?.f24)?.id ??
    (paghe.length === 1 ? paghe[0].id : "");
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
    E("");
  }
  async function run(fn: () => Promise<void>) {
    B(true);
    reset();
    try {
      await fn();
    } catch (e) {
      E(e instanceof Error ? e.message : t("Operazione non riuscita"));
    } finally {
      B(false);
    }
  }
  async function codiceFiscale() {
    const { data } = await supabase
      .from("companies")
      .select("fiscal_code")
      .eq("id", company)
      .single();
    if (!data?.fiscal_code)
      throw new Error(t("Controlla il codice fiscale aziendale"));
    return data.fiscal_code as string;
  }
  /** Il modello Excel del mese: precompilato con la prima nota già letta, se c'è. */
  async function scaricaModello() {
    const buffer = await modelloPrimaNota(
      await codiceFiscale(),
      anno,
      mese,
      file?.nota,
    );
    const url = URL.createObjectURL(
      new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download =
      "prima-nota-paghe-" + anno + "-" + String(mese).padStart(2, "0") + ".xlsx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  /** Il PDF STPRIM, oppure il modello Excel/CSV compilato dal consulente. */
  async function leggiProspetto(bytes: Uint8Array, nome: string, cf: string) {
    const pdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44;
    if (!pdf)
      return leggiModelloPrimaNota(bytes.slice().buffer, nome, cf, anno, mese);
    const { righePerPagina } = await import("@/lib/paghe/pdfBustePaga");
    const pagine = await righePerPagina(bytes);
    try {
      return leggiPrimaNota(pagine, cf, anno, mese);
    } catch (e) {
      // Un prospetto che non è lo STPRIM: lo si dice, e si offre il modello invece dell'errore tecnico.
      if (pagine.some((p) => p.includes("PRIMANOTA"))) throw e;
      const { riconosciProgramma } = await import("@/lib/paghe/lettoreBustePaga");
      const programma = riconosciProgramma(pagine.flat().join("\n"));
      throw new Error(
        (programma
          ? t("Questo PDF è di {programma}: la lettura automatica conosce solo lo STPRIM.", { programma })
          : t("Formato del PDF non riconosciuto: la lettura automatica conosce solo lo STPRIM.")) +
          " " +
          t("Scarica il modello Excel, copia gli importi dal prospetto e caricalo qui."),
        { cause: e },
      );
    }
  }
  async function read(pdf: File) {
    if (pdf.size > 10485760) throw new Error(t("Seleziona un file entro 10 MB"));
    const cf = await codiceFiscale();
    const bytes = new Uint8Array(await pdf.arrayBuffer());
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (n) => n.toString(16).padStart(2, "0"),
    ).join("");
    const pdf64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(new Error(t("File non leggibile")));
      reader.readAsDataURL(pdf);
    });
    decidi({});
    setManuali({});
    setRif("");
    D({
      pdf: pdf64,
      hash,
      nota: await leggiProspetto(bytes, pdf.name, cf),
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
  const mappa = Object.fromEntries(
    rows.map((r) => {
      return [r.key, contoPaghe(r, accounts, map[r.key] ?? s.mappa[r.key])];
    }),
  );
  const proposte = propostePaghe(rows, accounts, mappa);
  // I conti da creare entrano nella prova del server come «simulazione:<codice>»: il server li crea
  // dentro la prova annullata. Fuori dalla mappa usata per salvare e registrare.
  const virtuale = (key: string) =>
    proposte.find((g) => g.chiavi.includes(key))?.modello;
  const mappaProva = Object.fromEntries(
    rows.map((r) => {
      const m = virtuale(r.key);
      return [r.key, mappa[r.key] || (m ? "simulazione:" + m.codice : "")];
    }),
  );
  async function creaGruppo(codici: string[]): Promise<boolean> {
    const scelte = proposte.filter((g) => codici.includes(g.modello.codice));
    if (
      !codici.length ||
      !mostraConto ||
      s?.solaLettura ||
      busy ||
      scelte.length !== codici.length
    )
      return false;
    let fatto = false;
    await run(async () => {
      const { data, error } = await supabase.rpc(
        "paghe_crea_conti_standard" as never,
        { p_company: company, p_codici: codici } as never,
      );
      if (error) throw new Error(error.message);
      const ids = data as unknown as Record<string, string>;
      const nuovi: Record<string, string> = {};
      for (const { modello, chiavi } of scelte) {
        if (!ids?.[modello.codice])
          throw new Error(t("Aggiorna il piano e controlla i conti creati."));
        for (const k of chiavi) nuovi[k] = ids[modello.codice];
      }
      S((prev) => ({ ...prev, ...nuovi }));
      const [aggiornati] = await Promise.all([
        conti.refetch(),
        client.invalidateQueries({
          queryKey: ["contabilita-generale", company, "conti"],
        }),
      ]);
      if (aggiornati.isError)
        throw new Error(t("Conti creati. Aggiorna il piano prima di proseguire."));
      fatto = true;
      M(
        t("Conti assegnati. Verifica i mastrini e salva la bozza per ricordare le associazioni. Nessuna scrittura registrata."),
      );
    });
    return fatto;
  }
  const reason = motivo ?? s.bozza?.motivo ?? "";
  const dare = rows.reduce((v, r) => v + Math.max(0, r.cent), 0);
  const avere = rows.reduce((v, r) => v - Math.min(0, r.cent), 0);
  const missing = rows.filter((r) => !mappa[r.key]).length;
  const changed = !s.solaLettura && !!fonte && fonte !== s.fonte;
  const diagnosi = s.diagnosi;
  const nuoveScadenze = s.scadenzeAutomatiche ?? s.fonte === "cedolini";
  const origineScrittura = s.registrata
    ? "Prima nota del consulente"
    : "Scrittura precedente";
  const apriProspetto = () => {
    F("");
    V("Confronto PDF");
    showPanel("Voci");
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
  const compensoB7 =
    accounts
      .find((c) => c.id === mappa.compensi)
      ?.voce_cee?.replaceAll(".", "")
      .toUpperCase() === "B7";
  const controlli = controlliConferma({
    decisioni,
    compensoB7,
    f24Coerente: !!p?.coerente,
    manuali,
  });
  // Cosa ferma la conferma prima ancora di compilarla, e dove si risolve.
  const pronto: { ok: boolean; motivo?: string; passo?: PassoPrimaNota } = !p
    ? { ok: false }
    : missing
      ? { ok: false, motivo: "Alcune voci non hanno ancora un conto.", passo: "Conti" }
      : p.blocchi?.length
        ? { ok: false, motivo: "Ci sono blocchi da risolvere nelle voci.", passo: "Voci" }
        : !dare || dare !== avere
          ? { ok: false, motivo: "Il prospetto non quadra: Dare e Avere sono diversi.", passo: "Voci" }
          : { ok: true };
  const datiConferma = {
    ...input,
    mappa,
    motivo: reason,
    fonte,
    verificato: ok,
    controlli: controlliPerServer(controlli),
    decisioni,
    riferimento,
    sostituisci: replace ? s.versione.id : null,
  };
  function save(action: string) {
    void run(async () => {
      const esito = await rpc<EsitoConferma | null>(action, {
        ...datiConferma,
        pdf: action === "fonte" ? undefined : doc?.pdf,
      });
      M(
        action === "fonte"
          ? t("Fonte aggiornata")
          : action === "bozza"
            ? t("Bozza salvata")
            : esito?.giaRegistrata
              ? t("Già registrata (n. {n})", { n: String(esito.numero ?? "") })
              : t("Prima nota registrata (n. {n})", {
                  n: String(esito?.numero ?? ""),
                }),
      );
      showPanel("Voci");
      O(false);
      X(false);
      decidi({});
      setManuali({});
      setRif("");
      F("");
      D(undefined);
      S({});
      R(undefined);
      A(undefined);
      // La scrittura ha cambiato la versione del mese: lettura e anteprima in cache sono superate.
      // Il rinfresco finanziario le rileggerebbe con la versione vecchia, e il server risponde
      // «Il mese è cambiato» con l'avviso rosso anche se la registrazione è riuscita.
      client.removeQueries({ queryKey: key });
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
        {busy ? t("Operazione in corso…") : msg || conti.error?.message}
      </div>
      {!busy && (
        <MessaggioServer
          testo={errore || pre.error?.message}
          onPasso={(passo) => {
            V("Confronto PDF");
            showPanel(passo);
          }}
        />
      )}
      {!busy && file?.nota.formato === "modello" && (
        <Quadrature nota={file.nota} />
      )}
      {!!s.scoperti?.length && (
        <section
          aria-label="Mesi senza prima nota paghe"
          className="flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-amber-900"
        >
          <span>
            Cedolini senza prima nota paghe:{" "}
            {s.scoperti
              .map((m) => String(m.mese).padStart(2, "0") + "/" + m.anno)
              .join(", ")}
            . L’esercizio non si chiude finché mancano.
          </span>
          {s.scoperti.some((m) => m.anno === anno && m.mese === mese) &&
            !s.solaLettura &&
            (segnaAltrove ? (
              <CostoAltrove
                bottone={t("Salva")}
                disabled={busy}
                onSalva={(scelta) =>
                  void run(async () => {
                    await altrove.mutateAsync({ mesi: [mese], ...scelta });
                    setSegnaAltrove(false);
                    M("Mese segnato come registrato altrove");
                    U((n) => n + 1);
                  })
                }
              />
            ) : (
              <button
                type="button"
                className="ml-auto text-primary"
                onClick={() => setSegnaAltrove(true)}
              >
                Il costo di questo mese è registrato altrove
              </button>
            ))}
        </section>
      )}
      {s.altrove && (
        <p className="rounded-md bg-slate-50 px-3 py-2 text-muted-foreground">
          Costo del personale registrato altrove: {s.altrove.motivo} ·{" "}
          {doveCosto(s.altrove.dove)}
          {!s.solaLettura && (
            <button
              type="button"
              className="ml-2 text-primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await altrove.mutateAsync({ mesi: [mese] });
                  U((n) => n + 1);
                })
              }
            >
              Togli il segno
            </button>
          )}
        </p>
      )}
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
              <option value="consulente">Prima nota del consulente</option>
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
            Il file genera la scrittura solo dopo la conferma.
          </p>
          {!!s.storico?.length && (
            <details>
              <summary>Versioni e file originali</summary>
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
                        const bytes = Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
                        const { tipo, estensione } = tipoOriginale(bytes);
                        download(
                          new Blob([bytes], { type: tipo }),
                          "paghe-" + v.hash.slice(0, 10) + estensione,
                        );
                      })
                    }
                  >
                    Scarica originale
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
            <p role="alert" className="text-amber-800">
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
                <tfoot className="border-t-2 bg-muted text-foreground">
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
                  {t("PDF STPRIM generale del mese · fino a 10 MB. Con un altro programma paghe: modello Excel o CSV.")}
                </p>
              </div>
            )}
            <label className="inline-flex cursor-pointer items-center rounded-md bg-primary px-4 h-10 text-primary-foreground gap-2 focus-within:ring-2 focus-within:ring-offset-2 hover:bg-primary/90">
              <FileUp size={16} />
              {file ? t("Cambia file") : t("Carica la prima nota del consulente")}
              <input
                type="file"
                className="sr-only"
                aria-label={t("Prima nota del consulente: PDF STPRIM o modello Excel/CSV")}
                accept=".pdf,.xlsx,.csv"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) {
                    setFilename(f.name);
                    showPanel("Voci");
                    D(null);
                    S({});
                    void run(() => read(f));
                  }
                }}
              />
            </label>
            <button
              type="button"
              className={
                file
                  ? "text-sm text-muted-foreground hover:text-foreground"
                  : "h-10 rounded-md border px-3 text-sm hover:bg-muted"
              }
              disabled={busy}
              onClick={() => void run(scaricaModello)}
            >
              {file ? t("Scarica il modello compilato") : t("Scarica il modello Excel")}
            </button>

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
                        {v.personale === false && " · " + t("senza tributi delle paghe")}
                      </option>
                    ))}
                  </UniformSelect>
                </div>
              </>
            )}
          </div>
          {pre.isFetching && <p>Controllo del prospetto…</p>}
          {file && p && (
            <PassiPrimaNota
              passo={panel}
              onPasso={showPanel}
              conConferma={attivo}
              stati={{
                PDF: p.scarto ? "da_fare" : "fatto",
                Voci:
                  p.blocchi?.length || !p.coerente || dare !== avere
                    ? "da_fare"
                    : "fatto",
                Conti: missing ? "da_fare" : "fatto",
              }}
            />
          )}
          {(!file || !p || panel === "PDF") && (
            <>
              {s.versione.id && (
                <div className="flex flex-wrap items-center gap-2 border-b pb-3 text-sm">
                  <button
                    type="button"
                    className="font-medium text-primary"
                    onClick={() => V("Scrittura")}
                  >
                    {origineScrittura} · n. {s.numero} ·{" "}
                    {s.invertite?.length ?? 0} righe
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
                      Per registrare il PDF seleziona la fonte del consulente
                      in{" "}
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
              {file && p && (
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
              )}
            </>
          )}
          {file && p && panel === "Voci" && (
            <PassoVoci
              company={company}
              anno={anno}
              mese={mese}
              file={file}
              p={p}
              rows={rows}
              netti={s.netti}
              diagnosi={s.diagnosi}
              f24={id}
              mancanti={missing}
              onPasso={showPanel}
              onRettificaFatta={() => {
                client.removeQueries({ queryKey: key });
                U((n) => n + 1);
              }}
              onEsporta={exportRows}
              caricaPdf={async () =>
                doc?.pdf ??
                (s.solaLettura || !file.hash
                  ? null
                  : await rpc<string | null>("originale", { hash: file.hash }))
              }
            />
          )}
          {file && p && panel === "Conti" && (
            <PassoConti
              company={company}
              periodoExcel={periodoExcel}
              nomeFile={"paghe-" + anno + "-" + mese + ".xlsx"}
              rows={rows}
              accounts={accounts}
              mappa={mappa}
              mancanti={missing}
              proposte={proposte}
              solaLettura={!!s.solaLettura}
              creabili={mostraConto}
              busy={busy}
              contiPronti={!conti.isFetching && !conti.isError && conti.isSuccess}
              messaggio={msg}
              onConto={(k, c) => {
                reset();
                S({ ...map, [k]: c });
              }}
              onMappa={(m) => S(m)}
              onCreaGruppo={creaGruppo}
              onContoCreato={(k, c) => {
                S((prev) => ({ ...prev, [k]: c }));
                void conti.refetch();
              }}
              run={(fn) => void run(fn)}
              scarica={download}
              avvisa={M}
            />
          )}
          {file && p && panel === "Mastrini" && (
            <PassoAnteprima
              company={company}
              anno={anno}
              mese={mese}
              dalServer={!s.solaLettura}
              numeroRegistrato={s.numero}
              onPasso={showPanel}
              input={{
                ...input,
                mappa: mappaProva,
                codiciScelti: {},
                decisioni,
                riferimento,
                motivo: reason,
              }}
              locale={{
                parziale: rows.some((r) => !mappaProva[r.key]),
                righe: rows.map((r) => {
                  const c = accounts.find((a) => a.id === mappa[r.key]);
                  const m = virtuale(r.key);
                  return {
                    conto: c
                      ? c.codice + " · " + c.descrizione
                      : m
                        ? m.codice + " · " + m.nome + " " + t("(simulato)")
                        : t("Da assegnare"),
                    voce: r.nome,
                    dare: Math.max(0, r.cent) / 100,
                    avere: Math.max(0, -r.cent) / 100,
                  };
                }),
              }}
            />
          )}
          {file && p && attivo && panel === "Conferma" && (
            <PassoConferma
              file={file}
              decisioni={decisioni}
              onDecisione={(k, v) => {
                reset();
                decidi({ ...decisioni, [k]: v });
              }}
              controlli={controlli}
              onManuale={(k, v) => {
                reset();
                setManuali({ ...manuali, [k]: v });
              }}
              riferimento={riferimento}
              onRiferimento={(v) => {
                reset();
                setRif(v);
              }}
              motivo={reason}
              onMotivo={(v) => {
                reset();
                R(v);
              }}
              verificato={ok}
              onVerificato={O}
              numeroPrecedente={s.versione.id ? s.numero : null}
              insoliti={rows.flatMap((r) => {
                const conto = accounts.find((c) => c.id === mappa[r.key]);
                const atteso = contoInsolito(r, conto, accounts);
                return atteso && conto
                  ? [{ voce: r.nome, conto: conto.codice + " · " + conto.descrizione, atteso }]
                  : [];
              })}
              sostituisci={replace}
              onSostituisci={X}
              pronto={pronto}
              onPasso={showPanel}
              onBozza={() => save("bozza")}
              onRegistra={() => save("conferma")}
            />
          )}
        </>
      )}
    </fieldset>
  );
}

/** Il modello compilato a mano: quali uguaglianze del server non tornano, prima ancora di chiederlo. */
function Quadrature({ nota }: { nota: Doc["nota"] }) {
  const t = useT();
  const ko = quadratureModello(nota).filter((q) => !q.ok);
  if (!ko.length) return null;
  return (
    <section
      aria-label={t("Righe del modello da controllare")}
      className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
    >
      <p className="font-medium">
        {t("Il modello non quadra: correggi queste righe e caricalo di nuovo.")}
      </p>
      <ul className="mt-1 list-disc pl-5">
        {ko.map((q) => (
          <li key={q.nome}>
            {t(q.nome)}: {t("atteso {a}, risulta {b}", {
              a: formatCurrency(q.atteso / 100),
              b: formatCurrency(q.trovato / 100),
            })}
          </li>
        ))}
      </ul>
    </section>
  );
}
