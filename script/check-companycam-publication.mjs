// script/companycam-health/cli.ts
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

// script/companycam-health/model.ts
var REPOSITORY = "merzayeeus-ai/roof-ex-com";
var WORKFLOW = "rebuild-field-notes.yml";
var CONTENT_PATHS = [
  "data/field-notes.json",
  "data/field-notes/index.json",
  "data/job-photos.json",
  "data/city-projects.json",
  "blog/field-notes.html",
  "feed.xml",
  "sitemap.xml",
  "llms.txt",
  "llms-full.txt"
];
var STEPS = {
  refresh: "Refresh CompanyCam public content",
  contentPr: "Create reviewable content refresh pull request",
  checks: "Wait for required pull-request checks",
  merge: "Squash merge only when protections allow",
  deploy: "Trigger Cloudflare after merged content"
};
var DEFAULT_THRESHOLDS = {
  // GitHub's 15-minute cron is not a timing guarantee. Allow eight intervals.
  refreshMinutes: 120,
  deployMinutes: 30,
  prMinutes: 60
};
function publicationOutcome(run) {
  if (!run?.readable) return "unknown";
  if (run.status !== "completed") return "in-progress";
  const s = run.steps;
  if (s.refresh?.conclusion !== "success") return "refresh-not-successful";
  if (s.contentPr?.conclusion === "success" && s.checks?.conclusion === "skipped" && s.merge?.conclusion === "skipped") {
    return "no-change";
  }
  if (s.merge?.conclusion === "success") return "merged-not-verified-live";
  if (s.contentPr?.conclusion === "success" && s.checks && s.checks.conclusion !== "skipped") return "protected-pr";
  return "unknown";
}
function assessPublication(snapshot, thresholds = DEFAULT_THRESHOLDS, now = Date.parse(snapshot.observedAt)) {
  const findings = [];
  const add = (code, level, message) => findings.push({ code, level, message });
  const age = (value) => {
    const time = value ? Date.parse(value) : NaN;
    return Number.isFinite(time) && time <= now + 6e4 ? (now - time) / 6e4 : Infinity;
  };
  const runs = [...snapshot.workflow.runs].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt) || b.id - a.id);
  const latest = runs[0];
  const completed = runs.find((run) => run.status === "completed");
  const successfulRefresh = runs.filter((run) => run.readable && run.steps.refresh?.conclusion === "success" && Number.isFinite(age(run.steps.refresh.completedAt))).sort((a, b) => age(a.steps.refresh.completedAt) - age(b.steps.refresh.completedAt))[0];
  const lastRefreshAt = successfulRefresh?.steps.refresh?.completedAt ?? null;
  const outcome = publicationOutcome(completed);
  let refreshState = "unknown";
  if (!Number.isFinite(now) || age(snapshot.observedAt) > 10) {
    add("OBSERVATION_STALE", "unknown", "This observation is not current; collect fresh evidence before judging publication.");
  }
  if (snapshot.workflow.state && snapshot.workflow.state !== "active") {
    add("WORKFLOW_INACTIVE", "error", "The authoritative publishing workflow is not active.");
  }
  if (!snapshot.workflow.state || !latest || !latest.readable) {
    add("REFRESH_UNKNOWN", "unknown", "The latest authoritative workflow/step evidence is unavailable.");
  } else if (completed && ["failure", "timed_out", "cancelled", "action_required", "startup_failure"].includes(completed.conclusion ?? "")) {
    refreshState = completed.steps.refresh?.conclusion === "success" ? "success" : "failed";
    add("PUBLISH_RUN_FAILED", "error", refreshState === "success" ? "The refresh succeeded, but its publishing run failed later. Check the PR/check/merge/deploy stages." : "The latest completed publishing run did not complete an authoritative refresh.");
  } else if (lastRefreshAt) {
    refreshState = "success";
  }
  if (lastRefreshAt && age(lastRefreshAt) > thresholds.refreshMinutes) {
    refreshState = "stale";
    add("REFRESH_STALE", "error", `No verified authoritative refresh within ${thresholds.refreshMinutes} minutes. This is a refresh gap, not the age of the articles.`);
  } else if (!lastRefreshAt && latest?.readable && refreshState !== "failed") {
    add("REFRESH_UNVERIFIED", "unknown", "No successful authoritative refresh is visible in the inspected run window.");
  }
  if (latest && latest.status !== "completed") {
    add(
      "RUN_IN_PROGRESS",
      age(latest.startedAt) > thresholds.refreshMinutes ? "error" : "pending",
      "A publishing run is queued or in progress; it is not proof of a completed refresh or release."
    );
  }
  if (completed?.conclusion === "success" && outcome === "unknown") {
    add("RUN_OUTCOME_UNKNOWN", "unknown", "The run succeeded, but its recognized content/check/merge steps do not establish what happened.");
  }
  const pendingPrs = snapshot.queue.prs.filter((pr) => pr.content === "pending");
  if (!snapshot.queue.complete || snapshot.queue.prs.some((pr) => pr.content === "unknown")) {
    add("QUEUE_UNKNOWN", "unknown", "The protected content-PR queue could not be fully checked.");
  }
  for (const pr of pendingPrs) {
    const failed = pr.requiredChecks.filter((check) => check.state === "failed");
    if (failed.length) {
      add("BLOCKED_REQUIRED_CHECK", "error", `Content PR #${pr.number} is open with failed required checks: ${failed.map((check) => check.name).join(", ")}.`);
    } else if (age(pr.createdAt) > thresholds.prMinutes) {
      add("BLOCKED_CONTENT_PR", "error", `Content PR #${pr.number} still has unpublished changes after ${thresholds.prMinutes} minutes; checks, review, or merge policy may be holding it.`);
    } else {
      add("CONTENT_PR_PENDING", "pending", `Content PR #${pr.number} is open. Waiting for protected review/check/merge completion is not a deployment.`);
    }
  }
  let siteState = "unknown";
  if (!snapshot.main || !snapshot.main.stable) {
    add("MAIN_UNVERIFIED", "unknown", "Protected main could not be frozen consistently; retry this read-only check.");
  } else if (!snapshot.site || !snapshot.site.expectedVersion || CONTENT_PATHS.some((file) => !snapshot.site?.files.find((row2) => row2.path === file)?.expected)) {
    add("SITE_BASELINE_UNKNOWN", "unknown", "The monitored public documents could not be identified in immutable main.");
  } else if (!snapshot.site.servedVersion || snapshot.site.files.some((file) => !file.served)) {
    siteState = "unavailable";
    add("SITE_READ_FAILED", "error", "One or more monitored live documents could not be read; a deployed content version is unverified.");
  } else if (snapshot.site.expectedVersion !== snapshot.site.servedVersion || snapshot.site.files.some((file) => file.expected !== file.served)) {
    siteState = "differs-from-main";
    add(
      "SITE_CONTENT_MISMATCH",
      age(snapshot.main.committedAt) <= thresholds.deployMinutes ? "pending" : "error",
      `Live content differs from protected main${age(snapshot.main.committedAt) <= thresholds.deployMinutes ? " within the deployment grace period" : " beyond the deployment grace period"}. A no-change run does not reset this deadline.`
    );
  } else {
    siteState = "matches-main";
  }
  const receiverState = age(snapshot.receiver.observedAt) > 10 ? "stale" : snapshot.receiver.state;
  if (receiverState === "not-ready" || receiverState === "unavailable") {
    add("RECEIVER_DEGRADED", "warning", "The current receiver GET is not ready. Scheduled reconciliation is assessed separately; this does not prove all publishing is broken.");
  }
  for (const error of snapshot.errors) add("EVIDENCE_UNAVAILABLE", "unknown", `${error.area}: ${error.message}`);
  const errors = findings.filter((finding) => finding.level === "error");
  const status = errors.length ? errors.some((finding) => finding.code.startsWith("BLOCKED_")) ? "blocked" : "failed" : findings.some((finding) => finding.level === "unknown") ? "unknown" : findings.some((finding) => finding.level === "warning") ? "degraded" : findings.some((finding) => finding.level === "pending") ? "pending" : outcome === "no-change" ? "no-change" : "healthy";
  return {
    status,
    exitCode: status === "unknown" ? 2 : ["blocked", "failed", "degraded"].includes(status) ? 1 : 0,
    observedAt: snapshot.observedAt,
    thresholds,
    receiverState,
    refreshState,
    lastAuthoritativeRefreshAt: lastRefreshAt,
    latestRun: latest?.url ?? null,
    latestCompletedOutcome: outcome,
    siteState,
    pendingPrs: pendingPrs.map((pr) => pr.number),
    findings,
    limitations: [
      "Receiver GET readiness does not prove CompanyCam registration, signed delivery, or new-content publication.",
      "The Express/preview refresh and local file mtimes are not evidence of static website publication.",
      "Live version covers nine archive/gallery/discovery documents. Changed public files from the latest merged managed content PR are also verified, not every historical page/image or a full website release.",
      "Only managed companycam-content-refresh-* PRs are considered; unrelated release reviews are out of scope."
    ]
  };
}

// script/companycam-health/http.ts
import { createHash } from "node:crypto";
var EvidenceError = class extends Error {
};
async function boundedBody(response, limit = 8 * 1024 * 1024) {
  if (!response.body) throw new EvidenceError("Empty response.");
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new EvidenceError("Response exceeded the evidence size limit.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {
    });
  }
  return Buffer.concat(chunks);
}
async function withTimeout(work, timeoutMs = 15e3) {
  let timer;
  try {
    return await Promise.race([
      work(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new EvidenceError("Request timed out.")), timeoutMs);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function publicUrl(value, receiver = false) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.hostname.endsWith(".replit.dev") || (receiver ? url.pathname !== "/api/companycam/webhook" : url.pathname !== "/")) {
    throw new EvidenceError("Use a public HTTPS site origin or the exact public receiver path, without credentials or query parameters.");
  }
  return url;
}
async function publicGet(url, fetcher) {
  const origin = url.origin;
  for (let redirects = 0; redirects < 4; redirects++) {
    const response = await fetcher(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(15e3),
      headers: { "Cache-Control": "no-cache", Pragma: "no-cache" }
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location) throw new EvidenceError("Redirect without a location.");
    url = new URL(location, url);
    if (url.origin !== origin || url.username || url.password) {
      throw new EvidenceError("Cross-origin redirect was not followed.");
    }
  }
  throw new EvidenceError("Too many redirects.");
}
function gitBlob(bytes) {
  return createHash("sha1").update(`blob ${bytes.byteLength}\0`).update(bytes).digest("hex");
}
function contentVersion(files) {
  if (!files.length || files.some((file) => !file.hash)) return null;
  return createHash("sha256").update(
    [...files].sort((a, b) => a.path.localeCompare(b.path)).map((file) => `${file.path}\0${file.hash}
`).join("")
  ).digest("hex");
}
async function observeReceiver(receiverUrl, observedAt, fetcher) {
  if (!receiverUrl) return { state: "not-configured", observedAt };
  const url = publicUrl(receiverUrl, true);
  try {
    return await withTimeout(async () => {
      const response = await publicGet(url, fetcher);
      let ready = false;
      if (response.status === 200 && response.headers.get("content-type")?.includes("application/json")) {
        const body = JSON.parse((await boundedBody(response, 4096)).toString("utf8"));
        ready = body?.receiver === "companycam-static-publishing" && body?.version === 1 && body?.configured === true;
      } else {
        await response.body?.cancel();
      }
      return { observedAt, state: ready ? "ready" : "not-ready", httpStatus: response.status };
    });
  } catch {
    return { observedAt, state: "unavailable" };
  }
}
async function observeSite(siteUrl, mainSha, tree, fetcher, changedPaths = []) {
  const origin = publicUrl(siteUrl);
  const baseline = new Set(CONTENT_PATHS);
  const files = await mapLimit([.../* @__PURE__ */ new Set([...CONTENT_PATHS, ...changedPaths])], async (file) => {
    const url = new URL(file, origin);
    url.searchParams.set("publication_health", mainSha);
    const expected = tree.get(file) ?? (baseline.has(file) ? null : "absent");
    try {
      return await withTimeout(async () => {
        const response = await publicGet(url, fetcher);
        const served = response.status === 200 ? gitBlob(await boundedBody(response)) : response.status === 404 && expected === "absent" ? "absent" : null;
        await response.body?.cancel().catch(() => {
        });
        return { path: file, expected, served, httpStatus: response.status };
      });
    } catch {
      return { path: file, expected, served: null };
    }
  });
  return {
    expectedVersion: contentVersion(files.filter((file) => baseline.has(file.path)).map((file) => ({ path: file.path, hash: file.expected }))),
    servedVersion: contentVersion(files.filter((file) => baseline.has(file.path)).map((file) => ({ path: file.path, hash: file.served }))),
    files
  };
}
async function mapLimit(items, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await fn(items[index]);
    }
  }));
  return results;
}

// script/companycam-health/collect.ts
function row(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new EvidenceError("Malformed object evidence.");
  return value;
}
function rows(value) {
  if (!Array.isArray(value)) throw new EvidenceError("Malformed list evidence.");
  return value.map(row);
}
function text(value) {
  if (typeof value !== "string") throw new EvidenceError("Missing text evidence.");
  return value;
}
function id(value) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new EvidenceError("Invalid evidence identifier.");
  return value;
}
function sha(value) {
  const result = text(value);
  if (!/^[a-f0-9]{40}$/.test(result)) throw new EvidenceError("Invalid commit/blob evidence.");
  return result;
}
function timestamp(value) {
  const result = text(value);
  if (!Number.isFinite(Date.parse(result))) throw new EvidenceError("Invalid evidence timestamp.");
  return result;
}
function isManagedContentPr(pr, state = "open") {
  const head = row(pr.head);
  return pr.state === state && row(pr.base).ref === "main" && /^companycam-content-refresh-[a-f0-9]{12}$/.test(text(head.ref)) && row(head.repo).full_name === REPOSITORY;
}
function isContentPath(file, tree) {
  if (!file || /[\\?#%\u0000-\u001f]/.test(file) || file.startsWith("/") || file.split("/").some((part) => !part || part === "." || part === ".." || part.startsWith("."))) return false;
  return /^(?:data|images)\//.test(file) || /^[^/]+\.html$/.test(file) || /^blog\/field-notes\/[^/]+\.html$/.test(file) || file === "blog/field-notes.html" || ["feed.xml", "sitemap.xml", "llms.txt", "llms-full.txt"].includes(file) || /^[^/]+\/(?:roof-repair|roof-replacement|residential-roofing|commercial-roofing|gutters|flat-roof|skylight-installation|asphalt-shingle)\.html$/.test(file) && tree.has(`${file.split("/")[0]}.html`);
}
function requirements(branch) {
  const required = branch.protection ? row(row(branch.protection).required_status_checks ?? {}) : {};
  const checks = required.checks === void 0 ? [] : rows(required.checks);
  const result = /* @__PURE__ */ new Map();
  if (Array.isArray(required.contexts)) for (const context of required.contexts) {
    result.set(text(context), { name: text(context) });
  }
  for (const check of checks) {
    const name = text(check.context);
    result.set(name, { name, ...typeof check.app_id === "number" && check.app_id > 0 ? { appId: check.app_id } : {} });
  }
  if (!result.has("Cloudflare Pages")) result.set("Cloudflare Pages", { name: "Cloudflare Pages" });
  return [...result.values()];
}
function checkStates(required, checks, statuses) {
  return required.map((requirement) => {
    const matching = checks.filter((check2) => check2.name === requirement.name && (!requirement.appId || row(check2.app).id === requirement.appId)).sort((a, b) => id(b.id) - id(a.id));
    const status = !requirement.appId ? statuses.filter((item) => item.context === requirement.name).sort((a, b) => Date.parse(text(b.created_at)) - Date.parse(text(a.created_at)))[0] : void 0;
    const check = matching[0];
    const useStatus = status && (!check || Date.parse(text(status.created_at)) > Date.parse(text(check.started_at ?? check.created_at)));
    let state = "missing";
    if (useStatus) {
      state = status.state === "success" ? "success" : status.state === "pending" ? "pending" : "failed";
    } else if (check) {
      state = check.status !== "completed" ? "pending" : check.conclusion === "success" ? "success" : ["neutral", "skipped"].includes(text(check.conclusion)) ? "pending" : "failed";
    }
    return { name: requirement.name, state };
  });
}
async function collectPublication(options) {
  publicUrl(options.siteUrl);
  if (options.receiverUrl) publicUrl(options.receiverUrl, true);
  const observedAt = (options.now ?? /* @__PURE__ */ new Date()).toISOString();
  const fetcher = options.fetcher ?? fetch;
  const root = `/repos/${REPOSITORY}`;
  const result = {
    schemaVersion: 1,
    observedAt,
    receiver: { observedAt, state: "not-configured" },
    workflow: { state: null, runs: [] },
    queue: { complete: false, prs: [], unrelatedOpenPrs: 0 },
    delivery: null,
    main: null,
    site: null,
    errors: []
  };
  const get = async (path2) => withTimeout(async () => {
    const response = await options.githubGet(root + path2);
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new EvidenceError(`GitHub returned HTTP ${response.status}; check read access or rate limits.`);
    }
    try {
      return JSON.parse((await boundedBody(response)).toString("utf8"));
    } catch (error) {
      if (error instanceof EvidenceError) throw error;
      throw new EvidenceError("GitHub returned invalid JSON.");
    }
  });
  const capture = async (area, work) => {
    try {
      await work();
    } catch (error) {
      result.errors.push({ area, message: error instanceof EvidenceError ? error.message : "Could not read evidence (network or response error)." });
    }
  };
  const pages = async (path2, key) => {
    const found = [];
    for (let page = 1; page <= 5; page++) {
      const data = await get(`${path2}${path2.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
      const batch = rows(key ? row(data)[key] : data);
      found.push(...batch);
      if (batch.length < 100) return found;
    }
    throw new EvidenceError("Evidence pagination limit reached; completeness is unknown.");
  };
  let branch;
  let tree;
  await Promise.all([
    capture("receiver", async () => {
      result.receiver = await observeReceiver(options.receiverUrl, observedAt, fetcher);
    }),
    capture("workflow", async () => {
      result.workflow.state = text(row(await get(`/actions/workflows/${WORKFLOW}`)).state);
    }),
    capture("runs", async () => {
      const raw = rows(row(await get(`/actions/workflows/${WORKFLOW}/runs?branch=main&per_page=100`)).workflow_runs).filter((run) => run.head_branch === "main" && ["schedule", "repository_dispatch", "workflow_dispatch"].includes(text(run.event))).sort((a, b) => Date.parse(text(b.run_started_at ?? b.created_at)) - Date.parse(text(a.run_started_at ?? a.created_at))).slice(0, 12);
      result.workflow.runs = await mapLimit(raw, async (source) => {
        const run = {
          id: id(source.id),
          attempt: id(source.run_attempt),
          event: text(source.event),
          status: text(source.status),
          conclusion: source.conclusion === null ? null : text(source.conclusion),
          startedAt: timestamp(source.run_started_at ?? source.created_at),
          url: `https://github.com/${REPOSITORY}/actions/runs/${id(source.id)}/attempts/${id(source.run_attempt)}`,
          steps: {},
          readable: false
        };
        await capture(`run ${run.id}`, async () => {
          const jobs = await pages(`/actions/runs/${run.id}/attempts/${run.attempt}/jobs`, "jobs");
          const job = jobs.find((item) => item.name === "rebuild");
          if (!job && run.status !== "completed") {
            run.readable = true;
            return;
          }
          if (!job) throw new EvidenceError("Expected authoritative rebuild job is unavailable.");
          for (const step of rows(job.steps)) {
            const entry = Object.entries(STEPS).find(([, name]) => step.name === name);
            if (!entry) continue;
            run.steps[entry[0]] = {
              conclusion: step.conclusion === null ? null : text(step.conclusion),
              completedAt: step.completed_at ? timestamp(step.completed_at) : null
            };
          }
          run.readable = true;
        });
        return run;
      });
    }),
    capture("main", async () => {
      branch = row(await get("/branches/main"));
      const commit = row(branch.commit);
      result.main = {
        sha: sha(commit.sha),
        committedAt: timestamp(row(row(commit.commit).committer).date),
        protected: branch.protected === true,
        stable: false
      };
      const treeData = row(await get(`/git/trees/${result.main.sha}?recursive=1`));
      if (treeData.truncated !== false) throw new EvidenceError("Immutable main tree is truncated or unverified.");
      tree = new Map(rows(treeData.tree).filter((item) => item.type === "blob").map((item) => [text(item.path), sha(item.sha)]));
    })
  ]);
  if (tree && result.main && branch) {
    const mainTree = tree;
    const main = result.main;
    let required = [{ name: "Cloudflare Pages" }];
    await capture("required checks", async () => {
      required = requirements(branch);
    });
    await Promise.all([
      capture("recent content delivery", async () => {
        const closed = await pages("/pulls?state=closed&base=main&sort=updated&direction=desc");
        const merged = closed.filter((pr) => isManagedContentPr(pr, "closed") && pr.merged_at).sort((a, b) => Date.parse(timestamp(b.merged_at)) - Date.parse(timestamp(a.merged_at)))[0];
        if (!merged) return;
        const number = id(merged.number);
        const files = await pages(`/pulls/${number}/files`);
        const paths = files.flatMap((file) => [
          text(file.filename),
          ...file.status === "renamed" ? [text(file.previous_filename)] : []
        ]).filter((file) => isContentPath(file, mainTree));
        const current = row(await get(`/pulls/${number}`));
        if (!current.merged_at || sha(row(current.head).sha) !== sha(row(merged.head).sha)) {
          throw new EvidenceError("Merged content PR changed during observation; retry.");
        }
        result.delivery = { pr: number, mergedAt: timestamp(merged.merged_at), paths: [...new Set(paths)] };
      }),
      capture("content PRs", async () => {
        const open = await pages("/pulls?state=open&base=main");
        const managed = open.filter((pr) => isManagedContentPr(pr));
        result.queue.unrelatedOpenPrs = open.length - managed.length;
        result.queue.prs = await mapLimit(managed, async (source) => {
          const pr = {
            number: id(source.number),
            head: sha(row(source.head).sha),
            createdAt: timestamp(source.created_at),
            url: `https://github.com/${REPOSITORY}/pull/${id(source.number)}`,
            content: "unknown",
            requiredChecks: []
          };
          await capture(`content PR ${pr.number}`, async () => {
            const files = await pages(`/pulls/${pr.number}/files`);
            const changed = [];
            for (const file of files) {
              const filename = text(file.filename);
              if (isContentPath(filename, mainTree)) changed.push({
                path: filename,
                sha: file.status === "removed" ? null : sha(file.sha)
              });
              if (file.status === "renamed" && isContentPath(text(file.previous_filename), mainTree)) {
                changed.push({ path: text(file.previous_filename), sha: null });
              }
            }
            pr.content = changed.some((file) => (mainTree.get(file.path) ?? null) !== file.sha) ? "pending" : "already-on-main";
            if (pr.content === "pending") {
              const [checks, statuses] = await Promise.all([
                pages(`/commits/${pr.head}/check-runs?filter=latest`, "check_runs"),
                pages(`/commits/${pr.head}/statuses`)
              ]);
              pr.requiredChecks = checkStates(required, checks, statuses);
            }
            if (sha(row(row(await get(`/pulls/${pr.number}`)).head).sha) !== pr.head) {
              pr.content = "unknown";
              throw new EvidenceError("Content PR moved during observation; retry.");
            }
          });
          return pr;
        });
        result.queue.complete = true;
      })
    ]);
    await capture("website", async () => {
      result.site = await observeSite(options.siteUrl, main.sha, mainTree, fetcher, result.delivery?.paths);
    });
    await capture("main stability", async () => {
      main.stable = sha(row(row(await get("/branches/main")).commit).sha) === main.sha;
    });
  }
  return result;
}

// script/companycam-health/cli.ts
var DEFAULT_OUTPUT = "generated-artifacts/companycam-health";
var safe = (text2) => String(text2 ?? "unknown").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/[|\r\n`]/g, " ");
function markdownReport(snapshot, assessment, fixture = false) {
  const lines = [
    "# CompanyCam publication health",
    "",
    `**${safe(assessment.status.toUpperCase())}** \u2014 ${fixture ? "LOCAL FIXTURE, not a live check" : "read-only observation"} at ${safe(snapshot.observedAt)}`,
    "",
    "| Stage | Evidence |",
    "| --- | --- |",
    `| Receiver GET | ${safe(assessment.receiverState)} (readiness only) |`,
    `| Authoritative refresh | ${safe(assessment.refreshState)}; last verified success: ${safe(assessment.lastAuthoritativeRefreshAt)} |`,
    `| Latest completed run | ${safe(assessment.latestCompletedOutcome)}; no-change is not a new release |`,
    `| Open managed content PRs | ${assessment.pendingPrs.length ? assessment.pendingPrs.map((number) => `#${number}`).join(", ") : "None with outstanding content"} |`,
    `| Website content | ${safe(assessment.siteState)} |`,
    `| Main commit | ${safe(snapshot.main?.sha)}; protected: ${safe(snapshot.main?.protected)} |`,
    `| Expected content version | ${safe(snapshot.site?.expectedVersion)} |`,
    `| Served content version | ${safe(snapshot.site?.servedVersion)} |`,
    "",
    "## Findings",
    ...assessment.findings.length ? assessment.findings.map((finding) => `- **${safe(finding.level)} / ${safe(finding.code)}:** ${safe(finding.message)}`) : ["- No publication-health problem observed. An old but unchanged content version is normal."],
    "",
    "## Run and review evidence",
    `- Repository: https://github.com/${REPOSITORY}`,
    `- Latest run: ${safe(assessment.latestRun)}`,
    `- Unrelated open PRs excluded: ${snapshot.queue.unrelatedOpenPrs}`,
    `- Latest merged managed content PR: ${snapshot.delivery ? `#${snapshot.delivery.pr}; ${snapshot.delivery.paths.length} changed public paths checked against current main` : "none observed"}`,
    ...snapshot.queue.prs.map((pr) => `- ${safe(pr.url)} \u2014 ${safe(pr.content)}; ${pr.requiredChecks.map((check) => `${safe(check.name)}: ${check.state}`).join(", ") || "no outstanding required-check evidence"}`),
    "",
    "## Live document comparison",
    "| Document | Result |",
    "| --- | --- |",
    ...snapshot.site?.files.map((file) => `| ${safe(file.path)} | ${!file.expected ? "baseline unavailable" : !file.served ? "read unavailable" : file.expected === file.served ? "matches main" : "differs from main"} |`) ?? ["| All | Unverified |"],
    "",
    "## Interpretation and limits",
    `- Refresh-gap threshold: ${assessment.thresholds.refreshMinutes} minutes; open-content-PR threshold: ${assessment.thresholds.prMinutes} minutes; deployment grace: ${assessment.thresholds.deployMinutes} minutes.`,
    ...assessment.limitations.map((limit) => `- ${safe(limit)}`),
    "- Required contexts visible in branch metadata are checked, with Cloudflare Pages always included. GitHub remains the authority for additional rules/reviews; this monitor never approves or merges.",
    "- No CompanyCam API calls, supported test events, dispatches, deploy hooks, or notification integrations are used.",
    "- Exit 0: healthy, no-change, or still within a waiting period. Exit 1: failure, blocked content, or current receiver degradation. Exit 2: incomplete/unknown monitoring evidence, not proof of a publishing outage.",
    ""
  ];
  return lines.join("\n");
}
async function runHealthCli(githubGet, args = process.argv.slice(2), summaryPath) {
  let output = DEFAULT_OUTPUT;
  try {
    const { values } = parseArgs({
      args,
      allowPositionals: false,
      options: {
        help: { type: "boolean" },
        fixture: { type: "string" },
        output: { type: "string", default: DEFAULT_OUTPUT },
        site: { type: "string", default: "https://roof-ex.com" },
        receiver: { type: "string", default: "https://open-project.replit.app/api/companycam/webhook" },
        "refresh-minutes": { type: "string" },
        "deploy-minutes": { type: "string" },
        "pr-minutes": { type: "string" }
      }
    });
    if (values.help) {
      console.log(`Read-only CompanyCam publication monitor
Usage: npm run companycam:health -- [--site https://roof-ex.com] [--receiver https://PUBLIC-HOST/api/companycam/webhook]
  --fixture PATH       Replay normalized local evidence; no network requests
  --output DIRECTORY  JSON/Markdown output (default ${DEFAULT_OUTPUT})
  --refresh-minutes N Maximum gap between verified authoritative refreshes (default 120)
  --deploy-minutes N  Allow a new main commit this long to reach the site (default 30)
  --pr-minutes N      Allow an open content PR this long before flagging it (default 60)
No webhook POSTs, refreshes, GitHub mutations, or deployment requests are performed.`);
      return 0;
    }
    output = values.output;
    const threshold = (value, fallback) => {
      if (value === void 0) return fallback;
      if (!/^[1-9]\d*$/.test(value) || Number(value) > 10080) throw new EvidenceError("Thresholds must be whole minutes from 1 to 10080.");
      return Number(value);
    };
    let snapshot;
    if (values.fixture) {
      snapshot = JSON.parse(await readFile(values.fixture, "utf8"));
      if (snapshot?.schemaVersion !== 1 || !Number.isFinite(Date.parse(snapshot.observedAt)) || !Array.isArray(snapshot.workflow?.runs) || !Array.isArray(snapshot.queue?.prs) || !snapshot.receiver || !Array.isArray(snapshot.errors)) {
        throw new EvidenceError("Fixture does not contain a version 1 publication-health snapshot.");
      }
    } else {
      snapshot = await collectPublication({ githubGet, siteUrl: values.site, receiverUrl: values.receiver || void 0 });
    }
    const assessment = assessPublication(snapshot, {
      refreshMinutes: threshold(values["refresh-minutes"], DEFAULT_THRESHOLDS.refreshMinutes),
      deployMinutes: threshold(values["deploy-minutes"], DEFAULT_THRESHOLDS.deployMinutes),
      prMinutes: threshold(values["pr-minutes"], DEFAULT_THRESHOLDS.prMinutes)
    });
    const markdown = markdownReport(snapshot, assessment, Boolean(values.fixture));
    await mkdir(output, { recursive: true });
    await writeFile(path.join(output, "report.json"), `${JSON.stringify({
      schemaVersion: 1,
      mode: values.fixture ? "fixture" : "live",
      assessment,
      evidence: snapshot
    }, null, 2)}
`);
    await writeFile(path.join(output, "report.md"), markdown);
    if (summaryPath) await appendFile(summaryPath, markdown);
    console.log(markdown);
    return assessment.exitCode;
  } catch (error) {
    const message = error instanceof EvidenceError ? error.message : "Unable to collect/report evidence. Check arguments, read access, and output-directory access.";
    const markdown = `# CompanyCam publication health

**UNKNOWN** \u2014 ${safe(message)}

No publishing or deployment action was attempted.
`;
    await mkdir(output, { recursive: true });
    await writeFile(path.join(output, "report.json"), `${JSON.stringify({ schemaVersion: 1, status: "unknown", message })}
`);
    await writeFile(path.join(output, "report.md"), markdown);
    if (summaryPath) await appendFile(summaryPath, markdown);
    console.error(markdown);
    return 2;
  }
}

// script/companycam-health/actions-entry.ts
process.exitCode = await runHealthCli(async (requestPath) => {
  if (!requestPath.startsWith(`/repos/${REPOSITORY}/`)) throw new EvidenceError("Unexpected repository path.");
  if (!process.env.GITHUB_TOKEN) throw new EvidenceError("GitHub Actions read token is unavailable.");
  return fetch(`https://api.github.com${requestPath}`, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(15e3),
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`
    }
  });
}, process.argv.slice(2), process.env.GITHUB_STEP_SUMMARY);
