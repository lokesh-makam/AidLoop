import {
  DynamoDBClient,
  CreateTableCommand,
  DescribeTableCommand,
  waitUntilTableExists,
  ResourceNotFoundException,
  ResourceInUseException,
  UpdateTimeToLiveCommand,
  DescribeTimeToLiveCommand,
} from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { cloud, config, table } from "../config";
import { randomBytes } from "node:crypto";
export const samLocal = process.env.AWS_SAM_LOCAL === "true";
export const client = new DynamoDBClient(
  cloud && !samLocal
    ? { maxAttempts: 3 }
    : {
        region: "us-east-1",
        endpoint: samLocal
          ? "http://dynamodb:8000"
          : "http://127.0.0.1:" + config.DB_PORT,
        credentials: {
          accessKeyId: randomBytes(12).toString("hex"),
          secretAccessKey: randomBytes(32).toString("hex"),
        },
        maxAttempts: 3,
      },
);
export const db = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
});
const keys = (hash: string, range: string) => [
  { AttributeName: hash, KeyType: "HASH" as const },
  { AttributeName: range, KeyType: "RANGE" as const },
];
const name = { TableName: table };
export const describe = () => client.send(new DescribeTableCommand(name));
export async function initialize() {
  if (cloud) throw Error("Use SAM to manage hosted tables");
  try {
    await describe();
  } catch (e) {
    if (!(e instanceof ResourceNotFoundException)) throw e;
    try {
      await client.send(
        new CreateTableCommand({
          ...name,
          BillingMode: "PAY_PER_REQUEST",
          AttributeDefinitions: [
            "kind",
            "id",
            "owner",
            "groupKey",
            "sortKey",
          ].map((AttributeName) => ({ AttributeName, AttributeType: "S" })),
          KeySchema: keys("kind", "id"),
          GlobalSecondaryIndexes: ["owner", "groupKey"].map((IndexName) => ({
            IndexName,
            KeySchema: keys(IndexName, "sortKey"),
            Projection: { ProjectionType: "ALL" },
          })),
        }),
      );
    } catch (error) {
      if (!(error instanceof ResourceInUseException)) throw error;
    }
  }
  await waitUntilTableExists(
    { client, maxWaitTime: 60, minDelay: 1, maxDelay: 3 },
    name,
  );
  const indexes = (await describe()).Table?.GlobalSecondaryIndexes;
  for (const index of ["owner", "groupKey"])
    if (!indexes?.some((i) => i.IndexName === index))
      throw Error("Database schema mismatch: missing " + index);
  if (
    (await client.send(new DescribeTimeToLiveCommand(name)))
      .TimeToLiveDescription?.TimeToLiveStatus === "DISABLED"
  )
    await client.send(
      new UpdateTimeToLiveCommand({
        ...name,
        TimeToLiveSpecification: { AttributeName: "ttl", Enabled: true },
      }),
    );
}
