/**
 * Il venduto di una fase oltre contratto e varianti approvate (22/12/2026).
 *
 * Il limite lo decide il database (errore EC001, migrazione 20291231180200). Qui: la finestra che
 * chiede conferma e motivo quando l'importo è scritto a mano, e la riga che ricorda l'ultima
 * eccezione registrata (chi, quando, di quanto e perché).
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatCurrency } from "@/lib/formatters";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import { eccedenzaVenduto } from "@/lib/orders/verificheMargine";
import { limiteDaErrore, oltreContratto, type LimiteVenduto } from "@/lib/orders/limiteVenduto";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

interface Richiesta { faseId: string; importo: number; limite: LimiteVenduto | null; chiudi: (salvato: boolean) => void }

/**
 * `salva` scrive il venduto della fase; oltre il limite apre la finestra e aspetta la scelta.
 * Risponde `true` solo se l'importo è stato scritto: gli altri errori li dice già chi scrive.
 */
export function useVendutoOltreContratto({ orderId, companyId, scrivi, nomeFase }: {
  orderId: string;
  companyId: string | undefined;
  scrivi: (faseId: string, importo: number | null) => Promise<unknown>;
  nomeFase: (faseId: string) => string;
}) {
  const qc = useQueryClient();
  const [richiesta, setRichiesta] = useState<Richiesta | null>(null);
  const salva = async (faseId: string, importo: number | null): Promise<boolean> => {
    try {
      await scrivi(faseId, importo);
      return true;
    } catch (e) {
      if (!oltreContratto(e) || importo == null) return false;
      return new Promise<boolean>((chiudi) => setRichiesta((aperta) => {
        aperta?.chiudi(false);
        return { faseId, importo, limite: limiteDaErrore(e), chiudi };
      }));
    }
  };
  const finestra = richiesta && (
    <ConfermaOltreContratto key={`${richiesta.faseId}:${richiesta.importo}`} richiesta={richiesta} nome={nomeFase(richiesta.faseId)}
      onChiudi={(salvato) => {
        setRichiesta(null);
        richiesta.chiudi(salvato);
        if (!salvato) return;
        refreshWorkQueries(qc, orderId, companyId);
        void qc.invalidateQueries({ queryKey: chiaveEccezioni(orderId) });
      }} />
  );
  return { salva, finestra };
}

function ConfermaOltreContratto({ richiesta, nome, onChiudi }: { richiesta: Richiesta; nome: string; onChiudi: (salvato: boolean) => void }) {
  const tr = useT();
  return <FinestraOltreContratto limite={richiesta.limite} onChiudi={onChiudi}
    descrizione={tr("Con {importo} su «{fase}» le fasi superano contratto e lavori extra approvati.", { importo: formatCurrency(richiesta.importo), fase: nome })}
    conferma={async (motivo) => {
      const { error } = await db.rpc("fase_venduto_oltre_contratto", { p_fase_id: richiesta.faseId, p_importo: richiesta.importo, p_motivo: motivo });
      if (error) throw error;
    }} />;
}

/** Chiede il motivo e aspetta il salvataggio: se fallisce, l'errore resta nella finestra. */
export function FinestraOltreContratto({ descrizione, limite: l, conferma: salva, onChiudi }: {
  descrizione: string;
  limite: LimiteVenduto | null;
  conferma: (motivo: string) => Promise<unknown>;
  onChiudi: (salvato: boolean) => void;
}) {
  const tr = useT();
  const [motivo, setMotivo] = useState("");
  const [inCorso, setInCorso] = useState(false);
  const [errore, setErrore] = useState("");
  const valido = motivo.trim().length >= 3;
  const conferma = async () => {
    if (!valido || inCorso) return;
    setInCorso(true); setErrore("");
    try {
      await salva(motivo.trim());
    } catch (e) {
      setInCorso(false);
      setErrore(messaggioErrore(e));
      return;
    }
    setInCorso(false);
    onChiudi(true);
  };
  return (
    <AlertDialog open onOpenChange={(o) => { if (!o && !inCorso) onChiudi(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tr("Venduto oltre il contratto")}</AlertDialogTitle>
          <AlertDialogDescription>
            {descrizione}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {l && <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums">
          <dt>{tr("Contratto e lavori extra approvati")}</dt><dd className="text-right">{formatCurrency(l.limite)}</dd>
          <dt>{tr("Venduto delle fasi")}</dt><dd className="text-right">{formatCurrency(l.venduto)}</dd>
          <dt className="font-semibold">{tr("Oltre il limite")}</dt><dd className="text-right font-semibold text-destructive">{formatCurrency(l.eccedenza)}</dd>
        </dl>}
        <div className="space-y-1.5">
          <Label htmlFor="motivo-oltre-contratto">{tr("Motivo del superamento")}</Label>
          <Textarea id="motivo-oltre-contratto" autoFocus rows={2} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <p className="text-xs text-muted-foreground">{tr("Restano registrati il tuo nome, la data, l'importo e il motivo.")}</p>
        </div>
        {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
        <AlertDialogFooter>
          <Button variant="outline" disabled={inCorso} onClick={() => onChiudi(false)}>{tr("Annulla")}</Button>
          <Button disabled={!valido || inCorso} onClick={() => void conferma()}>
            {inCorso && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />}{tr("Conferma e salva")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface Eccezione { tipo: "conferma" | "creazione" | "contratto"; eccedenza: number; motivo: string; autore_nome: string | null; created_at: string }

const chiaveEccezioni = (orderId: string) => ["order-venduto-eccezioni", orderId] as const;

/** L'ultima eccezione, finché conta ancora: le fasi sono oltre il limite, o il venduto è da ripartire. */
export function EccezioneVenduto({ orderId, contratto, fasi }: {
  orderId: string;
  contratto: number | null | undefined;
  fasi: ReadonlyArray<{ importo_venduto: number | null }>;
}) {
  const tr = useT();
  const { data } = useQuery({
    queryKey: chiaveEccezioni(orderId),
    queryFn: async (): Promise<Eccezione | null> => {
      const { data: righe, error } = await db.from("order_venduto_eccezioni")
        .select("tipo, eccedenza, motivo, autore_nome, created_at").eq("order_id", orderId).order("created_at", { ascending: false }).limit(1);
      if (error) throw error;
      return (righe?.[0] as Eccezione | undefined) ?? null;
    },
  });
  if (!data) return null;
  const importi = fasi.map((f) => f.importo_venduto ?? 0);
  if (data.tipo === "creazione") {
    if (importi.some((v) => v > 0)) return null;
    return <p role="status" className="text-sm text-amber-800 dark:text-amber-200">
      {tr("Le voci importate superavano il contratto per {importo}: il venduto delle fasi è da ripartire.", { importo: formatCurrency(Number(data.eccedenza)) })}
    </p>;
  }
  if (contratto == null || eccedenzaVenduto(contratto, importi) <= 0.01) return null;
  return <p role="status" className="text-sm text-amber-800 dark:text-amber-200">
    {tr("Venduto oltre il contratto confermato da {nome} il {data}: {motivo}", {
      nome: data.autore_nome ?? "—", data: new Date(data.created_at).toLocaleDateString(intlCampo()), motivo: data.motivo,
    })}
  </p>;
}
