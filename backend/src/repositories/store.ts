import { AsyncLocalStorage } from "node:async_hooks";
import {
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type TransactWriteCommandInput,
} from "@aws-sdk/lib-dynamodb";
import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { randomUUID, createHash } from "node:crypto";
import { publish, subscribe } from "./updates";
import { db } from "../database/db";
import { table as TableName } from "../config";
import { check, Problem } from "../errors";
import type {
  Row,
  Records,
  User,
  Organisation,
  Campaign,
  Offer,
  Pickup,
} from "../../../shared/model";
export type Member = User & { hash?: string; epoch: number };
export type Challenge = Row & {
  digest: string;
  issuer?: string;
  issuerEpoch?: number;
  expires: number;
  attempts: number;
  received: number;
};
export type DemoSession = Row & {
  workspace: string;
  role: User["role"];
  identities: Record<User["role"], string>;
  expires: number;
  seededAt: string;
  quick: string;
};
export const demoScope = new AsyncLocalStorage<{
  workspace: string;
  expires: number;
  session?: DemoSession;
}>();
function partition(kind: string) {
  const scope = demoScope.getStore();
  return scope ? "demo:" + scope.workspace + ":" + kind : kind;
}
type Tables = Omit<Records, "users"> & {
  demoSessions: DemoSession;
  demoCleanup: Row & { expires: number };
  users: Member;
  organisation: Organisation;
  campaigns: Campaign;
  offers: Offer;
  receipts: Pickup;

  tokens: Row & {
    purpose: "invite" | "reset";
    expires: number;
    email: string;
    name: string;
    userId?: string;
    epoch?: number;
  };

  sessions: Row & { userId: string; epoch: number; expires: number };
  emails: Row & { userId: string };
  otp: Challenge;
  keys: Row & {
    resultId?: string;
    fingerprint?: string;
    invalidConfirmation?: boolean;
  };
  reads: Row & { audience?: string };
  meta: Row & { number: number };
};
type Kind = keyof Tables;
type Write = NonNullable<TransactWriteCommandInput["TransactItems"]>[number];
export const sha = (input: string) =>
  createHash("sha256").update(input).digest("hex");
export const now = () => new Date().toISOString();
export function row(id: string = randomUUID()): Row {
  return { id, version: 0, createdAt: now(), updatedAt: now() };
}
export async function get<K extends Kind>(
  kind: K,
  id: string,
): Promise<Tables[K] | undefined> {
  return (
    await db.send(
      new GetCommand({
        TableName,
        Key: { kind: partition(kind), id },
        ConsistentRead: true,
      }),
    )
  ).Item?.value;
}
export async function must<K extends Kind>(kind: K, id: string) {
  const record = await get(kind, id);
  check(record, "Record not found.", 404);
  return record;
}
export async function list<K extends Kind>(
  kind: K,
  index?: "owner" | "groupKey",
  key?: string,
) {
  return query<Tables[K]>(kind, index, key);
}
export function project<K extends Kind, F extends keyof Tables[K] & string>(
  kind: K,
  fields: F[],
) {
  return query<Pick<Tables[K], F>>(kind, undefined, undefined, fields);
}
async function query<T>(
  kind: Kind,
  index?: "owner" | "groupKey",
  key?: string,
  fields?: string[],
) {
  const result: T[] = [];
  const names: Record<string, string> = { "#pk": index ?? "kind" };
  if (fields) names["#data"] = "value";
  const projection = fields
    ?.map((field, i) => {
      names["#f" + i] = field;
      return "#data.#f" + i;
    })
    .join(", ");
  let cursor: Record<string, unknown> | undefined;
  do {
    const page = await db.send(
      new QueryCommand({
        TableName,
        IndexName: index,
        ConsistentRead: !index,
        ExclusiveStartKey: cursor,
        KeyConditionExpression: "#pk = :pk",
        ExpressionAttributeNames: names,
        ProjectionExpression: projection,
        ExpressionAttributeValues: {
          ":pk": index ? partition(kind) + "#" + key : partition(kind),
        },
      }),
    );
    for (const item of page.Items ?? []) result.push(item.value);
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  return result;
}
function indexes(kind: Kind, r: Row) {
  const fields = r as Row &
    Partial<
      Record<
        | "donorId"
        | "campaignId"
        | "shelterId"
        | "volunteerId"
        | "pointId"
        | "category"
        | "status"
        | "audience"
        | "entity"
        | "requestId"
        | "due"
        | "priority"
        | "actor"
        | "stockId",
        string
      >
    >;
  const owner =
    kind === "audit"
      ? fields.actor
      : kind === "inventory"
        ? fields.pointId
        : (fields.donorId ??
          fields.audience ??
          fields.volunteerId ??
          fields.requestId ??
          fields.stockId ??
          fields.shelterId);
  const group =
    kind === "inventory"
      ? fields.category
      : kind === "deliveries" || kind === "allocations"
        ? fields.shelterId
        : (fields.entity ??
          fields.status ??
          ("approval" in r ? String(r.approval) : undefined));
  return {
    owner: owner && partition(kind) + "#" + owner,
    groupKey: group && partition(kind) + "#" + group,
    sortKey: [fields.priority, fields.due, r.createdAt, r.id]
      .filter(Boolean)
      .join("#"),
  };
}
export function onUpdates(audiences: string[], notify: () => void) {
  return subscribe(
    audiences.map((id) => partition("updates/" + id)),
    notify,
  );
}
export class Tx {
  private updates = new Set<string>();
  private ops = new Map<string, Write>();
  private operation?: Tables["keys"];
  result(id: string) {
    if (this.operation) this.operation.resultId = id;
  }
  bindOperation(key: Tables["keys"]) {
    this.operation = key;
  }
  private condition(r: Row) {
    return r.version
      ? {
          ConditionExpression: "#v = :v",
          ExpressionAttributeNames: { "#v": "version" },
          ExpressionAttributeValues: { ":v": r.version },
        }
      : { ConditionExpression: "attribute_not_exists(id)" };
  }
  guard(kind: Kind, r: Row) {
    const k = kind + "/" + r.id;
    if (!this.ops.has(k))
      this.ops.set(k, {
        ConditionCheck: {
          TableName,
          Key: { kind: partition(kind), id: r.id },
          ...this.condition(r),
        },
      });
  }
  put<K extends Kind>(kind: K, r: Tables[K], ttl?: number) {
    const hint = (id: string) => this.updates.add(partition("updates/" + id));
    if (kind === "notifications" && "audience" in r && r.audience)
      hint(r.audience);
    if (kind === "audit") hint("Coordinator");
    if (kind === "users") hint(r.id);
    if (
      kind === "pickups" ||
      kind === "deliveries" ||
      kind === "collection-points"
    )
      hint("Volunteer");
    if ("shelterId" in r && r.shelterId) hint(r.shelterId);
    if ("donorId" in r && r.donorId) hint(r.donorId);
    const value = { ...r, version: r.version + 1, updatedAt: now() };
    this.ops.set(kind + "/" + r.id, {
      Put: {
        TableName,
        Item: {
          kind: partition(kind),
          id: r.id,
          value,
          version: value.version,
          ttl: demoScope.getStore()
            ? Math.ceil(demoScope.getStore()!.expires / 1000)
            : ttl,
          ...indexes(kind, r),
        },
        ...this.condition(r),
      },
    });
  }
  remove(kind: Kind, r: Row) {
    this.ops.set(kind + "/" + r.id, {
      Delete: {
        TableName,
        Key: { kind: partition(kind), id: r.id },
        ...this.condition(r),
      },
    });
  }
  async commit(outcome?: "invalidConfirmation") {
    if (this.operation)
      this.put(
        "keys",
        {
          ...this.operation,
          invalidConfirmation: outcome === "invalidConfirmation",
        },
        Math.floor(Date.now() / 1000) + 86400,
      );
    const current = demoScope.getStore()?.session;
    if (current)
      this.ops.set("session guard", {
        ConditionCheck: {
          TableName,
          Key: { kind: "demoSessions", id: current.id },
          ...this.condition(current),
        },
      });
    check(
      this.ops.size <= 100,
      "Operation exceeds 100 database changes. Reduce the batch size.",
      400,
    );
    if (!this.ops.size) return;
    try {
      await db.send(
        new TransactWriteCommand({ TransactItems: [...this.ops.values()] }),
      );
    } catch (e) {
      if (e instanceof TransactionCanceledException) {
        const invalid = e.CancellationReasons?.some(
          (x) => x.Code === "ValidationError",
        );
        if (!invalid)
          throw new Problem(
            409,
            "Already processed or record changed. Refresh and retry.",
          );
      }
      throw e;
    }
    publish(this.updates);
  }
}
export async function rate(scope: string, limit: number, seconds: number) {
  const t = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(t / seconds);
  const result = await db.send(
    new UpdateCommand({
      TableName,
      Key: { kind: partition("rate"), id: sha(scope) + bucket },
      UpdateExpression: "SET #ttl = :expires ADD hits :one",
      ExpressionAttributeNames: { "#ttl": "ttl" },
      ExpressionAttributeValues: {
        ":one": 1,
        ":expires": (bucket + 2) * seconds,
      },
      ReturnValues: "UPDATED_NEW",
    }),
  );
  check(
    result.Attributes?.hits <= limit,
    "Too many attempts. Please try again later.",
    429,
  );
}

// Local DynamoDB does not run a TTL sweeper. Delete only expired evaluator partitions.
export async function purgeDemo(workspace: string) {
  check(/^[a-f0-9-]{36}$/.test(workspace));
  const kinds: (Kind | "rate")[] = [
    "users",
    "shelters",
    "collection-points",
    "pickups",
    "receipts",
    "inventory",
    "deliveries",
    "requests",
    "allocations",
    "discrepancies",
    "movements",
    "notifications",
    "reads",
    "audit",
    "meta",
    "organisation",
    "campaigns",
    "offers",
    "otp",
    "keys",
    "rate",
    "emails",
  ];
  for (const k of kinds) {
    const kind = "demo:" + workspace + ":" + k;
    for (;;) {
      const { Items } = await db.send(
        new QueryCommand({
          TableName,
          KeyConditionExpression: "#pk = :pk",
          ExpressionAttributeNames: { "#pk": "kind" },
          ExpressionAttributeValues: { ":pk": kind },
          ProjectionExpression: "id",
          ConsistentRead: true,
          Limit: 100,
        }),
      );
      if (!Items?.length) break;
      await db.send(
        new TransactWriteCommand({
          TransactItems: Items.map((item) => ({
            Delete: { TableName, Key: { kind, id: item.id } },
          })),
        }),
      );
    }
  }
}
