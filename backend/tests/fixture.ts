import { randomBytes, randomUUID } from "node:crypto";
import { DeleteTableCommand } from "@aws-sdk/client-dynamodb";
import { once } from "node:events";
export const secret = () => randomBytes(20).toString("hex");
// Avoid straddling a real fixed-window rate limit during a burst of test requests.
export async function allowRateWindow(seconds: number) {
  const width = seconds * 1000;
  const remaining = width - (Date.now() % width);
  if (remaining < 5000)
    await new Promise((resolve) => setTimeout(resolve, remaining + 50));
}
export async function fixture() {
  process.env.TABLE_NAME = "Test_" + secret();
  process.env.OTP_KEY = secret() + secret();
  const { client, initialize } = await import("../src/database/db");
  const { table } = await import("../src/config");
  if (!table.startsWith("Test_") || table !== process.env.TABLE_NAME)
    throw Error("Table isolation failure");
  await initialize();
  const { setup } = await import("../src/auth/password");
  const password = secret();
  await setup("Coordinator", "coord@example.org", password);
  const { app, errors } = await import("../src/routes/app");
  app.use(errors);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw Error("Missing test server");
  const url = "http://127.0.0.1:" + address.port + "/api/";
  function agent() {
    let cookie = "";
    return async (
      path: string,
      body?: unknown,
      status?: number,
      key: string = randomUUID(),
    ) => {
      const r = await fetch(url + path, {
        method: body ? "POST" : "GET",
        headers: {
          cookie,
          "Content-Type": "application/json",
          "X-Blanket-Run": "1",
          "Idempotency-Key": key,
        },
        body: JSON.stringify(body),
      });
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie")!.split(";")[0];
      const data = await r.json();
      if (status ? r.status !== status : !r.ok)
        throw Error(
          path +
            " got " +
            r.status +
            " " +
            (data.error ?? "unexpected success"),
        );
      return data;
    };
  }
  const admin = agent();
  await admin("auth/login", { email: "coord@example.org", password });
  return {
    url,
    agent,
    admin,
    password,
    async close() {
      server.close();
      await client.send(new DeleteTableCommand({ TableName: table }));
      client.destroy();
    },
  };
}
