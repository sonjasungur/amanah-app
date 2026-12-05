import { GET as amanahGET } from "@/app/api/amanah/route";
import { FOLDER_HEADERS } from "@/lib/storage/types";

type FolderWrite = (request: Request) => Promise<Response>;

/**
 * Sends a write the way a tab does that has just read the account folder: with the revision it read.
 * A request that names its own base, or has no session, goes through unchanged.
 */
export const afterReading = (handler: FolderWrite): FolderWrite => async (request) => {
  const cookie = request.headers.get("cookie");
  if (!cookie || request.headers.has(FOLDER_HEADERS.base)) return handler(request);
  const read = await amanahGET(new Request(new URL("/api/amanah", request.url), { headers: request.headers.get("x-forwarded-host") ? { cookie, "x-forwarded-host": request.headers.get("x-forwarded-host")! } : { cookie } }));
  const { revision } = read.ok ? await read.json() : { revision: undefined };
  if (!revision) return handler(request);
  const headers = new Headers(request.headers);
  headers.set(FOLDER_HEADERS.base, revision);
  return handler(new Request(request, { headers }));
};
