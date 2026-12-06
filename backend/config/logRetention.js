const MAX_RETENTION_DAYS = 3650;

const readRetentionDays = (key, fallback, minimum = 1) => {
  const raw = process.env[key];
  if (raw === undefined || raw.trim() === "") return fallback;
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(`${key} must be a whole number of days.`);
  }

  const days = Number(raw);
  if (!Number.isSafeInteger(days) || days < minimum || days > MAX_RETENTION_DAYS) {
    throw new Error(
      `${key} must be between ${minimum} and ${MAX_RETENTION_DAYS} days.`
    );
  }
  return days;
};

const adminActivityDays = readRetentionDays(
  "ADMIN_ACTIVITY_LOG_RETENTION_DAYS",
  30
);
const securityLogDays = readRetentionDays("SECURITY_LOG_RETENTION_DAYS", 180, 180);
const dashboardVisibleDays = readRetentionDays(
  "DASHBOARD_LOG_VISIBLE_DAYS",
  30
);

if (dashboardVisibleDays > adminActivityDays || dashboardVisibleDays > securityLogDays) {
  throw new Error(
    "DASHBOARD_LOG_VISIBLE_DAYS cannot exceed either log retention period."
  );
}

const getCutoffDate = (days, now = Date.now()) =>
  new Date(now - days * 24 * 60 * 60 * 1000);

module.exports = {
  adminActivityDays,
  dashboardVisibleDays,
  getCutoffDate,
  readRetentionDays,
  securityLogDays,
};
