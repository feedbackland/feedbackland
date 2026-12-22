import React from "react";
import { createRoot } from "react-dom/client";
import { FeedbackButton } from "feedbackland-react";

const root = createRoot(document.querySelector("#widgets"));
const status = document.querySelector('[role="status"]');
document.querySelector("form").addEventListener("submit", (event) => {
  event.preventDefault();
  const raw = document.querySelector("#origin").value.trim();
  let board;
  try {
    board = new URL(raw);
  } catch {
    board = null;
  }
  if (
    !board ||
    board.protocol !== "https:" ||
    ![board.origin, board.origin + "/"].includes(raw) ||
    board.origin === location.origin
  ) {
    root.render(null);
    status.textContent =
      "Enter another site's HTTPS origin without credentials or a path.";
    return;
  }
  status.textContent = "Testing " + board.origin;
  root.render(
    ["drawer", "popover"].map((widget) =>
      React.createElement(FeedbackButton, {
        widget,
        key: widget,
        url: board.origin,
        text: "Open " + widget,
      }),
    ),
  );
});
