/**
 * «Cartella per la gara»: si spuntano le carte, si vede cosa non va per il giorno della
 * consegna, si scarica uno ZIP in ordine con l'indice.
 *
 * La usa anche chi le carte le consulta soltanto: non scrive niente. Il comando che porta a
 * completarle compare solo a chi può modificarle.
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, FolderDown, ListChecks } from 'lucide-react';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { scaricaFileDocumento } from '@/hooks/useDocumentiAzienda';
import {
  creaCartella, FileNonScaricati, inOrdine, nomeCartella, sceltaDiPartenza, statoPerGara, type StatoPerGara,
} from '@/lib/documentiAzienda/cartellaGara';
import { dataFinita, dataISO } from '@/lib/documentiAzienda/regole';
import type { DocumentoAzienda } from '@/types/documentiAzienda';
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const inItaliano = (iso: string) => iso.split('-').reverse().join('/');

const COLORE: Record<StatoPerGara, string> = {
  pronta: 'text-muted-foreground',
  scaduta: 'text-destructive',
  scade_prima: 'text-destructive',
  senza_data: 'text-amber-700 dark:text-amber-400',
  senza_file: 'text-amber-700 dark:text-amber-400',
};

export default function CartellaGara({ documenti, onCompleta, onChiudi }: {
  documenti: DocumentoAzienda[];
  /** Assente per chi non può modificare le carte. */
  onCompleta?: () => void;
  onChiudi: () => void;
}) {
  const t = useT();
  const [oggi] = useState(() => dataISO(new Date()));
  const [gara, setGara] = useState('');
  const [consegna, setConsegna] = useState(oggi);
  /** Solo quello che ha deciso una persona: il resto segue lo stato, che cambia col giorno. */
  const [decise, setDecise] = useState<Record<string, boolean>>({});
  const [fatti, setFatti] = useState<number | null>(null);
  const [falliti, setFalliti] = useState<string[]>([]);

  // Finché la data non è finita di scrivere, o è passata, si controlla su oggi.
  const giorno = dataFinita(consegna) && consegna > oggi ? consegna : oggi;
  const righe = inOrdine(documenti).map((d) => {
    const stato = statoPerGara(d, giorno, oggi);
    return { d, stato, dentro: stato !== 'senza_file' && (decise[d.id] ?? sceltaDiPartenza(d, stato)) };
  });
  const scelte = righe.filter((r) => r.dentro);
  const nonValide = scelte.filter((r) => r.stato === 'scaduta' || r.stato === 'scade_prima').length;
  const daCompletare = righe.filter((r) => r.stato === 'senza_file' || r.stato === 'senza_data').length;
  const inCorso = fatti !== null;

  const cosaDire = ({ d, stato }: (typeof righe)[number]) => {
    const quando = d.data_scadenza ? inItaliano(d.data_scadenza) : '';
    if (stato === 'senza_file') return t("Manca il file");
    if (stato === 'senza_data') return t("Manca la scadenza: controllala sul file");
    if (stato === 'scaduta') return t("Scaduta il {data}", { data: quando });
    if (stato === 'scade_prima') return t("Scade il {data}, prima della consegna", { data: quando });
    return quando ? t("Scade il {data}", { data: quando }) : t("Senza scadenza");
  };

  const scarica = async () => {
    if (scelte.length === 0 || inCorso) return;
    setFalliti([]);
    setFatti(0);
    try {
      const zip = await creaCartella(scelte.map((r) => r.d), gara, scaricaFileDocumento, setFatti);
      const { scaricaFileOriginale } = await import('@/lib/fatturazione/originaleEmessaImportata');
      scaricaFileOriginale(zip, nomeCartella(gara, giorno));
      const mb = Math.max(0.1, zip.size / 1024 / 1024).toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      // Il peso si dice perché i portali hanno un limite, e lo si scopre a caricamento finito.
      toast.success(scelte.length === 1
        ? t("Cartella scaricata: 1 carta, {mb} MB", { mb })
        : t("Cartella scaricata: {n} carte, {mb} MB", { n: scelte.length, mb }));
      onChiudi();
    } catch (e) {
      if (e instanceof FileNonScaricati) setFalliti(e.titoli);
      else toast.error(t("La cartella non si è creata. Riprova."));
    } finally {
      setFatti(null);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !inCorso) onChiudi(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Cartella per la gara")}</DialogTitle>
          <DialogDescription>
            {t("Spunta le carte che servono: le scarichi in uno ZIP solo, numerate e con l’indice.")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={inCorso} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <div className="space-y-1.5">
              <Label htmlFor="gara-nome">{t("Gara o cliente (facoltativo)")}</Label>
              <Input id="gara-nome" value={gara} maxLength={120} onChange={(e) => setGara(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gara-giorno">{t("La consegni il")}</Label>
              <Input id="gara-giorno" type="date" min={oggi} value={consegna} onChange={(e) => setConsegna(e.target.value)} />
            </div>
          </div>

          {onCompleta && daCompletare > 0 && (
            <div className="flex flex-col gap-2 rounded-md bg-muted/40 px-3 py-2 text-sm sm:flex-row sm:items-center">
              <p className="min-w-0 flex-1 text-muted-foreground">
                {daCompletare === 1 ? t("A una carta manca il file o la scadenza.") : t("A {n} carte manca il file o la scadenza.", { n: daCompletare })}
              </p>
              <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={onCompleta}>
                <ListChecks className="mr-2 h-4 w-4" />
                {t("Completa le carte")}
              </Button>
            </div>
          )}

          <div role="group" aria-label={t("Carte da mettere nella cartella")} className="-mx-1 max-h-[44vh] divide-y overflow-y-auto px-1">
            {righe.map((r) => (
              <label
                key={r.d.id}
                className={`flex items-start gap-3 px-1 py-2.5 ${r.stato === 'senza_file' ? 'opacity-70' : 'cursor-pointer'}`}
              >
                <Checkbox
                  checked={r.dentro} disabled={r.stato === 'senza_file' || inCorso} className="mt-0.5"
                  aria-label={t("Metti nella cartella {titolo}", { titolo: r.d.titolo })}
                  onCheckedChange={(v) => setDecise((prima) => ({ ...prima, [r.d.id]: v === true }))}
                />
                <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3">
                  <span className="block min-w-0 flex-1 truncate text-sm font-medium">
                    {[r.d.titolo, r.d.sede_nome].filter(Boolean).join(' · ')}
                  </span>
                  <span className={`block shrink-0 text-xs ${COLORE[r.stato]}`}>{cosaDire(r)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {falliti.length > 0 && (
          <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {t("Non riesco a scaricare: {titoli}. Riprova, oppure togli la spunta e prepara la cartella senza.", { titoli: falliti.join(', ') })}
          </p>
        )}
        {inCorso && <Progress value={(fatti / Math.max(1, scelte.length)) * 100} />}

        <DialogFooter className="sm:items-center">
          {nonValide > 0 && !inCorso && (
            <p className="text-xs text-destructive sm:mr-auto">
              {nonValide === 1
                ? t("Stai mettendo una carta che alla consegna sarà scaduta.")
                : t("Stai mettendo {n} carte che alla consegna saranno scadute.", { n: nonValide })}
            </p>
          )}
          <Button variant="outline" onClick={onChiudi} disabled={inCorso}>{t("Annulla")}</Button>
          <Button onClick={scarica} disabled={inCorso || scelte.length === 0}>
            <FolderDown className="mr-2 h-4 w-4" />
            {inCorso ? t("Preparo la cartella…") : scelte.length > 0 ? t("Scarica ({n})", { n: scelte.length }) : t("Scarica")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
