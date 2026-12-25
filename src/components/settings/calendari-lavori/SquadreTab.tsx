/**
 * Tab Squadre della pagina Squadre e calendari lavori: la tabella, il dialog, e per ogni
 * squadra il collegamento al suo calendario Google (facoltativo).
 */
import { TabellaASchede } from "@/components/common/TabellaASchede";
import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus, Pencil, Trash2, HardHat, FileText, Users } from "lucide-react";
import { useSquadre as useSquadreOperai } from "@/hooks/useOperai";
import { useSchedeManodopera } from "@/hooks/useSchedeManodopera";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  ExternalTeamDialog,
  type ExternalTeamFormData,
} from "@/components/employees/ExternalTeamDialog";
import { ExternalTeamAttachments } from "@/components/employees/ExternalTeamAttachments";
import {
  SQUADRE_OPERAI,
  percorsoSquadra,
} from "@/lib/manodopera/collegamentiSquadre";
import type { ExternalTeam } from "@/types/employees";
import {
  SQUADRA_KIND_LABEL,
  STATO_SYNC_LABEL,
  statoSyncSquadra,
  type StatoSyncSquadra,
} from "@/types/squadre";
import {
  useCollegaCalendarioSquadra,
  useConnessioniGoogleAzienda,
  useEliminaSquadra,
  useSalvaSquadra,
  useSquadre,
  useSubappaltatoriAzienda,
} from "@/hooks/useCalendariLavori";
import { GoogleCalendarPicker } from "./GoogleCalendarPicker";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const STATO_CLASSE: Record<StatoSyncSquadra, string> = {
  non_collegata: "bg-muted text-muted-foreground",
  disattivata: "bg-orange-100 text-orange-800",
  errore: "bg-red-100 text-red-800",
  attiva: "bg-emerald-100 text-emerald-800",
};

export function SquadreTab({ canManage, compact = false }: { canManage: boolean; compact?: boolean }) {
  const t = useT();
  const { schede } = useSchedeManodopera();
  const vedeOperai = schede.includes("operai");
  const [params, setParams] = useSearchParams();
  const squadraRichiesta = params.get("squadra");
  const [cerca, setCerca] = useState("");
  const [tipo, setTipo] = useState("tutte");
  const { data: squadre = [], isLoading, isError, refetch } = useSquadre();
  const { data: subappaltatori = [], isError: erroreDitte, refetch: rileggiDitte } = useSubappaltatoriAzienda();
  const { data: interne = [], isLoading: caricoInterne, isError: erroreInterne, refetch: rileggiInterne } = useSquadreOperai(vedeOperai && squadre.some(s => s.kind === "interna" && s.is_active));
  const salva = useSalvaSquadra();
  const elimina = useEliminaSquadra();
  const collega = useCollegaCalendarioSquadra();
  // Senza un account Google collegato il menu del calendario non ha niente da offrire: lo si dice una volta sola sopra la
  // tabella (con il link per collegarlo) invece di ripeterlo in ogni riga.
  const {
    data: connessioni = [],
    isLoading: caricoConnessioni,
    isError: erroreConnessioni,
  } = useConnessioniGoogleAzienda();
  const senzaAccountGoogle =
    !caricoConnessioni &&
    !erroreConnessioni &&
    connessioni.filter((c) => c.status === "connected").length === 0;

  const [dialogOpen, setDialogOpen] = useState(false);
  const [inModifica, setInModifica] = useState<ExternalTeam | null>(null);
  const [daEliminare, setDaEliminare] = useState<ExternalTeam | null>(null);
  const [allegatiDi, setAllegatiDi] = useState<ExternalTeam | null>(null);
  const [calendarioDi, setCalendarioDi] = useState<string | null>(null);
  const busy = salva.isPending || elimina.isPending || collega.isPending;
  const canWrite = canManage && !isLoading && !isError && !busy;

  const ordinate = useMemo(
    () =>
      [...squadre].sort(
        (a, b) =>
          Number(b.is_active) - Number(a.is_active) ||
          a.name.localeCompare(b.name),
      ),
    [squadre],
  );
  const selezionata = ordinate.find((s) => s.id === squadraRichiesta);
  const visibili = ordinate.filter(
    (s) =>
      selezionata ? s.id === selezionata.id :
      (tipo === "tutte" || (s.kind ?? "esterna") === tipo) &&
      [s.name, s.contact_name, s.email].some((v) =>
        (v ?? "")
          .toLocaleLowerCase("it")
          .includes(cerca.trim().toLocaleLowerCase("it")),
      ),
  );
  const togliRichiesta = () => setParams(prev => { const next = new URLSearchParams(prev); next.delete("squadra"); return next; }, { replace: true });
  const mostraTutte = () => {
    setCerca("");
    setTipo("tutte");
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("squadra");
        return next;
      },
      { replace: true },
    );
  };
  const linkGoogle = new URLSearchParams(params);
  linkGoogle.set("tab", "google");

  const onSubmit = (data: ExternalTeamFormData) => {
    if (!canWrite) return;
    salva.mutate(
      { id: inModifica?.id, ...data, kind: data.kind ?? "esterna" },
      {
        onSuccess: () => {
          setDialogOpen(false);
          setInModifica(null);
        },
      },
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="hidden text-sm text-muted-foreground sm:block">
          {t("Calendari delle squadre interne ed esterne. Componenti e responsabile delle interne si gestiscono in Manodopera e Mezzi.")}
        </p>
        <NuovoInTestata sempre dati={{ etichetta: t("Nuova squadra esterna"), onClick: () => { setInModifica(null); setDialogOpen(true); }, disabled: !canWrite }}>
          <Button
            disabled={!canWrite}
            onClick={() => {
              setInModifica(null);
              setDialogOpen(true);
            }}
            size="sm"
            className="shrink-0 gap-2"
          >
            <Plus className="h-4 w-4" /> {t("Nuova squadra esterna")}
          </Button>
        </NuovoInTestata>
      </div>

      {!isLoading && !isError && <div className="flex flex-wrap gap-2" role="group" aria-label={t("Riepilogo squadre")}>
        {[
          { value: "tutte", titolo: t("Tutte"), count: squadre.length },
          { value: "interna", titolo: t("Interne"), count: squadre.filter(s => s.kind === "interna").length },
          { value: "esterna", titolo: t("Esterne"), count: squadre.filter(s => (s.kind ?? "esterna") === "esterna").length },
        ].map(r => <button key={r.value} type="button" onClick={() => { setTipo(r.value); setCerca(""); togliRichiesta(); }} aria-pressed={!selezionata && tipo === r.value} className={`inline-flex h-10 items-center gap-1.5 rounded-md sm:h-8 border bg-card px-3 text-xs transition hover:border-primary/40 ${!selezionata && tipo === r.value ? "border-primary bg-primary/5 font-medium" : ""}`}>{r.titolo}<span className="tabular-nums text-muted-foreground">{r.count}</span></button>)}
      </div>}
      {erroreInterne && vedeOperai && <div role="alert" className="rounded-lg border p-3 text-sm">{t("Composizione delle squadre interne non disponibile: non significa che siano vuote.")} <Button size="sm" variant="ghost" onClick={() => rileggiInterne()}>{t("Rileggi componenti")}</Button></div>}
      {erroreDitte && <div role="alert" className="rounded-lg border p-3 text-sm">{t("Accessi delle ditte non disponibili.")} <Button size="sm" variant="ghost" onClick={() => rileggiDitte()}>{t("Rileggi ditte")}</Button></div>}
      {isError ? (
        <div role="alert" className="space-y-2 rounded-lg border p-4 text-sm">
          <p>
            {t("Impossibile caricare le squadre. Nessun dato è stato modificato.")}
          </p>
          <Button variant="outline" onClick={() => void refetch()}>
            {t("Riprova")}
          </Button>
        </div>
      ) : isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : ordinate.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center py-12 text-center">
            <HardHat className="mb-3 h-10 w-10 text-muted-foreground/40" />
            <p className="font-medium">{t("Nessuna squadra")}</p>
            <p className="mb-4 text-sm text-muted-foreground">
              {t("Crea le squadre interne dalla gestione operai oppure aggiungi una squadra esterna di posa.")}
            </p>
            <Button
              disabled={!canWrite}
              onClick={() => setDialogOpen(true)}
              className="gap-2"
            >
              <Plus className="h-4 w-4" /> {t("Nuova squadra esterna")}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={t("Cerca squadre e referenti")}
              placeholder={t("Cerca squadra o referente…")}
              value={selezionata ? "" : cerca}
              onChange={(e) => { setCerca(e.target.value); togliRichiesta(); }}
              className="h-8 min-w-0 basis-full text-xs sm:basis-auto sm:w-72 sm:flex-none"
            />
            <span role="status" className="text-xs text-muted-foreground">{t("{n} di {n2} squadre", { n: visibili.length, n2: ordinate.length })}</span>
            {vedeOperai && (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="sm:ml-auto"
              >
                <Link to={SQUADRE_OPERAI}>
                  <Users className="mr-2 h-4 w-4" />
                  {t("Gestisci squadre interne")}
                </Link>
              </Button>
            )}
          </div>
          {squadraRichiesta && (
            <p className="rounded-md border bg-muted/20 px-3 py-2 text-sm">
              {selezionata
                ? t("Calendario di {name}.", { name: String(selezionata.name ?? "") })
                : t("La squadra richiesta non è disponibile in questo elenco.")}{" "}
              <Button
                variant="link"
                size="sm"
                className="h-auto p-0"
                onClick={mostraTutte}
              >
                {t("Mostra tutte le squadre")}
              </Button>
            </p>
          )}
          {senzaAccountGoogle && (
            <p
              role="note"
              className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground"
            >
              {t("Nessun account Google collegato: se vuoi un calendario per ogni squadra,")}{" "}
              <Link
                to={`?${linkGoogle.toString()}`}
                className="font-medium text-primary underline"
              >
                {t("collegalo da «Google Calendar»")}
              </Link>
              .
            </p>
          )}
          <div className="overflow-x-auto rounded-md border bg-card">
            <TabellaASchede come={Table} className={compact ? "tabella-libera block" : "block lg:table"}>
              <TableHeader className={compact ? "hidden" : "hidden lg:table-header-group"}>
                <TableRow>
                  <TableHead>{t("Squadra")}</TableHead>
                  <TableHead className="hidden sm:table-cell">{t("Tipo")}</TableHead>
                  <TableHead className="hidden md:table-cell">
                    {t("Accesso della ditta")}
                  </TableHead>
                  <TableHead>{t("Calendario Google")}</TableHead>
                  <TableHead>{t("Invio a Google")}</TableHead>
                  <TableHead className="w-32" />
                </TableRow>
              </TableHeader>
              <TableBody className={compact ? "block divide-y" : "block lg:table-row-group"}>
                {visibili.map((s) => {
                  const stato = statoSyncSquadra({
                    google_calendar_id: s.google_calendar_id ?? null,
                    google_sync_enabled: !!s.google_sync_enabled,
                    google_last_error: s.google_last_error ?? null,
                  });
                  const composizione = vedeOperai && !erroreInterne ? interne.find(q => q.id === s.id) : undefined;
                  const accesso = subappaltatori.find(
                    (x) => x.id === s.subappaltatore_id,
                  );
                  return (
                    <TableRow
                      key={s.id}
                      className={`${compact ? "flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 [&>td]:block [&>td]:p-0" : "grid grid-cols-2 gap-2 p-3 [&>td]:block [&>td]:p-1 lg:table-row lg:p-0 lg:[&>td]:table-cell lg:[&>td]:p-4"} ${s.is_active ? "" : "opacity-60"}`}
                    >
                      {/* Una squadra è una riga sola: nome a sinistra, comandi a destra; il calendario Google va a capo dove
                          non ci sta. Con la griglia a quattro colonne la ditta spingeva i comandi sotto, a metà riga (22/12/2026). */}
                      <TableCell className={compact ? "min-w-0 flex-1 basis-40" : "col-span-2"}>
                        <span className="flex items-start gap-2 font-medium">
                          <span
                            className="mt-1 inline-block h-3 w-3 shrink-0 rounded-full"
                            style={{ backgroundColor: s.color ?? "#94a3b8" }}
                          />
                          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="min-w-0 break-words">{s.name}</span>
                          {compact && <Badge variant="outline" className="text-xs font-normal">{t(SQUADRA_KIND_LABEL[s.kind ?? "esterna"])}</Badge>}
                          {!s.is_active && (
                            <Badge variant="outline" className="text-xs">
                              {t("inattiva")}
                            </Badge>
                          )}
                          </span>
                        </span>
                        {s.kind === "interna" && vedeOperai && (composizione ? <p className="mt-1 text-xs text-muted-foreground">{t(composizione.componenti.length === 1 ? "{n} operaio" : "{n} operai", { n: composizione.componenti.length })} · {composizione.responsabile ? t("Responsabile: {valore}", { valore: [composizione.responsabile.nome, composizione.responsabile.cognome].filter(Boolean).join(" ") }) : t("Responsabile da assegnare")}</p> : caricoInterne && s.is_active ? <p className="mt-1 text-xs text-muted-foreground" role="status">{t("Caricamento componenti…")}</p> : null)}
                        {s.kind !== "interna" && s.contact_name && <p className="mt-1 text-xs text-muted-foreground">{t("Referente: {contact_name}", { contact_name: String(s.contact_name ?? "") })}</p>}
                        {compact && s.kind !== "interna" && (accesso || erroreDitte) && (
                          <p className="mt-0.5 break-words text-xs text-muted-foreground">
                            {t("Accesso della ditta")}: {accesso ? (accesso.user_email ?? accesso.ragione_sociale) : t("Non disponibile")}
                          </p>
                        )}
                        {s.kind === "interna" && !vedeOperai && (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {t("Componenti gestiti da chi ha accesso agli operai.")}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className={compact ? "!hidden" : "text-xs text-muted-foreground lg:text-sm"}>
                        {t(SQUADRA_KIND_LABEL[s.kind ?? "esterna"])}
                      </TableCell>
                      <TableCell
                        className={`text-xs text-muted-foreground lg:text-sm ${compact ? "!hidden" : accesso || erroreDitte ? "" : "max-lg:!hidden"}`}
                      >
                        {accesso
                          ? (accesso.user_email ?? accesso.ragione_sociale)
                          : erroreDitte ? t("Non disponibile") : "—"}
                      </TableCell>
                      <TableCell
                        className={
                          senzaAccountGoogle
                            ? compact ? "!hidden" : "col-span-2 max-lg:!hidden"
                            : compact ? "order-last basis-full lg:order-none lg:basis-auto" : "col-span-2"
                        }
                      >
                        {senzaAccountGoogle && (
                          <span className="text-muted-foreground">
                            —
                            <span className="sr-only">
                              {" "}
                              {t("Calendario non collegato")}
                            </span>
                          </span>
                        )}
                        {!senzaAccountGoogle && (
                          <Button
                            variant="link"
                            size="sm"
                            className="h-auto px-0 text-xs lg:hidden"
                            onClick={() =>
                              setCalendarioDi(
                                calendarioDi === s.id ? null : s.id,
                              )
                            }
                            aria-expanded={calendarioDi === s.id}
                          >
                            {calendarioDi === s.id
                              ? t("Chiudi calendario")
                              : t("Calendario Google")}
                          </Button>
                        )}
                        <div
                          className={
                            calendarioDi === s.id
                              ? "mt-2 lg:mt-0"
                              : "hidden lg:block"
                          }
                        >
                          <GoogleCalendarPicker
                            senzaAccount="nascondi"
                            disabled={!canWrite}
                            value={{
                              google_connection_id:
                                s.google_connection_id ?? null,
                              google_calendar_id: s.google_calendar_id ?? null,
                            }}
                            onChange={(next) =>
                              collega.mutate({ id: s.id, ...next })
                            }
                          />
                          {s.google_last_error && (
                            <p className="mt-1 text-xs text-red-700">
                              {s.google_last_error}
                            </p>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className={compact && stato === "non_collegata" ? "!hidden" : undefined}>
                        <div className="flex flex-wrap items-center gap-2">
                          {/* «Nessun calendario» ripete le tendine vuote accanto: nella riga compatta la cella
                              compare solo quando c'è qualcosa da dire (attiva, spenta, errore). */}
                          <Badge className={STATO_CLASSE[stato]}>
                            {STATO_SYNC_LABEL[stato]}
                          </Badge>
                          {s.google_calendar_id && (
                            <Switch
                              checked={!!s.google_sync_enabled}
                              disabled={!canWrite}
                              aria-label={t("Invia a Google Calendar: {name}", { name: String(s.name ?? "") })}
                              onCheckedChange={(on) =>
                                collega.mutate({
                                  id: s.id,
                                  google_connection_id:
                                    s.google_connection_id ?? null,
                                  google_calendar_id:
                                    s.google_calendar_id ?? null,
                                  google_sync_enabled: on,
                                })
                              }
                            />
                          )}
                        </div>
                      </TableCell>
                      <TableCell className={compact ? "ml-auto" : undefined}>
                        <div className="flex justify-end gap-1 [&>*]:h-8 [&>*]:w-8 max-md:[&>*]:h-10 max-md:[&>*]:w-10">
                          {s.kind === "interna" && vedeOperai && (
                            <Button asChild variant="ghost" size="icon" title={t("Componenti e responsabile")}>
                              <Link to={percorsoSquadra(SQUADRE_OPERAI, s.id)} aria-label={`${t("Componenti e responsabile")}: ${s.name}`}>
                                <Users className="h-4 w-4" />
                              </Link>
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={t("Documenti {name}", { name: String(s.name ?? "") })}
                            onClick={() => setAllegatiDi(s)}
                          >
                            <FileText className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={!canWrite}
                            aria-label={t("Modifica {name}", { name: String(s.name ?? "") })}
                            onClick={() => {
                              setInModifica(s);
                              setDialogOpen(true);
                            }}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          {s.kind !== "interna" && (
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={!canWrite}
                              aria-label={t("Elimina {name}", { name: String(s.name ?? "") })}
                              onClick={() => setDaEliminare(s)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </TabellaASchede>
            {!visibili.length && (
              <div className="space-y-2 p-6 text-center text-sm text-muted-foreground">
                <p>{t("Nessuna squadra corrisponde ai filtri.")}</p>
                <Button variant="link" onClick={mostraTutte}>
                  {t("Azzera i filtri")}
                </Button>
              </div>
            )}
          </div>
        </>
      )}

      <ExternalTeamDialog
        open={dialogOpen}
        onOpenChange={(v) => {
          setDialogOpen(v);
          if (!v) setInModifica(null);
        }}
        team={
          inModifica
            ? {
                id: inModifica.id,
                name: inModifica.name,
                contact_name: inModifica.contact_name,
                phone: inModifica.phone,
                email: inModifica.email,
                notes: inModifica.notes,
                is_active: inModifica.is_active,
                vat_rate: inModifica.vat_rate,
                kind: inModifica.kind ?? "esterna",
                subappaltatore_id: inModifica.subappaltatore_id ?? null,
                leader_user_id: inModifica.leader_user_id ?? null,
                color: inModifica.color ?? null,
              }
            : null
        }
        subappaltatori={subappaltatori}
        onSave={onSubmit}
        isSaving={salva.isPending}
        tipoBloccato
      />

      {allegatiDi && (
        <ExternalTeamAttachments
          team={{ id: allegatiDi.id, name: allegatiDi.name }}
          open={!!allegatiDi}
          onOpenChange={(v) => !v && setAllegatiDi(null)}
        />
      )}

      <AlertDialog
        open={!!daEliminare}
        onOpenChange={(v) => !v && setDaEliminare(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare «{name}»?", { name: String(daEliminare?.name ?? "") })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Se la squadra ha assegnazioni o uno storico delle composizioni, non si può eliminare: disattivala per non proporla nei nuovi incarichi.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground"
              disabled={!canWrite}
              onClick={(e) => {
                e.preventDefault();
                if (daEliminare && canWrite)
                  elimina.mutate(daEliminare.id, {
                    onSuccess: () => setDaEliminare(null),
                  });
              }}
            >
              {t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
