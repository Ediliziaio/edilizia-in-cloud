/**
 * Il certificato di pagamento di un SAL: si legge sulla scheda, lo cambia chi modifica la commessa.
 *
 * Dal 22/12/2026 la scheda mostra il conto del PERIODO, dalla quota nuova scritta sopra al netto da pagare: prima
 * metteva in fila lavori, ritenuta e acconti a tutto oggi, e il netto non tornava. «Modifica certificato» sta nel
 * menu del verbale: si usa di rado, e sulla scheda occupava una riga intera.
 */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import {
  certificatoProposto,
  conRitenutaRifatta,
  leggiImportoItaliano as valore,
  nettoCertificato,
  RITENUTA_MASSIMA,
  type OpzioniCertificato,
  type SalCertificato,
} from "@/lib/orders/salCertificato";
import { campoSal } from "@/lib/orders/salDraft";
import { detrazioniDelPeriodo } from "@/lib/orders/salNuovoVerbale";
import { rataDaSal } from "@/lib/orders/salRate";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const CAMPI = [
  ["lavori_contrattuali", "Lavori contrattuali eseguiti"],
  ["varianti", "Varianti ed extra eseguiti"],
  ["ritenuta_pct", "Ritenuta di garanzia %"],
  ["ritenuta", "Ritenuta (totale a oggi)"],
  ["recupero_anticipazione", "Recupero anticipazione (totale a oggi)"],
  ["altre_detrazioni", "Altre detrazioni (totale a oggi)"],
  ["acconti_precedenti", "Acconti precedenti"],
  ["rinviato", "Rinviato al prossimo certificato (arrotondamento)"],
] as const;
type Campo = (typeof CAMPI)[number][0];
type Bozza = Record<Campo, string> & { nota: string };

/** Sulla scheda il periodo è già detto dalla riga: qui bastano le parole corte. */
const ETICHETTA_BREVE: Record<string, string> = {
  "Ritenuta {pct}% del periodo": "Ritenuta {n}%",
  "Recupero anticipo del periodo": "Recupero anticipazione",
  "Altre detrazioni del periodo": "Altre detrazioni",
  "Rinviato al prossimo SAL": "Rinviato al prossimo",
};

const inBozza = (c: SalCertificato): Bozza => ({
  ...(Object.fromEntries(CAMPI.map(([k]) => [k, campoSal(Number(c[k] ?? 0))])) as Record<Campo, string>),
  nota: c.altre_detrazioni_nota ?? "",
});

interface Props {
  salId: string;
  orderId: string;
  companyId: string;
  numero: number;
  cumulativo: number;
  certificato: SalCertificato | null;
  precedente: SalCertificato | null;
  /** Cumulativo dell'ultimo SAL emesso prima di questo: serve se quel SAL non ha certificato. */
  giaMaturato: number;
  puoModificare: boolean;
  /** Il modulo del certificato è aperto (dal menu del verbale, o dal pulsante quando il certificato manca). */
  inModifica: boolean;
  onModifica: (aperto: boolean) => void;
  /** Non si può più cambiare (rata fatturata o incassata, certificato dopo): non si propone neanche di aggiungerlo. */
  bloccato?: boolean;
  /** Cosa si rischia a lasciare il verbale senza certificato: accanto al pulsante che lo aggiunge. */
  avvisoSenza?: string | null;
  /** Acconto da recuperare, contratto e ritenuta concordata: per proporre il certificato che manca. */
  opzioni?: OpzioniCertificato;
  /** I lavori di questo verbale e il certificato di quello prima: da qui le detrazioni del solo periodo. */
  periodo?: { quota: number; certificatoPrima: SalCertificato | null; haPrima: boolean };
  /** Per dire quanto fa il netto con l'IVA, cioè quanto deve valere la rata. */
  aliquotaIva?: number;
  /** Dove sta la ritenuta, se è già nel registro delle garanzie. */
  notaRitenuta?: string;
}

/** Il modulo con tutti i campi del certificato. Vive finché è aperto: parte dal certificato, o da quello proposto. */
function ModuloCertificato({ salId, orderId, companyId, numero, partenza, onChiudi }: Pick<Props, "salId" | "orderId" | "companyId" | "numero"> & { partenza: SalCertificato; onChiudi: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [bozza, setBozza] = useState<Bozza>(() => inBozza(partenza));

  const numeri = {
    lavori_contrattuali: valore(bozza.lavori_contrattuali),
    varianti: valore(bozza.varianti),
    ritenuta_pct: valore(bozza.ritenuta_pct),
    ritenuta: valore(bozza.ritenuta),
    recupero_anticipazione: valore(bozza.recupero_anticipazione),
    altre_detrazioni: valore(bozza.altre_detrazioni),
    acconti_precedenti: valore(bozza.acconti_precedenti),
    rinviato: valore(bozza.rinviato),
  };
  // Oltre il 20% il database rifiuta: si dice qui, non dopo aver premuto «Salva».
  const ritenutaTroppoAlta = numeri.ritenuta_pct > RITENUTA_MASSIMA;
  const validi = Object.values(numeri).every((n) => Number.isFinite(n) && n >= 0) && !ritenutaTroppoAlta;
  const netto = validi ? nettoCertificato(numeri) : null;
  const motivo = ritenutaTroppoAlta
    ? t("Ritenuta tra 0 e {max}%, detrazioni non negative.", { max: RITENUTA_MASSIMA })
    : netto !== null && netto < 0
      ? t("Il netto del certificato viene {importo}: ritenuta, detrazioni e acconti superano i lavori di questo verbale. Controlla le voci e le detrazioni, oppure togli il certificato se è una rettifica.", { importo: formatCurrency(netto) })
      : "";

  const salva = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      if (netto === null) throw new Error(t("Controlla gli importi del certificato."));
      const { error } = await supabase
        .from("sal_certificati")
        .upsert({ sal_id: salId, order_id: orderId, company_id: companyId, ...numeri, altre_detrazioni_nota: bozza.nota.trim() || null, netto });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success(t("Certificato salvato"));
      onChiudi();
      void queryClient.invalidateQueries({ queryKey: ["sal-records", orderId, companyId] });
      void queryClient.invalidateQueries({queryKey:["sal-presenza",orderId]});
      void queryClient.invalidateQueries({queryKey:["order-supplier-payments","quadro",orderId]});
      void queryClient.invalidateQueries({ queryKey: ["order-sal-for-invoice", orderId] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : t("Certificato non salvato")),
  });

  return (
    <Dialog open onOpenChange={(aperto) => { if (!aperto) onChiudi(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{t("Certificato di pagamento, SAL n. {numero}", { numero })}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {CAMPI.map(([campo, etichetta]) => (
            <div key={campo} className="space-y-1">
              <Label htmlFor={`cert-${campo}`}>{t(etichetta)}</Label>
              <Input id={`cert-${campo}`} inputMode="decimal" value={bozza[campo]}
                onChange={(e) => setBozza(conRitenutaRifatta(bozza, campo, e.target.value))} />
            </div>
          ))}
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="cert-nota">{t("Motivo delle altre detrazioni")}</Label>
            <Input id="cert-nota" value={bozza.nota} onChange={(e) => setBozza({ ...bozza, nota: e.target.value })} />
          </div>
          <p className="text-sm font-medium sm:col-span-2">{t("Netto del certificato: {importo}", { importo: netto === null ? t("controlla gli importi") : formatCurrency(netto) })}</p>
          {motivo && <p role="alert" className="text-sm text-destructive sm:col-span-2">{motivo}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onChiudi}>{t("Annulla")}</Button>
          <Button type="button" disabled={!validi || !!motivo || salva.isPending} onClick={() => salva.mutate()}>{t("Salva")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CertificatoSal({ salId, orderId, companyId, numero, cumulativo, certificato, precedente, giaMaturato, puoModificare, inModifica, onModifica, bloccato, avvisoSenza, opzioni, periodo, aliquotaIva, notaRitenuta }: Props) {
  const t = useT();
  const p = periodo ?? { quota: Math.round((cumulativo - giaMaturato) * 100) / 100, certificatoPrima: precedente, haPrima: giaMaturato > 0 || !!precedente };
  const righe = certificato ? detrazioniDelPeriodo(p.quota, certificato, p.certificatoPrima, p.haPrima) : [];
  const nota = (chiave: string) =>
    chiave.startsWith("Ritenuta") ? notaRitenuta
      : chiave.startsWith("Altre") ? certificato?.altre_detrazioni_nota ?? undefined
        : chiave === "Rinviato al prossimo SAL" ? t("Torna nel certificato dopo") : undefined;

  return (
    <>
      {certificato ? (
        <div className="sal-scheda-riga">
          {/* I lavori del periodo sono la «quota nuova» della riga sopra: qui si parte da cosa le si toglie. */}
          <dl className="sal-conto">
            {righe.map(({ chiave, valori, amount }) => (
              <div key={chiave} title={nota(chiave)}>
                <dt>{t(ETICHETTA_BREVE[chiave] ?? chiave, { ...valori, n: valori.pct ?? "" })}</dt>
                <dd>{amount > 0 ? "+" : "−"} {formatCurrency(Math.abs(amount))}</dd>
              </div>
            ))}
            <div className="sal-conto-netto"><dt>{t("Netto certificato")}</dt><dd>{formatCurrency(certificato.netto)}</dd></div>
            {aliquotaIva != null && Number(certificato.netto) > 0 && (
              <div><dt>{t("Con IVA {pct}%", { pct: campoSal(aliquotaIva) })}</dt><dd>{formatCurrency(rataDaSal(Number(certificato.netto), aliquotaIva))}</dd></div>
            )}
          </dl>
        </div>
      ) : puoModificare && !bloccato ? (
        <div className={avvisoSenza ? "sal-scheda-riga sal-scheda-avviso" : "sal-scheda-riga"}>
          {avvisoSenza && <span>{avvisoSenza}</span>}
          <Button type="button" variant="outline" size="sm" onClick={() => onModifica(true)}>{t("Aggiungi certificato di pagamento")}</Button>
        </div>
      ) : null}

      {inModifica && puoModificare && !bloccato && <ModuloCertificato salId={salId} orderId={orderId} companyId={companyId} numero={numero} onChiudi={() => onModifica(false)}
        partenza={certificato ?? certificatoProposto(cumulativo, precedente, giaMaturato, opzioni)} />}
    </>
  );
}
