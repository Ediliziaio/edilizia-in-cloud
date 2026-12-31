/**
 * Una campagna aperta (25/12/2026): come va, chi ha portato, com'è fatta. In alto un pulsante solo, quello che serve adesso.
 * Prima erano cinque schede coi nomi inglesi di Facebook, un punteggio «prontezza» e due conti diversi degli stessi numeri.
 */
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Megaphone, MessageCircleQuestion, Pause, Pencil, Play, Rocket, ShieldCheck, Trash2, ArrowLeft } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { TestataConSezioni, TestataScheda } from "@/components/orders/TestataScheda";
import type { DatiNuovo } from "@/components/shared/TestataTelefono";
import { StatoPill } from "@/components/orders/TabellaCommessa";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { DaFareAdesso, type CosaDaFare } from "@/components/marketing/DaFareAdesso";
import type { useNumeriInserzioni } from "@/hooks/useNumeriInserzioni";
import { supabase } from "@/integrations/supabase/client";
import type { CampagnaDaContare } from "@/lib/ads/numeriInserzioni";
import { spiegaErroreFacebook } from "@/lib/ads/erroriFacebook";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { DOVE, STATI_CAMPAGNA, type CampagnaElenco } from "./CampagneHome";
import { ConfermaSpesa, type AzioneDiSpesa } from "./ConfermaSpesa";
import { euroCent } from "./euroCent";
import { ContattiCampagna, RisultatiCampagna, useContattiCampagna } from "./RisultatiCampagna";

/** Una cosa che ferma la creazione su Facebook, e dove si rimedia. */
export interface Mancanza { testo: string; fare: "collega" | "modifica" | "impostazioni" | "ok" }

export interface CampagnaAperta extends CampagnaElenco {
  offerta: string;
  zona: string;
  raggioKm: number | null;
  eta: string;
  privacy: string;
  pagina: string | null;
  testi: string[];
  fotoIds: string[];
  pubblici: { id: string; nome: string; budgetCent: number }[];
}

type Vista = "risultati" | "contatti" | "fatta";

function Riga({ nome, children }: { nome: string; children: ReactNode }) {
  return <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-3"><dt className="shrink-0 text-muted-foreground sm:w-40">{nome}</dt><dd className="min-w-0 flex-1 break-words">{children || "—"}</dd></div>;
}

export function DettaglioCampagna({ companyId, companyName, campagna: c, campagne, numeri, mancanze, puoDecidere, conto, limiteMeseCent, onIndietro, onModifica, onDuplica, onElimina, onStato, onCrea, onChiediOk, onApprova, onCollega, onAggiorna, aggiornamento, onConsiglio }: {
  companyId?: string; companyName: string;
  campagna: CampagnaAperta;
  campagne: readonly CampagnaDaContare[];
  numeri: ReturnType<typeof useNumeriInserzioni>;
  mancanze: Mancanza[];
  puoDecidere: boolean;
  conto?: string | null;
  limiteMeseCent: number;
  onIndietro: () => void;
  onModifica: () => void;
  onDuplica: () => Promise<void>;
  onElimina: () => Promise<void>;
  onStato: (azione: "avvia" | "pausa") => Promise<boolean>;
  onCrea: () => Promise<boolean>;
  onChiediOk: () => Promise<boolean>;
  onApprova: () => Promise<boolean>;
  onCollega: () => void;
  onAggiorna?: () => void;
  aggiornamento?: boolean;
  onConsiglio?: () => void;
}) {
  const t = useT();
  const contare = campagne.find((x) => x.id === c.id);
  const suFacebook = !!c.codice;
  const [vista, setVista] = useState<Vista>(suFacebook ? "risultati" : "fatta");
  const [azione, setAzione] = useState<AzioneDiSpesa | null>(null);
  const [elimina, setElimina] = useState(false);
  const [lavoro, setLavoro] = useState(false);
  const contatti = useContattiCampagna(numeri, campagne, c.id);
  const google = c.piattaforma === "google", attiva = c.stato === "active";
  const serveOk = mancanze.some((m) => m.fare === "ok");
  const altreMancanze = mancanze.filter((m) => m.fare !== "ok");

  const foto = useQuery({
    queryKey: ["foto-campagna", companyId, c.fotoIds], enabled: vista === "fatta" && !!companyId && c.fotoIds.length > 0, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("ad_media").select("id, public_url, kind").eq("company_id", companyId!).in("id", c.fotoIds);
      if (error) throw error;
      // Nell'ordine scelto: è quello con cui escono gli annunci.
      return c.fotoIds.map((id) => data?.find((m) => m.id === id && m.kind !== "video")?.public_url).filter((u): u is string => !!u);
    },
  });

  const fai = async (lavora: () => Promise<unknown>) => { setLavoro(true); try { return await lavora(); } finally { setLavoro(false); } };

  // Un pulsante solo in arancione: il prossimo passo di questa campagna.
  const principale: DatiNuovo | undefined = google ? undefined
    : suFacebook ? attiva ? undefined : { etichetta: t("Avvia"), icona: Play, onClick: () => setAzione("avvia"), disabled: !puoDecidere, title: puoDecidere ? undefined : t("Solo il titolare può avviare una campagna.") }
      : c.stato === "review" ? puoDecidere ? { etichetta: t("Approva il budget"), breve: t("Approva"), icona: ShieldCheck, onClick: () => setAzione("approva") } : undefined
        : altreMancanze.length ? undefined
          : serveOk ? puoDecidere ? { etichetta: t("Approva il budget"), breve: t("Approva"), icona: ShieldCheck, onClick: () => setAzione("approva") }
            : { etichetta: t("Chiedi l'ok al titolare"), breve: t("Chiedi l'ok"), icona: ShieldCheck, onClick: () => void fai(onChiediOk), disabled: lavoro }
            : { etichetta: t("Crea su Facebook"), breve: t("Crea"), icona: Rocket, onClick: () => setAzione("crea") };

  const bloccoModifica = suFacebook && !google ? t("È già su Facebook: budget e annunci si cambiano da Gestione inserzioni. Per provare altro, duplicala.") : null;

  const cose: CosaDaFare[] = [];
  if (google) cose.push({ id: "google", titolo: t("Da qui non si può ancora creare una campagna su Google"), motivo: t("Puoi prepararla, poi va riportata in Google Ads.") });
  else {
    if (c.errore && !suFacebook) cose.push(/^Rifiutata/.test(c.errore)
      ? { id: "rimandata", titolo: t("Il titolare l'ha rimandata indietro"), motivo: c.errore.replace(/^Rifiutata( dal titolare)?:?\s*/, "") || t("Non ha scritto il motivo."), azione: { etichetta: t("Modifica"), onClick: onModifica } }
      : { id: "errore", urgente: true, titolo: t("Facebook non l'ha creata"), motivo: t(spiegaErroreFacebook(c.errore) ?? "") || c.errore });
    if (c.stato === "review" && !puoDecidere) cose.push({ id: "attesa", titolo: t("Aspetta l'ok del titolare"), motivo: t("Finché non lo dà, non si può creare su Facebook.") });
    if (!suFacebook) {
      // Quello che si sistema nello stesso posto sta in una riga sola: aprirla una volta basta.
      const daCompletare = altreMancanze.filter((m) => m.fare === "modifica");
      altreMancanze.filter((m) => m.fare !== "modifica").forEach((m, i) => cose.push({
        id: `manca-${i}`, titolo: m.testo, motivo: t("Serve prima di creare la campagna su Facebook."),
        azione: m.fare === "collega" ? { etichetta: t("Collega"), onClick: onCollega } : { etichetta: t("Apri le impostazioni"), to: "?tab=impostazioni" },
      }));
      if (daCompletare.length) cose.push({
        id: "completa", titolo: t("Completa la bozza"), azione: { etichetta: t("Completa"), onClick: onModifica },
        motivo: daCompletare.length === 1 ? daCompletare[0].testo : <ul className="list-disc pl-4">{daCompletare.map((m) => <li key={m.testo}>{m.testo}</li>)}</ul>,
      });
    }
  }

  const conferma = async () => {
    const fatto = await fai(() => azione === "crea" ? onCrea() : azione === "approva" ? onApprova() : onStato(azione as "avvia" | "pausa"));
    if (fatto) setAzione(null);
  };
  const s = STATI_CAMPAGNA[c.stato];

  return (
    <div className="eic-workspace eic-pagina space-y-3">
      <TestataConSezioni pagina titolo={c.nome} icona={Megaphone} indietro={{ etichetta: t("Tutte le campagne"), onClick: onIndietro }}
        sezioni={<div className="flex flex-wrap items-center gap-2"><StatoPill tono={s.tono}>{t(s.nome)}</StatoPill><span className="text-xs text-muted-foreground">{t(DOVE[c.piattaforma])}</span></div>}>
        <TestataScheda
          azioni={<>
            <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2.5 text-xs max-sm:hidden" onClick={onIndietro}><ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />{t("Tutte le campagne")}</Button>
            {onConsiglio && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2.5 text-xs max-sm:hidden" onClick={onConsiglio}><MessageCircleQuestion aria-hidden="true" className="h-3.5 w-3.5" />{t("Chiedi un consiglio")}</Button>}
            {suFacebook && attiva && !google && <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" onClick={() => setAzione("pausa")}><Pause aria-hidden="true" className="h-3.5 w-3.5" />{t("Metti in pausa")}</Button>}
          </>}
          altre={[
            { etichetta: t("Modifica"), icona: Pencil, onSelect: onModifica, disabled: !!bloccoModifica, title: bloccoModifica ?? undefined },
            { etichetta: t("Duplica"), icona: Copy, onSelect: () => void fai(onDuplica), title: t("Ne fa una copia in bozza, per provare un'altra foto o un altro testo") },
            { etichetta: t("Togli dall'elenco"), icona: Trash2, onSelect: () => setElimina(true), disabled: attiva, title: attiva ? t("Prima mettila in pausa: altrimenti continua a spendere.") : undefined },
          ]}
          nuovo={principale} />
        <DaFareAdesso cose={cose} />
        <VisteElenco<Vista> valore={vista} onCambia={setVista} label={t("Sezioni della campagna")} viste={[
          { id: "risultati", nome: t("Risultati") },
          { id: "contatti", nome: contatti ? `${t("Contatti")} (${contatti.length})` : t("Contatti") },
          { id: "fatta", nome: t("Annunci e pubblico") },
        ]} />
        {vista === "risultati" && !contare && <p role="status">{t("Dati non disponibili")}</p>}
        {vista === "risultati" && contare && <RisultatiCampagna companyId={companyId} numeri={numeri} campagne={campagne} campagna={contare} budgetGiornoCent={c.budgetGiornoCent} contatti={contatti} onAggiorna={onAggiorna} aggiornamento={aggiornamento} />}
        {vista === "contatti" && <ContattiCampagna contatti={contatti} inAttesa={numeri.inAttesa} nonLetti={numeri.contattiNonLetti} nonPartita={!suFacebook} onRiprova={numeri.riprova} />}
        {vista === "fatta" && (
          <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <section aria-label={t("Pubblico e budget")} className="rounded-xl border bg-card px-4 py-3 text-sm">
              <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">{t("Pubblico e budget")}</h2>
                {!bloccoModifica && <Button variant="outline" size="sm" className="h-8 text-xs" onClick={onModifica}>{t("Modifica")}</Button>}</div>
              {bloccoModifica && <p className="mt-1 text-xs text-muted-foreground">{bloccoModifica}</p>}
              <dl className="mt-1 divide-y">
                <Riga nome={t("Offerta")}>{c.offerta}</Riga>
                <Riga nome={t("Zona")}>{c.zona && (c.raggioKm ? `${c.zona}, ${c.raggioKm} km` : c.zona)}</Riga>
                <Riga nome={t("Età")}>{c.eta}</Riga>
                <Riga nome={t("Budget al giorno")}>{c.budgetGiornoCent > 0 && <>{euroCent(c.budgetGiornoCent)} <span className="text-muted-foreground">{t("al massimo {v} in 30 giorni", { v: euroCent(c.budgetGiornoCent * 30) })}</span></>}</Riga>
                {c.pubblici.length > 1 && <Riga nome={t("Diviso fra")}><ul>{c.pubblici.map((p) => <li key={p.id}>{p.nome}: {euroCent(p.budgetCent)}</li>)}</ul></Riga>}
                <Riga nome={t("Contatto previsto a")}>{c.obiettivoCostoCent > 0 && euroCent(c.obiettivoCostoCent)}</Riga>
                {!google && <Riga nome={t("Pagina Facebook")}>{c.pagina}</Riga>}
                {conto && !google && <Riga nome={t("Conto pubblicitario")}>{conto}</Riga>}
                <Riga nome={t("Informativa privacy")}>{c.privacy}</Riga>
              </dl>
            </section>
            <section aria-label={t("Annunci")} className="rounded-xl border bg-card px-4 py-3 text-sm">
              <h2 className="font-semibold">{t("Come si vedono gli annunci")}</h2>
              {foto.isError && <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-300">{t("Le foto non si sono caricate.")}</p>}
              <ul className="mt-2 divide-y">{(c.testi.length ? c.testi : [c.offerta]).map((testo, i) => {
                const immagine = foto.data?.length ? foto.data[i % foto.data.length] : null;
                return <li key={i} className="space-y-2 py-3 first:pt-0">
                  <p className="font-semibold">{c.pagina ?? companyName}<span className="block text-xs font-normal text-muted-foreground">{t("Sponsorizzato")}</span></p>
                  <p className="whitespace-pre-wrap break-words">{testo || "—"}</p>
                  {immagine ? <img src={immagine} alt="" loading="lazy" className="aspect-square w-full rounded-lg object-cover" />
                    : !foto.isLoading && <p className="rounded-lg bg-muted px-4 py-6 text-center text-xs text-muted-foreground">{t("Senza foto")}</p>}
                </li>;
              })}</ul>
            </section>
          </div>
        )}
      </TestataConSezioni>
      <ConfermaSpesa richiesta={azione ? { azione, nome: c.nome, budgetGiornoCent: c.budgetGiornoCent, conto } : null} limiteMeseCent={limiteMeseCent} inAttesa={lavoro} onConferma={() => void conferma()} onChiudi={() => setAzione(null)} />
      <AlertDialog open={elimina} onOpenChange={setElimina}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader><AlertDialogTitle>{t("Togliere «{nome}» dall'elenco?", { nome: c.nome })}</AlertDialogTitle>
            <AlertDialogDescription>{suFacebook ? t("Sparisce da qui ma resta su {dove}, ferma. I contatti già arrivati non si toccano.", { dove: google ? "Google Ads" : "Facebook" }) : t("La bozza non si può recuperare.")}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>{t("Annulla")}</AlertDialogCancel><AlertDialogAction onClick={() => void fai(onElimina)}>{t("Togli")}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
