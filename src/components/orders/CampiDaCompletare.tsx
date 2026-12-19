/**
 * Un rapportino arrivato da WhatsApp, dal vocale o da un'app vecchia non ha i campi obbligatori dell'azienda: non si
 * blocca, ma l'ufficio vede cosa manca e può compilarlo. L'approvazione resta possibile.
 *
 * Dall'08/12/2026 si può completare anche DOPO l'approvazione: riempire quei campi non tocca ore né costi, quindi non
 * rimette in discussione il consuntivo, e la regola `cr_update` lo permette a chi ha «Commesse → modifica» senza
 * pretendere `approvato = false`.
 *
 * Ma su un rapportino già approvato non si segnala niente: resta solo il gesto esplicito «Compila i campi del modulo»,
 * per chi lo può modificare. L'azienda può aver deciso il modulo dopo, e allora quei campi non sono un difetto di quel
 * rapportino. Misurato in produzione: Demo Azienda 2 ha 4.239 rapportini approvati e 4.237 senza un solo valore in
 * `campi_extra`, col modulo predefinito che ne chiede due — un pannello aperto da solo vorrebbe dire quattromila
 * schede che accusano lavori chiusi. (Vulcano invece è al sicuro per costruzione: il suo modulo ha 0 campi
 * obbligatori, e `mancanti()` guarda solo quelli.)
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CampiModulo } from "@/components/campo/CampiModulo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  campiPerContesto, componiValori, daCompletare, fasiDelRapportino, leggiValori, valoriInBozza, type ModuloSchema,
} from "../../../supabase/functions/_shared/moduliCantiere";

export interface Rapportino {
  id: string;
  descrizione_lavori?: string | null;
  role_type?: string | null;
  lavoro_completato?: boolean | null;
  approvato?: boolean | null;
  stato?: string | null;
  annullato_at?: string | null;
  campi_extra?: unknown;
  fasi_lavorate?: unknown;
}

/** Cosa manca a questo rapportino secondo il modulo dell'azienda. Fuori dal componente perché lo legge anche chi approva. */
export function campiMancanti(report: Rapportino, schema: ModuloSchema): string[] {
  const precedenti = leggiValori(report.campi_extra);
  return daCompletare(schema, {
    descrizione: report.descrizione_lavori ?? "",
    subappaltatore: report.role_type === "subcontractor",
    fineLavori: report.lavoro_completato === true,
    fasi: fasiDelRapportino(report.fasi_lavorate, precedenti),
    valori: precedenti,
  });
}

/**
 * Un rapportino su cui non si segnala più niente: il pannello resta, ma solo come gesto, per chi lo può ancora
 * completare. Sono tre casi, e nessuno è un difetto di quel rapportino:
 * - approvato: l'azienda può aver deciso il modulo dopo (su Demo Azienda 2 sarebbero quattromila schede);
 * - rifiutato: non va completato dall'ufficio, va rifatto da chi l'ha mandato — il modulo glielo richiede lì;
 * - annullato: non esiste più come documento.
 */
export function rapportinoSenzaAvviso(report: Rapportino): boolean {
  return report.approvato === true || report.stato === "approvato"
    || report.stato === "rifiutato" || !!report.annullato_at;
}

export function CampiDaCompletare({ report, schema, puoModificare, onSalvato }: {
  report: Rapportino; schema: ModuloSchema; puoModificare: boolean; onSalvato: () => void;
}) {
  const t = useT();
  const precedenti = leggiValori(report.campi_extra);
  const fineLavori = report.lavoro_completato === true;
  const fasi = fasiDelRapportino(report.fasi_lavorate, precedenti);
  const contesto = { descrizione: report.descrizione_lavori ?? "", subappaltatore: report.role_type === "subcontractor", fineLavori, fasi };
  const manca = campiMancanti(report, schema);
  const [aperto, setAperto] = useState(false);
  const [valori, setValori] = useState<Record<string, unknown>>(() => valoriInBozza(precedenti));
  const [errori, setErrori] = useState(false);
  // Fuori i campi della riga di materiale: non sono del rapportino, stanno dentro la riga, e `componiValori` li
  // scarta. Offerti qui, chi li riempiva scriveva a vuoto senza che niente lo dicesse. Restano quelli del rapportino
  // e quelli per fase, che questo dialogo sa già chiedere fase per fase.
  // L'asterisco dice quello che il Salva pretende davvero. `daCompletare` non chiede i campi del capo (chi ha mandato
  // il rapportino può essere un operaio), quindi qui restano offerti ma facoltativi: marcarli obbligatori li faceva
  // segnare in rosso mentre il salvataggio passava lo stesso.
  const richiesti = new Set(campiPerContesto(schema, { ruolo: "operaio", momento: fineLavori ? "fine_lavori" : "giornaliero", subappaltatore: contesto.subappaltatore, soloOre: false }).map(c => c.chiave));
  const campi = campiPerContesto(schema, { ruolo: "ufficio", momento: fineLavori ? "fine_lavori" : "giornaliero", subappaltatore: false, soloOre: false })
    .filter(c => c.livello !== "riga_materiale")
    .map(c => c.obbligatorio && !richiesti.has(c.chiave) ? { ...c, obbligatorio: false } : c);

  const cambia = (k: string, v: unknown) => setValori(p => ({ ...p, [k]: v }));

  const salva = useMutation({
    mutationFn: async () => {
      // Niente filtro su `approvato`: completare i campi è permesso anche dopo. Se la riga non torna, la regola ha
      // rifiutato (o il rapportino non c'è più) e lo si dice, invece di far credere che sia stato salvato.
      const { data, error } = await (supabase.from("campo_rapportini") as unknown as {
        update: (v: unknown) => { eq: (c: string, v: unknown) => { select: (c: string) => { maybeSingle: () => Promise<{ data: unknown; error: unknown }> } } };
      }).update({ pdf_url: null, campi_extra: componiValori(campi, valori, precedenti, fasi) }).eq("id", report.id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("cambiato");
    },
    onSuccess: () => { setAperto(false); onSalvato(); },
    onError: (e) => toast.error(e instanceof Error && e.message === "cambiato"
      ? t("Il rapportino è cambiato nel frattempo: ricarica e riprova.")
      : t("Campi non salvati. Riprova.")),
  });

  if (manca.length === 0) return null;
  const modificabile = puoModificare;
  // Approvato: niente avviso, niente elenco di quello che manca. Solo il gesto, e solo a chi lo può fare.
  const soloGesto = rapportinoSenzaAvviso(report);
  if (soloGesto && !modificabile) return null;
  return (
    <div className={soloGesto
      ? "flex flex-wrap items-center gap-2 text-sm"
      : "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"}>
      {!soloGesto && <span>{t("Da completare: {campi}", { campi: manca.join(", ") })}</span>}
      {modificabile && <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => setAperto(true)}>
        {soloGesto ? t("Compila i campi del modulo") : t("Completa")}
      </Button>}
      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>{t("Completa il rapportino")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <CampiModulo campi={campi.filter(c => c.livello !== "fase" || fasi.length === 0)} valori={valori} onChange={cambia} mostraErrori={errori} />
            {campi.some(c => c.livello === "fase") && fasi.map(f => (
              <div key={f.id} className="space-y-1.5 rounded-md border p-2">
                <p className="text-xs font-medium">{f.nome}</p>
                <CampiModulo campi={campi.filter(c => c.livello === "fase")} phaseId={f.id} valori={valori} onChange={cambia} mostraErrori={errori} />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAperto(false)}>{t("Annulla")}</Button>
            <Button disabled={salva.isPending} onClick={() => {
              setErrori(true);
              // Si chiede quello che è stato segnalato: i campi del capo restano facoltativi per l'ufficio.
              if (daCompletare(schema, { ...contesto, valori: componiValori(campi, valori, precedenti, fasi) }).length === 0) salva.mutate();
            }}>{t("Salva")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
