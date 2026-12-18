import {
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type TransactWriteCommandInput,
} from "@aws-sdk/lib-dynamodb";
import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { randomUUID, createHash } from "node:crypto";
import { db } from "../database/db";
import { table as TableName } from "../config";
import { check, Problem } from "../errors";
import type { Row, Records, User } from "../../../shared/model";
export type Member = User & { hash?: string; epoch: number };
export type Challenge = Row & {
  digest: string;
  issuer?: string;
  issuerEpoch?: number;
  expires: number;
  attempts: number;
  received: number;
};
type Tables = Omit<Records, "users"> & {
  users: Member;
  sessions: Row & { userId: string; epoch: number; expires: number };
  emails: Row & { userId: string };
  otp: Challenge;
  keys: Row & { fingerprint?: string; invalidConfirmation?: boolean };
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
      new GetCommand({ TableName, Key: { kind, id }, ConsistentRead: true }),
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
  const result: Tables[K][] = [];
  let cursor: Record<string, unknown> | undefined;
  do {
    const page = await db.send(
      new QueryCommand({
        TableName,
        IndexName: index,
        ConsistentRead: !index,
        ExclusiveStartKey: cursor,
        KeyConditionExpression: "#pk = :pk",
        ExpressionAttributeNames: { "#pk": index ?? "kind" },
        ExpressionAttributeValues: { ":pk": index ? kind + "#" + key : kind },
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
        : (fields.audience ??
          fields.volunteerId ??
          fields.requestId ??
          fields.stockId ??
          fields.shelterId);
  const group =
    kind === "inventory"
      ? fields.category
      : kind === "deliveries" || kind === "allocations"
        ? fields.shelterId
        : (fields.entity ?? fields.status);
  return {
    owner: owner && kind + "#" + owner,
    groupKey: group && kind + "#" + group,
    sortKey: [fields.priority, fields.due, r.createdAt, r.id]
      .filter(Boolean)
      .join("#"),
  };
}
export class Tx {
  private ops = new Map<string, Write>();
  private operation?: Tables["keys"];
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
          Key: { kind, id: r.id },
          ...this.condition(r),
        },
      });
  }
  put<K extends Kind>(kind: K, r: Tables[K], ttl?: number) {
    const value = { ...r, version: r.version + 1, updatedAt: now() };
    this.ops.set(kind + "/" + r.id, {
      Put: {
        TableName,
        Item: {
          kind,
          id: r.id,
          value,
          version: value.version,
          ttl,
          ...indexes(kind, r),
        },
        ...this.condition(r),
      },
    });
  }
  remove(kind: Kind, r: Row) {
    this.ops.set(kind + "/" + r.id, {
      Delete: { TableName, Key: { kind, id: r.id }, ...this.condition(r) },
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
  }
}
export async function rate(scope: string, limit: number, seconds: number) {
  const t = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(t / seconds);
  const result = await db.send(
    new UpdateCommand({
      TableName,
      Key: { kind: "rate", id: sha(scope) + bucket },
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
