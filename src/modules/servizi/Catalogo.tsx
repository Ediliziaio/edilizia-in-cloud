import { soloContatto } from "./contatto";
import { useContesto } from "./Contesto";
import { Documenti } from "./Documenti";
import { PerTe } from "./Crescita";
import { useTracciaServizio } from "./useTracciaServizio";

import { Files, Lightbulb } from "lucide-react";
import { Rapidi } from "./Rapidi";
import { azioni } from "./posizioni";
import { Novita } from "./Novita";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  ClipboardList,
  Package,
  Search,
  Star,
  Trash2,
  Briefcase,
} from "lucide-react";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Foto } from "./Foto";
import { Dettaglio, type Bozza } from "./Dettaglio";
import { Richieste } from "./Richieste";
import { corrisponde } from "./catalogoDati";
import {
  nomePartner,
  prezzo,
  importo,
  campo,
  type Dati,
  type Salva,
  type Scarica,
  type Scheda,
} from "./modello";
export function Catalogo({
  scope,
  azienda,
  dati,
  salva,
  scarica,
}: {
  scope: string;
  azienda: string;
  nome: string;
  dati: Dati;
  salva: Salva;
  scarica: Scarica;
}) {
  const [params, naviga] = useSearchParams();
  const contesto = useContesto(azienda, scope, params);
  const tab = params.get("vista") || "catalogo";
  const id = params.get("servizio");
  const [area, seleziona] = useState("Tutti");
  const [ordine, ordina] = useState("Consigliati");
  const [prezzi, filtraPrezzi] = useState("Tutti i prezzi");
  const [query, cerca] = useState("");
  const [bozze, aggiorna] = useState<Bozza[]>([]);
  const { schede, richieste, preferiti } = dati;
  const aperto = schede.find((s) => s.id === id);
  const idAperto = aperto?.id;
  const traccia = useTracciaServizio(azienda, contesto.data, idAperto);
  const bozza = bozze.find((b) => b.id === params.get("bozza"));
  const vai = (
    vista: string,
    servizio?: string,
    b?: string,
    variante?: string,
  ) => {
    const p = new URLSearchParams(params);
    p.set("vista", vista);
    p.delete("servizio");
    p.delete("bozza");
    p.delete("voce");
    p.delete("origine");
    p.delete("rif");
    if (variante) p.set("voce", variante);
    p.delete("pratica");
    if (servizio) p.set("servizio", servizio);
    if (b) p.set("bozza", b);
    naviga(p);
  };
  const apri = (k: string, b?: string, voce?: string) => vai(tab, k, b, voce);
  const pratica = (k: string) => {
    const p = new URLSearchParams({ vista: "mie", pratica: k });
    naviga(p);
  };
  const utilizzati = new Set(richieste.map((r) => r.servizio));
  const elenco = schede.filter(
    (s) =>
      (tab !== "preferiti" || preferiti.includes(s.id)) &&
      (tab !== "miei" || utilizzati.has(s.id)) &&
      (prezzi === "Tutti i prezzi" ||
        s.opzioni.some((v) =>
          prezzi === "Su preventivo"
            ? importo(s, v) == null
            : importo(s, v) != null,
        )) &&
      (area === "Tutti" || s.area === area) &&
      corrisponde(
        {
          ...s,
          partner: [nomePartner(dati, s), "Servizio digitale", s.chiavi]
            .filter(Boolean)
            .join(" "),
        },
        query,
      ),
  );
  if (ordine === "Nome A–Z")
    elenco.sort((a, b) => a.titolo.localeCompare(b.titolo, "it"));
  if (ordine === "Prezzo crescente") {
    const minimo = (s: Scheda) =>
      Math.min(...s.opzioni.map((v) => importo(s, v) ?? Infinity));
    elenco.sort((a, b) => minimo(a) - minimo(b));
  }
  const gruppi: { titolo: string; items: Scheda[] }[] = [];
  const usati = new Set<string>();
  function gruppo(titolo: string, items: Scheda[], n = Infinity) {
    const v = items.filter((s) => !usati.has(s.id)).slice(0, n);
    v.forEach((s) => usati.add(s.id));
    if (v.length) gruppi.push({ titolo, items: v });
  }
  const home =
    tab === "catalogo" &&
    !query &&
    area === "Tutti" &&
    ordine === "Consigliati" &&
    prezzi === "Tutti i prezzi";
  if (home) {
    const pro = elenco.filter((s) => s.modalita !== "API");
    gruppo("Professionisti per la tua impresa", [
      ...pro.filter((s) => s.evidenza),
      ...pro.filter((s) => !s.evidenza),
    ]);
  } else gruppo("", elenco);
  return (
    <PaginaAzienda
      titolo="Servizi per l’impresa"
      icona={Package}
      schede={{
        label: "Servizi",
        scelta: tab,
        onCambia: (v) => {
          cerca("");
          seleziona("Tutti");
          ordina("Consigliati");
          filtraPrezzi("Tutti i prezzi");
          vai(v);
        },
        voci: [
          { id: "catalogo", label: "Catalogo", icon: Package },
          { id: "consigli", label: "Per te", icon: Lightbulb },
          { id: "miei", label: "I miei servizi", icon: Briefcase },
          {
            id: "mie",
            label: "Le mie richieste",
            badge: richieste.length + bozze.length,
            icon: ClipboardList,
          },
          { id: "documenti", label: "Documenti", icon: Files },
          { id: "preferiti", label: "Preferiti", icon: Star },
        ],
      }}
    >
      {aperto && contesto.isLoading ? (
        <p role="status">Preparazione della richiesta…</p>
      ) : aperto ? (
        <Dettaglio
          azienda={azienda}
          contesto={contesto.data}
          mancante={!!params.get("origine") && !contesto.data && !bozza}
          key={[
            aperto.id,
            bozza?.id,
            params.get("voce"),
            params.get("rif"),
            params.get("origine"),
          ].join(":")}
          iniziale={params.get("voce") || undefined}
          s={aperto}
          dati={dati}
          indietro={() => vai(tab)}
          torna={tab === "consigli" ? "Per te" : "Catalogo"}
          bozza={bozza}
          correlato={(k) => apri(k)}
          salvaBozza={(b) => {
            aggiorna([b, ...bozze.filter((x) => x.id !== b.id)]);
            vai("mie");
          }}
          invia={async (a) => {
            const ok = await salva(a);
            if (ok) {
              aggiorna(bozze.filter((b) => b.id !== bozza?.id));
              void traccia?.(a.op);
              pratica(a.op!);
            }
            return ok;
          }}
        />
      ) : tab === "consigli" ? (
        <PerTe azienda={azienda} scope={scope} schede={schede} />
      ) : tab === "documenti" ? (
        <Documenti richieste={richieste} scarica={scarica} apri={pratica} />
      ) : tab === "mie" ? (
        <>
          {bozze.length > 0 && (
            <div className="space-y-2">
              <h2 className="font-semibold">Bozze di questa sessione</h2>
              {bozze.map((b) => (
                <Card
                  key={b.id}
                  className="flex items-center justify-between p-3 text-sm"
                >
                  {b.voce}
                  <div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!schede.some((s) => s.id === b.servizio)}
                      onClick={() => apri(b.servizio, b.id)}
                    >
                      Riprendi
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Elimina bozza"
                      onClick={() =>
                        aggiorna(bozze.filter((x) => x.id !== b.id))
                      }
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
          <Richieste
            pratica={params.get("pratica") || ""}
            selezionaPratica={(k) => (k ? pratica(k) : vai("mie"))}
            dati={dati}
            salva={salva}
            scarica={scarica}
          />
        </>
      ) : (
        <>
          {home && richieste.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Le tue pratiche</h2>
                <Button size="sm" variant="ghost" onClick={() => vai("mie")}>
                  Vedi tutte <ArrowRight />
                </Button>
              </div>
              <Novita richieste={richieste} apri={pratica} scarica={scarica} />
            </section>
          )}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-[minmax(0,1fr)_auto_auto]">
              <div className="relative col-span-2 md:col-span-1">
                <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  type="search"
                  aria-label="Cerca servizi"
                  className="bg-card pl-10"
                  placeholder="Cerca servizio, documento o partner…"
                  value={query}
                  onChange={(e) => cerca(e.target.value)}
                />
              </div>
              <select
                aria-label="Tipo di prezzo"
                value={prezzi}
                className={campo + " bg-card"}
                onChange={(e) => filtraPrezzi(e.target.value)}
              >
                {["Tutti i prezzi", "Prezzo indicato", "Su preventivo"].map(
                  (x) => (
                    <option key={x}>{x}</option>
                  ),
                )}
              </select>
              <select
                aria-label="Ordina servizi"
                value={ordine}
                className={campo + " bg-card"}
                onChange={(e) => ordina(e.target.value)}
              >
                {["Consigliati", "Nome A–Z", "Prezzo crescente"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                "Tutti",
                ...dati.categorie.filter((a) =>
                  schede.some((s) => s.area === a),
                ),
              ].map((a) => (
                <Button
                  size="sm"
                  key={a}
                  aria-pressed={a === area}
                  variant={area === a ? "scelta" : "outline"}
                  onClick={() => seleziona(a)}
                >
                  {a}
                </Button>
              ))}
            </div>
          </div>
          {!home && (
            <div className="flex items-center justify-between">
              <span role="status" className="text-sm font-medium">
                {elenco.length} {elenco.length === 1 ? "servizio" : "servizi"}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  cerca("");
                  seleziona("Tutti");
                  ordina("Consigliati");
                  filtraPrezzi("Tutti i prezzi");
                }}
              >
                Azzera filtri
              </Button>
            </div>
          )}
          {home && (
            <Rapidi schede={elenco} apri={(id, v) => apri(id, undefined, v)} />
          )}
          {!elenco.length && (
            <Card className="space-y-3 p-8 text-center text-sm">
              <p>
                {tab === "preferiti"
                  ? "Usa la stella per salvare i servizi che usi spesso."
                  : tab === "miei"
                    ? "Qui troverai i servizi che hai richiesto."
                    : "Nessun servizio trovato."}
              </p>
              <Button
                variant="outline"
                onClick={() => {
                  cerca("");
                  seleziona("Tutti");
                  ordina("Consigliati");
                  filtraPrezzi("Tutti i prezzi");
                  vai("catalogo");
                }}
              >
                Mostra tutti
              </Button>
            </Card>
          )}
          {gruppi.map((g) => (
            <section key={g.titolo} className="space-y-3">
              {g.titolo && (
                <h2 className="pt-2 text-base font-semibold">{g.titolo}</h2>
              )}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {g.items.map((s) => {
                  const attivo = preferiti.includes(s.id);
                  const partner = dati.partner.find(
                    (p) => p.id === s.partnerId,
                  );
                  return (
                    <Card
                      key={s.id}
                      className="group flex min-w-0 flex-col overflow-hidden transition-all hover:border-orange-300 hover:shadow-md motion-safe:hover:-translate-y-0.5"
                    >
                      <button
                        className="relative w-full overflow-hidden"
                        aria-label={"Dettagli " + s.titolo}
                        onClick={() => apri(s.id)}
                      >
                        <Foto s={s} />
                        {(s.badge || !!s.sconto) && (
                          <span className="absolute left-3 top-3 rounded-full bg-background px-3 py-1 text-xs font-medium shadow">
                            {s.sconto ? "−" + s.sconto + "%" : s.badge}
                          </span>
                        )}
                      </button>
                      <div className="flex flex-1 flex-col p-4">
                        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span className="flex items-center gap-2">
                            {partner?.logo &&
                              partner.logo !==
                                "/servizi/pratica-rapida.png" && (
                                <img
                                  alt=""
                                  src={partner.logo}
                                  className="size-7 object-contain"
                                />
                              )}
                            {[
                              s.area,
                              s.modalita === "API"
                                ? "Servizio digitale"
                                : nomePartner(dati, s),
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={"Preferito " + s.titolo}
                            aria-pressed={attivo}
                            onClick={() =>
                              void salva({
                                tipo: "preferito",
                                dati: { id: s.id, attivo: !attivo },
                              })
                            }
                          >
                            <Star
                              className={
                                attivo ? "fill-orange-400 text-orange-500" : ""
                              }
                            />
                          </Button>
                        </div>
                        <h3 className="mb-1 text-lg font-semibold">
                          <button
                            className="text-left hover:underline"
                            onClick={() => apri(s.id)}
                          >
                            {s.titolo}
                          </button>
                        </h3>
                        <p className="mb-3 flex-1 text-sm text-muted-foreground">
                          {s.descrizione}
                        </p>
                        <p className="mb-3 text-xs text-muted-foreground">
                          {s.opzioni.length}{" "}
                          {s.opzioni.length === 1
                            ? "prestazione"
                            : "prestazioni"}
                          {s.tempi && " · " + s.tempi}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-1 border-t pt-2 text-sm">
                          <strong>
                            {soloContatto(s) ? "Senza impegno" : prezzo(s)}
                            {s.id === "enea" && s.centesimi != null && " + IVA"}
                          </strong>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-orange-700 dark:text-orange-400"
                            aria-label={"Apri " + s.titolo}
                            onClick={() => apri(s.id)}
                          >
                            {soloContatto(s)
                              ? "Richiedi contatto"
                              : azioni[s.id] || "Scopri"}
                            <ArrowRight />
                          </Button>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </section>
          ))}
        </>
      )}
    </PaginaAzienda>
  );
}
