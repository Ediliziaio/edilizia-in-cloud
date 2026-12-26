/**
 * «Collega a»: a chi appartiene un'attività (23/09/2026).
 *
 * Nella pagina Attività si poteva solo scrivere titolo e categoria: un'attività
 * «RICHIAMARE» con categoria «Opportunità» nasceva senza cliente e senza
 * opportunità, quindi non compariva né nella scheda del contatto né in quella
 * dell'opportunità (Elena, Ener Italia). Qui si sceglie a chi attaccarla,
 * cercando tra contatti e opportunità dell'azienda.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandList, CommandItem } from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { Check, ChevronsUpDown, Loader2, Target, User, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDebounce } from "@/hooks/useDebounce";
import { filtriRicercaContatti, filtriRicercaParole } from "@/lib/ricerca/ricercaContatti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface CollegamentoAttivita {
  tipo: "contatto" | "opportunita";
  id: string;
  etichetta: string;
  /** Contatto dell'opportunità: l'attività si vede anche nella sua scheda. */
  contactId?: string | null;
}

export function CollegaAttivitaPicker({
  companyId,
  valore,
  onChange,
  disabled,
  allowContacts = true,
  allowOpportunities = true,
  id,
  vuoto,
  icona,
}: {
  /** Davanti al nome, quando il campo non ha un'etichetta a fianco. */
  icona?: boolean;
  /** Cosa si legge finché non si è scelto niente. */
  vuoto?: string;
  companyId?: string | null;
  valore: CollegamentoAttivita | null;
  onChange: (v: CollegamentoAttivita | null) => void;
  allowContacts?: boolean;
  allowOpportunities?: boolean;
  disabled?: boolean;
  id?: string;
}) {
  const t = useT();
  const locked = disabled || (!allowContacts && !allowOpportunities) ||
    (valore?.tipo==="opportunita" && !allowOpportunities) || (valore?.tipo==="contatto" && !allowContacts);
  const [aperto, setAperto] = useState(false);
  const [ricerca, setRicerca] = useState("");
  // Una ricerca ogni 300 ms di pausa, non a ogni lettera.
  const ricercaRitardata = useDebounce(ricerca.trim(), 300);

  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["collegamento-attivita", companyId, allowContacts, allowOpportunities, ricercaRitardata],
    enabled: aperto && !!companyId,
    staleTime: 30_000,
    queryFn: async (): Promise<CollegamentoAttivita[]> => {
      const q = ricercaRitardata;

      let opp = supabase
        .from("marketing_opportunities")
        .select("id, name, contact_id")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(8);
      for (const filtro of filtriRicercaParole(q, ["name"])) opp = opp.or(filtro);

      // I contatti si cercano solo scrivendo: sono migliaia, un elenco a caso
      // non aiuta nessuno.
      let contatti = allowContacts && q
        ? supabase
            .from("marketing_contacts")
            .select("id, first_name, last_name, email")
            .eq("company_id", companyId!)
            .is("deleted_at", null)
            .limit(8)
        : null;
      if (contatti) for (const filtro of filtriRicercaContatti(q)) contatti = contatti.or(filtro);

      const [risOpp, risCont] = await Promise.all([allowOpportunities ? opp : null, contatti]);
      if (risOpp?.error) throw risOpp.error;
      if (risCont?.error) throw risCont.error;
      const opportunita: CollegamentoAttivita[] = (risOpp?.data ?? []).map((o) => ({
        tipo: "opportunita",
        id: o.id as string,
        etichetta: (o.name as string) || t("Opportunità senza nome"),
        contactId: (o.contact_id as string | null) ?? null,
      }));
      const persone: CollegamentoAttivita[] = (risCont?.data ?? []).map((c) => ({
        tipo: "contatto",
        id: c.id as string,
        etichetta: [c.first_name, c.last_name].filter(Boolean).join(" ") || (c.email as string) || t("Contatto"),
      }));
      return [...opportunita, ...persone];
    },
  });

  const risultati = data ?? [];
  const opportunita = risultati.filter((r) => r.tipo === "opportunita");
  const contatti = risultati.filter((r) => r.tipo === "contatto");

  return (
    <div className="flex items-center gap-1.5">
      <Popover open={aperto} onOpenChange={setAperto}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            id={id}
            aria-expanded={aperto}
            disabled={locked}
            className="h-9 w-full justify-between gap-2 px-3 font-normal"
          >
            {icona && <User size={15} aria-hidden className="shrink-0 text-muted-foreground" />}
            <span dir="auto" className={cn("truncate", icona && "flex-1 text-start", !valore && "text-muted-foreground")}>
              {valore ? valore.etichetta : vuoto ?? t("Cerca cliente o opportunità…")}
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[min(420px,calc(100vw-2rem))] p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput placeholder={t("Cerca cliente o opportunità…")} value={ricerca} onValueChange={setRicerca} />
            <CommandList className="max-h-64">
              {isError ? (
                <div role="alert" className="space-y-2 p-4 text-sm">
                  <p>{t("Non riesco a caricare clienti e opportunità.")}</p>
                  <Button type="button" size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
                    {isFetching ? t("Riprovo…") : t("Riprova")}
                  </Button>
                </div>
              ) : isFetching && risultati.length === 0 ? (
                <div role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> {t("Cerco…")}
                </div>
              ) : (
                <CommandEmpty>{t("Nessun risultato")}</CommandEmpty>
              )}
              {!isError && opportunita.length > 0 && (
                <CommandGroup heading={t("Opportunità")}>
                  {opportunita.map((o) => (
                    <CommandItem
                      key={`opp-${o.id}`}
                      value={`opp-${o.id}`}
                      onSelect={() => { onChange(o); setAperto(false); }}
                      className="gap-2"
                    >
                      <Check className={cn("h-4 w-4 shrink-0", valore?.id === o.id ? "opacity-100" : "opacity-0")} />
                      <Target className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate">{o.etichetta}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {!isError && contatti.length > 0 && (
                <CommandGroup heading={t("Clienti e contatti")}>
                  {contatti.map((c) => (
                    <CommandItem
                      key={`cont-${c.id}`}
                      value={`cont-${c.id}`}
                      onSelect={() => { onChange(c); setAperto(false); }}
                      className="gap-2"
                    >
                      <Check className={cn("h-4 w-4 shrink-0", valore?.id === c.id ? "opacity-100" : "opacity-0")} />
                      <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate">{c.etichetta}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {valore && !locked && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9 shrink-0 text-muted-foreground"
          title={t("Togli il collegamento")}
          aria-label={t("Togli il collegamento")}
          onClick={() => onChange(null)}
        >
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

/** Etichetta breve del collegamento di un'attività, per le righe dell'elenco. */
export function etichettaCollegamento(task: {
  contatto?: { first_name?: string | null; last_name?: string | null } | null;
  opportunita?: { name?: string | null } | null;
}): { testo: string; icona: "contatto" | "opportunita" } | null {
  const nomeOpp = task.opportunita?.name?.trim();
  if (nomeOpp) return { testo: nomeOpp, icona: "opportunita" };
  const nome = [task.contatto?.first_name, task.contatto?.last_name].filter(Boolean).join(" ").trim();
  if (nome) return { testo: nome, icona: "contatto" };
  return null;
}
