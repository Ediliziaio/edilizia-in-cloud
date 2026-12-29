// src/components/settings/ModelliPagamentoConfig.tsx
import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useState, type ReactNode } from "react";
import {
  Copy,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useModelliPagamento } from "@/hooks/useModelliPagamento";
import {
  bozzaPagamentoDaModello,
  bozzaPagamentoVuota,
  modelliPagamentoMancanti,
  modelliPagamentoPerInizializzare,
  type BozzaModelloPagamento,
  type ModelloPagamento,
} from "@/lib/orders/modelliPagamento";
import ModelloPagamentoEditor from "./ModelloPagamentoEditor";
import AnteprimaModelloPagamento from "./AnteprimaModelloPagamento";
import { riepilogoPagamento } from "./testiPagamento";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";

const testoMancanti = (n: number, t: (testo: string, valori?: Record<string, string | number>) => string): string =>
  n === 1
    ? t("Ti manca 1 modello di partenza.")
    : t("Ti mancano {n} modelli di partenza.", { n });
const AVVISO =
  "rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground";

/** `evidenziata`: la sezione è quella a cui porta l'indirizzo con l'àncora (`…/modelli-pagamento#modelli`). */
export default function ModelliPagamentoConfig({
  evidenziata = false,
  regolaSal,
}: {
  evidenziata?: boolean;
  regolaSal?: ReactNode;
}) {
  const t = useT();
  const { role } = useAuth();
  const permissions = usePermissions();
  const puoModificare =
    !permissions.isLoading &&
    (role === "company_admin" ||
      role === "super_admin" ||
      !!permissions.canEditSettingsOrders) && !azioneNegata(permissions, "can_view_settings_orders.3", false);
  const {
    modelli,
    offerti,
    inizializzati,
    predefinito,
    disponibile,
    isLoading,
    refetch,
    salva,
    elimina,
    inizializza,
    impostazioni,
  } = useModelliPagamento();
  const [bozza, setBozza] = useState<BozzaModelloPagamento | null>(null);
  const [daEliminare, setDaEliminare] = useState<ModelloPagamento | null>(null);
  const [scelto, setScelto] = useState<string | null>(null);
  const [cerca, setCerca] = useState("");
  const [filtro, setFiltro] = useState("tutti");
  /** Sugli schermi stretti l'anteprima si apre sopra l'elenco: in fondo alla pagina non la vedeva nessuno. */
  const [anteprimaAperta, setAnteprimaAperta] = useState(false);
  const visibili = offerti.filter(
    (m) =>
      (filtro === "tutti" ||
        (filtro === "sal") ===
          m.righe.some((r) => r.evento === "sal_numero")) &&
      [m.nome, m.descrizione, riepilogoPagamento(m.righe, t)]
        .join(" ")
        .toLocaleLowerCase("it")
        .includes(cerca.trim().toLocaleLowerCase("it")),
  );
  // I filtri cambiano solo l’anteprima, senza riscrivere la scelta manuale o la stella.
  const modelloScelto =
    visibili.find((m) => m.id === scelto) ??
    visibili.find((m) => m.id === predefinito) ??
    visibili[0];

  // L'apertura della pagina non scrive dati (come i modelli di fasi, dall'08/10/2026): i modelli di partenza si offrono
  // comunque nel modulo di nuova commessa, e diventano dell'azienda solo quando si preme «Importa modelli standard».
  const preparaModelli = inizializza.mutate;

  const mancanti = inizializzati ? modelliPagamentoMancanti(modelli) : 0;
  const preparazione =
    disponibile && !inizializzati && puoModificare && !isLoading;
  const busy = salva.isPending || elimina.isPending || inizializza.isPending;
  const puoAgire = puoModificare && disponibile && !isLoading && !busy;
  const scegliModello = (id: string) => {
    setScelto(id);
    if (window.matchMedia("(max-width: 1279px)").matches) setAnteprimaAperta(true);
  };

  const importa = () =>
    preparaModelli({
      modelli: modelliPagamentoPerInizializzare(),
      soloMancanti: false,
    });
  const ripristina = () =>
    inizializza.mutate(
      { modelli: modelliPagamentoPerInizializzare(), soloMancanti: true },
      {
        onSuccess: (n) =>
          toast.success(n === 1 ? t("1 modello rimesso") : t("{n} modelli rimessi", { n: String(n ?? "") })),
      },
    );

  const pannelloAnteprima = (inFinestra: boolean) => modelloScelto && (
    <div className="flex min-w-0 flex-col gap-3">
      <AnteprimaModelloPagamento modello={modelloScelto} inFinestra={inFinestra} />
      {puoAgire && modelloScelto.origine === "partenza" && (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => {
            setAnteprimaAperta(false);
            setBozza(bozzaPagamentoDaModello(modelloScelto, true));
          }}
        >
          <Copy className="mr-1 h-4 w-4" />
          {t("Crea da questo standard")}
        </Button>
      )}
      {!disponibile && (
        <p className="text-xs text-orange-800">
          {t("L’elenco aziendale non è disponibile: l’anteprima mostra uno standard di riferimento.")}
        </p>
      )}
    </div>
  );

  return (
    <>
      <div
        className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]"
      >
        <SezioneImpostazione
          id="modelli"
          titolo={t("Come si paga")}
          descrizione={t("Con la stella scegli quello con cui partono le commesse nuove. Le commesse già fatte non cambiano.")}
          azione={
            puoAgire ? (
              <NuovoInTestata sempre dati={{ etichetta: t("Nuovo modello"), onClick: () => setBozza(bozzaPagamentoVuota()) }}>
                <Button size="sm" onClick={() => setBozza(bozzaPagamentoVuota())}>
                  <Plus className="mr-1 h-4 w-4" />
                  {t("Nuovo modello")}
                </Button>
              </NuovoInTestata>
            ) : undefined
          }
          evidenziata={evidenziata}
        >
          <div className="min-w-0 space-y-2 px-4 py-3">
            {isLoading && (
              <p role="status" className={AVVISO}>
                {t("Caricamento modelli…")}
              </p>
            )}
            {!isLoading && !disponibile && (
              <div
                role="alert"
                className={`${AVVISO} flex flex-wrap items-center justify-between gap-3`}
              >
                <span>
                  {t("Non riesco a leggere i modelli in questo momento. Riprova tra poco.")}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void refetch()}
                >
                  {t("Riprova")}
                </Button>
              </div>
            )}
            {preparazione && !busy && !inizializza.isError && (
              <div className={`${AVVISO} flex flex-wrap items-center justify-between gap-2`}>
                <p>
                  {t("Importa gli standard per personalizzarli e per scegliere quello delle commesse nuove. Le commesse esistenti non cambiano.")}
                </p>
                <Button size="sm" variant="outline" onClick={importa}>
                  {t("Importa modelli standard")}
                </Button>
              </div>
            )}
            {inizializza.isPending && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("Preparo i tuoi modelli…")}
              </p>
            )}
            {preparazione && !busy && inizializza.isError && (
              <div
                className={`${AVVISO} flex items-center justify-between gap-3`}
              >
                <span>{t("Non sono riuscito a preparare i modelli.")}</span>
                <Button size="sm" variant="outline" onClick={importa}>
                  {t("Riprova")}
                </Button>
              </div>
            )}
            {disponibile && !inizializzati && !puoModificare && (
              <p className={AVVISO}>
                {t("Sono i modelli di partenza. Chi gestisce le impostazioni delle commesse li potrà fare suoi e cambiarli.")}
              </p>
            )}

            {!isLoading && offerti.length > 0 && (
              <div className="space-y-3">
                {disponibile && !offerti.some((m) => m.id === predefinito) && (
                  <p className="text-xs text-muted-foreground">{t("Nessun modello scelto per le commesse nuove.")}</p>
                )}
                <div className="flex gap-2">
                  <Input
                    aria-label={t("Cerca modelli di pagamento")}
                    placeholder={t("Cerca nome o momento d’incasso…")}
                    value={cerca}
                    onChange={(e) => setCerca(e.target.value)}
                    className="h-9 min-w-0 flex-1 sm:max-w-72"
                  />
                  <UniformSelect
                    aria-label={t("Filtra modelli per SAL")}
                    value={filtro}
                    onChange={(e) => setFiltro(e.target.value)}
                    className="h-9 rounded-md border bg-background px-3 text-sm"
                  >
                    <option value="tutti">{t("Tutti i modelli")}</option>
                    <option value="sal">{t("Con SAL")}</option>
                    <option value="senza-sal">{t("Senza SAL")}</option>
                  </UniformSelect>
                </div>
              </div>
            )}
            {offerti.length === 0 ? (
              <p className={AVVISO}>
                {t("Non hai modelli. Creane uno con «Nuovo modello», oppure rimetti quelli di partenza.")}
              </p>
            ) : (
              <ul className="-mx-2 divide-y">
                {visibili.map((m) => {
                  const dellAzienda = m.origine === "azienda";
                  const diPartenza = dellAzienda && m.id === predefinito;
                  return (
                    <li
                      key={m.id}
                      className="flex items-center py-1"
                    >
                      <button
                        type="button"
                        aria-label={t("Anteprima {nome}", { nome: String(m.nome ?? "") })}
                        aria-pressed={modelloScelto?.id === m.id}
                        onClick={() => scegliModello(m.id)}
                        className={`mr-1 min-w-0 flex-1 rounded-md px-2 py-1.5 text-left transition hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${modelloScelto?.id === m.id ? "xl:bg-primary/5" : ""}`}
                      >
                        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                          <span className="break-words">{m.nome}</span>
                          {!dellAzienda && (
                            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{t("Standard")}</span>
                          )}
                          {diPartenza && (
                            <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-medium text-orange-800">
                              {t("Per le commesse nuove")}
                            </span>
                          )}
                        </p>
                        <p className="break-words text-xs text-muted-foreground">
                          {riepilogoPagamento(m.righe, t)}
                        </p>
                      </button>
                      {puoAgire && dellAzienda && (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            className={`h-8 w-8 ${diPartenza ? "text-orange-600" : ""}`}
                            aria-label={
                              diPartenza
                                ? t("Togli {nome} dalle commesse nuove", { nome: String(m.nome ?? "") })
                                : t("Usa {nome} per le commesse nuove", { nome: String(m.nome ?? "") })
                            }
                            title={
                              diPartenza
                                ? t("Non usare più per le commesse nuove")
                                : t("Usa per le commesse nuove")
                            }
                            aria-pressed={diPartenza}
                            disabled={impostazioni.isPending}
                            onClick={() =>
                              impostazioni.mutate({
                                modelloPredefinito: diPartenza ? null : m.id,
                              })
                            }
                          >
                            <Star
                              className={`h-4 w-4 ${diPartenza ? "fill-current" : ""}`}
                            />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            aria-label={t("Modifica {nome}", { nome: String(m.nome ?? "") })}
                            onClick={() =>
                              setBozza(bozzaPagamentoDaModello(m, false))
                            }
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            aria-label={t("Duplica {nome}", { nome: String(m.nome ?? "") })}
                            onClick={() =>
                              setBozza(bozzaPagamentoDaModello(m, true))
                            }
                          >
                            <Copy className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-rose-600"
                            aria-label={t("Elimina {nome}", { nome: String(m.nome ?? "") })}
                            onClick={() => setDaEliminare(m)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {offerti.length > 0 && visibili.length === 0 && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <p>{t("Nessun modello corrisponde alla ricerca.")}</p>
                <Button
                  variant="link"
                  onClick={() => {
                    setCerca("");
                    setFiltro("tutti");
                  }}
                >
                  {t("Azzera i filtri")}
                </Button>
              </div>
            )}

            {puoAgire && mancanti > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="text-xs text-muted-foreground">
                  {testoMancanti(mancanti, t)}
                </p>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8"
                  disabled={inizializza.isPending}
                  onClick={ripristina}
                >
                  <RotateCcw className="mr-1 h-4 w-4" />
                  {t("Ripristina i predefiniti")}
                </Button>
              </div>
            )}
          </div>
        </SezioneImpostazione>
        <aside className="min-w-0 space-y-4">
          {modelloScelto && !isLoading && <div className="hidden xl:block">{pannelloAnteprima(false)}</div>}
          {regolaSal}
        </aside>
      </div>
      <Dialog open={anteprimaAperta} onOpenChange={setAnteprimaAperta}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{modelloScelto?.nome}</DialogTitle>
            <DialogDescription className="sr-only">{t("Anteprima del piano")}</DialogDescription>
          </DialogHeader>
          {pannelloAnteprima(true)}
        </DialogContent>
      </Dialog>
      <ModelloPagamentoEditor
        aperto={bozza !== null}
        bozzaIniziale={bozza}
        salvataggio={salva.isPending}
        onChiudi={() => setBozza(null)}
        onSalva={(payload) => {
          if (puoAgire)
            salva.mutate(payload, {
              onSuccess: (id) => {
                setScelto(id);
                setBozza(null);
              },
            });
        }}
      />

      <AlertDialog
        open={daEliminare !== null}
        onOpenChange={(o) => {
          if (!o) setDaEliminare(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare «{nome}»?", { nome: String(daEliminare?.nome ?? "") })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Le commesse che hanno già usato questo modello restano come sono: cambia solo l'elenco. Se era quello per le commesse nuove, le commesse nuove tornano senza modello di partenza. Se era uno dei modelli di partenza, puoi rimetterlo con «Ripristina i predefiniti».")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={!puoAgire}
              onClick={(e) => {
                e.preventDefault();
                if (daEliminare && puoAgire)
                  elimina.mutate(daEliminare.id, {
                    onSuccess: () => setDaEliminare(null),
                  });
              }}
            >
              {t("Elimina il modello")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
