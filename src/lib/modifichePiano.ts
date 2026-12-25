/** Cosa cambia salvando un piano, per chi e da quando: si legge prima di confermare. */
export interface DatiPiano {
  name: string; description: string; slug: string;
  price_monthly: number; price_yearly: number;
  max_orders: number; max_users: number; max_storage_mb: number; trial_days: number;
  features: string[]; included_modules: string[];
  is_active: boolean; is_full_plan: boolean; position: number;
  stripe_product_id: string; stripe_price_monthly_id: string; stripe_price_yearly_id: string;
}
export interface Modifica { nome: string; prima: string; dopo: string; toglie?: boolean }
export interface GruppoModifiche { id: "prezzo" | "subito" | "nuovi" | "vetrina"; titolo: string; nota: string; voci: Modifica[] }

const euro = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const limite = (n: number) => (n === -1 ? "illimitati" : n.toLocaleString("it-IT"));
const spazio = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toLocaleString("it-IT", { maximumFractionDigits: 1 })} GB` : `${mb} MB`);
const vuoto = (t: string) => t.trim() || "vuoto";
const menoDi = (dopo: number, prima: number) => dopo !== -1 && (prima === -1 || dopo < prima);

export function modifichePiano(prima: DatiPiano, dopo: DatiPiano, opzioni: {
  aziende: number | null;
  nomeModulo: (chiave: string) => string;
  funzioni?: { nome: string; prima: string; dopo: string; toglie: boolean }[];
}): GruppoModifiche[] {
  const chi = opzioni.aziende == null ? "tutte le aziende che hanno questo piano" : opzioni.aziende === 1 ? "l'azienda che ha questo piano" : `le ${opzioni.aziende} aziende che hanno questo piano`;
  const prezzo: Modifica[] = [], subito: Modifica[] = [], nuovi: Modifica[] = [], vetrina: Modifica[] = [];
  const confronta = (lista: Modifica[], nome: string, a: string, b: string, toglie = false) => { if (a !== b) lista.push({ nome, prima: a, dopo: b, ...(toglie ? { toglie } : {}) }); };

  confronta(prezzo, "Prezzo al mese", euro(prima.price_monthly), euro(dopo.price_monthly));
  confronta(prezzo, "Prezzo all'anno", euro(prima.price_yearly), euro(dopo.price_yearly));
  confronta(prezzo, "Prodotto su Stripe", vuoto(prima.stripe_product_id), vuoto(dopo.stripe_product_id));
  confronta(prezzo, "Prezzo mensile su Stripe", vuoto(prima.stripe_price_monthly_id), vuoto(dopo.stripe_price_monthly_id));
  confronta(prezzo, "Prezzo annuale su Stripe", vuoto(prima.stripe_price_yearly_id), vuoto(dopo.stripe_price_yearly_id));

  confronta(subito, "Ordini", limite(prima.max_orders), limite(dopo.max_orders), menoDi(dopo.max_orders, prima.max_orders));
  confronta(subito, "Utenti", limite(prima.max_users), limite(dopo.max_users), menoDi(dopo.max_users, prima.max_users));
  confronta(subito, "Spazio", spazio(prima.max_storage_mb), spazio(dopo.max_storage_mb), dopo.max_storage_mb < prima.max_storage_mb);
  for (const m of dopo.included_modules) if (!prima.included_modules.includes(m)) subito.push({ nome: `Modulo ${opzioni.nomeModulo(m)}`, prima: "escluso", dopo: "incluso" });
  for (const m of prima.included_modules) if (!dopo.included_modules.includes(m)) subito.push({ nome: `Modulo ${opzioni.nomeModulo(m)}`, prima: "incluso", dopo: "escluso", toglie: true });
  confronta(subito, "Scritta DEMO sui moduli esclusi", prima.is_full_plan ? "no" : "sì", dopo.is_full_plan ? "no" : "sì");
  for (const f of opzioni.funzioni ?? []) confronta(subito, f.nome, f.prima, f.dopo, f.toglie);

  confronta(nuovi, "Giorni di prova", String(prima.trial_days), String(dopo.trial_days));
  confronta(nuovi, "Si può scegliere", prima.is_active ? "sì" : "no", dopo.is_active ? "sì" : "no", !dopo.is_active);

  confronta(vetrina, "Nome", prima.name, dopo.name);
  confronta(vetrina, "Codice interno", prima.slug, dopo.slug);
  confronta(vetrina, "Descrizione", vuoto(prima.description), vuoto(dopo.description));
  if (prima.features.join("\n") !== dopo.features.join("\n")) vetrina.push({ nome: "Voci mostrate", prima: `${prima.features.length}`, dopo: `${dopo.features.length}` });
  confronta(vetrina, "Posizione", String(prima.position), String(dopo.position));

  const suStripe = !!(dopo.stripe_price_monthly_id || dopo.stripe_price_yearly_id);
  const gruppi: GruppoModifiche[] = [
    {
      id: "prezzo", titolo: "Prezzo", voci: prezzo,
      nota: `Chi paga già con Stripe continua col prezzo del suo abbonamento, finché non lo cambi su Stripe. ${suStripe
        ? "Anche chi si abbona da adesso paga il prezzo registrato su Stripe per questo piano, non quello scritto qui: aggiornalo anche lì."
        : "Chi si abbona da adesso paga il prezzo nuovo."} I ricavi mostrati e il conto dei produttori usano il prezzo nuovo da subito.`,
    },
    { id: "subito", titolo: "Limiti e contenuto", voci: subito, nota: `Vale da subito per ${chi}.` },
    { id: "nuovi", titolo: "Per chi arriva", voci: nuovi, nota: "Vale solo per le aziende nuove e per i cambi di piano: chi ce l'ha già non cambia." },
    { id: "vetrina", titolo: "Testi", voci: vetrina, nota: "Cambia solo come si presenta il piano." },
  ];
  return gruppi.filter((g) => g.voci.length > 0);
}
