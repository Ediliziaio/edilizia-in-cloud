import { expect, it, vi } from "vitest";
import {
  preview,
  syncHistory,
} from "../../../supabase/functions/google-calendar-auth/checks";
const id = "00000000-0000-0000-0000-000000000001";
const now = new Date("2026-12-14T23:30:00Z");
it("separa utenti e aziende ed esclude il testo degli errori", () => {
  expect(syncHistory(
    [{
      started_at: "now",
      results: [{ companyId: "x", userId: "u", status: "ok" }, {
        companyId: "c",
        userId: "x",
        status: "ok",
      }, { companyId: "c", userId: "u", status: "error", error: "private" }],
    }],
    "c",
    "u",
  )).toEqual([{ at: "now", status: "error" }]);
});
it("controlla data a Roma, azienda e stato prima della sola lettura degli slot", async () => {
  const q = {
    from: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null }),
    rpc: vi.fn(),
  };
  const read = (day: string) => preview(q as never, "company", id, day, now);
  for (const bad of ["2026-12-14", "2026-12-32", "2027-04-01", "bad"]) {
    expect(await read(bad)).toBeNull();
  }
  expect(q.from).not.toHaveBeenCalled();
  expect(await read("2026-12-15")).toBeNull();
  expect(q.eq).toHaveBeenCalledWith("company_id", "company");
  expect(q.eq).toHaveBeenCalledWith("is_active", true);
  expect(q.rpc).not.toHaveBeenCalled();
  q.maybeSingle.mockResolvedValue({ data: { id } });
  q.rpc.mockResolvedValueOnce({ data: ["09:30", "08:00", "09:30"] })
    .mockResolvedValueOnce({ error: true }).mockResolvedValueOnce({
      data: ["25:40"],
    });
  expect(await read("2026-12-15")).toEqual({ slots: ["08:00", "09:30"] });
  expect(q.rpc).toHaveBeenCalledWith("calendar_booking_slots", {
    p_calendar: id,
    p_date: "2026-12-15",
    p_exclude: null,
  });
  expect(await read("2026-12-15")).toBeNull();
  expect(await read("2026-12-15")).toBeNull();
});
