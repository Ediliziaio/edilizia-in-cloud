/**
 * ChiusuraMeseDialog — chiude il mese su TUTTI i clienti-servizio attivi in una
 * volta sola.
 *
 * Prima esisteva solo il registro per singolo cliente (ServiceBillingsDialog):
 * ogni mese andava aperto una volta per cliente e compilato a mano. Con dieci
 * clienti a provvigione sono dieci dialog identici, e alla terza mensilita' si
 * smette — motivo per cui aedix_service_billings era rimasta vuota e il
 * Fatturato Servizi non aveva niente da mostrare.
 *
 * Qui il mese si chiude in una schermata: i clienti a importo fisso arrivano
 * gia' compilati (non c'e' niente da decidere), quelli a provvigione chiedono
 * solo il dato che il sistema non puo' sapere — la base del mese, cioe' quanto
 * ha fatturato o incassato il cliente — e l'importo dovuto si calcola da se'.
 * Per i clienti marketing collegati a un'azienda quella base la conosce gia'
 * il gestionale (fatture del mese, o vendite chiuse nel CRM) e viene proposta;
 * i clienti a scaglioni progressivi hanno una riga sola, calcolata a scaglioni.
 *
 * Si puo' rieseguire: una riga gia' registrata si aggiorna, e solo se corretta, cosi' correggere una base non produce
 * doppioni nel fatturato.
 */
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { AlertTriangle, Loader2, CalendarCheck, CheckCircle2, Sparkles } from "lucide-react";
import { eur, oggiLocale } from "./formatoServizi";
import { leggiTutto } from "./letturaServizi";
import { RIGA_SCAGLIONI, daProporreNelMese, importoRiga, rigaScaglioniVuota, statoIncasso, type ProvRiga } from "./contiServizi";
import { messaggioErrore } from "@/lib/messaggioErrore";
import {
  leggiMese, meseLeggibile, normalizzaScaglioni, type ClienteMarketing, type Scaglione,
} from "@/components/admin/clienti-marketing/provvigioni";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sb = () => supabase as any;

const fromMonthInput = (m: string) => `${m}-01`;
const meseCorrente = () => oggiLocale().slice(0, 7);

interface ClienteAttivo {
  id: string;
  cliente_nome: string;
  billing_model: string;
  importo: number | null;
  ricorrenza: string | null;
  commerciale: string | null;
  stato: string;
  data_inizio: string | null;
  product_line_id: string;
  provvigione_scaglioni: unknown;
}
interface CommLine { id: string; service_client_id: string; etichetta: string | null; base: string; percentuale: number }
interface BillingEsistente { service_client_id: string; importo_dovuto: number; importo_incassato: number; righe_provvigione: ProvRiga[] | null }

/** Il venduto del mese che il gestionale conosce già per un cliente marketing. */
interface Suggerimento { venduto: number; fonte: "fatture" | "vendite" }

interface DatiMese {
  clienti: ClienteAttivo[];
  lines: CommLine[];
  esistenti: BillingEsistente[];
  /** contratto → i mesi già registrati */
  registrati: Map<string, string[]>;
  suggeriti: Map<string, Suggerimento>;
  /** il venduto del gestionale non è arrivato: le basi vanno scritte a mano */
  senzaSuggerimenti: boolean;
}

/** Riga in lavorazione nella schermata di chiusura. */
interface RigaMese {
  cliente: ClienteAttivo;
  esisteGia: boolean;
  /** toccata a mano: solo così una riga già registrata si riscrive */
  cambiata: boolean;
  incassatoEsistente: number;
  righe: ProvRiga[];      // solo per i clienti a provvigione
  scaglioni: Scaglione[]; // solo per i clienti a scaglioni progressivi
  suggerimento: Suggerimento | null;
  dovuto: number;
}

/**
 * La schermata di partenza per il mese: le basi gia' inserite in una chiusura
 * precedente si ripresentano, cosi' la riesecuzione e' una correzione e non un
 * ricominciare da capo; per le righe nuove entra il venduto proposto dal
 * gestionale.
 */
function costruisciRighe(data: DatiMese, periodo: string): RigaMese[] {
  const perCliente = new Map(data.esistenti.map((e) => [e.service_client_id, e]));
  return data.clienti
    // Una-tantum una volta sola, annuali una volta per anno contrattuale.
    .filter((c) => daProporreNelMese(c, periodo, data.registrati.get(c.id) ?? []))
    .map((c) => {
      const esistente = perCliente.get(c.id);
      const isProv = c.billing_model === "provvigione";
      const suoi = data.lines.filter((l) => l.service_client_id === c.id);
      const scaglioni = isProv ? normalizzaScaglioni(c.provvigione_scaglioni) : [];
      const sugg = data.suggeriti.get(c.id) ?? null;
      const baseProposta = (base: string) => (sugg && !esistente && base === "fatturato" ? sugg.venduto : 0);
      const righeProv: ProvRiga[] = isProv
        ? (esistente?.righe_provvigione?.length
            ? esistente.righe_provvigione
            : scaglioni.length
              ? [importoRiga(rigaScaglioniVuota(), baseProposta("fatturato"), scaglioni)]
              : suoi.map((l) => importoRiga({
                  line_id: l.id, etichetta: l.etichetta ?? "", base: l.base,
                  base_valore: 0, percentuale: Number(l.percentuale) || 0, importo: 0,
                }, baseProposta(l.base), scaglioni)))
        : [];
      // Un mese già registrato vale quello che c'è scritto, anche a mano o a zero.
      const dovuto = isProv && !esistente
        ? righeProv.reduce((s, r) => s + (Number(r.importo) || 0), 0)
        : Number(esistente?.importo_dovuto ?? c.importo ?? 0);
      return {
        cliente: c,
        esisteGia: !!esistente,
        cambiata: false,
        incassatoEsistente: Number(esistente?.importo_incassato ?? 0),
        righe: righeProv,
        scaglioni,
        suggerimento: sugg,
        dovuto,
      };
    });
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nomiServizi: Map<string, string>;
}

export function ChiusuraMeseDialog({ open, onOpenChange, nomiServizi }: Props) {
  const [mese, setMese] = useState(meseCorrente);
  const periodo = fromMonthInput(mese);

  // Clienti attivi + le loro righe di provvigione + gli incassi gia' presenti
  // per il mese scelto (per non sovrascrivere quello che hai gia' incassato).
  const { data, isLoading, isError, isFetching, error, refetch, dataUpdatedAt } = useQuery({
    queryKey: ["chiusura-mese", periodo],
    enabled: open && !!mese,
    // Le basi si scrivono a mano: un cambio di finestra non deve rifare la schermata.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // A ogni apertura si rilegge: nel frattempo può essere entrato un pagamento.
    staleTime: 0,
    queryFn: async (): Promise<DatiMese> => {
      const [cli, lines, esistenti, storico, riepilogo] = await Promise.all([
        sb().from("aedix_service_clients")
          .select("id,cliente_nome,billing_model,importo,ricorrenza,commerciale,stato,data_inizio,product_line_id,provvigione_scaglioni")
          .eq("stato", "attivo").order("cliente_nome"),
        sb().from("aedix_service_commission_lines").select("id,service_client_id,etichetta,base,percentuale").eq("attivo", true).order("ordine"),
        sb().from("aedix_service_billings").select("service_client_id,importo_dovuto,importo_incassato,righe_provvigione").eq("periodo", periodo),
        // In quali mesi e' gia' stato addebitato ogni contratto.
        leggiTutto<{ service_client_id: string; periodo: string }>("aedix_service_billings", "service_client_id,periodo"),
        // Per i clienti marketing collegati a un'azienda il venduto del mese lo
        // sa gia' il gestionale (fatture, o vendite chiuse nel CRM): si propone.
        sb().rpc("admin_clienti_marketing_riepilogo", { p_mese: periodo }),
      ]);
      // Una lettura fallita non è «nessun dato»: andare avanti vorrebbe dire
      // riproporre importi già registrati. Solo il venduto proposto è facoltativo.
      const fallita = cli.error ?? lines.error ?? esistenti.error;
      if (fallita) throw fallita;
      const registrati = new Map<string, string[]>();
      for (const b of storico) {
        registrati.set(b.service_client_id, [...(registrati.get(b.service_client_id) ?? []), b.periodo]);
      }
      const suggeriti = new Map<string, Suggerimento>();
      for (const r of (riepilogo.data ?? []) as ClienteMarketing[]) {
        const l = leggiMese({ ...r, fatturato_mese: r.fatturato_mese == null ? null : Number(r.fatturato_mese), valore_vinto_mese: Number(r.valore_vinto_mese) || 0 }, false);
        if (l.fonteVenduto !== "nessuna" && l.venduto > 0) suggeriti.set(r.service_client_id, { venduto: l.venduto, fonte: l.fonteVenduto });
      }
      return {
        clienti: (cli.data ?? []) as ClienteAttivo[],
        lines: (lines.data ?? []) as CommLine[],
        esistenti: (esistenti.data ?? []) as BillingEsistente[],
        registrati,
        suggeriti,
        senzaSuggerimenti: !!riepilogo.error,
      };
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarCheck className="h-4 w-4" /> Chiudi il mese
          </DialogTitle>
          <DialogDescription>
            Registra in un colpo solo quanto ti devono tutti i contratti attivi. Gli incassi già segnati non cambiano.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2">
          <Label htmlFor="mese-chiusura" className="text-xs text-muted-foreground">Mese</Label>
          <Input id="mese-chiusura" type="month" value={mese} onChange={(e) => setMese(e.target.value)} className="h-8 w-[160px]" />
        </div>

        {!mese ? <p className="py-8 text-center text-sm text-muted-foreground">Scegli il mese da chiudere.</p> : isError ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <AlertTriangle className="h-8 w-8 text-orange-500/60" />
            <p className="text-sm text-muted-foreground">Non riesco a leggere i dati del mese: {messaggioErrore(error)}</p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>Riprova</Button>
          </div>
        ) : isLoading || isFetching || !data ? (
          <div className="flex items-center justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : (
          // La chiave rimonta la schermata a ogni mese e a ogni lettura nuova dei
          // dati: le righe ripartono da quello che il mese ha davvero.
          <CorpoChiusura key={`${periodo}-${dataUpdatedAt}`} data={data} periodo={periodo} nomiServizi={nomiServizi} onOpenChange={onOpenChange} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function CorpoChiusura({ data, periodo, nomiServizi, onOpenChange }: { data: DatiMese; periodo: string; nomiServizi: Map<string, string>; onOpenChange: (open: boolean) => void }) {
  const qc = useQueryClient();
  const [righe, setRighe] = useState<RigaMese[]>(() => costruisciRighe(data, periodo));

  const aggiornaBase = (idxCliente: number, idxRiga: number, base_valore: number) =>
    setRighe((prev) => prev.map((r, i) => {
      if (i !== idxCliente) return r;
      const nuove = r.righe.map((rg, j) => (j === idxRiga ? importoRiga(rg, base_valore, r.scaglioni) : rg));
      return { ...r, cambiata: true, righe: nuove, dovuto: nuove.reduce((s, rg) => s + rg.importo, 0) };
    }));

  const aggiornaDovuto = (idxCliente: number, dovuto: number) =>
    setRighe((prev) => prev.map((r, i) => (i === idxCliente ? { ...r, dovuto, cambiata: true } : r)));

  const totale = useMemo(() => righe.reduce((s, r) => s + r.dovuto, 0), [righe]);
  const daCompilare = useMemo(
    () => righe.filter((r) => !r.esisteGia && r.dovuto === 0).length,
    [righe],
  );

  const daScrivere = righe.filter((r) => (r.esisteGia ? r.cambiata && r.dovuto >= 0 : r.dovuto > 0));
  const negativi = righe.some((r) => r.dovuto < 0);

  const chiudi = useMutation({
    mutationFn: async () => {
      // Si scrivono solo le righe con un importo: un cliente a provvigione di
      // cui non conosci ancora la base non deve entrare a zero nel fatturato,
      // altrimenti sembra che quel mese non abbia prodotto nulla.
      // Quelle già registrate si riscrivono solo se corrette adesso.
      const payload = daScrivere
        .map((r) => ({
          service_client_id: r.cliente.id,
          periodo,
          importo_dovuto: r.dovuto,
          // importo_incassato non si manda: chi c'è già tiene il suo, chi è nuovo parte da 0.
          stato: statoIncasso(r.dovuto, r.incassatoEsistente),
          provvigione_commerciale: r.cliente.commerciale ?? null,
          righe_provvigione: r.cliente.billing_model === "provvigione" ? r.righe : [],
          updated_at: new Date().toISOString(),
        }));
      if (!payload.length) throw new Error("Nessun importo da registrare");
      const cambiato = () => new Error("Il mese è stato modificato nel frattempo: ho riletto i dati, ricontrolla e riprova.");
      const nuove = payload.filter((p) => !daScrivere.some((r) => r.esisteGia && r.cliente.id === p.service_client_id));
      if (nuove.length) {
        const { error } = await sb().from("aedix_service_billings").insert(nuove);
        if (error) throw error.code === "23505" ? cambiato() : error;
      }
      // Una riga già registrata tiene commerciale, società e note; e si tocca
      // solo se l'incassato è ancora quello letto all'apertura.
      for (const r of daScrivere.filter((x) => x.esisteGia)) {
        const { data: scritte, error } = await sb().from("aedix_service_billings")
          .update({
            importo_dovuto: r.dovuto, stato: statoIncasso(r.dovuto, r.incassatoEsistente), updated_at: new Date().toISOString(),
            ...(r.cliente.billing_model === "provvigione" ? { righe_provvigione: r.righe } : {}),
          })
          .eq("service_client_id", r.cliente.id).eq("periodo", periodo).eq("importo_incassato", r.incassatoEsistente).select("id");
        if (error) throw error;
        if (!scritte?.length) throw cambiato();
      }
      return payload.length;
    },
    onSuccess: (n) => {
      toast.success(`${meseLeggibile(periodo)}: ${n === 1 ? "un contratto registrato" : `${n} contratti registrati`}`, {
        description: "Gli importi sono ora nel Fatturato Servizi.",
      });
      qc.invalidateQueries({ queryKey: ["admin", "service-billings"] });
      qc.invalidateQueries({ queryKey: ["admin", "service-billings-all"] });
      qc.invalidateQueries({ queryKey: ["chiusura-mese"] });
      qc.invalidateQueries({ queryKey: ["admin", "servizi-fatturato"] });
      qc.invalidateQueries({ queryKey: ["clienti-marketing"] });
      onOpenChange(false);
    },
    onError: (e: unknown) => {
      toast.error("Chiusura non riuscita", { description: messaggioErrore(e) });
      // Con la rete assente quello che è scritto resta a schermo; se i dati sono cambiati si rileggono.
      if (e instanceof Error && e.message.startsWith("Il mese è stato modificato")) void qc.invalidateQueries({ queryKey: ["chiusura-mese"] });
      void qc.invalidateQueries({ queryKey: ["admin", "service-billings-all"] });
    },
  });

  return (
    <>
      <div className="flex items-baseline justify-between">
        <span className="text-xs text-muted-foreground">Totale di {meseLeggibile(periodo)}</span>
        <span className="text-xl font-semibold tabular-nums">{eur(totale)}</span>
      </div>

      {data.senzaSuggerimenti && (
        <p className="text-[11px] text-orange-700 dark:text-orange-400">Il venduto dal gestionale non è disponibile adesso: scrivi le basi a mano o riapri più tardi.</p>
      )}
      {righe.length === 0 ? (
        <div className="py-10 text-center text-sm text-muted-foreground">
          Nessun contratto da registrare per questo mese.
        </div>
      ) : (
        <div className="divide-y rounded-lg border">
          {righe.map((r, i) => {
            const isProv = r.cliente.billing_model === "provvigione";
            return (
              <div key={r.cliente.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 ${r.esisteGia ? "bg-emerald-500/[0.06]" : ""}`}>
                <div className="flex min-w-0 flex-1 basis-64 items-center gap-2">
                  <span className="truncate text-sm font-medium">{r.cliente.cliente_nome}</span>
                  <Badge variant="outline" className="shrink-0 text-[10px]">
                    {nomiServizi.get(r.cliente.product_line_id) ?? "—"}
                  </Badge>
                  {r.esisteGia && (
                    <span className="flex shrink-0 items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-3 w-3" /> <span className="max-sm:sr-only">già registrato</span>
                    </span>
                  )}
                </div>

                {isProv ? (
                  <div className="w-full space-y-1 sm:pl-3">
                    {r.righe.length === 0 ? (
                      <p className="text-[11px] text-orange-700 dark:text-orange-400">
                        Cliente a provvigione senza righe configurate: apri la scheda del cliente e aggiungile.
                      </p>
                    ) : r.righe.map((rg, j) => (
                      <div key={rg.line_id} className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-muted-foreground min-w-[150px]">
                          {rg.line_id === RIGA_SCAGLIONI
                            ? <>A scaglioni · {rg.percentuale.toLocaleString("it-IT")}% effettivo sul venduto imponibile</>
                            : <>{rg.etichetta || "Provvigione"} · {rg.percentuale}% su {rg.base === "incassato" ? "incassato" : "fatturato"}</>}
                        </span>
                        <Input
                          type="number" min={0} step="0.01" aria-label={`Venduto del mese di ${r.cliente.cliente_nome}`} className="h-8 w-32" placeholder="venduto"
                          value={rg.base_valore || ""}
                          onChange={(e) => aggiornaBase(i, j, Number(e.target.value))}
                        />
                        <span className="tabular-nums text-muted-foreground">→ {eur(rg.importo)}</span>
                        {r.suggerimento && rg.base === "fatturato" && rg.base_valore !== r.suggerimento.venduto && (
                          <button type="button" className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline" onClick={() => aggiornaBase(i, j, r.suggerimento?.venduto ?? 0)}>
                            <Sparkles className="h-3 w-3" /> usa {eur(r.suggerimento.venduto)} dal gestionale
                          </button>
                        )}
                      </div>
                    ))}
                    {r.suggerimento && (
                      <p className="text-[11px] text-muted-foreground">
                        Il gestionale conosce {r.suggerimento.fonte === "fatture" ? "il fatturato imponibile delle fatture" : "il valore delle vendite chiuse nel CRM"} di {meseLeggibile(periodo)}: {eur(r.suggerimento.venduto)}.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground">
                      {r.cliente.billing_model === "una_tantum" ? "Una-tantum" : "Importo fisso"}
                      {r.cliente.ricorrenza ? ` · ${r.cliente.ricorrenza}` : ""}
                    </span>
                    <Input
                      type="number" min={0} step="0.01" aria-label={`Importo di ${r.cliente.cliente_nome}`} className="h-8 w-24 text-right"
                      value={r.dovuto || ""}
                      onChange={(e) => aggiornaDovuto(i, Number(e.target.value))}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <DialogFooter className="flex-col items-stretch gap-2 sm:flex-row sm:items-center">
        {daCompilare > 0 && (
          <p className="text-[11px] text-muted-foreground sm:mr-auto">
            {daCompilare === 1 ? "Un contratto senza importo resta" : `${daCompilare} contratti senza importo restano`} da registrare.
          </p>
        )}
        <Button variant="outline" onClick={() => onOpenChange(false)}>Annulla</Button>
        <Button onClick={() => chiudi.mutate()} disabled={chiudi.isPending || !daScrivere.length || negativi}>
          {chiudi.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {daScrivere.length ? `Registra ${daScrivere.length === 1 ? "un contratto" : `${daScrivere.length} contratti`} · ${eur(daScrivere.reduce((s, r) => s + r.dovuto, 0))}` : "Niente da registrare"}
        </Button>
      </DialogFooter>
    </>
  );
}
