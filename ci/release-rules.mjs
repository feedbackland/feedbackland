// Provision only missing rules. Release jobs call the read-only verifier.
import assert from "node:assert/strict";
import { owners, request } from "./release-environment.mjs";

export const branch = "single-tenant-self-hosting";
const tags = ["server-pr10-edge-*", "server-v*", "feedbackland-react@*"];
function policy(name, target, refs, types, bypass_actors = []) {
  const prefix = target === "branch" ? "refs/heads/" : "refs/tags/";
  return {
    name,
    target,
    enforcement: "active",
    conditions: {
      ref_name: { include: refs.map((ref) => prefix + ref), exclude: [] },
    },
    rules: types.map((type) => ({ type })),
    bypass_actors,
  };
}
export const policies = [
  policy(
    "Protect PR 10 integration",
    "branch",
    [branch],
    ["non_fast_forward", "deletion"],
  ),
  policy(
    "Restrict release tag creation",
    "tag",
    tags,
    ["creation"],
    owners.map((actor_id) => ({
      actor_id,
      actor_type: "User",
      bypass_mode: "always",
    })),
  ),
  policy("Keep release tags immutable", "tag", tags, ["update", "deletion"]),
];

export function verifyRules(
  get = request,
  { create = false, admin = false } = {},
) {
  const current = get("/rulesets?per_page=100");
  assert(current.length < 100, "Review the full ruleset list manually");
  for (const expected of policies) {
    const matches = current.filter((entry) => entry.name === expected.name);
    if (!matches.length && create)
      matches.push(get("/rulesets", "POST", expected));
    assert.equal(
      matches.length,
      1,
      "Expected one ruleset named " + expected.name,
    );
    const rule = get("/rulesets/" + matches[0].id);
    assert.equal(rule.source, "feedbackland/feedbackland");
    assert.equal(rule.source_type, "Repository");
    assert.equal(rule.target, expected.target);
    assert.equal(rule.enforcement, "active");
    const refs = rule.conditions.ref_name;
    assert.deepEqual(refs.exclude, []);
    assert.deepEqual(
      [...refs.include].sort(),
      [...expected.conditions.ref_name.include].sort(),
    );
    assert.deepEqual(
      rule.rules.map((r) => r.type).sort(),
      expected.rules.map((r) => r.type).sort(),
    );
    // GitHub omits bypass actors without ruleset write access. Verify those
    // with an administrator, and enforce actor IDs separately inside Actions.
    if (admin || create || rule.bypass_actors !== undefined) {
      assert(
        Array.isArray(rule.bypass_actors),
        "Verify bypass actors with ruleset write access",
      );
      const byId = (a, b) => a.actor_id - b.actor_id;
      assert.deepEqual(
        [...rule.bypass_actors].sort(byId),
        [...expected.bypass_actors].sort(byId),
      );
    }
  }
}

if (import.meta.main) {
  const [, , mode, ...rest] = process.argv;
  assert(!rest.length && (!mode || mode === "--create"));
  assert(!process.env.GITHUB_ACTIONS, "Use a repository administrator account");
  verifyRules(request, { create: mode === "--create", admin: true });
  console.log("Verified integration and release tag rulesets.");
}
