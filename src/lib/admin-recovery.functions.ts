import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const requestAdminPasswordReset = createServerFn({ method: "POST" })
  .validator(z.string().trim().toLowerCase().email().max(254))
  .handler(async ({ data: email }) => {
    const { requestStaffRecovery } = await import("./admin-recovery.server");
    await requestStaffRecovery(email);
  });
