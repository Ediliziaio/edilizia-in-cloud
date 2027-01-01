import {quantitaOmogenea, quantitaPerUnita as raggruppaQuantitaPerUnita} from "@/lib/ddt/quantitaPerUnita";
// ============================================================================
// Merce sulla bolla — che cosa c'è scritto sul documento del fornitore
// ----------------------------------------------------------------------------
// È la prima domanda che si fa a una bolla: cosa è arrivato. Non il corriere,
// non la targa: la merce. Per questo sta in testa alla pagina.
//
// Da non confondere con «Ricezioni merce per articolo» (`goods_receipts`), che
// è un'altra cosa: quelle sono le quantità entrate in magazzino contro una riga
// d'ordine già esistente. Qui c'è la bolla così com'è, prezzi compresi, anche
// per i prodotti che in ordine non c'erano — ed è quello che permetterà di
// confrontare la fattura di fine mese con le bolle (fase 4 del piano).
//
// OGNI CAMPO SI CORREGGE A MANO. L'AI legge, la persona ha l'ultima parola, e
// quello che l'AI aveva letto non si perde: resta in `ai_originale`, e la riga
// corretta lo mostra. Una riga sbagliata qui diventa un costo sbagliato in
// commessa e poi una fattura che non torna: va vista e corretta guardando la
// foto, che su questa pagina sta accanto.
// ============================================================================

import { useState } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  ListTree, Loader2, Sparkles, AlertTriangle, Plus, Trash2, PenLine, Check, X,
} from "lucide-react";
import {
  useDDTRighe,
  useDDTRigheMutations,
  type DDTRiga,
  type DDTRigaNuova,
} from "@/hooks/useDDTRicezione";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAbbinamentoBolla } from "@/hooks/useAbbinamentoBolla";
import { arriviDaRegistrare, righeOrdinePerRiga, type RigaOrdine } from "@/lib/ddt/abbinaRigheOrdine";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ArrivoPosizioniPanel } from "@/components/ddt/ArrivoPosizioniPanel";
import { avvisoQuantitaTestata } from "@/lib/ddt/collegamentiBolla";
import { importoRiga } from "@/lib/ddt/letturaAI";
import { rigaNonMerce } from "@/lib/ddt/propostaConferma";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";
import { cn } from "@/lib/utils";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const euro = (v: number) =>
  v.toLocaleString(intlCampo(), { style: "currency", currency: "EUR", useGrouping: true });

const numero = (v: number | null | undefined, max = 3) =>
  v == null ? "—" : v.toLocaleString(intlCampo(), { maximumFractionDigits: max });

/** Il testo è quello che si digita; vuoto vuol dire «non si sa», cioè NULL. */
const testo = (v: string) => (v.trim() === "" ? null : v.trim());

type Bozza = {
  codice_articolo: string;
  descrizione: string;
  unita_misura: string;
  quantita: string;
  prezzo_unitario: string;
};

const bozzaDa = (r: DDTRiga): Bozza => ({
  codice_articolo: r.codice_articolo ?? "",
  descrizione: r.descrizione,
  unita_misura: r.unita_misura ?? "",
  // Con la virgola: scritto «1.025» un peso di 1,025 t diventerebbe 1025 al primo ritocco.
  quantita: testoDelNumero(r.quantita),
  prezzo_unitario: testoDelNumero(r.prezzo_unitario),
});

const illeggibile = (b: Bozza) => [b.quantita, b.prezzo_unitario].some((v) => Number.isNaN(numeroScritto(v)));

const BOZZA_VUOTA: Bozza = {
  codice_articolo: "",
  descrizione: "",
  unita_misura: "",
  quantita: "",
  prezzo_unitario: "",
};

/** Che cosa aveva letto l'AI su questa riga, per dirlo quando è stata corretta. */
function lettoDallAI(r: DDTRiga): string | null {
  const o = r.ai_originale;
  if (!o || typeof o !== "object") return null;
  const g = o as Record<string, unknown>;
  const pezzi = [
    g.codice_articolo ? String(g.codice_articolo) : null,
    g.descrizione ? String(g.descrizione) : null,
    g.quantita != null ? `× ${g.quantita}` : null,
    g.unita_misura ? String(g.unita_misura) : null,
    g.prezzo_unitario_eur != null ? `a ${g.prezzo_unitario_eur}` : null,
  ].filter(Boolean);
  return pezzi.length > 0 ? pezzi.join(" ") : null;
}

const NON_DI_QUESTO_ORDINE = "__nessuna";

const etichettaOrdine = (o: RigaOrdine, conNumero: boolean) =>
  `${conNumero && o.oda_number ? `${o.oda_number} · ` : ""}${o.description || "Riga senza descrizione"} · ${numero(o.quantity)} ${o.unit_of_measure || "pz"}`;

/** Sotto la descrizione: con che riga dell'ordine è abbinata, o la scelta da fare. */
function AbbinamentoRiga({ senzaOrdine, riga, ordine, piuOrdini, modificabile, inCorso, onScegli }: {
  piuOrdini: boolean;
  riga: DDTRiga;
  ordine: RigaOrdine[];
  /** La bolla non è collegata a nessun ordine: è un caso normale, si può abbinare ma non manca niente. */
  senzaOrdine: boolean;
  modificabile: boolean;
  inCorso: boolean;
  onScegli: (poi: string | null) => void;
}) {
  const t = useT();
  const abbinata = ordine.find((o) => o.id === riga.purchase_order_item_id);
  const esclusa = !abbinata && riga.abbinamento === "manuale";
  const scarto = abbinata && riga.quantita != null && Number(riga.quantita) !== Number(abbinata.quantity);
  const opzioni = righeOrdinePerRiga(riga, ordine);
  return (
    <span className="mt-1 flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
      {abbinata && <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-emerald-700"><Check className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="truncate">{piuOrdini && abbinata.oda_number ? `${abbinata.oda_number} · ` : ""}{abbinata.description}</span></span>}
      {scarto && <span className="text-orange-800">{t("ordinati {quantity}, in bolla {quantita}", { quantity: String(numero(abbinata.quantity) ?? ""), quantita: String(numero(riga.quantita) ?? "") })}</span>}
      {esclusa && <span className="text-muted-foreground">{t("Non è di questo ordine")}</span>}
      {riga.arrivo_registrato_il && <span className="rounded-full bg-emerald-50 px-1.5 font-medium text-emerald-800">{t("Arrivo registrato")}</span>}
      {!abbinata && !esclusa && !senzaOrdine && <span className="font-medium text-orange-800">{t("Non trovata nell'ordine")}</span>}
      {modificabile && (
        <Select value="" disabled={inCorso} onValueChange={(v) => onScegli(v === NON_DI_QUESTO_ORDINE ? null : v)}>
          <SelectTrigger aria-label={t("Abbina {descrizione} a una riga dell'ordine", { descrizione: String(riga.descrizione ?? "") })} className="h-6 w-auto gap-1 border-dashed px-2 text-[11px]">
            <SelectValue placeholder={abbinata || esclusa ? t("Cambia") : t("Abbina…")} />
          </SelectTrigger>
          <SelectContent>
            {opzioni.map((o) => <SelectItem key={o.id} value={o.id}>{etichettaOrdine(o, piuOrdini)}</SelectItem>)}
            <SelectItem value={NON_DI_QUESTO_ORDINE}>{t("Non è di questo ordine")}</SelectItem>
          </SelectContent>
        </Select>
      )}
    </span>
  );
}

export function DDTRigheCard({
  ddtId,
  aiConfidenza,
  aiAvvisi,
  /** La quantità scritta in testata: se non torna con le righe va detto. */
  quantitaInTestata,
  ricezioni = 0,
  /** Sola lettura per chi non può modificare la bolla. */
  modificabile = true,
  odaId,
  fornitoreId,
  consegnaDiretta = false,
  gestioneConsegneEsplicita = false,
}: {
  ddtId: string | null | undefined;
  aiConfidenza?: number | null;
  aiAvvisi?: string[] | null;
  quantitaInTestata?: number | null;
  /** Articoli già registrati all'arrivo su questa bolla. */
  ricezioni?: number;
  modificabile?: boolean;
  /** La consegna diretta non deve usare la procedura che carica giacenze. */
  consegnaDiretta?: boolean;
  gestioneConsegneEsplicita?: boolean;
  /** L'ordine a cui è collegata la bolla: la sua merce si abbina riga per riga. */
  odaId?: string | null;
  /** Una bolla può consegnare più ordini: si guardano anche gli altri aperti del fornitore. */
  fornitoreId?: string | null;
}) {
  const t = useT();
  const { data: righe = [], isLoading, isError, refetch } = useDDTRighe(ddtId);
  const { aggiungiRighe, aggiornaRiga, eliminaRiga } = useDDTRigheMutations(ddtId);
  const { ordine, abbina, registraArrivo, nonInBolla, ordiniToccati } = useAbbinamentoBolla(ddtId, odaId, righe, modificabile, fornitoreId);
  const conferma = useConfirm();
  const daRegistrare = arriviDaRegistrare(righe, ordine);
  const chiediRegistrazione = async () => {
    if (consegnaDiretta || gestioneConsegneEsplicita) return;
    const elenco = daRegistrare.map((d) => `${d.numero ?? t("ordine")}: ${d.righe === 1 ? t("1 riga") : t("{n} righe", { n: d.righe })}`).join(" · ");
    if (await conferma({
      title: t("Registrare l'arrivo sugli ordini?"),
      description: `${t("{elenco}. Non si supera mai la quantità ordinata.", { elenco })}${daScegliere > 0 ? ` ${t(daScegliere === 1 ? "{n} riga non abbinata resta fuori." : "{n} righe non abbinate restano fuori.", { n: daScegliere })}` : ""}`,
      confirmLabel: t("Registra arrivo"),
      cancelLabel: t("Non ora"),
    })) registraArrivo.mutate();
  };
  const piuOrdini = new Set(ordine.map((o) => o.purchase_order_id)).size > 1;
  const abbinate = righe.filter((r) => r.purchase_order_item_id).length;
  const senzaOrdine = !odaId && abbinate === 0;
  const daScegliere = righe.filter((r) => !r.purchase_order_item_id && r.abbinamento !== "manuale").length;

  const [inModifica, setInModifica] = useState<string | null>(null);
  const avvisiAI = aiAvvisi ?? [];
  const mancantiAI = avvisiAI.filter((a) => /\smancant[ei]$/i.test(a.trim()));
  const altriAvvisiAI = mancantiAI.length > 1 ? avvisiAI.filter((a) => !mancantiAI.includes(a)) : avvisiAI;
  // Sul telefono la tabella si stringe solo quando nessuna riga è in modifica.
  const stretta = inModifica === null;
  const [bozza, setBozza] = useState<Bozza>(BOZZA_VUOTA);
  const [nuova, setNuova] = useState<Bozza | null>(null);

  // Trasporto, nolo, pompaggio e vuoti a rendere non sono merce (S13, S14): restano nell'elenco e
  // nell'importo, ma non si sommano ai pezzi né al «valore merce» (prima: «326 pz» con 1 trasporto).
  const righeMerce = righe.filter((r) => !rigaNonMerce(r.descrizione));
  const importiDi = (rr: typeof righe) => rr.map((r) => importoRiga(r)).filter((v): v is number => v != null);
  const importi = importiDi(righeMerce);
  const totale = importi.length > 0 ? importi.reduce((s, v) => s + v, 0) : null;
  const importiServizi = importiDi(righe.filter((r) => rigaNonMerce(r.descrizione)));
  const totaleServizi = importiServizi.length > 0 ? importiServizi.reduce((s, v) => s + v, 0) : null;
  const totaleBolla = totale != null || totaleServizi != null ? (totale ?? 0) + (totaleServizi ?? 0) : null;
  const quantitaRighe = quantitaOmogenea(righe);
  const gruppiQuantita = raggruppaQuantitaPerUnita(righeMerce);
  const quantitaPerUnita = new Map(gruppiQuantita.map(g => [g.scritta || "UM da indicare", g.quantita]));
  const senzaPrezzo = righe.filter((r) => importoRiga(r) == null).length;
  // Scarto fra la quantità in testata e la somma delle righe: una testata a
  // zero è un campo vuoto, non uno scarto (vedi avvisoQuantitaTestata).
  const avvisoQuantita = quantitaRighe === null ? null : avvisoQuantitaTestata(quantitaInTestata, quantitaRighe, quantitaPerUnita.size);

  const apriModifica = (r: DDTRiga) => {
    setInModifica(r.id);
    setBozza(bozzaDa(r));
    setNuova(null);
  };

  const salva = async () => {
    if (!inModifica) return;
    await aggiornaRiga.mutateAsync({
      id: inModifica,
      updates: {
        codice_articolo: testo(bozza.codice_articolo),
        descrizione: bozza.descrizione,
        unita_misura: testo(bozza.unita_misura),
        quantita: numeroScritto(bozza.quantita),
        prezzo_unitario: numeroScritto(bozza.prezzo_unitario),
        // Toccata a mano: l'importo del documento non vale più e si ricalcola,
        // e la riga smette di essere «letta dall'AI». `ai_originale` resta.
        importo: null,
        origine: "manuale",
      },
    });
    setInModifica(null);
  };

  const salvaNuova = async () => {
    if (!nuova || nuova.descrizione.trim() === "") return;
    const riga: DDTRigaNuova = {
      posizione: righe.length + 1,
      codice_articolo: testo(nuova.codice_articolo),
      descrizione: nuova.descrizione.trim(),
      unita_misura: testo(nuova.unita_misura),
      quantita: numeroScritto(nuova.quantita),
      prezzo_unitario: numeroScritto(nuova.prezzo_unitario),
      importo: null,
      iva_percentuale: null,
      order_item_id: null,
      origine: "manuale",
      ai_originale: null,
      testo_grezzo: null,
      note: null,
    };
    await aggiungiRighe.mutateAsync([riga]);
    setNuova(null);
  };

  const inCorso = aggiornaRiga.isPending || aggiungiRighe.isPending || eliminaRiga.isPending;

  if (isError) return <Card><CardHeader><CardTitle className="text-base">{t("Merce sulla bolla")}</CardTitle></CardHeader><CardContent><p role="alert" className="text-sm text-destructive">{t("Le righe non sono disponibili: il documento non è vuoto.")} <button type="button" className="underline" onClick={() => void refetch()}>{t("Riprova")}</button></p></CardContent></Card>;

  return (
    <>
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <CardTitle className="text-base flex flex-wrap items-center gap-2">
            <ListTree className="h-4 w-4 text-primary" />
            {t("Merce sulla bolla")}
            <Badge variant="secondary" className="text-xs">
              {righe.length}
            </Badge>
            {aiConfidenza != null && (
              <Badge variant="outline" className="text-[10px] font-normal gap-1">
                <Sparkles className="h-3 w-3" />
                {t("letta dall'AI · {pct}%", { pct: Math.round(aiConfidenza * 100) })}
              </Badge>
            )}
            {ordine.length > 0 && righe.length > 0 && !senzaOrdine && (
              <Badge variant="outline" className={cn("gap-1 px-2 py-0.5 text-xs font-medium", daScegliere > 0 ? "border-orange-200 bg-orange-50 text-orange-800" : "border-emerald-300 bg-emerald-50 text-emerald-800")}>
                {daScegliere > 0 ? <AlertTriangle className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
                {abbinate === righe.length ? (righe.length === 1 ? t("Riga trovata nell'ordine") : t("Tutte le {n} righe trovate nell'ordine", { n: righe.length })) : t("{abbinate} righe su {n} trovate nell'ordine", { abbinate: String(abbinate ?? ""), n: righe.length })}{ordiniToccati.length > 1 ? ` ${t("· {n} ordini", { n: ordiniToccati.length })}` : ""}
              </Badge>
            )}
          </CardTitle>
          <div className="flex items-center gap-3">
            {totale != null && (
              <span className="text-xs text-muted-foreground">
                {t("Valore merce:")} <strong className="tabular-nums">{euro(totale)}</strong>
                {totaleServizi != null && ` · ${t("servizi e vuoti {importo}", { importo: euro(totaleServizi) })}`}
              </span>
            )}
            {totale == null && totaleServizi != null && (
              <span className="text-xs text-muted-foreground">
                {t("Servizi e vuoti:")} <strong className="tabular-nums">{euro(totaleServizi)}</strong>
              </span>
            )}
            {modificabile && !nuova && (
              <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1 text-xs"
                onClick={() => {
                  setNuova(BOZZA_VUOTA);
                  setInModifica(null);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                {t("Aggiungi riga")}
              </Button>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-0 space-y-3">
        {isLoading ? (
          <div className="flex justify-center py-4">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : righe.length === 0 && !nuova ? (
          <p className="py-4 text-center text-sm text-muted-foreground">
            {ricezioni > 0
              ? t("La merce arrivata è registrata articolo per articolo qui sotto. Le righe della bolla servono per confrontarla con la fattura del fornitore.")
              : t("Nessuna riga registrata per questa bolla. Senza le righe non si può confrontare la bolla con la fattura del fornitore.")}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            {/* Sul telefono, fuori dalla modifica, tre colonne: descrizione, quantità con unità e
                importo. Codice, UM e prezzo unitario tornano quando si corregge una riga. Prima la
                tabella era larga il doppio dello schermo e la colonna Codice era quasi sempre «—». */}
            <table className="w-full text-xs">
              <thead className="bg-muted/40 text-muted-foreground">
                <tr className="text-left [&>th]:px-2 [&>th]:py-1.5 [&>th]:font-medium">
                  <th className={cn("w-[15%]", stretta && "max-sm:hidden")}>{t("Codice")}</th>
                  <th>{t("Descrizione")}</th>
                  <th className="w-[10%] text-right">{t("Q.tà")}</th>
                  <th className={cn("w-[8%]", stretta && "max-sm:hidden")}>UM</th>
                  <th className={cn("w-[13%] text-right", stretta && "max-sm:hidden")}>{t("€/UM")}</th>
                  <th className="w-[13%] text-right">{t("Importo")}</th>
                  {modificabile && <th className="w-[8%]" />}
                </tr>
              </thead>
              <tbody className="divide-y">
                {righe.map((r) =>
                  inModifica === r.id ? (
                    <tr key={r.id} className={cn("bg-primary/5 [&>td]:px-1.5 [&>td]:py-1.5", illeggibile(bozza) && "[&>td]:align-top")}>
                      <td>
                        <Input
                          value={bozza.codice_articolo}
                          onChange={(e) => setBozza({ ...bozza, codice_articolo: e.target.value })}
                          className="h-7 text-xs font-mono"
                          placeholder={t("codice")}
                        />
                      </td>
                      <td>
                        <Textarea
                          value={bozza.descrizione}
                          onChange={(e) => setBozza({ ...bozza, descrizione: e.target.value })}
                          className="min-h-7 text-xs resize-y py-1"
                          rows={1}
                          placeholder={t("descrizione")}
                          autoFocus
                        />
                      </td>
                      <td>
                        <CampoNumeroIT testo={bozza.quantita} onTesto={(quantita) => setBozza({ ...bozza, quantita })}
                          className="h-7 min-w-[4.5rem] px-2 text-right text-xs md:text-xs" />
                      </td>
                      <td>
                        <Input
                          value={bozza.unita_misura}
                          onChange={(e) => setBozza({ ...bozza, unita_misura: e.target.value })}
                          className="h-7 text-xs"
                        />
                      </td>
                      <td>
                        <CampoNumeroIT testo={bozza.prezzo_unitario} onTesto={(prezzo_unitario) => setBozza({ ...bozza, prezzo_unitario })}
                          className="h-7 min-w-[5.5rem] px-2 text-right text-xs md:text-xs" />
                      </td>
                      <td className="text-right text-muted-foreground">
                        {numeroScritto(bozza.quantita) != null && numeroScritto(bozza.prezzo_unitario) != null && !illeggibile(bozza)
                          ? euro(
                              Math.round(
                                numeroScritto(bozza.quantita)! * numeroScritto(bozza.prezzo_unitario)! * 100,
                              ) / 100,
                            )
                          : "—"}
                      </td>
                      <td>
                        <div className="flex items-center gap-0.5">
                          <Button aria-label={t("Salva")}
                            size="icon"
                            className="h-6 w-6"
                            onClick={salva}
                            disabled={inCorso || bozza.descrizione.trim() === "" || illeggibile(bozza)}
                          >
                            {inCorso ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Check className="h-3 w-3" />
                            )}
                          </Button>
                          <Button aria-label={t("Annulla")}
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6"
                            onClick={() => setInModifica(null)}
                          >
                            <X className="h-3 w-3" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    <tr key={r.id} className="[&>td]:px-2 [&>td]:py-1.5 hover:bg-muted/20">
                      <td className={cn("font-mono text-[11px] text-muted-foreground", stretta && "max-sm:hidden")}>
                        {r.codice_articolo || "—"}
                      </td>
                      <td className={cn("min-w-[180px] max-w-[260px]", stretta && "max-sm:w-full max-sm:min-w-0 max-sm:max-w-0")}>
                        <span className="flex items-start gap-1.5">
                          <span className="block whitespace-pre-wrap line-clamp-2" title={r.descrizione}>
                            {r.descrizione}
                          </span>
                          {r.origine === "manuale" && r.ai_originale && (
                            <span
                              className="shrink-0"
                              title={t("Corretta a mano. L'AI aveva letto: {letto}", { letto: lettoDallAI(r) ?? "—" })}
                            >
                              <PenLine className="h-3 w-3 text-orange-600" />
                            </span>
                          )}
                          {r.origine === "ai" && (
                            <span className="shrink-0" title={t("Letta dall'AI, non ancora controllata")}>
                              <Sparkles className="h-3 w-3 text-primary" />
                            </span>
                          )}
                        </span>
                        {r.origine === "manuale" && lettoDallAI(r) && (
                          <span className="block truncate text-[10px] text-muted-foreground">{t("l'AI aveva letto: {r}", { r: String(lettoDallAI(r) ?? "") })}</span>
                        )}
                        {ordine.length > 0 && (
                          <AbbinamentoRiga senzaOrdine={senzaOrdine} riga={r} ordine={ordine} piuOrdini={piuOrdini} modificabile={modificabile} inCorso={abbina.isPending}
                            onScegli={(poi) => abbina.mutate({ riga: r.id, poi })} />
                        )}
                      </td>
                      <td className="whitespace-nowrap text-right tabular-nums">
                        {numero(r.quantita)}
                        {stretta && r.unita_misura && <span className="text-muted-foreground sm:hidden"> {r.unita_misura}</span>}
                      </td>
                      <td className={cn("text-muted-foreground", stretta && "max-sm:hidden")}>{r.unita_misura || "—"}</td>
                      <td className={cn("text-right tabular-nums", stretta && "max-sm:hidden")}>
                        {r.prezzo_unitario != null ? euro(r.prezzo_unitario) : "—"}
                      </td>
                      <td
                        className={cn(
                          "whitespace-nowrap text-right tabular-nums font-medium",
                          importoRiga(r) == null && "text-orange-800",
                        )}
                      >
                        {importoRiga(r) != null ? euro(importoRiga(r)!) : t("da valorizzare")}
                      </td>
                      {modificabile && (
                        <td>
                          <div className="flex items-center gap-0.5">
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6"
                              onClick={() => apriModifica(r)}
                              title={t("Correggi la riga")}
                            >
                              <PenLine className="h-3 w-3" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6 text-destructive hover:text-destructive max-sm:hidden"
                              onClick={() => eliminaRiga.mutate(r.id)}
                              title={t("Togli la riga")}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ),
                )}

                {nuova && (
                  <tr className={cn("bg-emerald-50/60 [&>td]:px-1.5 [&>td]:py-1.5", illeggibile(nuova) && "[&>td]:align-top")}>
                    <td>
                      <Input
                        value={nuova.codice_articolo}
                        onChange={(e) => setNuova({ ...nuova, codice_articolo: e.target.value })}
                        className="h-7 text-xs font-mono"
                        placeholder={t("codice")}
                      />
                    </td>
                    <td>
                      <Textarea
                        value={nuova.descrizione}
                        onChange={(e) => setNuova({ ...nuova, descrizione: e.target.value })}
                        className="min-h-7 text-xs resize-y py-1"
                        rows={1}
                        placeholder={t("descrizione della merce")}
                        autoFocus
                      />
                    </td>
                    <td>
                      <CampoNumeroIT testo={nuova.quantita} onTesto={(quantita) => setNuova({ ...nuova, quantita })}
                        className="h-7 min-w-[4.5rem] px-2 text-right text-xs md:text-xs" />
                    </td>
                    <td>
                      <Input
                        value={nuova.unita_misura}
                        onChange={(e) => setNuova({ ...nuova, unita_misura: e.target.value })}
                        className="h-7 text-xs"
                        placeholder={t("pz")}
                      />
                    </td>
                    <td>
                      <CampoNumeroIT testo={nuova.prezzo_unitario} onTesto={(prezzo_unitario) => setNuova({ ...nuova, prezzo_unitario })}
                        className="h-7 min-w-[5.5rem] px-2 text-right text-xs md:text-xs" />
                    </td>
                    <td className="text-right text-muted-foreground">—</td>
                    <td>
                      <div className="flex items-center gap-0.5">
                        <Button aria-label={t("Salva")}
                          size="icon"
                          className="h-6 w-6"
                          onClick={salvaNuova}
                          disabled={inCorso || nuova.descrizione.trim() === "" || illeggibile(nuova)}
                        >
                          {inCorso ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Check className="h-3 w-3" />
                          )}
                        </Button>
                        <Button aria-label={t("Annulla")}
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6"
                          onClick={() => setNuova(null)}
                        >
                          <X className="h-3 w-3" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>

              {righe.length > 0 && (
                <tfoot className="border-t bg-muted/20 font-medium">
                  <tr className="[&>td]:px-2 [&>td]:py-1.5">
                    <td colSpan={2} className="text-muted-foreground">
                      {t("Totale")}
                    </td>
                    <td colSpan={3} className={cn("text-right tabular-nums", stretta && "max-sm:hidden")}>
                      {[...quantitaPerUnita].map(([um, q]) => `${numero(q)} ${um}`).join(" · ") || "—"}
                    </td>
                    <td className="text-right tabular-nums">
                      {totaleBolla != null ? euro(totaleBolla) : "—"}
                    </td>
                    {modificabile && <td />}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {/* Quello che non torna, detto invece che lasciato scoprire */}
        {avvisoQuantita && (
          <p className="flex items-start gap-1.5 text-xs text-orange-800">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            {avvisoQuantita}
          </p>
        )}

        {senzaPrezzo > 0 && (
          <p className="text-[11px] text-muted-foreground">
            {t(senzaPrezzo === 1 ? "{senzaPrezzo} riga senza prezzo: la bolla non è ancora valorizzabile per intero. Potrai completare i prezzi collegando la fattura del fornitore." : "{senzaPrezzo} righe senza prezzo: la bolla non è ancora valorizzabile per intero. Potrai completare i prezzi collegando la fattura del fornitore.", { senzaPrezzo })}
          </p>
        )}

        {/* Le voci «… mancante/i» della lettura (13 sulla stessa bolla, 07/12/2026) erano una colonna
            arancione lunga mezza pagina: stanno in un paragrafo solo, tutte in vista. Gli altri avvisi
            restano uno per riga. */}
        {mancantiAI.length > 1 && (
          <p className="flex items-start gap-1 text-[11px] text-orange-800">
            <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
            <span>
              {t("Non letti sulla bolla ({n}):", { n: mancantiAI.length })}{" "}
              {mancantiAI.map((a) => a.replace(/\s+mancant[ei]$/i, "")).join(" · ")}
            </span>
          </p>
        )}
        {altriAvvisiAI.length > 0 && (
          <ul className="space-y-0.5 text-[11px] text-orange-800">
            {altriAvvisiAI.map((a) => (
              <li key={a} className="flex items-start gap-1">
                <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
                {a}
              </li>
            ))}
          </ul>
        )}
        {consegnaDiretta && <p className="mt-3 text-xs text-emerald-800">{t("Consegna diretta in cantiere: le righe documentano la consegna e non generano carichi di magazzino.")}</p>}
        {modificabile && !consegnaDiretta && !gestioneConsegneEsplicita && daRegistrare.length > 0 && (
          <Button size="sm" className="mt-3" disabled={registraArrivo.isPending} onClick={() => void chiediRegistrazione()}>
            {registraArrivo.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            {t("Registra arrivo sugli ordini")}
          </Button>
        )}
        {ordiniToccati.length > 1 && (
          <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            {t("Questa bolla consegna:")}
            {ordiniToccati.map((o) => (
              <Link key={o.id} to={`/azienda/ordini-acquisto/${o.id}`} className="font-medium text-primary underline">{o.numero ?? t("ordine")}</Link>
            ))}
          </p>
        )}
        {righe.length > 0 && nonInBolla.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            {t("Nell'ordine ma non su questa bolla:")} {nonInBolla.map((o) => o.description || t("riga senza descrizione")).join(" · ")}
          </p>
        )}
      </CardContent>
    </Card>
    {/* Le posizioni su misura degli altri ordini consegnati da questa bolla: quello collegato sta già nella pagina. */}
    {ordiniToccati.filter((o) => o.id !== odaId).map((o) => <ArrivoPosizioniPanel key={o.id} odaId={o.id} ddtId={ddtId} nascondiSeVuoto />)}
    </>
  );
}
