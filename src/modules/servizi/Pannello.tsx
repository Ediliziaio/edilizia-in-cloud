import { Margini } from "./Margini";
import { Wallet } from "lucide-react";
import { Risultati } from "./Crescita";
import { ChartNoAxesCombined } from "lucide-react";
import { RegolePulsanti } from "./RegolePulsanti";
import { etichetta } from "./presentazione";
import {
  ConfiguraPartner,
  CodicePartner,
  genera,
  type Credenziali,
  portaleLocale,
} from "./AccessoPartner";
import { useState } from "react";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import {
  Package,
  MousePointerClick,
  Pencil,
  ClipboardList,
  Handshake,
  Layers,
  Eye,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  nomePartner,
  nuovoId,
  prezzo,
  fileLocale,
  type Dati,
  type Partner,
  type Salva,
  type Scarica,
  type Scheda,
} from "./modello";
import { Richieste } from "./Richieste";
import { Editor } from "./Editor";
import { Foto } from "./Foto";
import { Dettaglio } from "./Dettaglio";
export function Pannello({
  dati,
  salva,
  scarica,
}: {
  dati: Dati;
  salva: Salva;
  scarica: Scarica;
}) {
  const [tab, cambia] = useState(
    location.hash === "#margini"
      ? "Margini"
      : location.hash === "#risultati"
        ? "Risultati"
        : location.hash === "#pulsanti"
          ? "Pulsanti"
          : "Richieste",
  );
  const [statoCatalogo, filtraStato] = useState("");
  const [query, cerca] = useState("");
  const [apriPopup, popup] = useState(false);
  const [scheda, modifica] = useState<Scheda>();
  const [preview, vedi] = useState<Scheda>();
  const [codice, mostra] = useState<Credenziali>();
  const [partner, assegna] = useState<Partner>();
  const [categoria, categ] = useState<string>();
  const [errore, avvisa] = useState("");
  const [busy, attendi] = useState(false);
  const chiudi = () => {
    popup(false);
    modifica(undefined);
    assegna(undefined);
    categ(undefined);
    avvisa("");
    cerca("");
  };
  const { schede, partner: partnerList, richieste, categorie } = dati;
  const conteggio = (n: number) => (n === 1 ? "1 servizio" : n + " servizi");
  const match = (s: string) =>
    s.toLowerCase().includes(query.trim().toLowerCase());
  const nuova = () =>
    modifica({
      id: nuovoId(),
      area: categorie[0],
      attivo: false,
      titolo: "",
      descrizione: "",
      requisito: "",
      opzioni: [],
      partnerId: "",
      tempi: "",
      centesimi: null,
      mensile: false,
      campi: [],
      prezzi: {},
      ordine: schede.length + 1,
      foto: 20,
      pubblicazione: "Bozza",
      modalita: "Richiesta",
    });
  const item =
    tab === "Servizi"
      ? { etichetta: "Nuovo servizio", onClick: nuova }
      : tab === "Partner"
        ? {
            etichetta: "Nuovo partner",
            onClick: () => assegna({ id: nuovoId(), nome: "", email: "" }),
          }
        : tab === "Categorie"
          ? { etichetta: "Nuova categoria", onClick: () => categ("") }
          : undefined;
  return (
    <PaginaAzienda
      titolo="Servizi per le imprese"
      icona={Package}
      nuovo={scheda || preview ? undefined : item}
      schede={
        scheda || preview
          ? undefined
          : {
              label: "Gestione servizi",
              scelta: tab,
              onCambia: (v) => {
                cambia(v);
                const hash = ["Risultati", "Pulsanti", "Margini"].includes(v)
                  ? "#" + v.toLowerCase()
                  : "";
                history.replaceState(
                  history.state,
                  "",
                  location.pathname + location.search + hash,
                );
                cerca("");
              },
              voci: [
                { id: "Richieste", label: "Richieste", icon: ClipboardList },
                { id: "Servizi", label: "Servizi", icon: Package },
                { id: "Pulsanti", label: "Pulsanti", icon: MousePointerClick },
                {
                  id: "Risultati",
                  label: "Risultati",
                  icon: ChartNoAxesCombined,
                },
                { id: "Margini", label: "Margini", icon: Wallet },
                { id: "Categorie", label: "Categorie", icon: Layers },
                { id: "Partner", label: "Partner", icon: Handshake },
              ],
            }
      }
    >
      {scheda ? (
        <Editor
          apriPopup={apriPopup}
          iniziale={scheda}
          dati={dati}
          salva={salva}
          chiudi={chiudi}
        />
      ) : preview ? (
        <Dettaglio s={preview} dati={dati} indietro={() => vedi(undefined)} />
      ) : tab === "Margini" ? (
        <Margini dati={dati} />
      ) : tab === "Risultati" ? (
        <Risultati schede={schede} />
      ) : tab === "Pulsanti" ? (
        <RegolePulsanti schede={schede} />
      ) : (
        <>
          <NumeriPagina
            numeri={[
              {
                nome: "Ricevute",
                spiega: "Richieste da prendere in carico",
                valore: richieste.filter((r) => r.stato === "Ricevuta").length,
                icona: ClipboardList,
              },
              {
                nome: "Servizi pubblicati",
                valore: schede.filter((s) => s.attivo).length,
                icona: Package,
              },
              {
                nome: "Partner registrati",
                valore: partnerList.length,
                icona: Handshake,
              },
            ]}
          />
          {tab === "Richieste" ? (
            <Richieste admin dati={dati} salva={salva} scarica={scarica} />
          ) : (
            <>
              <Input
                type="search"
                aria-label="Cerca nel catalogo"
                placeholder="Cerca per nome, area o partner"
                value={query}
                onChange={(e) => cerca(e.target.value)}
              />
              {tab === "Servizi" && (
                <div className="flex flex-wrap gap-2">
                  {[
                    "",
                    "Pubblicato",
                    "In preparazione",
                    "Bozza",
                    "Sospeso",
                    "Archiviato",
                  ].map((v) => (
                    <Button
                      key={v}
                      size="sm"
                      variant={v === statoCatalogo ? "scelta" : "outline"}
                      aria-pressed={v === statoCatalogo}
                      onClick={() => filtraStato(v)}
                    >
                      {v || "Tutti"} ·{" "}
                      {schede.filter((s) => !v || s.pubblicazione === v).length}
                    </Button>
                  ))}
                </div>
              )}
              <Card className="divide-y text-sm [&>div]:flex [&>div]:flex-wrap [&>div]:items-center [&>div]:gap-3 [&>div]:p-3 [&>div]:transition-colors [&>div:hover]:bg-muted/40">
                {tab === "Servizi"
                  ? schede
                      .filter(
                        (s) =>
                          !statoCatalogo || s.pubblicazione === statoCatalogo,
                      )
                      .filter((s) =>
                        match(
                          [
                            s.titolo,
                            s.area,
                            etichetta(s.fornitore || ""),
                            nomePartner(dati, s),
                          ].join(" "),
                        ),
                      )
                      .map((s) => (
                        <div key={s.id}>
                          <div className="hidden w-24 overflow-hidden rounded-md md:block">
                            <Foto s={s} />
                          </div>
                          <div className="min-w-44 flex-1">
                            <strong>{s.titolo}</strong>
                            <p className="text-xs text-muted-foreground">
                              {s.area} ·{" "}
                              {s.modalita === "API"
                                ? etichetta(s.fornitore || "Da configurare")
                                : nomePartner(dati, s) || "Gestione interna"}
                            </p>
                          </div>
                          <span
                            className={
                              s.attivo
                                ? "font-medium text-emerald-700 dark:text-emerald-400"
                                : "text-muted-foreground"
                            }
                          >
                            {s.pubblicazione}
                          </span>
                          <strong>{prezzo(s)}</strong>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={"Anteprima " + s.titolo}
                            onClick={() => vedi(s)}
                          >
                            <Eye />
                          </Button>
                          {s.pubblicazione !== "Archiviato" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                void salva({
                                  tipo: "scheda",
                                  dati: {
                                    ...s,
                                    attivo: !s.attivo,
                                    pubblicazione: s.attivo
                                      ? "Sospeso"
                                      : "Pubblicato",
                                  },
                                })
                              }
                            >
                              {s.attivo ? "Sospendi" : "Pubblica"}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={"Popup " + s.titolo}
                            onClick={() => {
                              popup(true);
                              modifica(s);
                            }}
                          >
                            Popup
                          </Button>{" "}
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={"Modifica " + s.titolo}
                            onClick={() => modifica(s)}
                          >
                            <Pencil />
                            Modifica
                          </Button>
                        </div>
                      ))
                  : tab === "Categorie"
                    ? categorie.filter(match).map((a) => (
                        <div key={a}>
                          <strong className="flex-1">{a}</strong>
                          {conteggio(schede.filter((s) => s.area === a).length)}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => categ(a)}
                          >
                            Ordina
                          </Button>
                        </div>
                      ))
                    : partnerList
                        .filter((p) => match(p.nome + " " + p.email))
                        .map((p) => (
                          <div key={p.id}>
                            {p.logo && (
                              <img
                                src={p.logo}
                                alt=""
                                className={
                                  p.logo === "/servizi/pratica-rapida.png"
                                    ? "w-32 rounded-md bg-white p-2"
                                    : "h-10 w-10 object-contain"
                                }
                              />
                            )}
                            <div className="flex-1">
                              <strong>{p.nome}</strong>
                              <p className="text-muted-foreground">
                                {p.email} {p.telefono}
                              </p>
                              <p className="text-xs">
                                {p.portale
                                  ? "Portale attivo"
                                  : p.account
                                    ? "Accesso sospeso"
                                    : "Senza accesso"}
                              </p>
                            </div>
                            {conteggio(
                              schede.filter((s) => s.partnerId === p.id).length,
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => assegna(p)}
                            >
                              <Pencil />
                              Modifica
                            </Button>
                          </div>
                        ))}
              </Card>
            </>
          )}
          {codice && (
            <CodicePartner
              valore={codice}
              chiudi={() => {
                mostra(undefined);
                window.dispatchEvent(new Event("focus"));
              }}
            />
          )}
          {import.meta.env.DEV && tab === "Partner" && (
            <a
              href={portaleLocale}
              className="text-sm underline"
              target="_blank"
              rel="noreferrer"
            >
              Apri il portale partner
            </a>
          )}
          <Dialog
            open={!!partner || categoria !== undefined}
            onOpenChange={(v) => {
              if (!v && !busy) chiudi();
            }}
          >
            <DialogContent
              data-editor-servizi
              className="max-h-[90dvh] overflow-y-auto"
            >
              <DialogTitle>
                {partner
                  ? partner.nome || "Nuovo partner"
                  : categoria || "Nuova categoria"}
              </DialogTitle>
              <DialogDescription>
                {partner
                  ? "Email e telefono sono riservati al Super Admin."
                  : "La posizione determina l’ordine dei filtri."}
              </DialogDescription>
              <form
                className="space-y-3 text-sm [&_label]:grid [&_label]:gap-1"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget);
                  const v = (key: string) => String(fd.get(key) || "").trim();
                  attendi(true);
                  try {
                    const logo = fd.get("logo") as File;
                    if (
                      !v("nome") ||
                      (!partner && !categoria && categorie.includes(v("nome")))
                    )
                      return avvisa("Verifica il nome.");
                    if (partner && fd.has("genera") && !v("email"))
                      return avvisa("Inserisci l’email per l’accesso.");
                    if (
                      partner?.account &&
                      fd.has("genera") &&
                      !fd.has("abilitato")
                    )
                      return avvisa(
                        "Abilita l’accesso per generare il codice.",
                      );
                    const ok = await salva(
                      partner
                        ? {
                            tipo: "partner",
                            dati: {
                              id: partner.id,
                              servizi: fd.getAll("servizi"),
                              ...(partner.account
                                ? { abilitato: fd.has("abilitato") }
                                : {}),
                              nome: v("nome"),
                              email: v("email"),
                              telefono: v("telefono"),
                              profilo: v("profilo"),
                              logo: logo?.size
                                ? (await fileLocale(logo, true)).base64
                                : partner.logo,
                            },
                          }
                        : {
                            tipo: "categoria",
                            dati: {
                              nome: v("nome"),
                              ordine: Number(v("ordine")),
                            },
                          },
                    );
                    if (ok && partner && fd.has("genera")) {
                      try {
                        const risultato = await genera(partner.id);
                        chiudi();
                        mostra(risultato);
                      } catch (e) {
                        avvisa(
                          "Partner salvato. " +
                            (e instanceof Error
                              ? e.message
                              : "Riprova l’attivazione."),
                        );
                      }
                    } else if (ok) chiudi();
                    else avvisa("Nome duplicato o catalogo da aggiornare.");
                  } catch {
                    avvisa("Carica un logo PNG, JPG o WebP fino a 300 KB.");
                  } finally {
                    attendi(false);
                  }
                }}
              >
                <label>
                  Nome
                  <Input
                    required
                    readOnly={!!categoria}
                    name="nome"
                    defaultValue={partner?.nome || categoria}
                  />
                </label>
                {partner ? (
                  <>
                    <label>
                      Profilo pubblico
                      <Input name="profilo" defaultValue={partner.profilo} />
                    </label>
                    <label>
                      Email
                      <Input
                        name="email"
                        readOnly={partner.account}
                        type="email"
                        defaultValue={partner.email}
                      />
                    </label>
                    <label>
                      Telefono
                      <Input name="telefono" defaultValue={partner.telefono} />
                    </label>
                    <label>
                      Logo
                      <input
                        type="file"
                        name="logo"
                        accept="image/png,image/jpeg,image/webp"
                      />
                    </label>
                    <ConfiguraPartner partner={partner} dati={dati} />
                  </>
                ) : (
                  <label>
                    Posizione
                    <Input
                      type="number"
                      min="0"
                      name="ordine"
                      defaultValue={
                        categoria
                          ? categorie.indexOf(categoria) + 1
                          : categorie.length + 1
                      }
                    />
                  </label>
                )}
                {errore && <p role="alert">{errore}</p>}
                <DialogFooter>
                  <Button
                    type="button"
                    disabled={busy}
                    variant="outline"
                    onClick={chiudi}
                  >
                    Annulla
                  </Button>
                  <Button disabled={busy} type="submit" variant="brand">
                    {busy ? "Salvataggio…" : "Salva"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </>
      )}
    </PaginaAzienda>
  );
}
