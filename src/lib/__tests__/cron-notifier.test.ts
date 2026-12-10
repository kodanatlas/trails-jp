import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const limit = vi.fn().mockResolvedValue({ data: [], error: null });
  const chain = { select: vi.fn(), eq: vi.fn(), gte: vi.fn(), limit, insert: vi.fn().mockResolvedValue({ error: null }) };
  chain.select.mockReturnValue(chain);
  chain.eq.mockReturnValue(chain);
  chain.gte.mockReturnValue(chain);
  return { chain, from: vi.fn(() => chain) };
});

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: { from: mocks.from } }));

import { notifyCronError, notifyCronWarning, shouldEmailWarning } from "../cron-notifier";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "test-key");
  vi.stubEnv("NOTIFICATION_TO_EMAIL", "owner@example.com");
  fetchMock.mockReset().mockResolvedValue(new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("本人宛メールの仕分け（2026-12-10）", () => {
  it.each([
    ["sync-lapcenter", "unmatched_lc_candidates:2554,2663"],
    ["sync-events", "high_empty_dates"],
    ["sync-entries", "events_read_failed"],
    ["sync-entries", "index_regression_blocked"],
    ["sync-entries", "high_scrape_shortfall"],
    ["oringen-ingest", "quality_blocked:too_few"],
  ])("warning %s / %s はメールを送らない", async (job, signature) => {
    await notifyCronWarning(job, signature, { any: 1 }, 10);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["watchdog_silent", "stale_entry_index", "watchdog_check_failed"])(
    "cron が止まった・見張れない warning（%s）はメールを送る（cron_log に残らず本人の操作が要りうる）",
    async (signature) => {
      await notifyCronWarning("sync-lapcenter", signature, { any: 1 }, 10);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe("https://api.resend.com/emails");
    },
  );

  it("error（ジョブの失敗）は従来どおりメールを送る", async () => {
    await notifyCronError("sync-lapcenter", { error: "boom" }, 10);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("shouldEmailWarning は先頭一致の別名（watchdog_silentX）を通さない", () => {
    expect(shouldEmailWarning("watchdog_silent")).toBe(true);
    expect(shouldEmailWarning("watchdog_silent:sync-events")).toBe(true);
    expect(shouldEmailWarning("watchdog_silently")).toBe(false);
  });
});
