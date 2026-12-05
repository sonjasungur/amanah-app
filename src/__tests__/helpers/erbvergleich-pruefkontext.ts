/**
 * Review context for the Erbvergleich tests (NP2-3). Importing this file activates the token that lets the internal
 * part of src/lib/erbvergleich compute. It must never be imported by app code; the guard test checks that the key
 * below appears nowhere outside the module and the tests.
 */
const PRUEFKONTEXT = Symbol.for("amanah.erbvergleich.pruefkontext");

export function pruefkontextAn(): void {
  (globalThis as Record<symbol, unknown>)[PRUEFKONTEXT] = true;
}

export function pruefkontextAus(): void {
  delete (globalThis as Record<symbol, unknown>)[PRUEFKONTEXT];
}

pruefkontextAn();
