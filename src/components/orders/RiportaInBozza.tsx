// Un rendiconto segnato «Mandato» per sbaglio, o a cui manca una giornata, torna in bozza finché il
// committente non l'ha accettato (22/12/2026). Serve il motivo e resta scritto chi l'ha fatto.
// Lo stesso vale per un'accettazione segnata a mano per sbaglio: il rendiconto torna «Mandato».
import { useState, type ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { RichiestaFirma } from "@/components/orders/AccettazioneRendiconto";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

// Tabella e funzione nuove, non ancora nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type EventoRiapertura = "bozza" | "accettazione";
export interface Riapertura { appalto_sal_id: string; evento: EventoRiapertura; motivo: string; riaperto_da_nome: string | null; riaperto_il: string }

/** L'ultimo passo indietro di ogni rendiconto: si legge accanto al numero. */
export function useRiapertureRendiconti(ids: readonly string[]): Map<string, Riapertura> {
  const { data } = useQuery({
    queryKey: ["appalto-sal", "riaperture", [...ids].sort().join(",")],
    enabled: ids.length > 0,
    queryFn: async (): Promise<Riapertura[]> => {
      const { data: righe, error } = await db.from("appalto_sal_riaperture")
        .select("appalto_sal_id, evento, motivo, riaperto_da_nome, riaperto_il")
        .in("appalto_sal_id", ids).order("riaperto_il", { ascending: false });
      if (error) throw error;
      return (righe ?? []) as Riapertura[];
    },
  });
  const m = new Map<string, Riapertura>();
  for (const r of data ?? []) if (r.appalto_sal_id && !m.has(r.appalto_sal_id)) m.set(r.appalto_sal_id, r);
  return m;
}

export function NotaRiapertura({ riapertura }: { riapertura?: Riapertura }): ReactElement | null {
  const t = useT();
  if (!riapertura) return null;
  return (
    <p className="mt-0.5 flex items-start gap-1 text-xs text-amber-800">
      <Undo2 className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{t(riapertura.evento === "accettazione" ? "Accettazione annullata il {data} da {nome}: {motivo}" : "Riportato in bozza il {data} da {nome}: {motivo}", {
        data: new Date(riapertura.riaperto_il).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" }),
        nome: riapertura.riaperto_da_nome ?? "—", motivo: riapertura.motivo,
      })}</span>
    </p>
  );
}

interface SalDaRiaprire { id: string; numero: number; documento_fiscale_id: string | null }

const TESTI = {
  bozza: {
    rpc: "appalto_sal_riporta_in_bozza", titolo: "Riportare in bozza il rendiconto n. {numero}?", azione: "Riporta in bozza",
    spiega: "Le giornate restano dentro e potrai aggiungerne altre con «Aggiungi giornate». Se l'hai già mandato al committente, mandagli quello nuovo.",
    domanda: "Perché lo riporti in bozza?", esempio: "Es. manca una giornata di lavoro", fatto: "Rendiconto riportato in bozza",
    fattura: "C'è una fattura collegata: staccala prima di riportarlo in bozza.",
  },
  accettazione: {
    rpc: "appalto_sal_annulla_accettazione", titolo: "Annullare l'accettazione del rendiconto n. {numero}?", azione: "Annulla accettazione",
    spiega: "Il rendiconto torna «Mandato». Chi aveva accettato e quando resta scritto nello storico.",
    domanda: "Perché la annulli?", esempio: "Es. segnato per sbaglio", fatto: "Accettazione annullata",
    fattura: "C'è una fattura collegata: staccala prima di annullare l'accettazione.",
  },
} as const;

export function RiportaInBozzaDialog({ sal, evento = "bozza", richiesta, onChiudi }: { sal: SalDaRiaprire; evento?: EventoRiapertura; richiesta?: RichiestaFirma; onChiudi: () => void }): ReactElement {
  const t = useT();
  const qc = useQueryClient();
  const testi = TESTI[evento];
  const [motivo, setMotivo] = useState("");
  // Gli stessi due blocchi del database, detti prima di far scrivere il motivo.
  const blocco = sal.documento_fiscale_id
    ? t(testi.fattura)
    : evento === "bozza" && (richiesta?.status === "pending" || richiesta?.status === "otp_verified")
      ? t("È in firma: ritira prima il link.")
      : null;
  const riporta = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc(testi.rpc, { p_id: sal.id, p_motivo: motivo.trim() });
      if (error) throw error;
    },
    onSuccess: () => {
      for (const chiave of ["appalto-sal", "appalto-rendiconto", "appalto-sal-ritenute-registro", "firme-rendiconti"]) {
        void qc.invalidateQueries({ queryKey: [chiave] });
      }
      toast.success(t(testi.fatto));
      onChiudi();
    },
    onError: (e: unknown) => toast.error(messaggioErrore(e, t("Riprova"))),
  });
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !riporta.isPending) onChiudi(); }}>
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-lg">
        <DialogHeader>
          <DialogTitle>{t(testi.titolo, { numero: sal.numero })}</DialogTitle>
          <DialogDescription>
            {blocco ?? t(testi.spiega)}
          </DialogDescription>
        </DialogHeader>
        {!blocco && (
          <div className="space-y-1.5">
            <Label htmlFor="riporta-motivo">{t(testi.domanda)}</Label>
            <Textarea id="riporta-motivo" rows={2} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)}
              placeholder={t(testi.esempio)} />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={riporta.isPending} onClick={onChiudi}>{t(blocco ? "Chiudi" : "Lascia stare")}</Button>
          {!blocco && (
            <Button disabled={riporta.isPending || motivo.trim().length < 3} onClick={() => riporta.mutate()}>
              {riporta.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              {t(testi.azione)}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
