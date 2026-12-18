import serverless from "serverless-http";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import type { Request } from "express";
import { app, errors } from "./routes/app";
import { reminders } from "./jobs/reminders";
app.use(errors);
export const handler = serverless(app, {
  request: (req: Request, event: APIGatewayProxyEventV2WithJWTAuthorizer) => {
    const sub = event.requestContext.authorizer?.jwt?.claims.sub;
    req.gatewayIp = event.requestContext.http?.sourceIp;
    if (typeof sub === "string") req.identity = sub;
  },
});
export const scheduled = async () => {
  await reminders();
  return { ok: true };
};
