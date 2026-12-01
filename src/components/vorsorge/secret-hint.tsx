import { isSecretLike } from "@/lib/validation/secret-like";

/** Shown below a free text that looks like a password, PIN or account number. The text is then not printed. */
export function SecretHint({ value, id }: { value: string; id?: string }) {
  if (!isSecretLike(value)) return null;
  return (
    <p id={id} role="alert" className="text-sm text-danger mt-1">
      Das sieht nach Zugangsdaten oder einer Nummer aus. Bitte entfernen; es wird nicht gedruckt.
    </p>
  );
}
