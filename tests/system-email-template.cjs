const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, dependencies = {}, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, require: (name) => dependencies[name], URL, ...globals });
  return exports;
}

const template = load("src/lib/system-email-template.ts");

test("system alert email has branding, readable content and a safe action link", () => {
  const url = "https://rf-league-app.vercel.app/results?tab=league&fixture=1";
  const html = template.renderSystemEmail({
    subject: "Result awaiting review",
    text: `Hartley & Bexley <script> submitted a result.\n\nPlease review it.\n\nOpen Rack & Frame: ${url}`,
    actionUrl: url,
    actionLabel: "Review in Rack & Frame",
  });
  assert.match(html, /RACK &amp; FRAME/);
  assert.match(html, /Hartley &amp; Bexley &lt;script&gt;/);
  assert.ok(!html.includes("<script>"));
  assert.match(html, /Review in Rack &amp; Frame/);
  assert.match(html, /href="https:\/\/rf-league-app\.vercel\.app\/results\?tab=league&amp;fixture=1"/);
  assert.equal(html.split("Open Rack &amp; Frame:").length, 1);
});

test("unsafe URLs do not become email buttons", () => {
  const html = template.renderSystemEmail({ subject: "Alert", text: "Something changed.", actionUrl: "javascript:alert(1)" });
  assert.ok(!html.includes('href="javascript:'));
  assert.match(html, /Something changed/);
});

test("gateway preserves plain text and custom emails while styling default alerts", async () => {
  const payloads = [];
  const gateway = load("src/lib/email.ts", { "@/lib/system-email-template": template }, {
    process: { env: { RESEND_API_KEY: "test-key", EMAIL_FROM: "Rack & Frame <mail@example.test>" } },
    fetch: async (_url, request) => { payloads.push(JSON.parse(request.body)); return { ok: true }; },
  });
  await gateway.sendNotificationEmail({ to: "player@example.test", subject: "An update", text: "Match approved.", actionUrl: "https://example.test/results" });
  await gateway.sendNotificationEmail({ to: "player@example.test", subject: "Custom", text: "Plain version", html: "<p>Existing design</p>" });
  assert.equal(payloads[0].text, "Match approved.");
  assert.match(payloads[0].html, /RACK &amp; FRAME/);
  assert.equal(payloads[1].html, "<p>Existing design</p>");
});
