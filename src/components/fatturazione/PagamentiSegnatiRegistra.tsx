import { useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { chiamataRpc } from "@/lib/fatturazione/pagamentiSegnatiAzioni";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { dataAllaScadenza } from "@/lib/fatturazione/azioniInBlocco";
import { fatturePerRegistrazione, giornoDelPagamento, metodoComune, sommaResiduo, type RigaArricchita } from "@/lib/fatturazione/pagamentiSegnatiLogica";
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
  const effettivo = useContoEffettivo(companyId, metodo, contoScelto);
  const pagamento = pagamentoCompleto(metodo, effettivo.conto, effettivo.disponibili);
  const registrabili = useMemo(() => righe.filter((r) => r.fattura_id), [righe]);
  const inCorso = fatte !== null;
  const dataValida = modoData === "scadenza" || (/^\d{4}-\d{2}-\d{2}$/.test(data) && data <= oggi());
  const pronto = fatture.length > 0 && !inCorso && dataValida && !!pagamento && effettivo.pronto;

  const occupato = useRef(false);
  const parti = async () => {
    if (!pronto || !pagamento || occupato.current) return;
    occupato.current = true;
    setFatte(0);
    const confermate = new Set<string>();
    try {
      const perFattura = new Map<string, RigaArricchita[]>();
      for (const r of registrabili) {
        if (!r.fattura_id) continue;
        const gruppo = perFattura.get(r.fattura_id) ?? [];
        gruppo.push(r);
        perFattura.set(r.fattura_id, gruppo);
      }
      const giorno = oggi();
      for (let i = 0; i < fatture.length; i += 20) {
        const documenti = fatture.slice(i, i + 20).map(f => ({
          id: f.fattura_id,
          richiesta: crypto.randomUUID(),
          giorno: giornoDelPagamento(f, modoData, data, giorno, dataAllaScadenza),
          righe: perFattura.get(f.fattura_id)?.map(r => ({
            costo: r.costo_id, rata: r.rata_id ?? null, residuo: Number(r.residuo),
          })),
        }));
        const esiti = await chiamataRpc("registra_pagamenti_segnati", {
          p_company: companyId, p_documenti: documenti, p_metodo: pagamento.metodo,
          p_conto_banca: pagamento.contoBanca, p_conto_liquidita: pagamento.contoLiquidita,
        });
        if (!Array.isArray(esiti) || esiti.length !== documenti.length ||
          !documenti.every(d => esiti.some(e => e?.id === d.id && typeof e.ok === "boolean"))) break;
        for (const e of esiti) if (e.ok) confermate.add(e.id);
        setFatte(i + documenti.length);
      }
    } catch {
      // Interrompi i blocchi successivi. Una risposta persa richiede una rilettura.
    } finally {
      occupato.current = false;
      setFatte(null);
    }
    onFatto({
      registrate: confermate.size,
      fallite: fatture.filter(f => !confermate.has(f.fattura_id))
        .map(f => ({ numero: f.numero, motivo: t("Verifica il pagamento prima di riprovare") })),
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
            {t("Ogni fattura viene registrata separatamente. Se il saldo fallisce, lo stato precedente viene conservato.")}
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
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={inCorso} onClick={onClose}>{t("Annulla")}</Button>
          <Button disabled={!pronto} onClick={() => void parti()}>{t("Segna pagate")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
