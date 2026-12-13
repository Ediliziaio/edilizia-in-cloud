import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { leggiEffettiDaFile, MAX_FILE, type LetturaDocumento } from "@/lib/finance/distintaLeggiFile";
import { sommaEffetti } from "@/lib/finance/distintaRibaTabella";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";

interface Props {
  companyId: string;
  movimentoId: string;
  importo: number;
  disabled: boolean;
  onConfronta: (file: File, lettura: LetturaDocumento) => Promise<boolean>;
}

export function DistintaDaAllegato({ companyId, movimentoId, importo, disabled, onConfronta }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [termine, setTermine] = useState("");
  const [errore, setErrore] = useState("");
  const [attesa, setAttesa] = useState(false);
  const [anteprima, setAnteprima] = useState<{ file: File; lettura: LetturaDocumento }>();
  const blocco = useRef(false);
  const elenco = useQuery({
    queryKey: ["distinta-allegati", companyId, movimentoId],
    enabled: open && !!companyId && !!movimentoId,
    retry: false,
    queryFn: async () => {
      const risultato = [];
      for (let da = 0; ; da += 100) {
        const { data, error } = await supabase.from("fattura_allegati")
          .select("id, file_name, storage_path, created_at, size_bytes, bank_transaction_id")
          .eq("company_id", companyId).ilike("file_name", "%.pdf")
          .order("created_at", { ascending: false }).order("id").range(da, da + 99);
        if (error) throw error;
        for (const a of data ?? []) {
          if (a.bank_transaction_id && a.bank_transaction_id !== movimentoId) continue;
          if (!a.storage_path.startsWith(companyId + "/") || a.storage_path.includes("..")) continue;
          risultato.push(a);
        }
        if (!data || data.length < 100) break;
      }
      return risultato;
    },
  });
  const testo = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const voci = (elenco.data ?? []).filter(a => testo(a.file_name).includes(testo(termine)));
  const priorita = (nome: string) => Number(/riba|distinta|effetti/.test(testo(nome)));
  voci.sort((a, b) => priorita(b.file_name) - priorita(a.file_name));
  function chiudi() {
    setOpen(false);
    setTermine("");
    setAnteprima(undefined);
    setErrore("");
  }
  async function esegui(fn: () => Promise<void>) {
    if (blocco.current || disabled) return;
    blocco.current = true;
    setAttesa(true);
    setErrore("");
    try { await fn(); }
    catch { setErrore(t("Lettura del documento non riuscita")); }
    finally { blocco.current = false; setAttesa(false); }
  }
  const totale = anteprima ? sommaEffetti(anteprima.lettura.effetti) : 0;
  const differenza = (Math.round(importo * 100) - Math.round(totale * 100)) / 100;
  return (
    <Dialog open={open} onOpenChange={v => { if (!v && !blocco.current) chiudi(); }}>
      <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={disabled}
        onClick={() => setOpen(true)}>{t("Usa un PDF già allegato")}</Button>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogTitle>{t("Usa un PDF già allegato")}</DialogTitle>
        <DialogDescription>{t("Controlla gli effetti prima di aggiungerli al confronto. Il pagamento resta da confermare.")}</DialogDescription>
        {errore && <p role="alert">{errore}</p>}
        {attesa && <p role="status">{t("Caricamento…")}</p>}
        {anteprima ? <>
          <p className="break-all text-sm">{anteprima.file.name}</p>
          <div className="max-h-[35dvh] overflow-auto">
            {anteprima.lettura.effetti.map((r, i) => <div key={i} className="flex justify-between gap-2 border-b py-1 text-sm">
              <span>{r.fornitore} · {r.numero}</span><span className="whitespace-nowrap">{formatCurrency(r.importo)}</span>
            </div>)}
          </div>
          <div>{t("{n} effetti per {importo}", { n: String(anteprima.lettura.effetti.length), importo: formatCurrency(totale) })}</div>
          <p className={differenza ? "text-destructive" : "text-emerald-700"}>{t("Banca meno documenti")} · {formatCurrency(differenza)}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" disabled={attesa} onClick={() => setAnteprima(undefined)}>{t("Indietro")}</Button>
            <Button disabled={attesa || disabled || !anteprima.lettura.effetti.length}
              onClick={() => void esegui(async () => {
                if (await onConfronta(anteprima.file, anteprima.lettura)) chiudi();
              })}>{t("Aggiungi al confronto")}</Button>
          </div>
        </> : <>
          <Input aria-label={t("Cerca per nome del file")} placeholder={t("Cerca per nome del file")}
            value={termine} onChange={e => setTermine(e.target.value)} disabled={attesa} />
          {elenco.isError ? <div role="alert">{t("Impossibile caricare gli allegati")}
            <Button variant="link" onClick={() => void elenco.refetch()}>{t("Riprova")}</Button></div>
          : elenco.isFetching ? <p role="status">{t("Caricamento…")}</p>
          : <div className="max-h-[46dvh] overflow-auto">
            {!voci.length && <p>{t("Nessun PDF trovato")}</p>}
            {voci.map(a => <button key={a.id} type="button" disabled={attesa || disabled}
              className="block w-full break-words border-b p-2 text-left text-sm hover:bg-muted"
              onClick={() => void esegui(async () => {
                if ((a.size_bytes ?? 0) > MAX_FILE) { setErrore(t("Il file supera i 18 MB.")); return; }
                const { data, error } = await supabase.storage.from("fatture-allegati").download(a.storage_path);
                if (error || !data) throw new Error();
                const file = new File([data], a.file_name, { type: "application/pdf" });
                const lettura = await leggiEffettiDaFile(file, companyId, movimentoId, t);
                setAnteprima({ file, lettura });
              })}>
              {a.file_name}<span className="block text-xs text-muted-foreground">{formatDateIt(a.created_at)}</span>
            </button>)}
          </div>}
        </>}
      </DialogContent>
    </Dialog>
  );
}
