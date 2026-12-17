import { z } from "zod";
export const cloud = !!process.env.AWS_LAMBDA_FUNCTION_NAME;
const port = z.coerce.number().int().positive().max(65535);
export const config = z
  .object({
    PORT: port.default(4000),
    WEB_PORT: port.default(5173),
    DB_PORT: port.default(8000),
    TABLE_NAME: z
      .string()
      .regex(/^[\w.-]{3,200}$/)
      .default("BlanketRun"),
    CLAIM_MINUTES: z.coerce.number().int().min(1).max(10080).default(120),
    OTP_SECONDS: z.coerce.number().int().min(30).max(1800).default(600),
  })
  .parse(process.env);
export const table = config.TABLE_NAME;
