import "server-only";

import { vote } from "./vote";

export async function upvoteCommentQuery({
  userId,
  commentId,
  allowUndo = true,
  voted,
}: {
  userId: string;
  commentId: string;
  allowUndo?: boolean;
  voted?: boolean;
}) {
  return vote("comment", commentId, userId, allowUndo, voted);
}
