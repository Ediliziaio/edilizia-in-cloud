/**
 * Il dettaglio di una riga di «Da pagare» (22/12/2026): cos'è, a chi si paga, e quello che si può
 * correggere senza uscire dall'elenco. Non c'è un secondo modo di modificare: la data della
 * fattura passa da `ScadenzaAMano`, la nota da `NoteInterneFattura`, la scadenza scritta a mano
 * dalla sua finestra. L'importo non si tocca: è quello del documento.
 */
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Pencil } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { NoteInterneFattura } from "@/components/fatturazione/NoteInterneFattura";
import { ScadenzaAMano } from "@/components/fatturazione/ScadenzaAMano";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Scadenza } from "@/hooks/useScadenzario";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { GRUPPI_METODO, gruppoMetodo } from "@/lib/finance/metodoScadenza";
import { linkFonteScadenza } from "@/lib/finance/fontiScadenzario";
import { percheScadenzaNonModificabile } from "@/lib/finance/modificaScadenza";
import { formatCurrency } from "@/lib/formatters";
import { messaggioErroreOperazione } from "@/lib/operazioniPerRiga";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { dataIt } from "@/lib/scadenzario/esportaScadenzario";
import { origineRiga, type FatturaRiga, type RataRiga } from "@/lib/scadenzario/origineRiga";
import type { RigaRiba } from "@/lib/scadenzario/ribaFineMese";

const CAMPI = "id,numero_fattura,data_fattura,totale_documento,note_interne,piano_pagamento";

function useOrigine(companyId: string, r: RigaRiba) {
  const { cost_id: costId, fattura_ricevuta_id: fatturaId } = r.scadenza;
  return useQuery({
    queryKey: ["da-pagare-dettaglio", companyId, r.id, r.data, r.residuo, r.modalita],
    enabled: !!costId || !!fatturaId,
    // La nota si riapre com'è adesso, non com'era all'ultima apertura.
    gcTime: 0,
    queryFn: async () => {
      const base = supabase.from("fatture_ricevute").select(CAMPI).eq("company_id", companyId);
      const [fatture, rate] = await Promise.all([
        fatturaId ? base.eq("id", fatturaId).limit(1) : base.eq("company_cost_id", costId!).limit(2),
        costId ? supabase.from("rate_fornitori").select("numero,scadenza,importo,iban,stato,fattura_ricevuta_id").eq("company_id", companyId).eq("company_cost_id", costId).order("numero")
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (fatture.error) throw fatture.error;
      if (rate.error) throw rate.error;
      return origineRiga(r, (fatture.data ?? []) as unknown as FatturaRiga[], (rate.data ?? []) as unknown as RataRiga[]);
    },
  });
}

type CampoCosto = "due_date" | "payment_method";

/** Data e modalità di un costo senza rate stanno sul costo. */
function useSalvaCosto(companyId: string, costId: string, campo: CampoCosto, prima: string | null) {
  const t = useT();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (nuovo: string) => {
      // Se nel frattempo qualcuno l'ha cambiato non si sovrascrive.
      const q = supabase.from("company_costs").update((campo === "due_date" ? { due_date: nuovo } : { payment_method: nuovo })).eq("id", costId).eq("company_id", companyId);
      const { data: toccate, error } = await (prima === null ? q.is(campo, null) : q.eq(campo, prima)).select("id");
      if (error) throw error;
      if (!toccate?.length) throw new Error(t("La scadenza è cambiata o non hai il permesso di modificarla. Riapri l'elenco e riprova."));
    },
    onSuccess: () => { toast.success(t("Scadenza aggiornata")); refreshFinancialQueries(qc); },
    onError: e => toast.error(t("Scadenza non salvata"), { description: messaggioErroreOperazione(e, t("Riprova")) }),
  });
}

function DataDelCosto({ companyId, costId, data }: { companyId: string; costId: string; data: string }) {
  const t = useT();
  const [nuova, setNuova] = useState(data);
  const salva = useSalvaCosto(companyId, costId, "due_date", data || null);
  return <span className="flex items-center gap-1.5">
    <Input type="date" aria-label={t("Nuova scadenza")} value={nuova} disabled={salva.isPending} onChange={e => setNuova(e.target.value)} className="h-8 w-[140px] px-2 text-sm" />
    {nuova && nuova !== data && <Button type="button" size="sm" className="h-8" disabled={salva.isPending} onClick={() => salva.mutate(nuova)}>{t("Salva")}</Button>}
  </span>;
}

function SceltaModalita({ metodo, attesa, onScegli }: { metodo: string | null; attesa: boolean; onScegli: (v: string) => void }) {
  const t = useT();
  const scelte = GRUPPI_METODO.filter(m => m.value !== "non_indicata").map(m => ({ value: m.value as string, label: t(m.label) }));
  const gruppo = gruppoMetodo(metodo);
  return <OfficeSelect label={t("Modalità di pagamento")} value={gruppo && scelte.some(x => x.value === gruppo) ? gruppo : ""} disabled={attesa}
    options={[{ value: "", label: metodo && gruppo === "altro" ? metodo : t("Non indicata") }, ...scelte]} onValueChange={v => { if (v && v !== gruppo) onScegli(v); }} />;
}

function ModalitaDelCosto({ companyId, costId, metodo }: { companyId: string; costId: string; metodo: string | null }) {
  const salva = useSalvaCosto(companyId, costId, "payment_method", metodo);
  return <SceltaModalita metodo={metodo} attesa={salva.isPending} onScegli={v => salva.mutate(v)} />;
}

/** Gemella di `ScadenzaAMano`: cambia solo la rata indicata. */
function ModalitaDellaFattura({ fatturaId, rata, metodo }: { fatturaId: string; rata: number | null; metodo: string | null }) {
  const t = useT();
  const qc = useQueryClient();
  const salva = useMutation({
    mutationFn: async (nuovo: string) => {
      const { error } = await supabase.rpc("fattura_ricevuta_imposta_metodo" as never, { p_fattura_id: fatturaId, p_metodo: nuovo, p_rata: rata } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Modalità aggiornata"));
      for (const k of ["fattura-ricevuta-riepilogo", "fattura-ricevuta-metodo-rate", "fatture-ricevute"]) void qc.invalidateQueries({ queryKey: [k] });
      refreshFinancialQueries(qc);
    },
    onError: e => toast.error(t("Modalità non salvata"), { description: messaggioErroreOperazione(e, t("Riprova")) }),
  });
  return <SceltaModalita metodo={metodo} attesa={salva.isPending} onScegli={v => salva.mutate(v)} />;
}

export function DaPagareDettaglio({ companyId, riga: r, puoModificare, onApri, onModifica }: {
  companyId: string; riga: RigaRiba; puoModificare: boolean;
  onApri: (s: Scadenza) => void; onModifica?: (s: Scadenza) => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const s = r.scadenza;
  const origine = useOrigine(companyId, r);
  const o = origine.data;
  const attesa = origine.isLoading;
  const aMano = !!onModifica && !percheScadenzaNonModificabile(s);

  // La nota salvata qui deve finire anche nella colonna e nel file.
  const nota = o?.fattura ? o.fattura.note_interne ?? "" : undefined;
  const notaPrima = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (nota === undefined) return;
    if (notaPrima.current !== undefined && notaPrima.current !== nota) void qc.invalidateQueries({ queryKey: ["scadenzario", "da-pagare"] });
    notaPrima.current = nota;
  }, [nota, qc]);

  const voce = (nome: string, valore: React.ReactNode) => valore ? <div className="min-w-0">
    <dt className="text-xs text-muted-foreground">{nome}</dt><dd className="break-words text-sm">{valore}</dd></div> : null;
  const fonte = linkFonteScadenza(s);

  return <div className="grid gap-4 border-l-2 border-primary bg-muted/30 p-3 text-left lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
    <div className="min-w-0 space-y-3">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3">
        {voce(t("Fornitore"), r.controparte || t("Senza fornitore"))}
        {voce(t("Fattura"), [o?.fattura?.numero_fattura || r.numero, o?.fattura?.data_fattura && t("del {data}", { data: dataIt(o.fattura.data_fattura) })].filter(Boolean).join(" "))}
        {voce(t("Rata"), o?.rata && o.quanteRate > 1 && t("{n} di {tutte}", { n: o.rata, tutte: o.quanteRate }))}
        {voce(t("Totale fattura"), o?.fattura?.totale_documento != null && formatCurrency(Number(o.fattura.totale_documento)))}
        {voce(t("Importo della scadenza"), formatCurrency(r.importo))}
        {voce(t("Già pagato"), r.importo - r.residuo > 0.004 && formatCurrency(r.importo - r.residuo))}
        {voce(t("Modalità"), !(o?.modalita && puoModificare) && r.modalita)}
        {voce("IBAN", o?.iban && <span className="font-mono text-xs">{o.iban}</span>)}
        {voce(t("Cantiere"), r.cantiere)}
      </dl>
      {r.lavorazione && <p className="break-words text-sm"><span className="text-xs text-muted-foreground">{t("Lavorazione")}: </span>{r.lavorazione}</p>}
      <div className="flex flex-wrap gap-2">
        {(o?.fattura || s.fattura_ricevuta_id) ? <Button type="button" size="sm" variant="outline" className="gap-1.5 bg-background" onClick={() => onApri(s)}><FileText className="h-3.5 w-3.5" />{t("Apri la fattura")}</Button>
          : !attesa && fonte && <Button asChild size="sm" variant="outline" className="gap-1.5 bg-background"><Link to={fonte}><FileText className="h-3.5 w-3.5" />{t("Apri il costo")}</Link></Button>}
        {aMano && <Button type="button" size="sm" variant="outline" className="gap-1.5 bg-background" onClick={() => onModifica!(s)}><Pencil className="h-3.5 w-3.5" />{t("Modifica scadenza")}</Button>}
      </div>
    </div>
    <div className="min-w-0 space-y-3">
      {origine.isError && <p role="alert" className="text-sm text-destructive">{t("Non riesco a leggere la fattura.")}{" "}
        <button type="button" className="underline" onClick={() => void origine.refetch()}>{t("Riprova")}</button></p>}
      {attesa && <p role="status" className="text-sm text-muted-foreground">{t("Caricamento…")}</p>}
      <div>
        <p className="text-xs text-muted-foreground">{t("Scadenza")}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {o?.data === "costo" && puoModificare ? <DataDelCosto key={r.data} companyId={companyId} costId={s.cost_id!} data={r.data} /> : <>
            <strong>{r.data ? dataIt(r.data) : t("Senza data")}</strong>
            {o?.data === "fattura" && puoModificare && <ScadenzaAMano key={r.data} fatturaId={o.fattura!.id} rata={o.rata ?? undefined} scadenza={r.data || null} />}
          </>}
        </div>
        {o?.data === "ambigua" && puoModificare && <p className="mt-1 text-xs text-muted-foreground">{t("Questa scadenza ha più rate uguali o più fatture: data e modalità si cambiano dalla fattura.")}</p>}
      </div>
      {o?.modalita && puoModificare && <div className="max-w-[16rem]">
        <p className="mb-1 text-xs text-muted-foreground">{t("Modalità di pagamento")}</p>
        {o.modalita === "costo" ? <ModalitaDelCosto companyId={companyId} costId={s.cost_id!} metodo={s.payment_method} />
          : <ModalitaDellaFattura fatturaId={o.fattura!.id} rata={o.rata} metodo={s.payment_method} />}
      </div>}
      {o?.fattura ? <NoteInterneFattura tabella="fatture_ricevute" id={o.fattura.id} companyId={companyId} valore={o.fattura.note_interne}
        puoModificare={puoModificare} chiaviDaAggiornare={["da-pagare-dettaglio", "fatture-ricevute", "fattura-ricevuta-riepilogo"]} />
        : r.note && <div><p className="text-xs text-muted-foreground">{t("Note")}</p><p className="whitespace-pre-wrap break-words text-sm">{r.note}</p></div>}
    </div>
  </div>;
}
