/**
 * Map typed ZST/service errors to user-facing text. Stack traces and
 * internal details NEVER reach users.
 */

import { ZstError } from "../services/zst/types.js";
import { MSG } from "./messages.js";
import { logger } from "../logger.js";

export function userFacingError(err: unknown): string {
  if (err instanceof ZstError) {
    switch (err.code) {
      case "NOT_FOUND":
        return MSG.noResults;
      case "NOT_CONFIGURED":
        return MSG.notConfigured;
      case "CAPABILITY_UNAVAILABLE":
        return "⚠️ This information isn't provided by the movie service right now.";
      case "RATE_LIMITED":
      case "UNAVAILABLE":
        return MSG.unavailable;
      case "UNAUTHORIZED":
        logger.error("ZST credentials rejected");
        return MSG.unavailable;
      case "VALIDATION_FAILED":
        logger.error({ err: err.message }, "ZST response failed validation");
        return MSG.unavailable;
    }
  }
  logger.error({ err: err instanceof Error ? err.message : String(err) }, "Unexpected user-facing error");
  return MSG.unavailable;
}
