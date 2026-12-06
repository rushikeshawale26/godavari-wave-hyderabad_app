const SecurityLog = require("../models/SecurityLog");

const SECURITY_EVENTS = Object.freeze({
  loginSuccess: {
    eventType: "admin_login_success",
    severity: "info",
    summary: "Administrator sign-in succeeded.",
  },
  loginFailure: {
    eventType: "admin_login_failure",
    severity: "warning",
    summary: "Administrator sign-in attempt failed.",
  },
  loginBlocked: {
    eventType: "admin_login_blocked",
    severity: "warning",
    summary: "Sign-in was blocked for an inactive administrator account.",
  },
});

const logSecurityEvent = async (eventName, admin = null) => {
  const event = SECURITY_EVENTS[eventName];
  if (!event) return false;

  try {
    await SecurityLog.create({
      ...event,
      actorId: eventName === "loginSuccess" ? admin?._id || null : null,
      actorUsername:
        eventName === "loginSuccess" ? admin?.username || "" : "",
    });
    return true;
  } catch (error) {
    console.error(
      "Failed to record security event:",
      error.code || "SECURITY_LOG_WRITE_FAILED"
    );
    return false;
  }
};

module.exports = { logSecurityEvent };
