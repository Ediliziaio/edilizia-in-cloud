import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "../../src/contexts/AuthContext";
import { Vista3DPigra } from "../../src/components/planimetrie/Vista3DPigra";
import { pianteDaPlanimetria } from "../../src/lib/planimetrie/tred/adattatore";
import { PAVIMENTI_STANZA, PARETI_STANZA } from "../../shared/planimetrie/finiture.ts";
import { Button } from "../../src/components/ui/button";
import EditorPlanimetria from "../../src/components/planimetrie/editor/EditorPlanimetria";
import { piantaEsempio } from "../../src/components/planimetrie/editor/esempio";
import { eVistaClienteChat, type VistaChatDisegno } from "../../src/components/planimetrie/editor/comandiChat";
import type { Vista } from "../../src/components/planimetrie/editor/comandi";
import { aPlanimetria } from "../../src/components/planimetrie/editor/adattatore";
import { validaPlanimetria, type Planimetria } from "../../shared/planimetrie/modello.ts";
import bilocale from "../../shared/planimetrie/esempi/bilocale.json";
import trilocale from "../../shared/planimetrie/esempi/trilocale.json";
import "../../src/index.css";

const RenderCasaDialog = lazy(() => import("../../src/components/planimetrie/editor/RenderCasaDialog"));
const RenderStanzaLocale = lazy(() => import("./RenderStanzaLocale"));

// Pagina di prova dell'editor: niente database, il documento resta nel browser.
// `?esempio` e `?trilocale` partono dagli esempi della fase 1, `?stimate` da un bilocale
// con misure stimate (come dall'AI), `?telefono` forza la vista da telefono.
const parametri = new URLSearchParams(window.location.search);
const campione = parametri.get("campioneLocale");
const CHIAVE = campione && /^[a-z0-9-]{1,64}$/.test(campione)
  ? `planimetria-editor:v2:campione:${campione}`
  : "planimetria-editor:v2:prova";

function leggi(): Planimetria | undefined {
  if (parametri.has("finiture")) {
    const demo = structuredClone(bilocale) as unknown as Planimetria;
    demo.livelli[0].fatto.locali[0].finiture = { pavimento: PAVIMENTI_STANZA[2].descrizione, pareti: PARETI_STANZA[1].descrizione, soffitto: PARETI_STANZA[0].descrizione };
    return demo;
  }
  if (parametri.has("esempio")) return bilocale as unknown as Planimetria;
  if (parametri.has("documento")) {
    // Lettura finta da un foglio, per provare foto e verifiche accanto alla pianta.
    const demo = structuredClone(trilocale) as unknown as Planimetria;
    const piano = demo.livelli[0], stanza = (nome: string) => piano.fatto.locali.find(l => l.nome === nome)!.id;
    demo.letturaDocumento = { protocolloVerifica: 1, avvisiIniziali: ["Foglio di prova"], superficiScritteMq: {}, verifiche: [
      { id: "misura-bagno", tipo: "quota", descrizione: "Bagno · larghezza letta sul foglio", valoriLettiCm: [190], esitoQuota: "compatibile",
        riferimento: { livelloId: piano.id, tipo: "locale", oggettoId: stanza("Bagno"), campo: "larghezza" }, zoneFoto: [{ x: 0.58, y: 0.2, larghezza: 0.18, altezza: 0.12 }] },
      { id: "misura-cucina", tipo: "quota", descrizione: "Cucina · larghezza letta sul foglio", valoriLettiCm: [295], esitoQuota: "compatibile",
        riferimento: { livelloId: piano.id, tipo: "locale", oggettoId: stanza("Cucina"), campo: "larghezza" }, zoneFoto: [{ x: 0.06, y: 0.2, larghezza: 0.2, altezza: 0.12 }] },
    ] };
    return demo;
  }
  if (parametri.has("trilocale")) return trilocale as unknown as Planimetria;
  if (parametri.has("stimate")) return aPlanimetria(piantaEsempio());
  if (parametri.has("nuova")) return undefined;
  try {
    const esito = validaPlanimetria(JSON.parse(localStorage.getItem(CHIAVE) ?? "null"));
    return esito.ok ? esito.planimetria : undefined;
  } catch {
    return undefined;
  }
}

const FOGLIO_DI_PROVA = parametri.has("documento") ? { nome: "foglio-di-prova.svg", file: new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" font-family="sans-serif" font-size="26"><rect width="900" height="600" fill="#fdfcf5"/><g fill="none" stroke="#333" stroke-width="5"><path d="M40 60h820v460H40zM40 270h820M270 60v210M510 60v460M690 60v210"/></g><text x="80" y="155">Cucina 2,95</text><text x="310" y="155">Ingresso</text><text x="530" y="155">Bagno 1,90</text><text x="705" y="155">Cameretta</text><text x="170" y="400">Soggiorno</text><text x="600" y="400">Camera</text></svg>`], { type: "image/svg+xml" }) } : undefined;

function Prova() {
  const [iniziale] = useState(leggi);
  const [documento, setDocumento] = useState(iniziale);
  const [vista, setVista] = useState<"editor" | "3d" | "render">(parametri.has("render") || parametri.get("vista") === "render" ? "render" : parametri.has("3d") || parametri.get("vista") === "3d" ? "3d" : "editor");
  const cambiaVista = (v: "editor" | "3d" | "render") => {
    setVista(v);
    if (v !== "3d") setDaChat(undefined);
    const url = new URL(window.location.href);
    url.searchParams.set("vista", v);
    window.history.replaceState(null, "", url);
  };
  const [daChat, setDaChat] = useState<{ tipo: VistaChatDisegno; documento: Planimetria; vista: Vista; livelloId?: string; propostaId: string }>();
  const [foto, setFoto] = useState<string | null>(null);
  useEffect(() => () => { if (foto) URL.revokeObjectURL(foto); }, [foto]);
  const piante = useMemo(() => daChat ? pianteDaPlanimetria(daChat.documento, daChat)
    : documento ? pianteDaPlanimetria(documento) : null, [daChat, documento]);
  const salva = useCallback((p: Planimetria) => {
    setDocumento(p);
    try {
      localStorage.setItem(CHIAVE, JSON.stringify(p));
    } catch {
      /* spazio finito o modalità privata: pazienza */
    }
  }, []);
  return (
    <main className="flex h-[100dvh] flex-col gap-2 bg-muted/30 p-2 sm:p-4">
      <header className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-1">
        <h1 className="text-lg font-semibold">Planimetria · materiali e render</h1>
        <nav className="flex flex-wrap gap-3 text-sm text-muted-foreground">
          <a className="underline" href="?finiture">Campioni finiture</a>
          <a className="underline" href="?nuova">Pianta vuota</a>
          <a className="underline" href="?esempio">Bilocale</a>
          <a className="underline" href="?trilocale">Trilocale con progetto</a>
          <a className="underline" href="?stimate">Misure stimate</a>
          <a className="underline" href="?telefono">Come sul telefono</a>
        </nav>
      </header>
      <div className="flex gap-2">
        <Button variant={vista === "editor" ? "default" : "outline"} onClick={() => cambiaVista("editor")}>Editor 2D</Button>
        <Button variant={vista === "3d" ? "default" : "outline"} disabled={!piante} onClick={() => cambiaVista("3d")}>Vista 3D e materiali</Button>
        <Button variant={vista === "render" ? "default" : "outline"} disabled={!documento} onClick={() => cambiaVista("render")}>Render della stanza</Button>
      </div>
      {vista === "editor" && <EditorPlanimetria
        className="flex-1"
        piantaIniziale={documento ?? iniziale}
        vistaIniziale={parametri.get("ambito") === "progetto" ? "progetto" : undefined}
        onVisteChat={(tipo, corrente, vista, propostaId, livelloId) => {
          setDaChat({ tipo, documento: corrente, vista, propostaId, livelloId });
          if (tipo === "3d" || eVistaClienteChat(tipo)) cambiaVista("3d");
        }}
        onChange={salva}
        sorgenteDocumento={FOGLIO_DI_PROVA}
        soloVista={parametri.has("telefono") ? true : undefined}
      />}
      {daChat && daChat.tipo !== "3d" && !eVistaClienteChat(daChat.tipo) && <Suspense fallback={null}>
        <RenderCasaDialog documento={daChat.documento} vista={daChat.vista} propostaId={daChat.propostaId} modo={daChat.tipo} onChiudi={() => setDaChat(undefined)} />
      </Suspense>}
      {vista === "render" && documento && <Suspense fallback={<p>Preparo il modulo del render…</p>}><RenderStanzaLocale documento={documento} /></Suspense>}
      {vista === "3d" && piante && <div className="min-h-0 flex-1 overflow-auto">
        <Vista3DPigra piante={piante} modoIniziale="dentro" vistaIniziale={daChat?.vista ?? "fatto"}
          piani={piante.livello ? [{ id: piante.livello.id, nome: piante.livello.nome, quota: piante.livello.quota, piante }] : undefined}
          vistaClienteRichiesta={daChat && eVistaClienteChat(daChat.tipo) ? daChat.tipo : undefined}
          onChiudiVistaCliente={() => { if (daChat && eVistaClienteChat(daChat.tipo)) { setDaChat(undefined); cambiaVista("editor"); } }} onFotogramma={(f) => setFoto(URL.createObjectURL(f.png))} />
        {foto && <figure className="mt-4 rounded-lg border bg-background p-3"><figcaption className="mb-2 text-sm font-medium">Fotogramma per il render · finiture della stanza</figcaption><img src={foto} alt="Vista della stanza con le finiture scelte, pronta per il render" className="max-h-[60vh] w-full rounded object-contain" /></figure>}
      </div>}
    </main>
  );
}

// La chat del disegno legge l'azienda e i permessi (useAuth, usePermissions): servono gli stessi
// provider dell'app. Senza sessione l'utente resta vuoto, come in un browser non loggato.
const clientQuery = new QueryClient();
if (import.meta.env.DEV || import.meta.env.MODE === "planimetria-local") createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={clientQuery}>
    <MemoryRouter>
      <AuthProvider><Prova /></AuthProvider>
    </MemoryRouter>
  </QueryClientProvider>,
);
