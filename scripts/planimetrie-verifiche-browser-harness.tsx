/** La pagina vera della pianta con dati inventati. Testata, pagina che scorre e menu in fondo hanno le misure di CompanyLayout. */
import type { ComponentProps, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EditorConSalvataggio } from "@/components/planimetrie/editor/EditorConSalvataggio";
import { bagnoConSigla } from "@/test/fixtures/bagnoDaVerificare";
import "@/index.css";
import "@/components/quotes/QuoteWizardAiDialog.css";

const pianta = bagnoConSigla();
const livello = pianta.livelli[0], finestra = livello.fatto.aperture.find(a => a.tipo === "finestra")!, porta = livello.fatto.aperture.find(a => a.tipo === "porta")!;
type Verifica = NonNullable<NonNullable<typeof pianta.letturaDocumento>["verifiche"]>[number];
const quota = (id: string, tipo: "locale" | "apertura", oggettoId: string, campo: string, descrizione: string, valoriLettiCm: number[]) =>
  ({ id, tipo: "quota", descrizione, valoriLettiCm, riferimento: { livelloId: livello.id, tipo, oggettoId, campo } }) as Verifica;
// La domanda più lunga che la lettura sa fare: titolo su due righe, quattro righe di spiegazione, tre misure lette.
pianta.letturaDocumento!.verifiche = [...(pianta.letturaDocumento!.verifiche ?? []),
  quota("lettura-91", "locale", livello.fatto.locali[0].id, "profondita", "La quota 34,5 a destra è la distanza di un sanitario, non un pezzo di parete. L'ho tolta: la profondità passa da 394,5 a 360 cm (lato opposto 356,5).", [360, 356.5, 394.5]),
  quota("lettura-92", "apertura", porta.id, "larghezza", "Vano porta: 75 oppure 88,5 cm, da verificare", [75, 88.5]),
  quota("lettura-93", "apertura", finestra.id, "altezza", "Altezza del davanzale della finestra: «H sotto dav. 98» e «H sotto anta 100».", [98, 100])];

const tela = document.createElement("canvas"); tela.width = 1200; tela.height = 1600;
const c = tela.getContext("2d")!; c.fillStyle = "#f8fafc"; c.fillRect(0, 0, 1200, 1600); c.strokeStyle = "#334155"; c.lineWidth = 6; c.strokeRect(250, 200, 600, 1100);
const file = await new Promise<Blob>(r => tela.toBlob(b => r(b!), "image/png"));

const nelComputo: ComponentProps<typeof EditorConSalvataggio>["nelComputo"] = { modifica: true, ambitoComputo: { livelloId: livello.id, propostaId: null } };
const editor = (modo: string, n: number) => <EditorConSalvataggio companyId="azienda-qa" titoloPagina="Bagno di prova" iniziale={pianta} sorgenteDocumento={{ file, nome: "foglio.png" }}
  {...(modo === "nuova" ? {} : { planimetriaId: `pianta-qa-${n}`, versioneAttesa: 1 })} {...(modo === "computo" ? { nelComputo } : modo === "silvio" ? { nelComputo: { ...nelComputo, inSilvio: true } } : {})} />;
const pagina = (contenuto: ReactNode) => <div className="flex h-[calc(100dvh-env(safe-area-inset-top))] w-full overflow-hidden md:h-auto md:min-h-screen md:overflow-x-clip md:overflow-y-visible">
  <div className="hidden shrink-0 border-r xl:block" style={{ width: "13.5rem" }} />
  <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden md:overflow-x-clip md:overflow-y-visible">
    <header className="flex h-14 shrink-0 items-center border-b bg-background px-3">Azienda di prova</header>
    <main id="main-content" className="flex-1 overflow-y-auto overflow-x-hidden bg-muted/30 p-3 pb-[calc(7rem+env(safe-area-inset-bottom))] md:overflow-x-clip md:overflow-y-visible md:p-4 xl:p-6">{contenuto}</main>
    <nav aria-label="Menu in fondo" className="fixed inset-x-3 bottom-4 z-40 h-16 rounded-full border bg-background md:hidden" />
  </div>
</div>;
/** Nel computo accanto alla pianta c'è la colonna delle voci (ComputoDallaPianta). */
const colonne = (contenuto: ReactNode) => <div className="quote-wizard-ai-project-layout grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(320px,30%)]">
  <section className="quote-wizard-ai-project-drawing min-w-0 rounded-xl border bg-white p-3">{contenuto}</section><aside />
</div>;
/** Nella finestra di Silvio l'altezza è quella che resta: testata, scelta dell'area, pianta collegata e piede sono fissi. */
const silvio = (contenuto: ReactNode) => <div className="quote-wizard-ai-dialog quote-wizard-ai-computo fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
  <header className="quote-wizard-ai-title"><div><h2>Silvio AI</h2></div></header>
  <div className="shrink-0 border-b bg-white" style={{ height: 53 }} />
  <section className="quote-wizard-ai-body quote-wizard-ai-project min-w-0 space-y-3 p-2 sm:p-4">
    <div className="shrink-0 rounded-lg border" style={{ height: 58 }} />
    {colonne(contenuto)}
  </section>
  <footer className="quote-wizard-ai-footer"><div className="h-10" /></footer>
</div>;

let radice: Root | undefined, volta = 0;
/** Ogni caso riparte da zero nella stessa pagina: ricaricare tutti i pezzi dodici volte costerebbe minuti. */
Object.assign(window, { monta: (modo: string) => {
  radice?.unmount(); radice = createRoot(document.getElementById("root")!); window.scrollTo(0, 0);
  const contenuto = editor(modo, ++volta);
  radice.render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{modo === "silvio" ? silvio(contenuto) : pagina(modo === "computo" ? colonne(contenuto) : contenuto)}</MemoryRouter></QueryClientProvider>);
} });
