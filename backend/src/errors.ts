export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function check(
  test: unknown,
  message = "Record changed. Refresh and retry.",
  status = 409,
): asserts test {
  if (!test) throw new Problem(status, message);
}
export function allowed(test: unknown): asserts test {
  check(test, "Access denied.", 403);
}
