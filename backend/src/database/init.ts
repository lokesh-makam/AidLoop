import { migrateOwner } from "../auth/password";
import { initialize } from "./db";
import { ensureKey } from "../../../scripts/local-key";
import { table } from "../config";
try {
  await initialize();
  ensureKey();
  await migrateOwner();
  console.log(table, "ready");
} catch (error) {
  console.error(
    "Check Docker and DB_PORT. DynamoDB Local initialization failed.",
    error,
  );
  process.exitCode = 1;
}
