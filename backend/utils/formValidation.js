const passwordMessage =
  "Use at least 8 characters with uppercase and lowercase letters, a number and a symbol.";

function isStrongPassword(value) {
  return typeof value === "string" && Array.from(value).length >= 8 &&
    /\p{Lu}/u.test(value) && /\p{Ll}/u.test(value) &&
    /[0-9]/.test(value) && /[\p{P}\p{S}]/u.test(value);
}

function contactError(name, phone) {
  if (!/\p{L}/u.test(name) || /\p{N}/u.test(name)) {
    return "Enter a name containing letters and no numbers.";
  }
  if (!/^[0-9]{10}$/.test(phone)) {
    return "Enter exactly 10 mobile digits without a country code or spaces.";
  }
  return null;
}

module.exports = { contactError, isStrongPassword, passwordMessage };
