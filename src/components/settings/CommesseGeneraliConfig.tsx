// src/components/settings/CommesseGeneraliConfig.tsx
// Impostazioni → Commesse generali: che commesse crea l'azienda. Spento = la scelta non compare in «Nuova commessa»;
// quelle già create restano visibili e si possono ancora usare. Una riga per tipo, con sotto le sue commesse.
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Building2, KeyRound, Landmark, Plus, ShoppingCart, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { NuovaGeneraleDialog } from "@/components/orders/generali/NuovaGeneraleDialog";
import { SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { messaggioGenerale, useImpostazioniCommesseGenerali } from "@/hooks/useCommesseGenerali";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { DEFINIZIONI_MODELLI, MODELLI_GENERALE, isModelloGenerale, type ModelloGenerale } from "@/lib/orders/commesseGenerali";
import { cn } from "@/lib/utils";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

interface GeneraleElenco { id: string; codice: string | null; nome: string | null; modello: ModelloGenerale }

/** Le commesse generali dell'azienda, dalla più recente. */
function useGeneraliAzienda() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery({
    queryKey: ["commesse-generali-per-modello", companyId],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async (): Promise<GeneraleElenco[]> => {
      const { data, error } = await db.from("commesse_generali").select("order_id, modello, created_at").eq("company_id", companyId!).order("created_at", { ascending: false });
      if (error) throw error;
      const righe = (data ?? []) as { order_id: string; modello: unknown }[];
      if (righe.length === 0) return [];
      const { data: ordini, error: e2 } = await db.from("orders").select("id, order_code, description").is("deleted_at", null).in("id", righe.map((r) => r.order_id));
      if (e2) throw e2;
      const vive = new Map(((ordini ?? []) as { id: string; order_code: string | null; description: string | null }[]).map((o) => [o.id, o]));
      return righe.flatMap((r) => {
        const o = vive.get(r.order_id);
        return o && isModelloGenerale(r.modello) ? [{ id: o.id, codice: o.order_code, nome: o.description, modello: r.modello }] : [];
      });
    },
  });
}

const ICONE: Record<ModelloGenerale, LucideIcon> = { appalto: Landmark, sviluppo: Building2, compravendita: KeyRound };
/** Quante commesse si elencano sotto ogni tipo: le altre stanno nell'elenco delle commesse. */
const IN_VISTA = 3;

/** Una scelta: icona, cosa vuol dire, interruttore; sotto, quello che la riguarda. */
function Riga({ id, icona: Icona, titolo, descrizione, acceso, disabled, onCambia, children }: {
  id: string; icona: LucideIcon; titolo: string; descrizione: string; acceso: boolean; disabled: boolean; onCambia: (v: boolean) => void; children?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", acceso ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
        <Icona className="h-4 w-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <label id={`${id}-titolo`} htmlFor={id} className="text-sm font-medium leading-snug">{titolo}</label>
            <p id={`${id}-descrizione`} className="mt-0.5 text-xs text-muted-foreground">{descrizione}</p>
          </div>
          <Switch id={id} aria-describedby={`${id}-descrizione`} checked={acceso} disabled={disabled} onCheckedChange={onCambia} />
        </div>
        {children}
      </div>
    </div>
  );
}

export default function CommesseGeneraliConfig({ puoModificare, evidenziata = false }: { puoModificare: boolean; evidenziata?: boolean }) {
  const t = useT();
  const { modelli, disponibile, isLoading, refetch, salva, commessaCliente, salvaCommessaCliente } = useImpostazioniCommesseGenerali();
  const { data: generali, isError: generaliNonLette, refetch: rileggiGenerali } = useGeneraliAzienda();
  const permissions = usePermissions();
  const isMobile = useIsMobile();
  // Appena acceso un tipo si può creare la prima generale da qui, senza cercare dove.
  const puoCreare = !!permissions.canEditOrders && !isMobile;
  const [nuova, setNuova] = useState<ModelloGenerale | null>(null);

  const cambia = (m: ModelloGenerale, acceso: boolean) => {
    const scelti = acceso ? [...modelli, m] : modelli.filter((x) => x !== m);
    salva.mutate(scelti, {
      onSuccess: () => toast.success(acceso ? t("«{nome}» è attivo", { nome: t(DEFINIZIONI_MODELLI[m].nome) }) : t("«{nome}» è spento", { nome: t(DEFINIZIONI_MODELLI[m].nome) })),
      onError: (e) => toast.error(messaggioGenerale(e, "questa impostazione")),
    });
  };
  const cambiaCliente = (attiva: boolean) => {
    salvaCommessaCliente.mutate(attiva, {
      onSuccess: () => toast.success(attiva ? t("«Commessa cliente» è attiva") : t("«Commessa cliente» è spenta")),
      onError: (e) => toast.error(messaggioGenerale(e, "questa impostazione")),
    });
  };

  // Una scelta accesa deve restare, altrimenti non si potrebbe più creare niente: il database lo rifiuta, qui non si offre.
  const unicaScelta = modelli.length + (commessaCliente ? 1 : 0) === 1;
  const fermo = !puoModificare || salva.isPending || salvaCommessaCliente.isPending;
  const notaUnica = <p className="mt-1 text-xs text-muted-foreground">{t("È l'unica accesa: per spegnerla accendine prima un'altra.")}</p>;

  return (
    <SezioneImpostazione
      id="tipi"
      titolo={t("Quali commesse crei?")}
      descrizione={t("Quello che spegni non compare più in «Nuova commessa». Le commesse già create restano.")}
      evidenziata={evidenziata}
    >
      {isLoading ? (
        <div className="space-y-3 p-4" aria-busy="true">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
      ) : !disponibile ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
          {t("Non riesco a leggere queste scelte. Non è cambiato niente.")}
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button>
        </div>
      ) : (<>
        <Riga
          id="commessa-cliente-attiva"
          icona={ShoppingCart}
          titolo={t("Commessa cliente")}
          descrizione={t("Un lavoro per un cliente, privato o azienda. Spegnila se non fai lavori così.")}
          acceso={commessaCliente}
          disabled={fermo || (commessaCliente && unicaScelta)}
          onCambia={cambiaCliente}
        >
          {commessaCliente && unicaScelta && notaUnica}
        </Riga>

        <div className="bg-muted/40 px-4 py-2">
          <h3 className="text-sm font-medium">{t("Commesse generali")}</h3>
          <p className="text-xs text-muted-foreground">{t("Raccolgono più commesse e ne sommano i numeri.")}</p>
        </div>

        {MODELLI_GENERALE.map((m) => {
          const def = DEFINIZIONI_MODELLI[m];
          const acceso = modelli.includes(m);
          const sue = (generali ?? []).filter((g) => g.modello === m);
          return (
            <Riga key={m} id={`modello-generale-${m}`} icona={ICONE[m]} titolo={t(def.nome)} descrizione={t(def.perChi)} acceso={acceso}
              disabled={fermo || (acceso && unicaScelta)} onCambia={(v) => cambia(m, v)}>
              {acceso && unicaScelta && notaUnica}
              {sue.length > 0 && (
                <ul className="-mx-2 mt-1.5">
                  {sue.slice(0, IN_VISTA).map((g) => (
                    <li key={g.id}>
                      <Link to={`/azienda/ordini/${g.id}`} className="flex min-h-10 min-w-0 items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted sm:min-h-8">
                        {g.codice && <span className="shrink-0 text-xs text-muted-foreground">{g.codice}</span>}
                        <span className="min-w-0 truncate">{g.nome ?? t("Commessa generale")}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {sue.length > IN_VISTA && (
                <p className="text-xs text-muted-foreground">{t("e altre {n}", { n: String(sue.length - IN_VISTA) })}</p>
              )}
              {acceso && puoCreare && (
                <Button type="button" size="sm" variant="outline" className="mt-1.5 h-8" aria-describedby={`modello-generale-${m}-titolo`} onClick={() => setNuova(m)}>
                  <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> {!generali ? t("Crea") : sue.length > 0 ? t("Creane un'altra") : t("Crea la prima")}
                </Button>
              )}
            </Riga>
          );
        })}

        {generaliNonLette && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            {t("Non riesco a leggere le commesse generali che hai già.")}
            <Button type="button" size="sm" variant="outline" onClick={() => void rileggiGenerali()}>{t("Riprova")}</Button>
          </div>
        )}
        {!!generali?.length && (
          <div className="px-2 py-1.5">
            <Button asChild size="sm" variant="ghost" className="h-10 px-2 sm:h-8">
              <Link to="/azienda/ordini?generali=solo&anno=all">{t("Vedi tutte le commesse generali")} <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" /></Link>
            </Button>
          </div>
        )}
      </>)}

      {puoCreare && (
        <NuovaGeneraleDialog
          open={nuova !== null}
          onOpenChange={(aperta) => { if (!aperta) setNuova(null); }}
          modelli={modelli}
          iniziale={nuova}
        />
      )}
    </SezioneImpostazione>
  );
}
