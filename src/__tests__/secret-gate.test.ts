import { spawnSync } from "child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { afterEach, describe, expect, it, vi } from "vitest";

// Every test here starts real git and hook processes (about 2 s each when run alone). In the full
// parallel suite (integration probe 01.12.2026) the default of 5 s was exceeded although nothing
// failed. The assertions stay as they are; only the time allowed per test is raised. Tests with
// their own timeout keep it.
vi.setConfig({ testTimeout: 60_000 });

const REPO = process.cwd();
const dirs: string[] = [];
const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), "secret-gate-"));
  dirs.push(dir);
  return dir;
};
const executable = (path: string, body: string) => {
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(path, 0o755);
};
const BASH = spawnSync("bash", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();

/** A PATH with the basic tools and a gitleaks that behaves as told; no docker to fall back to. */
function pathWith(gitleaks: string | null) {
  const bin = scratch();
  for (const tool of ["bash", "git", "dirname", "tr", "head", "wc", "basename", "mktemp", "rm", "cat"]) {
    const found = spawnSync("bash", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
    if (found) symlinkSync(realpathSync(found), join(bin, tool));
  }
  if (gitleaks !== null) executable(join(bin, "gitleaks"), gitleaks);
  return bin;
}

const run = (script: string, args: string[], bin: string, input = "") =>
  spawnSync(BASH, [join(REPO, script), ...args], { cwd: REPO, env: { PATH: bin, HOME: tmpdir() } as unknown as NodeJS.ProcessEnv, encoding: "utf8", input });

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const FINDING = 'case "$1" in version) echo 8.24.3;; *) exit 1;; esac';
const CRASH = 'case "$1" in version) echo 8.24.3;; *) exit 134;; esac';
const CLEAN = 'case "$1" in version) echo 8.24.3;; *) exit 0;; esac';

const SECURITY_FILES = [".githooks/pre-commit", ".githooks/pre-push", "scripts/security/check-secrets.sh", "scripts/security/check-tracked-sensitive-files.sh", ".gitleaks.toml", ".msc-secret-ausnahmen"];

/** A throwaway repo with the real hooks and scripts and two real commits (the push hooks need real objects). */
function repoWithTools() {
  const repo = scratch();
  const git = (...args: string[]) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@test.invalid", ...args], { cwd: repo, encoding: "utf8", env: { ...process.env, GIT_CONFIG_COUNT: "0" } });
  git("init", "-q");
  for (const file of SECURITY_FILES) {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    cpSync(join(REPO, file), join(repo, file));
  }
  git("config", "core.hooksPath", ".githooks");
  git("add", "-A");
  git("commit", "-qm", "tools");
  const base = git("rev-parse", "HEAD").stdout.trim();
  writeFileSync(join(repo, "a.txt"), "harmless\n");
  git("add", "a.txt");
  git("commit", "-qm", "harmless");
  const head = git("rev-parse", "HEAD").stdout.trim();
  return { repo, git, base, head };
}
const runIn = (repo: string, script: string, args: string[], bin: string, input = "") =>
  spawnSync(BASH, [join(repo, script), ...args], { cwd: repo, env: { PATH: bin, HOME: tmpdir() } as unknown as NodeJS.ProcessEnv, encoding: "utf8", input });

describe("secret scan stops the flow", () => {
  it.each([
    ["--staged", FINDING, 1],
    ["--staged", CRASH, 134],
    ["--history", FINDING, 1],
    ["--all", FINDING, 1],
    ["--all", CRASH, 134],
  ])("%s fails on a finding or a broken scanner", (mode, gitleaks, status) => {
    expect(run("scripts/security/check-secrets.sh", [mode], pathWith(gitleaks)).status).toBe(status);
  });

  it("--all does not ignore a finding that only the staged part reports", () => {
    const staged = 'case "$1" in version) echo 8.24.3;; protect) [[ " $* " == *" --staged "* ]] && exit 1; exit 0;; *) exit 0;; esac';
    expect(run("scripts/security/check-secrets.sh", ["--all"], pathWith(staged)).status).toBe(1);
  });

  it("fails when no scanner is available", () => {
    expect(run("scripts/security/check-secrets.sh", ["--staged"], pathWith(null)).status).toBe(2);
  });

  it("passes only on a clean scan", () => {
    expect(run("scripts/security/check-secrets.sh", ["--staged"], pathWith(CLEAN)).status).toBe(0);
  });

  it.each([
    ["finding", FINDING, 1],
    ["broken scanner", CRASH, 134],
  ])("the push hook stops on a %s", (_name, gitleaks, status) => {
    const { repo, base, head } = repoWithTools();
    const update = `refs/heads/a ${head} refs/heads/a ${base}\n`;
    expect(runIn(repo, ".githooks/pre-push", [], pathWith(gitleaks), update).status).toBe(status);
  });

  it("the push hook scans what is new, and a branch deletion needs no scan", () => {
    const { repo, base, head } = repoWithTools();
    const log = join(scratch(), "calls");
    const logging = `case "$1" in version) echo 8.24.3;; *) echo "$*" >> ${log}; exit 0;; esac`;
    const zero = "0".repeat(40);
    const input = `refs/heads/a ${head} refs/heads/a ${base}\nrefs/heads/n ${head} refs/heads/n ${zero}\n(delete) ${zero} refs/heads/d ${head}\n`;
    expect(runIn(repo, ".githooks/pre-push", ["origin"], pathWith(logging), input).status).toBe(0);
    const calls = readFileSync(log, "utf8").trim().split("\n");
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain(`--remerge-diff ${base}..${head}`);
    expect(calls[1]).toContain(`--remerge-diff ${head} --not --remotes=origin`);
  });

  it.each([["refs/agents/s1/checkpoints/turn/1"], ["refs/codex/turn-diffs/checkpoints/x"]])("the push hook refuses the checkpoint ref %s", (ref) => {
    const { repo, head } = repoWithTools();
    const result = runIn(repo, ".githooks/pre-push", [], pathWith(CLEAN), `${ref} ${head} ${ref} ${"0".repeat(40)}\n`);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("agent checkpoint refs");
  });

  it("the push hook stops a sensitive file name in a new commit, even with a clean scanner", () => {
    const { repo, git, head } = repoWithTools();
    writeFileSync(join(repo, "dump.sql"), "-- not real\n");
    git("add", "-f", "dump.sql");
    git("-c", "core.hooksPath=/dev/null", "commit", "-qm", "dump"); // hook switched off only in this throwaway repo, to simulate a bypass
    const tip = git("rev-parse", "HEAD").stdout.trim();
    const result = runIn(repo, ".githooks/pre-push", [], pathWith(CLEAN), `refs/heads/a ${tip} refs/heads/a ${head}\n`);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("dump.sql");
  });

  it("the name check fails closed when git cannot resolve the range", () => {
    const { repo } = repoWithTools();
    expect(runIn(repo, "scripts/security/check-tracked-sensitive-files.sh", ["--range", `${"1".repeat(40)}..${"2".repeat(40)}`], pathWith(CLEAN)).status).toBe(2);
  });

  it("name check: env files and keys are blocked, examples and documented exceptions pass", () => {
    const { repo, git } = repoWithTools();
    const check = () => runIn(repo, "scripts/security/check-tracked-sensitive-files.sh", ["--staged"], pathWith(CLEAN));
    mkdirSync(join(repo, "prisma/migrations/20260101_x"), { recursive: true });
    writeFileSync(join(repo, "prisma/migrations/20260101_x/migration.sql"), "CREATE TABLE t (id int);\n");
    writeFileSync(join(repo, ".env.staging.example"), "KEY=placeholder\n");
    git("add", "-f", "prisma", ".env.staging.example");
    expect(check().status).toBe(0);
    for (const name of [".env", ".env.production", "x.pem", "id_ed25519", "user-credentials.csv", "other.sql", "backups/x.txt"]) {
      mkdirSync(dirname(join(repo, name)), { recursive: true });
      writeFileSync(join(repo, name), "x\n");
      git("add", "-f", name);
      const result = check();
      expect(result.status, name).toBe(1);
      git("rm", "-q", "--cached", "-f", name);
    }
  });

  const realScanner = spawnSync("bash", ["-c", "command -v gitleaks"], { encoding: "utf8" }).stdout.trim();
  const stage = (git: ReturnType<typeof repoWithTools>["git"], repo: string, name: string, body = "x\n") => {
    mkdirSync(dirname(join(repo, name)), { recursive: true });
    writeFileSync(join(repo, name), body);
    git("add", "-f", name);
  };
  const names = (repo: string, mode = "--staged", extra: string[] = []) =>
    runIn(repo, "scripts/security/check-tracked-sensitive-files.sh", [mode, ...extra], pathWith(CLEAN));

  it("H1: every hook is stored as executable (mode 100755) in git", () => {
    const listing = spawnSync("git", ["ls-files", "-s", ".githooks"], { cwd: REPO, encoding: "utf8", env: { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "safe.directory", GIT_CONFIG_VALUE_0: "*" } }).stdout.trim().split("\n");
    expect(listing.length).toBeGreaterThanOrEqual(2);
    for (const line of listing) expect(line.startsWith("100755 "), line).toBe(true);
  });

  it("H2: umlauts and special characters in a path do not hide a sensitive name (commit and push)", () => {
    const { repo, git, head } = repoWithTools();
    for (const name of ["geheim-schl\u00fcssel.pem", "Zug\u00e4nge/.env", "Zug\u00e4nge/id_ed25519", "sicherung-gr\u00f6\u00dfe.sql", 'quote".pem', "tab\tname.key"]) {
      stage(git, repo, name);
      expect(names(repo).status, name).toBe(1);
      git("rm", "-q", "--cached", "-f", name);
    }
    stage(git, repo, "Zug\u00e4nge/.env");
    git("-c", "core.hooksPath=/dev/null", "commit", "-qm", "umlaut");
    const tip = git("rev-parse", "HEAD").stdout.trim();
    expect(runIn(repo, ".githooks/pre-push", ["origin"], pathWith(CLEAN), `refs/heads/a ${tip} refs/heads/a ${head}\n`).status).toBe(1);
  });

  it("H3/M1/M2: real counterparts of templates, other cases and further secret files are blocked; templates of env files pass", () => {
    const { repo, git } = repoWithTools();
    for (const ok of [".env.example", "deploy/production/alert.env.example", "env.local.example", ".env.production.template", "x.env.sample"]) {
      stage(git, repo, ok);
    }
    expect(names(repo).status).toBe(0);
    git("rm", "-q", "--cached", "-f", ".env.example", "deploy/production/alert.env.example", "env.local.example", ".env.production.template", "x.env.sample");
    const bad = [
      "deploy/production/alert.env", "deploy/staging-ops.env", "env.local", "env.production.local", ".envrc", ".env-production", ".env_backup", "prod.env",
      ".ENV", ".Env.production", "X.PEM", "dump.SQL", "ID_RSA", "Backups/x.txt", "User-Credentials.CSV",
      "a.kdbx", "app-secrets.json", "my-credential.json", "notes-secret.txt", "id_dsa", "x.ppk", "k.p8", ".npmrc", ".netrc", ".pgpass", ".htpasswd", "a.sqlite", "a.sqlite3", "d.sql.zip", "d.sql.bz2", "terraform.tfstate", "deploy/backups/x.txt", "b.backup.1",
      "id_rsa.example", "prod-dump.sql.sample", "server.pem.template",
    ];
    for (const name of bad) {
      stage(git, repo, name);
      expect(names(repo).status, name).toBe(1);
      git("rm", "-q", "--cached", "-f", name);
    }
  }, 120_000);

  it("M3: a merge commit that brings in a sensitive file is found in the range", () => {
    const { repo, git, base } = repoWithTools();
    git("checkout", "-q", "-b", "side", base);
    writeFileSync(join(repo, "side.txt"), "s\n");
    git("add", "side.txt");
    git("commit", "-qm", "side");
    git("checkout", "-q", "-");
    git("merge", "-q", "--no-ff", "--no-commit", "side");
    stage(git, repo, "evil/dump.sql");
    git("-c", "core.hooksPath=/dev/null", "commit", "-qm", "merge");
    const tip = git("rev-parse", "HEAD").stdout.trim();
    const result = names(repo, "--range", [`${base}..${tip}`]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("evil/dump.sql");
  });

  it("M5: exceptions come from the base state; an exception added in the same change does not approve itself", () => {
    const { repo, git, head } = repoWithTools();
    writeFileSync(join(repo, ".msc-secret-ausnahmen"), `${readFileSync(join(repo, ".msc-secret-ausnahmen"), "utf8")}data/*.sql   test\n`);
    stage(git, repo, "data/kunden.sql");
    git("add", ".msc-secret-ausnahmen");
    git("-c", "core.hooksPath=/dev/null", "commit", "-qm", "self-approved");
    const tip = git("rev-parse", "HEAD").stdout.trim();
    expect(names(repo, "--range", [`${head}..${tip}`]).status).toBe(1);
    // an uncommitted line in the working tree does not count either
    writeFileSync(join(repo, ".msc-secret-ausnahmen"), "data/*.sql   x\n");
    expect(names(repo, "--range", [`${head}..${tip}`]).status).toBe(1);
    // once the exception is in the base, it applies
    expect(names(repo, "--range", [`${tip}..${tip}`]).status).toBe(0);
  });

  it("M5/N4: too broad patterns are refused, a star does not cross a slash, a last line without newline counts", () => {
    const { repo, git } = repoWithTools();
    writeFileSync(join(repo, ".msc-secret-ausnahmen"), "*   alles\n");
    git("add", ".msc-secret-ausnahmen");
    git("-c", "core.hooksPath=/dev/null", "commit", "-qm", "broad");
    expect(names(repo).status).toBe(2);
    writeFileSync(join(repo, ".msc-secret-ausnahmen"), "prisma/migrations/*/migration.sql   ok");
    git("add", ".msc-secret-ausnahmen");
    git("-c", "core.hooksPath=/dev/null", "commit", "-qm", "ok");
    stage(git, repo, "prisma/migrations/a/migration.sql");
    expect(names(repo).status).toBe(0);
    git("rm", "-q", "--cached", "-f", "prisma/migrations/a/migration.sql");
    stage(git, repo, "prisma/migrations/a/b/c/migration.sql");
    expect(names(repo).status).toBe(1);
  });

  it("N1/N2: deleting a checkpoint ref on the remote is allowed; a tag on a blob or tree is refused", () => {
    const { repo, git, head } = repoWithTools();
    const zero = "0".repeat(40);
    expect(runIn(repo, ".githooks/pre-push", ["origin"], pathWith(CLEAN), `(delete) ${zero} refs/agents/s1/cp ${head}\n`).status).toBe(0);
    const blob = git("hash-object", "-w", "a.txt").stdout.trim();
    git("tag", "blobtag", blob);
    const refused = runIn(repo, ".githooks/pre-push", ["origin"], pathWith(CLEAN), `refs/tags/blobtag ${blob} refs/tags/blobtag ${zero}\n`);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain("not a commit");
  });

  it("N3: replacing a file by a symlink-to-file change (type change) of a sensitive name is checked", () => {
    const { repo, git } = repoWithTools();
    symlinkSync("a.txt", join(repo, "server.key"));
    git("add", "-f", "server.key");
    git("-c", "core.hooksPath=/dev/null", "commit", "-qm", "link");
    rmSync(join(repo, "server.key"));
    writeFileSync(join(repo, "server.key"), "real\n");
    git("add", "-f", "server.key");
    expect(names(repo).status).toBe(1);
  });

  it("M6: the CI runs on every branch and tag and reads exceptions from the base", () => {
    const workflow = readFileSync(join(REPO, ".github/workflows/security-secrets.yml"), "utf8");
    expect(workflow).toContain('branches: ["**"]');
    expect(workflow).toContain('tags: ["**"]');
    expect(workflow).toContain("MSC_EXCEPTIONS_REF");
    expect(workflow).toContain("--remerge-diff --full-history --all");
    expect(workflow).not.toContain('log-opts="-m ');
  });

  const realScanner0 = spawnSync("bash", ["-c", "command -v gitleaks"], { encoding: "utf8" }).stdout.trim();
  it.runIf(realScanner0)("H3: content rules find real-looking values in env files and templates, placeholders pass (synthetic values)", () => {
    const { repo, git } = repoWithTools();
    const scan = () => spawnSync(BASH, [join(repo, "scripts/security/check-secrets.sh"), "--staged"], { cwd: repo, env: { ...process.env, GIT_CONFIG_COUNT: "0" }, encoding: "utf8" });
    // built at runtime so that this file stays clean; none of them is real
    const b64 = ["q83Zx", "9Lm2Vb", "7Nc4Rt", "1Yu6Ip", "0Oa5Sd", "8Fg3H"].join("");
    const pw = ["Som", "mer2026", "!Wasi", "yya"].join("");
    const bad: Array<[string, string]> = [
      ["deploy/production/alert.env", `AMANAH_DATA_KEYS=k1:${b64}=\n`],
      ["deploy/production/alert.env", `DATABASE_URL=postgresql://amanah:${pw}@db:5432/amanah\n`],
      ["deploy/staging-ops.env", `POSTGRES_PASSWORD=${pw}\n`],
      ["deploy/staging-ops.env", `ADMIN_PASSWORD="${pw}"\n`],
      ["env.local.example", `SMTP_PASS=${pw}\n`],
      ["docker/prod.env.example", `AMANAH_DATA_KEYS=k1:${b64}\n`],
    ];
    for (const [file, body] of bad) {
      git("rm", "-q", "--cached", "-f", "--ignore-unmatch", file);
      stage(git, repo, file, body);
      const result = scan();
      expect(result.status, `${file}: ${body.split("=")[0]}`).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).not.toContain(pw);
      git("rm", "-q", "--cached", "-f", file);
    }
    const good = [
      "SESSION_SECRET=REPLACE_WITH_64_HEX_CHARS\nAMANAH_DATA_KEYS=k2026a:REPLACE_WITH_BASE64_32_BYTE_KEY\nPOSTGRES_PASSWORD=change-me-in-production\n",
      "DATABASE_URL=postgresql://amanah:REPLACE_WITH_STRONG_DB_PASSWORD@db:5432/amanah\nOPENAI_API_KEY=\nSMTP_PASSWORD=<set on the server>\nAUTH_SECRET=${AUTH_SECRET}\n",
    ];
    for (const body of good) {
      stage(git, repo, ".env.production.example", body);
      const result = scan();
      expect(result.status, body).toBe(0);
      git("rm", "-q", "--cached", "-f", ".env.production.example");
    }
  }, 120_000);

  it.runIf(realScanner0)("M3: gitleaks finds a token that only a merge commit introduces", () => {
    const { repo, git, base } = repoWithTools();
    git("checkout", "-q", "-b", "side", base);
    writeFileSync(join(repo, "side.txt"), "s\n");
    git("add", "side.txt");
    git("commit", "-qm", "side");
    git("checkout", "-q", "-");
    git("merge", "-q", "--no-ff", "--no-commit", "side");
    const fake = ["ghp", "_", "Zx9", "Qw3Rt7Yu1Io5Pa8Sd2Fg6Hj0Kl4Mn7Bv3Cx1"].join("");
    writeFileSync(join(repo, "merged.ts"), `export const t = "${fake}";\n`);
    git("add", "merged.ts");
    git("-c", "core.hooksPath=/dev/null", "commit", "-qm", "merge");
    const tip = git("rev-parse", "HEAD").stdout.trim();
    const run2 = spawnSync(BASH, [join(repo, "scripts/security/check-secrets.sh"), "--range", `${base}..${tip}`], { cwd: repo, env: { ...process.env, GIT_CONFIG_COUNT: "0" }, encoding: "utf8" });
    expect(run2.status).not.toBe(0);
    expect(`${run2.stdout}${run2.stderr}`).not.toContain(fake);
  }, 60_000);

  it.runIf(realScanner0)("R1: a finding approved by fingerprint is not reported again under the merge commit; a token only in the merge is still found", () => {
    const { repo, git, base } = repoWithTools();
    const pw = ["Som", "mer2026", "!Wasi", "yya"].join("");
    git("checkout", "-q", "-b", "side", base);
    mkdirSync(join(repo, "config"), { recursive: true });
    writeFileSync(join(repo, "config/db.txt"), `postgresql://amanah:${pw}@db:5432/amanah\n`);
    git("add", "config/db.txt");
    git("-c", "core.hooksPath=/dev/null", "commit", "-qm", "approved finding");
    const report = join(scratch(), "r.json");
    spawnSync("gitleaks", ["detect", "--source", repo, "--config", join(repo, ".gitleaks.toml"), "--report-format", "json", "--report-path", report, "--redact", "--no-banner", "--exit-code", "0"], { encoding: "utf8", env: { ...process.env, GIT_CONFIG_COUNT: "0" } });
    const fingerprints = (JSON.parse(readFileSync(report, "utf8")) as Array<{ Fingerprint: string }>).map((f) => f.Fingerprint);
    expect(fingerprints.length).toBe(1);
    writeFileSync(join(repo, ".gitleaksignore"), `${fingerprints.join("\n")}\n`);
    git("checkout", "-q", "-");
    writeFileSync(join(repo, "other.txt"), "o\n");
    git("add", "other.txt");
    git("-c", "core.hooksPath=/dev/null", "commit", "-qm", "main moves");
    git("merge", "-q", "--no-ff", "-m", "merge", "side");
    const tip = git("rev-parse", "HEAD").stdout.trim();
    const scan = (range: string) => spawnSync(BASH, [join(repo, "scripts/security/check-secrets.sh"), "--range", range], { cwd: repo, env: { ...process.env, GIT_CONFIG_COUNT: "0" }, encoding: "utf8" });
    expect(scan(`${base}..${tip}`).status).toBe(0);
    expect(spawnSync(BASH, [join(repo, "scripts/security/check-secrets.sh"), "--history"], { cwd: repo, env: { ...process.env, GIT_CONFIG_COUNT: "0" }, encoding: "utf8" }).status).toBe(0);
  }, 60_000);

  it.runIf(realScanner0)("R2: allowlists look at the value, not the line; known test values pass, other database passwords in tests do not", () => {
    const { repo, git } = repoWithTools();
    const scan = () => spawnSync(BASH, [join(repo, "scripts/security/check-secrets.sh"), "--staged"], { cwd: repo, env: { ...process.env, GIT_CONFIG_COUNT: "0" }, encoding: "utf8" });
    const pw = ["Som", "mer2026", "!Wasi", "yya"].join("");
    const hex = ["9f86d081884c7d659a2f", "eaa0c55ad015a3bf4f1b", "2b0b822cd15d6c15b0f0", "0a08"].join("");
    const bad: Array<[string, string]> = [
      ["deploy/staging-ops.env.example", `POSTGRES_PASSWORD=${pw} # TODO rotate\n`],
      ["deploy/staging-ops.env.example", `POSTGRES_PASSWORD=${pw} # placeholder in-production\n`],
      ["deploy/staging-ops.env.example", `POSTGRES_PASSWORD=ChangeMe${hex}\n`],
      ["deploy/staging-ops.env.example", `AMANAH_DATA_KEYS=k1:${["q83Zx", "9Lm2Vb", "7Nc4Rt", "1Yu6Ip", "0Oa5Sd", "8Fg3H"].join("")} # placeholder\n`],
      ["src/__tests__/x.test.ts", `const u = "postgresql://user:${pw}@db/x";\n`],
      ["scripts/testing/x.sh", `URL=postgresql://amanah:${pw}@db/x # your-db\n`],
    ];
    for (const [file, body] of bad) {
      stage(git, repo, file, body);
      const result = scan();
      expect(result.status, `${file}: ${body.slice(0, 24)}`).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).not.toContain(pw);
      git("rm", "-q", "--cached", "-f", file);
    }
    stage(git, repo, "src/__tests__/ok.test.ts", 'const a = "postgresql://test:testonly@db/x"; const b = "postgres://user:secret@h/x";\n');
    expect(scan().status).toBe(0);
  }, 120_000);

  it.runIf(realScanner)("real scanner, real git: the commit with a token does not happen, a clean one does", () => {
    const { repo, git } = repoWithTools();

    // Built at runtime, so that this file itself stays clean. Not a real token.
    const fake = ["ghp", "_", "Zx9", "Qw3Rt7Yu1Io5Pa8Sd2Fg6Hj0Kl4Mn7Bv3Cx1"].join("");
    writeFileSync(join(repo, "config.ts"), `export const token = "${fake}";\n`);
    git("add", "config.ts");
    const blocked = git("commit", "-qm", "with token");
    expect(blocked.status).not.toBe(0);
    expect(git("rev-list", "--count", "HEAD").stdout.trim()).toBe("2");
    expect(`${blocked.stdout}${blocked.stderr}`).not.toContain(fake);

    writeFileSync(join(repo, "config.ts"), "export const token = process.env.TOKEN;\n");
    git("add", "config.ts");
    expect(git("commit", "-qm", "clean").status).toBe(0);
  }, 60_000);

  it.runIf(realScanner)("real push: a plumbing commit with a token and a checkpoint ref never reach the remote", () => {
    const { repo, git, head } = repoWithTools();
    const remote = scratch();
    spawnSync("git", ["init", "-q", "--bare", remote], { encoding: "utf8", env: { ...process.env, GIT_CONFIG_COUNT: "0" } });
    git("remote", "add", "r", remote);
    expect(git("push", "-q", "r", "HEAD:refs/heads/main").status).toBe(0);

    const fake = ["ghp", "_", "Zx9", "Qw3Rt7Yu1Io5Pa8Sd2Fg6Hj0Kl4Mn7Bv3Cx1"].join("");
    writeFileSync(join(repo, "config.ts"), `export const token = "${fake}";\n`);
    git("add", "config.ts");
    git("-c", "core.hooksPath=/dev/null", "commit", "-qm", "token"); // bypass simulated in the throwaway repo only
    const blocked = git("push", "r", "HEAD:refs/heads/leak");
    expect(blocked.status).not.toBe(0);
    expect(`${blocked.stdout}${blocked.stderr}`).not.toContain(fake);
    expect(git("ls-remote", "r", "refs/heads/leak").stdout.trim()).toBe("");

    git("update-ref", "refs/agents/s1/checkpoints/turn/1", head);
    expect(git("push", "r", "refs/agents/s1/checkpoints/turn/1").status).not.toBe(0);
    expect(git("ls-remote", "r", "refs/agents/*").stdout.trim()).toBe("");
  }, 60_000);
});
