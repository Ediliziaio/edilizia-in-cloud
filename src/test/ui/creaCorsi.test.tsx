import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PortalLearningCourse } from "@/lib/portalLearningApi";

const m = vi.hoisted(() => ({
  corsi: [] as unknown[], iscrizioni: [] as unknown[], staff: [] as unknown[], schede: [] as unknown[], mobile: false,
  salva: vi.fn(), elimina: vi.fn(), assegna: vi.fn(), togli: vi.fn(), carica: vi.fn(), toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: m.toast }));
vi.mock("@/lib/portalLearningApi", async (vero) => ({
  ...(await vero<typeof import("@/lib/portalLearningApi")>()),
  listPortalCourses: async () => m.corsi,
  listAllPortalCourseEnrollments: async () => m.iscrizioni,
  listPortalCourseProgress: async (_: string, corso: string) => (m.iscrizioni as Array<{ courseId: string }>).filter((i) => i.courseId === corso),
  savePortalCourse: m.salva, deletePortalCourse: m.elimina, assignPortalCourseToUsers: m.assegna, unassignPortalCourse: m.togli, uploadPortalMaterial: m.carica,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az" }, user: { id: "io" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canManagePortal: true, canViewFormazione: true }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => m.mobile }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: m.staff, isLoading: false, isError: false }) }));
vi.mock("@/lib/personale/readAllPages", () => ({ readAllPages: async () => m.schede }));

import CreaCorsiPage from "@/pages/azienda/formazione/CreaCorsiPage";

const corso = (extra: Partial<PortalLearningCourse> = {}): PortalLearningCourse => ({
  id: "c1", title: "Uso del ponteggio", description: "", area: "sicurezza", audience: "operai", status: "bozza", owner: "Team", updatedAt: "", enrolled: 0, completion: 0, sourceType: "own",
  modules: [{ id: "m1", title: "Prima di salire", description: "", lessons: 1, duration: "", completedRate: 0 }],
  assets: [{ id: "a1", title: "I controlli", type: "procedura", duration: "", moduleId: "m1", content: "Guarda i parapetti" }],
  ...extra,
});

const apri = async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Dentro = ({ children }: { children: ReactNode }) => <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>;
  const vista = render(<CreaCorsiPage />, { wrapper: Dentro });
  if (!m.mobile) await waitFor(() => expect((screen.getByRole("button", { name: "Nuovo corso" }) as HTMLButtonElement).disabled).toBe(false));
  return vista;
};
const apriCorso = async (titolo = "Uso del ponteggio") => {
  fireEvent.click(screen.getByText(titolo));
  return screen.findByRole("dialog");
};
const menu = async (nome: string, voce: string) => {
  fireEvent.keyDown(screen.getByRole("button", { name: nome }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: voce }));
};
const ultimo = () => m.salva.mock.calls.at(-1)![1] as PortalLearningCourse;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Object.assign(m, { corsi: [corso()], iscrizioni: [], staff: [], schede: [], mobile: false });
  for (const f of [m.salva, m.elimina, m.assegna, m.togli, m.carica]) f.mockReset().mockResolvedValue({});
  for (const f of [m.toast, m.toast.success, m.toast.error]) f.mockReset();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Crea corsi · elenco", () => {
  it("aprire la pagina senza corsi non ne crea nessuno", async () => {
    m.corsi = [];
    await apri();
    expect(screen.getByText("Non hai ancora nessun corso")).toBeTruthy();
    expect(m.salva).not.toHaveBeenCalled();
  });
  it("dice quante persone hanno finito e quante sono in ritardo", async () => {
    m.iscrizioni = [
      { courseId: "c1", userId: "u1", status: "completato", progressPercent: 100 },
      { courseId: "c1", userId: "u2", status: "assegnato", progressPercent: 0, dueAt: "2020-01-01" },
    ];
    await apri();
    expect(await screen.findByText("Finito da 1 su 2")).toBeTruthy();
    expect(screen.getByText("1 in ritardo")).toBeTruthy();
  });
  it("cerca anche nei contenuti", async () => {
    m.corsi = [corso(), corso({ id: "c2", title: "Vendere bene", assets: [] })];
    await apri();
    fireEvent.change(screen.getByLabelText("Cerca un corso"), { target: { value: "controlli" } });
    expect(screen.queryByText("Vendere bene")).toBeNull();
    expect(screen.getByText("Uso del ponteggio")).toBeTruthy();
  });
  it("segna come «Esempio» i corsi arrivati da soli", async () => {
    m.corsi = [corso({ id: "sicurezza-base", title: "Sicurezza base in cantiere" }), corso()];
    await apri();
    expect(screen.getAllByText("Esempio")).toHaveLength(1);
  });
  it("dal telefono rimanda a dove i corsi si guardano", async () => {
    m.mobile = true;
    await apri();
    expect(screen.getByText("I corsi si creano da computer o tablet")).toBeTruthy();
  });
});

describe("Crea corsi · nuovo corso", () => {
  it("si crea solo con «Crea»: aprire e annullare non lascia bozze", async () => {
    await apri();
    fireEvent.click(screen.getByRole("button", { name: "Nuovo corso" }));
    fireEvent.click(screen.getByText("Annulla"));
    expect(m.salva).not.toHaveBeenCalled();
  });
  it("da un modello prende titolo, area e contenuti, ma tiene il titolo scritto a mano", async () => {
    await apri();
    fireEvent.click(screen.getByRole("button", { name: "Nuovo corso" }));
    const titolo = screen.getByLabelText("Titolo") as HTMLInputElement;
    fireEvent.click(screen.getByLabelText(/Benvenuto in azienda/));
    expect(titolo.value).toBe("Benvenuto in azienda");
    fireEvent.change(titolo, { target: { value: "Il tuo primo giorno" } });
    fireEvent.click(screen.getByLabelText(/Sicurezza in cantiere/));
    expect(titolo.value).toBe("Il tuo primo giorno");
    fireEvent.click(screen.getByRole("button", { name: "Crea" }));
    await waitFor(() => expect(m.salva).toHaveBeenCalledTimes(1));
    expect(ultimo()).toMatchObject({ title: "Il tuo primo giorno", area: "sicurezza", audience: "operai", status: "bozza" });
    expect(ultimo().assets.length).toBeGreaterThan(3);
    // Si apre subito, e dice cosa manca.
    expect(await screen.findByText(/completa 1 punto nei testi/)).toBeTruthy();
  });
  it("se non si salva resta aperto e lo dice", async () => {
    m.salva.mockRejectedValue(new Error("23514 violates check"));
    await apri();
    fireEvent.click(screen.getByRole("button", { name: "Nuovo corso" }));
    fireEvent.change(screen.getByLabelText("Titolo"), { target: { value: "Prova" } });
    fireEvent.click(screen.getByRole("button", { name: "Crea" }));
    await waitFor(() => expect(m.toast.error).toHaveBeenCalledWith("Corso non creato. Riprova."));
    expect((screen.getByLabelText("Titolo") as HTMLInputElement).value).toBe("Prova");
  });
});

describe("Crea corsi · un corso", () => {
  it("si pubblica solo quando c'è qualcosa da leggere", async () => {
    m.corsi = [corso({ assets: [] })];
    await apri();
    const f = within(await apriCorso());
    expect(f.getByText(/aggiungi almeno un contenuto/)).toBeTruthy();
    expect((f.getByRole("button", { name: "Pubblica" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("chiudere la finestra salva subito l'ultima modifica", async () => {
    await apri();
    const f = within(await apriCorso());
    fireEvent.change(f.getByLabelText("Titolo del modulo 1"), { target: { value: "Prima di iniziare" } });
    expect(m.salva).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(m.salva).toHaveBeenCalledTimes(1));
    expect(ultimo().modules[0].title).toBe("Prima di iniziare");
  });
  it("uscire dalla pagina non perde quello che si stava scrivendo", async () => {
    const vista = await apri();
    const f = within(await apriCorso());
    fireEvent.change(f.getByLabelText("Titolo del modulo 1"), { target: { value: "Scritto all'ultimo" } });
    vista.unmount();
    await waitFor(() => expect(m.salva).toHaveBeenCalledTimes(1));
    expect(ultimo().modules[0].title).toBe("Scritto all'ultimo");
  });
  it("le modifiche a due corsi, una dopo l'altra, si salvano tutte e due", async () => {
    m.corsi = [corso(), corso({ id: "c2", title: "Secondo corso" })];
    await apri();
    for (const titolo of ["Uso del ponteggio", "Secondo corso"]) {
      fireEvent.click(within(await apriCorso(titolo)).getByRole("button", { name: "Pubblica" }));
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
    await waitFor(() => expect(m.salva.mock.calls.map((c) => [c[1].id, c[1].status])).toEqual([["c1", "pubblicato"], ["c2", "pubblicato"]]));
  });
  it("quello che si scrive mentre salva parte subito dopo, senza sovrascrivere", async () => {
    let finito = () => {};
    m.salva.mockImplementationOnce(() => new Promise<void>((ok) => { finito = ok; }));
    await apri();
    const f = within(await apriCorso());
    const campo = f.getByLabelText("Titolo del modulo 1") as HTMLInputElement;
    fireEvent.change(campo, { target: { value: "Uno" } });
    await waitFor(() => expect(m.salva).toHaveBeenCalledTimes(1), { timeout: 3000 });
    fireEvent.change(campo, { target: { value: "Due" } });
    await act(async () => finito());
    await waitFor(() => expect(m.salva).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(ultimo().modules[0].title).toBe("Due");
    expect(campo.value).toBe("Due");
    await waitFor(() => expect(f.getByText("Salvato")).toBeTruthy());
  });
  it("se il salvataggio non riesce lo dice, tiene il testo e si può riprovare", async () => {
    m.salva.mockRejectedValueOnce(new Error("Failed to fetch"));
    await apri();
    const f = within(await apriCorso());
    fireEvent.change(f.getByLabelText("Titolo del modulo 1"), { target: { value: "Con la rete giù" } });
    expect(await f.findByText("Non salvato.", { exact: false }, { timeout: 3000 })).toBeTruthy();
    expect((f.getByLabelText("Titolo del modulo 1") as HTMLInputElement).value).toBe("Con la rete giù");
    fireEvent.click(f.getByRole("button", { name: "Riprova" }));
    await waitFor(() => expect(f.getByText("Salvato")).toBeTruthy());
    expect(ultimo().modules[0].title).toBe("Con la rete giù");
  });
  it("un file che non si carica non lascia nel corso un contenuto che nessuno apre", async () => {
    m.carica.mockRejectedValue(new Error("rete"));
    await apri();
    await apriCorso();
    fireEvent.click(screen.getByRole("button", { name: /Aggiungi contenuto a/ }));
    fireEvent.change(await screen.findByLabelText("File"), { target: { files: [new File(["x"], "manuale_dpi.pdf", { type: "application/pdf" })] } });
    expect((screen.getByLabelText("Titolo") as HTMLInputElement).value).toBe("manuale dpi");
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi" }));
    await waitFor(() => expect(m.toast.error).toHaveBeenCalledWith("File non caricato. Riprova."));
    expect(m.salva).not.toHaveBeenCalled();
    expect(screen.getByLabelText("File")).toBeTruthy();
  });
  it("un video di YouTube si aggiunge con il solo indirizzo", async () => {
    await apri();
    await apriCorso();
    fireEvent.click(screen.getByRole("button", { name: /Aggiungi contenuto a/ }));
    fireEvent.click(await screen.findByRole("radio", { name: "Un link" }));
    fireEvent.change(screen.getByLabelText("Indirizzo"), { target: { value: "youtu.be/dQw4w9WgXcQ" } });
    fireEvent.change(screen.getByLabelText("Titolo"), { target: { value: "Montare il ponteggio" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi" }));
    await waitFor(() => expect(m.salva).toHaveBeenCalled(), { timeout: 3000 });
    expect(ultimo().assets[1]).toMatchObject({ title: "Montare il ponteggio", type: "video", downloadUrl: "https://youtu.be/dQw4w9WgXcQ", moduleId: "m1" });
  });
  it("un corso di Edilizia in Cloud non si modifica e non si elimina, ma si duplica", async () => {
    m.corsi = [corso({ sourceType: "platform", status: "pubblicato" })];
    await apri();
    const f = within(await apriCorso());
    expect((f.getByLabelText("Titolo del modulo 1") as HTMLInputElement).disabled).toBe(true);
    expect(f.queryByRole("button", { name: "Rimetti in bozza" })).toBeNull();
    fireEvent.click(f.getByRole("button", { name: "Duplica" }));
    await waitFor(() => expect(m.salva).toHaveBeenCalledTimes(1));
    expect(ultimo()).toMatchObject({ title: "Uso del ponteggio (copia)", status: "bozza", sourceType: "own" });
  });
});

describe("Crea corsi · persone", () => {
  const persona = (id: string, first_name: string, roles = ["worker"]) => ({ id, first_name, last_name: "Rossi", email: null as string | null, roles });

  it("assegna a un gruppo in un clic, con la scadenza, e dice chi non ha ancora un accesso", async () => {
    m.staff = [persona("u1", "Anna"), persona("u2", "Bruno"), persona("u3", "Carla", ["company_staff"])];
    m.schede = [
      { id: "s1", user_id: "u1", nome: "Anna", cognome: "Rossi", mansione: "Muratore", reparto: null, attivo: true },
      { id: "s2", user_id: "u2", nome: "Bruno", cognome: "Rossi", mansione: "Capocantiere", reparto: null, attivo: true },
      { id: "s3", user_id: "u3", nome: "Carla", cognome: "Rossi", mansione: "Impiegata amministrativa", reparto: null, attivo: true },
      { id: "s4", user_id: null, nome: "Dario", cognome: "Verdi", mansione: "Muratore", reparto: null, attivo: true },
    ];
    await apri();
    await menu("Altro su «Uso del ponteggio»", "Assegna");
    fireEvent.click(await screen.findByRole("button", { name: "Assegna" }));
    expect(await screen.findByText(/Dario Verdi non è in elenco/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Operai · 2" }));
    fireEvent.change(screen.getByLabelText("Da finire entro (facoltativo)"), { target: { value: "2027-01-31" } });
    fireEvent.click(screen.getByRole("button", { name: "Assegna a 2 persone" }));
    await waitFor(() => expect(m.assegna).toHaveBeenCalledWith("az", "c1", ["u1", "u2"], "io", "2027-01-31"));
  });
  it("chi ha cessato e chi ha già il corso non sono da scegliere", async () => {
    m.staff = [persona("u1", "Anna"), persona("u2", "Bruno"), persona("u3", "Carla")];
    m.schede = [{ id: "s2", user_id: "u2", nome: "Bruno", cognome: "Rossi", mansione: null, reparto: null, attivo: false }];
    m.iscrizioni = [{ courseId: "c1", userId: "u1", name: "Anna Rossi", status: "assegnato", progressPercent: 0, dueAt: null, completedAt: null }];
    await apri();
    await menu("Altro su «Uso del ponteggio»", "Assegna");
    await screen.findByText("Anna Rossi");
    fireEvent.click(screen.getByRole("button", { name: "Assegna" }));
    await screen.findByRole("checkbox", { name: "Carla Rossi" });
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  });
  it("si toglie solo a chi non ha cominciato", async () => {
    const riga = (userId: string, name: string, progressPercent: number, status: string) => ({ courseId: "c1", userId, name, status, progressPercent, dueAt: null as string | null, completedAt: null as string | null });
    m.iscrizioni = [riga("u1", "Anna", 0, "assegnato"), riga("u2", "Bruno", 50, "in_corso"), riga("u3", "Carla", 100, "completato")];
    await apri();
    await menu("Altro su «Uso del ponteggio»", "Assegna");
    await screen.findByText("Bruno");
    expect(screen.getAllByRole("button", { name: /Togli il corso a/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Togli il corso a Anna" }));
    await waitFor(() => expect(m.togli).toHaveBeenCalledWith("az", "c1", "u1"));
  });
});

describe("Crea corsi · eliminare", () => {
  it("avverte se qualcuno ce l'ha, e lascia la via d'uscita di rimetterlo in bozza", async () => {
    m.corsi = [corso({ status: "pubblicato" })];
    m.iscrizioni = [{ courseId: "c1", userId: "u1", status: "completato", progressPercent: 100 }];
    await apri();
    await screen.findByText("Finito da 1 su 1");
    await menu("Altro su «Uso del ponteggio»", "Elimina");
    expect(await screen.findByText(/1 persona ha questo corso/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Rimetti in bozza" }));
    await waitFor(() => expect(m.salva).toHaveBeenCalled(), { timeout: 3000 });
    expect(ultimo().status).toBe("bozza");
    expect(m.elimina).not.toHaveBeenCalled();
  });
  it("elimina dopo la conferma e toglie la riga; se non riesce la riga resta", async () => {
    m.elimina.mockRejectedValueOnce(new Error("corso_non_eliminato"));
    await apri();
    await menu("Altro su «Uso del ponteggio»", "Elimina");
    fireEvent.click(await screen.findByRole("button", { name: "Elimina" }));
    await waitFor(() => expect(m.toast.error).toHaveBeenCalledWith("Corso non eliminato. Riprova."));
    fireEvent.click(screen.getByRole("button", { name: "Elimina" }));
    await waitFor(() => expect(m.toast.success).toHaveBeenCalledWith("Corso eliminato"));
    await waitFor(() => expect(screen.queryByText("Uso del ponteggio")).toBeNull());
  });
});
