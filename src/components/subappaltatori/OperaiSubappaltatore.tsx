import { ProfiloOperaioEsterno } from "@/components/subappaltatori/ProfiloOperaioEsterno";
import { settimanaDitta } from "@/lib/subappaltatori/pianificazioneDitta";
import { addDays, format, parseISO } from "date-fns";
import { UniformSelect } from "@/components/ui/uniform-select";
import { QualificheAddetto } from "@/components/sicurezza/QualificheAddetto";
import { useState } from "react";
import {
  useOperaiEsterni,
  useAssegnazioniEsterne,
  useCommesseFascicolo,
  useFasiFascicolo,
  useScriviFascicolo,
} from "@/hooks/useFascicoloCantiere";
import { usePermissions } from "@/hooks/usePermissions";
import { DpiEsterni } from "@/components/sicurezza/DpiEsterni";
import {
  errorePeriodo,
  oggiSicurezza,
  type OperaioEsterno,
} from "@/lib/sicurezza/fascicolo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Plus, Pencil, Users, MapPin, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function OperaiSubappaltatore({
  companyId,
  subId,
}: {
  companyId: string;
  subId: string;
}) {
  const t = useT();
  const perms = usePermissions();
  const ambito = { companyId, subId };
  const operai = useOperaiEsterni(ambito);
  const assegnazioni = useAssegnazioniEsterne(ambito);
  const commesse = useCommesseFascicolo(companyId);
  const salva = useScriviFascicolo("subappaltatori_operai", companyId);
  const assegna = useScriviFascicolo("subappaltatori_assegnazioni", companyId);
  const [form, setForm] = useState<{
    id?: string;
    nome: string;
    cognome: string;
    mansione: string;
    telefono: string;
    attivo: boolean;
  } | null>(null);
  const [assegnato, setAssegnato] = useState<OperaioEsterno | null>(null);
  const [assegnazioneId, setAssegnazioneId] = useState<string | undefined>();
  const [squadra,setSquadra]=useState<string[]>([]);
  const [giorno,setGiorno]=useState(oggiSicurezza());
  const [dest, setDest] = useState({
    order_id: "",
    fase_id: "",
    dal: giorno,
    al: "",
    area: "",
    attivita: "",
  });
  const fasi = useFasiFascicolo(companyId, dest.order_id || undefined);
  const [archiviati, setArchiviati] = useState(false);
  const [dotazioni, setDotazioni] = useState(false);
  const [qualifichePersona, setQualifichePersona] =
    useState<OperaioEsterno | null>(null);
  const [operaioDpi, setOperaioDpi] = useState<string | undefined>();
  const [cerca, setCerca] = useState("");
  const scrive = perms.canViewSicurezzaCantiere && !perms.solaLettura;
  if (!perms.canViewSicurezzaCantiere)
    return (
      <p className="rounded-lg border p-4 text-sm text-muted-foreground">
        {t("Per consultare gli addetti esterni e i loro requisiti serve il permesso Sicurezza cantiere.")}
      </p>
    );
  const righe = (operai.data ?? []).filter(
    (o) =>
      (archiviati || o.attivo) &&
      `${o.nome} ${o.cognome} ${o.mansione}`
        .toLowerCase()
        .includes(cerca.toLowerCase()),
  );
  const selezionati=assegnato?[assegnato.id,...squadra]:[];
  const sovrapposizioni=(assegnazioni.data??[]).filter(a=>a.id!==assegnazioneId&&selezionati.includes(a.operaio_id)
    && (!dest.al||a.dal<=dest.al)&&(!a.al||a.al>=dest.dal));
  const duplicato=sovrapposizioni.some(a=>a.order_id===dest.order_id&&a.dal===dest.dal&&(a.al||"")===dest.al
    &&(a.fase_id||"")===dest.fase_id&&a.attivita===dest.attivita&&(a.area||"")===dest.area);
  const settimana = settimanaDitta(giorno, assegnazioni.data ?? []);
  const occupati = settimana.find(g=>g.data===giorno)?.cantieri ?? new Map<string,Set<string>>();
  const spostaSettimana = (delta:number) => setGiorno(format(addDays(parseISO(giorno),delta),"yyyy-MM-dd"));
  const invia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    try {
      await salva.mutateAsync({ ...form, subappaltatore_id: subId });
      setForm(null);
      toast.success(t("Operaio esterno salvato"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Salvataggio non riuscito"));
    }
  };
  const inviaAssegnazione = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assegnato || duplicato || assegna.isPending) return;
    if(assegnazioni.isError||!assegnazioni.data||!operai.data||selezionati.some(id=>!operai.data?.some(o=>o.id===id&&(o.attivo||!!assegnazioneId)))){
      toast.error(t("Ricarica gli addetti e le assegnazioni prima di salvare."));return;
    }
    if (
      dest.fase_id &&
      (fasi.isLoading ||
        fasi.isError ||
        !fasi.data?.some((f) => f.id === dest.fase_id))
    ) {
      toast.error(t("Rileggi le fasi della commessa prima di salvare."));
      return;
    }
    const errore = errorePeriodo(dest.dal, dest.al);
    if (errore) {
      toast.error(errore);
      return;
    }
    try {
      await assegna.mutateAsync({
        ...dest,
        id: assegnazioneId,
        al: dest.al || null,
        fase_id: dest.fase_id || null,
        subappaltatore_id: subId,
        ...(squadra.length?{squadra:selezionati}:{operaio_id:assegnato.id}),
      });
      setAssegnato(null);
      toast.success(t("Assegnazione salvata sulla commessa"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Assegnazione non salvata"));
    }
  };
  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 border-b bg-muted/20 p-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4" />
            {t("Operai dell’impresa")}
          </CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Organico esterno e assegnazioni ai cantieri. Ogni operaio resta distinto dai tuoi dipendenti.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setOperaioDpi(undefined);
              setDotazioni(true);
            }}
          >
            {t("Dotazioni DPI")}
          </Button>
          {scrive && !!operai.data?.length && (
            <Button
              onClick={() =>
                setForm({
                  nome: "",
                  cognome: "",
                  mansione: "",
                  telefono: "",
                  attivo: true,
                })
              }
            >
              <Plus className="mr-1 h-4 w-4" />
              {t("Aggiungi operaio")}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4 p-4">
        {qualifichePersona && (
          <Dialog
            open
            onOpenChange={(o) => {
              if (!o) setQualifichePersona(null);
            }}
          >
            <DialogContent className="max-w-3xl max-h-[90dvh] overflow-y-auto">
              <DialogHeader className="border-b bg-primary/5 p-5 pr-12">
                <DialogTitle>{t("Qualifiche di {nome} {cognome}", { nome: String(qualifichePersona.nome ?? ""), cognome: String(qualifichePersona.cognome ?? "") })}</DialogTitle>
                <DialogDescription>
                  {t("Gli originali restano nei Documenti dell’impresa, collegati al singolo operaio. Le qualifiche non vengono copiate fra persone o aziende.")}
                </DialogDescription>
              </DialogHeader>
              <QualificheAddetto
                key={companyId + qualifichePersona.id}
                companyId={companyId}
                tipo="esterno"
                personaId={qualifichePersona.id}
                apertoIniziale
              />
            </DialogContent>
          </Dialog>
        )}

        {dotazioni && (
          <Dialog open onOpenChange={setDotazioni}>
            <DialogContent className="max-h-[90dvh] max-w-4xl overflow-y-auto">
              <DialogHeader className="border-b bg-primary/5 p-5 pr-12">
                <DialogTitle>{t("Dotazioni DPI degli operai esterni")}</DialogTitle>
                <DialogDescription>
                  {t("Il registro resta collegato a questa impresa e ai suoi operai. Le commesse recuperano le registrazioni pertinenti senza copiarle.")}
                </DialogDescription>
              </DialogHeader>
              <DpiEsterni
                ambito={{
                  companyId,
                  subId,
                  data: oggiSicurezza(),
                  operaioId: operaioDpi,
                }}
                apertoIniziale
              />
              <DialogFooter className="border-t pt-4">
                <Button variant="outline" onClick={() => setDotazioni(false)}>
                  {t("Chiudi dotazioni")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
        {!!operai.data?.length &&
          assegnazioni.data &&
          !operai.isError &&
          !assegnazioni.isError && (
            <div className="grid grid-cols-3 gap-3">
              {[
                ["Addetti attivi", operai.data.filter((o) => o.attivo).length],
                [
                  "Cantieri con addetti",
                  new Set(assegnazioni.data.map((a) => a.order_id)).size,
                ],
                ["Periodi assegnati", assegnazioni.data.length],
              ].map(([label, valore]) => (
                <div key={String(label)} className="rounded-xl border p-3">
                  <p className="text-xs text-muted-foreground">{t(String(label))}</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums">
                    {valore}
                  </p>
                </div>
              ))}
            </div>
          )}
        {!!operai.data?.length && assegnazioni.data && !assegnazioni.isError && <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted/40 p-3 text-sm">
          <div className="flex w-full flex-wrap items-center gap-2">
            <label>{t("Pianificazione")} <input aria-label={t("Giorno di lavoro")} className="rounded border bg-background p-2" type="date" min="2000-01-01" max="2099-12-31" value={giorno} onChange={e=>{if(e.target.validity.valid)setGiorno(e.target.value||oggiSicurezza())}}/></label>
            <Button size="sm" variant="outline" onClick={()=>spostaSettimana(-7)}>{t("Settimana precedente")}</Button>
            <Button size="sm" variant="outline" onClick={()=>setGiorno(oggiSicurezza())}>{t("Oggi")}</Button>
            <Button size="sm" variant="outline" onClick={()=>spostaSettimana(7)}>{t("Settimana successiva")}</Button>
          </div>
          <div role="group" aria-label={t("Addetti assegnati per giorno")} className="grid w-full grid-cols-7 gap-1">
            {settimana.map((g,i)=><button type="button" key={g.data} aria-pressed={giorno===g.data}
              className="rounded-lg border bg-card px-0.5 py-2 text-xs aria-pressed:border-orange-200 dark:aria-pressed:border-orange-500/40 aria-pressed:bg-primary/10"
              onClick={()=>setGiorno(g.data)}>
              {t(["Lun","Mar","Mer","Gio","Ven","Sab","Dom"][i])} {g.data.slice(-2)}
              <strong className="block text-base">{g.cantieri.size}{g.sovrapposti>0 && <span className="text-amber-700"> !</span>}</strong>
            </button>)}
          </div>
          <p className="w-full text-xs text-muted-foreground">{t("Addetti assegnati per giorno")} · {t("! indica incarichi su più cantieri")}</p>
          <div className="grid w-full gap-3 md:grid-cols-2">
            <div><strong>{t("Incarichi del giorno")}</strong>
              {!occupati.size && <p>{t("Nessuna assegnazione")}</p>}
              {operai.data.filter(o=>occupati.has(o.id)).map(o=>{
                const ids = [...(occupati.get(o.id) ?? [])];
                return <p className="break-words" key={o.id}>{o.nome} {o.cognome} · {ids.map(id=>commesse.data?.find(c=>c.id===id)?.order_code || t("Commessa")).join(", ")}
                  {ids.length>1 && <span className="text-amber-800"> · {t("Verifica sovrapposizione")}</span>}</p>
              })}
            </div>
          <div className="min-w-0 flex-1 basis-52"><strong>{t("Senza incarico registrato")}</strong>
          <p className="break-words">{operai.data.filter(o=>o.attivo&&!occupati.has(o.id)).map(o=>o.nome+" "+o.cognome).join(", ")||"—"}</p></div>
          </div>
        </div>}
        {!!operai.data?.length && (
          <div className="flex flex-wrap items-center gap-3">
            <Input
              className="max-w-sm"
              aria-label={t("Cerca operaio esterno")}
              placeholder={t("Cerca nome o mansione…")}
              value={cerca}
              onChange={(e) => setCerca(e.target.value)}
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={archiviati}
                onChange={(e) => setArchiviati(e.target.checked)}
              />
              {t("Mostra anche cessati")}
            </label>
          </div>
        )}
        {operai.isError || assegnazioni.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {t("Non riesco a leggere organico o assegnazioni.")}{" "}
            <Button
              variant="link"
              onClick={() => {
                void operai.refetch();
                void assegnazioni.refetch();
              }}
            >
              {t("Riprova")}
            </Button>
          </p>
        ) : operai.isLoading ? (
          <p>{t("Caricamento operai…")}</p>
        ) : !righe.length ? (
          <div className="flex flex-col items-center rounded-xl border border-dashed bg-muted/10 px-5 py-8 text-center">
            <div className="mb-3 rounded-xl bg-primary/5 p-3 text-primary">
              <Users className="h-6 w-6" />
            </div>
            <h3 className="font-semibold">
              {operai.data?.length
                ? t("Nessun operaio corrisponde ai filtri")
                : t("Aggiungi gli addetti di questa impresa")}
            </h3>
            <p className="mt-2 max-w-lg text-sm text-muted-foreground">
              {operai.data?.length
                ? t("Prova un altro nome o mostra anche gli addetti cessati.")
                : t("Registra nome e mansione, poi assegna ciascun operaio alla commessa e al periodo di lavoro. Qualifiche, documenti e DPI restano collegati alla persona.")}
            </p>
            {operai.data?.length ? (
              <Button
                variant="outline"
                className="mt-4"
                onClick={() => {
                  setCerca("");
                  setArchiviati(true);
                }}
              >
                {t("Reimposta filtri")}
              </Button>
            ) : (
              scrive && (
                <Button
                  className="mt-4"
                  onClick={() =>
                    setForm({
                      nome: "",
                      cognome: "",
                      mansione: "",
                      telefono: "",
                      attivo: true,
                    })
                  }
                >
                  <Plus className="mr-2 h-4 w-4" />
                  {t("Aggiungi il primo operaio")}
                </Button>
              )
            )}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="p-3 text-left">{t("Operaio")}</th>
                  <th className="p-3 text-left">{t("Mansione")}</th>
                  <th className="p-3 text-left">{t("Commesse e periodi")}</th>
                  <th className="p-3 text-right">{t("Azioni")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {righe.map((o) => (
                  <tr key={o.id}>
                    <td className="p-3 align-top">
                      <p className="font-medium">
                        {o.nome} {o.cognome}
                      </p>
                      <ProfiloOperaioEsterno id={o.id} nome={o.nome+" "+o.cognome} scrive={scrive} attivo={o.attivo}/>
                      {!o.attivo && <Badge variant="outline">{t("Cessato")}</Badge>}
                      {o.telefono && (
                        <a
                          href={`tel:${o.telefono}`}
                          className="mt-1 block text-xs text-primary"
                        >
                          {o.telefono}
                        </a>
                      )}
                    </td>
                    <td className="p-3 align-top">{o.mansione}</td>
                    <td className="p-3 align-top">
                      {(assegnazioni.data ?? [])
                        .filter((a) => a.operaio_id === o.id)
                        .map((a) => (
                          <p key={a.id} className="mb-2 text-xs">
                            <a
                              className="font-medium text-primary"
                              href={`/azienda/ordini/${a.order_id}`}
                            >
                              {commesse.data?.find((c) => c.id === a.order_id)
                                ?.order_code ?? t("Commessa")}
                            </a>
                            <br />
                            {a.dal} → {a.al ?? t("fine da definire")}
                            {a.area ? ` · ${a.area}` : ""}
                            {a.fase_id
                              ? ` ${t("· fase specifica")}`
                              : ` ${t("· tutte le fasi")}`}
                            <br />
                            {a.attivita}
                            {scrive && (
                              <Button
                                size="sm"
                                variant="link"
                                className="ml-1 h-auto p-0 text-xs"
                                onClick={() => {
                                  setSquadra([]);setAssegnazioneId(a.id);
                                  setDest({
                                    order_id: a.order_id,
                                    fase_id: a.fase_id ?? "",
                                    dal: a.dal,
                                    al: a.al ?? "",
                                    area: a.area ?? "",
                                    attivita: a.attivita,
                                  });
                                  setAssegnato(o);
                                }}
                              >
                                {t("Modifica periodo")}
                              </Button>
                            )}
                          </p>
                        ))}
                      {!(assegnazioni.data ?? []).some(
                        (a) => a.operaio_id === o.id,
                      ) && (
                        <span className="text-xs text-muted-foreground">
                          {t("Non assegnato")}
                        </span>
                      )}
                    </td>
                    <td className="p-3 align-top text-right">
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={t("Qualifiche di {nome} {cognome}", { nome: String(o.nome ?? ""), cognome: String(o.cognome ?? "") })}
                          onClick={() => setQualifichePersona(o)}
                        >
                          {t("Qualifiche")}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={t("Dotazioni DPI di {nome} {cognome}", { nome: String(o.nome ?? ""), cognome: String(o.cognome ?? "") })}
                          onClick={() => {
                            setOperaioDpi(o.id);
                            setDotazioni(true);
                          }}
                        >
                          DPI
                        </Button>
                        {scrive && (
                          <>
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={t("Modifica {nome} {cognome}", { nome: String(o.nome ?? ""), cognome: String(o.cognome ?? "") })}
                              onClick={() =>
                                setForm({
                                  id: o.id,
                                  nome: o.nome,
                                  cognome: o.cognome,
                                  mansione: o.mansione,
                                  telefono: o.telefono ?? "",
                                  attivo: o.attivo,
                                })
                              }
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            {o.attivo && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setSquadra([]);setAssegnazioneId(undefined);
                                  setDest({
                                    order_id: "",
                                    fase_id: "",
                                    dal: giorno,
                                    al: "",
                                    area: "",
                                    attivita: o.mansione,
                                  });
                                  setAssegnato(o);
                                }}
                              >
                                <MapPin className="mr-1 h-4 w-4" />
                                {t("Assegna")}
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
      <Dialog
        open={!!form}
        onOpenChange={(v) => {
          if (!v && !salva.isPending) setForm(null);
        }}
      >
        <DialogContent ampiezza="conferma" struttura="scorrevole" className="p-0 gap-0 [&>.commessa-modal-body]:p-5">
          <DialogHeader className="border-b bg-primary/5 p-5 pr-12">
            <DialogTitle>
              {form?.id
                ? t("Modifica operaio esterno")
                : t("Aggiungi operaio esterno")}
            </DialogTitle>
            <DialogDescription>
              {t("L’addetto appartiene a questo subappaltatore. L’inserimento non crea un account.")}
            </DialogDescription>
          </DialogHeader>
          {form && (
            <form onSubmit={invia} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
              {(["nome", "cognome", "mansione", "telefono"] as const).map(
                (k) => (
                  <div key={k}>
                    <Label htmlFor={`est-${k}`}>
                      {k === "nome"
                        ? t("Nome")
                        : k === "cognome"
                          ? t("Cognome")
                          : k === "mansione"
                            ? t("Mansione")
                            : t("Telefono")}
                    </Label>
                    <Input
                      id={`est-${k}`} type={k==="telefono"?"tel":"text"}
                      required={k !== "telefono"}
                      value={form[k]}
                      onChange={(e) =>
                        setForm({ ...form, [k]: e.target.value })
                      }
                    />
                  </div>
                ),
              )}
              </div>
              <label className="flex items-center gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
                <input
                  type="checkbox"
                  checked={form.attivo}
                  onChange={(e) =>
                    setForm({ ...form, attivo: e.target.checked })
                  }
                />
                {t("Addetto attivo nell’impresa")}
              </label>
              <DialogFooter className="border-t pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setForm(null)}
                  disabled={salva.isPending}
                >
                  {t("Annulla")}
                </Button>
                <Button disabled={salva.isPending}>
                  {salva.isPending && (
                    <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                  )}
                  {t("Salva operaio")}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!assegnato}
        onOpenChange={(v) => {
          if (!v && !assegna.isPending) setAssegnato(null);
        }}
      >
        <DialogContent ampiezza="conferma" struttura="scorrevole" className="p-0 gap-0 [&>.commessa-modal-body]:p-5">
          <DialogHeader className="border-b bg-primary/5 p-5 pr-12">
            <DialogTitle>{t("Assegna {nome} {cognome}", { nome: String(assegnato?.nome ?? ""), cognome: String(assegnato?.cognome ?? "") })}</DialogTitle>
            <DialogDescription>
              {t("Scegli il cantiere e il periodo effettivo dell’incarico operativo.")}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={inviaAssegnazione} className="space-y-4">
            {!assegnazioneId && (operai.data??[]).some(o=>o.attivo&&o.id!==assegnato?.id)&&<details className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-medium">{t("Assegna anche altri addetti")} · {squadra.length}</summary>
              <p className="text-xs text-muted-foreground">{t("Stessa commessa, periodo e attività per tutti gli addetti selezionati.")}</p>
              {operai.data?.filter(o=>o.attivo&&o.id!==assegnato?.id).map(o=><label key={o.id} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" disabled={assegna.isPending} checked={squadra.includes(o.id)} onChange={e=>setSquadra(e.target.checked?[...squadra,o.id]:squadra.filter(id=>id!==o.id))}/>{o.nome} {o.cognome} · {o.mansione}</label>)}
            </details>}
            <div>
              <Label htmlFor="est-commessa">{t("Commessa")}</Label>
              {commesse.isError ? (
                <p role="alert">
                  {t("Commesse non disponibili.")}{" "}
                  <Button
                    type="button"
                    variant="link"
                    onClick={() => commesse.refetch()}
                  >
                    {t("Riprova")}
                  </Button>
                </p>
              ) : (
                <UniformSelect
                  id="est-commessa"
                  required
                  className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                  value={dest.order_id}
                  onChange={(e) =>
                    setDest({ ...dest, order_id: e.target.value, fase_id: "" })
                  }
                >
                  <option value="">{t("Scegli la commessa")}</option>
                  {commesse.data?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.order_code} · {c.description?.slice(0, 70)}
                    </option>
                  ))}
                </UniformSelect>
              )}
            </div>
            <div>
              <Label htmlFor="est-fase">{t("Fase di lavoro")}</Label>
              <UniformSelect
                id="est-fase"
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={dest.fase_id}
                disabled={!dest.order_id || fasi.isLoading || fasi.isError}
                onChange={(e) => setDest({ ...dest, fase_id: e.target.value })}
              >
                <option value="">{t("Tutte le fasi della commessa")}</option>
                {fasi.data?.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </UniformSelect>
              {fasi.isError && (
                <p role="alert" className="text-sm">
                  {t("Fasi non disponibili.")}{" "}
                  <Button
                    type="button"
                    variant="link"
                    onClick={() => void fasi.refetch()}
                  >
                    {t("Riprova")}
                  </Button>
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {t("La fase limita l’assegnazione; il periodo viene confermato qui e non segue automaticamente le date del cronoprogramma.")}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="est-dal">{t("Dal")}</Label>
                <Input
                  id="est-dal"
                  type="date"
                  required
                  value={dest.dal}
                  onChange={(e) => setDest({ ...dest, dal: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="est-al">{t("Al")}</Label>
                <Input
                  id="est-al"
                  type="date"
                  min={dest.dal}
                  value={dest.al}
                  onChange={(e) => setDest({ ...dest, al: e.target.value })}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="est-area">{t("Area di lavoro")}</Label>
              <Input
                id="est-area"
                value={dest.area}
                onChange={(e) => setDest({ ...dest, area: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="est-attivita">{t("Attività affidata")}</Label>
              <Input
                id="est-attivita"
                required
                value={dest.attivita}
                onChange={(e) => setDest({ ...dest, attivita: e.target.value })}
              />
            </div>
            {!!sovrapposizioni.length&&<div role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
              <strong>{duplicato?t("Assegnazione già presente"):t("Altri incarichi nello stesso periodo")}</strong>
              {sovrapposizioni.map(a=>{const o=operai.data?.find(o=>o.id===a.operaio_id);return <p key={a.id}>{o?.nome} {o?.cognome} · {commesse.data?.find(c=>c.id===a.order_id)?.order_code} · {a.dal} → {a.al||"…"}</p>})}
            </div>}
            <DialogFooter className="border-t pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAssegnato(null)}
                disabled={assegna.isPending}
              >
                {t("Annulla")}
              </Button>
              <Button disabled={assegna.isPending || !dest.order_id || duplicato || !assegnazioni.data || assegnazioni.isError}>
                {t("Salva assegnazione")}{squadra.length>0?" · "+selezionati.length:""}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
