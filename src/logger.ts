import { pino } from "pino";
import { env } from "./config/env.js";

/**
 * Structured JSON logger (Pino).
 * Redacts all sensitive values — secrets must never reach the logs.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      "token",
      "authorization",
      "*.token",
      "*.authorization",
      "apiKey",
      "*.apiKey",
      "x-api-key",
      "secret",
      "*.secret",
      "password",
      "*.password",
      "accessKeyId",
      "secretAccessKey",
    ],
    censor: "[REDACTED]",
  },
  base: {
    service: env.NODE_ENV === "test" ? "moviebox-test" : "moviebox",
    env: env.NODE_ENV,
  },
  transport: env.LOG_PRETTY
    ? { target: "pino-pretty", options: { colorize: true, translateTime: "SYS:HH:MM:ss" } }
    : undefined,
});

export type Logger = typeof logger;

/** Build a child logger with per-request context (requestId, user, …). */
export function childLogger(
  bindings: Record<string, unknown>,
): Logger {
  return logger.child(bindings);
}
