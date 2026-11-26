import { beforeEach, expect, it, vi } from "vitest";
const { from, rpc, range, single, update } = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  range: vi.fn(),
  single: vi.fn(),
  update: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from, rpc } }));
import {
  fetchLeads,
  readAll,
  setLeadStatus,
  matchesLeadStatus,
  leadSourceLabel,
} from "@/lib/admin-data";
beforeEach(() => {
  vi.resetAllMocks();
  const chain = {
    select: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    range,
    single,
    update,
  };
  update.mockReturnValue(chain);
  from.mockReturnValue(chain);
  single
    .mockResolvedValueOnce({ data: { status: "NEW" }, error: null })
    .mockResolvedValue({ data: { id: "lead" }, error: null });
  rpc.mockResolvedValue({ data: "activity", error: null });
});
it("rejects failed reads with safe error", async () => {
  range.mockResolvedValue({ data: null, error: { message: "private" } });
  await expect(fetchLeads()).rejects.toThrow("Could not load leads. Please retry.");
});
it("returns a successful empty list", async () => {
  range.mockResolvedValue({ data: [], error: null });
  await expect(fetchLeads()).resolves.toEqual([]);
});
it("reads successive ranges beyond the API row limit", async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce({ data: Array.from({ length: 500 }, (_, id) => ({ id })), error: null })
    .mockResolvedValueOnce({ data: [{ id: 500 }], error: null });
  const rows = await readAll(read);
  expect(rows).toHaveLength(501);
  expect(read).toHaveBeenNthCalledWith(1, 0, 499);
  expect(read).toHaveBeenNthCalledWith(2, 500, 999);
});
it("does not return partial records after a later page fails", async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce({ data: Array(500).fill({ id: 1 }), error: null })
    .mockResolvedValueOnce({ data: null, error: { message: "private" } });
  await expect(readAll(read)).rejects.toThrow("Could not load records");
});
it("treats NEW and REVIEWING as Needs Review only", () => {
  expect(matchesLeadStatus("NEW", "NEEDS_REVIEW")).toBe(true);
  expect(matchesLeadStatus("REVIEWING", "NEEDS_REVIEW")).toBe(true);
  expect(matchesLeadStatus("GENUINE", "NEEDS_REVIEW")).toBe(false);
});

it("labels ride enquiries as Website while preserving the database source value", () => {
  expect(leadSourceLabel("RIDE_ENQUIRY")).toBe("Website");
  expect(leadSourceLabel("CONTACT_FORM")).toBe("CONTACT_FORM");
});
it("uses one atomic RPC and never trusts the caller-supplied actor", async () => {
  await setLeadStatus("lead", "SPAM", "forged-actor", "Duplicate");
  expect(rpc).toHaveBeenCalledWith("phase9_lead_status", {
    _id: "lead",
    _status: "SPAM",
    _expected: "NEW",
    _reason: "Duplicate",
  });
  expect(update).not.toHaveBeenCalled();
});
it("fails safely when the atomic mutation is denied", async () => {
  rpc.mockResolvedValue({ error: { message: "private" } });
  await expect(setLeadStatus("lead", "GENUINE", "staff")).rejects.toThrow(
    "Could not save the lead status",
  );
  expect(update).not.toHaveBeenCalled();
});
it("rejects unsupported statuses before querying", async () => {
  await expect(setLeadStatus("lead", "FAKE" as never, "staff")).rejects.toThrow("Unsupported");
  expect(from).not.toHaveBeenCalled();
});
it("sends an expected current status so the server can reject stale requests", async () => {
  single.mockReset().mockResolvedValue({ data: { status: "GENUINE" }, error: null });
  await setLeadStatus("lead", "GENUINE", "staff");
  expect(rpc).toHaveBeenCalledWith(
    "phase9_lead_status",
    expect.objectContaining({ _expected: "GENUINE" }),
  );
});
it("sanitizes transport failures before a mutation", async () => {
  single.mockReset().mockRejectedValue(new Error("private credentials"));
  await expect(setLeadStatus("lead", "GENUINE", "staff")).rejects.toThrow(
    "Could not save the lead status",
  );
  expect(rpc).not.toHaveBeenCalled();
});
