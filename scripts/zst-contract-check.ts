/**
 * ZST contract check — probes the LIVE ZST API and prints exactly which
 * capabilities work and which endpoints/paths need adjusting.
 *
 * Usage:
 *   ZST_API_BASE_URL=https://api.zstlabs.cyou ZST_API_KEY=zv_live_... \
 *   ZST_ENDPOINTS_JSON='{...}' npm run contract:check
 *
 * Once the official ZST documentation is available, confirm every endpoint
 * in src/services/zst/contract.ts (or via ZST_ENDPOINTS_JSON) and re-run.
 */

import "dotenv/config";
import { probeCapabilities, formatCapabilityReport, loadContract } from "../src/services/zst/index.js";

async function main(): Promise<void> {
  const contract = loadContract();
  console.log("============================================================");
  console.log(" ZST API CONTRACT CHECK");
  console.log("============================================================");
  console.log(` Base URL : ${contract.baseUrl || "(NOT SET — ZST_API_BASE_URL)"}`);
  console.log(` API key  : ${contract.apiKey ? "configured (hidden)" : "(NOT SET — ZST_API_KEY)"}`);
  console.log(` Auth     : ${contract.bearerAuth ? "Bearer header" : contract.apiKeyHeader ? `header "${contract.apiKeyHeader}"` : "query param"}`);
  console.log("");
  console.log(" Endpoints (defaults are UNCONFIRMED — verify with ZST docs):");
  for (const [name, def] of Object.entries(contract.endpoints)) {
    if (!def) {
      console.log(`   ${name.padEnd(14)} — (embedded in another response)`);
    } else {
      console.log(`   ${name.padEnd(14)} — ${def.method} ${def.path}  [${def.source}]`);
    }
  }
  console.log("");
  console.log(" Probing the live API…");
  console.log("------------------------------------------------------------");

  const report = await probeCapabilities();
  console.log(formatCapabilityReport(report));
  console.log("------------------------------------------------------------");
  console.log("");
  console.log(" Every response is Zod-validated at runtime. Any '❌ failed' above");
  console.log(" means the endpoint/path/params must be updated in src/services/zst/contract.ts");
  console.log(" or via the ZST_ENDPOINTS_JSON env var (see docs/ZST-INTEGRATION.md).");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
