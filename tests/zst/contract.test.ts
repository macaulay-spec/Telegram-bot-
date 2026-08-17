import { describe, expect, it } from "vitest";
import { loadContract, isContractConfigured } from "../../src/services/zst/contract.js";

describe("ZST contract", () => {
  it("loads defaults when no override is set", () => {
    delete process.env.ZST_ENDPOINTS_JSON;
    const contract = loadContract();
    expect(contract.endpoints.search.path).toBe("/search");
    expect(contract.endpoints.playback.path).toBe("/api/stream/{subjectId}");
  });

  it("merges ZST_ENDPOINTS_JSON overrides without touching other endpoints", () => {
    process.env.ZST_ENDPOINTS_JSON = JSON.stringify({
      bearerAuth: true,
      apiKeyHeader: "authorization",
      responseEnvelope: "data",
      endpoints: {
        search: { method: "POST", path: "/wefeed-h5-bff/web/subject/search", source: "zst-docs" },
        latest: null,
      },
      params: { query: "keyword" },
    });
    const contract = loadContract();
    expect(contract.bearerAuth).toBe(true);
    expect(contract.responseEnvelope).toBe("data");
    expect(contract.endpoints.search.method).toBe("POST");
    expect(contract.endpoints.search.path).toBe("/wefeed-h5-bff/web/subject/search");
    expect(contract.endpoints.latest).toBeNull();
    expect(contract.endpoints.playback.path).toBe("/api/stream/{subjectId}");
    expect(contract.params.query).toBe("keyword");
    delete process.env.ZST_ENDPOINTS_JSON;
  });

  it("rejects malformed overrides", () => {
    process.env.ZST_ENDPOINTS_JSON = '{"endpoints": {"search": {"method": "PATCH", "path": "/x"}}}';
    expect(() => loadContract()).toThrowError(/ZST_ENDPOINTS_JSON is invalid/);
    delete process.env.ZST_ENDPOINTS_JSON;
  });

  it("reports unconfigured state honestly", () => {
    const contract = loadContract();
    expect(isContractConfigured(contract)).toBe(contract.baseUrl.length > 0);
  });
});
