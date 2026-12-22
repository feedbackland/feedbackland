import "server-only";

import { vote } from "./vote";

export async function upvoteFeedbackPostQuery({
  userId,
  postId,
  allowUndo = true,
  voted,
}: {
  userId: string;
  postId: string;
  allowUndo?: boolean;
  voted?: boolean;
}) {
  return vote("feedback", postId, userId, allowUndo, voted);
}
