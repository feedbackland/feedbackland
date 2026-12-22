import React from "react";
import ReactDOM from "react-dom/client";
import { FeedbackButton } from "./FeedbackButton";

const url = "http://localhost:3000";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <div style={{ width: "100vw", height: "100vh", background: "" }}>
      <FeedbackButton url={url} widget="drawer" />
      <FeedbackButton url={url} widget="popover" variant="outline" size="sm" />
    </div>
  </React.StrictMode>,
);
