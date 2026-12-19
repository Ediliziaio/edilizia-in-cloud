/**
 * Importa da CSV impianti, interventi o prezzi di manutenzione. Prima si sceglie il file e si vede cosa succederà
 * (nuovi, da aggiornare, scartati col motivo); niente si scrive finché non si preme «Importa».
 */
import { useRef, useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { SchedaManutenzione } from "../../SettingsTariffe/schede";
import type { ListinoPrezzo, TipoImpianto, TipoIntervento } from "../types";
import { COLONNE_IMPORTAZIONE, pianoImportazione, totaleImportazione, type PianoImportazione } from "../importaCsv";

const TITOLO: Record<SchedaManutenzione, string> = {
  impianti: "Importa tipi di impianto da CSV",
  interventi: "Importa tipi di intervento da CSV",
  prezzi: "Importa prezzi di manutenzione da CSV",
};

interface Props {
  open: boolean;
  onClose: () => void;
  scheda: SchedaManutenzione;
  dati: { tipiImpianto: TipoImpianto[]; tipiIntervento: TipoIntervento[]; listino: ListinoPrezzo[] };
  puoCreareTipi: boolean;
  onImporta: (piano: PianoImportazione) => Promise<boolean>;
}

export function ImportaCsvDialog({ open, onClose, scheda, dati, puoCreareTipi, onImporta }: Props) {
  const tr = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const [nomeFile, setNomeFile] = useState<string | null>(null);
  const [piano, setPiano] = useState<PianoImportazione | null>(null);
  const [importando, setImportando] = useState(false);

  const leggi = async (file: File | undefined) => {
    if (!file) return;
    setNomeFile(file.name);
    setPiano(pianoImportazione(scheda, await file.text(), dati, { puoCreareTipi }));
  };
  const totale = piano ? totaleImportazione(piano) : 0;
  const righe: [string, number][] = piano ? [
    [tr("Impianti nuovi"), piano.impiantiNuovi.length],
    [tr("Impianti da aggiornare"), piano.impiantiAggiornati.length],
    [tr("Interventi nuovi"), piano.interventiNuovi.length],
    [tr("Interventi da aggiornare"), piano.interventiAggiornati.length],
    [tr("Prezzi nuovi"), piano.prezziNuovi.length],
    [tr("Prezzi da aggiornare"), piano.prezziAggiornati.length],
  ].filter(([, n]) => (n as number) > 0) as [string, number][] : [];

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !importando) onClose(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{tr(TITOLO[scheda])}</DialogTitle>
          <DialogDescription>
            {tr("Il modo più semplice: «Esporta in CSV», cambia il file in Excel e reimportalo. Le righe già presenti (stesso nome) si aggiornano, le altre si aggiungono: niente viene cancellato.")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            {tr("Colonne: {colonne}.", { colonne: COLONNE_IMPORTAZIONE[scheda] })}
          </p>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv,text/plain"
            className="sr-only"
            aria-label={tr("File CSV da importare")}
            onChange={(e) => { void leggi(e.target.files?.[0]); e.target.value = ""; }}
          />
          <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={importando}>
            <FileSpreadsheet className="h-4 w-4 mr-1.5 text-orange-500" aria-hidden />
            {nomeFile ? tr("Scegli un altro file") : tr("Scegli il file CSV")}
          </Button>
          {nomeFile && <span className="ml-2 text-muted-foreground">{nomeFile}</span>}

          {piano?.errore && (
            <Alert variant="destructive"><AlertDescription>{piano.errore}</AlertDescription></Alert>
          )}

          {piano && !piano.errore && (
            <div className="rounded-md border p-3" aria-live="polite">
              {righe.length === 0 ? (
                <p>{tr("Nessuna riga da importare.")}</p>
              ) : (
                <ul className="space-y-1">
                  {righe.map(([etichetta, n]) => (
                    <li key={etichetta} className="flex justify-between"><span>{etichetta}</span><span className="font-medium tabular-nums">{n}</span></li>
                  ))}
                </ul>
              )}
              {piano.scartate.length > 0 && (
                <div className="mt-3 border-t pt-2">
                  <p className="font-medium text-amber-700">
                    {tr("Righe scartate: {n}", { n: piano.scartate.length })}
                  </p>
                  <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto text-xs text-muted-foreground">
                    {piano.scartate.slice(0, 50).map((s) => (
                      <li key={s.riga}>{tr("Riga {riga}: {motivo}", { riga: s.riga, motivo: s.motivo })}</li>
                    ))}
                    {piano.scartate.length > 50 && <li>{tr("…e altre {n}", { n: piano.scartate.length - 50 })}</li>}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={importando}>{tr("Annulla")}</Button>
          <Button
            disabled={!piano || !!piano.errore || totale === 0 || importando}
            onClick={async () => {
              if (!piano) return;
              setImportando(true);
              const ok = await onImporta(piano);
              setImportando(false);
              if (ok) onClose();
            }}
            className="bg-gradient-to-br from-orange-500 to-eic-amber hover:from-orange-600 hover:to-amber-500 text-white"
          >
            {importando && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" aria-hidden />}
            {totale > 0 ? tr("Importa {n} righe", { n: totale }) : tr("Importa")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
