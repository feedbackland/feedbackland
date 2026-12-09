import "server-only";
import type { Migration } from "kysely/migration";
import * as m0001 from "./0001_init";
import * as m0002 from "./0002_password_recovery";
import * as m0003 from "./0003_ai_dispatch";
import * as m0004 from "./0004_moderation_coverage";
import * as m0005 from "./0005_insight_members";
import * as m0006 from "./0006_ai_onboarding";
import * as m0007 from "./0007_search_relevance";
import * as m0008 from "./0008_query_search";
import * as m0009 from "./0009_content_integrity";
import * as m0010 from "./0010_discussion_index";
import * as m0011 from "./0011_post_scoped_discussion_index";
export const migrations = {
  "0001_init": m0001,
  "0002_password_recovery": m0002,
  "0003_ai_dispatch": m0003,
  "0004_moderation_coverage": m0004,
  "0005_insight_members": m0005,
  "0006_ai_onboarding": m0006,
  "0007_search_relevance": m0007,
  "0008_query_search": m0008,
  "0009_content_integrity": m0009,
  "0010_discussion_index": m0010,
  "0011_post_scoped_discussion_index": m0011,
} satisfies Record<string, Migration>;
