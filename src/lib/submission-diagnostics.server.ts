const databaseFailureCategories: Record<string, string> = {
  "23505": "database_conflict",
  "23503": "database_relationship_rejected",
  "23514": "database_constraint_rejected",
  "42501": "database_permission_rejected",
  PGRST202: "database_function_unavailable",
  "57014": "database_timeout",
};

export function logSubmissionFailure(
  operation: "ride_enquiry" | "regular_ride",
  submissionKey: string,
  error: unknown,
) {
  const code =
    typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
      ? error.code
      : "UNKNOWN";
  console.error("Skyrun public ride request failed", {
    operation,
    supportCode: submissionKey.slice(0, 8).toUpperCase(),
    databaseCode: /^[A-Z0-9]{5,8}$/.test(code) ? code : "UNKNOWN",
    category: databaseFailureCategories[code] ?? "request_unavailable",
  });
}
