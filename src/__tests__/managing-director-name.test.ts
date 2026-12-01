import { spawnSync } from "child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterAll, describe, expect, it } from "vitest";
import { IMPRINT } from "@/lib/legal/imprint";

// Fable finding M: the managing director's name may appear only in the imprint's representative line
// (§ 5 Abs. 1 Nr. 1 DDG) — nowhere else in the repository (code, scripts, configs, docs, tests).
// The name is derived from the imprint at runtime so that this file itself stays clean.
const REPO = process.cwd();
const GIT_ENV = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "safe.directory", GIT_CONFIG_VALUE_0: "*" };
const parts = IMPRINT.representedBy.replace(/^Geschäftsführerin\s+/, "").split(/\s+/);
const surname = parts[parts.length - 1].toLowerCase();
const joined = parts.join("").toLowerCase();

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("managing director's name (Fable M)", () => {
  it("occurs in exactly one place in all tracked and new files: the imprint's representative line", () => {
    expect(surname.length).toBeGreaterThan(2);
    const listed = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      cwd: REPO,
      env: GIT_ENV,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    expect(listed.status).toBe(0);
    const files = listed.stdout.split("\0").filter((f) => f && !f.startsWith("node_modules"));
    expect(files.length).toBeGreaterThan(100);
    const hits: string[] = [];
    for (const f of files) {
      let buf: Buffer;
      try {
        buf = readFileSync(join(REPO, f));
      } catch {
        continue; // deleted in the working tree, or a directory symlink
      }
      if (buf.length > 8 * 1024 * 1024) continue;
      const text = buf.toString("utf8").toLowerCase();
      if (!text.includes(surname) && !text.includes(joined)) continue;
      text.split("\n").forEach((line, i) => {
        if (line.includes(surname) || line.includes(joined)) hits.push(`${f}:${i + 1}`);
      });
    }
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatch(/^src\/lib\/legal\/imprint\.ts:\d+$/);
  });

  describe("scripts/verify-deploy-remote.sh identifies the repository by fingerprint", () => {
    const run = (urls: string[]) => {
      const dir = mkdtempSync(join(tmpdir(), "deploy-remote-"));
      dirs.push(dir);
      mkdirSync(join(dir, "scripts"));
      cpSync(join(REPO, "scripts/verify-deploy-remote.sh"), join(dir, "scripts/verify-deploy-remote.sh"));
      const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, env: GIT_ENV, encoding: "utf8" });
      git("init", "-q");
      git("-c", "user.email=t@t.invalid", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "x");
      urls.forEach((u, i) => git("remote", "add", `r${i}`, u));
      return spawnSync("bash", [join(dir, "scripts/verify-deploy-remote.sh"), "--print-remote"], { cwd: dir, env: GIT_ENV, encoding: "utf8" });
    };

    it.each([
      `https://github.com/${joined}/amanah-app.git`,
      `https://github.com/${joined}/amanah-app`,
      `git@github.com:${joined}/amanah-app.git`,
    ])("accepts the production repository (%#)", (url) => {
      const r = run(["git@gitlab.com:other/amanah-app.git", url]);
      expect(r.status).toBe(0);
      expect(r.stdout.trim()).toBe("r1");
    });

    it.each([
      "https://github.com/someone-else/amanah-app.git",
      `https://gitlab.com/${joined}/amanah-app.git`,
      `http://github.com/${joined}/amanah-app.git`,
      `https://user@github.com/${joined}/amanah-app.git`,
      `https://github.com/${joined}/amanah-app-fork.git`,
      `https://github.com/${joined}/amanah-app.git/../evil`,
    ])("refuses any other remote (%#)", (url) => {
      const r = run([url]);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("Refusing deployment");
      expect(r.stderr).not.toContain(surname);
    });
  });
});
