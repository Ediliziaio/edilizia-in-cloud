/**
 * Dove sta la differenza, dentro una distinta (07/12/2026).
 *
 * `distinta_confronto` è del 01/12 e fino a oggi lo chiamava solo un test: il
 * classificatore sapeva già dire che «la nostra rata è 3 volte il loro effetto
 * da 14.623,73 €», e in pagina non si vedeva da nessuna parte. Qui si vede.
 *
 * Tre gruppi, in quest'ordine: quello che aspetta una persona, le differenze
 * che hanno già un nome, e per ultime le righe che tornano — chiuse di serie,
 * perché sono la maggioranza e non si guardano.
 *
 * Non scrive niente. I clic che trasformano una proposta in un fatto
 * (`distinta_correggi`, `distinta_correzione_disfa`) sono il lotto dopo: lì si
 * tocca il debito verso un fornitore, e vanno provati contro il database.
 */
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Search, Wrench } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DistintaCorreggiDialog } from "./DistintaCorreggiDialog";
import { DistintaGiroResiduo } from "./DistintaGiroResiduo";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  differenzaRiga, differenzeConfronto, filtraConfronto, giroDifferenza, GRUPPI, mancaIlDocumento, raggruppaConfronto,
  type Confronto, type DettaglioDistinta, type RigaConfronto, type RigaInsoluto, type StatoRigaConfronto,
} from "@/lib/finance/registroDistinte";

// `distinta_confronto` è del 01/12/2026 e nei tipi generati non c'è.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const TONO = {
  grave: "text-destructive dark:text-red-400",
  attesa: "text-amber-700 dark:text-amber-400",
  quieto: "text-muted-foreground",
} as const;

const PASTIGLIA = {
  grave: "bg-destructive/10 text-destructive dark:bg-red-500/10 dark:text-red-400",
  attesa: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  quieto: "bg-muted text-muted-foreground",
} as const;

/** Il nome del gruppo. Scritto a mano, non in una mappa: il controllo delle
 *  traduzioni vede le frasi solo dove stanno in chiaro dentro t(). */
const NOME_GRUPPO = (t: (s: string) => string, stato: StatoRigaConfronto) =>
  stato === "da_decidere" ? t("Aspettano una decisione")
  : stato === "spiegata" ? t("Differenze con un nome")
  : t("Righe che tornano");

/** Le otto famiglie del classificatore, in italiano leggibile. */
const NOME_FAMIGLIA = (t: (s: string) => string, k: string | null): string => {
  switch (k) {
    case "rata_non_spezzata": return t("rata da spezzare");
    case "metodo_sbagliato": return t("metodo di pagamento sbagliato");
    case "data_spostata": return t("scadenza spostata");
    case "ritenuta_o_bollo": return t("ritenuta o bollo");
    case "sconto_o_arrotondamento": return t("sconto o arrotondamento");
    case "insoluto": return t("insoluto");
    case "nostra_rata_in_piu": return t("risulta solo a noi");
    case "fattura_mancante": return t("fattura che non abbiamo");
    default: return (k ?? "").replace(/_/g, " ");
  }
};

/** Cosa farebbe il sistema, se qualcuno glielo dicesse. */
const NOME_AZIONE = (t: (s: string) => string, k: string | null): string => {
  switch (k) {
    case "spezza_rata": return t("spezzare la rata");
    case "correggi_metodo": return t("correggere il metodo");
    case "sposta_scadenza": return t("spostare la scadenza");
    case "scrivi_netto": return t("scrivere il netto");
    case "riapri_insoluto": return t("riaprire l'insoluto");
    case "accetta_senza_modifica": return t("accettare così com'è");
    default: return (k ?? "").replace(/_/g, " ");
  }
};

/** Quante righe servono prima che scorrere non basti più. */
const SOGLIA_RICERCA = 12;

function datiRiga(t: ReturnType<typeof useT>, r: RigaConfronto) {
  const tono = r.stato === "da_decidere" ? "grave" : r.stato === "spiegata" ? "attesa" : "quieto";
  const differenza = differenzaRiga(r);
  const spiegazione = r.stato === "da_decidere" && r.azione
    ? (r.proposta?.pezzi && r.proposta.importo_pezzo != null
        ? t("Il sistema propone di {azione}, in {n} pezzi da {importo}.",
            { azione: NOME_AZIONE(t, r.azione), n: r.proposta.pezzi, importo: formatCurrency(r.proposta.importo_pezzo) })
        : r.proposta?.pezzi
          ? t("Il sistema propone di {azione}, in {n} pezzi.", { azione: NOME_AZIONE(t, r.azione), n: r.proposta.pezzi })
          : t("Il sistema propone di {azione}.", { azione: NOME_AZIONE(t, r.azione) }))
    : null;
  // Su una riga che torna la prova è corta («stesso importo, stesso fornitore»)
  // e la colonna «Perché» è vuota: ci sta dentro, e 22 righe restano 22 righe
  // invece di 44. Dove c'è una famiglia o una proposta la frase va sotto.
  const provaInColonna = r.stato === "abbinata" && !r.famiglia;
  return {
    tono: tono as "grave" | "attesa" | "quieto",
    differenza,
    spiegazione,
    provaInColonna,
    sotto: provaInColonna ? null : r.prova,
    fornitore: r.nostro?.fornitore ?? r.loro?.fornitore ?? t("senza fornitore"),
    fattura: r.nostro?.numero_fattura ?? r.loro?.numero ?? "—",
  };
}

/** Il numero della rata e la sua scadenza, sotto il numero di fattura. */
function Rata({ r }: { r: RigaConfronto }) {
  const t = useT();
  if (r.nostro?.numero_rata == null && !r.nostro?.scadenza) return null;
  return (
    <span className="block text-[11px] text-muted-foreground">
      {r.nostro?.numero_rata != null ? t("rata {n}", { n: r.nostro.numero_rata }) : ""}
      {r.nostro?.numero_rata != null && r.nostro?.scadenza ? " · " : ""}
      {r.nostro?.scadenza ? formatDateIt(r.nostro.scadenza) : ""}
    </span>
  );
}

/** La differenza, col verso scritto: più è nostro di troppo, meno è loro. */
function Differenza({ valore, tono }: { valore: number; tono: "grave" | "attesa" | "quieto" }) {
  if (Math.abs(valore) <= 0.005) return <span className="text-muted-foreground">—</span>;
  return (
    <span className={cn("font-semibold tabular-nums", TONO[tono])}>
      {valore > 0 ? "+" : ""}{formatCurrency(valore)}
    </span>
  );
}

function Pastiglia({ r, tono }: { r: RigaConfronto; tono: "grave" | "attesa" | "quieto" }) {
  const t = useT();
  if (!r.famiglia) return null;
  return (
    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px]", PASTIGLIA[tono])}>
      {NOME_FAMIGLIA(t, r.famiglia)}
    </span>
  );
}

/** La prova del classificatore, seguita dalla proposta quando c'è. */
function Spiegazione({ prova, proposta }: { prova: string | null; proposta: string | null }) {
  return (
    <>
      {prova ? `${prova.replace(/\s*[.;]?\s*$/, "")}. ` : ""}
      {proposta && <span className="text-foreground">{proposta}</span>}
    </>
  );
}

/** Il bottone che apre la correzione. Solo dove c'è davvero una decisione. */
function Sistema({ r, onCorreggi }: { r: RigaConfronto; onCorreggi: (r: RigaConfronto) => void }) {
  const t = useT();
  if (r.stato !== "da_decidere") return null;
  return (
    <Button variant="outline" size="sm" className="h-6 shrink-0 gap-1 px-2 text-[11px]"
            onClick={() => onCorreggi(r)}>
      <Wrench aria-hidden="true" className="h-3 w-3" /> {t("Sistema")}
    </Button>
  );
}

function Riga({ r, onCorreggi }: { r: RigaConfronto; onCorreggi: (r: RigaConfronto) => void }) {
  const t = useT();
  const { tono, differenza, spiegazione, provaInColonna, sotto, fornitore, fattura } = datiRiga(t, r);

  return (
    <>
      <tr className={cn("border-t", (sotto || spiegazione) && "border-b-0")}>
        <td className="truncate px-2 py-1.5 font-medium" title={fornitore}>{fornitore}</td>
        <td className="truncate px-2 py-1.5">
          {fattura}
          <Rata r={r} />
        </td>
        <td className={cn("px-2 py-1.5 text-right tabular-nums", r.nostro?.importo == null && "text-muted-foreground")}>
          {r.nostro?.importo != null ? formatCurrency(r.nostro.importo) : "—"}
        </td>
        <td className={cn("px-2 py-1.5 text-right tabular-nums", r.loro?.importo == null && "text-muted-foreground")}>
          {r.loro?.importo != null ? formatCurrency(r.loro.importo) : "—"}
        </td>
        <td className="px-2 py-1.5 text-right"><Differenza valore={differenza} tono={tono} /></td>
        <td className="px-2 py-1.5">
          {r.famiglia ? <Pastiglia r={r} tono={tono} />
            : provaInColonna && r.prova ? (
              <span className="block truncate text-[11px] text-muted-foreground" title={r.prova}>{r.prova}</span>
            ) : null}
        </td>
      </tr>
      {/* La prova e la proposta prendono tutta la larghezza, sotto la riga: una
          frase lunga dentro una colonna stretta alzerebbe la riga di tre volte
          e manderebbe fuori squadro le colonne accanto. */}
      {(sotto || spiegazione || r.stato === "da_decidere") && (
        <tr className="border-b">
          <td />
          <td colSpan={5} className="px-2 pb-1.5 text-xs text-muted-foreground">
            <div className="flex items-start justify-between gap-3">
              <span><Spiegazione prova={sotto} proposta={spiegazione} /></span>
              <Sistema r={r} onCorreggi={onCorreggi} />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/** La stessa riga sul telefono: le colonne diventano etichette. */
function Scheda({ r, onCorreggi }: { r: RigaConfronto; onCorreggi: (r: RigaConfronto) => void }) {
  const t = useT();
  const { tono, differenza, spiegazione, sotto, fornitore, fattura } = datiRiga(t, r);
  const voce = (etichetta: string, valore: ReactNode) => (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-[11px] text-muted-foreground">{etichetta}</span>
      <span className="tabular-nums">{valore}</span>
    </div>
  );

  return (
    <div className="space-y-1 border-t px-3 py-2 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium">{fornitore}</p>
          <p className="truncate text-[11px] text-muted-foreground">
            {fattura}
            {r.nostro?.numero_rata != null ? ` · ${t("rata {n}", { n: r.nostro.numero_rata })}` : ""}
            {r.nostro?.scadenza ? ` · ${formatDateIt(r.nostro.scadenza)}` : ""}
          </p>
        </div>
        <Pastiglia r={r} tono={tono} />
      </div>
      {voce(t("Nostro"), r.nostro?.importo != null ? formatCurrency(r.nostro.importo) : "—")}
      {voce(t("Nel documento"), r.loro?.importo != null ? formatCurrency(r.loro.importo) : "—")}
      {voce(t("Differenza"), <Differenza valore={differenza} tono={tono} />)}
      {(sotto || spiegazione) && (
        <p className="text-[11px] text-muted-foreground">
          <Spiegazione prova={sotto} proposta={spiegazione} />
        </p>
      )}
      {r.stato === "da_decidere" && (
        <div className="pt-0.5"><Sistema r={r} onCorreggi={onCorreggi} /></div>
      )}
    </div>
  );
}

export function DistintaConfronto({ movimentoId, onCambiato, insoluti = [], correzioni = [] }: {
  movimentoId: string;
  /** Una correzione cambia le rate: il pannello che sta sopra va rifatto. */
  onCambiato?: () => void;
  /* Gli insoluti di questa distinta e le correzioni già scritte: li ha già il
     registro, che li chiede una volta per tutta la finestra. Il giro guidato li
     usa per proporre l'insoluto per primo e per non richiedere a chi ha già
     risposto. */
  insoluti?: RigaInsoluto[];
  correzioni?: DettaglioDistinta["correzioni"];
}) {
  const t = useT();
  const [aperti, setAperti] = useState<Record<string, boolean | undefined>>({});
  const [cerca, setCerca] = useState("");
  const [correggi, setCorreggi] = useState<RigaConfronto | null>(null);

  const confronto = useQuery<Confronto>({
    queryKey: ["distinta-confronto", movimentoId],
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("distinta_confronto", { p_movimento: movimentoId });
      if (error) throw new Error(error.message);
      return data as Confronto;
    },
  });

  if (confronto.isLoading) return <Skeleton className="h-48 rounded-xl" />;
  if (confronto.isError) {
    // Il messaggio vero, non «qualcosa è andato storto»: su questa funzione il
    // «permission denied for table bank_transactions» non è un guasto passeggero
    // e riprovare non serve — è il confine `commercial` che manda chi non è
    // amministratore sulla copia invoker, che quel GRANT non ce l'ha.
    const motivo = (confronto.error as Error)?.message ?? "";
    const permesso = /permission denied|42501/i.test(motivo);
    return (
      <div role="alert" className="space-y-1 py-4 text-sm">
        <p className="text-destructive">
          {permesso
            ? t("Il confronto di questa distinta non è aperto al tuo utente: lo vede chi amministra l'azienda.")
            : t("Non riesco a confrontare questa distinta.")}
        </p>
        <p className="text-xs text-muted-foreground">{motivo}</p>
        {!permesso && (
          <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => void confronto.refetch()}>
            {t("Riprova")}
          </Button>
        )}
      </div>
    );
  }

  const c = confronto.data;
  const gruppi = raggruppaConfronto(c?.righe);
  const { scartoBanca, scartoDocumenti, daDecidere, importoDaDecidere } = differenzeConfronto(c);
  const senzaDocumento = mancaIlDocumento(c);
  const giro = giroDifferenza(c, insoluti);
  const decisioniSulResiduo = correzioni.filter((k) => k.sul_residuo && !k.disfatta_il);
  /* Le righe che tornano stanno sempre chiuse. Quelle da decidere si aprono da
     sé, tranne quando sono tutte lo stesso vuoto: lì l'elenco non aggiunge nulla. */
  const apertoDiSerie = (stato: StatoRigaConfronto) =>
    stato === "abbinata" ? false : !(senzaDocumento && stato === "da_decidere");

  return (
    <div className="space-y-4">
      {/* La frase che si vuole leggere per prima: quanto manca, e quanto di
          quel che manca aspetta ancora una persona. */}
      {c && Math.abs(scartoBanca) > 1 && (
        <div className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
          <p>{t("Contro la banca la differenza è {importo}.", { importo: formatCurrency(scartoBanca) })}</p>
          {senzaDocumento ? (
            /* Chiamarle «decisioni» sarebbe falso: nessuno deve decidere 83
               volte la stessa cosa, manca il foglio della banca. */
            <p className="mt-0.5 text-muted-foreground">
              {t("Il documento della distinta non è stato caricato: finché manca, tutte e {n} le righe risultano solo a noi. Caricalo da «Lavora questa distinta» e la differenza si spiega da sé.",
                 { n: daDecidere })}
            </p>
          ) : daDecidere > 0 ? (
            <p className={cn("mt-0.5 font-medium", TONO.grave)}>
              {t("{n} righe aspettano una decisione, e valgono {importo} in tutto.",
                 { n: daDecidere, importo: formatCurrency(importoDaDecidere) })}
            </p>
          ) : c.righe.length > 0 ? (
            <p className="mt-0.5 text-muted-foreground">{t("Ogni riga ha già un nome.")}</p>
          ) : null}
        </div>
      )}

      {/* Il giro guidato: cosa è già spiegato, cosa resta, e le tre risposte.
          Vale anche senza il foglio della banca: lì niente è spiegato e il
          residuo è la differenza intera, che su una distinta vera è quasi
          sempre un insoluto. Non si mostra su una distinta che torna. */}
      {giro && Math.abs(giro.residuo) > 0 && (
        <DistintaGiroResiduo
          movimentoId={movimentoId}
          giro={giro}
          decisioni={decisioniSulResiduo}
          onFatto={() => { void confronto.refetch(); onCambiato?.(); }}
        />
      )}

      {/* Senza nessun documento caricato non c'è niente contro cui confrontare:
          dirlo lo stesso farebbe sembrare un disaccordo quello che è un vuoto. */}
      {c && c.documenti.length > 0 && Math.abs(scartoDocumenti) > 1 && (
        <p className="text-xs text-muted-foreground">
          {t("Contro i documenti caricati la differenza è {importo}: l'ufficio e la banca non dicono la stessa cosa.",
             { importo: formatCurrency(scartoDocumenti) })}
        </p>
      )}

      {/* Una tabella sola per i tre gruppi: colonne allineate dall'alto in
          basso, invece di tre elenchi che si somigliano e non si confrontano.
          Le intestazioni dei gruppi sono righe della stessa tabella. */}
      {c && c.righe.length > 0 && (
        <div className="rounded-lg border">
          {c.righe.length > SOGLIA_RICERCA && (
            <div className="relative border-b p-2">
              <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={cerca}
                onChange={(e) => setCerca(e.target.value)}
                placeholder={t("Cerca un fornitore o una fattura")}
                className="h-8 pl-8 text-xs"
              />
            </div>
          )}
          <div className="hidden md:block">
            <table className="w-full table-fixed text-left text-xs">
              <thead className="bg-muted/50 text-[11px] font-normal text-muted-foreground">
                <tr>
                  <th className="w-[26%] px-2 py-1.5">{t("Fornitore")}</th>
                  <th className="w-[15%] px-2 py-1.5">{t("Fattura")}</th>
                  <th className="w-[15%] px-2 py-1.5 text-right">{t("Nostro")}</th>
                  <th className="w-[15%] px-2 py-1.5 text-right">{t("Nel documento")}</th>
                  <th className="w-[14%] px-2 py-1.5 text-right">{t("Differenza")}</th>
                  <th className="w-[15%] px-2 py-1.5">{t("Perché")}</th>
                </tr>
              </thead>
              {GRUPPI.map(({ stato, tono }) => {
                const righe = filtraConfronto(gruppi[stato], cerca);
                if (righe.length === 0) return null;
                // Con una ricerca in corso i gruppi si aprono da sé: nascondere
                // quello che si è appena cercato sarebbe una presa in giro.
                const aperto = cerca ? true : (aperti[stato] ?? apertoDiSerie(stato));
                return (
                  <tbody key={stato}>
                    <tr>
                      <td colSpan={6} className="p-0">
                        <button
                          type="button"
                          aria-expanded={aperto}
                          disabled={!!cerca}
                          onClick={() => setAperti((v) => ({ ...v, [stato]: !aperto }))}
                          className="flex w-full items-center gap-2 border-t bg-muted/20 px-2 py-1.5 text-left text-xs hover:bg-muted/40 disabled:hover:bg-muted/20"
                        >
                          {aperto
                            ? <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            : <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                          <span className={cn("font-medium", TONO[tono])}>{NOME_GRUPPO(t, stato)}</span>
                          <span className="rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground">{righe.length}</span>
                        </button>
                      </td>
                    </tr>
                    {aperto && righe.map((r) => <Riga key={r.chiave} r={r} onCorreggi={setCorreggi} />)}
                  </tbody>
                );
              })}
            </table>
          </div>

          {/* Sul telefono sei colonne non ci stanno: la tabella uscirebbe di
              lato e il nome del fornitore finirebbe fuori schermo. Stessi
              gruppi, stesse righe, impilate. */}
          <div className="md:hidden">
            {GRUPPI.map(({ stato, tono }) => {
              const righe = filtraConfronto(gruppi[stato], cerca);
              if (righe.length === 0) return null;
              const aperto = cerca ? true : (aperti[stato] ?? apertoDiSerie(stato));
              return (
                <div key={stato}>
                  <button
                    type="button"
                    aria-expanded={aperto}
                    disabled={!!cerca}
                    onClick={() => setAperti((v) => ({ ...v, [stato]: !aperto }))}
                    className="flex w-full items-center gap-2 border-t bg-muted/20 px-2 py-2 text-left text-xs"
                  >
                    {aperto
                      ? <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      : <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                    <span className={cn("font-medium", TONO[tono])}>{NOME_GRUPPO(t, stato)}</span>
                    <span className="rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground">{righe.length}</span>
                  </button>
                  {aperto && righe.map((r) => <Scheda key={r.chiave} r={r} onCorreggi={setCorreggi} />)}
                </div>
              );
            })}
          </div>
          {cerca && GRUPPI.every(({ stato }) => filtraConfronto(gruppi[stato], cerca).length === 0) && (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">
              {t("Nessuna riga con questo testo.")}
            </p>
          )}
        </div>
      )}

      {correggi && c && (
        <DistintaCorreggiDialog
          movimentoId={movimentoId}
          riga={correggi}
          strumento={c.strumento}
          dataDistinta={c.data}
          onFatto={() => { void confronto.refetch(); onCambiato?.(); }}
          onChiudi={() => setCorreggi(null)}
        />
      )}

      {c && c.righe.length === 0 && (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {t("Non c'è niente da confrontare: a questo addebito non corrisponde nessuna rata e nessun documento.")}
        </p>
      )}
    </div>
  );
}
