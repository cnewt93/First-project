import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

const APP_KEY = "testappkey123abc";
const APP_SECRET = "testappsecret456def";
const REFRESH_TOKEN = "FAKE-refresh-token-0123456789abcdefABCDEF";
process.env.DROPBOX_APP_KEY = APP_KEY;
process.env.DROPBOX_APP_SECRET = APP_SECRET;
process.env.DROPBOX_REFRESH_TOKEN = REFRESH_TOKEN;

const { download, listPdfs } = await import("../src/lib/dropbox.ts");

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Answers the token endpoint with `token`, and every other call with `api`. */
function mockDropbox(token, api = () => json(200, { entries: [], cursor: "c", has_more: false })) {
  globalThis.fetch = async (url) => (String(url).endsWith("/oauth2/token") ? token() : api(String(url)));
}

const signedIn = () => json(200, { access_token: "sl.FAKEaccess0123456789", expires_in: 14400 });

async function errorFrom(promise) {
  try {
    await promise;
  } catch (error) {
    return error.message;
  }
  assert.fail("expected the call to fail");
}

beforeEach(() => {
  delete globalThis.dropboxToken;
});

test("invalid_grant names the refresh token", async () => {
  mockDropbox(() => json(400, { error: "invalid_grant", error_description: "refresh token is malformed" }));
  const message = await errorFrom(listPdfs("/G3 COAs"));
  assert.match(message, /^The Dropbox refresh token isn't valid\. Make a new one with token_access_type=offline/);
  assert.match(message, /DROPBOX_REFRESH_TOKEN/);
  assert.match(message, /\(400: invalid_grant\)/);
  assert.match(message, /refresh token is malformed/);
});

test("invalid_client and unauthorized_client name the app key and secret", async () => {
  for (const code of ["invalid_client", "unauthorized_client"]) {
    delete globalThis.dropboxToken;
    mockDropbox(() => json(400, { error: code, error_description: "Invalid client_id or client_secret" }));
    const message = await errorFrom(listPdfs("/G3 COAs"));
    assert.match(message, /^Dropbox doesn't recognise the app key and secret together\./);
    assert.match(message, /DROPBOX_APP_KEY and DROPBOX_APP_SECRET/);
    assert.match(message, new RegExp(`\\(400: ${code}\\)`));
  }
});

test("an unknown token error keeps the status and code", async () => {
  mockDropbox(() => json(400, { error: "invalid_request" }));
  assert.equal(await errorFrom(listPdfs("/G3 COAs")), "Dropbox refused the saved sign-in (400: invalid_request).");

  delete globalThis.dropboxToken;
  mockDropbox(() => new Response("upstream error", { status: 503 }));
  assert.equal(await errorFrom(listPdfs("/G3 COAs")), "Dropbox refused the saved sign-in (503).");
});

test("token-like strings and sent values in error_description are not echoed", async () => {
  mockDropbox(() =>
    json(400, {
      error: "invalid_grant",
      error_description: `bad token ${REFRESH_TOKEN} for ${APP_KEY} / ${APP_SECRET}, try sl.AbC123dEf456GhI789jKl0 ${"x".repeat(300)}`,
    }),
  );
  const message = await errorFrom(listPdfs("/G3 COAs"));
  for (const value of [REFRESH_TOKEN, APP_KEY, APP_SECRET, "sl.AbC123dEf456GhI789jKl0", "x".repeat(130)]) {
    assert.ok(!message.includes(value), `echoed ${value.slice(0, 12)}...`);
  }
  assert.match(message, /\[hidden\]/);
});

test("list_folder path/not_found names the folder", async () => {
  mockDropbox(signedIn, () => json(409, { error_summary: "path/not_found/..", error: { ".tag": "path" } }));
  assert.equal(await errorFrom(listPdfs("/G3 COAs")), "Folder /G3 COAs was not found in Dropbox.");
});

test("missing_scope names the scopes and asks for a new refresh token", async () => {
  mockDropbox(signedIn, () =>
    json(401, { error_summary: "missing_scope/..", error: { ".tag": "missing_scope", required_scope: "files.metadata.read" } }),
  );
  const message = await errorFrom(listPdfs("/G3 COAs"));
  assert.match(message, /\(401: missing_scope\/\.\.\)/);
  assert.match(message, /files\.metadata\.read and files\.content\.read/);
  assert.match(message, /new refresh token/);
});

test("download includes Dropbox's error_summary", async () => {
  mockDropbox(signedIn, () => json(409, { error_summary: "path/restricted_content/.." }));
  assert.equal(await errorFrom(download("/G3 COAs/a.pdf")), "Dropbox download failed (409: path/restricted_content/..).");
});
