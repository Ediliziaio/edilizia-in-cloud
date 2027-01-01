import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import RegistaTour from "@/components/planimetrie/RegistaTour";
import { pianteDaPlanimetria } from "@/lib/planimetrie/tred";
import casa from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello";
const foto = vi.hoisted(() => vi.fn());
const video = vi.hoisted(() => vi.fn());
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u" }, effectiveCompany: { id: "demo" } }),
}));
vi.mock("@/components/planimetrie/tred/montaggioTour", () => ({
  montaTour: async () => new Blob(["montaggio"]),
}));
vi.mock("@/components/planimetrie/regiaAutomatica", () => ({
  scegliVista: () => ({telecamera:{posizione:[1,1.5,1],guarda:[1,1.5,1],fov:64}}),
  RenderRespinto: class extends Error {},
  inquadra: async (s: unknown) => ({
    s,
    mossa: "carrello",
    vista: { png: new Blob(["vista"]), metadati: { aperture_visibili: [] as never[] } },
  }),
  tariffa: async () => ({ crediti: 0, prova: true }),
  fotografa: foto,
  leggiFoto: async () => ({ foto: new Blob(["render"]), ai: true, mossa: "destra" }),
  anima: video,
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});
it("collauda consenso e ripresa dopo interruzione per tre ambienti", async () => {
  const documento = casa as unknown as Planimetria,
    pianta = pianteDaPlanimetria(documento).fatto;
  const scene = pianta.locali.slice(0, 3).map((l) => ({
    id: l.id,
    locale: l.id,
    piano: "pt",
    pianta,
    nome: l.nome ?? "Demo",
    movimento: "zoom" as const,
  }));
  const apri = () =>
    render(
      <RegistaTour
        scene={scene}
        piano={{ pianta: "a", versione: 7, ambito: "fatto" }}
        documento={documento}
      />,
    );
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL() {
        return "blob:file";
      }
      static revokeObjectURL() {}
    },
  );
  foto.mockImplementation(async (c, r, s, save) => {
    save(r.s.id);
    return r.s.id;
  });
  video.mockImplementation(async (c, r, t, v, s, save) => {
    if (!r.inviata) save();
    return new Blob(["mp4"]);
  });
  apri();
  fireEvent.click(screen.getByText("Prepara inquadrature gratis"));
  expect(await screen.findByText("Genera render automatici")).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Autorizzo/));
  fireEvent.click(screen.getByText("Genera render automatici"));
  await waitFor(() => expect(foto).toHaveBeenCalledTimes(3));
  expect(await screen.findByText("Anima e monta il tour")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /Monta senza crediti · 0 clip e 3 foto fisse/ }));
  await screen.findByText(/Scarica Tour/);
  expect(video).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Completa in 3D senza crediti" }));
  await screen.findByText(/Scarica Tour/);
  expect(video).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText(/Confermo geometria/));
  fireEvent.click(screen.getByText("Anima e monta il tour"));
  await screen.findByText(/Scarica Tour/);
  expect(video).toHaveBeenCalledTimes(3);
  cleanup();
  apri();
  fireEvent.click(screen.getByText("Prepara inquadrature gratis"));
  fireEvent.click(await screen.findByText("Recupera render"));
  fireEvent.click(await screen.findByText("Recupera clip e monta"));
  await screen.findByText(/Scarica Tour/);
  expect(foto).toHaveBeenCalledTimes(3);
  expect(video.mock.calls.slice(3).every((c) => c[1].inviata === true)).toBe(true);
});
