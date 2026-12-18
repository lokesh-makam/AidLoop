import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { DeleteTableCommand } from "@aws-sdk/client-dynamodb";
import { secret } from "./fixture";
test("interactive setup creates exactly one user with a hidden password", async (t) => {
  const table = "Test_" + secret();
  process.env.TABLE_NAME = table;
  const { client } = await import("../src/database/db");
  const { list } = await import("../src/repositories/store");
  const { verify } = await import("../src/auth/password");
  t.after(async () => {
    await client.send(new DeleteTableCommand({ TableName: table }));
    client.destroy();
  });
  const key = secret();
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "scripts/setup.ts"],
    { env: { ...process.env, OTP_KEY: secret() } },
  );
  const responses = [
    "Test coordinator",
    "bootstrap@example.org",
    key,
    key,
    "Test Relief",
    "Community supplies",
    "public@example.org",
    "+12025550123",
    "North",
    "East, West",
    "",
  ];
  const prompts = [
    "Full name: ",
    "Email: ",
    "characters): ",
    "Confirm password: ",
    "Organisation name: ",
    "Description: ",
    "Public email: ",
    "Public phone: ",
    "City: ",
    "Service areas: ",
    "blank for all): ",
  ];
  let out = "";
  child.stdout.on("data", (buf) => {
    out += buf;
    if (prompts.length && out.includes(prompts[0])) {
      prompts.shift();
      child.stdin.write(responses.shift() + "\n");
      if (!prompts.length) child.stdin.end();
    }
  });
  child.stderr.on("data", (buf) => (out += buf));
  const [exit] = await once(child, "close");
  assert.equal(exit, 0);
  assert.ok(!out.includes(key));
  const users = await list("users");
  assert.equal(users.length, 1);
  assert.ok(await verify(key, users[0].hash));
  assert.equal((await list("inventory")).length, 0);
});
