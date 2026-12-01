import { readFileSync } from "fs";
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
