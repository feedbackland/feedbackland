import type { BetterAuthCookies, BetterAuthPlugin } from "better-auth";
import {
  APIError,
  addOAuthServerContext,
  createAuthEndpoint,
  createAuthMiddleware,
  getOAuthState,
} from "better-auth/api";
import { splitSetCookieHeader } from "better-auth/cookies";
import { makeSignature } from "better-auth/crypto";
import { createHash } from "node:crypto";
import { z } from "zod";

export type HandoffValue = {
  h: string;
  mode: "embedded" | "first-party";
  state: "pending" | "done" | "error";
  token?: string;
  error?: string;
};
export type HandoffDependencies = {
  allowed(headers: Headers): Promise<boolean>;
  reserve(ticket: string, value: HandoffValue): Promise<boolean>;
  read(ticket: string): Promise<HandoffValue | null>;
  bind(
    ticket: string,
    previous: HandoffValue,
    next: HandoffValue,
  ): Promise<boolean>;
  claim(
    ticket: string,
    secret: string,
  ): Promise<
    | { kind: "missing" | "forbidden" | "pending" }
    | { kind: "bound"; value: HandoffValue }
  >;
};
const ticketSchema = z.string().regex(/^[a-f0-9]{32}$/);
const ticketCookie = "fl_popup_ticket";
function callbackCookie(provider: string, state: string) {
  return (
    "fl_popup_state_" +
    createHash("sha256")
      .update(provider + ":" + state)
      .digest("hex")
  );
}
const oldCookie = Symbol("popup-prior-session");
const isolatedCallback = Symbol("isolated-popup-callback");
type PriorContext = { [oldCookie]?: string; [isolatedCallback]?: boolean };

function stripAuthCookies(
  cookies: BetterAuthCookies,
  ...sources: (Headers | undefined)[]
) {
  const names = new Set(Object.values(cookies).map((cookie) => cookie.name));
  for (const headers of new Set(sources)) {
    const raw = headers?.get("set-cookie");
    if (!headers || !raw) continue;
    const entries = splitSetCookieHeader(raw);
    const keep = entries.filter((entry) => {
      const name = entry.slice(0, entry.indexOf("=")).trim();
      return !names.has(name.replace(/\.\d+$/, ""));
    });
    if (keep.length === entries.length) continue;
    headers.delete("set-cookie");
    for (const entry of keep) headers.append("set-cookie", entry);
  }
}
const errorCodes = new Set([
  "account_not_linked",
  "access_denied",
  "state_mismatch",
  "invalid_callback_request",
  "state_not_found",
  "state_expired",
  "unable_to_get_user_info",
  "unable_to_link_account",
]);
function safeError(error: string | null) {
  return error && errorCodes.has(error) ? error : "sign_in_failed";
}

// Pure plugin: persistence and rate admission are injected, including DDL stubs.
export function popupHandoff(deps?: HandoffDependencies): BetterAuthPlugin {
  return {
    id: "feedbackland-popup-handoff",
    endpoints: deps
      ? {
          startPopupHandoff: createAuthEndpoint(
            "/popup-handoff/start",
            {
              method: "POST",
              body: z
                .object({
                  ticket: ticketSchema,
                  h: z.string().regex(/^[a-f0-9]{64}$/),
                  mode: z.enum(["embedded", "first-party"]),
                })
                .strict(),
            },
            async (ctx) => {
              if (!(await deps.allowed(ctx.headers ?? new Headers())))
                throw new APIError("TOO_MANY_REQUESTS", {
                  message: "Try again shortly",
                });
              const site = ctx.headers?.get("sec-fetch-site");
              if (site && site !== "same-origin")
                throw new APIError("FORBIDDEN");
              const { ticket, h, mode } = ctx.body;
              const reserved = await deps.reserve(ticket, {
                h,
                mode,
                state: "pending",
              });
              if (!reserved) {
                const cookie = await ctx.getSignedCookie(
                  ticketCookie,
                  ctx.context.secret,
                );
                const existing = await deps.read(ticket);
                if (
                  cookie !== ticket ||
                  existing?.h !== h ||
                  existing.mode !== mode ||
                  existing.state !== "pending"
                )
                  throw new APIError("CONFLICT", {
                    message: "Start a new sign-in",
                  });
              }
              await ctx.setSignedCookie(
                ticketCookie,
                ticket,
                ctx.context.secret,
                {
                  httpOnly: true,
                  sameSite: "lax",
                  secure:
                    ctx.context.options.advanced?.useSecureCookies ?? false,
                  path: "/",
                  maxAge: 600,
                },
              );
              return ctx.json({ started: true });
            },
          ),
          claimPopupHandoff: createAuthEndpoint(
            "/popup-handoff/claim",
            {
              method: "POST",
              body: z
                .object({
                  ticket: ticketSchema,
                  secret: z.string().regex(/^[a-f0-9]{32}$/),
                })
                .strict(),
            },
            async (ctx) => {
              if (!(await deps.allowed(ctx.headers ?? new Headers())))
                throw new APIError("TOO_MANY_REQUESTS", {
                  message: "Try again shortly",
                });
              const result = await deps.claim(ctx.body.ticket, ctx.body.secret);
              if (result.kind === "missing") throw new APIError("NOT_FOUND");
              if (result.kind === "forbidden") throw new APIError("FORBIDDEN");
              if (result.kind === "pending") {
                ctx.setStatus(202);
                return ctx.json({ pending: true });
              }
              if (result.kind !== "bound") throw new APIError("BAD_REQUEST");
              if (result.value.state === "error")
                return ctx.json({
                  error: safeError(result.value.error ?? null),
                });
              if (result.value.mode === "first-party")
                return ctx.json({ done: true });
              const token = result.value.token;
              if (!token) throw new APIError("BAD_REQUEST");
              return ctx.json({
                token: `${token}.${await makeSignature(token, ctx.context.secret)}`,
              });
            },
          ),
        }
      : undefined,
    hooks: {
      before: deps
        ? [
            {
              matcher: (ctx) => ctx.path === "/sign-in/social",
              handler: createAuthMiddleware(async (ctx) => {
                const ticket = await ctx.getSignedCookie(
                  ticketCookie,
                  ctx.context.secret,
                );
                if (
                  !ticket ||
                  !ticketSchema.safeParse(ticket).success ||
                  ctx.body?.idToken
                )
                  throw new APIError("BAD_REQUEST", {
                    message: "Open the sign-in confirmation first",
                  });
                const value = await deps.read(ticket);
                if (!value || value.state !== "pending")
                  throw new APIError("BAD_REQUEST", {
                    message: "Start a new sign-in",
                  });
                await addOAuthServerContext({
                  popupTicket: ticket,
                  popupHash: value.h,
                  popupMode: value.mode,
                  popupProvider: ctx.body.provider,
                });
                const done = `/auth/popup/done?ticket=${ticket}`;
                if (
                  ctx.body.callbackURL !== done ||
                  ctx.body.errorCallbackURL !== done
                )
                  throw new APIError("BAD_REQUEST", {
                    message:
                      "Another sign-in popup replaced this request. Close it and try again.",
                  });
                ctx.body.callbackURL = done;
                ctx.body.errorCallbackURL = done;
                ctx.body.newUserCallbackURL = done;
              }),
            },
            {
              matcher: (ctx) => !!ctx.path?.startsWith("/callback/"),
              handler: createAuthMiddleware(async (ctx) => {
                const previous = await ctx.getSignedCookie(
                  ctx.context.authCookies.sessionToken.name,
                  ctx.context.secret,
                );
                if (previous) {
                  const prior =
                    await ctx.context.internalAdapter.findSession(previous);
                  if (
                    prior &&
                    (prior.session as { scope?: string }).scope ===
                      "first-party" &&
                    prior.session.expiresAt > new Date()
                  )
                    (ctx.context as PriorContext)[oldCookie] = previous;
                }
              }),
            },
          ]
        : undefined,
      after: [
        ...(deps
          ? [
              {
                matcher: (ctx: { path?: string }) =>
                  ctx.path === "/sign-in/social",
                handler: createAuthMiddleware(async (ctx) => {
                  const flow = await getOAuthState();
                  const ticket = flow?.serverContext?.popupTicket;
                  const result = ctx.context.returned as
                    { url?: unknown } | undefined;
                  if (
                    typeof ticket !== "string" ||
                    typeof result?.url !== "string"
                  )
                    return;
                  const state = new URL(result.url).searchParams.get("state");
                  if (!state) throw new APIError("BAD_REQUEST");
                  // Only a callback for this provider and this issued state can
                  // report a failure that occurred before SDK state validation.
                  const name = callbackCookie(ctx.body.provider, state);
                  // Cookie signatures cover their value, so include the flow
                  // name in the signed payload as well as the cookie name.
                  await ctx.setSignedCookie(
                    name,
                    name + "." + ticket,
                    ctx.context.secret,
                    {
                      httpOnly: true,
                      sameSite: "lax",
                      secure: true,
                      path: "/api/auth/callback/" + ctx.body.provider,
                      maxAge: 600,
                    },
                  );
                }),
              },
              {
                matcher: (ctx: { path?: string }) =>
                  !!ctx.path?.startsWith("/callback/"),
                handler: createAuthMiddleware(async (ctx) => {
                  // POST callbacks are first redirected to the canonical GET.
                  if (ctx.method !== "GET") return;
                  const state = await getOAuthState();
                  const trusted = state?.serverContext;
                  const trustedTicket =
                    typeof trusted?.popupTicket === "string" &&
                    ticketSchema.safeParse(trusted.popupTicket).success
                      ? trusted.popupTicket
                      : null;
                  const provider = ctx.params?.id;
                  const incoming = ctx.query?.state;
                  const cookieName =
                    typeof provider === "string" &&
                    typeof incoming === "string" &&
                    incoming.length <= 256
                      ? callbackCookie(provider, incoming)
                      : null;
                  const signed = cookieName
                    ? await ctx.getSignedCookie(cookieName, ctx.context.secret)
                    : null;
                  const fallback =
                    cookieName && signed && signed.startsWith(cookieName + ".")
                      ? signed.slice(cookieName.length + 1)
                      : null;
                  if (cookieName && fallback)
                    ctx.setCookie(cookieName, "", {
                      path: "/api/auth/callback/" + provider,
                      maxAge: 0,
                      httpOnly: true,
                      sameSite: "lax",
                      secure: true,
                    });
                  const ticket =
                    trustedTicket ??
                    (fallback && ticketSchema.safeParse(fallback).success
                      ? fallback
                      : null);
                  const created = ctx.context.newSession;
                  const previous = (ctx.context as PriorContext)[oldCookie];
                  let isolate = trusted?.popupMode === "embedded" && !!created;
                  let discardedFirstParty = false;
                  let embeddedToken: string | undefined;
                  let bound = false;
                  try {
                    const location =
                      ctx.context.responseHeaders?.get("location");
                    const callbackError = location
                      ? new URL(location, ctx.context.baseURL).searchParams.get(
                          "error",
                        )
                      : null;
                    if (callbackError) {
                      // The SDK can recover an error URL before authenticating
                      // state. Only advertise a ticket once its association is proven.
                      ctx.setHeader(
                        "location",
                        "/auth/popup/done?error=" + safeError(callbackError),
                      );
                    }
                    if (!ticket) return;
                    const value = await deps.read(ticket);
                    if (trustedTicket && value?.mode === "embedded" && created)
                      isolate = true;
                    if (!value || value.state !== "pending") return;
                    if (
                      trustedTicket &&
                      (trusted?.popupHash !== value.h ||
                        trusted?.popupMode !== value.mode ||
                        (trusted?.popupProvider !== undefined &&
                          trusted.popupProvider !== provider))
                    )
                      return;
                    if (callbackError) {
                      const recorded = await deps.bind(ticket, value, {
                        ...value,
                        state: "error",
                        error: safeError(callbackError),
                      });
                      if (recorded)
                        ctx.setHeader(
                          "location",
                          `/auth/popup/done?ticket=${ticket}&error=${safeError(callbackError)}`,
                        );
                      return;
                    }
                    if (!trustedTicket || !created) return;
                    if (value.mode === "first-party") {
                      await deps.bind(ticket, value, {
                        ...value,
                        state: "done",
                      });
                      return;
                    }
                    const session =
                      await ctx.context.internalAdapter.createSession(
                        created.user.id,
                        false,
                        { scope: "embedded" },
                        true,
                      );
                    if (!session) throw new APIError("INTERNAL_SERVER_ERROR");
                    embeddedToken = session.token;
                    // Finish revoking the temporary credential before the drawer can claim its token.
                    if (created.session.token !== previous) {
                      await ctx.context.internalAdapter.deleteSession(
                        created.session.token,
                      );
                      discardedFirstParty = true;
                    }
                    bound = await deps.bind(ticket, value, {
                      ...value,
                      state: "done",
                      token: embeddedToken,
                    });
                  } finally {
                    if (isolate && created) {
                      // Leave the browser's first-party cookie untouched, including its lifetime.
                      // The SDK accumulates callback, middleware and redirect headers separately.
                      (ctx.context as PriorContext)[isolatedCallback] = true;
                      const returned = ctx.context.returned;
                      stripAuthCookies(
                        ctx.context.authCookies,
                        ctx.responseHeaders,
                        ctx.context.responseHeaders,
                        returned instanceof APIError &&
                          returned.headers instanceof Headers
                          ? returned.headers
                          : undefined,
                      );
                      try {
                        if (embeddedToken && !bound)
                          await ctx.context.internalAdapter.deleteSession(
                            embeddedToken,
                          );
                      } finally {
                        if (
                          !discardedFirstParty &&
                          created.session.token !== previous
                        )
                          await ctx.context.internalAdapter.deleteSession(
                            created.session.token,
                          );
                      }
                    }
                  }
                }),
              },
            ]
          : []),
        {
          matcher: () => true,
          handler: createAuthMiddleware(async (ctx) => {
            const session = ctx.context.newSession ?? ctx.context.session;
            const embedded =
              (session?.session as { scope?: string } | undefined)?.scope ===
              "embedded";
            const headers = ctx.context.responseHeaders;
            if (!headers) return;
            if (!embedded) {
              headers.delete("set-auth-token");
              const exposed = headers
                .get("access-control-expose-headers")
                ?.split(",")
                .map((x) => x.trim())
                .filter((x) => x.toLowerCase() !== "set-auth-token" && x);
              if (exposed?.length)
                headers.set(
                  "access-control-expose-headers",
                  exposed.join(", "),
                );
              else headers.delete("access-control-expose-headers");
            }
            if (
              embedded ||
              (ctx.context as PriorContext)[isolatedCallback] ||
              ctx.headers?.get("x-feedbackland-scope") === "embedded" ||
              ctx.headers?.has("authorization")
            ) {
              stripAuthCookies(
                ctx.context.authCookies,
                ctx.responseHeaders,
                headers,
              );
            }
          }),
        },
      ],
    },
  };
}
