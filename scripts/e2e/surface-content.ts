import assert from "node:assert/strict";
import { clean, textContent } from "../../lib/utils-server";
for (const label of [
  "planned fixed inset-0",
  "__proto__",
  "constructor",
  "<img src=x onerror=alert(1)>",
]) {
  const result = clean(
    `<span data-type="status" data-label="${label}">old</span>`,
  );
  assert.doesNotMatch(result, /data-label|class=|<img/);
  assert.equal(textContent(result).plainText, label);
}
assert.match(
  clean('<span data-type="status" data-label="planned">Planned</span>'),
  /data-label="planned"/,
);

// Keep the sanitizer, DOM traversal and plain-text conversion in agreement.
// The stored text also feeds search, moderation and the widget.
const image = "5be57813-2eec-481d-9469-bac8a7a809a8";
const mixed = textContent(
  "<p>New &amp; <strong>improved</strong><br>もう一度</p>" +
    "<ol><li>One</li><li>Café 😊</li></ol>" +
    '<p>Read <a href="/api/auth/google">here</a> and ' +
    '<a href="https://docs.example.test/hello">there</a>.</p>' +
    `<p>Logo <img src="/api/images/${image}" width="100" height="25"> for us</p>`,
);
assert.equal(
  mixed.plainText,
  "New & improved もう一度 1. One 2. Café 😊 Read here and there. Logo for us",
);
assert.deepEqual(mixed.imageIds, [image]);
assert(!mixed.content.includes("/api/auth/"));
assert(mixed.content.includes('href="https://docs.example.test/hello"'));
assert.deepEqual(textContent(mixed.content), mixed);
console.log(
  "surface content: status allowlist, stored HTML, links, images and text passed",
);
