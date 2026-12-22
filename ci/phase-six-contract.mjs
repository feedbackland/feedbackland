// An independent inventory of the cumulative acceptance groups. A green
// header alone cannot establish that the runner scheduled every group.
// Reconcile name changes with the P12 review ledger before changing this list.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const phaseSixGroups = Object.freeze([
  "static/import-boundaries",
  "static/removal-configuration",
  "image/identity/filesystem",
  "compose/runtime-invariants",
  "readiness/outage-concurrency-recovery",
  "direct-image/port-hostname",
  "cleanup",
  "client/settings-drafts-and-revisions",
  "insights/populated-membership-upgrade",
  "schema/pg15-pg18-dimensions-ddl-types",
  "boot/failure-pooler-concurrency",
  "tls/policies-chain-hostname-expiry",
  "standalone/public-persistence-secrets-pools",
  "boot/runtime-fatal-bounds",
  "phase1/cleanup",
  "surface/static-ssr-content",
  "surface/drawer-navigation-isolation-clipboard",
  "auth/setup-credentials-authorization-matrix",
  "auth/browser-chromium",
  "auth/browser-firefox",
  "auth/browser-webkit",
  "auth/cleanup",
  "social/recovery-reset-handoff-contracts",
  "social/two-replica-discovery",
  "social/discovery-cancellation-and-retention",
  "social/encrypted-integration-restore",
  "social/mail-reset-links",
  "social/browser-chromium",
  "social/browser-firefox",
  "social/browser-webkit",
  "social/inferred-origin-and-operator-recovery",
  "social/cleanup",
  "images/container-framing-deadlines",
  "images/primary-browser-flow",
  "images/public-cache-exif-and-authorization",
  "images/production-streams-rss-and-slot-recovery",
  "images/attach-logo-delete-reclaim-sweep",
  "images/two-replica-quota",
  "backup/restore-same_schema",
  "backup/restore-relocated",
  "V4/V22 scheduled backups and PostgreSQL 17 to 18 restore",
  "V2/V11/V16 keyless primary flow and observed egress",
  "V2/V11/V13 Compose browser and index transitions",
  "P12 review contracts",
  "V23 independent fixtures and maximum model request shapes",
  "V8/V11/V12/V13/V20/V21 OpenRouter, content, durable search and background insights",
  "V18/V21/V23 AI onboarding, concurrent configuration and mounted status",
]);

export const operatorEvidence = Object.freeze([
  "P00 pre-flight and merge authority",
  "V12/V23 authenticated OpenRouter measurements",
  "V18 dated interactive Connect and paste",
]);

export const screenshots = Object.freeze([
  "attachment-lan.png",
  "attachment-walkthrough.png",
  ...["chromium", "firefox", "webkit"].flatMap((engine) => [
    "auth-" + engine + ".png",
    ...["reload", "mismatch", "502"].map(
      (mode) => `drawer-${engine}-${mode}.png`,
    ),
  ]),
]);

export function screenshotDigest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function completePhaseSix(checks, image, sourceCommit) {
  assert(
    Array.isArray(checks) && checks.length === phaseSixGroups.length,
    "Incomplete phase 6 inventory",
  );
  const pending = new Set(phaseSixGroups);
  const proof = new Map();
  for (const { check, status, evidence } of checks) {
    assert(pending.delete(check), "Unexpected or duplicate phase 6 group");
    assert(status === "passed", "Unsuccessful phase 6 group: " + check);
    assert(
      typeof evidence === "string"
        ? evidence.trim()
        : evidence &&
            typeof evidence === "object" &&
            Object.keys(evidence).length,
      "Missing phase 6 evidence: " + check,
    );
    proof.set(check, evidence);
  }

  const host = proof.get("static/import-boundaries");
  const built = proof.get("image/identity/filesystem");
  const surface = proof.get("surface/drawer-navigation-isolation-clipboard");
  assert(
    /^sha256:[0-9a-f]{64}$/.test(image) &&
      image === built.imageId &&
      image === surface.image,
    "Phase 6 evidence must use one image",
  );
  // Only a local build may omit SOURCE_COMMIT. The upload step requires it.
  assert(
    /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(host.checkout) &&
      (sourceCommit === null || sourceCommit === host.checkout) &&
      sourceCommit === built.sourceCommit,
    "Phase 6 checkout and image do not match the requested commit",
  );
}
