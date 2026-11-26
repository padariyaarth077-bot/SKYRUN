import { afterEach, expect, it, vi } from "vitest";
import { logSubmissionFailure } from "@/lib/submission-diagnostics.server";

afterEach(() => vi.restoreAllMocks());

it("logs a support code and safe database classification without customer payload details", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  logSubmissionFailure("ride_enquiry", "8d78657a-ff8c-4bb1-92a3-82c9e3d4c56b", {
    code: "23505",
    message: "duplicate for ava@example.com at 224-619-2024",
  });

  expect(log).toHaveBeenCalledWith("Skyrun public ride request failed", {
    operation: "ride_enquiry",
    supportCode: "8D78657A",
    databaseCode: "23505",
    category: "database_conflict",
  });
  expect(JSON.stringify(log.mock.calls)).not.toContain("ava@example.com");
  expect(JSON.stringify(log.mock.calls)).not.toContain("224-619-2024");
});
