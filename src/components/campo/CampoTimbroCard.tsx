import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * La timbratura dell'app di cantiere, a un tocco (04/10/2026).
 *
 * La giornata è UNA: «Inizia la giornata» una volta (da una sede o da un cantiere) e
 * «Fine giornata» una volta. In mezzo, quando si arriva in un altro posto — dal
 * magazzino al cantiere, da un cantiere a un altro — si tocca il nome del posto:
 * il database chiude il tratto di prima e apre quello nuovo in un colpo solo
 * (campo_timbra_cambio_luogo). Le ore pagate non cambiano; cambia dove vanno a finire.
 * Prima serviva una timbratura di uscita e una nuova entrata per ogni spostamento.
 *
 * Lo stesso componente vale per la Home e per la pagina «Timbra».
 */
import { useEffect, useMemo, useState } from "react";
import { InformativaPosizione, useInformativaPosizione } from "@/components/campo/InformativaPosizione";
import { PosizioneMancante } from "@/components/campo/PosizioneMancante";
import { MOTIVO_IN_NOTA } from "@/lib/campo/posizioneTelefono";
import { useUnaVolta } from "@/hooks/campo/useUnaVolta";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Building2, Clock, Coffee, HardHat, Loader2, LogIn, LogOut, PauseCircle } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useGPS } from "@/hooks/useGPS";
import { useCampoDayTime } from "@/hooks/campo/useCampoDayTime";
import { useCampoAssignments } from "@/hooks/campo/useCampoAssignments";
import { useCampoSedi } from "@/hooks/campo/useCampoSedi";
import { useMiaGiornata } from "@/hooks/campo/useCampoGiornata";
import { campoPunchOrderId, campoReportHours, canRecordCampoPunch } from "@/lib/campo/timeSummary";
import { refreshCampoTimeQueries } from "@/lib/campo/refreshTimeQueries";
import { campoWorkDay } from "@/lib/campo/workDay";
import { messaggioErrore } from "@/lib/campo/messaggioErrore";
import { cambiaLuogoTimbratura, scriviTimbratura, type TipoTimbratura } from "@/lib/campo/timbra";
import {
  LUOGO_NESSUNO, chiaveLuogoCorrente, costruisciLuoghi, nomeLuogo, partenzaPredefinita, trovaLuogo,
  type Luogo,
} from "@/lib/campo/luoghi";
import { cn } from "@/lib/utils";

type Tipo = TipoTimbratura;

export interface TimbroEsito {
  tipo: Tipo | "cambio";
  orderId: string | null;
  day: string;
  inCoda?: boolean;
}

const MESSAGGI: Record<Tipo, string> = {
  entrata: "Giornata iniziata",
  uscita: "Giornata finita",
  pausa_inizio: "Pausa iniziata",
  pausa_fine: "Pausa terminata",
};

const chiaveRicordata = (userId: string) => `campo-partenza:${userId}`;
function leggiRicordata(userId: string | undefined): string | null {
  if (!userId) return null;
  try { return localStorage.getItem(chiaveRicordata(userId)); } catch { return null; }
}
function ricordaPartenza(userId: string | undefined, key: string) {
  if (!userId) return;
  try { localStorage.setItem(chiaveRicordata(userId), key); } catch { /* navigazione privata: pazienza */ }
}

function IconaLuogo({ luogo, className }: { luogo: Luogo; className?: string }) {
  return luogo.tipo === "sede"
    ? <Building2 className={className} aria-hidden="true" />
    : <HardHat className={className} aria-hidden="true" />;
}

export function CampoTimbroCard({ preferOrderId = null, onPunched }: {
  /** Cantiere da proporre come partenza (link «Timbra» dal cantiere). */
  preferOrderId?: string | null;
  onPunched?: (esito: TimbroEsito) => void;
}) {
  const t = useT();
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const companyId = profile?.company_id ?? null;
  const dayTime = useCampoDayTime(user?.id, companyId);
  const assegnazioni = useCampoAssignments();
  const sedi = useCampoSedi();
  const giornata = useMiaGiornata(14);
  // La posizione si chiede quando la scheda compare (non al tocco, o la persona aspetterebbe
  // il fix col dito a mezz'aria) e si allega solo se è arrivata: la timbratura non la aspetta.
  const { lat, lng, accuracy, address, status: gpsStatus, motivo, requestPosition } = useGPS(companyId);
  // Solo dopo l'informativa (piano campo completo 4.2): prima si timbra senza posizione.
  const { letta: informativaLetta } = useInformativaPosizione();
  useEffect(() => {
    if (companyId && informativaLetta === true) void requestPosition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, informativaLetta]);

  const summary = dayTime.summary;
  const inServizio = summary.state === "working";
  const inPausa = summary.state === "paused";
  const fuori = summary.state === "out";
  const haTimbratoOggi = fuori && dayTime.todayPunches.length > 0;

  const oggiIds = useMemo(
    () => new Set((giornata.data?.giorni[0]?.cantieri ?? []).map(c => c.order_id)),
    [giornata.data],
  );
  const luoghi = useMemo(() => costruisciLuoghi({
    assegnazioni: assegnazioni.data ?? [],
    sedi: sedi.data ?? [],
    oggiIds,
    apertoOrderId: inServizio || inPausa ? summary.activeOrderId : null,
  }), [assegnazioni.data, sedi.data, oggiIds, inServizio, inPausa, summary.activeOrderId]);

  const correnteKey = chiaveLuogoCorrente(summary);
  const corrente = trovaLuogo(luoghi, correnteKey);

  const [scelta, setScelta] = useState<string | null>(null);
  const ricordata = useMemo(() => leggiRicordata(user?.id), [user?.id]);
  const predefinita = partenzaPredefinita(luoghi, { preferOrderId, ricordata });
  const partenzaKey = scelta && (scelta === LUOGO_NESSUNO || luoghi.some(l => l.key === scelta)) ? scelta : predefinita;
  const partenza = trovaLuogo(luoghi, partenzaKey);

  const aggiorna = async () => {
    await refreshCampoTimeQueries(queryClient);
    queryClient.invalidateQueries({ queryKey: ["hr-timbrature"] });
    queryClient.invalidateQueries({ queryKey: ["hr-my-timbrature-today"] });
    queryClient.invalidateQueries({ queryKey: ["hr-live-status"] });
    queryClient.invalidateQueries({ queryKey: ["hr-giornate"] });
  };
  const posizione = () => {
    const pronta = gpsStatus === "success";
    return { lat: pronta ? lat : null, lng: pronta ? lng : null, accuracy: pronta ? Math.round(accuracy) : null };
  };
  // L'ufficio deve poter capire perché manca: nella nota va il motivo, al posto dell'indirizzo.
  const senzaPosizione = informativaLetta === false ? MOTIVO_IN_NOTA.informativa
    : gpsStatus === "loading" ? MOTIVO_IN_NOTA.in_ricerca
    : motivo ? MOTIVO_IN_NOTA[motivo] : null;
  const notaPer = (luogo: Luogo | null) => [
    luogo?.tipo === "cantiere" ? `Cantiere: ${luogo.nome}` : luogo?.tipo === "sede" ? `Sede: ${luogo.nome}` : null,
    address ? `GPS: ${address}` : senzaPosizione ? `Senza posizione: ${senzaPosizione}` : null,
  ].filter(Boolean).join(" · ") || null;

  const timbra = useMutation({
    mutationFn: async (tipo: Tipo): Promise<TimbroEsito> => {
      if (!companyId || !user || !dayTime.pronto) throw new Error("Timbrature non disponibili, ricarica la pagina");
      if (!canRecordCampoPunch(summary.state, tipo)) throw new Error("Sequenza non valida: aggiorna le timbrature");
      if (tipo === "entrata" && !partenza) throw new Error("Scegli da dove parti");
      const gps = posizione();
      const adesso = new Date().toISOString();
      const orderId = campoPunchOrderId(tipo, summary.activeOrderId, partenza?.orderId ?? null);
      const inizio = tipo === "entrata" ? partenza : corrente;
      const { inCoda } = await scriviTimbratura({
        companyId,
        userId: user.id,
        tipo,
        orderId,
        sedeId: tipo === "entrata" && partenza?.tipo === "sede" ? partenza.sedeId : null,
        quando: adesso,
        lat: gps.lat,
        lng: gps.lng,
        accuracy: gps.accuracy,
        note: notaPer(inizio),
      });
      if (tipo === "entrata" && partenzaKey) ricordaPartenza(user.id, partenzaKey);
      // La copia sul registro del Personale la fa il trigger del database, nella stessa transazione.
      return { tipo, orderId, day: campoWorkDay(new Date(adesso)), inCoda };
    },
    onSuccess: async (esito) => {
      if (esito.inCoda) toast.success(t("{azione}: senza rete, la mando appena torna", { azione: t(MESSAGGI[esito.tipo as Tipo]) }));
      else toast.success(t(MESSAGGI[esito.tipo as Tipo]));
      setScelta(null);
      await aggiorna();
      onPunched?.(esito);
    },
    onError: (e) => toast.error(messaggioErrore(e, t("Non sono riuscito a registrare la timbratura. Riprova."))),
  });

  const cambia = useMutation({
    mutationFn: async (luogo: Luogo): Promise<TimbroEsito> => {
      if (!companyId || !user || !dayTime.pronto) throw new Error("Timbrature non disponibili, ricarica la pagina");
      if (summary.state !== "working") throw new Error("Per cambiare posto devi essere in servizio e non in pausa");
      const gps = posizione();
      const adesso = new Date().toISOString();
      const { inCoda } = await cambiaLuogoTimbratura({
        companyId,
        userId: user.id,
        da: { orderId: corrente?.tipo === "cantiere" ? corrente.orderId : summary.activeOrderId, sedeId: corrente?.tipo === "sede" ? corrente.sedeId : null },
        a: { orderId: luogo.tipo === "cantiere" ? luogo.orderId : null, sedeId: luogo.tipo === "sede" ? luogo.sedeId : null },
        quando: adesso,
        lat: gps.lat,
        lng: gps.lng,
        accuracy: gps.accuracy,
        note: notaPer(luogo),
      });
      return { tipo: "cambio", orderId: luogo.orderId, day: campoWorkDay(new Date(adesso)), inCoda };
    },
    onSuccess: async (esito, luogo) => {
      toast.success(esito.inCoda ? t("Ora sei: {posto} (senza rete, lo mando appena torna)", { posto: luogo.nome }) : t("Ora sei: {posto}", { posto: luogo.nome }));
      await aggiorna();
      onPunched?.(esito);
    },
    onError: (e) => toast.error(messaggioErrore(e, t("Non sono riuscito a cambiare posto. Riprova."))),
  });

  const occupato = timbra.isPending || cambia.isPending || !dayTime.pronto;
  // Due tocchi nello stesso istante (telefono lento, prima che il pulsante si disattivi) scrivevano
  // due entrate a 1 ms l'una dall'altra (collaudo 23/11). Il blocco qui vale subito, non al prossimo disegno.
  const unaVolta = useUnaVolta();
  const timbraUnaVolta = (tipo: Tipo) => unaVolta(() => timbra.mutateAsync(tipo));
  const cambiaUnaVolta = (luogo: Luogo) => unaVolta(() => cambia.mutateAsync(luogo));
  const sediLuoghi = luoghi.filter(l => l.tipo === "sede");
  const cantieriOggi = luoghi.filter(l => l.tipo === "cantiere" && l.oggi);
  const cantieriAltri = luoghi.filter(l => l.tipo === "cantiere" && !l.oggi);
  const altriDove = [...sediLuoghi, ...cantieriOggi].filter(l => l.key !== correnteKey);
  const altriCantieri = cantieriAltri.filter(l => l.key !== correnteKey);
  const senzaPosto = summary.unassignedMinutes > 0;
  const daVerificare = summary.issues.some(i => i.kind !== "open_session");
  const dalle = summary.legStartedAt ? format(new Date(summary.legStartedAt), "HH:mm") : null;

  const opzione = (l: Luogo) => <option key={l.key} value={l.key}>{l.tipo === "sede" ? l.nome : nomeLuogo(l)}</option>;

  return (
    <section aria-label={t("Timbratura")} className="space-y-3 rounded-2xl border bg-background p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[15px] font-bold"><Clock className="h-4 w-4" aria-hidden="true" />{t("Timbratura")}</h2>
        {(inServizio || inPausa) && (!dayTime.isError || dayTime.pronto) && (
          <span className="text-sm font-semibold text-amber-600">{t("{ore} h oggi", { ore: campoReportHours(summary.workMinutes) })}</span>
        )}
      </div>

      <InformativaPosizione />

      {dayTime.isError && !dayTime.pronto && (
        <div role="alert" className="space-y-1 rounded-xl border border-destructive/30 p-3 text-sm">
          <p>{t("Non riesco a leggere le timbrature. Le azioni restano ferme per non sbagliare una nuova entrata.")}</p>
          <button type="button" onClick={() => dayTime.refetch()} className="min-h-11 text-primary underline">{t("Riprova")}</button>
        </div>
      )}

      <div className={cn(
        "flex items-center gap-2 rounded-xl px-3 py-2 text-sm",
        inServizio ? "bg-green-50 text-green-800" : inPausa ? "bg-amber-50 text-amber-800" : "bg-muted text-muted-foreground",
      )}>
        <span className={cn("h-2 w-2 shrink-0 rounded-full", inServizio ? "animate-pulse bg-green-500" : inPausa ? "animate-pulse bg-amber-500" : "bg-slate-400")} aria-hidden="true" />
        <span className="min-w-0 flex-1 font-medium">
          {t(inPausa ? "In pausa" : inServizio ? "In servizio" : haTimbratoOggi ? "Giornata finita" : "Non hai ancora timbrato")}
          {(inServizio || inPausa) && corrente && (
            <span className="font-normal"> · <span className="font-semibold">{corrente.nome}</span>{dalle ? ` ${t("dalle {ora}", { ora: dalle })}` : ""}</span>
          )}
          {(inServizio || inPausa) && corrente?.dettaglio && (
            <span className="block truncate text-xs font-normal opacity-80">{corrente.dettaglio}</span>
          )}
        </span>
      </div>

      {senzaPosto && (
        <p role="status" className="text-sm text-amber-700">
          {t("{ore} h senza cantiere né sede: vanno attribuite prima del consuntivo.", { ore: campoReportHours(summary.unassignedMinutes) })}
        </p>
      )}
      {daVerificare && (
        <p role="status" className="text-sm text-amber-700">{t("Ci sono timbrature da verificare: controlla le ore prima di inviare il rapportino.")}</p>
      )}

      {fuori && (
        <div className="space-y-1.5">
          <label htmlFor="campo-partenza" className="text-sm font-semibold">{t("Da dove parti?")}</label>
          <UniformSelect
            id="campo-partenza"
            value={partenzaKey ?? ""}
            onChange={e => setScelta(e.target.value)}
            disabled={timbra.isPending}
            className="h-12 w-full min-w-0 rounded-full border bg-background px-4 text-sm font-semibold"
          >
            {!partenzaKey && <option value="" disabled>{t("Scegli da dove parti")}</option>}
            {sediLuoghi.length > 0 && <optgroup label={t("In sede")}>{sediLuoghi.map(opzione)}</optgroup>}
            {cantieriOggi.length > 0 && <optgroup label={t("Cantieri di oggi")}>{cantieriOggi.map(opzione)}</optgroup>}
            {cantieriAltri.length > 0 && <optgroup label={t("Altri cantieri")}>{cantieriAltri.map(opzione)}</optgroup>}
            <option value={LUOGO_NESSUNO}>{t("Non so ancora dove — ore da attribuire")}</option>
          </UniformSelect>
          {assegnazioni.isLoading && <p role="status" className="text-xs text-muted-foreground">{t("Caricamento dei tuoi cantieri…")}</p>}
          {assegnazioni.isError && (
            <p role="alert" className="text-sm text-amber-700">
              {t("Non riesco a verificare i tuoi cantieri.")}
              <button type="button" className="ml-2 min-h-11 text-primary underline" onClick={() => assegnazioni.refetch()}>{t("Riprova")}</button>
            </p>
          )}
          {partenza?.tipo === "nessuno" && (
            <p role="status" className="text-xs text-amber-800">{t("Questa entrata registrerà ore da attribuire: l'ufficio dovrà collegarle a un cantiere.")}</p>
          )}
        </div>
      )}

      {inServizio && (altriDove.length > 0 || altriCantieri.length > 0) && (
        <div className="space-y-2">
          <p className="text-sm font-semibold">{t("Sei arrivato in un altro posto?")}</p>
          {altriDove.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {altriDove.map(l => {
                const inCorso = cambia.isPending && cambia.variables?.key === l.key;
                return (
                  <button
                    key={l.key}
                    type="button"
                    disabled={occupato}
                    onClick={() => cambiaUnaVolta(l)}
                    className="flex min-h-11 max-w-full items-center gap-2 rounded-full border bg-background px-4 py-2 text-left text-sm font-semibold active:bg-muted disabled:opacity-50"
                  >
                    {inCorso ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" /> : <IconaLuogo luogo={l} className="h-4 w-4 shrink-0 text-muted-foreground" />}
                    <span className="min-w-0 truncate">{nomeLuogo(l)}</span>
                  </button>
                );
              })}
            </div>
          )}
          {altriCantieri.length > 0 && (
            <UniformSelect
              aria-label={t("Altro cantiere")}
              value=""
              disabled={occupato}
              onChange={e => { const l = trovaLuogo(luoghi, e.target.value); if (l) cambiaUnaVolta(l); }}
              className="h-11 w-full min-w-0 rounded-full border bg-background px-4 text-sm"
            >
              <option value="">{t("Altro cantiere…")}</option>
              {altriCantieri.map(opzione)}
            </UniformSelect>
          )}
          <p className="text-xs text-muted-foreground">{t("Toccalo quando arrivi: da lì le ore passano al posto nuovo.")}</p>
        </div>
      )}
      {inPausa && (altriDove.length > 0 || altriCantieri.length > 0) && (
        <p className="text-xs text-muted-foreground">{t("Per cambiare posto termina prima la pausa.")}</p>
      )}

      <div className="space-y-2" aria-label={t("Azioni di timbratura")}>
        {fuori ? (
          <button
            type="button"
            disabled={occupato || !partenza}
            onClick={() => timbraUnaVolta("entrata")}
            className="flex min-h-14 w-full items-center justify-center gap-3 rounded-full bg-green-700 px-4 py-4 text-[15px] font-bold text-white disabled:opacity-50"
          >
            {timbra.isPending ? <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden="true" /> : <LogIn className="h-5 w-5 shrink-0" aria-hidden="true" />}
            <span className="inline-block lowercase first-letter:uppercase">{t("INIZIA LA GIORNATA")}</span>
          </button>
        ) : (
          // In pausa l'azione di adesso è «Fine pausa»: prima il pulsante grande e rosso era «Fine giornata», a un
          // tocco dal chiudere la giornata per sbaglio (collaudo 23/11). Una sola azione piena in vista.
          <div className={cn("flex gap-2", inPausa ? "flex-col-reverse" : "flex-col")}>
            <button
              type="button"
              disabled={occupato}
              onClick={() => timbraUnaVolta("uscita")}
              className={cn("flex w-full items-center justify-center gap-3 px-3 font-bold disabled:opacity-50",
                inPausa ? "min-h-12 rounded-full border border-red-300 bg-background py-3 text-sm text-red-700"
                  : "min-h-14 rounded-full bg-red-600 py-4 text-[15px] text-white")}
            >
              {timbra.isPending ? <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden="true" /> : <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />}
              <span className="inline-block lowercase first-letter:uppercase">{t("FINE GIORNATA")}</span>
            </button>
            <button
              type="button"
              disabled={occupato}
              onClick={() => timbraUnaVolta(inPausa ? "pausa_fine" : "pausa_inizio")}
              className={cn("flex w-full items-center justify-center gap-2 px-3 font-semibold disabled:opacity-50",
                inPausa ? "min-h-14 rounded-full bg-amber-500 py-4 text-[15px] font-bold text-amber-950"
                  : "min-h-12 rounded-full border bg-background py-3 text-sm")}
            >
              {inPausa ? <PauseCircle className="h-4 w-4" aria-hidden="true" /> : <Coffee className="h-4 w-4" aria-hidden="true" />}
              <span className="inline-block lowercase first-letter:uppercase">{t(inPausa ? "FINE PAUSA" : "INIZIA PAUSA")}</span>
            </button>
          </div>
        )}
      </div>

      {motivo && informativaLetta !== false && <PosizioneMancante motivo={motivo} onRiprova={() => void requestPosition()} />}
      <p className="text-[11px] leading-snug text-muted-foreground">
        {gpsStatus === "success" && <span className="text-green-600">{t("Posizione trovata (±{metri} m)", { metri: Math.round(accuracy) })}{address ? ` · ${address}` : ""}</span>}
        {gpsStatus === "loading" && t("Cerco la posizione…")}
        {!motivo && (gpsStatus === "denied" || gpsStatus === "error" || gpsStatus === "idle") && t("Posizione non disponibile: la timbratura vale lo stesso.")}
      </p>
    </section>
  );
}
