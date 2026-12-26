/** Carica il file dei movimenti, Telepass o carta carburante: si vede cosa è stato letto prima di salvarlo. */
import { useMemo, useRef, useState } from "react";
import { FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDialogFocusReturn } from "@/hooks/useDialogFocusReturn";
import { useAzioniPedaggi } from "@/hooks/usePedaggi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { leggiRighe, tabellaDaFile, trovaTestata, type CampoPedaggio, type Cella, type Colonne, type TipoMovimento } from "@/lib/mezzi/pedaggi";
import { formatData } from "@/types/mezzi";

export function CaricaPedaggiDialog({ tipo, onClose, onCaricato }: { tipo: TipoMovimento; onClose: () => void; onCaricato: (ultimoGiorno: string) => void }) {
  const t = useT();
  const { carica } = useAzioniPedaggi();
  const fuoco = useDialogFocusReturn();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ nome: string; tabella: Cella[][]; testata: number } | null>(null);
  const [colonne, setColonne] = useState<Colonne>({});
  const [leggo, setLeggo] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [mostraColonne, setMostraColonne] = useState(false);

  const carburante = tipo === "carburante";
  const campi: { campo: CampoPedaggio; nome: string }[] = carburante ? [
    { campo: "data", nome: t("Data") }, { campo: "importo", nome: t("Importo") }, { campo: "ora", nome: t("Ora") }, { campo: "targa", nome: t("Targa") },
    { campo: "apparato", nome: t("Numero della carta") }, { campo: "litri", nome: t("Litri") }, { campo: "km", nome: t("Chilometri") },
    { campo: "uscita", nome: t("Distributore") }, { campo: "descrizione", nome: t("Prodotto") },
  ] : [
    { campo: "data", nome: t("Data") }, { campo: "importo", nome: t("Importo") }, { campo: "ora", nome: t("Ora") },
    { campo: "targa", nome: t("Targa") }, { campo: "apparato", nome: t("Numero del Telepass") },
    { campo: "entrata", nome: t("Casello di entrata") }, { campo: "uscita", nome: t("Casello di uscita") }, { campo: "descrizione", nome: t("Descrizione") },
  ];
  const letto = useMemo(() => (file ? leggiRighe(file.tabella, file.testata, colonne) : null), [file, colonne]);
  const giorni = letto?.righe.map((r) => r.giorno).sort() ?? [];
  const mancaBase = !!file && (colonne.data == null || colonne.importo == null);
  const senzaFurgone = letto?.righe.filter((r) => !r.targa && !r.apparato).length ?? 0;

  const apri = async (f: File) => {
    setLeggo(true); setErrore(null); setFile(null);
    try {
      const tabella = await tabellaDaFile(f, tipo);
      const { riga, colonne: trovate } = trovaTestata(tabella, tipo);
      if (!tabella.length) throw new Error("Il file è vuoto.");
      setFile({ nome: f.name, tabella, testata: riga });
      setColonne(trovate);
      setMostraColonne(trovate.data == null || trovate.importo == null);
    } catch (e) {
      setErrore(e instanceof Error ? e.message : "File non leggibile.");
    } finally {
      setLeggo(false);
      if (input.current) input.current.value = "";
    }
  };
  const salva = async () => {
    if (!file || !letto?.righe.length) return;
    setErrore(null);
    try {
      const esito = await carica.mutateAsync({ file: file.nome, righe: letto.righe, tipo });
      toast.success(carburante ? t("{n} rifornimenti caricati", { n: esito.nuovi }) : esito.nuovi === 1 ? t("1 passaggio caricato") : t("{n} passaggi caricati", { n: esito.nuovi }), esito.gia_presenti ? { description: t("{n} c'erano già e non sono stati ripetuti.", { n: esito.gia_presenti }) } : undefined);
      onCaricato(giorni[giorni.length - 1]);
    } catch (e) {
      setErrore(e instanceof Error ? e.message : "Caricamento non riuscito.");
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !carica.isPending) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" {...fuoco}>
        <DialogHeader>
          <DialogTitle>{carburante ? t("Carica i rifornimenti") : t("Carica i movimenti Telepass")}</DialogTitle>
          <DialogDescription>{carburante ? t("Scarica i movimenti dal portale della tua carta carburante, in CSV o Excel, e caricali qui.") : t("Scarica l'elenco dei movimenti dal portale Telepass, in CSV o Excel, e caricalo qui.")}</DialogDescription>
        </DialogHeader>
        <input ref={input} type="file" accept=".csv,.txt,.xlsx" className="sr-only" tabIndex={-1} aria-label={t("File dei movimenti")}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void apri(f); }} />
        <Button type="button" variant="outline" className="w-full justify-start gap-2" disabled={leggo || carica.isPending} onClick={() => input.current?.click()}>
          {leggo ? <Loader2 className="size-4 animate-spin" /> : <FileUp className="size-4" />}
          <span className="truncate">{file?.nome ?? t("Scegli il file")}</span>
        </Button>
        {errore && <p role="alert" className="text-sm text-destructive">{t(errore)}</p>}
        {file && letto && (
          <div className="space-y-3 text-sm">
            {mancaBase ? (
              <p role="status" className="text-orange-800 dark:text-orange-300">{t("Non riconosco tutte le colonne: indica almeno la data e l'importo.")}</p>
            ) : letto.righe.length > 0 ? (
              <p role="status">
                <strong>{carburante ? (letto.righe.length === 1 ? t("1 rifornimento") : t("{n} rifornimenti", { n: letto.righe.length })) : letto.righe.length === 1 ? t("1 pedaggio") : t("{n} pedaggi", { n: letto.righe.length })}</strong> · {formatData(giorni[0])} – {formatData(giorni[giorni.length - 1])} · <strong className="tabular-nums">{formatCurrency(letto.righe.reduce((s, r) => s + r.importo, 0))}</strong>
              </p>
            ) : <p role="alert" className="text-destructive">{carburante ? t("Nessun rifornimento leggibile in questo file.") : t("Nessun passaggio leggibile in questo file.")}</p>}
            {!mancaBase && letto.scartate.length > 0 && (
              <p className="text-xs text-muted-foreground">{t("Righe saltate, senza data o importo: {righe}", { righe: letto.scartate.slice(0, 5).join(", ") + (letto.scartate.length > 5 ? "…" : "") })}</p>
            )}
            {!mancaBase && senzaFurgone > 0 && (
              <p className="text-xs text-orange-800 dark:text-orange-300">{carburante ? t("{n} rifornimenti non dicono né la targa né il numero della carta: il furgone non si potrà riconoscere.", { n: senzaFurgone }) : t("{n} passaggi non dicono né la targa né il numero del Telepass: il furgone non si potrà riconoscere.", { n: senzaFurgone })}</p>
            )}
            <button type="button" className="text-xs underline underline-offset-2" aria-expanded={mostraColonne} onClick={() => setMostraColonne((v) => !v)}>{t("Controlla le colonne")}</button>
            {mostraColonne && (
              <div className="grid grid-cols-2 gap-2">
                {campi.map(({ campo, nome }) => (
                  <label key={campo} className="min-w-0 space-y-1 text-xs font-medium">{nome}
                    <select className="h-9 w-full rounded-md border bg-background px-2 text-sm font-normal" value={colonne[campo] ?? ""}
                      onChange={(e) => setColonne((c) => ({ ...c, [campo]: e.target.value === "" ? undefined : Number(e.target.value) }))}>
                      <option value="">—</option>
                      {(file.tabella[file.testata] ?? []).map((v, i) => <option key={i} value={i}>{String(v ?? "").trim() || `${i + 1}`}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={carica.isPending} onClick={onClose}>{t("Annulla")}</Button>
          <Button disabled={!letto?.righe.length || mancaBase || carica.isPending} onClick={() => void salva()}>
            {carica.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}{t("Carica")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
