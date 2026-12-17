import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { login, password, text } from "../../../shared/model";
import { get, Tx, row, sha, type Member } from "../repositories/store";
import { check } from "../errors";
const derive = (input: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(
      input,
      salt,
      64,
      { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 },
      (e, b) => (e ? reject(e) : resolve(b)),
    ),
  );
export async function hash(input: string) {
  const salt = randomBytes(16).toString("hex");
  return salt + "." + (await derive(input, salt)).toString("hex");
}
export async function verify(input: string, stored?: string) {
  const [salt, key] = stored?.split(".") ?? ["", ""];
  const digest = await derive(input, salt);
  return !!key && timingSafeEqual(digest, Buffer.from(key, "hex"));
}
export function publicUser(m: Member) {
  return {
    name: m.name,
    id: m.id,
    email: m.email,
    role: m.role,
    shelterId: m.shelterId,
    active: m.active,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
    version: m.version,
  };
}
export async function addUser(
  tx: Tx,
  info: Pick<Member, "email" | "name" | "role" | "shelterId">,
  secret?: string,
) {
  const m: Member = {
    ...row(),
    ...info,
    active: true,
    hash: secret ? await hash(password.parse(secret)) : undefined,
    epoch: 1,
  };
  check(!(await get("emails", sha(m.email))), "Email is already registered.");
  tx.put("emails", { ...row(sha(m.email)), userId: m.id });
  tx.put("users", m);
  return m;
}
export async function setup(name: string, email: string, secret: string) {
  const tx = new Tx();
  check(!(await get("meta", "coordinator")), "Coordinator already configured.");
  const coordinator = await addUser(
    tx,
    {
      name: text.parse(name),
      email: login.shape.email.parse(email),
      role: "Coordinator",
    },
    secret,
  );
  tx.put("meta", { ...row("coordinator"), number: 1 });
  tx.put("audit", {
    ...row(),
    actor: coordinator.id,
    entity: coordinator.id,
    resource: "users",
    action: "Coordinator created",
  });
  await tx.commit();
  return coordinator;
}
