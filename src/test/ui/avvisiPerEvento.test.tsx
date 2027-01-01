/**
 * Gli avvisi personali (09/10/2026): un componente solo per la pagina Notifiche e per la scheda del profilo.
 *
 * - Dal 01/01/2027 le righe sono tutti i gruppi di `lib/notifiche/gruppiAvvisi.ts`, con in più la colonna «Telefono».
 * - Le tre email delle attività (assegnate, in scadenza, in ritardo) si accendono e si spengono anche da
 *   telefono: prima stavano solo nella scheda del profilo, che sotto i 768 px non c'è.
 * - «Disattiva tutto» spegne tutto in UNA scrittura: prima ne faceva due di fila dalla stessa copia vecchia dei
 *   dati e la seconda rimetteva acceso quello che la prima aveva spento (la campanella restava accesa).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DEFAULT_NOTIF_PREFS } from "@/hooks/useUserNotificationPrefs";

const stato = vi.hoisted(() => ({
  riga: null as Record<string, unknown> | null,
  scritture: [] as Record<string, unknown>[],
  erroreLettura: null as Error | null,
  errore: null as { code?: string; message: string } | null,
  errori: vi.fn(),
  permessi: {} as Record<string, boolean>,
  ruolo: "company_user",
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: "c1" }, profile: null as unknown, role: stato.ruolo }),
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => stato.permessi }));
vi.mock("@/hooks/usePushNotifications", () => ({
  usePushNotifications: () => ({ supported: true, permission: "default", isSubscribed: false, isLoading: false, subscribe: async () => {}, unsubscribe: async () => {} }),
}));
vi.mock("sonner", () => ({ toast: { error: stato.errori, success: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const costruttore = {
        select: () => costruttore,
        eq: () => costruttore,
        maybeSingle: async () => ({ data: stato.erroreLettura ? null : stato.riga, error: stato.erroreLettura }),
        upsert: async (valore: Record<string, unknown>) => {
          stato.scritture.push(valore);
          if (stato.errore) return { error: stato.errore };
          stato.riga = valore;
          return { error: null as unknown };
        },
      };
      return costruttore;
    },
  },
}));

import { AvvisiPerEvento } from "@/components/notifications/AvvisiPerEvento";
import { suonoAvvisiAcceso } from "@/lib/notificationSound";

const IN_APP = ["message_whatsapp_in_app", "message_email_received_in_app", "task_assigned_in_app", "task_due_soon_in_app", "task_overdue_in_app"];
const EMAIL_ATTIVITA = ["task_assigned_email", "task_due_soon_email", "task_overdue_email"];

function apri(props: Parameters<typeof AvvisiPerEvento>[0] = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><AvvisiPerEvento {...props} /></QueryClientProvider>);
}
async function caricati() {
  // Sotto carico pesante (suite intera) il primo rendering supera il secondo di attesa di default.
  await waitFor(() => expect(screen.getByRole("switch", { name: "Messaggi dai contatti, nell'app" })).toBeEnabled(), { timeout: 4000 });
}
const interruttore = (nome: string) => screen.getByRole("switch", { name: nome });
const ultima = () => stato.scritture[stato.scritture.length - 1];

beforeEach(() => {
  stato.riga = { ...DEFAULT_NOTIF_PREFS };
  stato.permessi = {};
  stato.ruolo = "company_user";
  localStorage.clear();
  stato.scritture.length = 0;
  stato.errore = null;
  stato.erroreLettura = null;
  stato.errori.mockClear();
});
afterEach(cleanup);

const nomi = () => screen.getAllByRole("switch").map((s) => s.getAttribute("aria-label") ?? "");
const righe = () => [...new Set(nomi().filter((n) => n.includes(", ")).map((n) => n.replace(/, (nell'app|sul telefono|per email)$/, "")))];

describe("Avvisi: tre canali, solo i gruppi che servono", () => {
  it("chi non ha permessi particolari vede messaggi, attività e le cose sue; l'email c'è solo sulle tre attività", async () => {
    apri(); await caricati();
    expect(screen.getByText("Per te")).toBeInTheDocument();
    expect(nomi().slice(0, 2)).toEqual(["Notifiche su questo dispositivo", "Suono degli avvisi su questo dispositivo"]);
    expect(righe()).toEqual([
      "Messaggi dai contatti", "Email dai contatti", "Chat tra colleghi", "Ticket di assistenza",
      "Attività assegnate a te", "Menzioni e note", "Attività in scadenza", "Attività in ritardo",
      "Il tuo lavoro", "Promemoria di cantiere", "Richieste da approvare", "Buste paga e documenti tuoi",
    ]);
    expect(nomi().filter((n) => n.endsWith(", per email"))).toEqual(
      ["Attività assegnate a te, per email", "Attività in scadenza, per email", "Attività in ritardo, per email"]);
    // Il lavoro assegnato resta sempre in campanella, la chat ha il suo contatore: lì si sceglie solo il telefono.
    for (const riga of ["Il tuo lavoro", "Chat tra colleghi"]) {
      expect(screen.queryByRole("switch", { name: `${riga}, nell'app` })).toBeNull();
      expect(interruttore(`${riga}, sul telefono`)).toBeChecked();
    }
  });

  it("i soldi e le scadenze compaiono a chi li gestisce, accesi nell'app e spenti sul telefono", async () => {
    stato.permessi = { canViewScadenzario: true, canViewMezzi: true };
    apri(); await caricati();
    for (const riga of ["Pagamenti e incassi", "Mezzi e attrezzature"]) {
      expect(interruttore(`${riga}, nell'app`)).toBeChecked();
      expect(interruttore(`${riga}, sul telefono`)).not.toBeChecked();
    }
    expect(righe()).not.toContain("Personale");
  });

  it("nell'area di cantiere restano gli avvisi di chi ci lavora; i controlli tecnici li vede solo la piattaforma", async () => {
    stato.permessi = { canViewScadenzario: true };
    apri({ nelCampo: true, conDispositivo: false });
    await waitFor(() => expect(interruttore("Attività assegnate a te, nell'app")).toBeEnabled(), { timeout: 4000 });
    expect(righe()).not.toContain("Messaggi dai contatti");
    expect(righe()).not.toContain("Pagamenti e incassi");
    expect(righe()).not.toContain("Controlli tecnici");
    cleanup();
    stato.ruolo = "super_admin";
    apri(); await caricati();
    expect(righe()).toContain("Controlli tecnici");
  });

  it("dalla scheda di un collega: tutti i gruppi, niente dispositivo né suono, e chi non può li legge soltanto", async () => {
    apri({ userId: "u2", soloLettura: true });
    await waitFor(() => expect(interruttore("Messaggi dai contatti, nell'app")).toBeChecked(), { timeout: 4000 });
    expect(righe()).toContain("Pagamenti e incassi");
    expect(nomi().some((n) => n.includes("dispositivo"))).toBe(false);
    for (const i of screen.getAllByRole("switch")) expect(i).toBeDisabled();
  });
});

describe("Avvisi: app e telefono vanno insieme", () => {
  it("spento nell'app, tace anche il telefono; riacceso il telefono, torna anche nell'app", async () => {
    apri(); await caricati();
    fireEvent.click(interruttore("Ticket di assistenza, nell'app"));
    await waitFor(() => expect(stato.scritture).toHaveLength(1));
    expect(ultima().avvisi_gruppi).toEqual({ ticket: { app: false } });
    expect(interruttore("Ticket di assistenza, sul telefono")).not.toBeChecked();
    fireEvent.click(interruttore("Ticket di assistenza, sul telefono"));
    await waitFor(() => expect(stato.scritture).toHaveLength(2));
    expect(ultima().avvisi_gruppi).toEqual({ ticket: { app: true, push: true } });
    expect(interruttore("Ticket di assistenza, nell'app")).toBeChecked();
  });

  it("i gruppi di prima scrivono la loro colonna, il telefono la scelta nuova", async () => {
    apri(); await caricati();
    fireEvent.click(interruttore("Attività in ritardo, sul telefono"));
    await waitFor(() => expect(stato.scritture).toHaveLength(1));
    expect(ultima()).toMatchObject({ task_overdue_in_app: true, avvisi_gruppi: { attivita_ritardo: { push: false } } });
  });

  it("il suono si spegne per questo dispositivo, senza scrivere niente sul server", async () => {
    apri(); await caricati();
    const suono = interruttore("Suono degli avvisi su questo dispositivo");
    fireEvent.click(suono);
    expect(suono).not.toBeChecked();
    expect(suonoAvvisiAcceso()).toBe(false);
    expect(stato.scritture).toHaveLength(0);
  });
});

describe("Avvisi: fermi finché non si sa com'è", () => {
  it("finché le preferenze non sono arrivate gli interruttori stanno fermi: non si scrivono i valori di serie sopra quelli della persona", () => {
    apri({ conDispositivo: false });
    for (const i of screen.getAllByRole("switch")) if (i.getAttribute("aria-label")?.includes(", ")) expect(i).toBeDisabled();
    expect(screen.getByRole("button", { name: "Disattiva tutto" })).toBeDisabled();
    expect(stato.scritture).toHaveLength(0);
  });
});

it("con lettura fallita blocca le scritture e riprende dalle preferenze salvate", async () => {
  stato.riga = { ...DEFAULT_NOTIF_PREFS, message_whatsapp_in_app: false, report_daily_email: false };
  stato.erroreLettura = new Error("rete");
  apri({ conDispositivo: false });

  const riprova = await screen.findByRole("button", { name: "Riprova" });
  expect(screen.getByRole("alert")).toHaveTextContent("Impossibile caricare");
  const messaggi = interruttore("Messaggi dai contatti, nell'app");
  expect(messaggi).toBeDisabled();
  fireEvent.click(messaggi);
  expect(stato.scritture).toHaveLength(0);

  stato.erroreLettura = null;
  fireEvent.click(riprova);
  await caricati();
  expect(messaggi).not.toBeChecked();
  fireEvent.click(messaggi);
  await waitFor(() => expect(ultima()).toMatchObject({ message_whatsapp_in_app: true, report_daily_email: false }));
});

describe("Avvisi: si salva subito, una scrittura per tocco", () => {
  it("l'email di un'attività si accende da sola e il resto della riga resta com'era", async () => {
    stato.riga = { ...DEFAULT_NOTIF_PREFS, report_daily_email: false, lead_new_email: true };
    apri(); await caricati();
    expect(interruttore("Attività assegnate a te, per email")).not.toBeChecked();
    fireEvent.click(interruttore("Attività assegnate a te, per email"));
    await waitFor(() => expect(stato.scritture).toHaveLength(1));
    expect(ultima()).toMatchObject({ user_id: "u1", company_id: "c1", task_assigned_email: true, report_daily_email: false, lead_new_email: true });
    await waitFor(() => expect(interruttore("Attività assegnate a te, per email")).toBeChecked());
  });

  it("due tocchi di fila non si calpestano: il secondo parte dal primo", async () => {
    apri(); await caricati();
    fireEvent.click(interruttore("Attività in scadenza, per email"));
    fireEvent.click(interruttore("Attività assegnate a te, per email"));
    await waitFor(() => expect(stato.scritture).toHaveLength(2));
    expect(ultima()).toMatchObject({ task_due_soon_email: true, task_assigned_email: true });
  });

  it("se il salvataggio non riesce lo dice col motivo e l'interruttore torna com'era", async () => {
    stato.errore = { code: "42501", message: "permission denied for table user_notification_preferences" };
    apri(); await caricati();
    fireEvent.click(interruttore("Messaggi dai contatti, nell'app"));
    await waitFor(() => expect(stato.errori).toHaveBeenCalledOnce());
    expect(stato.errori.mock.calls[0]).toEqual(["Non sono riuscito a salvare", { description: "Non hai i permessi per questa operazione. Chiedi al titolare dell'azienda di darti l'accesso." }]);
    await waitFor(() => expect(interruttore("Messaggi dai contatti, nell'app")).toBeChecked());
  });
});

describe("Avvisi: «Disattiva tutto»", () => {
  it("spegne la campanella e le email in una scrittura sola", async () => {
    apri(); await caricati();
    fireEvent.click(screen.getByRole("button", { name: "Disattiva tutto" }));
    // Si aspetta che la schermata si sia assestata: solo allora il conto delle scritture è quello definitivo.
    await screen.findByRole("button", { name: "Attiva tutto" });
    expect(stato.scritture).toHaveLength(1);
    for (const colonna of [...IN_APP, ...EMAIL_ATTIVITA]) expect(ultima()[colonna], colonna).toBe(false);
    // Le colonne che questa schermata non mostra non si toccano.
    expect(ultima().report_daily_email).toBe(DEFAULT_NOTIF_PREFS.report_daily_email);
    expect(ultima().lead_new_in_app).toBe(DEFAULT_NOTIF_PREFS.lead_new_in_app);
  });

  it("dopo, tutti gli interruttori sono spenti e il pulsante diventa «Attiva tutto»", async () => {
    apri(); await caricati();
    fireEvent.click(screen.getByRole("button", { name: "Disattiva tutto" }));
    expect(await screen.findByRole("button", { name: "Attiva tutto" })).toBeInTheDocument();
    expect(stato.scritture).toHaveLength(1);
    for (const i of screen.getAllByRole("switch")) {
      if (i.getAttribute("aria-label")?.endsWith("su questo dispositivo")) continue;
      expect(i, i.getAttribute("aria-label") ?? "").not.toBeChecked();
    }
  });

  it("«Attiva tutto» riaccende tutto, sempre in una scrittura sola", async () => {
    const spenti = ["ticket", "menzioni", "promemoria", "richieste", "mie_carte"].map((g) => [g, { app: false }]);
    stato.riga = { ...DEFAULT_NOTIF_PREFS, ...Object.fromEntries([...IN_APP, ...EMAIL_ATTIVITA].map((c) => [c, false])),
      avvisi_gruppi: { ...Object.fromEntries(spenti), chat: { push: false }, lavoro: { push: false } } };
    apri(); await caricati();
    fireEvent.click(screen.getByRole("button", { name: "Attiva tutto" }));
    await screen.findByRole("button", { name: "Disattiva tutto" });
    expect(stato.scritture).toHaveLength(1);
    for (const colonna of [...IN_APP, ...EMAIL_ATTIVITA]) expect(ultima()[colonna], colonna).toBe(true);
  });

  it("dopo un tocco su un interruttore parte dai valori nuovi, non da quelli vecchi", async () => {
    apri(); await caricati();
    fireEvent.click(interruttore("Attività in scadenza, per email"));
    await waitFor(() => expect(stato.scritture).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Disattiva tutto" }));
    await waitFor(() => expect(stato.scritture).toHaveLength(2));
    for (const colonna of [...IN_APP, ...EMAIL_ATTIVITA]) expect(ultima()[colonna], colonna).toBe(false);
  });
});
