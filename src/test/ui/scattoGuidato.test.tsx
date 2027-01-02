import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { ScattoGuidato } from "@/components/ddt/ScattoGuidato";
import { openScannerStream } from "@/lib/scanner/cameraStream";
import { trovaFoglio, intero } from "@/lib/scanner/foglio";
vi.mock("@/lib/scanner/cameraStream", async (original) => ({
  ...(await original<typeof import("@/lib/scanner/cameraStream")>()),
  openScannerStream: vi.fn(),
}));
vi.mock("@/lib/scanner/foglio", async (original) => ({
  ...(await original<typeof import("@/lib/scanner/foglio")>()),
  trovaFoglio: vi.fn(),
}));
const stop = vi.fn();
const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:prova");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.mocked(trovaFoglio).mockReturnValue(null);
  vi.stubGlobal(
    "navigator",
    Object.assign(Object.create(navigator), {
      mediaDevices: { getUserMedia: vi.fn() },
    }),
  );
  vi.mocked(openScannerStream).mockResolvedValue(stream);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
    getImageData: () => ({
      data: Uint8ClampedArray.from({ length: 360 * 270 * 4 }, (_, i) =>
        i % 8 >= 4 || i % 4 === 3 ? 255 : 0,
      ),
    }),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) =>
    cb(new Blob(["jpeg"], { type: "image/jpeg" })),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
it("aspetta cinque fotogrammi stabili e spegne la fotocamera dopo una sola foto", async () => {
  const salva = vi.fn();
  render(<ScattoGuidato disabled={false} acquisisci={salva} />);
  expect(openScannerStream).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.click(screen.getByText("Scatto guidato"));
  });
  const v = document.querySelector("video")!;
  Object.defineProperties(v, {
    videoWidth: { value: 1600 },
    videoHeight: { value: 1200 },
    readyState: { value: 3 },
    currentTime: { get: () => Date.now() / 1000 },
  });
  vi.mocked(trovaFoglio).mockReturnValue(intero).mockReturnValueOnce(null);
  act(() => vi.advanceTimersByTime(1200));
  expect(salva).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1500));
  expect(salva).not.toHaveBeenCalled();
  expect(stop).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("Usa foto"));
  expect(salva).toHaveBeenCalledOnce();
  expect(salva.mock.calls[0][0].type).toBe("image/jpeg");
  expect(stop).toHaveBeenCalled();
});
it("se l'utente chiude prima del permesso rilascia lo stream tardivo", async () => {
  let resolve!: (s: MediaStream) => void;
  vi.mocked(openScannerStream).mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const salva = vi.fn(),
    view = render(<ScattoGuidato disabled={false} acquisisci={salva} />);
  await act(async () => {
    fireEvent.click(screen.getByText("Scatto guidato"));
  });
  view.unmount();
  await act(async () => resolve(stream));
  expect(stop).toHaveBeenCalledOnce();
  expect(salva).not.toHaveBeenCalled();
});

async function apri() {
  const salva = vi.fn();
  render(<ScattoGuidato disabled={false} acquisisci={salva} />);
  await act(async () => {
    fireEvent.click(screen.getByText("Scatto guidato"));
  });
  return salva;
}
function fotogramma() {
  Object.defineProperties(document.querySelector("video")!, {
    videoWidth: { value: 1080 },
    videoHeight: { value: 1920 },
    readyState: { value: 3 },
    currentTime: { value: 1 },
  });
  act(() => vi.advanceTimersByTime(250));
}
it("scatta a mano anche senza bordi, rifà la foto e libera entrambe le sessioni", async () => {
  const salva = await apri();
  fotogramma();
  fireEvent.click(screen.getByText("Scatta ora"));
  expect(stop).toHaveBeenCalledOnce();
  await act(async () => {
    fireEvent.click(screen.getByText("Rifai"));
  });
  expect(salva).not.toHaveBeenCalled();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:prova");
  fotogramma();
  fireEvent.click(screen.getByText("Scatta ora"));
  fireEvent.click(screen.getByText("Usa foto"));
  expect(salva).toHaveBeenCalledOnce();
  expect(stop).toHaveBeenCalledTimes(2);
});
it("permesso negato e nuovo tentativo dopo il ritorno dalle impostazioni", async () => {
  vi.mocked(openScannerStream).mockRejectedValueOnce(
    new DOMException("negato", "NotAllowedError"),
  );
  await apri();
  expect(screen.getByText(/Accesso alla fotocamera negato/)).toBeTruthy();
  await act(async () => {
    fireEvent.click(screen.getByText("Riprova"));
  });
  fotogramma();
  act(() => {
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(stop).toHaveBeenCalledOnce();
  expect(screen.getByText("Riprova")).toBeTruthy();
  fireEvent.click(screen.getByText("Indietro"));
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("non conta lo stesso fotogramma cinque volte e recupera un video bloccato", async () => {
  const salva = await apri();
  vi.mocked(trovaFoglio).mockReturnValue(intero);
  fotogramma();
  act(() => vi.advanceTimersByTime(7000));
  expect(stop).toHaveBeenCalledOnce();
  expect(salva).not.toHaveBeenCalled();
  expect(screen.getByText("Riprova")).toBeTruthy();
});
it("recupera se il browser non termina mai la conversione in JPEG", async () => {
  vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementationOnce(
    () => {},
  );
  const salva = await apri();
  fotogramma();
  fireEvent.click(screen.getByText("Scatta ora"));
  act(() => vi.advanceTimersByTime(11000));
  expect(stop).toHaveBeenCalledOnce();
  expect(salva).not.toHaveBeenCalled();
  expect(screen.getByText("Riprova")).toBeTruthy();
});
it("chiude una fotocamera concessa dopo il timeout senza disturbare la nuova sessione", async () => {
  let risolvi!: (s: MediaStream) => void;
  vi.mocked(openScannerStream).mockReturnValueOnce(
    new Promise((r) => {
      risolvi = r;
    }),
  );
  await apri();
  act(() => vi.advanceTimersByTime(21000));
  await act(async () => {
    fireEvent.click(screen.getByText("Riprova"));
  });
  const fine = vi.fn();
  await act(async () =>
    risolvi({ getTracks: () => [{ stop: fine }] } as unknown as MediaStream),
  );
  expect(fine).toHaveBeenCalledOnce();
  expect(stop).not.toHaveBeenCalled();
  fotogramma();
  fireEvent.click(screen.getByText("Scatta ora"));
  expect(stop).toHaveBeenCalledOnce();
});
it("il termine del caricamento non riattiva da solo la fotocamera", async () => {
  const salva = vi.fn();
  const view = render(<ScattoGuidato disabled={false} acquisisci={salva} />);
  await act(async () => {
    fireEvent.click(screen.getByText("Scatto guidato"));
  });
  view.rerender(<ScattoGuidato disabled acquisisci={salva} />);
  expect(stop).toHaveBeenCalledOnce();
  view.rerender(<ScattoGuidato disabled={false} acquisisci={salva} />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(openScannerStream).toHaveBeenCalledOnce();
});
