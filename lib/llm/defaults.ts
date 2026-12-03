import "server-only";
import { z } from "zod";
import { geminiHydrogen } from "./chat-model";

const model = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/);
export const optionsSchema = z
  .object({
    model,
    embeddingModel: model,
    privacy: z.enum(["deny", "zdr", "allow"]),
    vision: z.boolean(),
    searchMaxDistance: z.number().finite().min(0).max(2),
    checkSearchRelevance: z.boolean(),
    timeoutMs: z.number().int().min(1000).max(120000),
    dailyCallLimit: z.number().int().min(10).max(1_000_000),
  })
  .partial()
  .strict();
export type Options = Required<z.infer<typeof optionsSchema>>;
export const defaults: Options = {
  model: geminiHydrogen,
  embeddingModel: "openai/text-embedding-3-small",
  privacy: "deny",
  vision: true,
  searchMaxDistance: 0.55,
  checkSearchRelevance: false,
  timeoutMs: 15000,
  dailyCallLimit: 5000,
};
export const keySchema = z
  .string()
  .min(5)
  .max(2048)
  .regex(/^[\x21-\x7e]+$/);
export {
  outputTokens,
  inputBytes,
  type ChatFeature,
} from "../ai-request-limits";
export function privacyRouting(privacy: Options["privacy"]) {
  return privacy === "zdr"
    ? { data_collection: "deny", zdr: true }
    : { data_collection: privacy };
}
