/**
 * Ferie e Permessi dell'operaio — visualizza richieste e invia nuove.
 * Simile alla sezione HR dell'ufficio ma limitata all'utente loggato.
 */
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import {
  Plus, CalendarDays, Loader2, CheckCircle, XCircle, AlertCircle,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { annullaRichiestaPersonale, assertNoOverlappingRequest } from "@/hooks/useRichieste";
import { allegaDocumento, useRegoleRichieste } from "@/hooks/useRichiesteEstese";
import { RispondiProposta } from "@/components/personale/richieste/AltreDate";
import { DocumentoRichiesta, SceltaDocumento } from "@/components/personale/richieste/DocumentoRichiesta";
import { RichiesteDaDecidere } from "@/components/personale/richieste/RichiesteDaDecidere";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { chiedeDocumento, NOME_TIPO_RICHIESTA, nomeTipoRichiesta, oreAmmesse } from "@/lib/personale/tipiRichiesta";
import type { RichiestaTipo } from "@/types/hr";
import { useAuth } from "@/contexts/AuthContext";
import { useMyHrProfilo } from "@/hooks/useTimbratura";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

// In vista i tre che si chiedono sempre; gli altri dietro «Altri tipi».
const TIPI_PRINCIPALI: RichiestaTipo[] = ["ferie", "permesso", "malattia"];
const TIPI_ALTRI: RichiestaTipo[] = ["rol", "infortunio", "legge_104", "maternita", "paternita", "lutto", "congedo_studio", "sciopero", "straordinario", "smart_working", "trasferta", "altro"];

const STATO_CONFIG: Record<string, { label: string; icon: any; color: string; badgeClass: string }> = {
  in_attesa: { label: "In attesa", icon: AlertCircle, color: "text-amber-500", badgeClass: "bg-amber-100 text-amber-700" },
  approvata: { label: "Approvata", icon: CheckCircle, color: "text-green-600", badgeClass: "bg-green-100 text-green-700" },
  rifiutata: { label: "Rifiutata", icon: XCircle, color: "text-red-500", badgeClass: "bg-red-100 text-red-700" },
  annullata: { label: "Annullata", icon: XCircle, color: "text-muted-foreground", badgeClass: "bg-muted text-muted-foreground" },
  revocata: { label: "Revocata", icon: XCircle, color: "text-muted-foreground", badgeClass: "bg-muted text-muted-foreground" },
};

export default function CampoFerie() {
  const tr = useT();
  const { user } = useAuth();
  const companyId = useEffectiveCompanyId();
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  // Profilo HR: la lista dell'ufficio joina hr_profili via profilo_id — senza,
  // la richiesta compariva in HR senza nome del dipendente.
  const { data: hrProfilo, isLoading: caricaProfilo, isError: erroreProfilo, refetch: rileggiProfilo } = useMyHrProfilo();
  const { disponibile } = useRegoleRichieste(hrProfilo?.company_id);
  const [documento, setDocumento] = useState<File | null>(null);
  const [altriTipi, setAltriTipi] = useState(false);

  // Form state
  const [tipo, setTipo] = useState<RichiestaTipo>("ferie");
  const [dataInizio, setDataInizio] = useState(format(new Date(), "yyyy-MM-dd"));
  const [dataFine, setDataFine] = useState(format(new Date(), "yyyy-MM-dd"));
  const [note, setNote] = useState("");
  // Permesso o ROL a ore (24/11): «2 ore domani mattina» è la richiesta più comune in cantiere.
  const [ore, setOre] = useState<number | null>(null);
  const aOre = tipo !== "ferie" && tipo !== "straordinario" && oreAmmesse(tipo, dataInizio, dataFine);
  const giorno = (spostamento: number) => format(addDays(new Date(), spostamento), "yyyy-MM-dd");

  // Le mie richieste
  const { data: richieste = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["campo-mie-richieste", user?.id, companyId, hrProfilo?.id ?? null],
    queryFn: async () => {
      // Anche quelle inserite dall'ufficio per questa persona: hanno la scheda ma non l'utente.
      // Solo dell'azienda aperta: chi lavora per due aziende le vedeva mescolate.
      const base = supabase.from("hr_richieste").select("*").eq("company_id", companyId!);
      const { data, error } = await (hrProfilo?.id ? base.or(`user_id.eq.${user!.id},profilo_id.eq.${hrProfilo.id}`) : base.eq("user_id", user!.id))
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!user?.id && !!companyId && !caricaProfilo,
  });

  // Invia nuova richiesta
  const { mutate: inviaRichiesta, isPending: submitting } = useMutation({
    mutationFn: async () => {
      // Senza la scheda l'ufficio non saprebbe di chi è: se non si è letta, meglio riprovare.
      if (erroreProfilo) { void rileggiProfilo(); throw new Error(tr("Non riesco a leggere la tua scheda. Riprova tra poco.")); }
      if (!dataInizio || !dataFine) throw new Error(tr("Seleziona le date"));
      if (dataFine < dataInizio) throw new Error(tr("La data fine deve essere dopo la data inizio"));

      // Come in ufficio: controllo delle sovrapposizioni all'invio;
      // calendario e saldo effettivi vengono verificati all'approvazione.
      if (hrProfilo?.id && companyId) {
        // Saldo e calendario effettivi vengono verificati atomicamente all’approvazione.
        await assertNoOverlappingRequest({
          companyId,
          profiloId: hrProfilo.id,
          tipo,
          dataInizio,
          dataFine,
          stati: ["in_attesa", "approvata"],
        });
      }

      const id = crypto.randomUUID();
      const { error } = await supabase.from("hr_richieste").insert({
        id,
        user_id: user!.id,
        company_id: companyId!,
        profilo_id: hrProfilo?.id ?? null,
        tipo,
        data_inizio: dataInizio,
        data_fine: dataFine,
        motivo: note.trim() || null,
        ore_richieste: aOre && ore ? ore : null,
        stato: "in_attesa",
      });
      if (error) throw error;
      if (documento && disponibile && hrProfilo?.id && chiedeDocumento(tipo)) {
        // La richiesta è già partita: se il file non passa si aggiunge dall'elenco.
        await allegaDocumento({ id, company_id: hrProfilo.company_id, profilo_id: hrProfilo.id }, documento)
          .catch((e) => toast.warning(tr("Richiesta inviata, ma il documento no: aggiungilo dall'elenco."), { description: tr(messaggioErrore(e, "")) || undefined }));
      }
    },
    onSuccess: () => {
      setDocumento(null);
      toast.success(tr("Richiesta inviata. Ti avvisiamo quando l'ufficio risponde."));
      queryClient.invalidateQueries({ queryKey: ["campo-mie-richieste"] });
      setShowForm(false);
      setNote("");
      setOre(null);
    },
    onError: (err: unknown) => toast.error(messaggioErrore(err, tr("Errore nell'invio"))),
  });

  // Ritirare una richiesta ancora in attesa: prima dal telefono non si poteva.
  const ritira = useMutation({
    mutationFn: (r: { id: string; company_id: string }) => annullaRichiestaPersonale(r.id, hrProfilo!.id, r.company_id),
    onSuccess: (ritirata) => {
      void queryClient.invalidateQueries({ queryKey: ["campo-mie-richieste"] });
      if (ritirata) toast.success(tr("Richiesta annullata"));
      else toast.info(tr("La richiesta è già stata aggiornata. Controlla il nuovo stato."));
    },
    onError: (err: unknown) => toast.error(messaggioErrore(err, tr("Impossibile annullare la richiesta"))),
  });

  // KPI
  const inAttesa = richieste.filter((r: any) => r.stato === "in_attesa").length;
  const approvate = richieste.filter((r: any) => r.stato === "approvata").length;
  const rifiutate = richieste.filter((r: any) => r.stato === "rifiutata").length;

  return (
    <div className="space-y-4 md:space-y-6 max-w-3xl mx-auto">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg md:text-xl font-semibold tracking-tight">{tr("Ferie e permessi")}</h1>
          <p className="text-xs md:text-sm text-muted-foreground mt-0.5">{tr("Chiedi ferie e permessi e vedi le risposte")}</p>
        </div>
        {/* Col modulo aperto il pulsante sparisce: un'azione piena sola in vista, «Invia richiesta» (collaudo 23/11). */}
        {!showForm && <Button onClick={() => setShowForm(true)} size="sm" className="shrink-0">
          <Plus className="w-4 h-4 mr-1" />
          <span className="hidden sm:inline">{tr("Nuova richiesta")}</span>
          <span className="sm:hidden">{tr("Nuova")}</span>
        </Button>}
      </div>

      <RichiesteDaDecidere companyId={hrProfilo?.company_id} />

      {/* KPI — solo se c'è qualcosa da contare: tre zeri occupavano una riga senza dire niente. */}
      {inAttesa + approvate + rifiutate > 0 && <div className="grid grid-cols-3 gap-3">
        {[
          { label: tr("In attesa"), value: inAttesa, color: "text-amber-500" },
          { label: tr("Approvate"), value: approvate, color: "text-green-600" },
          { label: tr("Rifiutate"), value: rifiutate, color: "text-red-500" },
        ].map(kpi => (
          <Card key={kpi.label}>
            <CardContent className="p-4 text-center">
              <p className="text-xs text-muted-foreground">{kpi.label}</p>
              <p className={cn("text-2xl font-bold mt-1", kpi.color)}>{kpi.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>}

      {/* Form nuova richiesta */}
      {showForm && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{tr("Nuova richiesta")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">{tr("Tipo")}</label>
              <div className="flex flex-wrap gap-1.5 md:gap-2">
                {[...TIPI_PRINCIPALI, ...(altriTipi ? TIPI_ALTRI : TIPI_ALTRI.filter(x => x === tipo))].map(t => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={tipo === t}
                    onClick={() => setTipo(t)}
                    className={cn(
                      "px-3 py-2 rounded-xl text-sm font-medium border transition-all active:scale-95",
                      tipo === t
                        ? "bg-primary text-primary-foreground border-primary shadow-sm"
                        : "bg-muted text-muted-foreground border-border"
                    )}
                  >
                    {tr(NOME_TIPO_RICHIESTA[t])}
                  </button>
                ))}
                {!altriTipi && <button type="button" onClick={() => setAltriTipi(true)} className="px-3 py-2 text-sm font-medium text-primary">{tr("Altri tipi…")}</button>}
              </div>
            </div>

            {/* Le date più chieste a un tocco; il calendario resta sotto per tutto il resto. */}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr("Quando")}>
              {[{ label: "Oggi", d: 0 }, { label: "Domani", d: 1 }, { label: "Dopodomani", d: 2 }].map(q => {
                const attivo = dataInizio === giorno(q.d) && dataFine === giorno(q.d);
                return (
                  <button key={q.label} type="button" aria-pressed={attivo}
                    onClick={() => { setDataInizio(giorno(q.d)); setDataFine(giorno(q.d)); }}
                    className={cn("min-h-11 rounded-full border px-4 text-sm font-semibold",
                      attivo ? "border-primary bg-primary text-primary-foreground" : "bg-background")}>
                    {tr(q.label)}
                  </button>
                );
              })}
            </div>

            {aOre && (
              <div>
                <label className="text-sm text-muted-foreground mb-1.5 block">{tr("Quante ore")}</label>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr("Quante ore")}>
                  {[1, 2, 3, 4].map(h => (
                    <button key={h} type="button" aria-pressed={ore === h} onClick={() => setOre(ore === h ? null : h)}
                      className={cn("min-h-11 min-w-14 rounded-full border px-4 text-sm font-semibold",
                        ore === h ? "border-primary bg-primary text-primary-foreground" : "bg-background")}>
                      {h} h
                    </button>
                  ))}
                  <button type="button" aria-pressed={ore === null} onClick={() => setOre(null)}
                    className={cn("min-h-11 rounded-full border px-4 text-sm font-semibold",
                      ore === null ? "border-primary bg-primary text-primary-foreground" : "bg-background")}>
                    {tr("Tutto il giorno")}
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm text-muted-foreground mb-1.5 block">{tr("Data inizio")}</label>
                <input
                  type="date"
                  className="w-full bg-muted border border-border rounded-xl px-3 py-2.5 text-foreground"
                  value={dataInizio}
                  onChange={e => {
                    const v = e.target.value;
                    setDataInizio(v);
                    // La fine segue l'inizio: evita il giro errore-al-submit
                    if (dataFine < v) setDataFine(v);
                  }}
                />
              </div>
              <div>
                <label className="text-sm text-muted-foreground mb-1.5 block">{tr("Data fine")}</label>
                <input
                  type="date"
                  className="w-full bg-muted border border-border rounded-xl px-3 py-2.5 text-foreground"
                  value={dataFine}
                  min={dataInizio}
                  onChange={e => setDataFine(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">{tr("Note (opzionale)")}</label>
              <textarea
                className="w-full bg-muted border border-border rounded-xl px-3 py-2.5 text-foreground resize-none placeholder:text-muted-foreground"
                rows={2}
                placeholder={tr("Motivo della richiesta...")}
                value={note}
                onChange={e => setNote(e.target.value)}
              />
            </div>

            {disponibile && hrProfilo?.id && chiedeDocumento(tipo) && <SceltaDocumento file={documento} onFile={setDocumento} />}

            <div className="flex gap-3">
              <Button variant="outline" onClick={() => setShowForm(false)} className="flex-1">
                {tr("Annulla")}
              </Button>
              <Button onClick={() => inviaRichiesta()} disabled={submitting || caricaProfilo} className="flex-1">
                {submitting ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null}
                {tr("Invia richiesta")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Lista richieste */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{tr("Le mie richieste")}</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : isError ? (
            <div role="alert" className="py-6 text-center text-sm">
              <p>{tr("Richieste non caricate")}</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>{tr("Riprova")}</Button>
            </div>
          ) : richieste.length === 0 ? (
            <div className="text-center py-8">
              <CalendarDays className="w-10 h-10 text-muted-foreground mx-auto mb-2" />
              <p className="text-muted-foreground text-sm">{tr("Nessuna richiesta inviata")}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {richieste.map((r: any) => {
                const statoConf = STATO_CONFIG[r.stato] || STATO_CONFIG.in_attesa;
                const Icon = statoConf.icon;
                return (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-start gap-3 p-3 bg-muted/50 border border-border rounded-xl"
                  >
                    <Icon className={cn("w-5 h-5 mt-0.5 shrink-0", statoConf.color)} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-sm font-semibold text-foreground">{tr(nomeTipoRichiesta(r.tipo))}</span>
                        <Badge className={cn("text-[10px]", statoConf.badgeClass)}>
                          {tr(statoConf.label)}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {r.data_inizio === r.data_fine
                          ? format(new Date(r.data_inizio), "d MMMM yyyy", { locale: dateFnsCampo() })
                          : <>{format(new Date(r.data_inizio), "d MMM", { locale: dateFnsCampo() })} — {format(new Date(r.data_fine), "d MMM yyyy", { locale: dateFnsCampo() })}</>}
                      </p>
                      {r.ore_richieste ? <p className="text-xs text-muted-foreground">{tr("{n} ore", { n: Number(r.ore_richieste) })}</p> : null}
                      {r.motivo && (
                        <p className="text-xs text-muted-foreground mt-1 line-clamp-2" dir="auto">{r.motivo}</p>
                      )}
                      {/* La risposta dell'ufficio: prima si vedeva solo lo stato, il perché no. */}
                      {r.note_risposta && (
                        <p className="mt-1.5 rounded-lg bg-background px-2 py-1.5 text-xs" dir="auto">
                          <span className="font-semibold">{tr("Ufficio:")}</span> {r.note_risposta}
                        </p>
                      )}
                      {disponibile && <DocumentoRichiesta richiesta={r} />}
                    </div>
                    {r.stato === "in_attesa" && hrProfilo?.id && r.profilo_id === hrProfilo.id && (
                      <Button variant="ghost" size="sm" className="min-h-11 shrink-0 text-xs text-muted-foreground" disabled={ritira.isPending} onClick={() => ritira.mutate(r)}>{tr("Annulla")}</Button>
                    )}
                    {disponibile && <RispondiProposta richiesta={r} />}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
