import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, UserRound, Wrench, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { macroAreas, type NavItem } from "@/lib/sidebarConfig";
import {
  alternaPreferito, chiaveMenu, conOrdine, conPreferitiInOrdine, interpreta, MAX_PREFERITI, MENU_VUOTO, paginaDelMenu, recentiInVista, schedaDaIndirizzo,
  segnaAperta, unisciServer, type MenuDelServer, type MenuSalvato, type TipoScheda,
} from "@/lib/menu/menuPersonale";

/** Le voci del gruppo in cima (Attività, Email, Chat…) sono già sempre in vista: qui non servono. */
const SEMPRE_IN_VISTA = new Set(macroAreas.find((a) => a.id === "area_cruscotto")?.items.map((i) => i.url));
export const siPuoPreferire = (url: string) => !SEMPRE_IN_VISTA.has(url);

export const ICONA_SCHEDA: Record<TipoScheda, LucideIcon> = { commessa: Wrench, cliente: UserRound, preventivo: FileText, contatto: UserRound };
export const NOME_TIPO_SCHEDA: Record<TipoScheda, string> = { commessa: "Commessa", cliente: "Cliente", preventivo: "Preventivo", contatto: "Contatto" };

/* Se il browser non lascia salvare (navigazione privata, spazio finito) l'elenco vale finché la pagina resta aperta. */
const memoria = new Map<string, { testo: string | null; stato: MenuSalvato }>();
const ascoltatori = new Set<() => void>();
function leggi(chiave: string | null): MenuSalvato {
  if (!chiave) return MENU_VUOTO;
  const nota = memoria.get(chiave);
  let testo: string | null;
  try { testo = localStorage.getItem(chiave); } catch { return nota?.stato ?? MENU_VUOTO; }
  if (nota && nota.testo === testo) return nota.stato;
  const stato = interpreta(testo);
  memoria.set(chiave, { testo, stato });
  return stato;
}
function scrivi(chiave: string, stato: MenuSalvato) {
  const testo = JSON.stringify(stato);
  let salvato: string | null = testo;
  try { localStorage.setItem(chiave, testo); } catch {
    try { salvato = localStorage.getItem(chiave); } catch { salvato = null; }
  }
  memoria.set(chiave, { testo: salvato, stato });
  ascoltatori.forEach((f) => f());
}
function ascolta(f: () => void) {
  ascoltatori.add(f);
  window.addEventListener("storage", f);
  return () => { ascoltatori.delete(f); window.removeEventListener("storage", f); };
}

/** Preferiti e recenti salvati per questo utente in questa azienda, senza filtri. */
export function useMenuSalvato() {
  const { user, effectiveCompany } = useAuth();
  const chiave = user?.id && effectiveCompany?.id ? chiaveMenu(user.id, effectiveCompany.id) : null;
  return { chiave, salvato: useSyncExternalStore(ascolta, () => leggi(chiave)) };
}

export interface MenuPersonale {
  preferiti: string[];
  recenti: string[];
  /** La voce accesa fra i preferiti, se la pagina aperta è una di loro. */
  accesa: string | null;
  voce: (k: string) => NavItem | undefined;
  ePreferito: (k: string) => boolean;
  alterna: (k: string) => void;
  /** Le chiavi spostate a mano: vedi `inOrdine`. */
  ordine: string[];
  /** Salva l'ordine nuovo di un elenco del menu, con tutte le sue voci. */
  riordina: (chiavi: string[]) => void;
  riordinaPreferiti: (inVista: string[]) => void;
  ordineIniziale: () => void;
}
const SENZA_ORDINE: string[] = [];

/**
 * `voci`: le pagine che l'utente può aprire adesso, già filtrate da chi monta il menu (permessi, piano, azienda).
 * `pronto`: permessi e piano sono arrivati; prima non si mostra e non si segna niente.
 * `conPreferiti`: falso sul telefono, dove i preferiti non si vedono (solo sul computer): lì un preferito aperto da poco
 * resta fra i recenti, altrimenti sparirebbe.
 */
export function useMenuPersonale(voci: NavItem[], pronto: boolean, quantiRecenti?: number, conPreferiti = true): MenuPersonale {
  const t = useT();
  const { chiave, salvato } = useMenuSalvato();
  const { pathname, search } = useLocation();
  const perIndirizzo = useMemo(() => new Map((pronto ? voci : []).filter((v) => siPuoPreferire(v.url)).map((v) => [v.url, v])), [voci, pronto]);
  const voce = useCallback((k: string) => perIndirizzo.get(schedaDaIndirizzo(k)?.voce ?? k), [perIndirizzo]);

  const preferiti = useMemo(() => salvato.preferiti.filter((k) => voce(k)), [salvato, voce]);
  const recenti = useMemo(
    () => recentiInVista(salvato.recenti, (k) => !!voce(k) && !(conPreferiti && salvato.preferiti.includes(k)), quantiRecenti),
    [salvato, voce, quantiRecenti, conPreferiti],
  );
  const scheda = schedaDaIndirizzo(pathname)?.k;
  const pagina = useMemo(() => paginaDelMenu(pathname, search, [...perIndirizzo.keys()]), [pathname, search, perIndirizzo]);
  const accesa = [scheda, pagina].find((k) => k && preferiti.includes(k)) ?? null;

  const ePreferito = useCallback((k: string) => salvato.preferiti.includes(k), [salvato]);
  const alterna = useCallback((k: string) => {
    if (!chiave) return;
    const ora = leggi(chiave);
    if (!ora.preferiti.includes(k) && ora.preferiti.filter((x) => voce(x)).length >= MAX_PREFERITI) {
      toast.info(t("Puoi tenere al massimo {n} preferiti", { n: MAX_PREFERITI }));
      return;
    }
    scrivi(chiave, alternaPreferito(ora, k));
  }, [chiave, voce, t]);

  const cambia = useCallback((f: (ora: MenuSalvato) => MenuSalvato) => { if (chiave) scrivi(chiave, f(leggi(chiave))); }, [chiave]);
  const riordina = useCallback((chiavi: string[]) => cambia((ora) => conOrdine(ora, chiavi)), [cambia]);
  const riordinaPreferiti = useCallback((inVista: string[]) => cambia((ora) => conPreferitiInOrdine(ora, inVista)), [cambia]);
  const ordineIniziale = useCallback(() => cambia((ora) => ({ ...ora, ordine: [], daInviare: true })), [cambia]);

  return { preferiti, recenti, accesa, voce, ePreferito, alterna, ordine: salvato.ordine ?? SENZA_ORDINE, riordina, riordinaPreferiti, ordineIniziale };
}

// La tabella non è ancora in types.ts: ci entra quando la migrazione `menu_preferiti` viene applicata.
const tabella = () => supabase.from("menu_preferiti" as never);

/** Un invio alla volta: due insieme potrebbero arrivare nell'ordine sbagliato. */
let invio: Promise<void> = Promise.resolve();

/**
 * Tiene preferiti e ordine del menu uguali su tutti i dispositivi della persona. Va montato una volta sola. Se il server non risponde (o
 * la tabella non c'è ancora) restano su questo dispositivo, e la modifica parte alla prossima lettura riuscita.
 */
export function useAllineaPreferiti(attivo: boolean) {
  const { user, effectiveCompany } = useAuth();
  const utente = user?.id;
  const azienda = effectiveCompany?.id;
  const { chiave, salvato } = useMenuSalvato();
  const { data: server, dataUpdatedAt } = useQuery({
    queryKey: ["menu-preferiti", utente, azienda],
    enabled: attivo && !!chiave,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: true,
    retry: false,
    meta: { silent: true }, // se fallisce valgono quelli del dispositivo: niente avviso
    queryFn: async (): Promise<{ menu: MenuDelServer | null }> => {
      const { data, error } = await tabella().select("voci, ordine").eq("user_id", utente!).eq("company_id", azienda!).maybeSingle();
      if (error) throw error;
      return { menu: data as MenuDelServer | null };
    },
  });
  useEffect(() => {
    if (!chiave || !server) return;
    const ora = leggi(chiave);
    const dopo = unisciServer(ora, server.menu);
    if (dopo !== ora) scrivi(chiave, dopo);
  }, [chiave, server, dataUpdatedAt]);

  const qc = useQueryClient();
  const daInviare = !!server && !!salvato.daInviare;
  const elenco = JSON.stringify({ voci: salvato.preferiti, ordine: salvato.ordine ?? [] } satisfies MenuDelServer);
  useEffect(() => {
    if (!daInviare || !chiave || !utente || !azienda) return;
    // Mezzo secondo di attesa: più stelle toccate di fila sono un invio solo.
    const attesa = setTimeout(() => {
      const menu = JSON.parse(elenco) as MenuDelServer;
      invio = invio.then(async (): Promise<void> => {
        const { error } = await tabella().upsert({ user_id: utente, company_id: azienda, ...menu } as never, { onConflict: "user_id,company_id" });
        if (error) return;
        // Una lettura partita prima dell'invio porterebbe indietro l'elenco vecchio.
        await qc.cancelQueries({ queryKey: ["menu-preferiti", utente, azienda] });
        qc.setQueryData(["menu-preferiti", utente, azienda], { menu });
        const ora = leggi(chiave);
        // Se nel frattempo è cambiato ancora resta da inviare.
        if (JSON.stringify({ voci: ora.preferiti, ordine: ora.ordine ?? [] }) === elenco) {
          scrivi(chiave, { preferiti: ora.preferiti, recenti: ora.recenti, ordine: ora.ordine });
        }
      }).catch(() => { });
    }, 500);
    return () => clearTimeout(attesa);
  }, [daInviare, chiave, utente, azienda, elenco, qc, dataUpdatedAt]);
}

/** Segna la pagina o la scheda aperta. Va montato una volta sola, con le voci che l'utente può aprire. */
export function useSegnaRecenti(voci: NavItem[], pronto: boolean) {
  const { chiave } = useMenuSalvato();
  const { pathname, search } = useLocation();
  const indirizzi = useMemo(() => (pronto ? voci.map((v) => v.url).filter(siPuoPreferire) : []), [voci, pronto]);
  const scheda = schedaDaIndirizzo(pathname);
  const k = scheda ? (indirizzi.includes(scheda.voce) ? scheda.k : null) : paginaDelMenu(pathname, search, indirizzi);
  useEffect(() => {
    if (!chiave || !k) return;
    const ora = leggi(chiave);
    const dopo = segnaAperta(ora, k, Date.now());
    if (dopo !== ora) scrivi(chiave, dopo);
  }, [chiave, k]);
}

export interface NomeScheda { nome: string; dettaglio?: string }
type Riga = { id: string } & NomeScheda;

async function nomiDelTipo(tipo: TipoScheda, azienda: string, ids: string[]): Promise<Riga[]> {
  const persona = (r: { first_name: string | null; last_name: string | null; email: string | null }) =>
    [r.first_name, r.last_name].filter(Boolean).join(" ").trim() || r.email || "";
  if (tipo === "commessa") {
    const { data, error } = await supabase.from("orders").select("id, order_code, description").eq("company_id", azienda).is("deleted_at", null).in("id", ids);
    if (error) throw error;
    return data.map((r) => ({ id: r.id, nome: r.description?.trim() || r.order_code || "", dettaglio: r.order_code ?? undefined }));
  }
  if (tipo === "preventivo") {
    const { data, error } = await supabase.from("quotes").select("id, quote_number, title, client_name").eq("company_id", azienda).is("deleted_at", null).in("id", ids);
    if (error) throw error;
    return data.map((r) => ({ id: r.id, nome: r.title?.trim() || r.client_name || r.quote_number || "", dettaglio: r.quote_number ?? undefined }));
  }
  if (tipo === "cliente") {
    const { data, error } = await supabase.from("profiles").select("id, first_name, last_name, business_name, email").eq("company_id", azienda).in("id", ids);
    if (error) throw error;
    return data.map((r) => ({ id: r.id, nome: r.business_name?.trim() || persona(r) }));
  }
  const { data, error } = await supabase.from("marketing_contacts").select("id, first_name, last_name, email").eq("company_id", azienda).is("deleted_at", null).in("id", ids);
  if (error) throw error;
  return data.map((r) => ({ id: r.id, nome: persona(r) }));
}

/**
 * I nomi delle schede in elenco. `undefined` = si sta leggendo; `null` = non c'è più o non si può vedere, e la riga non
 * si mostra. Se la lettura fallisce la riga resta col nome vuoto: chi disegna scrive «Commessa», «Cliente»…
 */
export function useNomiSchede(voci: string[], attivo = true): (k: string) => NomeScheda | null | undefined {
  const { effectiveCompany } = useAuth();
  const azienda = effectiveCompany?.id;
  const schede = voci.map(schedaDaIndirizzo).filter((s) => s !== null).sort((a, b) => a.k.localeCompare(b.k));
  const { data, isPlaceholderData } = useQuery({
    queryKey: ["menu-personale-nomi", azienda, schede.map((s) => s.k)],
    enabled: attivo && !!azienda && schede.length > 0,
    staleTime: 5 * 60_000,
    // Aprendo un'altra scheda i nomi già letti restano; quelli di un'altra azienda no.
    placeholderData: (prima, query) => (query?.queryKey[1] === azienda ? prima : undefined),
    queryFn: async () => {
      const nomi: Record<string, NomeScheda> = {};
      const tipi = [...new Set(schede.map((s) => s.tipo))];
      await Promise.all(tipi.map(async (tipo) => {
        const mie = schede.filter((s) => s.tipo === tipo);
        try {
          const righe = await nomiDelTipo(tipo, azienda!, mie.map((s) => s.id));
          for (const s of mie) {
            const riga = righe.find((r) => r.id === s.id);
            if (riga) nomi[s.k] = { nome: riga.nome, dettaglio: riga.dettaglio };
          }
        } catch {
          for (const s of mie) nomi[s.k] = { nome: "" };
        }
      }));
      return nomi;
    },
  });
  return (k) => data?.[k] ?? (data && !isPlaceholderData ? null : undefined);
}
