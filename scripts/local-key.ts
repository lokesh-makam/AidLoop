import { appendFileSync, chmodSync } from "node:fs";
import { randomBytes } from "node:crypto";
export function ensureKey() {
  if (process.env.OTP_KEY) {
    if (process.env.OTP_KEY.length < 32)
      throw Error("OTP_KEY must be at least 32 characters.");
    return;
  }
  appendFileSync(
    ".env",
    "\nOTP_KEY=" + randomBytes(32).toString("hex") + "\n",
    { mode: 0o600 },
  );
  chmodSync(".env", 0o600);
}
