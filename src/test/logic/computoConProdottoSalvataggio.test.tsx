import {progressioneIniziale} from "@/lib/preventivi/progressioneVoce";
/**
 * La riga del computo scelta dal listino prodotti si salva con la sua foto e la sua
 * descrizione, in tutti gli otto moduli edili, e le conserva quando il preventivo si
 * duplica (06/10/2026). Senza, il prodotto perdeva foto e descrizione al primo
 * salvataggio automatico: le colonne ci sono, ma ogni modulo scrive le sue a mano.
 * Database finto che registra cosa viene scritto.
 */
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 30_000 });

const { scritture, voceOrigine, accessoCosto } = vi.hoisted(() => ({
  accessoCosto:{allowed:false},
  scritture: [] as Array<{ tabella: string; righe: Array<Record<string, unknown>> }>,
  voceOrigine: {
    capitolo_nome: "Sanitari", descrizione: "Piatto doccia in resina 120x80", unita_misura: "cad", quantita: 1, prezzo_unitario: 235,
    costo_materiali: 130, costo_manodopera: 0, sconto_pct: 0, importo: 235, margine_eur: 105, margine_pct: 44.7, listino_voce_id: null as string | null,
    fonte: null as string | null, ordine: 0, ambiente: null as string | null,
    famiglia_id: "f-piatto", immagine_url: "/templates/bagno/products/piatto-doccia.webp", descrizione_estesa: "Antiscivolo, finitura pietra.",
  },
}));

vi.mock("@/lib/quotes/copiaPreventivoAtomica",()=>({copiaPreventivoAtomica:vi.fn(async({tipo}:{tipo:string})=>{
  // The SQL suite verifies the actual copy. Supply its atomic response here,
  // preserving source fields so the UI hook can load the returned project.
  const prefixes:Record<string,string>={bagni:'bgn',tetti:'tet',climatizzazione:'clm',elettrico:'ele',termoidraulico:'idr',pavimenti:'pav',piscine:'pis',ristrutturazione:'rst'};
  scritture.push({tabella:prefixes[tipo]+'_computo_voci',righe:[{...voceOrigine,progetto_id:'nuovo'}]});
  return {id:'nuovo',numero:'X-1',righe:1,nonAllegate:[] as string[],riusata:false};
})}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canViewCosts:accessoCosto.allowed,canViewMargins:accessoCosto.allowed,isLoading:false,loadError:null as null})}));
vi.mock("@/hooks/useFeatureFlags",()=>({useFeatureFlags:()=>({isLoading:false,isFeatureEnabled:()=>accessoCosto.allowed})}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "c1" }));
vi.mock("@/integrations/supabase/client", () => {
  const catena = (tabella: string): unknown => {
    let unaRiga = false;
    let inserimento: Array<Record<string, unknown>> | null = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p: any = new Proxy({}, {
      get: (_t, nome) => {
        if (nome === "then") {
          return (ok: (v: unknown) => unknown) => {
            let data: unknown;
            if (inserimento) data = unaRiga ? { id: "nuovo", ...inserimento[0] } : null;
            else if (tabella.endsWith("_computo_voci")) data = [{ id: "v-vecchia", ...voceOrigine }];
            else data = unaRiga ? { id: "origine", sconto_pct: 0, iva_pct: 10, prezzo_manuale: null, tipo_intervento: null } : [];
            return Promise.resolve({ data, error: null as null, count: 0 }).then(ok);
          };
        }
        if (nome === "insert") {
          return (righe: unknown) => {
            inserimento = Array.isArray(righe) ? (righe as Array<Record<string, unknown>>) : [righe as Record<string, unknown>];
            scritture.push({ tabella, righe: inserimento });
            return p;
          };
        }
        if (nome === "single" || nome === "maybeSingle") return () => { unaRiga = true; return p; };
        return () => p;
      },
    });
    return p;
  };
  return { supabase: { from: (t: string) => catena(t), rpc: (nome: string, args?: { p_prefisso?: string; p_righe?: Array<Record<string, unknown>> }) => {
    // Il salvataggio del computo è la funzione atomica del database: le righe stanno nei suoi parametri.
    if (nome === "computo_salva_atomico") scritture.push({ tabella: `${String(args?.p_prefisso)}_computo_voci`, righe: args?.p_righe ?? [] });
    return Promise.resolve({ data: (nome === "genera_codice_progetto" ? "X-2026-004" : null) as string | null, error: null as null });
  } } };
});

const MODULI: Array<{ p: string; hook: () => Promise<Record<string, unknown>> }> = [
  { p: "bgn", hook: () => import("@/hooks/useBagniProgetto") },
  { p: "tet", hook: () => import("@/hooks/useTettiProgetto") },
  { p: "clm", hook: () => import("@/hooks/useClimatizzazioneProgetto") },
  { p: "ele", hook: () => import("@/hooks/useElettricoProgetto") },
  { p: "idr", hook: () => import("@/hooks/useTermoidraulicoProgetto") },
  { p: "pav", hook: () => import("@/hooks/usePavimentiProgetto") },
  { p: "pis", hook: () => import("@/hooks/usePiscineProgetto") },
  { p: "rst", hook: () => import("@/hooks/useRistrutturazioneProgetto") },
];

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
);

const righeScritte = (p: string) => scritture.filter((s) => s.tabella === `${p}_computo_voci`).flatMap((s) => s.righe);

beforeEach(() => { scritture.length = 0; accessoCosto.allowed=false; });

describe.each(MODULI)("computo $p: foto e descrizione del prodotto", ({ p, hook }) => {
  it.each([false,true])("salva il nuovo stato costo solo con autorizzazione finanziaria (%s)",async allowed=>{
    accessoCosto.allowed=allowed;
    const modulo=await hook();
    const {result}=renderHook(()=>(modulo.useSaveComputo as (id:string)=>{mutateAsync:(r:unknown[])=>Promise<unknown>})("p1"),{wrapper});
    const progressione=progressioneIniziale({quantita:1,vendita:235,costo:130});
    await result.current.mutateAsync([{...voceOrigine,progressione_dati:progressione}]);
    const [row]=righeScritte(p);
    expect(row.progressione_costo).toEqual(allowed?progressione.costo:undefined);
    expect(row.progressione_dati).not.toHaveProperty('costo');
  });

  it("il salvataggio del computo scrive provenienza, foto e descrizione; una riga senza scrive null", async () => {
    const modulo = await hook();
    const { result } = renderHook(() => (modulo.useSaveComputo as (id: string) => { mutateAsync: (r: unknown[]) => Promise<unknown> })("p1"), { wrapper });
    await result.current.mutateAsync([
      { ...voceOrigine },
      { ...voceOrigine, descrizione: "Voce scritta a mano", famiglia_id: undefined, immagine_url: undefined, descrizione_estesa: undefined, ordine: 1 },
    ]);
    const righe = righeScritte(p);
    expect(righe).toHaveLength(2);
    expect(righe[0]).toMatchObject({
      famiglia_id: "f-piatto", immagine_url: "/templates/bagno/products/piatto-doccia.webp", descrizione_estesa: "Antiscivolo, finitura pietra.",
    });
    expect(righe[1]).toMatchObject({ famiglia_id: null, immagine_url: null, descrizione_estesa: null });
  });

  it("duplicando il preventivo, le righe-prodotto tengono foto e descrizione", async () => {
    const modulo = await hook();
    const { result } = renderHook(() => (modulo.useClonaProgetto as () => { mutateAsync: (id: string) => Promise<unknown> })(), { wrapper });
    await result.current.mutateAsync("origine");
    const righe = righeScritte(p);
    expect(righe).toHaveLength(1);
    expect(righe[0]).toMatchObject({
      descrizione: "Piatto doccia in resina 120x80",
      famiglia_id: "f-piatto", immagine_url: "/templates/bagno/products/piatto-doccia.webp", descrizione_estesa: "Antiscivolo, finitura pietra.",
    });
  });
});
