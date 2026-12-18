import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { ensureKey } from "./local-key";
import { initialize } from "../backend/src/database/db";
import { categories, organisation } from "../shared/model";
import { setup, migrateOwner } from "../backend/src/auth/password";
import { get } from "../backend/src/repositories/store";
import { check } from "../backend/src/errors";
const parseCategories = (v: string) =>
  v.trim() ? v.split(",").map((s) => s.trim()) : categories;
let hidden = false;
const terminal = createInterface({
  input: process.stdin,
  output: new Writable({
    write(chunk, _encoding, next) {
      if (!hidden) process.stdout.write(chunk);
      next();
    },
  }),
  terminal: true,
});
async function ask(prompt: string, secret = false) {
  process.stdout.write(prompt);
  hidden = secret;
  const answer = await terminal.question("");
  hidden = false;
  if (secret) console.log();
  return answer;
}
try {
  await initialize();
  ensureKey();
  await migrateOwner();
  if (await get("meta", "coordinator"))
    console.log("First coordinator already exists.");
  else {
    const name = await ask("Full name: ");
    const email = await ask("Email: ");
    const secret = await ask("Password (12–128 characters): ", true);
    check(
      (await ask("Confirm password: ", true)) === secret,
      "Passwords do not match.",
    );
    const org = organisation.parse({
      name: await ask("Organisation name: "),
      description: await ask("Description: "),
      email: await ask("Public email: "),
      phone: await ask("Public phone: "),
      city: await ask("City: "),
      areas: await ask("Service areas: "),
      categories: parseCategories(
        await ask(
          "Categories (" + categories.join(", ") + ", blank for all): ",
        ),
      ),
      pickup: true,
      general: true,
    });
    await setup(name, email, secret, org);
    console.log(
      "Coordinator created. Sign in at your local AidLoop workspace.",
    );
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : "Setup failed");
  process.exitCode = 1;
} finally {
  terminal.close();
}
