# Feedbackland for React

Open your self-hosted feedback board in a drawer or collect a short anonymous
message in a popover. **Widget 3.x works with server 1.x.** Install a board
first, then pass its root URL to the widget.

## Install

```bash
npm install feedbackland-react@^3
```

For an unpublished checkout, run `npm ci` and `npm pack -w feedbackland-react`
at the repository root. Install the resulting tarball in the consuming app.

```tsx
import { FeedbackButton } from "feedbackland-react";

export function BoardDrawer() {
  return <FeedbackButton url="https://feedback.yourcompany.com" />;
}

export function BoardPopover() {
  return <FeedbackButton url="https://feedback.yourcompany.com" widget="popover" />;
}
```

Use a client component in a React Server Components app. The drawer loads
the board in a sandboxed iframe and supports sign-in. The popover sends only
the message to the board. It never includes the host's session cookies.

The popover submits plain text. Line breaks, angle brackets and text such
as `&copy;` are preserved. The draft stays read-only while sending. If you
close the popover, reopen it to see the result. Only a creation response
with a post ID clears the draft.

If delivery is unconfirmed, check the board before resubmitting. A lost
response can follow a successful write. After five minutes without a
reply the widget stops waiting. Choose **Back to feedback** to edit or
copy your draft. The widget never retries a submission automatically.

## Configuration

| Prop | Meaning |
| --- | --- |
| `url` | Required HTTP(S) board origin. Paths, queries and fragments are ignored with a warning. |
| `widget` | `drawer` (default) or `popover` |
| `text` | Button label, defaults to “Feedback” |
| `variant` | `default`, `outline`, `secondary`, `ghost`, `link`, `destructive` or `unstyled` |
| `size` | `default`, `sm`, `lg`, `icon`, `icon-sm` or `icon-lg` |
| `className` | Extra button classes |
| `children` | Replaces the label. With `asChild` supply one element that accepts a ref and click handler. |

```tsx
<FeedbackButton url="https://feedback.example.com" asChild>
  <button type="button">Suggest an improvement</button>
</FeedbackButton>
```

Use HTTPS for both the site and board. Loopback HTTP addresses work for
local development. If the host uses a content security policy, permit the
board origin in `frame-src` and `connect-src`. Allow popup windows for
sign-in. Restrict board configuration to origins you control.

A configuration error means the URL is missing, malformed, contains credentials
or would cause mixed content. If the server is waking up, wait or use **Try
again**. **Open in new tab** takes you to the full board. Rate limits and the
board's daily budget can temporarily pause submissions.

## Migrating from 2.x

Replace `platformId` with `url`. Use the root origin without a board path.
There is no hosted fallback. Widget 2.11 and later 2.x versions can connect
to server 1.x with the root URL explicitly supplied and their existing ID
prop. Older versions are unsupported. Update the server first, then upgrade
the widget and test a drawer sign-in and a popover submission.

The 2.x popover can clear a reply that arrives within 100 milliseconds of
opening. Check the board before retrying if the form reappears immediately.
