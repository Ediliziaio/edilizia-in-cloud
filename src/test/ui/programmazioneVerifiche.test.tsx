import {
  render,
  cleanup,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { it, expect, vi, afterEach } from "vitest";
import { ControlloPubblicazione } from "@/components/programmazione/ControlloPubblicazione";
import Modalita from "@/components/programmazione/Modalita";
import BloccoNote from "@/components/programmazione/BloccoNote";
const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  invoke: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("@/hooks/useModalitaProgrammazione", () => ({
  useModalita: () => ({
    company: "a",
    read: {
      data: {
        attiva: true,
        admin: true,
        disponibile: true,
        origine: "automatica",
        vista: "lavagna",
        versione: 1,
      },
    },
    save: { mutate: mocks.save, isPending: false },
  }),
  operativa: mocks.rpc,
}));
vi.mock("@/hooks/useProgrammazioneGiornata", () => ({
  useCercaCommesse: () => ({}),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: mocks.invoke } },
}));
vi.mock("@/components/programmazione/AudioNota", () => ({
  default: ():null => null,
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  sessionStorage.clear();
});
const g:import("@/lib/programmazione/giornata").Giornata = { giorno: "2026-12-14", interventi: [] };
it("sceglie il profilo ibrido e nasconde solo la cronologia", () => {
  render(<Modalita />);
  fireEvent.click(screen.getByRole("button", { name: /Ibrida/ }));
  fireEvent.click(screen.getByLabelText(/Cronologia e copia/));
  fireEvent.click(screen.getByText("Salva per l’azienda"));
  expect(mocks.save).toHaveBeenCalledWith(
    expect.objectContaining({
      vista: "ibrida",
      origine: "ibrida",
      nascosti: ["storico"],
    }),
  );
});
it.each([
  ["obsoleta", 2, false],
  ["blocco", 1, true],
  ["valida", 1, false],
] as const)(
  "anteprima %s prima di pubblicare",
  async (tipo, versione, blocco) => {
    const conferma = vi.fn();
    const verifica = vi
      .fn()
      .mockResolvedValue({
        versioni: { [g.giorno]: versione },
        problemi: blocco
          ? [{ giorno: g.giorno, tipo: "assenza", bloccante: true }]
          : [],
      });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ControlloPubblicazione
          scope="a"
          g={g}
          versione={1}
          controlli={[]}
          verifica={verifica}
          pronta
          apri={vi.fn()}
          chiudi={vi.fn()}
          conferma={conferma}
        />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.queryByText(/Attendo salvataggio/)).toBeNull(),
    );
    expect(conferma).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Pubblica" }));
    expect(conferma).toHaveBeenCalledTimes(tipo === "valida" ? 1 : 0);
  },
);
it.each([
  ["2020-01-10", /La giornata è passata: la pubblicazione aggiorna Campo senza avvisare nessuno/],
  ["2099-01-10", /La pubblicazione aggiorna Campo e avvisa chi è interessato dalle variazioni/],
])("prima di pubblicare il %s dice se qualcuno viene avvisato", async (giorno, testo) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ControlloPubblicazione
        scope="a"
        g={{ giorno, interventi: [] }}
        versione={1}
        controlli={[]}
        verifica={vi.fn().mockResolvedValue({ versioni: { [giorno]: 1 }, problemi: [] })}
        pronta
        apri={vi.fn()}
        chiudi={vi.fn()}
        conferma={vi.fn()}
      />
    </QueryClientProvider>,
  );
  expect(await screen.findByText(testo)).toBeTruthy();
});
it("il secondo uso dello stesso estratto non richiede un altro addebito", async () => {
  mocks.rpc.mockResolvedValue({ testo: "Domani porta teli", versione: 1 });
  mocks.invoke.mockResolvedValue({ data: { istruzioni: ["porta teli"] } });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BloccoNote
        company="a"
        utente="u"
        giornata={g}
        modificabile
        abilitata
        ai
        persone={[]}
        mezzi={[]}
        squadre={[]}
        commesse={[]}
        cambia={vi.fn()}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("Analizza programmazione"));
  fireEvent.click(screen.getByText(/Invia solo questo/));
  await screen.findByDisplayValue("porta teli");
  fireEvent.click(screen.getByText("Analizza programmazione"));
  fireEvent.click(await screen.findByText(/Riusa istruzioni/));
  await screen.findByDisplayValue("porta teli");
  expect(mocks.invoke).toHaveBeenCalledTimes(1);
});

it("non salva la programmazione invariata o riportata ai valori iniziali", () => {
  render(<Modalita />);
  const salva = screen.getByRole("button", { name: /Salva per l’azienda/ });
  const personalizza = screen.getByLabelText(/Personalizza per questa azienda/);
  expect(salva).toBeDisabled();
  fireEvent.click(personalizza);
  expect(salva).toBeEnabled();
  fireEvent.click(personalizza);
  expect(salva).toBeDisabled();
  fireEvent.click(salva);
  expect(mocks.save).not.toHaveBeenCalled();
});
