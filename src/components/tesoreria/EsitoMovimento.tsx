import { effetti, useVerificaBancaria } from "./VerificaBancaria";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, CircleHelp, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { bankRpc, type BankMovement } from "@/lib/finance/bankWorkspace";
import { syncBankExternalPayments } from "@/lib/finance/bankExternalPayments";
import { formatTreasuryCurrency as money } from "@/lib/treasury";
import { formatDateIt } from "@/lib/formatters";
import { ElencoAvvisi, useAvvisiAbbinamento } from "@/components/tesoreria/AvvisiAbbinamento";
import { FormPagante } from "@/components/tesoreria/RiferimentiVerificati";
import { codiceDaRicordare } from "@/lib/orders/codiciCommittente";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { TributiF24 } from "@/components/tesoreria/TributiF24";
import { mostraTributiF24 } from "@/lib/finance/tributiF24";

/**
 * Il motore degli esiti della tesoreria (tesoreria_esito_movimento): per ogni
 * movimento dice com'è messo (pronto, proposta, scelta, conflitto, da gestire),
 * di che natura è, perché, cosa manca, e le alternative di abbinamento. Le righe
 * delle alternative si confermano con la conferma di sempre
 * (bank_conferma_ripartizione, via tesoreria_conferma_alternativa che registra anche le fatture
 * importate), che ricontrolla residui e concorrenza.
 */

export type EsitoCodice = "automatico" | "proposta" | "scelta" | "conflitto" | "da_gestire";
export interface RigaEsito {
  /** rata_fornitore, ricevuta: debiti dei fornitori; prova_*: documento già pagato, il movimento ne è la prova (18/11/2026). */
  tipo: "documento" | "invoice" | "scadenza" | "rata" | "movimento" | "rata_fornitore" | "ricevuta" | "prova_fattura" | "prova_ricevuta";
  id: string;
  titolo: string;
  controparte?: string | null;
  residuo: number;
  quota: number;
  /** Le commesse della riga, dal motore (tes_commesse_riga). */
  commesse?: { order_id: string; quota: number }[];
}
export interface CandidatoEsito {
  chiave: string;
  forza: "forte" | "media" | "debole";
  motivi: string[];
  conflitti?: string[];
  righe: RigaEsito[];
}
export interface EsitoMovimentoDati {
  esito: EsitoCodice;
  natura: string;
  regola?: string;
  motivi?: string[];
  conflitti?: (string | { titolo?: string; motivi?: string[] })[];
  mancanti?: string[];
  differenza?: number;
  nota?: string | null;
  verificato?: boolean;
  candidati?: CandidatoEsito[];
  ripartizione_da_completare?: boolean;
  calcolato_at?: string | null;
  scartato_at?: string | null;
  scartato_motivo?: string | null;
  storia?: { il: string; evento: string; esito?: string; natura?: string; regola?: string; da?: string | null }[];
}

export const ETICHETTA_ESITO: Record<EsitoCodice, { label: string; className: string }> = {
  automatico: { label: "Pronto da confermare", className: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  proposta: { label: "Proposta", className: "border-orange-200 bg-orange-50 text-orange-700" },
  scelta: { label: "Da scegliere", className: "border-orange-200 bg-orange-50 text-orange-700" },
  conflitto: { label: "Conflitto", className: "border-red-200 bg-red-50 text-red-700" },
  da_gestire: { label: "Da gestire", className: "text-muted-foreground" },
};

export const NATURA: Record<string, string> = {
  documento: "Una fattura",
  cumulativo: "Più fatture insieme",
  parziale: "Pagamento parziale",
  eccedenza: "Oltre il dovuto",
  acconto: "Acconto",
  compensazione_nc: "Con nota di credito",
  differenza: "Con differenza",
  giroconto: "Giroconto",
  f24: "F24",
  storno: "Storno o rimborso",
  spesa_bancaria: "Spesa bancaria",
  spesa_carta: "Spesa con carta",
  stipendi: "Stipendi",
  possibile_acconto: "Possibile acconto",
  ritenuta_bonifico: "Ritenuta sul bonifico",
  bollettino: "Bollettino, pagoPA o MAV",
  addebito_diretto: "Addebito diretto SEPA",
  gia_riconciliato: "Già collegato",
  gia_incassata: "Fattura già segnata pagata",
  gia_pagata: "Fattura del fornitore già pagata",
  finanziamento: "Rata di finanziamento",
  anticipo_fatture: "Anticipo su fatture",
  riba_distinta: "Distinta RiBa",
  sconosciuta: "Da capire",
};

const EVENTO_STORIA: Record<string, string> = {
  calcolo: "calcolata",
  scartato: "scartata",
  confermato_clic: "confermata a mano",
  confermato_auto: "confermata in automatico",
};

const testoConflitto = (c: string | { titolo?: string; motivi?: string[] }) =>
  typeof c === "string" ? c : [c.titolo, ...(c.motivi ?? [])].filter(Boolean).join(": ");

/** Il gestionale esterno non ha risposto: lo ritenta il giro della banca (tesoreria_riallineo_esterno). */
async function segnaDaRiallineare(company: string, m: BankMovement, esterne: { invoice_id: string }[]) {
  for (const e of esterne)
    await bankRpc("tesoreria_riallineo_segna", { p_company: company, p_invoice: e.invoice_id, p_tx: m.id, p_paid_date: m.booking_date, p_errore: "aggiornamento dall'interfaccia non riuscito" }).catch((): undefined => undefined);
}

/**
 * «Ricorda questo codice» (16/11/2026): dopo un incasso collegato a mano a una sola commessa, se la
 * causale ha un codice che la regola dei codici non ha usato, si propone di salvarlo sulla commessa.
 * La prossima volta il motore lo riconosce da solo.
 */
export function codiceDaProporre(m: Pick<BankMovement, "amount" | "description" | "reference">, c: CandidatoEsito): { orderId: string; codice: string } | null {
  if (!(Number(m.amount) > 0)) return null;
  if (c.motivi.some((x) => x.startsWith("Codice del committente"))) return null;
  const ordini = [...new Set(c.righe.flatMap((r) => (r.commesse ?? []).map((x) => x.order_id)))];
  if (ordini.length !== 1) return null;
  const codice = codiceDaRicordare([m.description, m.reference].filter(Boolean).join(" "));
  return codice ? { orderId: ordini[0], codice } : null;
}

async function proponiCodice(m: BankMovement, c: CandidatoEsito, t: ReturnType<typeof useT>) {
  const p = codiceDaProporre(m, c);
  if (!p) return;
  toast(t("Ricordare il codice «{codice}» su questa commessa?", { codice: p.codice }), {
    description: t("Il prossimo bonifico con questo codice si collegherà da solo alla commessa."),
    duration: 15000,
    action: {
      label: t("Ricorda"),
      onClick: () => {
        void bankRpc("commessa_ricorda_codice", { p_order: p.orderId, p_codice: p.codice })
          .then(() => toast.success(t("Codice «{codice}» salvato sulla commessa", { codice: p.codice })))
          .catch((e: unknown) => toast.error(t("Codice non salvato"), { description: e instanceof Error ? e.message : undefined }));
      },
    },
  });
}

/** Righe che riconcilia_movimento_su_documenti sa registrare (le rate dei clienti e i movimenti no). */
const RIGHE_CONFERMABILI: RigaEsito["tipo"][] = ["documento", "invoice", "scadenza", "rata_fornitore", "ricevuta", "prova_fattura", "prova_ricevuta"];

/** Si conferma da qui solo un'alternativa fatta di fatture e scadenze con quota positiva. */
export const confermabile = (c: CandidatoEsito) =>
  c.righe.length > 0 && c.righe.every((r) => RIGHE_CONFERMABILI.includes(r.tipo) && Number(r.quota) > 0);

export function useEsitoMovimento(company: string, tx: string) {
  return useQuery({
    queryKey: ["tesoreria-esito", company, tx],
    retry: false,
    queryFn: async (): Promise<EsitoMovimentoDati | null> => {
      // Esito e alternative calcolati adesso (senza scrivere): dopo un collegamento sono già giusti.
      // Da quello registrato dal cron si prendono solo lo scarto e lo storico.
      const [vivo, salvato] = await Promise.all([
        bankRpc<EsitoMovimentoDati | null>("tesoreria_classifica_movimento", { p_company: company, p_tx: tx }),
        bankRpc<EsitoMovimentoDati | null>("tesoreria_esito_movimento", { p_company: company, p_tx: tx }).catch((): null => null),
      ]);
      const valido = (x: unknown): x is EsitoMovimentoDati => !!x && typeof x === "object" && !Array.isArray(x) && typeof (x as EsitoMovimentoDati).esito === "string";
      if (!valido(vivo)) return valido(salvato) ? salvato : null;
      return { ...vivo, storia: valido(salvato) ? salvato.storia ?? [] : [], scartato_at: valido(salvato) ? salvato.scartato_at ?? null : null, scartato_motivo: valido(salvato) ? salvato.scartato_motivo ?? null : null };
    },
  });
}

/** Etichetta per la testata: niente per i movimenti già chiusi. */
export function BadgeEsito({ esito }: { esito: EsitoMovimentoDati | null | undefined }) {
  const t = useT();
  if (!esito || esito.natura === "gia_riconciliato" || esito.scartato_at) return null;
  const e = ETICHETTA_ESITO[esito.esito];
  if (!e) return null;
  return <Badge variant="outline" className={e.className} title={NATURA[esito.natura] ? t(NATURA[esito.natura]) : esito.natura}>{t(e.label)}</Badge>;
}

/**
 * Riga «Esito» di «A cosa è collegato»: natura, motivi, conflitti e cosa manca,
 * con «Scarta proposta» (motivo obbligatorio) e lo storico dei calcoli.
 */
export function RigaEsitoMovimento({ company, movement: m, esito, puoScrivere, onCambiato }: {
  company: string;
  movement: BankMovement;
  esito: EsitoMovimentoDati;
  puoScrivere: boolean;
  onCambiato: () => void;
}) {
  const t = useT();
  const [scarto, setScarto] = useState<string | null>(null);
  const [inCorso, setInCorso] = useState(false);
  const e = ETICHETTA_ESITO[esito.esito];
  const importi = (testo: string) => testo.replace(/(?<![\d.,])(\d+\.\d{2})\s*€/g, (_, n) => money(Number(n), "—", "EUR"));
  const conflitti = (esito.conflitti ?? []).map(testoConflitto).filter(Boolean);
  // Conflitto «pagante diverso»: si risolve registrando il rapporto, con la prova.
  const [rapporto, setRapporto] = useState<{ intestatario: string; pagante: string } | null>(null);
  const paganteDiverso = (testo: string) => {
    const x = /Il (?:pagante|beneficiario) «(.+?)» non è (?:l'intestatario|il fornitore) «(.+?)»/.exec(testo);
    return x ? { pagante: x[1], intestatario: x[2] } : null;
  };
  // «Unico e verificato» su una fattura o un giroconto: si conferma con un clic, a nome di chi clicca.
  // Il database ricontrolla tutto e rifiuta se l'esito non è più quello (messaggio mostrato così com'è).
  // Si confermano da qui gli incassi e i giroconti: un'uscita «certa» passa dalla conferma delle alternative.
  const confermaClic = puoScrivere && !esito.scartato_at && esito.esito === "automatico"
    && (esito.natura === "giroconto" || (esito.natura === "documento" && esito.verificato === true && Number(m.amount) > 0));
  async function confermaEsito() {
    if (inCorso) return;
    setInCorso(true);
    let salvato = false;
    try {
      const result = await bankRpc<{ esterne?: { invoice_id: string; provider: string; saldata: boolean; importo: number; numero: string; allinea?: boolean }[] }>(
        "tesoreria_conferma_esito", { p_company: company, p_tx: m.id },
      );
      salvato = true;
      // Fattura importata: il gestionale esterno si allinea dopo il salvataggio, mai prima.
      const falliti = await syncBankExternalPayments([{ id: m.id, booking_date: m.booking_date, result: result ?? {} }]);
      if (falliti.length) await segnaDaRiallineare(company, m, result?.esterne ?? []);
      toast.success(esito.natura === "giroconto" ? t("Giroconto confermato") : t("Collegamento confermato"));
      if (falliti.length) toast.warning(t("Pagamento salvato, aggiornamento esterno da riprovare: {falliti}", { falliti: falliti.join(", ") }));
      onCambiato();
    } catch (err) {
      if (salvato) toast.warning(t("Collegamento salvato, aggiornamento esterno da riprovare"));
      else toast.error(t("Non confermato"), { description: err instanceof Error ? err.message : undefined });
      onCambiato();
    } finally {
      setInCorso(false);
    }
  }
  const scartabile = puoScrivere && !esito.scartato_at && esito.natura !== "gia_riconciliato" && (esito.candidati?.length ?? 0) > 0;
  async function scarta() {
    const motivo = (scarto ?? "").trim();
    if (motivo.length < 3 || inCorso) return;
    setInCorso(true);
    try {
      await bankRpc("tesoreria_scarta_esito", { p_company: company, p_tx: m.id, p_motivo: motivo });
      toast.success(t("Proposta scartata"));
      setScarto(null);
      onCambiato();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Proposta non scartata"));
    } finally {
      setInCorso(false);
    }
  }
  return (
    <div className="w-full min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {e && <Badge variant="outline" className={e.className}>{t(e.label)}</Badge>}
        <span className="font-medium">{NATURA[esito.natura] ? t(NATURA[esito.natura]) : esito.natura}</span>
        {(esito.motivi ?? []).length > 0 && <span className="text-xs text-muted-foreground">· {importi(esito.motivi!.join(" · "))}</span>}
        {Number(esito.differenza) > 0 && <span className="text-xs text-orange-700">{t(esito.natura === "riba_distinta" ? "Residuo se confermi la proposta · {valore}" : "· differenza {valore}", { valore: String(money(Number(esito.differenza), "—", m.currency) ?? "") })}</span>}
      </div>
      {esito.nota && <p className="text-xs text-muted-foreground">{esito.nota}</p>}
      {conflitti.map((c, i) => {
        const pd = puoScrivere ? paganteDiverso(c) : null;
        return (
          <p key={i} className="flex flex-wrap items-start gap-1.5 text-xs text-red-700"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />{c}
            {pd && !rapporto && (
              <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setRapporto(pd)}>{t("Registra il rapporto")}</Button>
            )}
          </p>
        );
      })}
      {rapporto && (
        <FormPagante companyId={company} iniziale={{ ...rapporto, iban: Number(m.amount) > 0 ? (m.debtor_iban || m.counterparty_iban) : (m.creditor_iban || m.counterparty_iban) }}
          onFatto={() => { setRapporto(null); onCambiato(); }} onAnnulla={() => setRapporto(null)} />
      )}
      {(esito.mancanti ?? []).map((c, i) => (
        <p key={i} className="flex items-start gap-1.5 text-xs text-muted-foreground"><CircleHelp className="mt-0.5 h-3 w-3 shrink-0" />{importi(c)}</p>
      ))}
      {puoScrivere && !esito.scartato_at && mostraTributiF24(esito.natura, esito.esito, m) && <TributiF24 company={company} movement={m} onFatto={onCambiato} />}
      {esito.ripartizione_da_completare && <p className="text-xs text-orange-700">{t("La ripartizione automatica di questo movimento tra più commesse non è disponibile.")}</p>}
      {esito.scartato_at && (
        <p className="text-xs text-muted-foreground">{t("Proposta scartata il {scartato_at}{valore}", { scartato_at: formatDateIt(esito.scartato_at), valore: String(esito.scartato_motivo ? `: ` : "") })}</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {confermaClic && (
          <Button size="sm" className="h-7" disabled={inCorso} onClick={() => void confermaEsito()}>
            {inCorso && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}<CheckCircle2 className="mr-1 h-3.5 w-3.5" />{t("Conferma")}
          </Button>
        )}
        {scartabile && scarto === null && (
          <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setScarto("")}>{t("Scarta proposta")}</Button>
        )}
        {(esito.storia?.length ?? 0) > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground">{t("Storico ({n})", { n: esito.storia!.length })}</summary>
            <ul className="mt-1 space-y-0.5">
              {esito.storia!.map((h, i) => (
                <li key={i} className="text-muted-foreground">
                  {formatDateIt(h.il)} · {EVENTO_STORIA[h.evento] ? t(EVENTO_STORIA[h.evento]) : h.evento}
                  {h.esito ? ` · ${ETICHETTA_ESITO[h.esito as EsitoCodice] ? t(ETICHETTA_ESITO[h.esito as EsitoCodice].label) : h.esito}` : ""}
                  {h.natura ? ` · ${NATURA[h.natura] ? t(NATURA[h.natura]) : h.natura}` : ""}
                  {h.regola ? ` (${h.regola})` : ""}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      {scarto !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <Input value={scarto} onChange={(ev) => setScarto(ev.target.value)} placeholder={t("Perché la scarti? (resta nello storico)")} className="h-8 max-w-sm text-sm"
            aria-label={t("Motivo dello scarto")} autoFocus onKeyDown={(ev) => { if (ev.key === "Enter") void scarta(); }} />
          <Button size="sm" className="h-8" disabled={inCorso || scarto.trim().length < 3} onClick={() => void scarta()}>
            {inCorso && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{t("Scarta")}
          </Button>
          <Button size="sm" variant="ghost" className="h-8" onClick={() => setScarto(null)}>{t("Annulla")}</Button>
        </div>
      )}
    </div>
  );
}

/** Dentro «Fatture e pagamenti»: le alternative del motore, ognuna con i suoi motivi e le sue quote. */
export function AlternativeEsito({ company, movement: m, esito, puoAbbinare, onAbbinato }: {
  company: string;
  movement: BankMovement;
  esito: EsitoMovimentoDati;
  puoAbbinare: boolean;
  onAbbinato: () => void;
}) {
  const t = useT();
  const [inCorso, setInCorso] = useState<string | null>(null);
  const verifica = useVerificaBancaria(m);
  const candidati = esito.scartato_at || esito.natura === "gia_riconciliato" ? [] : esito.candidati ?? [];
  const controlli = useAvvisiAbbinamento(company, m, candidati.flatMap((c) => c.righe.map((r) => ({
    key: `${c.chiave}|${r.tipo}:${r.id}`, tipo: r.tipo, id: r.id, titolo: r.titolo, controparte: r.controparte ?? "", motivi: c.motivi,
  }))));
  if (!candidati.length) return null;
  async function conferma(c: CandidatoEsito) {
    if (inCorso) return;
    const serve = c.righe.some(r => !r.tipo.startsWith("prova_")) || c.forza === "debole" || effetti(m);
    const prova = serve ? await verifica.chiedi(c.righe.map(r => r.titolo + " · " + valuta(r.quota)).join(" + ")) : null;
    if (serve && !prova) return;
    setInCorso(c.chiave);
    let salvato = false;
    try {
      const righe = c.righe.map((r) => ({ tipo: r.tipo, id: r.id, importo: Math.round(Number(r.quota) * 100) / 100 }));
      const result = await bankRpc<{ esterne?: { invoice_id: string; provider: string; saldata: boolean; importo: number; numero: string }[] }>(
        prova ? "tes_conferma_verificata" : "tesoreria_conferma_alternativa", { ...prova, p_company: company, p_tx: m.id, p_rows: righe, p_note: null },
      );
      salvato = true;
      const falliti = await syncBankExternalPayments([{ id: m.id, booking_date: m.booking_date, result }]);
      if (falliti.length) await segnaDaRiallineare(company, m, result?.esterne ?? []);
      toast.success(c.righe.length === 1 ? t("Collegato a {titolo}", { titolo: String(c.righe[0].titolo ?? "") }) : t("Collegato a {n} documenti", { n: c.righe.length }));
      if (falliti.length) toast.warning(t("Pagamento salvato, aggiornamento esterno da riprovare: {falliti}", { falliti: falliti.join(", ") }));
      void proponiCodice(m, c, t);
    } catch (err) {
      if (salvato) toast.warning(t("Collegamento salvato, aggiornamento esterno da riprovare"));
      else toast.error(err instanceof Error ? err.message : t("Collegamento non riuscito"));
    } finally {
      setInCorso(null);
      if (salvato) onAbbinato();
    }
  }
  const valuta = (n: number) => money(n, "—", m.currency);
  return (
    <div className="w-full min-w-0 basis-full space-y-1">
      <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
        <Sparkles className="h-3 w-3 text-primary" />{candidati.length === 1 ? t("Proposta") : t("{n} alternative", { n: candidati.length })}
      </p>
      {verifica.dialogo}
      {candidati.some(c => c.forza === "debole") && <p className="rounded-md bg-muted p-2 text-sm">{effetti(m)
        ? t("Da identificare. Confronta gli effetti sulla distinta prima di scegliere la fattura.")
        : t("Da identificare. L’importo da solo non identifica il documento. La fattura resta aperta.")}</p>}
      <ul className="divide-y rounded-lg border bg-card">
        {candidati.map((c) => {
          const totale = c.righe.reduce((s, r) => s + Number(r.quota), 0);
          const controllare = c.forza === "debole" || effetti(m) || c.righe.some(r => !r.tipo.startsWith("prova_"));
          const ok = puoAbbinare && esito.esito !== "conflitto" && !c.conflitti?.length && confermabile(c) && totale <= m.links.remaining + 0.004;
          return (
            <li key={c.chiave} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-1.5">
              <div className="min-w-0 flex-1 max-sm:order-first max-sm:basis-full">
                <p className="truncate font-medium" title={c.righe.map((r) => r.titolo).join(" · ")}>
                  {c.righe.map((r) => r.titolo).join(" + ")}
                  {c.righe[0]?.controparte && <span className="font-normal text-muted-foreground"> · {c.righe[0].controparte}</span>}
                </p>
                <p className="truncate text-xs text-muted-foreground" title={c.motivi.join(" · ")}>{c.motivi.join(" · ")}</p>
                {(c.conflitti ?? []).length > 0 && <p className="truncate text-xs text-red-700">{c.conflitti!.join(" · ")}</p>}
              </div>
              <Badge variant="outline" className={c.forza === "forte" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : c.forza === "media" ? "border-orange-200 bg-orange-50 text-orange-700" : "text-muted-foreground"}
                title={t("Quanto è sicura l'alternativa")}>
                {c.forza === "forte" ? <CheckCircle2 className="mr-1 h-3 w-3" /> : null}{c.forza}
              </Badge>
              <span className="shrink-0 tabular-nums">{valuta(totale)}</span>
              {ok ? (
                <Button size="sm" className="h-7" variant={c.forza === "forte" ? "default" : "outline"} disabled={!!inCorso} onClick={() => void conferma(c)}
                  aria-label={t(controllare ? "Verifica {titoli}" : "Conferma {titoli}", { titoli: c.righe.map((r) => r.titolo).join(" + ") })}>
                  {inCorso === c.chiave && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{t(controllare ? "Verifica" : "Conferma")}
                </Button>
              ) : (
                <span className="shrink-0 text-xs text-muted-foreground" title={t("Questa alternativa si collega da «Collega»")}>{t("a mano")}</span>
              )}
              {ok && <ElencoAvvisi avvisi={controlli.avvisi.filter((a) => a.key.startsWith(`${c.chiave}|`))} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
