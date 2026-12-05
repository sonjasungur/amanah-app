import { NextResponse } from "next/server";
import { crossOriginRejected, getServerRepository, sessionToResponse } from "@/lib/server/auth-utils";
import { isSameOriginRequest, readSessionToken, setSessionCookie } from "@/lib/server/session-cookie";
import { consumeToken } from "@/lib/server/account-recovery";

/** Confirms the address with a single-use token and signs the user in. */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return crossOriginRejected();
  const { token } = (await request.json().catch(() => ({}))) as { token?: unknown };
  const repo = getServerRepository();
  const userId = await consumeToken(repo, token, "verify_email");
  const user = userId ? await repo.getUserById(userId) : null;
  if (!user) {
    return NextResponse.json({ error: "Der Link ist ungültig oder abgelaufen." }, { status: 400 });
  }

  await repo.markEmailVerified(user.id);
  // T-1 (Fable N3): the unconfirmed registration may have been removed by the 7-day purge meanwhile.
  const confirmed = await repo.getUserById(user.id);
  if (!confirmed?.emailVerifiedAt) {
    return NextResponse.json({ error: "Der Link ist ungültig oder abgelaufen." }, { status: 400 });
  }
  const previous = readSessionToken(request);
  if (previous) await repo.deleteSession(previous);
  const session = await repo.createSession(user.id);
  const response = NextResponse.json(sessionToResponse(session, confirmed));
  setSessionCookie(response, session.token, session.expiresAt);
  return response;
}
