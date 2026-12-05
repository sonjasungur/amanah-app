#!/usr/bin/env node
/**
 * Minimal reference service for the deletion ledger (see src/lib/server/ledger-reference.ts). Stores one signed state
 * per instance and refuses to go backwards. Holds no key: it cannot create a valid state, only keep the newest one.
 * Candidate hosts (owner decision F9, nothing installed): a machine OUTSIDE the production server, e.g. msc-control-01
 * or the owner's computer behind a tunnel. Used locally in a throw-away container for the tests.
 *
 *   REFERENCE_TOKEN=<24+ chars> REFERENCE_DATA=/data node scripts/ledger-reference-server.mjs [port]
 *
 * GET  /ref/<instance>   → 200 stored state | 404     (header x-server-time: this clock in ms)
 * PUT  /ref/<instance>   → 200 accepted | 409 behind the stored state | 400 malformed
 * GET  /health           → 200
 * TLS: REFERENCE_TLS_CERT and REFERENCE_TLS_KEY (PEM files) → https. The token must never travel unencrypted across
 * networks; the application refuses plain http except towards a loopback tunnel endpoint.
 * Test only: REFERENCE_CLOCK_OFFSET_MS shifts the reported clock (simulates a production clock set back/forward).
 * Logs instance, positions and counters only.
 */
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import { join } from "node:path";
import { timingSafeEqual } from "node:crypto";

const TOKEN = process.env.REFERENCE_TOKEN ?? "";
const DATA = process.env.REFERENCE_DATA ?? "./reference-data";
const OFFSET = Number(process.env.REFERENCE_CLOCK_OFFSET_MS ?? "0") || 0;
const PORT = Number(process.argv[2] ?? process.env.PORT ?? 8787);
if (TOKEN.length < 24) {
  console.error("REFERENCE_TOKEN must have at least 24 characters");
  process.exit(2);
}
mkdirSync(DATA, { recursive: true, mode: 0o700 });

const fileOf = (instance) => join(DATA, `${instance}.json`);
const authorised = (req) => {
  const given = Buffer.from(String(req.headers.authorization ?? ""));
  const expected = Buffer.from(`Bearer ${TOKEN}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
};
const behind = (next, stored) =>
  next.epoch !== stored.epoch ? next.epoch < stored.epoch : next.seq < stored.seq || next.generation < stored.generation;
const valid = (s) =>
  s && typeof s === "object" && Number.isInteger(s.epoch) && Number.isInteger(s.seq) && Number.isInteger(s.generation) &&
  typeof s.lastMac === "string" && typeof s.kid === "string" && typeof s.mac === "string" && typeof s.instance === "string";

function store(path, state) {
  const tmp = `${path}.tmp`;
  const fd = openSync(tmp, "w", 0o600);
  try {
    writeSync(fd, JSON.stringify(state));
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path);
}

const tls = process.env.REFERENCE_TLS_CERT && process.env.REFERENCE_TLS_KEY
  ? { cert: readFileSync(process.env.REFERENCE_TLS_CERT), key: readFileSync(process.env.REFERENCE_TLS_KEY) }
  : null;
const handler = (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { "content-type": "application/json", "x-server-time": String(Date.now() + OFFSET) });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };
  if (req.url === "/health") return send(200, { ok: true });
  const m = /^\/ref\/([A-Za-z0-9_.-]{1,64})$/.exec(req.url ?? "");
  if (!m) return send(404);
  if (!authorised(req)) return send(401);
  const path = fileOf(m[1]);
  const stored = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
  if (req.method === "GET") return stored ? send(200, stored) : send(404);
  if (req.method !== "PUT") return send(405);
  let raw = "";
  req.on("data", (c) => {
    raw += c;
    if (raw.length > 4096) req.destroy();
  });
  req.on("end", () => {
    let next;
    try {
      next = JSON.parse(raw);
    } catch {
      return send(400);
    }
    if (!valid(next) || next.instance !== m[1]) return send(400);
    if (stored && behind(next, stored)) {
      console.log(`refused ${m[1]} ${next.epoch}/${next.seq}/${next.generation} behind ${stored.epoch}/${stored.seq}/${stored.generation}`);
      return send(409);
    }
    const counter = (stored?.counter ?? 0) + 1;
    store(path, { ...next, counter });
    console.log(`stored ${m[1]} ${next.epoch}/${next.seq}/${next.generation} counter ${counter}`);
    send(200, { counter });
  });
};
(tls ? createHttpsServer(tls, handler) : createHttpServer(handler)).listen(PORT, () =>
  console.log(`reference service on ${PORT}${tls ? " (tls)" : ""}`),
);
