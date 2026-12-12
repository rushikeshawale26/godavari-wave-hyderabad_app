const test = require("node:test");
const assert = require("node:assert/strict");
const { contactError, isStrongPassword } = require("../utils/formValidation");

test("new passwords require eight characters and all four categories", () => {
  assert.equal(isStrongPassword("Abcdef1!"), true);
  for (const value of ["Abcde1!", "abcdef1!", "ABCDEF1!", "Abcdefg!", "Abcdef1 ", null]) {
    assert.equal(isStrongPassword(value), false);
  }
});

test("contact details accept multilingual names and exactly ten mobile digits", () => {
  assert.equal(contactError("శ్రీ", "9876543210"), null);
  assert.equal(contactError("O'Neil", "0123456789"), null);
  for (const phone of ["123456789", "12345678901", "12345x7890", "+91 9876543210"]) {
    assert.ok(contactError("Anita", phone));
  }
  for (const name of [" ", "...", "Test123"]) {
    assert.ok(contactError(name, "9876543210"));
  }
});
