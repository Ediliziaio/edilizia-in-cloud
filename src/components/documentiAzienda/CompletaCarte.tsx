/**
 * «Completa le carte»: tutte quelle a cui manca la data o il file, in una finestra sola.
 *
 * Il 22/12/2026 le carte senza scadenza erano 47, e nessuna aveva il file: chi parte spunta
 * l'elenco iniziale e si ferma lì, perché dopo c'è da aprire una carta per volta. Qui si
 * scrivono le date in fila, e i PDF si lasciano sulla riga giusta o tutti insieme sulla
 * finestra (il nome dice a quale carta vanno).
 *
 * Chi mette il file e non la data non deve batterla: la si legge dal file e la si conferma
 * (`ConfermaDateLette`). Un file su una carta scaduta passa di lì anche lui, come rinnovo:
 * attaccarlo e basta lascerebbe la scadenza vecchia.
 */
import { useState, type DragEvent } from 'react';
import { toast } from 'sonner';
import { Check, FolderUp } from 'lucide-react';
import ConfermaDateLette from '@/components/documentiAzienda/ConfermaDateLette';
import SceltaFile, { fileVaBene } from '@/components/documentiAzienda/SceltaFile';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { useAllegaFileInBlocco, type FileDaCaricare } from '@/hooks/useDocumentiAzienda';
import { abbinaFile } from '@/lib/documentiAzienda/abbinaFile';
import { daFarLeggere } from '@/lib/documentiAzienda/letturaAI';
import { daCompletare, dataFinita, mancaScadenza, sembraUnRinnovo } from '@/lib/documentiAzienda/regole';
import type { CartaDaLeggere, DocumentoAzienda } from '@/types/documentiAzienda';
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const inItaliano = (iso: string) => iso.split('-').reverse().join('/');

export default function CompletaCarte({ documenti, onChiudi }: {
  documenti: DocumentoAzienda[];
  onChiudi: () => void;
}) {
  const t = useT();
  const salva = useAllegaFileInBlocco();
  // L'ordine si decide all'apertura: l'elenco si aggiorna da sé, e una riga che salta di posto
  // mentre si scrive è il modo di mettere la data sulla carta sbagliata. Prima chi non ha la data.
  const [ordine] = useState(() => {
    const incomplete = documenti.filter(daCompletare);
    return [...incomplete.filter(mancaScadenza), ...incomplete.filter((d) => !mancaScadenza(d))].map((d) => d.id);
  });
  const [date, setDate] = useState<Record<string, string>>({});
  const [file, setFile] = useState<Record<string, File>>({});
  const [sopra, setSopra] = useState<string | null>(null);
  const [fatti, setFatti] = useState(0);
  const [daLeggere, setDaLeggere] = useState<CartaDaLeggere[]>([]);
  /** Dopo aver confermato le date lette: resta aperta solo se qualche carta non si è salvata. */
  const [restaAperta, setRestaAperta] = useState(false);

  const righe = ordine
    .map((id) => documenti.find((d) => d.id === id))
    .filter((d): d is DocumentoAzienda => !!d && daCompletare(d));
  const daSalvare: FileDaCaricare[] = righe.flatMap((d) => {
    const scadenza = mancaScadenza(d) && dataFinita(date[d.id] ?? '') ? date[d.id] : undefined;
    const suo = d.file_path ? undefined : file[d.id];
    if (!scadenza && !suo) return [];
    return [{ documento: d, file: suo, scadenza, rinnovo: !!suo && sembraUnRinnovo(d) }];
  });
  const daLeggereDopo = daSalvare.filter((r) => r.rinnovo || (r.file && !r.scadenza && !r.documento?.data_scadenza)).length;

  const mettiFile = (id: string, f: File | null) => setFile((prima) => {
    const { [id]: _tolto, ...resto } = prima;
    return f ? { ...resto, [id]: f } : resto;
  });

  const lascia = (e: DragEvent, id: string | null) => {
    if (!Array.from(e.dataTransfer?.types ?? []).includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    setSopra(null);
    if (salva.isPending) return;
    const arrivati = Array.from(e.dataTransfer.files ?? []).filter((f) => fileVaBene(f, t));
    if (arrivati.length === 0) return;
    if (id && arrivati.length === 1) { mettiFile(id, arrivati[0]); return; }
    // Più file insieme, o lasciati fuori da una riga: decide il nome, solo fra le carte ancora senza.
    const libere = righe.filter((d) => !d.file_path && !file[d.id]);
    let persi = 0;
    for (const a of abbinaFile(arrivati.map((f) => f.name), libere)) {
      if (a.documentoId) mettiFile(a.documentoId, arrivati[a.file]);
      else persi++;
    }
    if (persi > 0) {
      toast.warning(persi === 1
        ? t("Un file non l’ho riconosciuto dal nome: lascialo sulla riga della sua carta.")
        : t("{n} file non li ho riconosciuti dal nome: lasciali uno per uno sulla riga della loro carta.", { n: persi }));
    }
  };

  const conferma = () => {
    if (daSalvare.length === 0 || salva.isPending) return;
    setFatti(0);
    salva.mutate({ righe: daSalvare, onProgresso: (n) => setFatti(n) }, {
      onSuccess: (esito) => {
        const falliti = new Set(esito.errori.map((x) => x.documentoId));
        // Quello che non si è salvato resta scritto: si riprova senza ricominciare.
        const soloFalliti = <V,>(prima: Record<string, V>) =>
          Object.fromEntries(Object.entries(prima).filter(([id]) => falliti.has(id)));
        setDate(soloFalliti);
        setFile(soloFalliti);
        const leggibili = daFarLeggere(esito.daLeggere);
        setRestaAperta(falliti.size > 0);
        if (leggibili.length > 0) setDaLeggere(leggibili);
        else if (falliti.size === 0) onChiudi();
      },
    });
  };

  if (daLeggere.length > 0) {
    return <ConfermaDateLette carte={daLeggere} onChiudi={() => { setDaLeggere([]); if (!restaAperta) onChiudi(); }} />;
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !salva.isPending) onChiudi(); }}>
      <DialogContent
        className="max-w-3xl"
        // Un clic fuori per sbaglio butterebbe via le date già scritte.
        onInteractOutside={(e) => { if (daSalvare.length > 0) e.preventDefault(); }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => lascia(e, null)}
      >
        <DialogHeader>
          <DialogTitle>{t("Completa le carte")}</DialogTitle>
          <DialogDescription>
            {t("Scrivi la scadenza o metti il file: se metti solo il file, la data la leggo io e te la faccio confermare. Compila quelle che hai, le altre restano qui.")}
          </DialogDescription>
        </DialogHeader>

        {righe.length === 0 ? (
          <p className="flex items-center gap-2 py-6 text-sm"><Check className="h-4 w-4 text-success" /> {t("Non manca più niente.")}</p>
        ) : (
          <fieldset disabled={salva.isPending} aria-label={t("Carte da completare")} className="-mx-1 max-h-[56vh] divide-y overflow-y-auto px-1">
            {righe.map((d) => {
              const pronta = daSalvare.some((r) => r.documento?.id === d.id);
              return (
                <div
                  key={d.id}
                  onDragEnter={() => { if (!d.file_path) setSopra(d.id); }}
                  onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSopra(null); }}
                  onDrop={(e) => lascia(e, d.file_path ? null : d.id)}
                  className={`grid grid-cols-1 gap-2 rounded-md px-2 py-3 sm:grid-cols-[minmax(0,1fr)_10rem_15rem] sm:items-center sm:gap-4
                    ${sopra === d.id ? 'bg-primary/10 ring-1 ring-primary' : ''}`}
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                      <span className="truncate">{d.titolo}</span>
                      {pronta && <Check className="h-4 w-4 shrink-0 text-success" aria-label={t("Pronta da salvare")} />}
                    </p>
                    {(d.ente || d.sede_nome) && (
                      <p className="truncate text-xs text-muted-foreground">{[d.ente, d.sede_nome].filter(Boolean).join(' · ')}</p>
                    )}
                    {!d.file_path && file[d.id] && sembraUnRinnovo(d) && (
                      <p className="text-xs text-amber-700 dark:text-amber-400">{t("Se il file è quello rinnovato, la data nuova la confermi dopo.")}</p>
                    )}
                  </div>
                  {mancaScadenza(d) ? (
                    <Input
                      type="date" value={date[d.id] ?? ''} aria-label={t("Scadenza di {titolo}", { titolo: d.titolo })}
                      onChange={(e) => setDate((prima) => ({ ...prima, [d.id]: e.target.value }))}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {d.data_scadenza ? t("Scade il {data}", { data: inItaliano(d.data_scadenza) }) : t("Senza scadenza")}
                    </p>
                  )}
                  {d.file_path ? (
                    <p className="text-sm text-muted-foreground">{t("Il file c’è già")}</p>
                  ) : (
                    <SceltaFile
                      id={`completa-${d.id}`} etichetta={t("Scegli il file di {titolo}", { titolo: d.titolo })}
                      file={file[d.id] ?? null} onFile={(f) => mettiFile(d.id, f)}
                    />
                  )}
                </div>
              );
            })}
          </fieldset>
        )}

        {salva.isPending ? (
          <Progress value={daSalvare.length > 0 ? (fatti / daSalvare.length) * 100 : 0} />
        ) : righe.some((d) => !d.file_path) && (
          <p className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex">
            <FolderUp className="h-4 w-4 shrink-0" />
            {t("Puoi trascinare un PDF sulla sua riga, o tutti insieme qui: guardo il nome e li abbino io.")}
          </p>
        )}

        <DialogFooter className="sm:items-center">
          {daLeggereDopo > 0 && !salva.isPending && (
            <p className="text-xs text-muted-foreground sm:mr-auto">
              {daLeggereDopo === 1 ? t("Di un file ti faccio confermare la data dopo.") : t("Di {n} file ti faccio confermare la data dopo.", { n: daLeggereDopo })}
            </p>
          )}
          <Button variant="outline" onClick={onChiudi} disabled={salva.isPending}>{righe.length === 0 ? t("Chiudi") : t("Annulla")}</Button>
          {righe.length > 0 && (
            <Button onClick={conferma} disabled={salva.isPending || daSalvare.length === 0}>
              {salva.isPending ? t("Salvo…") : daSalvare.length > 0 ? t("Salva ({n})", { n: daSalvare.length }) : t("Salva")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
