import { ConfermaContoFattura } from "@/components/fatturazione/ConfermaContoFattura";
/** Il conto generale usa il piano aziendale; le categorie storiche restano valide senza riscritture. */
import { useState } from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Check, ChevronsUpDown } from "lucide-react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { useContoGeneraleFattura } from "@/hooks/useContoGeneraleFattura";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { CATEGORIE_DI_BASE, contiDaCreare } from "@/lib/fatturazione/contoPerRiga";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

/** La voce in fondo al menu: non è un conto, apre il campo per scriverne uno nuovo. */
const VOCE_NUOVO = "__nuovo_conto__";

/** Quella che il database usa quando nessuno ha scelto (contabilizza_fattura_ricevuta). */
export const CATEGORIA_PREDEFINITA = "materiali";

// Le categorie di base stanno in lib/fatturazione/contoPerRiga (le usa anche il conto per riga).
export { CATEGORIE_DI_BASE };

interface ContoDiCostoProps {
  companyId: string; fatturaId: string; costoId: string | null; attuale: string | null; onCambiato: () => void; readOnly?: boolean;
}

export function ContoDiCosto(props: ContoDiCostoProps) {
  return <ContoDiCostoCorrente key={`${props.companyId}:${props.fatturaId}`} {...props} />;
}

function ContoDiCostoCorrente(props: ContoDiCostoProps) {
  const t = useT();
  const { contesto } = useContoGeneraleFattura(props.companyId, props.fatturaId);
  const [aperto, setAperto] = useState(false);
  const [scelta, setScelta] = useState<string | null>(null);
  if (contesto.isPending) return <Button variant="outline" className="h-7 text-xs" disabled>{t("Caricamento…")}</Button>;
  if (contesto.isError || !contesto.data) return <div className="flex items-center gap-2 text-xs"><span role="alert">{t("Piano dei conti non caricato")}</span><Button variant="link" size="sm" onClick={() => void contesto.refetch()}>{t("Riprova")}</Button></div>;
  const d = contesto.data;
  if (!d.contabilita_attiva && d.conto_generale_id) return <span title={`${t("Storico")} · ${t("Piano dei conti")}`}>{d.conto_effettivo ? `${d.conto_effettivo.codice} · ${d.conto_effettivo.descrizione}` : props.attuale || t("Non indicato")}</span>;
  if (!d.contabilita_attiva) return props.readOnly || !d.modificabile ? <span>{props.attuale || t("Non indicato")}</span> : <CategoriaStorica {...props} />;
  const corrente = d.conto_effettivo;
  const etichetta = corrente ? `${corrente.codice} · ${corrente.descrizione}` : d.categoria_storica || t("Non indicato");
  if (props.readOnly) return <span>{etichetta}</span>;
  const scegli = (id: string) => {
    setAperto(false);
    setScelta(id);
  };
  return <div className="space-y-1">{scelta && d.conti.find(c => c.id === scelta) && <ConfermaContoFattura companyId={props.companyId} fatturaId={props.fatturaId} conto={d.conti.find(c => c.id === scelta)!} onClose={() => setScelta(null)} onSaved={changed => { setScelta(null); if (changed) { props.onCambiato(); toast.success(t("Conto di costo salvato")); } }} />}<Popover open={aperto} onOpenChange={setAperto}><PopoverTrigger asChild>
    <Button variant="outline" role="combobox" aria-label={t("Conto di costo")} aria-expanded={aperto} disabled={!d.modificabile || d.conti.length === 0} title={etichetta} className="h-7 max-w-full justify-between gap-2 text-xs font-normal">
      <span className="truncate">{etichetta}</span><ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
    </Button>
  </PopoverTrigger><PopoverPrimitive.Content align="start" sideOffset={4} className="z-50 w-[min(30rem,calc(100vw-2rem))] rounded-md border bg-popover p-0 text-popover-foreground shadow-md outline-none">
    <Command><CommandInput placeholder={t("Cerca codice o descrizione…")} /><CommandList className="max-h-72"><CommandEmpty>{t("Nessun risultato")}</CommandEmpty><CommandGroup>
      {d.conti.map(c => <CommandItem key={c.id} value={`${c.codice} ${c.descrizione}`} onSelect={() => scegli(c.id)} className="text-xs"><Check className={`mr-2 h-3.5 w-3.5 shrink-0 ${corrente?.id === c.id ? "opacity-100" : "opacity-0"}`} /><span className="mr-2 font-mono text-muted-foreground">{c.codice}</span>{c.descrizione}</CommandItem>)}
    </CommandGroup></CommandList></Command>
  </PopoverPrimitive.Content></Popover>{d.conti.length === 0 ? <p className="text-xs text-muted-foreground">{t("Se il conto non c'è, crealo in Piano dei conti (sotto il suo mastro) e torna qui.")}</p> : null}</div>;
}

function CategoriaStorica({ companyId, fatturaId, costoId, attuale, onCambiato }: {
  companyId: string;
  fatturaId: string;
  costoId: string | null;
  attuale: string | null;
  onCambiato: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const { data: categorie = [] } = useQuery({
    queryKey: queryKeys.costCategories.list(companyId),
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.from("cost_categories").select("*").eq("company_id", companyId).order("name");
      if (error) throw error;
      return (data ?? []) as Array<{ name: string }>;
    },
  });

  const proprie = categorie.map((c) => c.name).filter(Boolean);

  const cambia = useMutation({
    mutationFn: async (categoria: string) => {
      const { error } = costoId
        ? await supabase.from("company_costs").update({ category: categoria }).eq("id", costoId).eq("company_id", companyId)
        : await supabase.from("fatture_ricevute").update({ categoria_ai: categoria, conto_costo_origine: "manuale" })
          .eq("id", fatturaId).eq("company_id", companyId);
      if (error) throw error;
      // La contabilità generale segue: niente da fare se la fattura non c'è ancora.
      const { data, error: errGiornale } = await (supabase as unknown as {
        rpc: (fn: string, args: Record<string, unknown>) => Promise<{
          data: { stornate?: number; esito?: { fatture_ricevute?: number; errori?: string[] } } | null;
          error: { message: string } | null;
        }>;
      }).rpc("contabilita_riregistra_documento", { p_company: companyId, p_documento: fatturaId, p_motivo: `Conto di costo cambiato in «${categoria}»` });
      const stornate = data?.stornate ?? 0;
      // Dal 20290210150000 storno e scrittura nuova sono tutto o niente: se la nuova non nasce
      // (mese chiuso, conto mancante) arriva un errore e la scrittura di prima resta. Il controllo
      // sull'esito resta per la versione precedente della funzione.
      const nonRifatta = stornate > 0 && (data?.esito?.fatture_ricevute ?? 0) === 0;
      return { stornate, nonRifatta, motivo: data?.esito?.errori?.[0] ?? null, errGiornale: errGiornale?.message ?? null };
    },
    onSuccess: ({ stornate, nonRifatta, motivo, errGiornale }, categoria) => {
      toast.success(costoId ? t("Conto di costo cambiato in «{categoria}»", { categoria: String(categoria ?? "") }) : t("Conto di costo salvato: «{categoria}», si userà alla contabilizzazione", { categoria: String(categoria ?? "") }), {
        description: stornate > 0 && !nonRifatta ? t("Anche la contabilità generale: la scrittura è stata stornata e rifatta col conto nuovo.") : undefined,
      });
      if (nonRifatta) {
        toast.warning(t("Contabilità generale: scrittura stornata ma non rifatta"), {
          description: `${motivo ? `${motivo}. ` : ""}${t("Risolto il motivo, «Genera dai documenti» in Contabilità generale la registra di nuovo.")}`,
          duration: 12000,
        });
      } else if (errGiornale) {
        toast.warning(t("Conto salvato · contabilità generale da aggiornare"), {
          description: /Accesso negato/.test(errGiornale)
            ? t("Il conto è salvato sulla fattura. Se usate la contabilità generale, la sua scrittura la rifà chi ne ha il permesso: avvisalo.")
            : errGiornale,
          duration: 12000,
        });
      }
      onCambiato();
      void qc.invalidateQueries({ queryKey: ["contabilita-generale", companyId] });
    },
    onError: (e) => toast.error(t("Conto di costo non cambiato"), { description: messaggioErrore(e) }),
  });

  // Un conto che non c'è: si scrive qui, senza passare dalle impostazioni (16/11/2026).
  const [nuovo, setNuovo] = useState<string | null>(null);
  const aggiungi = useMutation({
    mutationFn: async (nome: string) => {
      const righe = contiDaCreare(nome, proprie);
      // Scritto un conto che c'è già (anche con altre maiuscole), si usa quello che c'è.
      const gia = [...proprie, ...(proprie.length === 0 ? CATEGORIE_DI_BASE : [])]
        .find((c) => c.trim().toLowerCase() === nome.trim().toLowerCase());
      if (righe.length > 0) {
        const { error } = await supabase.from("cost_categories").insert(righe.map((name) => ({ company_id: companyId, name })));
        if (error) throw error;
        await qc.invalidateQueries({ queryKey: queryKeys.costCategories.list(companyId) });
      }
      return gia ?? nome.trim();
    },
    onSuccess: (nome) => { setNuovo(null); cambia.mutate(nome); },
    onError: (e) => toast.error(t("Conto non aggiunto"), {
      description: e instanceof Error && /permission|policy|row-level/i.test(e.message)
        ? t("Per creare un conto di costo serve il permesso Costi o Gestione acquisti.")
        : messaggioErrore(e),
    }),
  });

  // Il conto appena scelto si vede subito: prima restava quello vecchio finché la fattura non si
  // rileggeva, e sembrava che il cambio non fosse passato.
  const valore = (cambia.isSuccess ? cambia.variables : null) ?? attuale ?? CATEGORIA_PREDEFINITA;
  const nomi = Array.from(new Set([...(proprie.length > 0 ? proprie : CATEGORIE_DI_BASE), valore]));

  if (nuovo !== null) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Input autoFocus value={nuovo} onChange={(e) => setNuovo(e.target.value)} placeholder={t("Nome del conto, per esempio Leasing")}
          className="h-7 w-56 text-xs" aria-label={t("Nome del conto di costo nuovo")}
          onKeyDown={(e) => { if (e.key === "Enter" && nuovo.trim()) aggiungi.mutate(nuovo); if (e.key === "Escape") setNuovo(null); }} />
        <Button size="sm" className="h-7 text-xs" disabled={!nuovo.trim() || aggiungi.isPending} onClick={() => aggiungi.mutate(nuovo)}>
          {aggiungi.isPending ? t("Aggiungo…") : t("Aggiungi")}
        </Button>
        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setNuovo(null)}>{t("Annulla")}</Button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={valore} onValueChange={(v) => { if (v === VOCE_NUOVO) setNuovo(""); else if (v !== valore) cambia.mutate(v); }} disabled={cambia.isPending}>
        <SelectTrigger className="h-7 w-auto min-w-[10rem] text-xs" aria-label={t("Conto di costo")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {nomi.map((n) => (
            <SelectItem key={n} value={n}>{n}</SelectItem>
          ))}
          <SelectItem value={VOCE_NUOVO}>{t("+ Nuovo conto di costo…")}</SelectItem>
        </SelectContent>
      </Select>
      {!attuale ? <span className="text-xs text-muted-foreground">{t("predefinito, nessuno l'ha scelto")}</span> : null}
    </div>
  );
}
