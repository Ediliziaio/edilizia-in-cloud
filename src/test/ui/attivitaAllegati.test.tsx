import { it, expect, vi, afterEach } from "vitest";
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TaskAllegati } from "@/components/attivita/TaskAllegati";
const api = vi.hoisted(() => ({
  upload: vi.fn(),
  insert: vi.fn(),
  download: vi.fn(),
  list: [] as { id: string; file_name: string; storage_path: string }[],
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u" } }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ solaLettura: false }),
}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string) => s,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => api },
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      order: async () => ({ data: [...api.list] }),
      insert: api.insert,
    }),
  },
}));
function mount(readOnly = false) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <TaskAllegati taskId="task" companyId="company" readOnly={readOnly} />
    </QueryClientProvider>,
  );
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  api.list.length = 0;
  vi.clearAllMocks();
});
it("allega il verbale trascinato e lo riscarica nel contesto della stessa attività", async () => {
  const file = new File(["Via Roma 18"], "verbale.txt", { type: "text/plain" });
  api.upload.mockResolvedValue({ error: null });
  api.insert.mockImplementation(async (row) => {
    api.list.push({ ...row, id: "file" });
    return { error: null };
  });
  api.download.mockResolvedValue({ data: file, error: null });
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  const blob = vi.fn(() => "blob:test");
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = blob;
      static revokeObjectURL = vi.fn();
    },
  );
  mount();
  await screen.findByText("Nessun file", { exact: false });
  fireEvent.drop(screen.getByRole("button", { name: /Trascina qui/ }), {
    dataTransfer: { files: [file] },
  });
  const btn = await screen.findByRole("button", { name: "verbale.txt" });
  const path = api.list[0].storage_path;
  expect(path).toMatch(/^company\/task\/[0-9]+-verbale.txt$/);
  expect(api.insert).toHaveBeenCalledWith(
    expect.objectContaining({
      company_id: "company",
      task_id: "task",
      uploaded_by: "u",
    }),
  );
  fireEvent.click(btn);
  await waitFor(() => expect(click).toHaveBeenCalledOnce());
  expect(api.download).toHaveBeenCalledWith(path);
  expect(blob).toHaveBeenCalledWith(file);
});
it("in sola lettura impedisce di caricare anche tramite input", async () => {
  mount(true);
  expect(screen.queryByRole("button", { name: /Trascina qui/ })).toBeNull();
  fireEvent.change(screen.getByLabelText("Carica allegati"), {
    target: { files: [new File(["test"], "nota.txt")] },
  });
  expect(api.upload).not.toHaveBeenCalled();
});
it("incrocia testo e tipo senza caricare o scaricare allegati", async () => {
  api.list.push(
    ...["Foto.jpg", "Misure.pdf", "Vocale.ogg"].map((file_name, i) => ({
      id: String(i),
      file_name,
      storage_path: file_name,
      mime_type: ["image/jpeg", "application/pdf", "audio/ogg"][i],
    })),
  );
  mount(true);
  fireEvent.click(await screen.findByRole("button", { name: /Documenti/ }));
  expect(screen.queryByText("Foto.jpg")).toBeNull();
  expect(screen.getByText("Misure.pdf")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Cerca · Allegati"), {
    target: { value: "Vocale" },
  });
  expect(screen.getByText("Nessun risultato")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Audio 1/ }));
  expect(screen.getByText("Vocale.ogg")).toBeTruthy();
  expect(api.download).not.toHaveBeenCalled();
  expect(api.upload).not.toHaveBeenCalled();
});
