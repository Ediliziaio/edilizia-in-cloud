import { UniformSelect } from "@/components/ui/uniform-select";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { leggiXmlRicevuta } from "@/lib/fatturazione/originaleRicevuta";
import { fatturaRicevutaHtml } from "@/lib/fatturazione/fatturaRicevutaHtml";
import { toast } from "sonner";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeftRight,
  CheckCircle2,
  ClipboardList,
  FileText,
  RefreshCw,
  Truck,
  Sparkles,
  Loader2,
  Info,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfrontoDocumentiLayout, PannelloDocumento, ComandiDocumento } from "@/components/shared/ConfrontoDocumentiLayout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import {
  confrontaRigheDocumenti,
  numeroDocumento,
  righeFatturaConfronto,
  stessaVoce,
  unitaConfronto,
  documentoCompatibileConFornitore,
  type RigaConfronto,
  type RigaBollaConfronto,
  type EsitoRigaConfronto,
} from "@/lib/fatturazione/confrontoDocumenti";
import { originaleDaRiferimento } from "@/lib/fatturazione/originaliConfronto";
import { messaggioSalvataggio } from "@/lib/fatturazione/salvataggioFattura";
import { fatturaVerificata } from "@/lib/fatturazione/ripartizioneFattura";
import {
  useConfrontoFattura,
  useOriginaliConfronto,
  type DocumentoConfronto,
} from "@/hooks/useConfrontoFattura";
import { OriginaliConfronto } from "./OriginaliConfronto";
import { OriginaliOrdineConfronto } from "@/components/acquisti/OriginaliOrdineConfronto";
import { RiepilogoConfronto, CLASSE_DIALOG_CONFRONTO, PannelliConfrontoMobile } from "@/components/acquisti/RiepilogoConfronto";
import { VerificaFatturaPill } from "./VerificaFatturaPill";
import {
  useRiconciliazioneFatturaAI,
  useUltimaSelezioneConfrontoAI,
} from "@/hooks/useRiconciliazioneFatturaAI";
import { SimulazioniRiconciliazioneAI } from "./SimulazioniRiconciliazioneAI";
import { RevisioneRiconciliazioneAI } from "./RevisioneRiconciliazioneAI";
import {
  scelteAbbinamenti,
  datiRiconciliazione,
  documentoAmmessoPerRiga,
  esitiRiconciliazione,
  type PropostaRigaAI,
} from "../../../supabase/functions/_shared/riconciliazioneFattureAI.ts";
import { propostaDaRegole } from "../../../supabase/functions/_shared/riconciliazioneRegole.ts";
import { CollegaDdtFattura } from "./CollegaDdtFattura";
import { messaggioPrezzoBolla, salvaCollegamentoDdt } from "@/lib/fatturazione/collegaDdt";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const quantita = (n: number | null) =>
  n == null ? "—" : n.toLocaleString(intlCampo(), { maximumFractionDigits: 4 });
const euro = (n: number | null, daDefinire = "Da definire") =>
  n == null ? daDefinire : formatCurrency(n);
const titoli = {
  coerente: "Coerente",
  scostamento: "Scostamento",
  da_controllare: "Da controllare",
  senza_riferimento: "Da abbinare",
  non_merce: "Non è merce",
};
const colori = {
  coerente: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300",
  scostamento: "border-orange-300 bg-orange-50 text-orange-800 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300",
  da_controllare: "border-orange-200 text-orange-700 dark:border-orange-500/30 dark:text-orange-300",
  senza_riferimento: "border-orange-200 text-orange-700 dark:border-orange-500/30 dark:text-orange-300",
  non_merce: "text-muted-foreground",
};
const DIFFERENZA = "font-semibold text-orange-700 dark:text-orange-300";
const segno = (n: number, testo: string) => (n > 0 ? "+" : "−") + testo;

/** Quello che dicono i documenti accanto alla riga: arrivato, prezzo dell'ordine e di quanto si discosta. */
interface FattiRiga {
  arrivata: number | null;
  /** Fatturato in più rispetto all'arrivato; 0 se torna o non si può dire. */
  inPiu: number;
  prezzoOrdine: number | null;
  deltaPrezzo: number;
}

function TabellaDocumenti({
  righe,
  evidenziate,
  riferimenti,
  onSeleziona,
  allinea,
  disponibilita,
}: {
  righe: RigaConfronto[];
  evidenziate: Set<string>;
  riferimenti: Map<string, number[]>;
  onSeleziona: (indice: number) => void;
  allinea: boolean;
  disponibilita?: ReadonlyMap<string, RigaBollaConfronto>;
}) {
  const t = useT();
  const visualizzate = useMemo(
    () =>
      !allinea
        ? righe
        : righe
            .map((r, i) => ({
              r,
              i,
              priorita: Math.min(...(riferimenti.get(r.id) ?? [])),
            }))
            .sort((a, b) => a.priorita - b.priorita || a.i - b.i)
            .map((x) => x.r),
    [righe, riferimenti, allinea],
  );
  if (!righe.length)
    return (
      <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
        {t("Nessuna riga strutturata disponibile. Controlla il file originale.")}
      </p>
    );
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-xs">
        <thead className="h-9 bg-muted/50 text-muted-foreground">
          <tr>
            <th
              className="p-2 text-left"
              title={t("Voci della fattura abbinate per codice, descrizione o proposta AI da confermare")}
            >
              {t("Voce fattura")}
            </th>
            <th className="p-2 text-left">{t("Articolo")}</th>
            <th className="p-2 text-right">{t("Quantità")}</th>
            <th className="p-2 text-left">UM</th>
            <th className="p-2 text-right">{t("Prezzo netto")}</th>
            <th className="p-2 text-right">{t("Importo")}</th>
          </tr>
        </thead>
        <tbody>
          {visualizzate.map((r) => (
            <tr
              key={r.id}
              className={`h-16 border-t align-top ${evidenziate.has(r.id) ? "bg-blue-50 dark:bg-blue-950/30" : ""}`}
            >
              <td className="p-2">
                <div className="flex gap-1">
                  {riferimenti.get(r.id)?.length ? (
                    riferimenti.get(r.id)!.map((i) => (
                      <button
                        key={i}
                        type="button"
                        aria-label={t("Metti a confronto la voce F{i}", { i: i + 1 })}
                        title={t("Voce F{i} della fattura: confronta quantità e prezzi", { i: i + 1 })}
                        onClick={() => onSeleziona(i)}
                        className="rounded border border-blue-200 bg-blue-50 px-1.5 py-1 font-semibold text-blue-800 hover:bg-blue-100"
                      >
                        F{i + 1}
                      </button>
                    ))
                  ) : (
                    <span
                      className="text-muted-foreground"
                      title={t("Nessun abbinamento attivo per questa voce")}
                    >
                      —
                    </span>
                  )}
                </div>
              </td>
              <td className="min-w-44 p-2">
                <p className="line-clamp-2 font-medium" title={r.descrizione}>
                  {r.descrizione || t("Senza descrizione")}
                </p>
                {r.codice && (
                  <p className="mt-0.5 text-muted-foreground">{r.codice}</p>
                )}
              </td>
              <td className="p-2 text-right tabular-nums">
                {quantita(r.quantita)}
                {disponibilita && (
                  <div className="mt-1 whitespace-nowrap text-[10px] text-muted-foreground">
                    {(disponibilita.get(r.id)?.giaFatturata ?? 0) > 0 && (
                      <p>{t("Già fatturati: {giaFatturata}", { giaFatturata: String(quantita(disponibilita.get(r.id)!.giaFatturata) ?? "") })}</p>
                    )}
                    <p title={t("Quantità del DDT non attribuita ad altre fatture, al netto delle note di credito registrate.")}>
                      {!disponibilita.has(r.id) || disponibilita.get(r.id)!.residuoIncerto || r.quantita == null
                        ? t("Residuo da verificare")
                        : t("Residuo: {valore}", { valore: String(quantita(Math.max(0, r.quantita - disponibilita.get(r.id)!.giaFatturata)) ?? "") })}
                    </p>
                  </div>
                )}
              </td>
              <td className="p-2">{r.um || "—"}</td>
              <td className="whitespace-nowrap p-2 text-right tabular-nums">
                {euro(r.prezzo, t("Da definire"))}
              </td>
              <td className="whitespace-nowrap p-2 text-right tabular-nums">
                {r.importo == null ? "—" : euro(r.importo, t("Da definire"))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Dati reali, originali conservati e controllo deterministico: nessun esito inventato dall’AI. */
export function ConfrontoFatturaDialog({
  fattura,
  companyId,
  ordineIds,
  puoModificare,
  daAttivita = false,
  analisiDaAprire,
  onClose,
  onVersioneCompleta,
}: {
  fattura: Record<string, unknown>;
  companyId: string;
  ordineIds: string[];
  puoModificare: boolean;
  daAttivita?: boolean;
  analisiDaAprire?: string;
  onClose: () => void;
  onVersioneCompleta?: () => void;
}) {
  const t = useT();
  const telefono = useIsMobile();
  const [parametri] = useSearchParams();
  const id = String(fattura.id),
    q = useConfrontoFattura(companyId, id, ordineIds);
  const ultimaSelezioneAI = useUltimaSelezioneConfrontoAI(companyId, id, analisiDaAprire);
  const fornitoreId = fattura.fornitore_id
    ? String(fattura.fornitore_id)
    : null;
  const documenti = useMemo(() => q.data?.documenti ?? [], [q.data?.documenti]);
  const [attivo, setAttivo] = useState("");
  const [pannelloMobile,setPannelloMobile]=useState("sinistra");
  const [filtroRighe,setFiltroRighe]=useState(daAttivita && analisiDaAprire ? "differenze" : "tutte");
  const [selezione, setSelezione] = useState<Set<string> | null>(null);
  const [analisiRichiesta, setAnalisiRichiesta] = useState(analisiDaAprire);
  const [controllo, setControllo] = useState(false);
  const [revisioneAperta, setRevisioneAperta] = useState(!!analisiDaAprire);
  const [rigaAttiva, setRigaAttiva] = useState<number | null>(null);
  const [aggiungi, setAggiungi] = useState(false);
  const [vistaDocumento, setVistaDocumento] = useState("righe");
  const [vistaFattura, setVistaFattura] = useState("righe");
  const [allineaVoci, setAllineaVoci] = useState(true);
  const righeFatturaRef = useRef(new Map<number, HTMLTableRowElement>());
  const [selezionatoreAperto, setSelezionatoreAperto] = useState(false);
  const qc = useQueryClient();
  const collegaBolla = useMutation({
    mutationFn: (ddtId: string) =>
      salvaCollegamentoDdt({
        companyId,
        fatturaId: id,
        ddtId,
        numero: "",
        data: null,
      }),
    onSuccess: async (esito, ddtId) => {
      setControllo(false);
      setSelezione((s) => (s ? new Set([...s, ddtId]) : s));
      await Promise.all(
        [
          "fattura-collegamenti",
          "fattura-confronto",
          "fatture-ricevute",
          "fattura-ricevuta-riepilogo",
        ].map((k) => qc.invalidateQueries({ queryKey: [k] })),
      );
      toast.success(t("Bolla collegata alla fattura"), { description: messaggioPrezzoBolla(esito?.prezzo) ?? undefined });
    },
    onError: (e) =>
      toast.error(t("Bolla non collegata"), {
        description: messaggioSalvataggio(e),
      }),
  });
  const scelti = useMemo(
    () =>
      selezione ??
      (ultimaSelezioneAI.data &&
      [...ultimaSelezioneAI.data.ddt, ...ultimaSelezioneAI.data.oda].every(
        (id) =>
          documenti.some(
            (d) =>
              d.id === id &&
              documentoCompatibileConFornitore(fornitoreId, d.dati.supplier_id),
          ),
      )
        ? new Set([
            ...ultimaSelezioneAI.data.ddt,
            ...ultimaSelezioneAI.data.oda,
          ])
        : null) ??
      new Set(
        documenti
          .filter(
            (d) =>
              d.collegato &&
              documentoCompatibileConFornitore(fornitoreId, d.dati.supplier_id),
          )
          .map((d) => d.id),
      ),
    [selezione, documenti, fornitoreId, ultimaSelezioneAI.data],
  );
  const doc = documenti.find((d) => d.id === attivo) ?? documenti[0];
  const originali = useOriginaliConfronto(companyId, doc);
  const righe = useMemo(
    () => righeFatturaConfronto(fattura.righe),
    [fattura.righe],
  );
  const selezioneAI = useMemo(
    () => ({
      ddt: documenti
        .filter((d) => d.tipo === "ddt" && scelti.has(d.id))
        .map((d) => d.id)
        .sort(),
      oda: documenti
        .filter((d) => d.tipo === "oda" && scelti.has(d.id))
        .map((d) => d.id)
        .sort(),
    }),
    [documenti, scelti],
  );
  const ai = useRiconciliazioneFatturaAI({
    companyId,
    fatturaId: id,
    documenti: selezioneAI,
    revisioneDati: `${q.dataUpdatedAt}:${JSON.stringify(righe)}`,
    analisiId: selezione ? undefined : analisiRichiesta,
  });
  const analisiAI = ai.dati.data?.analisi;
  const datiAllineatiAI =
    ai.dati.data &&
    JSON.stringify(datiRiconciliazione(ai.dati.data.contesto).fattura) ===
      JSON.stringify(righe);
  const residuiNonDisponibili = !!(
    ai.dati.isError || ai.dati.isLoading || ai.dati.isFetching ||
    (ai.dati.data && !datiAllineatiAI)
  );
  const disponibilitaDDT = useMemo(
    () => new Map(
      ai.dati.data && datiAllineatiAI && !residuiNonDisponibili
        ? datiRiconciliazione(ai.dati.data.contesto).bolle.map((b) => [b.id, b] as const)
        : [],
    ),
    [ai.dati.data, datiAllineatiAI, residuiNonDisponibili],
  );
  const abbinamentiAI = useMemo(
    () =>
      analisiAI && datiAllineatiAI
        ? scelteAbbinamenti(analisiAI.proposta, analisiAI.decisioni)
        : undefined,
    [analisiAI, datiAllineatiAI],
  );
  const contestoRegole = datiAllineatiAI ? ai.dati.data?.contesto : undefined;
  const regole = useMemo(() => {
    if (!contestoRegole) return new Map<string, PropostaRigaAI>();
    return new Map(propostaDaRegole(contestoRegole).chiuseRighe.map(riga => [riga.fattura, riga]));
  }, [contestoRegole]);
  const voceAssociata = (f: RigaConfronto, r: RigaConfronto, d?: DocumentoConfronto) => {
    const proposta =
      datiAllineatiAI &&
      analisiAI?.proposta.righe.find((p) => p.fattura === f.id);
    if (proposta)
      return (
        analisiAI?.decisioni[f.id] !== "rifiutata" &&
        [...proposta.ddt, ...proposta.oda].includes(r.id)
      );
    const certa = regole.get(f.id);
    if (certa) return [...certa.ddt, ...certa.oda].includes(r.id);
    if (d && !documentoAmmessoPerRiga(
      d.tipo === "ddt" ? contestoRegole?.ddt_per_riga : contestoRegole?.oda_per_riga,
      f.id, d.id,
    )) return false;
    return stessaVoce(f, r);
  };
  const esiti = useMemo<EsitoRigaConfronto[]>(() => {
    if (residuiNonDisponibili) {
      return righe.map((): EsitoRigaConfronto => ({
        stato: "da_controllare" as const,
        motivo: ai.dati.isError
          ? "Residui delle altre fatture non disponibili. Aggiorna il confronto prima di controllare le quantità."
          : "Sto aggiornando i residui delle altre fatture collegate.",
        quantitaDisponibile: null,
        prezzoConcordato: null,
        deltaPrezzo: null,
        deltaImporto: null,
        ddtRighe: [],
      }));
    }
    if (ai.dati.data && datiAllineatiAI) {
      const c = ai.dati.data.contesto,
        d = datiRiconciliazione(c);
      const p = analisiAI
        ? {
            ...analisiAI.proposta,
            righe: analisiAI.proposta.righe.map((r) => ({
              ...r,
              ...(abbinamentiAI?.get(r.fattura) ?? { ddt: [], oda: [] }),
            })),
          }
        : {
            righe: d.fattura.map((f) => regole.get(f.id) ?? ({
              fattura: f.id,
              ddt: d.bolle.filter(r => documentoAmmessoPerRiga(c.ddt_per_riga, f.id, r.documentoId)
                && stessaVoce(f, r)).map(r => r.id),
              oda: d.ordini.filter(r => documentoAmmessoPerRiga(c.oda_per_riga, f.id, r.documentoId)
                && stessaVoce(f, r)).map(r => r.id),
              affidabilita: "alta" as const,
              motivo: "Codice o descrizione uguale",
            })),
            avvisi: [],
          };
      return esitiRiconciliazione(c, p);
    }
    return confrontaRigheDocumenti(
      righe,
      documenti
        .filter(
          (d) =>
            d.tipo === "ddt" &&
            scelti.has(d.id) &&
            documentoCompatibileConFornitore(fornitoreId, d.dati.supplier_id),
        )
        .flatMap((d) => d.bolle),
      documenti
        .filter(
          (d) =>
            d.tipo === "oda" &&
            scelti.has(d.id) &&
            documentoCompatibileConFornitore(fornitoreId, d.dati.supplier_id),
        )
        .flatMap((d) => d.righe),
      abbinamentiAI,
    );
  }, [
    righe,
    documenti,
    scelti,
    fornitoreId,
    abbinamentiAI,
    ai.dati.data,
    datiAllineatiAI,
    analisiAI,
    residuiNonDisponibili,
    ai.dati.isError,
    regole,
  ]);
  // I numeri dei documenti accanto a ogni riga, senza aspettare «Controlla» (25/12/2026). Se i
  // residui delle altre fatture non sono pronti si mostra la quantità scritta nei DDT: chi ha
  // fatturato più di quella è già oltre, qualunque sia il residuo.
  const fatti = righe.map((f, i): FattiRiga => {
    const e = esiti[i];
    const abbinate = (tipo: "ddt" | "oda") => documenti
      .filter((d) => d.tipo === tipo && scelti.has(d.id) && documentoCompatibileConFornitore(fornitoreId, d.dati.supplier_id))
      .flatMap((d) => d.righe.filter((r) => voceAssociata(f, r, d)));
    const stessaUm = (r: RigaConfronto) => !!unitaConfronto(f.um) && unitaConfronto(r.um) === unitaConfronto(f.um);
    const bolle = abbinate("ddt");
    const prezzi = [...new Set(abbinate("oda").filter(stessaUm).map((r) => r.prezzo).filter((p) => p != null))];
    const arrivata = e?.quantitaDisponibile
      ?? (bolle.length && bolle.every((r) => stessaUm(r) && r.quantita != null) ? bolle.reduce((s, r) => s + (r.quantita ?? 0), 0) : null);
    const prezzoOrdine = e?.prezzoConcordato ?? (prezzi.length === 1 ? prezzi[0] : null);
    const inPiu = arrivata != null && f.quantita != null ? f.quantita - arrivata : 0;
    const deltaPrezzo = prezzoOrdine != null && f.prezzo != null ? f.prezzo - prezzoOrdine : 0;
    return {
      arrivata, prezzoOrdine,
      inPiu: inPiu > 0.000001 ? inPiu : 0,
      deltaPrezzo: Math.abs(deltaPrezzo * (f.quantita ?? 1)) > 0.01 ? deltaPrezzo : 0,
    };
  });
  const nonArrivata = fatti.reduce((s, x, i) => s + x.inPiu * (righe[i].prezzo ?? 0), 0);
  const sulPrezzo = fatti.reduce((s, x, i) => s + x.deltaPrezzo * (righe[i].quantita ?? 0), 0);
  // Finché documenti e residui non sono letti non si dà nessun esito: «da abbinare» sarebbe falso.
  const esitiPronti = !residuiNonDisponibili && !q.isLoading && !ultimaSelezioneAI.isLoading;
  const tuttoTorna = esitiPronti && esiti.some((e) => e.stato === "coerente")
    && esiti.every((e) => e.stato === "coerente" || e.stato === "non_merce");
  const cosaFare = (i: number): string | null => {
    const x = fatti[i], e = esiti[i], f = righe[i];
    const passi = [
      x.inPiu > 0 && t("{n} {um} fatturati ma non arrivati: chiedi la bolla mancante o una nota di credito.", { n: quantita(x.inPiu), um: f.um ?? "" }),
      x.deltaPrezzo > 0 && t("Prezzo sopra l'ordine, {importo} in più: chiedi la rettifica al fornitore.", { importo: formatCurrency(x.deltaPrezzo * (f.quantita ?? 1)) }),
      x.deltaPrezzo < 0 && t("Prezzo sotto l'ordine, {importo} in meno: controlla se è uno sconto.", { importo: formatCurrency(-x.deltaPrezzo * (f.quantita ?? 1)) }),
    ].filter(Boolean);
    if (passi.length) return passi.join(" ");
    return !esitiPronti || e.stato === "coerente" || e.stato === "non_merce" ? null : t(e.motivo);
  };
  /** Sopra il dato della fattura, sotto quello di DDT e ordine: in arancio solo se non tornano. */
  const celle = (i: number) => {
    const r = righe[i], x = fatti[i];
    const sotto = "block text-[11px] text-muted-foreground max-sm:ml-2 max-sm:inline";
    return {
      quantita: <>
        <span className={x.inPiu ? DIFFERENZA : ""}>{quantita(r.quantita)} {r.um || `· ${t("UM assente")}`}</span>
        {x.arrivata != null && <span className={sotto}>{t("DDT {n}", { n: quantita(x.arrivata) })}{x.inPiu > 0 && <strong className={DIFFERENZA}> {segno(x.inPiu, quantita(x.inPiu))}</strong>}</span>}
      </>,
      prezzo: <>
        <span className={x.deltaPrezzo ? DIFFERENZA : ""}>{euro(r.prezzo, t("Da definire"))}</span>
        {x.prezzoOrdine != null && <span className={sotto}>{t("ordine {prezzo}", { prezzo: formatCurrency(x.prezzoOrdine) })}{x.deltaPrezzo !== 0 && <strong className={DIFFERENZA}> {segno(x.deltaPrezzo, formatCurrency(Math.abs(x.deltaPrezzo)))}</strong>}</span>}
      </>,
      importo: r.importo == null ? "—" : euro(r.importo, t("Da definire")),
    };
  };
  const controllaTutto = () => {
    setControllo(true);
    const prima = esiti.findIndex((e) => e.stato !== "coerente" && e.stato !== "non_merce");
    if (prima >= 0) { setVistaFattura("righe"); setPannelloMobile("sinistra"); setFiltroRighe("differenze"); }
  };
  const riferimenti = new Map(
    (doc?.righe ?? []).map((r) => [
      r.id,
      righe.flatMap((f, i) => (voceAssociata(f, r, doc) ? [i] : [])),
    ]),
  );
  const evidenziate = new Set(
    (doc?.righe ?? [])
      .filter(
        (r) =>
          rigaAttiva != null && riferimenti.get(r.id)?.includes(rigaAttiva),
      )
      .map((r) => r.id),
  );
  const fileFattura = originaleDaRiferimento(
    fattura.pdf_storage_path || fattura.pdf_url,
    String(fattura.pdf_storage_bucket || "fatture-ricevute"),
  );
  // Senza PDF caricato la fattura si guarda lo stesso: dall'XML si disegna il documento,
  // lo stesso che esce da «Apri fattura XML e stampa». Prima qui c'era solo un avviso che
  // diceva di andarselo a vedere da un'altra parte — e intanto mezzo schermo restava vuoto.
  // Si legge solo quando si apre quella scheda: l'XML pesa, e la maggior parte delle volte
  // nessuno la apre.
  const vistaXml = useQuery({
    queryKey: ["confronto-originale-xml", id],
    enabled: !fileFattura && vistaFattura === "originale",
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("fatture_ricevute" as never)
        .select("xml_raw,indice_corpo,xml_url" as never)
        .eq("id", id)
        .eq("company_id", companyId)
        .maybeSingle();
      if (error) throw error;
      const o = data as { xml_raw: string | null; indice_corpo: number | null; xml_url: string | null } | null;
      const xml = await leggiXmlRicevuta({ xml_raw: o?.xml_raw ?? null, xml_url: o?.xml_url ?? null });
      if (!xml) return null;
      return fatturaRicevutaHtml(xml, new DOMParser(), { indiceCorpo: o?.indice_corpo ?? 0 });
    },
  });
  const selezionaRiga = (indice: number) => {
    if (!righe[indice]) return;
    setFiltroRighe("tutte");
    setPannelloMobile("sinistra");
    setRigaAttiva(indice);
    setVistaFattura("righe");
    if (!doc?.righe.some((r) => voceAssociata(righe[indice], r, doc))) {
      const corrispondente = documenti.find((d) =>
        d.righe.some((r) => voceAssociata(righe[indice], r, d)),
      );
      if (corrispondente) setAttivo(corrispondente.id);
    }
  };
  useEffect(() => {
    if (rigaAttiva != null && vistaFattura === "righe")
      righeFatturaRef.current
        .get(rigaAttiva)
        ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [rigaAttiva, vistaFattura]);
  const scegli = (idDoc: string, valore: boolean) => {
    setSelezione((s) => {
      const n = new Set(s ?? scelti);
      if (valore) n.add(idDoc);
      else n.delete(idDoc);
      return n;
    });
    setControllo(false);
    setRigaAttiva(null);
  };
  const fornitoreDiverso = !documentoCompatibileConFornitore(
    fornitoreId,
    doc?.dati.supplier_id,
  );
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent
        className={CLASSE_DIALOG_CONFRONTO}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {/* 26/11/2026: testata compatta. Titolo, sottotitolo, barra dei pulsanti e
            riquadri si prendevano un quarto dell'altezza, e il documento — che è la cosa
            per cui si apre questa finestra — partiva a metà schermo. */}
        <DialogHeader className="shrink-0 gap-0.5 border-b px-4 py-2 pr-12 sm:px-5">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ArrowLeftRight className="h-4 w-4 text-orange-600" />
            {t("Confronto fattura, DDT e ordini")}
          </DialogTitle>
          <DialogDescription className="text-[11px] leading-tight">{t("{fornitore} · Fattura {numero} del {data}", { fornitore: String(fattura.cedente_ragione_sociale ?? t("Fornitore")), numero: String(fattura.numero_fattura ?? ""), data: formatDateShort(String(fattura.data_fattura ?? "")) })}</DialogDescription>
        </DialogHeader>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/20 px-4 py-1.5 sm:px-5">
          {/* Prima cosa da leggere: quanto pesano le differenze, in euro. */}
          <p className="mr-auto min-w-0 text-xs text-muted-foreground max-lg:w-full" data-testid="peso-differenze">
            {nonArrivata > 0.005 || Math.abs(sulPrezzo) > 0.005 ? (
              <span className="flex flex-wrap gap-x-4">
                {nonArrivata > 0.005 && <span>{t("Fatturato e non arrivato")} <strong className={DIFFERENZA}>{formatCurrency(nonArrivata)}</strong></span>}
                {Math.abs(sulPrezzo) > 0.005 && <span>{t("Prezzi rispetto all'ordine")} <strong className={DIFFERENZA}>{segno(sulPrezzo, formatCurrency(Math.abs(sulPrezzo)))}</strong></span>}
              </span>
            ) : tuttoTorna ? t("Quantità e prezzi tornano con DDT e ordini.")
              : <span className="max-xl:sr-only">{t("Seleziona i documenti da confrontare e apri le rispettive righe o gli originali.")}</span>}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={q.isFetching || collegaBolla.isPending}
            onClick={() => {
              setControllo(false);
              void q.refetch();
              void originali.refetch();
              void qc.invalidateQueries({queryKey:["pdf-richiesta-ordine"]});
            }}
          >
            <RefreshCw className="h-3.5 w-3.5 sm:mr-1.5" />
            <span className="max-sm:sr-only">{t("Aggiorna")}</span>
          </Button>
          <Button
            size="sm"
            disabled={
              q.isError || q.isFetching || residuiNonDisponibili || !righe.length || !scelti.size
            }
            onClick={controllaTutto}
          >
            <CheckCircle2 className="mr-1.5 h-4 w-4" />
            {t("Controlla quantità e prezzi")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={
              !puoModificare ||
              q.isFetching ||
              q.isError ||
              !scelti.size ||
              !righe.length ||
              ai.dati.isFetching ||
              ultimaSelezioneAI.isFetching ||
              ai.dati.isError ||
              ai.dati.data?.puo_modificare === false ||
              ai.analizza.isPending
            }
            title={t("Propone corrispondenze tra articoli con descrizioni diverse. Usa i crediti AI dell’azienda; la conferma resta tua.")}
            onClick={() => {
              setRevisioneAperta(true);
              if (!analisiAI) {
                setAnalisiRichiesta(undefined);
                ai.analizza.mutate();
              }
            }}
          >
            {ai.analizza.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin sm:mr-1.5" />
            ) : (
              <Sparkles className="h-4 w-4 sm:mr-1.5" />
            )}
            <span className="max-sm:sr-only">{ai.analizza.isPending
              ? t("Analisi AI…")
              : analisiAI
                ? t("Riapri analisi AI")
                : ai.dati.data?.lotto?.indice
                  ? t("Riprendi AI ({indice}/{totale})", { indice: ai.dati.data.lotto.indice ?? "", totale: ai.dati.data.lotto.totale ?? "" })
                  : t("Analizza con AI")}</span>
          </Button>
        </div>
        <div className="shrink-0 border-b px-4 py-1.5 sm:px-5"><RiepilogoConfronto indicatori={[
          {label:t("Voci coerenti"),valore:esiti.filter(e=>e.stato==="coerente").length,tono:"verde",attivo:filtroRighe==="coerenti",onClick:()=>setFiltroRighe(filtroRighe==="coerenti"?"tutte":"coerenti")},
          {label:t("Da verificare"),valore:esiti.filter(e=>e.stato!=="coerente"&&e.stato!=="non_merce").length,tono:"ambra",attivo:filtroRighe==="differenze",onClick:()=>setFiltroRighe(filtroRighe==="differenze"?"tutte":"differenze")},
          {label:t("Documenti selezionati"),valore:scelti.size,onClick:()=>setFiltroRighe("tutte")},
        ]}/></div>
        {import.meta.env.DEV && parametri.has("qa_riconciliazione") && (
          <SimulazioniRiconciliazioneAI
            fatturaId={id}
            documenti={selezioneAI}
            disabled={
              !puoModificare ||
              !scelti.size ||
              ai.dati.isFetching ||
              ultimaSelezioneAI.isFetching ||
              ai.dati.isError ||
              ai.dati.data?.puo_modificare === false ||
              ai.analizza.isPending
            }
          />
        )}
        {ai.analizza.isPending && ai.avanzamento && (
          <div
            role="status"
            className="flex items-center gap-3 border-b px-5 py-2 text-xs"
          >
            <span>{t("Analisi: {completati}/{totale} lotti completati", { completati: ai.avanzamento.completati ?? "", totale: ai.avanzamento.totale ?? "" })}</span>
            <progress
              className="h-2 flex-1"
              value={ai.avanzamento.completati}
              max={ai.avanzamento.totale}
            />
            <Button variant="ghost" size="sm" onClick={ai.interrompi}>
              {t("Interrompi")}
            </Button>
          </div>
        )}
        <RevisioneRiconciliazioneAI
          ai={ai}
          aperta={revisioneAperta}
          onApertura={setRevisioneAperta}
          righe={righe}
          documenti={documenti}
          puoModificare={
            puoModificare &&
            !!datiAllineatiAI &&
            !ai.dati.isFetching &&
            ai.dati.data?.puo_modificare !== false
          }
          onRiga={selezionaRiga}
        />
        {q.isError ? (
          <div
            role="alert"
            className="m-6 rounded-xl border border-destructive/30 p-5 text-sm text-destructive"
          >
            {t("Documenti non disponibili:")} {messaggioSalvataggio(q.error)}{" "}
            <button className="underline" onClick={() => void q.refetch()}>
              {t("Riprova")}
            </button>
          </div>
        ) : (
          <div className="contents"><PannelliConfrontoMobile valore={pannelloMobile} onChange={setPannelloMobile} sinistra={t("Fattura")} destra={t("DDT e ordini")}/>
          <ConfrontoDocumentiLayout>
            <Tabs value={vistaFattura} onValueChange={setVistaFattura} className="contents"><PannelloDocumento nome={t("Fattura ricevuta")} lato="sinistra" attivo={pannelloMobile==="sinistra"} testata={<div className="space-y-1 border-b bg-background px-4 py-2 sm:px-5">
                <div className="flex min-h-6 items-center justify-between gap-3">
                  <h2 className="flex items-center gap-2 text-xs font-semibold">
                    <FileText className="h-3.5 w-3.5 text-blue-600" />
                    {t("Fattura ricevuta")}
                  </h2>
                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                    {fattura.xml_url || fattura.xml_bytes
                      ? "XML"
                      : fileFattura
                        ? t("PDF / foto")
                        : t("Dati documento")}
                  </Badge>
                </div>
                <div className="flex h-8 items-center justify-between gap-3 rounded-md border px-2.5 text-xs">
                  <span
                    className="truncate font-medium"
                    title={String(fattura.numero_fattura ?? "")}
                  >
                    {String(fattura.numero_fattura ?? t("Fattura"))}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {formatDateShort(String(fattura.data_fattura ?? ""))}
                  </span>
                </div>
                <div className="flex min-h-5 items-center justify-between gap-3 text-[11px] text-muted-foreground">
                  <span
                    className="truncate"
                    title={String(fattura.cedente_ragione_sociale ?? "")}
                  >
                    {String(fattura.cedente_ragione_sociale ?? t("Fornitore"))}
                  </span>
                  <span className="shrink-0">{t("{n} voci", { n: righe.length })}</span>
                </div>
              </div>} viste={<div className="flex flex-wrap items-center gap-2 px-4 py-1 sm:px-5">
                  <TabsList className="h-7">
                    <TabsTrigger value="righe" className="text-xs">{t("Righe e importi")}</TabsTrigger>
                    <TabsTrigger value="originale" className="text-xs">{t("File originale")}</TabsTrigger>
                  </TabsList>
                  {rigaAttiva != null && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto h-8 text-xs"
                      onClick={() => setRigaAttiva(null)}
                    >{t("F{rigaAttiva} selezionata · mostra tutte", { rigaAttiva: rigaAttiva + 1 })}</Button>
                  )}
                </div>}>
<TabsContent
                  value="originale"
                  className="m-0 flex min-h-0 flex-1 flex-col px-2 pb-2 sm:px-2.5"
                >
                  {fileFattura ? (
                    <OriginaliConfronto
                      ricerca={
                        rigaAttiva != null
                          ? righe[rigaAttiva]?.descrizione
                          : undefined
                      }
                      files={[fileFattura]}
                      companyId={companyId}
                      adatta
                    />
                  ) : vistaXml.isLoading ? (
                    <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      {t("Preparo la fattura dall’XML…")}
                    </div>
                  ) : vistaXml.data ? (
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border">
                      <iframe
                        title={vistaXml.data.titolo}
                        srcDoc={vistaXml.data.html}
                        sandbox=""
                        className="min-h-0 w-full flex-1 border-0 bg-white"
                      />
                      {onVersioneCompleta && (
                        <div className="flex shrink-0 items-center justify-between gap-2 border-t bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
                          <span>{t("Disegnata dall’XML: il fornitore non ha allegato un PDF.")}</span>
                          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onVersioneCompleta}>
                            {t("Apri e stampa")}
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3 rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
                      <p>
                        {t("Il PDF o la foto della fattura non sono presenti. I dati disponibili sono riportati in “Righe e importi”.")}
                      </p>
                      {onVersioneCompleta && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={onVersioneCompleta}
                        >
                          {t("Apri fattura XML e stampa")}
                        </Button>
                      )}
                    </div>
                  )}
                </TabsContent>
<TabsContent
                  value="righe"
                  className="m-0 min-h-0 space-y-4 px-4 pb-4 sm:px-5"
                >
                  {!righe.length ? (
                    <p className="text-sm text-muted-foreground">
                      {t("Righe non disponibili: consulta il documento originale.")}
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border">
                      <table className="w-full text-xs">
                        <thead className="h-9 bg-muted/50 text-muted-foreground">
                          <tr>
                            <th className="p-2 text-left">{t("Voce")}</th>
                            <th className="p-2 text-left">{t("Descrizione")}</th>
                            {!telefono && <>
                              <th className="p-2 text-right">{t("Qtà / UM")}</th>
                              <th className="p-2 text-right">{t("Prezzo netto")}</th>
                              <th className="p-2 text-right">{t("Imponibile")}</th>
                            </>}
                          </tr>
                        </thead>
                        <tbody>
                          {righe.map((r, i) => (
                            <tr
                              key={`${r.id}-${i}`}
                              hidden={filtroRighe==="coerenti"&&esiti[i]?.stato!=="coerente"||filtroRighe==="differenze"&&(esiti[i]?.stato==="coerente"||esiti[i]?.stato==="non_merce")}
                              ref={(el) => {
                                if (el) righeFatturaRef.current.set(i, el);
                                else righeFatturaRef.current.delete(i);
                              }}
                              className={`h-16 border-t align-top ${rigaAttiva === i ? "bg-blue-50 dark:bg-blue-950/30" : ""}`}
                            >
                              <td className="p-2">
                                <button
                                  type="button"
                                  aria-label={t("Seleziona voce F{i} della fattura", { i: i + 1 })}
                                  aria-pressed={rigaAttiva === i}
                                  onClick={() => selezionaRiga(i)}
                                  className={`rounded border px-1.5 py-1 text-[11px] font-semibold ${rigaAttiva === i ? "border-blue-400 bg-blue-100 text-blue-900" : "border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-300"}`}
                                >
                                  F{i + 1}
                                </button>
                              </td>
                              <td className="min-w-44 p-2">
                                <button
                                  type="button"
                                  className="line-clamp-2 text-left font-medium underline-offset-2 hover:underline"
                                  title={
                                    r.codice
                                      ? `${r.codice} · ${r.descrizione}`
                                      : r.descrizione
                                  }
                                  onClick={() => selezionaRiga(i)}
                                >
                                  {r.codice && (
                                    <span className="text-[11px] font-normal text-muted-foreground">
                                      {r.codice} ·{" "}
                                    </span>
                                  )}
                                  {r.descrizione || t("Senza descrizione")}
                                </button>
                                {telefono && (
                                  <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 tabular-nums">
                                    <dt className="text-muted-foreground">{t("Quantità")}</dt><dd>{celle(i).quantita}</dd>
                                    <dt className="text-muted-foreground">{t("Prezzo netto")}</dt><dd>{celle(i).prezzo}</dd>
                                    <dt className="text-muted-foreground">{t("Imponibile")}</dt><dd>{celle(i).importo}</dd>
                                  </dl>
                                )}
                                {esitiPronti && (
                                  <span
                                    title={t(esiti[i].motivo)}
                                    className={`mr-1.5 mt-1 inline-block rounded border px-1.5 py-0.5 text-[11px] ${colori[esiti[i].stato]}`}
                                  >
                                    {t(titoli[esiti[i].stato])}
                                  </span>
                                )}
                                {cosaFare(i) && <p className="mt-1 text-[11px] leading-snug text-foreground/80">{cosaFare(i)}</p>}
                              </td>
                              {!telefono && <>
                                <td className="whitespace-nowrap p-2 text-right tabular-nums">{celle(i).quantita}</td>
                                <td className="whitespace-nowrap p-2 text-right tabular-nums">{celle(i).prezzo}</td>
                                <td className="whitespace-nowrap p-2 text-right tabular-nums">{celle(i).importo}</td>
                              </>}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {(controllo || rigaAttiva != null) && esitiPronti &&
                    esiti.length > 0 &&
                    (() => {
                      const i =
                          rigaAttiva != null && esiti[rigaAttiva]
                            ? rigaAttiva
                            : 0,
                        e = esiti[i],
                        r = righe[i];
                      return (
                        <div className="space-y-2 rounded-xl border p-4 text-xs">
                          <p className="font-semibold">{t("Esito voce F{i} · {descrizione}", { i: i + 1, descrizione: String(r.descrizione ?? "") })}</p>
                          <p>{t(e.motivo)}</p>
                          {e.quantitaDisponibile != null && (
                            <p>{t("Disponibili: {quantitaDisponibile} {um}", { quantitaDisponibile: String(quantita(e.quantitaDisponibile) ?? ""), um: String(r.um ?? "") })}</p>
                          )}
                          {e.prezzoConcordato != null && (
                            <p>
                              {t("Ordine: {prezzo}", { prezzo: euro(e.prezzoConcordato, t("Da definire")) })}
                              {e.deltaPrezzo
                                ? ` · ${t("differenza {deltaPrezzo}", { deltaPrezzo: euro(e.deltaPrezzo, t("Da definire")) })}`
                                : ""}
                            </p>
                          )}
                          <p className="text-muted-foreground">
                            {t("Clicca una voce F1, F2… per seguire le righe corrispondenti. Una voce può riguardare più righe e più DDT.")}
                          </p>
                        </div>
                      );
                    })()}
                  <div className="ml-auto max-w-xs space-y-2 rounded-xl bg-muted/30 p-4 text-sm">
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">{t("Imponibile")}</span>
                      <span>
                        {euro(numeroDocumento(fattura.imponibile_totale), t("Da definire"))}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">{t("IVA")}</span>
                      <span>{euro(numeroDocumento(fattura.iva_totale), t("Da definire"))}</span>
                    </div>
                    <div className="flex justify-between gap-4 border-t pt-2 font-semibold">
                      <span>{t("Totale fattura")}</span>
                      <span>
                        {euro(numeroDocumento(fattura.totale_documento), t("Da definire"))}
                      </span>
                    </div>
                  </div>
                  {controllo && (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {t("Controllo per codice o descrizione uguale, unità di misura e quantità residue dei confronti registrati. Descrizioni diverse, conversioni di unità, servizi e prezzi mancanti richiedono il tuo controllo sugli originali.")}
                    </p>
                  )}
                </TabsContent>
</PannelloDocumento></Tabs>
            <Tabs value={doc ? doc.tipo==="oda"&&vistaDocumento==="originale"?"fornitore":doc.tipo==="ddt"&&["inviato","fornitore"].includes(vistaDocumento)?"originale":vistaDocumento : "righe"} onValueChange={setVistaDocumento} className="contents"><PannelloDocumento nome={t("DDT e ordini di confronto")} lato="destra" attivo={pannelloMobile==="destra"} testata={<div className="shrink-0 space-y-2 border-b bg-background px-4 py-3 sm:px-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <ClipboardList className="h-4 w-4 text-orange-600" />
                    {t("Documento da visualizzare")}
                  </h2>
                  {puoModificare && (
                    <Popover open={aggiungi} onOpenChange={setAggiungi}>
                      <PopoverTrigger asChild>
                        <Button variant="outline" size="sm" className="h-8">
                          {t("Collega DDT")}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent
                        align="end"
                        className="w-96 max-w-[calc(100vw-2rem)]"
                      >
                        <CollegaDdtFattura
                          companyId={companyId}
                          fatturaId={id}
                          fornitoreId={fornitoreId}
                          onSalvato={() => {
                            setAggiungi(false);
                            setControllo(false);
                          }}
                        />
                      </PopoverContent>
                    </Popover>
                  )}
                </div>
                {!!documenti.length && (
                  <>
                    <UniformSelect
                      aria-label={t("Documento da visualizzare")}
                      value={doc?.id ?? ""}
                      onChange={(e) => {
                        setAttivo(e.target.value);
                        collegaBolla.reset();
                      }}
                      disabled={collegaBolla.isPending}
                      className="h-10 w-full rounded-md border bg-background px-3 text-sm font-medium"
                    >
                      {documenti.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.tipo === "ddt" ? "DDT" : t("Ordine")} · {d.numero}
                          {d.data ? ` · ${formatDateShort(d.data)}` : ""}
                        </option>
                      ))}
                    </UniformSelect>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <Popover
                        open={selezionatoreAperto}
                        onOpenChange={setSelezionatoreAperto}
                      >
                        <PopoverTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                          >{t("Nel controllo ({n}/{n2})", { n: documenti.filter(
                                (d) =>
                                  scelti.has(d.id) &&
                                  documentoCompatibileConFornitore(
                                    fornitoreId,
                                    d.dati.supplier_id,
                                  ),
                              ).length, n2: documenti.length })}</Button>
                        </PopoverTrigger>
                        <PopoverContent
                          align="start"
                          className="w-96 max-w-[calc(100vw-2rem)] space-y-3"
                        >
                          <p className="text-xs text-muted-foreground">
                            {t("Scegli quali DDT e ordini usare nel controllo di quantità e prezzi. La selezione vale per questo confronto.")}
                          </p>
                          <div
                            className="max-h-64 space-y-2 overflow-y-auto"
                            aria-label={t("Documenti disponibili")}
                          >
                            {documenti.map((d) => (
                              <div
                                key={d.id}
                                className="flex items-center gap-2 rounded-md border p-2"
                              >
                                <input
                                  type="checkbox"
                                  aria-label={d.tipo === "ddt" ? t("Confronta DDT {numero}", { numero: d.numero }) : t("Confronta ordine {numero}", { numero: d.numero })}
                                  checked={
                                    scelti.has(d.id) &&
                                    documentoCompatibileConFornitore(
                                      fornitoreId,
                                      d.dati.supplier_id,
                                    )
                                  }
                                  disabled={
                                    !documentoCompatibileConFornitore(
                                      fornitoreId,
                                      d.dati.supplier_id,
                                    )
                                  }
                                  onChange={(e) =>
                                    scegli(d.id, e.target.checked)
                                  }
                                  className="h-4 w-4 shrink-0 accent-blue-600"
                                />
                                <button
                                  type="button"
                                  className="min-w-0 flex-1 text-left text-xs"
                                  onClick={() => {
                                    setAttivo(d.id);
                                    setSelezionatoreAperto(false);
                                  }}
                                >
                                  <span className="flex items-center gap-1 font-medium">
                                    {d.tipo === "ddt" ? (
                                      <Truck className="h-3.5 w-3.5" />
                                    ) : (
                                      <ClipboardList className="h-3.5 w-3.5" />
                                    )}
                                    {d.numero}
                                  </span>
                                  <span className="mt-1 block truncate text-muted-foreground">{t("{fornitore} · {n} voci", { fornitore: String(d.fornitore ?? ""), n: d.righe.length })}</span>
                                </button>
                              </div>
                            ))}
                          </div>
                        </PopoverContent>
                      </Popover>
                      {doc && (
                        <label className="inline-flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            aria-label={t("Includi {numero} nel controllo", { numero: String(doc.numero ?? "") })}
                            checked={scelti.has(doc.id) && !fornitoreDiverso}
                            disabled={fornitoreDiverso}
                            onChange={(e) => scegli(doc.id, e.target.checked)}
                            className="h-3.5 w-3.5 accent-blue-600"
                          />
                          {t("Includi nel controllo")}
                        </label>
                      )}
                      {doc && (
                        <Link
                          className="text-blue-700 underline-offset-2 hover:underline"
                          to={
                            doc.tipo === "ddt"
                              ? `/azienda/ddt/${doc.id}`
                              : `/azienda/ordini-acquisto/${doc.id}`
                          }
                        >
                          {t("Apri scheda")}
                        </Link>
                      )}
                      {doc && (
                        <>
                          {doc.collegato ? (
                            <span className="text-emerald-700">
                              {t("Collegato alla fattura")}
                            </span>
                          ) : (
                            <>
                              <span className="text-orange-700 dark:text-orange-300">
                                {t("Da collegare")}
                              </span>
                              {puoModificare && doc.tipo === "ddt" && (
                                <button
                                  type="button"
                                  disabled={
                                    collegaBolla.isPending || fornitoreDiverso
                                  }
                                  className="font-medium text-blue-700 underline underline-offset-2 disabled:opacity-50"
                                  onClick={() => collegaBolla.mutate(doc.id)}
                                >
                                  {collegaBolla.isPending
                                    ? t("Collegamento…")
                                    : t("Collega questa bolla")}
                                </button>
                              )}
                            </>
                          )}
                        </>
                      )}
                    </div>

                    {collegaBolla.isError && (
                      <p role="alert" className="text-xs text-destructive">
                        {messaggioSalvataggio(collegaBolla.error)}
                      </p>
                    )}
                  </>
                )}
              </div>} viste={doc && <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 py-2 sm:px-5">
                    <TabsList className="h-8">
                      <TabsTrigger value="righe">{t("Righe")}</TabsTrigger>
                      {doc.tipo==="oda"?<><TabsTrigger value="inviato">{t("PDF nostro")}</TabsTrigger><TabsTrigger value="fornitore">{t("Conferma fornitore")}</TabsTrigger></>:<TabsTrigger value="originale">{t("PDF / foto originali")}</TabsTrigger>}
                    </TabsList>
                    {vistaDocumento === "righe" && (
                      <Button
                        size="sm"
                        variant={allineaVoci ? "secondary" : "ghost"}
                        className="h-8 w-8 shrink-0 p-0"
                        aria-label={t("Allinea righe alla fattura")}
                        aria-pressed={allineaVoci}
                        title={t("Ordina le righe con codice o descrizione uguali seguendo le voci della fattura. Gli originali mantengono il loro ordine.")}
                        onClick={() => setAllineaVoci((v) => !v)}
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="ml-auto h-8 w-8 shrink-0 p-0"
                          aria-label={t("Info e associazioni")}
                          title={t("Info e associazioni")}
                        >
                          <Info className="h-3.5 w-3.5"/><span className="sr-only">{t("Info e associazioni")}
                          {q.data?.riferimenti.length
                            ? ` (${q.data.riferimenti.length})`
                            : ""}</span>
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent
                        align="end"
                        className="w-96 max-w-[calc(100vw-2rem)] space-y-3 text-xs"
                      >
                        <p className="font-medium">{doc.numero}</p>
                        <p className="text-muted-foreground">{doc.fornitore}</p>
                        {doc.avviso && (
                          <p className="rounded-lg bg-orange-50 p-3 text-orange-800 dark:bg-orange-500/10 dark:text-orange-300">
                            {doc.avviso}
                          </p>
                        )}
                        {!!q.data?.riferimenti.length && (
                          <div className="space-y-2">
                            <p className="font-medium">
                              {t("Riferimenti DDT da abbinare")}
                            </p>
                            <ul className="max-h-40 space-y-1 overflow-y-auto">
                              {q.data.riferimenti.map((r) => (
                                <li key={String(r.id)}>
                                  {String(r.numero_ddt)}
                                  {r.data_ddt
                                    ? ` · ${formatDateShort(String(r.data_ddt))}`
                                    : ""}
                                </li>
                              ))}
                            </ul>
                            <p className="text-muted-foreground">
                              {t("Il numero è registrato. Collega la bolla caricata per conservarne anche l’associazione alle righe e agli originali.")}
                            </p>
                          </div>
                        )}
                      </PopoverContent>
                    </Popover>
                  </div>}>
{q.isLoading ? (
                <p role="status" className="p-5 text-sm">
                  {t("Caricamento documenti…")}
                </p>
              ) : !doc ? (
                <p className="m-4 rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
                  {t("Nessun DDT o ordine collegato. Aggiungi una bolla caricata o collega un ordine dalla scheda fattura.")}
                </p>
              ) : (
                <>
{(!!q.data?.nonDisponibili || fornitoreDiverso) && <ComandiDocumento ordine={10}><div className="space-y-1">{!!q.data?.nonDisponibili && (
                    <p
                      role="alert"
                      className="mx-4 mb-2 text-xs text-destructive"
                    >{t("{nonDisponibili} DDT collegati non leggibili. Il confronto è incompleto.", { nonDisponibili: q.data.nonDisponibili ?? "" })}</p>
                  )}
{fornitoreDiverso && (
                    <p role="alert" className="text-xs text-destructive">
                      {t("Fornitore diverso dalla fattura: controlla l’associazione. Questo documento è escluso dal controllo automatico.")}
                    </p>
                  )}
</div></ComandiDocumento>}
<TabsContent
                    key={`${doc.id}-righe`}
                    value="righe"
                    className="m-0 min-h-0 space-y-3 px-4 pb-4 sm:px-5"
                  >
                    <TabellaDocumenti
                      righe={doc.righe}
                      evidenziate={evidenziate}
                      riferimenti={riferimenti}
                      onSeleziona={selezionaRiga}
                      allinea={allineaVoci}
                      disponibilita={doc.tipo === "ddt" ? disponibilitaDDT : undefined}
                    />
                    {doc.tipo === "ddt" && (
                      <p className="text-xs text-muted-foreground">
                        {t("Destinazione:")}{" "}
                        {doc.dati.destinazione === "cantiere"
                          ? t("consegna diretta in cantiere")
                          : doc.dati.destinazione === "magazzino"
                            ? t("magazzino")
                            : t("da verificare")}
                        .
                        {doc.righe.some((r) => (disponibilitaDDT.get(r.id)?.giaFatturata ?? 0) > 0) &&
                          ` ${t("Parte delle quantità è già presente in precedenti confronti fattura.")}`}
                      </p>
                    )}
                  </TabsContent>
{(doc.tipo==="oda"?["inviato","fornitore"]:["originale"]).map(vista=>(
                  <TabsContent
                    key={`${doc.id}-${vista}`}
                    value={vista}
                    className="m-0 flex min-h-0 flex-1 flex-col px-4 pb-4 sm:px-5"
                  >
                    {doc.tipo==="oda"?<OriginaliOrdineConfronto companyId={companyId} ordineId={doc.id} numero={doc.numero} attachmentUrl={typeof doc.dati.attachment_url==="string"?doc.dati.attachment_url:undefined} tipo={vista==="inviato"?"inviato":"fornitore"} adatta/>:originali.isLoading ? (
                      <p role="status" className="text-sm">
                        {t("Cerco gli originali…")}
                      </p>
                    ) : originali.isError ? (
                      <p role="alert" className="text-sm text-destructive">
                        {t("Non riesco a recuperare gli originali.")}{" "}
                        {messaggioSalvataggio(originali.error)}{" "}
                        <button
                          className="underline"
                          onClick={() => void originali.refetch()}
                        >
                          {t("Riprova")}
                        </button>
                      </p>
                    ) : (
                      <OriginaliConfronto
                        ricerca={
                          rigaAttiva != null
                            ? doc?.righe.find((r) =>
                                riferimenti.get(r.id)?.includes(rigaAttiva),
                              )?.descrizione
                            : undefined
                        }
                        key={doc.id}
                        files={(originali.data ?? []).filter(f=>vista==="originale"||(f.tipo??"fornitore")===vista)}
                        companyId={companyId}
                        adatta
                      />
                    )}
                  </TabsContent>
                  ))}
</>
              )}
</PannelloDocumento></Tabs>
          </ConfrontoDocumentiLayout></div>
        )}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t bg-background px-4 py-3 sm:px-5">
          <div className="text-xs text-muted-foreground max-sm:sr-only">
            {t("La verifica salva lo stato della fattura. Controlla gli scostamenti prima di confermarla.")}
          </div>
          <div className="flex items-center gap-3">
            <VerificaFatturaPill
              id={id}
              numero={String(fattura.numero_fattura ?? "")}
              verificata={fatturaVerificata({
                stato: String(fattura.stato ?? ""),
                verifica_manuale: fattura.verifica_manuale
                  ? String(fattura.verifica_manuale)
                  : null,
              })}
              daRettificare={fattura.verifica_manuale === "da_rettificare"}
              motivoRettifica={
                fattura.rettifica_motivo
                  ? String(fattura.rettifica_motivo)
                  : null
              }
              puoCambiare={puoModificare}
            />
            <Button variant="outline" size="sm" onClick={onClose}>
              {t("Chiudi confronto")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
