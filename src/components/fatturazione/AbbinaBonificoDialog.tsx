import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Landmark, Loader2, Search } from "lucide-react";
import { DialogBody as CorpoDialogOperativo, Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentOperativo as DialogContent } from "@/components/orders/generali/design/ContestoOperativo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { nomeCliente } from "@/lib/fatturazione/clienteSnapshot";
import { residuoDaIncassare } from "@/lib/fatturazione/incassi";
import {
  incassiSenzaBonifico,
  ordinaMovimentiPerFattura,
  type FatturaPerAbbinamento,
  type IncassoFattura,
  type MovimentoBanca,
  type Proposta,
} from "@/lib/fatturazione/abbinaBanca";
import { useAbbinaBonifico, useMovimentiBancaPerFattura } from "@/hooks/useIncassiFattura";
import type { DocumentoFiscale } from "@/types/fatturazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { leggiCentesimiIncasso, leggiDisponibilitaQuoteIncasso, verificaQuoteIncasso, type DisponibilitaQuoteIncasso } from "@/lib/fatturazione/quoteIncasso";
import { RipartisciIncasso } from "@/components/fatturazione/RipartisciIncasso";

// «Abbina al movimento della banca» dalla fattura (30/10/2026): gli accrediti
// non ancora abbinati della banca collegata, prima i più probabili. Se il
// bonifico è un pagamento già registrato a mano, si abbina a quell'incasso e
// non se ne crea un secondo.

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: DocumentoFiscale;
  incassi: IncassoFattura[];
}

/** La fattura nativa: accrediti da movimenti_banca_per_fattura, abbinamento con riconcilia_bonifico_fattura. */
export function AbbinaBonificoDialog({ open, onOpenChange, doc, incassi }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent struttura="contenuta" ampiezza="modulo" className="sm:max-w-xl">
        {open && <SceltaNativa doc={doc} incassi={incassi} onOpenChange={onOpenChange} />}
      </DialogContent>
    </Dialog>
  );
}

function SceltaNativa({ doc, incassi, onOpenChange }: Omit<Props, "open">) {
  const banca = useMovimentiBancaPerFattura(doc.id, true);
  const abbina = useAbbinaBonifico();
  const companyId = useEffectiveCompanyId();
  const disponibilita = useQuery({
    queryKey: ["quote-incasso-disponibili", companyId, doc.id],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("quote_incasso_commesse_disponibili" as never, { p_company: companyId, p_doc: doc.id } as never);
      if (error) throw error;
      return leggiDisponibilitaQuoteIncasso(data);
    },
  });
  return (
    <SceltaBonifico
      fattura={{
        numero: doc.numero,
        numero_progressivo: doc.numero_progressivo,
        anno: doc.anno,
        cliente: nomeCliente(doc.cliente_snapshot),
        residuo: residuoDaIncassare(doc),
        data_emissione: doc.data_emissione,
      }}
      incassi={incassi}
      banca={banca}
      disponibilitaQuote={disponibilita.data ?? null}
      inCorso={abbina.isPending}
      onAbbina={(scelta) => {
        abbina.mutate(
          { transactionId: scelta.transactionId, documentoId: doc.id, movimentoId: scelta.incassoId, punteggio: scelta.punteggio, parlante: scelta.parlante, quote: scelta.quote, importo: scelta.importo, ritenuta: scelta.ritenuta, commissioni: scelta.commissioni, confermato: scelta.confermato },
          { onSuccess: () => onOpenChange(false) },
        );
      }}
      onChiudi={() => onOpenChange(false)}
    />
  );
}

/** "nuovo" = registra un incasso dal bonifico; altrimenti l'id dell'incasso già registrato. */
type Destinazione = "nuovo" | string;

export interface SceltaBonificoProps {
  fattura: FatturaPerAbbinamento;
  incassi: IncassoFattura[];
  /** Gli accrediti liberi: lo stato di una query (nativa o, domani, della fattura importata). */
  banca: {
    isLoading: boolean;
    isError: boolean;
    error: unknown;
    data?: { bancaCollegata: boolean; movimenti: MovimentoBanca[] };
  };
  inCorso: boolean;
  /** incassoId null = pagamento nuovo dal bonifico; altrimenti il legame con quell'incasso. */
  onAbbina: (scelta: { transactionId: string; incassoId: string | null; punteggio: number; parlante?: boolean; quote?: { ordine_id: string; centesimi: number }[]; importo?: number; ritenuta?: number; commissioni?: number; confermato?: boolean }) => void;
  disponibilitaQuote?: DisponibilitaQuoteIncasso | null;
  onChiudi: () => void;
}

/**
 * Il contenuto del dialogo, senza dati propri: lo stesso aspetto per la
 * fattura nativa e per quella importata da un gestionale, che gli passa i
 * suoi accrediti e la sua azione di abbinamento. Va dentro un DialogContent.
 */
export function SceltaBonifico({ fattura, incassi, banca, inCorso, onAbbina, onChiudi, disponibilitaQuote }: SceltaBonificoProps) {
  const t = useT();
  const [cerca, setCerca] = useState("");
  const [scelto, setScelto] = useState<Proposta | null>(null);
  const [destinazione, setDestinazione] = useState<Destinazione>("nuovo");
  const [importiQuote, setImportiQuote] = useState<Record<string, string>>({});
  const [ritenutaTesto, setRitenutaTesto] = useState("");
  const [commissioniTesto, setCommissioniTesto] = useState("");
  const [lordoTesto, setLordoTesto] = useState("");
  const [parlanteScelto, setParlanteScelto] = useState(false);
  const [confermato, setConfermato] = useState(false);

  const residuo = fattura.residuo;
  const liberi = useMemo(() => incassiSenzaBonifico(incassi), [incassi]);
  const proposte = useMemo(
    () => ordinaMovimentiPerFattura(banca.data?.movimenti ?? [], fattura, incassi),
    [banca.data, fattura, incassi],
  );
  const filtrate = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    if (!q) return proposte.slice(0, 50);
    return proposte
      .filter(({ movimento: m }) =>
        `${m.descrizione ?? ""} ${m.controparte ?? ""} ${m.riferimento ?? ""} ${m.importo.toFixed(2).replace(".", ",")}`
          .toLowerCase()
          .includes(q),
      )
      .slice(0, 50);
  }, [proposte, cerca]);

  const scegli = (p: Proposta) => {
    setScelto(p);
    setImportiQuote({});
    setRitenutaTesto(""); setCommissioniTesto(""); setLordoTesto(""); setParlanteScelto(!!p.parlante); setConfermato(false);
    // Già pagata per intero: il bonifico può solo essere la prova di un incasso esistente.
    if (p.incassoUguale) setDestinazione(p.incassoUguale.id);
    else if (residuo <= 0 && liberi[0]) setDestinazione(liberi[0].id);
    else setDestinazione("nuovo");
  };

  const lordoCentesimi = leggiCentesimiIncasso(lordoTesto);
  const richiedeContabile = !!scelto && parlanteScelto && !!disponibilitaQuote?.richiedeQuote;
  const importo = scelto ? (richiedeContabile ? (lordoCentesimi ?? 0) / 100 : disponibilitaQuote?.richiedeQuote ? Math.min(scelto.movimento.importo, Math.max(residuo, 0)) : scelto.parlante?.lordo ?? Math.min(scelto.movimento.importo, Math.max(residuo, 0))) : 0;
  const scelte = disponibilitaQuote?.richiedeQuote && !disponibilitaQuote.daVerificare
    ? verificaQuoteIncasso(disponibilitaQuote.commesse, importiQuote, Math.round(importo * 100)) : null;
  const ritenuta = leggiCentesimiIncasso(ritenutaTesto);
  const commissioni = leggiCentesimiIncasso(commissioniTesto);
  const contabilePronta = !richiedeContabile || (!!confermato && lordoCentesimi !== null && lordoCentesimi > 0 && lordoCentesimi <= Math.round(residuo * 100) && ritenuta !== null && ritenuta > 0 && commissioni !== null && Math.round((scelto?.movimento.importo ?? 0) * 100) + ritenuta + commissioni === lordoCentesimi);
  const quotePronte = contabilePronta && (disponibilitaQuote === undefined || (!!disponibilitaQuote && (!disponibilitaQuote.richiedeQuote || (!disponibilitaQuote.daVerificare && !!scelte?.valido))));
  const conferma = () => {
    if (!scelto || inCorso || (destinazione === "nuovo" && !quotePronte)) return;
    onAbbina({
      transactionId: scelto.movimento.id,
      incassoId: destinazione === "nuovo" ? null : destinazione,
      punteggio: scelto.punteggio,
      parlante: destinazione === "nuovo" && (disponibilitaQuote?.richiedeQuote ? parlanteScelto : !!scelto.parlante),
      ...(destinazione === "nuovo" && scelte ? { quote: scelte.quote, importo } : {}),
      ...(destinazione === "nuovo" && richiedeContabile && ritenuta !== null && commissioni !== null ? { ritenuta: ritenuta / 100, commissioni: commissioni / 100, confermato } : {}),
    });
  };

  const nuovoPossibile = residuo > 0;
  const confermabile = scelto && (destinazione !== "nuovo" || (nuovoPossibile && quotePronte));

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("Abbina al movimento della banca")}</DialogTitle>
        <DialogDescription className="max-sm:sr-only">
          {residuo > 0
            ? t("Fattura n. {numero} · da incassare {residuo}. Scegli l'accredito che la paga.", { numero: fattura.numero ?? "", residuo: formatCurrency(residuo) })
            : t("Fattura n. {numero} · già incassata. Scegli l'accredito che la paga.", { numero: fattura.numero ?? "" })}
        </DialogDescription>
      </DialogHeader>
      <CorpoDialogOperativo>

      {banca.isLoading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : banca.isError ? (
        <p className="text-sm text-destructive">{banca.error instanceof Error ? banca.error.message : t("Movimenti della banca non disponibili")}</p>
      ) : !banca.data?.bancaCollegata ? (
        <div className="rounded-lg border border-dashed p-4 text-sm">
          <p className="font-medium">{t("Nessuna banca collegata")}</p>
          <p className="mt-1 text-muted-foreground">
            {t("Collega il conto in Tesoreria: i bonifici in entrata arrivano da soli e si abbinano alle fatture.")}
          </p>
          <Button asChild size="sm" variant="outline" className="mt-3">
            <Link to="/azienda/tesoreria" onClick={onChiudi}>
              <Landmark className="mr-1.5 h-4 w-4" /> {t("Vai a Tesoreria")}
            </Link>
          </Button>
        </div>
      ) : proposte.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {t("Nessun accredito da abbinare dopo la data della fattura.")}
        </p>
      ) : (
        <div className="space-y-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={cerca}
              onChange={(e) => setCerca(e.target.value)}
              placeholder={t("Cerca per causale, ordinante o importo")}
              className="pl-8"
              aria-label={t("Cerca movimento")}
            />
          </div>
          <ul className="max-h-72 space-y-1 overflow-y-auto pr-1" aria-label={t("Movimenti della banca")}>
            {filtrate.map((p) => {
              const m = p.movimento;
              const attivo = scelto?.movimento.id === m.id;
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => scegli(p)}
                    aria-pressed={attivo}
                    className={cn(
                      "w-full rounded-md border p-2.5 text-left text-sm transition-colors hover:bg-muted/60",
                      attivo && "border-primary bg-primary/5",
                    )}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold tabular-nums">{formatCurrency(m.importo)}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {m.data ? formatDateShort(m.data) : ""}
                        {m.conto ? ` · ${m.conto}` : ""}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-xs text-muted-foreground">
                      {[m.controparte, m.descrizione].filter(Boolean).join(" — ") || t("Senza causale")}
                    </p>
                    {p.motivi.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {p.motivi.map((motivo) => (
                          <Badge key={motivo} variant="secondary" className="text-[10px] font-normal">
                            {motivo}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {scelto && liberi.length > 0 && (
        <RadioGroup
          value={destinazione}
          onValueChange={setDestinazione}
          className="gap-2 rounded-lg bg-muted/50 p-3"
          aria-label={t("Cosa è questo bonifico")}
        >
          {liberi.map((i) => (
            <div key={i.id} className="flex items-start gap-2">
              <RadioGroupItem value={i.id} id={`dest-${i.id}`} className="mt-0.5" />
              <Label htmlFor={`dest-${i.id}`} className="text-xs font-normal leading-snug">{t("È l'incasso già registrato il {data_movimento} ({importo}): lo abbino, senza contarlo due volte", { data_movimento: formatDateShort(i.data_movimento), importo: formatCurrency(i.importo) })}</Label>
            </div>
          ))}
          <div className="flex items-start gap-2">
            <RadioGroupItem value="nuovo" id="dest-nuovo" disabled={!nuovoPossibile} className="mt-0.5" />
            <Label htmlFor="dest-nuovo" className={cn("text-xs font-normal leading-snug", !nuovoPossibile && "opacity-50")}>{t("È un pagamento nuovo: registra l'incasso di {valore}", { valore: formatCurrency(Math.min(scelto.movimento.importo, Math.max(residuo, 0))) })}</Label>
          </div>
        </RadioGroup>
      )}

      {scelto?.parlante && destinazione === "nuovo" && !disponibilitaQuote?.richiedeQuote && (
        <p className="rounded-lg bg-sky-50 p-3 text-xs leading-snug text-sky-900">
          {scelto.parlante.commissioni > 0
            ? t("Bonifico parlante: la fattura si salda per {lordo}. La banca ha trattenuto la ritenuta del {aliquota}% ({ritenuta}), che diventa un credito d'imposta registrato, e {commissioni} di commissioni. In prima nota entra l'accredito vero, {accredito}.", { lordo: formatCurrency(scelto.parlante.lordo), aliquota: scelto.parlante.aliquota, ritenuta: formatCurrency(scelto.parlante.ritenuta), commissioni: formatCurrency(scelto.parlante.commissioni), accredito: formatCurrency(scelto.movimento.importo) })
            : t("Bonifico parlante: la fattura si salda per {lordo}. La banca ha trattenuto la ritenuta del {aliquota}% ({ritenuta}), che diventa un credito d'imposta registrato. In prima nota entra l'accredito vero, {accredito}.", { lordo: formatCurrency(scelto.parlante.lordo), aliquota: scelto.parlante.aliquota, ritenuta: formatCurrency(scelto.parlante.ritenuta), accredito: formatCurrency(scelto.movimento.importo) })}
        </p>
      )}

      {scelto && destinazione === "nuovo" && disponibilitaQuote?.richiedeQuote && !disponibilitaQuote.daVerificare && <div className="flex items-start gap-2">
        <Checkbox id="parlante-scelta" checked={parlanteScelto} onCheckedChange={(checked) => { setParlanteScelto(checked === true); setConfermato(false); setImportiQuote({}); }} />
        <Label htmlFor="parlante-scelta">{t("Questo è un bonifico parlante.")}</Label>
      </div>}
      {scelto && destinazione === "nuovo" && richiedeContabile && <div className="space-y-2">
        <Label htmlFor="parlante-lordo">{t("Lordo €")}</Label>
        <Input id="parlante-lordo" inputMode="decimal" value={lordoTesto} onChange={(e) => { setLordoTesto(e.target.value); setConfermato(false); }} />
      </div>}
      {scelto && destinazione === "nuovo" && disponibilitaQuote?.richiedeQuote && !disponibilitaQuote.daVerificare && (
        <RipartisciIncasso commesse={disponibilitaQuote.commesse} importi={importiQuote} totaleCentesimi={Math.round(importo * 100)} onChange={setImportiQuote} />
      )}
      {scelto && destinazione === "nuovo" && richiedeContabile && <div className="space-y-2 rounded-lg border p-3">
        <Label htmlFor="parlante-ritenuta">{t("Ritenuta d’acconto bancaria")}</Label>
        <Input id="parlante-ritenuta" inputMode="decimal" value={ritenutaTesto} onChange={(e) => { setRitenutaTesto(e.target.value); setConfermato(false); }} />
        <Label htmlFor="parlante-commissioni">{t("Commissioni bancarie")}</Label>
        <Input id="parlante-commissioni" inputMode="decimal" value={commissioniTesto} onChange={(e) => { setCommissioniTesto(e.target.value); setConfermato(false); }} />
        <div className="flex items-start gap-2"><Checkbox id="parlante-conferma" checked={confermato} onCheckedChange={(checked) => setConfermato(checked === true)} />
          <Label htmlFor="parlante-conferma">{t("Confermo la ritenuta e le commissioni indicate nella contabile bancaria.")}</Label></div>
      </div>}
      {scelto && destinazione === "nuovo" && (disponibilitaQuote === null || (disponibilitaQuote?.richiedeQuote && disponibilitaQuote.daVerificare)) && (
        <p role="alert" className="text-xs text-destructive">{t("Ripartizione dell'incasso non disponibile.")}</p>
      )}

      {scelto && liberi.length === 0 && nuovoPossibile && scelto.movimento.importo > residuo + 0.01 && (
        <p className="text-xs text-muted-foreground">{t("L'accredito è più alto del residuo: si registra l'incasso di {residuo}.", { residuo: formatCurrency(residuo) })}</p>
      )}

      </CorpoDialogOperativo>
      <DialogFooter>
        <Button variant="outline" onClick={onChiudi} disabled={inCorso} className="max-sm:hidden">
          {t("Annulla")}
        </Button>
        <Button onClick={conferma} disabled={!confermabile || inCorso}>
          {inCorso && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
          {t("Abbina")}
        </Button>
      </DialogFooter>
    </>
  );
}
