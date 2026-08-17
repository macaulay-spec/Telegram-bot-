import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/database/client.js", () => ({
  db: { query: vi.fn(async () => ({ rows: [], rowCount: 1 })) },
}));

import { decideDelivery } from "../../src/services/delivery/delivery.js";

describe("delivery decisions", () => {
  it("sends files within the Telegram limit directly", () => {
    expect(decideDelivery(10 * 1024 * 1024)).toBe("telegram");
    expect(decideDelivery(50 * 1024 * 1024)).toBe("telegram");
  });

  it("uses a secure URL above the Telegram limit", () => {
    expect(decideDelivery(50 * 1024 * 1024 + 1)).toBe("secure-url");
    expect(decideDelivery(2 * 1024 ** 3)).toBe("secure-url");
  });
});
