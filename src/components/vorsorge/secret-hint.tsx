import { BLOCKED_MESSAGE, WARN_MESSAGE, assessSecret } from "@/lib/validation/secret-guard";

/** Below a text that looks like a password, PIN or account number (same check as the printout, Fable N21). */
export function SecretHint({ value, id }: { value: string; id?: string }) {
  const a = assessSecret(value);
  if (a.level === "none") return null;
  return (
    <p id={id} role="alert" className="text-sm text-danger mt-1">
      {a.level === "block" ? `${a.message} ${BLOCKED_MESSAGE}` : WARN_MESSAGE}
    </p>
  );
}
