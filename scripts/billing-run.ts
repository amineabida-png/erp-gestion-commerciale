// Billing cycle: issues the subscription invoices that are due (idempotent; safe to run several times).
// Usage: npm run billing:run   — never scheduled automatically: hooking it to a Railway cron needs the owner's approval.
import "dotenv/config";
import { issueDueInvoices } from "../src/platform/admin/billing/issue";

async function main() {
  const result = await issueDueInvoices(null, new Date());
  console.log(`Factures émises : ${result.issued} · périodes gratuites : ${result.free} · erreurs : ${result.errors}`);
  process.exit(result.errors > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
