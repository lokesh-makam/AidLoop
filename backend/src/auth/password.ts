import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import {
  login,
  password,
  text,
  organisation,
  type Organisation,
} from "../../../shared/model";
import { get, Tx, row, sha, list, type Member } from "../repositories/store";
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
    demo: m.demo,
    isOwner: m.isOwner,
    approval: m.approval,
    profile: m.profile,
    decision: m.decision,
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
  info: Pick<
    Member,
    "email" | "name" | "role" | "shelterId" | "isOwner" | "profile" | "approval"
  >,
  secret?: string,
) {
  check(
    !(await get("emails", sha(info.email))),
    "Email is already registered.",
  );
  const m: Member = {
    ...row(),
    ...info,
    active: true,
    hash: secret ? await hash(password.parse(secret)) : undefined,
    epoch: 1,
  };

  tx.put("emails", { ...row(sha(m.email)), userId: m.id });
  tx.put("users", m);
  return m;
}
export async function setup(
  name: string,
  email: string,
  secret: string,
  org?: Omit<Organisation, "id" | "version" | "createdAt" | "updatedAt">,
) {
  const tx = new Tx();
  check(!(await get("meta", "coordinator")), "Coordinator already configured.");
  const coordinator = await addUser(
    tx,
    {
      name: text.parse(name),
      email: login.shape.email.parse(email),
      role: "Coordinator",
      isOwner: true,
    },
    secret,
  );
  tx.put("meta", { ...row("coordinator"), number: 2 });
  if (org)
    tx.put("organisation", { ...row("profile"), ...organisation.parse(org) });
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
// Existing installs have a single CLI-created coordinator. Use the original bootstrap event.
export async function migrateOwner() {
  const lock = await get("meta", "coordinator");
  if (!lock || lock.number >= 2) return;
  const people = (await list("users")).filter((u) => u.role === "Coordinator");
  const first = people.length === 1 ? people[0] : undefined;
  const event = first
    ? undefined
    : (await list("audit")).find(
        (e) => e.action === "Coordinator created" && e.actor === e.entity,
      );
  const owner = first ?? people.find((u) => u.id === event?.entity);
  check(owner, "Unable to identify original coordinator.");
  const tx = new Tx();
  tx.put("users", { ...owner, isOwner: true });
  tx.put("meta", { ...lock, number: 2 });
  tx.put("audit", {
    ...row(),
    actor: "migration",
    resource: "users",
    entity: owner.id,
    action: "Original coordinator recognised as owner",
  });
  await tx.commit();
}
