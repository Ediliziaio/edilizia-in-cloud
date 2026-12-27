/**
 * Scelta della commessa con ricerca, per collegare un ordine d'acquisto.
 *
 * Un Select piatto qui non funziona: le aziende vere hanno centinaia di
 * commesse. Si cerca per codice o descrizione, si vedono le ultime 20, e
 * c'e' sempre la voce "Acquisto generico" — perche' comprare senza commessa
 * (scorte di magazzino, attrezzatura) e' un caso legittimo, non un errore.
 */
import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronsUpDown, Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { BadgeGenerale, RigaAppartenenza } from "@/components/orders/generali/BadgeGerarchia";
import { COLONNE_GERARCHIA, conGenerali, eGenerale, raggruppaPerGenerale, type RigaGerarchia } from "@/lib/orders/generali/gerarchiaScelta";
import { PillolaStato } from "@/components/orders/PillolaStato";
import { useDebounce } from "@/hooks/useDebounce";
import { CLIENTE_COLLEGATO, filtriRicercaCommesse, nomeClienteCollegato, type ClienteCollegato } from "@/lib/orders/ricercaCommesse";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface CommessaScelta extends RigaGerarchia {
  id: string;
  order_code: string | null;
  description: string | null;
  client_name: string | null;
  work_address: string | null;
  current_status_id?: string | null;
}

const MASSIMO = 20;
const COLONNE = `id, order_code, description, client_name, work_address, current_status_id, ${CLIENTE_COLLEGATO}, ${COLONNE_GERARCHIA}`;

/** Il nome del cliente: quello scritto sulla commessa, altrimenti quello del cliente collegato. */
const conCliente = (riga: unknown): CommessaScelta => {
  const { customer, ...c } = riga as CommessaScelta & { customer?: ClienteCollegato };
  return { ...c, client_name: c.client_name?.trim() || nomeClienteCollegato(customer) };
};

/** Cliente in evidenza; per una generale, che nasce senza cliente, il suo nome. */
const titoloCommessa = (c: CommessaScelta) => (eGenerale(c) ? c.description || c.client_name : c.client_name || c.description)?.trim() || null;
const dettagliCommessa = (c: CommessaScelta, titolo: string | null) =>
  [...new Set([c.description, c.client_name, c.work_address].map(t => t?.trim()).filter(t => t && t !== titolo))].join(" · ");

interface Props {
  onSelection?: (commessa: CommessaScelta | null) => void;
  ariaLabel?: string;
  value: string | null;
  onChange: (orderId: string | null) => void;
  disabled?: boolean;
  /** Etichetta della scelta "nessuna commessa". */
  nessunaLabel?: string;
  /** La commessa va scelta: niente riga «nessuna commessa» in cima all'elenco. */
  obbligatoria?: boolean;
  /** Sotto il campo, i dati della commessa scelta: stato, commessa generale, lavoro e cantiere. */
  conDettagli?: boolean;
  className?: string;
}

/** Codice e nome delle generali delle figlie in elenco. */
async function leggiGenerali(ids: string[]) {
  const { data, error } = await supabase.from("orders").select("id, order_code, description").in("id", ids).is("deleted_at", null).eq("workflow_kind", "generale");
  if (error) throw error;
  return data ?? [];
}

/** Le commesse dentro alle generali in elenco. */
async function leggiFiglie(companyId: string, generali: string[]) {
  const { data, error } = await supabase.from("orders").select(COLONNE).eq("company_id", companyId).in("commessa_generale_id", generali).is("deleted_at", null).order("order_code").limit(100);
  if (error) throw error;
  return (data ?? []).map(conCliente);
}

export function CommessaCombobox({
  value,
  onChange,
  onSelection,
  ariaLabel,
  disabled,
  nessunaLabel: nessunaLabelProp,
  obbligatoria,
  conDettagli,
  className,
}: Props) {
  const tr = useT();
  const nessunaLabel = nessunaLabelProp ?? tr("Acquisto generico (senza commessa)");
  const { effectiveCompany } = useAuth();
  const [open, setOpen] = useState(false);
  const [ricerca, setRicerca] = useState("");
  const cercata = useDebounce(ricerca.trim(), 250);
  const qc = useQueryClient();

  const {
    data: elenco,
    isFetching,
    isError,
  } = useQuery({
    queryKey: ["commessa-combobox", effectiveCompany?.id, cercata],
    queryFn: async () => {
      let q = supabase
        .from("orders")
        .select(COLONNE)
        .eq("company_id", effectiveCompany!.id)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(MASSIMO);
      for (const condizione of await filtriRicercaCommesse(effectiveCompany!.id, cercata, ["order_code", "description", "client_name", "work_address"])) q = q.or(condizione);
      const { data, error } = await q;
      if (error) throw error;
      const trovate = (data ?? []).map(conCliente);
      // Una generale arriva con tutte le sue commesse, anche quelle fuori dalle ultime venti.
      const generali = trovate.filter(eGenerale).map(c => c.id);
      const figlie = generali.length ? await leggiFiglie(effectiveCompany!.id, generali) : [];
      const presenti = new Set(trovate.map(c => c.id));
      const righe = await conGenerali([...trovate, ...figlie.filter(c => !presenti.has(c.id))], leggiGenerali);
      return { righe, altre: trovate.length === MASSIMO };
    },
    enabled: !!effectiveCompany?.id && open,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });

  const commesse = elenco?.righe ?? [];
  const inRicerca = isFetching || cercata !== ricerca.trim();

  // Stessa chiave e stesse colonne dell'elenco Commesse: di solito è già in memoria.
  const { data: stati = [] } = useQuery({
    queryKey: ["order-statuses", effectiveCompany?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_statuses")
        .select("id, name, color, position, is_support_phase")
        .eq("company_id", effectiveCompany!.id)
        .order("position");
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!effectiveCompany?.id && (open || (!!conDettagli && !!value)),
    staleTime: 10 * 60 * 1000,
  });
  const statoDi = (c: CommessaScelta) => c.current_status_id ? stati.find(s => s.id === c.current_status_id) : undefined;
  const pillola = (c: CommessaScelta) => {
    const s = statoDi(c);
    return s?.name ? <PillolaStato colore={s.color ?? "#64748b"} className="max-w-[9rem] shrink-0">{s.name}</PillolaStato> : null;
  };

  // La commessa selezionata potrebbe non essere fra le 20 in lista: si carica
  // da sola per mostrare il codice giusto sul bottone.
  const { data: selezionata } = useQuery({
    queryKey: ["commessa-combobox-selezionata", effectiveCompany?.id, value],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select(COLONNE)
        .eq("id", value!)
        .eq("company_id", effectiveCompany!.id)
        .is("deleted_at", null)
        .single();
      if (error) throw error;
      const [conNome] = await conGenerali([conCliente(data)], leggiGenerali);
      return conNome;
    },
    enabled: !!value && !!effectiveCompany?.id,
    staleTime: 60_000,
  });

  const etichetta = value
    ? selezionata
      ? `${selezionata.order_code ?? tr("Commessa")}${selezionata.description ? ` — ${selezionata.description.length > 40 ? `${selezionata.description.slice(0, 40).trimEnd()}…` : selezionata.description}` : ""}${eGenerale(selezionata) ? ` (${tr("generale")})` : ""}`
      : tr("Commessa collegata")
    : nessunaLabel;

  const scegli = (c: CommessaScelta) => {
    qc.setQueryData(["commessa-combobox-selezionata", effectiveCompany?.id, c.id], c);
    onChange(c.id);
    onSelection?.(c);
    setOpen(false);
  };
  const righe = raggruppaPerGenerale(commesse);

  const campo = (
    <Popover open={open} onOpenChange={next => { setOpen(next); if (next) setRicerca(""); }}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel ?? tr("Commessa")}
          title={selezionata?.description ?? undefined}
          disabled={disabled}
          className={cn(
            "w-full justify-between font-normal",
            !value && "text-muted-foreground",
            className,
          )}
        >
          <span className="truncate">{etichetta}</span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[--radix-popover-trigger-width] min-w-[min(20rem,calc(100vw-1.5rem))] p-0"
        align="start"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={tr("Cerca codice, cliente o cantiere…")}
            value={ricerca}
            onValueChange={setRicerca}
          />
          <CommandList className="max-h-[min(24rem,calc(var(--radix-popover-content-available-height)-3.5rem))] overscroll-contain">
            {commesse.length === 0 && (
              <p role="status" className="px-3 py-3 text-sm text-muted-foreground">
                {inRicerca ? tr("Ricerca in corso…") : isError ? tr("Ricerca non disponibile. Riapri il menu per riprovare.") : tr("Nessuna commessa trovata.")}
              </p>
            )}
            <CommandGroup>
              {!obbligatoria && !ricerca.trim() && <CommandItem
                value="__nessuna__"
                onSelect={() => {
                  onChange(null);
                  onSelection?.(null);
                  setOpen(false);
                }}
              >
                <Package className="mr-2 h-4 w-4 text-slate-400" />
                <span className="text-slate-600">{nessunaLabel}</span>
                <Check
                  className={cn(
                    "ml-auto h-4 w-4",
                    value == null ? "opacity-100" : "opacity-0",
                  )}
                />
              </CommandItem>}
              {righe.map(({ riga: c, annidata }) => {
                const titolo = titoloCommessa(c);
                const dettagli = dettagliCommessa(c, titolo);
                const dentro = eGenerale(c) ? commesse.filter(f => f.commessa_generale_id === c.id).length : 0;
                return (
                <CommandItem
                  key={c.id}
                  className={cn("flex items-start gap-2 rounded-md", annidata && "ml-3 rounded-l-none border-l-2 border-indigo-200 dark:border-indigo-400/40")}
                  value={c.id}
                  onSelect={() => scegli(c)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <span title={titolo ?? undefined} className="min-w-0 flex-1 truncate font-medium text-foreground">{titolo ?? tr("Commessa")}</span>
                      <BadgeGenerale riga={c} />
                      {pillola(c)}
                    </span>
                    <span className="flex min-w-0 items-baseline gap-2 text-xs text-muted-foreground">
                      <span className="shrink-0 font-mono text-primary">{c.order_code ?? "—"}</span>
                      {dentro > 0 && <span className="shrink-0">{dentro === 1 ? tr("1 commessa") : tr("{n} commesse", { n: dentro })}</span>}
                      {dettagli && <span title={dettagli} className="min-w-0 truncate">{dettagli}</span>}
                    </span>
                    <RigaAppartenenza riga={c} nascondi={annidata} />
                  </span>
                  <Check
                    className={cn(
                      "mt-0.5 h-4 w-4 shrink-0",
                      value === c.id ? "opacity-100" : "opacity-0",
                    )}
                  />
                </CommandItem>
                );
              })}
            </CommandGroup>
            {elenco?.altre && <p className="border-t px-3 py-2 text-xs text-muted-foreground">{tr("Vedi solo le più recenti: scrivi per trovare le altre.")}</p>}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );

  if (!conDettagli) return campo;
  const dettagli = selezionata ? dettagliCommessa(selezionata, titoloCommessa(selezionata)) : "";
  return (
    <div className="min-w-0 space-y-2">
      {campo}
      {value && selezionata && (
        <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-white/15 dark:bg-white/5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-medium" title={titoloCommessa(selezionata) ?? undefined}>{titoloCommessa(selezionata) ?? tr("Commessa")}</span>
            <BadgeGenerale riga={selezionata} />
            {pillola(selezionata)}
          </div>
          <RigaAppartenenza riga={selezionata} />
          {dettagli && <p className="text-xs text-muted-foreground">{dettagli}</p>}
        </div>
      )}
    </div>
  );
}
