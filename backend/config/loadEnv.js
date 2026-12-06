const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");

const envPath = path.resolve(__dirname, "../.env");
const relevantKeys = [
  "EMAIL_PROVIDER",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASS",
  "CAREERS_EMAIL_FROM",
  "RESEND_API_KEY",
];
const inheritedKeys = new Set(
  relevantKeys.filter((key) => Object.hasOwn(process.env, key))
);

const readFileValues = () => {
  try {
    return dotenv.parse(fs.readFileSync(envPath));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
};

let fileValues = readFileValues();
dotenv.config({ path: envPath, quiet: true });
const lastObservedValues = new Map(
  relevantKeys.map((key) => [key, process.env[key]])
);
const runtimeOverrides = new Map();

const refreshEmailEnvironment = () => {
  fileValues = readFileValues();
  for (const key of relevantKeys) {
    if (inheritedKeys.has(key)) continue;

    const currentValue = process.env[key];
    const fileValue = fileValues[key];
    if (currentValue !== lastObservedValues.get(key)) {
      if (currentValue === fileValue) runtimeOverrides.delete(key);
      else runtimeOverrides.set(key, currentValue);
    }

    if (!runtimeOverrides.has(key)) {
      if (fileValue === undefined) delete process.env[key];
      else process.env[key] = fileValue;
    }
    lastObservedValues.set(key, process.env[key]);
  }
};

const getEnvSource = (key) => {
  refreshEmailEnvironment();
  if (inheritedKeys.has(key)) return "process_environment";
  if (runtimeOverrides.has(key)) return "runtime_override";
  if (fileValues[key] !== undefined && process.env[key] === fileValues[key]) {
    return "backend_env";
  }
  if (process.env[key] !== undefined) return "runtime_override";
  return "unset";
};

module.exports = { getEnvSource, refreshEmailEnvironment };
