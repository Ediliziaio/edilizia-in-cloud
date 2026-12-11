/**
 * «Segna pagate» in blocco dal popup dei pagamenti da sistemare (11/12/2026).
 *
 * Una fattura già segnata pagata non si può segnare di nuovo: `registra_saldo_fattura_ricevuta`
 * risponde «già registrato» e non scrive niente. Quindi si fa in due tempi: prima si toglie la
 * dichiarazione senza prova (`riapri_pagamenti_segnati`, una chiamata sola), poi ogni fattura
 * si registra con data, metodo e conto (`registraSaldoRicevuta`), e il movimento di banca sul
 * conto scelto si abbina da sé se è uno solo. Se la seconda parte fallisce, la fattura resta
 * «da pagare»: è lo stato vero, e si riprova o si abbina dalla banca.
 */
import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { registraSaldoRicevuta } from "@/lib/fatturazione/saldoRapidoRicevuta";
import { dataAllaScadenza, eseguiInBlocco } from "@/lib/fatturazione/azioniInBlocco";
import { argomentiRiapri, fatturePerRegistrazione, giornoDelPagamento, metodoComune, sommaResiduo, type RigaArricchita } from "@/lib/fatturazione/pagamentiSegnatiLogica";
import { SceltaPagamentoRicevuta, pagamentoCompleto, useContoEffettivo } from "@/components/fatturazione/SceltaPagamentoRicevuta";

const oggi = () => new Date().toLocaleDateString("en-CA");

export interface EsitoRegistrazione {
  registrate: number;
  fallite: { numero: string; motivo: string }[];
}

export function PagamentiSegnatiRegistra({ companyId, righe, onClose, onFatto }: {
  companyId: string;
  righe: RigaArricchita[];
  onClose: () => void;
  onFatto: (e: EsitoRegistrazione) => void;
}) {
  const t = useT();
  const { fatture, senzaFattura } = useMemo(() => fatturePerRegistrazione(righe), [righe]);
  const dichiarate = fatture.filter((f) => f.dichiarata).length;
  const [modoData, setModoData] = useState<"dichiarata" | "data" | "scadenza">(dichiarate > 0 ? "dichiarata" : "scadenza");
  const [data, setData] = useState(oggi);
  const [metodo, setMetodo] = useState(() => metodoComune(fatture) ?? "bonifico");
  const [contoScelto, setConto] = useState("");
  const [fatte, setFatte] = useState<number | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const effettivo = useContoEffettivo(companyId, metodo, contoScelto);
  const pagamento = pagamentoCompleto(metodo, effettivo.conto, effettivo.disponibili);
  const registrabili = useMemo(() => righe.filter((r) => r.fattura_id), [righe]);
  const inCorso = fatte !== null;
  const dataValida = modoData === "scadenza" || (/^\d{4}-\d{2}-\d{2}$/.test(data) && data <= oggi());
  const pronto = fatture.length > 0 && !inCorso && dataValida && !!pagamento && effettivo.pronto;

  const parti = async () => {
    if (!pagamento) return;
    setErrore(null);
    setFatte(0);
    try {
      const a = argomentiRiapri(registrabili);
      const { error } = await (supabase.rpc.bind(supabase) as unknown as (
        f: string, p: Record<string, unknown>,
      ) => Promise<{ error: { message: string } | null }>)("riapri_pagamenti_segnati", {
        p_company: companyId,
        p_costi: a.costi,
        ...(a.rate.length > 0 ? { p_rate: a.rate } : {}),
      });
      if (error) throw new Error(error.message);
    } catch (e) {
      setFatte(null);
      setErrore(e instanceof Error ? e.message : t("Non sono riuscito a riaprirle"));
      return;
    }
    const giorno = oggi();
    const esito = await eseguiInBlocco(fatture, async (f) => {
      const id = await registraSaldoRicevuta(
        f.fattura_id, giornoDelPagamento(f, modoData, data, giorno, dataAllaScadenza), pagamento);
      if (!id) throw new Error(t("Risulta ancora segnata pagata: aprila dall'elenco delle fatture e controlla"));
    }, setFatte);
    setFatte(null);
    onFatto({
      registrate: esito.riuscite.length,
      fallite: esito.fallite.map((x) => ({ numero: x.riga.numero, motivo: x.motivo })),
    });
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !inCorso) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Segna pagate con il conto giusto")}</DialogTitle>
          <DialogDescription>
            {t("{n} fatture · {importo}", { n: fatture.length, importo: formatCurrency(sommaResiduo(registrabili)) })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <p className="text-xs text-muted-foreground">
            {t("Prima si toglie la dichiarazione senza prova, poi ogni fattura si registra con questa data, questo metodo e questo conto. Se su quel conto c'è un solo movimento dello stesso importo, si abbina da solo. Quelle che non riescono restano da pagare.")}
          </p>
          {senzaFattura > 0 && (
            <p className="rounded-md border bg-muted/40 p-2 text-xs">
              {t("{n} righe senza fattura registrata restano fuori: usa «Riapri».", { n: senzaFattura })}
            </p>
          )}
          <RadioGroup value={modoData} onValueChange={(v) => setModoData(v as "dichiarata" | "data" | "scadenza")} className="space-y-2">
            {dichiarate > 0 && (
              <div className="flex items-center gap-2">
                <RadioGroupItem value="dichiarata" id="segnati-dichiarata" />
                <Label htmlFor="segnati-dichiarata" className="font-normal">{t("Alla data già scritta sulla fattura (se manca, alla scadenza)")}</Label>
              </div>
            )}
            <div className="flex items-center gap-2">
              <RadioGroupItem value="scadenza" id="segnati-scadenza" />
              <Label htmlFor="segnati-scadenza" className="font-normal">{t("Ognuna alla sua scadenza (se è futura o manca, oggi)")}</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="data" id="segnati-data" />
              <Label htmlFor="segnati-data" className="font-normal">{t("Pagate il")}</Label>
              <Input type="date" aria-label={t("Data di pagamento")} className="h-8 w-40" max={oggi()} value={data}
                disabled={modoData !== "data"} onChange={(e) => setData(e.target.value)} />
            </div>
          </RadioGroup>
          <SceltaPagamentoRicevuta companyId={companyId} metodo={metodo} onMetodo={setMetodo}
            conto={effettivo.valore} onConto={setConto} idPrefisso="segnati-pagamento" />
          {inCorso && (
            <p role="status" className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> {t("{fatte} di {n}…", { fatte: fatte ?? 0, n: fatture.length })}
            </p>
          )}
          {errore && <p role="alert" className="text-xs text-destructive">{errore}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={inCorso} onClick={onClose}>{t("Annulla")}</Button>
          <Button disabled={!pronto} onClick={() => void parti()}>{t("Segna pagate")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
