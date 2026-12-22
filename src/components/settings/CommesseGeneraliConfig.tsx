// src/components/settings/CommesseGeneraliConfig.tsx
// Impostazioni → Tipi di commessa: che commesse crea l'azienda. Spento = la scelta non compare in «Nuova commessa»;
// quelle già create restano e si possono ancora usare. L'elenco delle commesse sta in Commesse, non qui.
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Building, Building2, HardHat, KeyRound, Landmark, ShoppingCart, Warehouse, Wrench, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { useAppaltatoreModuleEnabled } from "@/hooks/useAppaltatoreModule";
import { messaggioGenerale, useImpostazioniCommesseGenerali } from "@/hooks/useCommesseGenerali";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { DEFINIZIONI_MODELLI, MODELLI_GENERALE, modelliAMano, type ModelloGenerale } from "@/lib/orders/commesseGenerali";
import { cn } from "@/lib/utils";

const ICONE: Record<ModelloGenerale, LucideIcon> = { appalto: Landmark, sviluppo: Building2, compravendita: KeyRound, manutenzione: Wrench, condominio: Building };
/** Una scelta: icona, cosa vuol dire e, a destra, l'interruttore (o lo stato, se non si accende da qui). */
function Riga({ id, icona: Icona, titolo, descrizione, nota, acceso, comando }: {
  id: string; icona: LucideIcon; titolo: string; descrizione: string; nota?: string | false; acceso: boolean; comando: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", acceso ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
        <Icona className="h-4 w-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="text-sm font-medium leading-snug">{titolo}</label>
        <p id={`${id}-descrizione`} className="mt-0.5 text-xs text-muted-foreground">{descrizione}</p>
        {nota && <p className="mt-1 text-xs font-medium">{nota}</p>}
      </div>
      {comando}
    </div>
  );
}

const Gruppo = ({ titolo }: { titolo: string }) => <h3 className="bg-muted/40 px-4 py-1.5 text-xs font-medium text-muted-foreground">{titolo}</h3>;

export default function CommesseGeneraliConfig({ puoModificare, evidenziata = false }: { puoModificare: boolean; evidenziata?: boolean }) {
  const t = useT();
  const { modelli, disponibile, isLoading, refetch, salva, commessaCliente, salvaCommessaCliente, commessaInterna, salvaCommessaInterna } = useImpostazioniCommesseGenerali();
  // Il «Lavoro per appaltatore» lo accende l'assistenza, azienda per azienda: qui si dice solo che c'è.
  const appaltatore = useAppaltatoreModuleEnabled();

  const cambia = (m: ModelloGenerale, acceso: boolean) => {
    const scelti = acceso ? [...modelli, m] : modelli.filter((x) => x !== m);
    salva.mutate(scelti, {
      onSuccess: () => toast.success(acceso ? t("«{nome}» ora è in «Nuova commessa»", { nome: t(DEFINIZIONI_MODELLI[m].nome) }) : t("«{nome}» è spento", { nome: t(DEFINIZIONI_MODELLI[m].nome) })),
      onError: (e) => toast.error((e as { message?: string }).message === "Scelta non valida."
        ? t("«{nome}» arriva con il prossimo aggiornamento.", { nome: t(DEFINIZIONI_MODELLI[m].nome) })
        : messaggioGenerale(e, "questa impostazione")),
    });
  };
  const cambiaCliente = (attiva: boolean) => {
    salvaCommessaCliente.mutate(attiva, {
      onSuccess: () => toast.success(attiva ? t("«{nome}» ora è in «Nuova commessa»", { nome: t("Commessa cliente") }) : t("«Commessa cliente» è spenta")),
      onError: (e) => toast.error(messaggioGenerale(e, "questa impostazione")),
    });
  };

  const cambiaInterna = (attiva: boolean) => {
    salvaCommessaInterna.mutate(attiva, {
      onSuccess: () => toast.success(attiva ? t("«{nome}» ora è in «Nuova commessa»", { nome: t("Commessa interna") }) : t("«{nome}» è spento", { nome: t("Commessa interna") })),
      onError: (e) => toast.error((e as { code?: string }).code === "PGRST202"
        ? t("«{nome}» arriva con il prossimo aggiornamento.", { nome: t("Commessa interna") })
        : messaggioGenerale(e, "questa impostazione")),
    });
  };

  // La commessa interna da sola non basta: resterebbe un'azienda che non può aprire un lavoro per un cliente.
  // Una scelta accesa deve restare, altrimenti non si potrebbe più creare niente: il database lo rifiuta, qui non si offre.
  const unicaScelta = modelli.length + (commessaCliente ? 1 : 0) === 1;
  const fermo = !puoModificare || salva.isPending || salvaCommessaCliente.isPending || salvaCommessaInterna.isPending;
  const notaUnica = t("Deve restare accesa almeno una tra commessa cliente e commesse generali.");

  const generale = (m: ModelloGenerale) => {
    const def = DEFINIZIONI_MODELLI[m];
    const acceso = modelli.includes(m);
    const id = `modello-generale-${m}`;
    return (
      <Riga key={m} id={id} icona={ICONE[m]} titolo={t(def.nome)} descrizione={t(def.perChi)} nota={acceso && unicaScelta && notaUnica} acceso={acceso}
        comando={<Switch id={id} aria-describedby={`${id}-descrizione`} checked={acceso} disabled={fermo || (acceso && unicaScelta)} onCheckedChange={(v) => cambia(m, v)} />} />
    );
  };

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
        <Gruppo titolo={t("Per un cliente")} />
        <Riga
          id="commessa-cliente-attiva"
          icona={ShoppingCart}
          titolo={t("Commessa cliente")}
          descrizione={t("Un lavoro per un cliente, privato o azienda. Spegnila se non fai lavori così.")}
          nota={commessaCliente && unicaScelta && notaUnica}
          acceso={commessaCliente}
          comando={<Switch id="commessa-cliente-attiva" aria-describedby="commessa-cliente-attiva-descrizione" checked={commessaCliente}
            disabled={fermo || (commessaCliente && unicaScelta)} onCheckedChange={cambiaCliente} />}
        />
        {appaltatore && (
          <Riga
            id="lavoro-appaltatore"
            icona={HardHat}
            titolo={t("Lavoro per appaltatore")}
            descrizione={t("Solo manodopera, per conto di un'altra impresa. Per toglierlo scrivi all'assistenza.")}
            acceso
            comando={<output id="lavoro-appaltatore" className="shrink-0 text-xs text-muted-foreground">{t("Attivo")}</output>}
          />
        )}

        <Gruppo titolo={t("Più lavori insieme")} />
        {MODELLI_GENERALE.filter((m) => !DEFINIZIONI_MODELLI[m].immobiliare).map(generale)}

        <Gruppo titolo={t("Per te")} />
        <Riga
          id="commessa-interna-attiva"
          icona={Warehouse}
          titolo={t("Commessa interna")}
          descrizione={t("Un lavoro per la tua azienda: capannone, showroom, magazzino. Senza cliente e senza prezzo.")}
          acceso={commessaInterna}
          comando={<Switch id="commessa-interna-attiva" aria-describedby="commessa-interna-attiva-descrizione" checked={commessaInterna} disabled={fermo} onCheckedChange={cambiaInterna} />}
        />
        {MODELLI_GENERALE.filter((m) => DEFINIZIONI_MODELLI[m].immobiliare).map(generale)}

        {modelliAMano(modelli).length > 0 && (
          <div className="px-2 py-1.5">
            <Button asChild size="sm" variant="ghost" className="h-10 px-2 sm:h-8">
              <Link to="/azienda/impostazioni/cartelle-documenti#documenti-generali">{t("Scegli i documenti richiesti")} <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" /></Link>
            </Button>
          </div>
        )}
      </>)}

    </SezioneImpostazione>
  );
}
