/**
 * Il calendario social usato come lo usa una persona (24/09/2026).
 *
 * - La settimana mostra anche i post delle 7:00 e delle 21:30 (prima: 8-20).
 * - Un post mai uscito è «In ritardo», uno uscito a metà «Uscito in parte».
 * - Le bozze stanno nel loro elenco, non su «domani».
 * - Approva solo chi può approvare, e solo verso le pagine pronte.
 * - Dal post aperto si elimina (con conferma); da un giorno si crea un post
 *   con la data già scelta.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";

import { leggiStatoPubblicazione } from "@/lib/social/statoPubblicazione";

const scenario = {
  posts: [] as unknown[],
  esterni: [] as unknown[],
  puoApprovare: false,
  addPost: vi.fn(),
  updatePost: vi.fn(),
  deletePost: vi.fn(),
};

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({}),
    rpc: () => Promise.resolve({ data: null, error: null }),
    functions: { invoke: () => Promise.resolve({ data: { result: {} }, error: null }) },
    storage: { from: () => ({}) },
  },
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuthCompany: () => ({ company: null as unknown, effectiveCompany: { id: "azienda-1", name: "BeMade S.r.l.", sector: "serramenti" } }),
  useAuthUser: () => ({ user: { id: "u1" }, role: "company_admin", isLoading: false }),
}));
vi.mock("@/hooks/useAdsAi", () => ({
  useAdsAi: () => ({ generateCopy: vi.fn(), generateImage: vi.fn(), isGeneratingCopy: false, isGeneratingImage: false }),
}));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({
  useCompanyStaffUsers: () => ({ data: [{ id: "u-staff", first_name: "Venusia", last_name: "Rossi" }] }),
}));
vi.mock("@/hooks/useCalendarioSocial", () => ({
  usePuoApprovareSocial: () => ({ data: scenario.puoApprovare }),
  usePostFacebookEsterni: () => ({ data: { posts: scenario.esterni, errori: [] as string[] } }),
  usePostInstagramReali: () => ({ data: [] as unknown[], isLoading: false, isError: false }),
}));
vi.mock("@/hooks/useSocialManagerData", () => ({
  useSocialManagerData: () => ({
    connectedAccounts: [] as unknown[],
    posts: scenario.posts,
    mediaItems: [] as unknown[],
    addPost: scenario.addPost,
    updatePost: scenario.updatePost,
    deletePost: scenario.deletePost,
    addMedia: vi.fn(),
    isLoading: false,
    error: null as Error | null,
    riprova: vi.fn(),
  }),
}));
vi.mock("@/hooks/useStatoPubblicazioneSocial", () => ({
  useStatoPubblicazioneSocial: () => ({
    stato: leggiStatoPubblicazione({
      modalita_post: "revisione",
      integrazione: { id: "i-1", stato: "connected", scade_il: null as string | null, scaduta: false, permessi_noti: true },
      pagine: [
        { id: "a", nome: "Bemade.", motivo: "ok", page_id: "107", piattaforma: "facebook", puo_pubblicare: true },
        { id: "b", nome: "bemade.salotti", motivo: "in_approvazione_meta", page_id: "107", piattaforma: "instagram", puo_pubblicare: false },
      ],
    }),
    isLoading: false,
    error: null as Error | null,
    riprova: vi.fn(),
    staVerificando: false,
    verificaNonRiuscita: false,
  }),
}));

import SocialManagerBeta from "@/pages/azienda/marketing/SocialManagerBeta";

// Giovedì 24 settembre 2026, 17:44, ora locale di chi guarda.
const ADESSO = new Date(2026, 8, 24, 17, 44);
const il = (giorno: number, ora: number, minuti = 0) => new Date(2026, 8, giorno, ora, minuti).toISOString();

const post = (id: string, extra: Record<string, unknown>) => ({
  id,
  platforms: ["facebook"],
  contentType: "post",
  text: `Post ${id}`,
  hashtags: [] as string[],
  scheduled_at: il(29, 9),
  status: "scheduled",
  created_at: "2026-09-20T08:00:00Z",
  ...extra,
});

function monta() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/azienda/marketing/social?tab=calendario"]}>
        <SocialManagerBeta />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Calendario social", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(ADESSO);
    scenario.posts = [];
    scenario.esterni = [];
    scenario.puoApprovare = false;
    scenario.updatePost = vi.fn().mockResolvedValue(null);
    scenario.deletePost = vi.fn().mockResolvedValue(undefined);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("conta solo le righe CSV salvate e indica la riga da recuperare", async () => {
    scenario.addPost.mockResolvedValueOnce({ id: "salvato" }).mockRejectedValueOnce(new Error("offline"));
    monta();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Altre azioni" }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByText("Importa da CSV"));
    fireEvent.click(screen.getByText("Carica esempio"));
    fireEvent.click(screen.getByText("Anteprima →"));
    fireEvent.click(screen.getByText("✓ Importa 2 post"));
    expect(await screen.findByText("Post programmato")).toBeTruthy();
    expect(screen.getByText(/1 riga non importata.*R3/)).toBeTruthy();
    expect(scenario.addPost).toHaveBeenCalledWith(expect.objectContaining({ targetPageIds: { facebook: "107" } }));
  });

  it("la settimana mostra anche i post delle 7:00 e delle 21:30", () => {
    scenario.posts = [
      post("alba", { scheduled_at: il(25, 7), text: "Buongiorno dal cantiere" }),
      post("sera", { scheduled_at: il(25, 21, 30), text: "Serata porte aperte" }),
    ];
    monta();
    fireEvent.click(screen.getByRole("button", { name: "Settimana" }));
    // Le righe delle 7 e delle 21 ci sono (la prima «07:00» è l'etichetta della riga).
    expect(screen.getAllByText("07:00").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("21:00")).toBeInTheDocument();
    expect(screen.getAllByTitle(/07:00 · Programmato · Buongiorno dal cantiere/).length).toBeGreaterThan(0);
    expect(screen.getAllByTitle(/21:30 · Programmato · Serata porte aperte/).length).toBeGreaterThan(0);
  });

  it("dice la verità: in ritardo, uscito in parte, e le bozze nel loro elenco", () => {
    scenario.posts = [
      post("ritardo", { scheduled_at: il(23, 10), text: "Doveva uscire ieri" }),
      post("parziale", {
        status: "published",
        scheduled_at: il(16, 9),
        platforms: ["facebook", "instagram"],
        text: "Offerta di settembre",
        publishResult: { facebook: { ok: true, id: "107_1" }, instagram: { ok: false, error: "JPEG non valido" } },
      }),
      post("bozza", { status: "draft", scheduled_at: "", text: "Idea per ottobre", reviewNote: "Metti la foto" }),
    ];
    monta();
    // In cima, col motivo in parole semplici e il pulsante che lo sistema.
    const daFare = screen.getByRole("region", { name: "Da fare adesso" });
    expect(within(daFare).getByText("«Doveva uscire ieri» non è uscito")).toBeInTheDocument();
    expect(within(daFare).getByText(/L'orario è passato e il post non è partito/)).toBeInTheDocument();
    expect(within(daFare).getByText("«Offerta di settembre» non è uscito su Instagram")).toBeInTheDocument();
    expect(screen.queryByText(/JPEG non valido/)).toBeNull();
    expect(screen.getByRole("button", { name: "Non usciti 2" })).toBeInTheDocument();
    const bozze = screen.getByText("Bozze", { selector: "p", exact: false }).parentElement as HTMLElement;
    expect(within(bozze).getByText("Idea per ottobre")).toBeInTheDocument();
    expect(within(bozze).getByText("Rimandato: Metti la foto")).toBeInTheDocument();
    // La bozza non sta nella griglia del mese.
    expect(screen.queryAllByTitle(/Idea per ottobre/)).toHaveLength(0);
  });

  it("chi non approva non vede «Approva»", () => {
    scenario.posts = [post("attesa", { status: "review", scheduled_at: il(26, 11), createdBy: "u-staff" })];
    monta();
    expect(screen.getByText(/aspetta l'approvazione del titolare o di un amministratore/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Approva/ })).toBeNull();
  });

  it("chi approva: «Approva» manda il post solo dove può uscire", async () => {
    scenario.puoApprovare = true;
    scenario.posts = [post("attesa", { status: "review", scheduled_at: il(26, 11), platforms: ["facebook", "instagram"], createdBy: "u-staff" })];
    monta();
    expect(screen.getByRole("button", { name: "Da approvare 1" })).toBeInTheDocument();
    expect(screen.getByText(/Scritto da Venusia Rossi/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Approva: / }));
    await waitFor(() => expect(scenario.updatePost).toHaveBeenCalledTimes(1));
    expect(scenario.updatePost).toHaveBeenCalledWith("attesa", {
      status: "scheduled",
      platforms: ["facebook"],
      targetPageIds: { facebook: "107" },
      reviewNote: undefined,
    });
  });

  it("dal post aperto si elimina, dopo la conferma", async () => {
    scenario.posts = [post("prossimo", { scheduled_at: il(29, 9), text: "Nuovo showroom a Lissone" })];
    monta();
    const prossimi = screen.getByText("Prossimi 14 giorni").parentElement as HTMLElement;
    fireEvent.click(within(prossimi).getByText("Nuovo showroom a Lissone"));
    const finestra = await screen.findByRole("dialog");
    fireEvent.click(within(finestra).getByRole("button", { name: "Elimina" }));
    expect(scenario.deletePost).not.toHaveBeenCalled();
    fireEvent.click(within(finestra).getByRole("button", { name: "Sì, elimina" }));
    await waitFor(() => expect(scenario.deletePost).toHaveBeenCalledWith("prossimo"));
  });

  it("il «+» di un giorno apre «Crea post» su «Programma», con quel giorno", async () => {
    monta();
    fireEvent.click(screen.getByRole("button", { name: "Nuovo post il 26 Settembre" }));
    expect(await screen.findByDisplayValue("2026-09-26")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Programma/, pressed: true })).toBeInTheDocument();
  });

  it("i post fatti direttamente su Facebook si vedono, tratteggiati e separati", () => {
    scenario.posts = [post("mio", { scheduled_at: il(29, 9) })];
    scenario.esterni = [{ id: "107_9", pageId: "107", pagina: "Bemade.", testo: "Foto dal cantiere di Monza", quando: il(22, 18), link: "https://facebook.com/107_9", immagine: null }];
    monta();
    expect(screen.getByRole("button", { name: /Fatti su Facebook/ })).toBeInTheDocument();
    expect(screen.getAllByTitle(/Su Facebook, fuori dall'app · Foto dal cantiere di Monza/).length).toBeGreaterThan(0);
  });

  const trascina = (titolo: RegExp, giorno: string) => {
    const dataTransfer = { effectAllowed: "", setData: vi.fn() };
    fireEvent.dragStart(screen.getAllByTitle(titolo)[0], { dataTransfer });
    const casella = screen.getByRole("button", { name: new RegExp(`^${giorno}:`) });
    fireEvent.dragOver(casella, { dataTransfer });
    fireEvent.drop(casella, { dataTransfer });
  };

  it("trascinato su un altro giorno tiene l'ora, e «Annulla» lo rimette dov'era", async () => {
    const successo = vi.spyOn(toast, "success");
    scenario.posts = [post("mosso", { scheduled_at: il(29, 9, 30), text: "Tetto finito" })];
    monta();
    trascina(/09:30 · Programmato · Tetto finito/, "27 Settembre");
    await waitFor(() => expect(scenario.updatePost).toHaveBeenCalledWith("mosso", { scheduled_at: il(27, 9, 30) }));
    await waitFor(() => expect(successo).toHaveBeenCalledWith("Spostato", expect.anything()));
    const opzioni = successo.mock.calls.at(-1)?.[1] as { action: { label: string; onClick: () => void } };
    expect(opzioni.action.label).toBe("Annulla");
    opzioni.action.onClick();
    await waitFor(() => expect(scenario.updatePost).toHaveBeenLastCalledWith("mosso", { scheduled_at: il(29, 9, 30) }));
    successo.mockRestore();
  });

  it("su un giorno passato non si sposta: uscirebbe subito", () => {
    scenario.posts = [post("fermo", { scheduled_at: il(29, 9) })];
    monta();
    trascina(/09:00 · Programmato · Post fermo/, "22 Settembre");
    expect(scenario.updatePost).not.toHaveBeenCalled();
  });

  it("«Pubblica adesso» chiede conferma prima di uscire", async () => {
    scenario.posts = [post("subito", { scheduled_at: il(29, 9), text: "Da non far uscire per sbaglio" })];
    monta();
    fireEvent.click(screen.getAllByTitle(/Da non far uscire per sbaglio/)[0]);
    const finestra = await screen.findByRole("dialog");
    fireEvent.click(within(finestra).getByRole("button", { name: "Pubblica adesso" }));
    expect(within(finestra).getByText(/Esce subito su Facebook e lo vedono tutti/)).toBeInTheDocument();
    expect(scenario.updatePost).not.toHaveBeenCalled();
  });
});
