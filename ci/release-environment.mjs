// A job can create a missing GitHub environment without any reviewers.
// Check protection in a read-only job before entering the environment.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const root = "repos/feedbackland/feedbackland";
export const owners = [188347438, 28001064]; // @feedbackland and @DavidCnoops
const policy = {
  server: [
    { name: "main", type: "branch" },
    { name: "server-v*", type: "tag" },
    { name: "server-pr10-edge-*", type: "tag" },
  ],
  widget: [{ name: "feedbackland-react@*", type: "tag" }],
};
const key = ({ name, type }) => type + "/" + name;
export function checkEnvironment(kind, environment, refs) {
  assert(Object.hasOwn(policy, kind));
  assert.equal(environment.name, kind + "-release");
  assert.equal(
    environment.can_admins_bypass,
    false,
    "Disable administrator bypass in Settings > Environments > " +
      environment.name,
  );
  const protection = environment.protection_rules.find(
    (rule) => rule.type === "required_reviewers",
  );
  assert(protection, "Configure the required release reviewers first");
  assert.equal(
    protection.prevent_self_review,
    true,
    "The person starting a release cannot approve it",
  );
  const reviewers = protection.reviewers.map(({ type, reviewer }) => {
    assert.equal(type, "User");
    return reviewer.id;
  });
  assert.deepEqual(
    reviewers.sort(),
    [...owners].sort(),
    "Verify both designated release owners",
  );
  assert.equal(
    environment.deployment_branch_policy?.custom_branch_policies,
    true,
  );
  assert.equal(environment.deployment_branch_policy.protected_branches, false);
  assert.equal(refs.total_count, policy[kind].length);
  assert.deepEqual(
    refs.branch_policies.map(key).sort(),
    policy[kind].map(key).sort(),
  );
}

export function request(path, method = "GET", data) {
  const args = ["api", root + path, "--method", method];
  if (data) args.push("--input", "-");
  return JSON.parse(
    execFileSync("gh", args, {
      input: data ? JSON.stringify(data) : undefined,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    }),
  );
}
export function verifyEnvironment(kind, get = request) {
  const path = "/environments/" + kind + "-release";
  const environment = get(path);
  checkEnvironment(
    kind,
    environment,
    get(path + "/deployment-branch-policies"),
  );
  return environment;
}

if (import.meta.main) {
  const [kind, mode, ...extra] = process.argv.slice(2);
  assert(
    Object.hasOwn(policy, kind) &&
      !extra.length &&
      (!mode || mode === "--create"),
  );
  const path = "/environments/" + kind + "-release";
  const routes = path + "/deployment-branch-policies";
  if (mode === "--create") {
    assert(!process.env.GITHUB_ACTIONS, "Creation is an operator-only step");
    const list = request("/environments?per_page=100");
    assert.equal(list.environments.length, list.total_count);
    assert(
      !list.environments.some(
        (row) => row.name.toLowerCase() === kind + "-release",
      ),
      "Review existing settings manually. No changes made.",
    );
    for (const [i, name] of ["feedbackland", "DavidCnoops"].entries()) {
      const account = request("/collaborators/" + name + "/permission");
      assert.equal(account.user.id, owners[i]);
      assert(["admin", "maintain", "write"].includes(account.permission));
    }
    request(path, "PUT", {
      can_admins_bypass: false,
      prevent_self_review: true,
      reviewers: owners.map((id) => ({ type: "User", id })),
      deployment_branch_policy: {
        protected_branches: false,
        custom_branch_policies: true,
      },
    });
    for (const ref of policy[kind]) request(routes, "POST", ref);
  }
  verifyEnvironment(kind);
  console.log(
    "Verified " +
      kind +
      " release reviewers, bypass prevention and allowed refs.",
  );
}
