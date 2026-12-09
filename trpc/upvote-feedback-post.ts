import "server-only";
import { z } from "zod/v4";
import { userProcedure } from "@/lib/trpc";
import { upvoteFeedbackPostQuery } from "@/queries/upvote-feedback-post";

export const upvoteFeedbackPost = userProcedure
  .input(
    z.object({
      postId: z.uuid(),
      allowUndo: z.boolean().optional(),
      voted: z.boolean().optional(),
    }),
  )
  .mutation(
    async ({ input: { postId, allowUndo, voted }, ctx: { userId } }) => {
      try {
        return await upvoteFeedbackPostQuery({
          userId,
          postId,
          allowUndo,
          voted,
        });
      } catch (error) {
        throw error;
      }
    },
  );
