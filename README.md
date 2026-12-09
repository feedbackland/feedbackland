<div align="center">

# Feedbackland

**Self-hosted user feedback: an embeddable widget, a feedback board, and AI-powered insights.**

<p>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <a href="https://www.npmjs.com/package/feedbackland-react"><img alt="npm" src="https://img.shields.io/npm/v/feedbackland-react?color=blue&label=widget"></a>
</p>

<p>
  <a href="SELFHOSTING.md">Get started</a> ·
  <a href="feedbackland-react/README.md">Widget docs</a>
</p>

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/homepage_dark_mode.png">
  <img src="screenshots/homepage_light_mode.png" alt="A Feedbackland feedback board, where users post, upvote, and comment">
</picture>

## Run it yourself

> **Implementation status** — P09 includes setup, sign-in and recovery, comments,
> voting, administration, PostgreSQL-backed attachments, moderation and draft improvements.
> Board and admin search work without a provider key. A verified embedding model enables
> semantic search, automatic indexing and an operator-controlled rebuild.
> By default, board and Activity search can ask Gemini Hydrogen for related
> terms when the embedding finds borderline matches. The query is the only
> user content sent to OpenRouter during search. Feedbackland checks the terms
> against posts and comments locally. This uses at most one extra request per
> new search under the board's daily AI allowance. If the check is unavailable,
> search uses its existing matches. Administrators can turn the check off in
> **Admin → Settings → AI → Advanced settings and privacy**.
> This branch is a development milestone. Use only a new disposable database.
> See the [contributor checks](SELFHOSTING.md#run-it-with-docker).

Feedbackland is self-hosted. You run it, you own the data, and it needs one
thing: a Postgres database.

**Click a button** — no terminal, no Docker, nothing to install:

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/feedbackland/feedbackland)

**Or run it with Docker**, if you'd rather:

```bash
curl -fsSL -o compose.yml https://raw.githubusercontent.com/feedbackland/feedbackland/main/compose.yml
docker compose up
```

Setup asks for its one-time code, your product's name, your name, your email
and a password. The generated code is in the private startup log.

[Full instructions →](SELFHOSTING.md)

## The widget

One component, one prop, added to your app in 30 seconds:

```bash
npm install feedbackland-react
```

```tsx
import { FeedbackButton } from "feedbackland-react";

<FeedbackButton url="https://feedback.yourcompany.com" />;
```

That's the whole integration. It opens your full board in a slide-in drawer, or
a lightweight popover form. Style the button or bring your own.
[Widget docs →](feedbackland-react/README.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/widget_opened_dark_mode.png">
  <img src="screenshots/widget_opened_light_mode.png" alt="The Feedbackland widget opened as a drawer inside an app">
</picture>

## AI insights

Insights and Ask AI are planned for later milestones. P07 adds the server-side
OpenRouter client, privacy settings and request accounting that those features
will use. The board runs without an API key. [AI configuration](SELFHOSTING.md#ai-configuration-in-this-development-milestone)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/insights_dark_mode.png">
  <img src="screenshots/insights_light_mode.png" alt="Ranked insights generated from feedback posts">
</picture>

## Open source, and yours

- **MIT-licensed** — free for any and all purposes.
- **No hosted account required, no telemetry or phone-home.** There is no Feedbackland
  service; there is only your instance.
- **One `pg_dump` takes everything** — posts, comments, accounts and images —
  so moving or leaving is a restore away.

## License

[MIT](LICENSE)
