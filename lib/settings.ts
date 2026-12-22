import "server-only";
import { embeddingsAvailable } from "./llm/embeddings";
import { cache } from "react";
import { connection } from "next/server";
import { headers } from "next/headers";
import { createHash } from "node:crypto";
import { getSettingsQuery } from "../queries/get-settings";
import { getAppUrl } from "./app-url";
import type { PublicSettings } from "./public-settings";
import identity from "./build-identity.json";
import { getConfig } from "./config";
import { imageUrl } from "./images/path";
import { canImproveDraft } from "./llm/content-capabilities";
import { authCapabilities } from "./auth/discovery";
export type { PublicSettings } from "./public-settings";
export const buildIdentity = `${identity.artifactId}:${identity.architecture}`;
export async function publicSettings(
  requestHeaders: Headers,
): Promise<PublicSettings> {
  const settings = await getSettingsQuery();
  const origin = getAppUrl(requestHeaders);
  const auth = await authCapabilities();
  const payload = {
    platformTitle: settings.platformTitle,
    platformDescription: settings.platformDescription,
    logoUrl: settings.logoImageId ? imageUrl(settings.logoImageId) : null,
    allowIndexing: settings.allowIndexing,
    isSetupComplete: !!settings.setupCompletedAt,
    appUrl: origin.appUrl,
    appUrlInferred: origin.inferred,
    version: identity.version,
    buildIdentity,
    capabilities: {
      chat: !!settings.setupCompletedAt && (await canImproveDraft()),
      embeddings: !!settings.setupCompletedAt && (await embeddingsAvailable()),
      ...auth,
      maxImageBytes: getConfig().maxImageBytes,
    },
  } satisfies Omit<PublicSettings, "publicVersion">;
  return {
    ...payload,
    publicVersion: createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex"),
  };
}
export const getSettings = cache(async () => {
  await connection();
  return publicSettings(await headers());
});
