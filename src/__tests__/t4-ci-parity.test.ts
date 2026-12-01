import { spawnSync } from "child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";

// T-4 (Owner 01.12.2026): GitLab-CI fuehrt dieselben Secret-Pruefungen aus wie der GitHub-Workflow.
const REPO = process.cwd();
const github = readFileSync(join(REPO, ".github/workflows/security-secrets.yml"), "utf8");
const gitlab = readFileSync(join(REPO, ".gitlab-ci.yml"), "utf8");

/** Body of a YAML block scalar that starts after `marker` (a line ending in "|"), dedented. */
function blockAfter(text: string, marker: string): string[] {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.includes(marker));
  expect(at, `marker not found: ${marker}`).toBeGreaterThanOrEqual(0);
  let i = at;
  while (!/\|\s*$/.test(lines[i])) i++;
  const body: string[] = [];
  let indent = -1;
  for (i = i + 1; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) continue;
    const ind = l.length - l.trimStart().length;
    if (indent < 0) indent = ind;
    if (ind < indent) break;
    body.push(l.slice(indent).trimEnd());
  }
  return body;
}

/** GitHub expressions -> the GitLab predefined variables with the same meaning. */
function githubToGitlab(lines: string[]): string[] {
  return lines.map((l) =>
    l
      .replace("set -euo pipefail", "set -eu")
      .replace('"${{ github.event_name }}" = "pull_request"', '"${CI_PIPELINE_SOURCE}" = "merge_request_event"')
      .replace("${{ github.event.pull_request.base.sha }}", "${CI_MERGE_REQUEST_DIFF_BASE_SHA}")
      .replace("${{ github.event.pull_request.head.sha }}", "${CI_COMMIT_SHA}")
      .replace("${{ github.event.before }}", "${CI_COMMIT_BEFORE_SHA:-$ZERO}")
      .replace("${{ github.sha }}", "${CI_COMMIT_SHA}"),
  );
}

describe("T-4 GitLab CI mirrors the GitHub secret workflow", () => {
  it("uses the same gitleaks version", () => {
    const gh = github.match(/gitleaks_(\d+\.\d+\.\d+)_linux/)?.[1];
    expect(gh).toBeTruthy();
    expect(gitlab).toContain(`GITLEAKS_VERSION: "${gh}"`);
    expect(gitlab).toContain(`zricethezav/gitleaks:v${gh}`);
  });

  it("runs the range check of sensitive file names with exceptions from the base state, line by line", () => {
    const gh = githubToGitlab(blockAfter(github, "name: Sensitive file names"));
    const gl = blockAfter(gitlab, "# Sensitive file names");
    expect(gl).toEqual(gh);
    expect(gl.join("\n")).toContain("MSC_EXCEPTIONS_REF");
    expect(gl.join("\n")).toContain("--range");
    expect(gl.join("\n")).toContain("--tracked");
  });

  it("runs the same redacted history scan with --remerge-diff (not -m)", () => {
    const gh = blockAfter(github, "name: Gitleaks history");
    const gl = blockAfter(gitlab, "# Gitleaks history");
    expect(gl).toEqual(gh);
    expect(gl.join("\n")).toContain('--log-opts="--remerge-diff --full-history --all"');
    expect(gitlab).not.toMatch(/log-opts="?-m /);
    expect(gitlab).toContain('GIT_DEPTH: "0"');
  });

  it("checks every policy file the workflow checks", () => {
    const files = [...github.matchAll(/test -f (\S+)/g)].map((m) => m[1]);
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(gitlab).toContain(`test -f ${f}`);
  });

  it("runs on every branch, every tag and every merge request (like push **, tags **, pull_request)", () => {
    expect(github).toContain('branches: ["**"]');
    expect(github).toContain('tags: ["**"]');
    expect(github).toContain("pull_request:");
    expect(gitlab).toContain('$CI_PIPELINE_SOURCE == "merge_request_event"');
    expect(gitlab).toContain("if: $CI_COMMIT_BRANCH");
    expect(gitlab).toContain("if: $CI_COMMIT_TAG");
    expect(gitlab).not.toMatch(/^\s*only:/m);
    expect(gitlab).not.toMatch(/^\s*except:/m);
  });
});

/** The before_script line that compares the installed gitleaks version (Fable H1). */
function versionCheckLine(): string {
  const line = gitlab.split("\n").find((l) => l.includes("gitleaks version |") && l.includes("$GITLEAKS_VERSION"));
  expect(line, "version check line").toBeTruthy();
  return line!.trim().replace(/^- /, "");
}
const gitlabVersion = () => gitlab.match(/GITLEAKS_VERSION: "([^"]+)"/)![1];

describe("T-4 version check behaves like the real image (Fable H1)", () => {
  // The image prints the version with a leading "v" (checked with zricethezav/gitleaks:v8.24.3: "v8.24.3").
  const runWith = (printed: string) => {
    const dir = mkdtempSync(join(tmpdir(), "t4-gitleaks-"));
    try {
      writeFileSync(join(dir, "gitleaks"), `#!/bin/sh\necho "${printed}"\n`);
      chmodSync(join(dir, "gitleaks"), 0o755);
      return spawnSync("sh", ["-c", versionCheckLine()], {
        env: { PATH: `${dir}:${process.env.PATH}`, GITLEAKS_VERSION: gitlabVersion() } as unknown as NodeJS.ProcessEnv,
        encoding: "utf8",
      }).status;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it("accepts the output of the pinned image (with and without leading v, trailing newline)", () => {
    expect(runWith(`v${gitlabVersion()}`)).toBe(0);
    expect(runWith(gitlabVersion())).toBe(0);
  });

  it("rejects another version", () => {
    expect(runWith("v8.24.2")).not.toBe(0);
    expect(runWith("v8.24.30")).not.toBe(0);
    expect(runWith("")).not.toBe(0);
  });

  const image = `zricethezav/gitleaks:v${gitlabVersion()}`;
  const haveImage = spawnSync("docker", ["image", "inspect", image], { stdio: "ignore" }).status === 0;
  it.runIf(haveImage)("passes inside the locally present pinned image (no network)", () => {
    const r = spawnSync(
      "docker",
      ["run", "--rm", "--network", "none", "--entrypoint", "", "-e", `GITLEAKS_VERSION=${gitlabVersion()}`, image, "sh", "-c", versionCheckLine()],
      { encoding: "utf8", timeout: 60_000 },
    );
    expect(r.status, r.stderr).toBe(0);
  });

  it("an open merge request does not start a second branch pipeline", () => {
    expect(gitlab).toContain("if: $CI_COMMIT_BRANCH && $CI_OPEN_MERGE_REQUESTS");
    expect(gitlab.indexOf("$CI_OPEN_MERGE_REQUESTS")).toBeLessThan(gitlab.indexOf("- if: $CI_COMMIT_BRANCH\n"));
  });
});
