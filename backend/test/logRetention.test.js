const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readRetentionDays } = require("../config/logRetention");

test("log retention environment values reject unsafe or malformed periods", () => {
  const key = "TEST_LOG_RETENTION_DAYS";
  const original = process.env[key];
  try {
    delete process.env[key];
    assert.equal(readRetentionDays(key, 30), 30);

    process.env[key] = "180";
    assert.equal(readRetentionDays(key, 30, 180), 180);

    for (const invalid of ["0", "179", "1.5", "-1", "3651", "many"]) {
      process.env[key] = invalid;
      assert.throws(() => readRetentionDays(key, 30, 180));
    }
  } finally {
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
  }
});
