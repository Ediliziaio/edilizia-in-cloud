import { useVerificaBancaria } from "./VerificaBancaria";
import { useCandidatiBanca } from "./useCandidatiBanca";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Package, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { bankRpc, bankCausale, type BankMovement } from "@/lib/finance/bankWorkspace";
import { syncBankExternalPayments } from "@/lib/finance/bankExternalPayments";
import { formatTreasuryCurrency as money } from "@/lib/treasury";
import {
  cifreRiferimento, linkCommessa, linkFattura, linkFornitore, linkOda, paroleNome, punteggioCandidato, riferimentoOda, stessaControparte,
} from "@/lib/finance/collegamentiFinanza";
import { ElencoAvvisi, useAvvisiAbbinamento } from "./AvvisiAbbinamento";
import { dateItaliane, type CandidatoRipartizione } from "./RipartizioneMovimento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Fornitore { id: string; name: string }
interface Oda { id: string; oda_number: string | null; status: string | null; order_id: string | null; supplier_id: string | null }

const controparteDi = (m: BankMovement) => (m.transaction_type === "credit" ? m.debtor_name : m.creditor_name) || null;

/**
 * Quel che serve a chi riconcilia, prima di cercare a mano: chi è la
 * controparte (con la sua scheda), l'ordine d'acquisto citato nella causale,
 * i documenti aperti di quella controparte e i migliori abbinamenti col loro
 * punteggio. Il popup li mostra dentro «A cosa è collegato», nella riga giusta.
 */
export function useSuggerimentiMovimento(company: string, m: BankMovement, puoAbbinare: boolean, onAbbinato: () => void) {
  const t = useT();
  const controparte = controparteDi(m);
  const causale = bankCausale(m);
  const rifOda = riferimentoOda(causale);
  const uscita = m.transaction_type === "debit";
  const [inCorso, setInCorso] = useState<string | null>(null);

  const candidati = useCandidatiBanca(company, m.id, false, "", puoAbbinare);

  // Fornitore riconosciuto dal nome della controparte (solo uscite: i clienti stanno nelle fatture).
  const parola = paroleNome(controparte).sort((a, b) => b.length - a.length)[0];
  const fornitore = useQuery({
    queryKey: ["movimento-fornitore", company, controparte],
    enabled: uscita && !!parola,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("suppliers").select("id, name").eq("company_id", company).ilike("name", `%${parola}%`).limit(20);
      if (error) throw error;
      return ((data ?? []) as Fornitore[]).find((f) => stessaControparte(f.name, controparte)) ?? null;
    },
  });

  const oda = useQuery({
    queryKey: ["movimento-oda", company, rifOda],
    enabled: !!rifOda,
    retry: false,
    queryFn: async () => {
      const cifre = cifreRiferimento(rifOda!);
      const coda = cifre.slice(-2);
      const { data, error } = await supabase.from("purchase_orders").select("id, oda_number, status, order_id, supplier_id")
        .eq("company_id", company).ilike("oda_number", `%${coda}%`).limit(200);
      if (error) throw error;
      return ((data ?? []) as Oda[]).find((o) => {
        const c = cifreRiferimento(o.oda_number ?? "");
        return c === cifre || (c.length >= 3 && (c.endsWith(cifre) || cifre.endsWith(c)));
      }) ?? null;
    },
  });

  const valutati = (candidati.data ?? [])
    .map((c) => ({ c, ...punteggioCandidato({ importo: m.links.remaining, controparte, causale }, c) }))
    .sort((a, b) => b.punteggio - a.punteggio);
  const paghe = valutati.filter(v => v.motivi.includes("Stesso periodo di paga"));
  const pagaUnivoca = paghe.length === 1 && uscita && m.currency === "EUR" &&
    Math.round(m.links.remaining * 100) === Math.round(Math.abs(m.amount) * 100) &&
    !candidati.hasNextPage && !candidati.isFetching && !candidati.isError;
  const migliori = valutati.filter(v => v.punteggio >= 30 && (pagaUnivoca || !paghe.includes(v))).slice(0, 4);
  const dellaControparte = controparte ? valutati.filter((v) => v.motivi.includes("Stessa controparte")) : [];
  const apertiControparte = Math.round(dellaControparte.reduce((s, v) => s + Number(v.c.residuo), 0) * 100) / 100;

  const controlli = useAvvisiAbbinamento(company, m, migliori.map((v) => ({ ...v.c, motivi: v.motivi })));

  const verifica = useVerificaBancaria(m);
  async function abbina(c: CandidatoRipartizione) {
    if (!puoAbbinare || inCorso || !migliori.some(v => v.c.key === c.key)) return;
    const prova = await verifica.chiedi(c.titolo + " · " + money(Math.min(Number(c.residuo), m.links.remaining)));
    if (!prova) return;
    setInCorso(c.key);
    let salvato = false;
    try {
      const importo = Math.min(Number(c.residuo), m.links.remaining);
      const result = await bankRpc<{ esterne?: { invoice_id: string; provider: string; saldata: boolean; importo: number; numero: string }[] }>(
        "tes_conferma_verificata",
        { ...prova, p_company: company, p_tx: m.id, p_rows: [{ tipo: c.tipo, id: c.id, importo }], p_note: null },
      );
      salvato = true;
      const falliti = await syncBankExternalPayments([{ id: m.id, booking_date: m.booking_date, result }]);
      toast.success(t("Abbinato a {titolo}", { titolo: String(c.titolo ?? "") }));
      if (falliti.length) toast.warning(t("Pagamento salvato, aggiornamento esterno da riprovare: {falliti}", { falliti: falliti.join(", ") }));
    } catch (e) {
      // Salvato ma non allineato fuori: lo si dice, e l'elenco si aggiorna lo stesso.
      if (salvato) toast.warning(t("Abbinamento salvato, aggiornamento esterno da riprovare"));
      else toast.error(e instanceof Error ? e.message : t("Abbinamento non riuscito"));
    } finally {
      setInCorso(null);
      if (salvato) onAbbinato();
    }
  }

  return { dialogo: verifica.dialogo, causale, movementId:m.id, controparte, uscita, rifOda, fornitore, oda, candidati, migliori, dellaControparte, apertiControparte, abbina, inCorso, puoAbbinare, controlli };
}
export type SuggerimentiMovimento = ReturnType<typeof useSuggerimentiMovimento>;

/** Riga «Controparte»: il nome, la scheda del fornitore, l'ODA citato e quanto ha di aperto. */
export function ControparteRiconosciuta({ s, onCollegaOda, odaCollegate = [] }: { s: SuggerimentiMovimento; onCollegaOda?: (odaId: string) => void; odaCollegate?: string[] }) {
  const t = useT();
  const { controparte, uscita, fornitore, oda, rifOda, candidati, dellaControparte, apertiControparte, puoAbbinare } = s;
  return (
    <>
      {fornitore.data
        ? <Link to={linkFornitore(fornitore.data.id)} className="font-medium text-primary hover:underline" title={t("Apri la scheda del fornitore")}>{fornitore.data.name}</Link>
        : controparte ? <span className="font-medium">{controparte}</span> : <span className="text-muted-foreground">{t("Nome non indicato dalla banca. Il nome di un documento collegato va verificato con la causale o la distinta.")}</span>}
      {uscita && controparte && fornitore.isSuccess && !fornitore.data && <span className="text-xs text-muted-foreground">{t("non è tra i fornitori")}</span>}
      {!uscita && controparte && (
        <Link to={`/azienda/documenti?cerca=${encodeURIComponent(controparte)}`} className="text-xs text-primary hover:underline">{t("Sue fatture")}</Link>
      )}
      {puoAbbinare && controparte && candidati.isSuccess && dellaControparte.length > 0 && (
        <span className="text-xs text-muted-foreground">{uscita ? t(dellaControparte.length === 1 ? "{n} scadenza aperta" : "{n} scadenze aperte", { n: dellaControparte.length }) : t(dellaControparte.length === 1 ? "{n} fattura aperta" : "{n} fatture aperte", { n: dellaControparte.length })} · {money(apertiControparte)}</span>
      )}
      {rifOda && (
        <span className="inline-flex max-w-full flex-wrap items-center gap-x-1 rounded-full border px-2 py-0.5 text-xs">
          <Package className="h-3 w-3 shrink-0 text-muted-foreground" />
          {oda.data
            ? <>
                <Link to={linkOda(oda.data.id)} className="font-medium text-primary hover:underline">{/^oda/i.test(oda.data.oda_number ?? "") ? oda.data.oda_number : `ODA ${oda.data.oda_number}`}</Link>
                {oda.data.status && <span className="text-muted-foreground">· {oda.data.status}</span>}
                {oda.data.order_id && <Link to={linkCommessa(oda.data.order_id)} className="text-primary hover:underline">{t("· commessa")}</Link>}
                {onCollegaOda && !odaCollegate.includes(oda.data.id) && (
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => onCollegaOda(oda.data!.id)}>{t("· collega")}</button>
                )}
                {odaCollegate.includes(oda.data.id) && <span className="text-emerald-700">{t("· collegato")}</span>}
              </>
            : <span>{t("ODA {rifOda} nella causale", { rifOda })}{oda.isSuccess && <span className="text-muted-foreground"> {t("· non trovato")}</span>}</span>}
        </span>
      )}
    </>
  );
}

/** Dentro la riga «Fatture e pagamenti»: i documenti aperti che somigliano di più, abbinabili con un clic. */
export function SuggerimentiAbbinamento({ s, resto }: { s: SuggerimentiMovimento; resto: number }) {
  const t = useT();
  const { candidati, migliori, abbina, inCorso, controlli } = s;
  const [review,setReview]=useState<string|null>(null);
  if (!s.puoAbbinare || candidati.isError) return null;
  if (candidati.isPending) return <p role="status" className="basis-full text-xs text-muted-foreground">{t("Cerco i documenti aperti…")}</p>;
  if (/\b(?:storn[oi]|nota (?:di )?credito|rimborso|riaccredito)\b/i.test(s.causale??""))
    return <p role="status" className="rounded-md bg-orange-50 p-2 text-sm text-orange-950">{t("Possibile storno o rimborso. Verifica la fattura originaria, le note di credito e il residuo prima di registrare pagamenti.")}</p>;
  if (!migliori.length) return null;
  const linkCandidato = (c: CandidatoRipartizione) =>
    c.tipo === "documento" ? linkFattura(c.id, true) : c.tipo === "invoice" ? linkFattura(c.id, false) : null;
  return (
    <div className="w-full min-w-0 basis-full space-y-1">
      {s.dialogo}
      <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground"><Sparkles className="h-3 w-3 text-primary" />{t("Suggeriti")}</p>
      {/\b(?:ri[. ]?ba|distinta|effetti)\b/i.test(s.causale??"") && <p className="text-xs">{t("Possibile Ri.Ba. cumulativa. Confronta la distinta con le singole scadenze e verifica il totale prima di abbinare.")}</p>}
      <ul className="divide-y rounded-lg border bg-card">
        {migliori.map(({ c, punteggio, motivi }) => {
          const link = linkCandidato(c);
          const importo = Math.min(Number(c.residuo), resto);
          const token = JSON.stringify([s.movementId,c.key,importo,resto,c.residuo,punteggio]);
          const avvisi = controlli.avvisi.filter((a) => a.key === c.key);
          const uncertain = avvisi.length > 0 || controlli.inLettura || controlli.dateNonLette || candidati.hasNextPage || !motivi.includes("Stessa controparte") || punteggio < 70 || importo < resto || importo < Number(c.residuo) ||
            migliori.some(other => other.c.key!==c.key && other.punteggio>=punteggio-5);
          const reviewing = review===token;
          return (
            <li key={c.key} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-1.5">
              <div className="min-w-0 flex-1 max-sm:order-first max-sm:basis-full">
                <p className="truncate font-medium" title={c.titolo}>
                  {link ? <Link to={link} className="hover:underline">{c.titolo}</Link> : c.titolo}
                  {c.sottotitolo && <span className="font-normal text-muted-foreground"> · {dateItaliane(c.sottotitolo)}</span>}
                </p>
                <p className="text-xs text-muted-foreground">{motivi.join(" · ")}</p>
              </div>
              <Badge variant="outline" className={punteggio >= 70 ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-orange-200 bg-orange-50 text-orange-700"} title={t("Quanto il documento somiglia al movimento")}>{punteggio}/100</Badge>
              <span className="shrink-0 tabular-nums">{money(Number(c.residuo))}</span>
              {reviewing && <span role="status" className="basis-full rounded-md bg-muted p-2 text-xs">Da abbinare {money(importo)} · Residuo movimento {money(resto-importo)} · Residuo documento {money(Number(c.residuo)-importo)}</span>}
              {reviewing && <ElencoAvvisi avvisi={avvisi} dateNonLette={controlli.dateNonLette} />}
              {reviewing && <Button size="sm" variant="ghost" onClick={()=>setReview(null)}>{t("Annulla")}</Button>}
              <Button size="sm" className="h-7" variant={punteggio >= 70 ? "default" : "outline"} disabled={!!inCorso || !(importo>0)} onClick={() => {
                  if (uncertain && !reviewing) return setReview(token);
                  setReview(null);
                  void abbina(c);
                }}
                aria-label={reviewing ? t("Conferma") : t("Abbina {titolo} per {importo}", { titolo: String(c.titolo ?? ""), importo: String(money(importo) ?? "") })}>
                {inCorso === c.key && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{reviewing ? t("Conferma") : t("Abbina")}{importo < Number(c.residuo) ? ` ${money(importo)}` : ""}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
