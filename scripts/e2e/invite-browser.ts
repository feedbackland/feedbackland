import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Page } from "playwright";
import { fixturePassword } from "./setup-browser";

export async function inviteBrowser(
  admin: Page,
  base: string,
  sql: (query: string) => Promise<string>,
) {
  const guest = await admin.context().browser()!.newPage();
  const email = "invite." + randomUUID() + "@fixture.invalid";
  const issue = async (recipient = email) => {
    const r = await admin.request.post(base + "/api/trpc/createAdminInvite", {
      headers: { origin: base },
      data: { json: { email: recipient } },
    });
    assert.equal(r.status(), 200);
    const link = new URL((await r.json()).result.data.json.inviteLink);
    const token = link.searchParams.get("admin-invite-token")!;
    assert.match(token, /^[a-f0-9-]{36}$/);
    link.searchParams.set("admin-invite-email", "admin@fixture.invalid");
    return {
      link: base + link.pathname + link.search,
      expire: () =>
        sql(
          'update admin_invites set "expiresAt"=clock_timestamp() where token=' +
            "'" +
            token +
            "'",
        ),
    };
  };
  try {
    const first = await issue();
    await admin.goto(first.link);
    const warning = admin.getByRole("dialog", {
      name: "Switch account for invitation",
    });
    await warning.getByText(email, { exact: false }).waitFor();
    await warning.getByRole("button", { name: "Dismiss" }).click();
    await admin.waitForURL((u) => !u.searchParams.has("admin-invite-token"));
    assert.equal(
      (await (await admin.request.get(base + "/api/auth/get-session")).json())
        .user.email,
      "admin@fixture.invalid",
    );
    await first.expire();
    await guest.goto(first.link);
    await guest
      .getByRole("alert")
      .filter({ hasText: "This invitation cannot be opened" })
      .waitFor();
    assert.equal(await guest.getByRole("dialog").count(), 0);
    const created = await guest.request.post(base + "/api/auth/sign-up/email", {
      headers: { origin: base, "sec-fetch-site": "same-origin" },
      data: { name: "Invited member", email, password: fixturePassword },
    });
    assert(created.ok(), "Session creation " + created.status());
    const second = await issue();
    await guest.route(
      "**/api/trpc/redeemAdminInvite*",
      async (route) => {
        await second.expire();
        await route.continue();
      },
      { times: 1 },
    );
    await guest.goto(second.link);
    await guest
      .getByRole("alert")
      .filter({ hasText: "This invitation could not be accepted" })
      .waitFor();
    await guest.getByRole("button", { name: "Dismiss" }).click();
    await guest.waitForURL((u) => !u.searchParams.has("admin-invite-token"));
    assert.equal(
      (await (await guest.request.get(base + "/api/auth/get-session")).json())
        .user.role,
      "user",
    );
    const final = await issue();
    await guest.goto(final.link);
    await guest.waitForURL((u) => !u.searchParams.has("admin-invite-token"));
    await guest
      .getByRole("link", { name: "Admin Panel", exact: true })
      .waitFor();
    const other = await issue("another.invitee@fixture.invalid");
    await guest.goto(other.link);
    await guest
      .getByRole("dialog", { name: "Switch account for invitation" })
      .getByRole("button", { name: "Switch account" })
      .click();
    const signup = guest.getByRole("dialog", { name: "Sign up", exact: true });
    await signup
      .getByText(
        "Use another.invitee@fixture.invalid to accept this invitation.",
      )
      .waitFor();
    assert.equal(
      await (await guest.request.get(base + "/api/auth/get-session")).json(),
      null,
    );
    return {
      wrongAccountPreserved: true,
      explicitAccountSwitch: true,
      expiredLookup: true,
      lateExpiry: true,
      validRedemption: true,
    };
  } finally {
    await guest.close();
  }
}
