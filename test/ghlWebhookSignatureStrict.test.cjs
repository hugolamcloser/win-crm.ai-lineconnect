const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");

const {
  verifyEd25519Signature,
  verifyGhlEd25519Signature,
  verifyGhlWebhookSignature
} = require("../dist/middleware/ghlWebhookSignature");

test("canonical Ed25519 Base64 signatures verify without changing signed bytes", () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const rawBody = Buffer.from('{"type":"INSTALL","appId":"synthetic"}', "utf8");
  const signature = crypto.sign(null, rawBody, privateKey).toString("base64");

  assert.equal(verifyEd25519Signature({ rawBody, signature, publicKey }), true);
  assert.equal(verifyEd25519Signature({ rawBody, signature: `sha256=${signature}`, publicKey }), true);
  assert.equal(verifyEd25519Signature({ rawBody: Buffer.from(`${rawBody}x`), signature, publicKey }), false);
});

test("Ed25519 decoder rejects illegal characters, whitespace, padding, and wrong length", () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const rawBody = Buffer.from("synthetic-raw-body", "utf8");
  const signature = crypto.sign(null, rawBody, privateKey).toString("base64");
  const wrongLength = Buffer.alloc(63, 0x41).toString("base64");

  for (const malformed of [
    `${signature.slice(0, 8)}!!${signature.slice(8)}`,
    ` ${signature}`,
    `${signature}\n`,
    signature.replace(/==$/, ""),
    `${signature}=`,
    wrongLength
  ]) {
    assert.equal(verifyEd25519Signature({ rawBody, signature: malformed, publicKey }), false, malformed);
  }
});

test("production wrappers fail closed for missing and malformed signatures while legacy selection remains available", () => {
  const rawBody = Buffer.from("synthetic-raw-body", "utf8");

  assert.equal(verifyGhlEd25519Signature({ rawBody }), false);
  assert.equal(verifyGhlEd25519Signature({ rawBody, ghlSignature: "AQ!!ID" }), false);
  assert.equal(verifyGhlWebhookSignature({ rawBody, ghlSignature: "AQ!!ID" }), false);
  assert.equal(verifyGhlWebhookSignature({ rawBody, legacySignature: "malformed" }), false);
});

test("HighLevel verifies signed callbacks with either rotation key", (t) => {
  const verificationKeys = new Map([
    ["MCowBQYDK2VwAyEAi2HR1srL4o18O8BRa7gVJY7G7bupbN3H9AwJrHCDiOg=", crypto.generateKeyPairSync("ed25519")],
    ["MCowBQYDK2VwAyEAzhX2Zu2n99HuGVhwjXS13e9gkypdaI/p6YN8XLpFLOY=", crypto.generateKeyPairSync("ed25519")]
  ]);
  const verify = crypto.verify;
  t.mock.method(crypto, "verify", (algorithm, body, key, signature) => {
    const publishedKey = crypto.createPublicKey(key).export({ format: "der", type: "spki" }).toString("base64");
    const testKey = verificationKeys.get(publishedKey);
    return testKey ? verify(algorithm, body, testKey.publicKey, signature) : false;
  });

  const rawBody = Buffer.from('{"type":"SMS","message":"test"}');
  for (const { privateKey } of verificationKeys.values()) {
    const ghlSignature = crypto.sign(null, rawBody, privateKey).toString("base64");
    assert.equal(verifyGhlWebhookSignature({ rawBody, ghlSignature }), true);
    assert.equal(verifyGhlEd25519Signature({ rawBody, ghlSignature }), true);
    assert.equal(
      verifyGhlWebhookSignature({ rawBody: Buffer.concat([rawBody, Buffer.from(" ")]), ghlSignature }),
      false
    );
  }
});
