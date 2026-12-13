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

it.each(["image/png", "audio/ogg"])("rilascia l'anteprima %s alla chiusura", async mime => {
  const { FilePreview } = await import("@/components/attivita/AudioNote");
  const release = vi.fn();
  const url = "blob:anteprima";
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = () => url;
    static revokeObjectURL = release;
  });
  try {
    api.download.mockResolvedValue({ data: new Blob(["test"]), error: null });
    const { container } = render(<FilePreview path="demo" mime={mime} />);
    fireEvent.click(screen.getByText("Anteprima"));
    const close = await screen.findByText("Chiudi");
    expect(container.querySelector(mime.startsWith("image") ? "img" : "audio")?.getAttribute("src")).toBe(url);
    fireEvent.click(close);
    expect(release).toHaveBeenCalledWith(url);
  } finally {
    vi.unstubAllGlobals();
  }
});
