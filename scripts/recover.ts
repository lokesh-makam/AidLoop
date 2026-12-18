import { createInterface } from "node:readline/promises";
import { login } from "../shared/model";
import { get, must, sha, Tx } from "../backend/src/repositories/store";
import { issueLink } from "../backend/src/auth/accounts";
import { config, cloud } from "../backend/src/config";
import { check } from "../backend/src/errors";
const prompt = createInterface({
  input: process.stdin,
  output: process.stdout,
});
try {
  check(
    !cloud && process.stdin.isTTY && process.stdout.isTTY,
    "Use a private local terminal.",
  );
  const email = login.shape.email.parse(await prompt.question("Owner email: "));
  const binding = await must("emails", sha(email));
  const owner = await get("users", binding.userId);
  check(
    owner?.active && owner.isOwner && owner.role === "Coordinator",
    "Active owner required.",
  );
  const tx = new Tx();
  tx.guard("users", owner);
  const link = issueLink(tx, "local-terminal", owner, owner);
  await tx.commit();
  console.log(
    "Private 30-minute recovery link. Open it locally and clear your terminal history.",
  );
  console.log(
    "http://localhost:" + config.WEB_PORT + "/reset-password#" + link.token,
  );
} catch (e) {
  console.error(e instanceof Error ? e.message : "Recovery failed.");
  process.exitCode = 1;
} finally {
  prompt.close();
}
