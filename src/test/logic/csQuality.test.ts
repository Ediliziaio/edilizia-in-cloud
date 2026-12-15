import { expect, it } from "vitest";
import { assessment, progressForCompany } from "@/lib/customer-os/csQuality";
import { meetingUrl } from "@/lib/supportMeeting";

const now = Date.parse("2026-12-15T10:00:00Z");
const base = { is_at_risk: true, health_score_latest: 38, health_label_latest: "at_risk", health_snapshot_date: "2026-12-15",
  login_count_30d: 0, features_used_30d_count: 0, stripe_subscription_status: null as string | null, angry_msgs_30d: 0 };
it("sospende punteggi non documentati conservando segnali diretti", () => {
  expect(assessment(base, now).score).toBeNull();
  expect(assessment(base, now).reason).toBeNull();
  expect(assessment({ ...base, stripe_subscription_status: "past_due" }, now).reason).toBeTruthy();
  expect(assessment({ ...base, login_count_30d: 4 }, now).score).toBe(38);
  expect(assessment({ ...base, login_count_30d: 4 }, now + 4 * 86400000).score).toBeNull();
});
it("separa requisiti, stallo e chiusura", () => {
  const done = [{ step_id: "a", completed_at: "2026-12-01" }];
  expect(progressForCompany(["a"], done, null, "in_progress", now).ready).toBe(true);
  expect(progressForCompany([], done, null, "in_progress", now).ready).toBe(false);
  expect(progressForCompany(["a","b"], done, null, "in_progress", now).stalled).toBe(true);
  expect(progressForCompany(["a","b"], done, null, "completed", now).stalled).toBe(false);
});
it.each(["https://meet.google.com/abc-defg-hij","https://us02web.zoom.us/j/123456789","https://teams.microsoft.com/l/meetup-join/19%3ameeting"])("riconosce %s", url => expect(meetingUrl(url)).toBe(url));
it.each(["http://meet.google.com/abc-defg-hij","https://meet.google.com.example.org/abc-defg-hij","javascript:alert(1)","https://zoom.us@evil.example/j/123"])("ignora %s", url => expect(meetingUrl(url)).toBeNull());
