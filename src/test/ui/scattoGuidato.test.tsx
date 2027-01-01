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
  });
  vi.mocked(trovaFoglio).mockReturnValue(intero).mockReturnValueOnce(null);
  act(() => vi.advanceTimersByTime(1200));
  expect(salva).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1500));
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
  fireEvent.click(screen.getByText("Scatto guidato"));
  view.unmount();
  await act(async () => resolve(stream));
  expect(stop).toHaveBeenCalledOnce();
  expect(salva).not.toHaveBeenCalled();
});
