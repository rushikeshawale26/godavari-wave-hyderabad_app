const fs = require("node:fs");
const path = require("node:path");
const nodemailer = require("nodemailer");
const {
  getEnvSource,
  refreshEmailEnvironment,
} = require("../config/loadEnv");

const LOGO_PATH = path.resolve(
  __dirname,
  "../../frontend/src/assets/brand/godavari-wave-logo.png"
);

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const templates = {
  shortlisted: {
    subject: (position) => `Your application has been shortlisted - ${position}`,
    message:
      "We are pleased to let you know that your application for the position listed below has been shortlisted. Our recruitment team will be in touch with the next steps.",
    heading: "You’ve been shortlisted",
  },
  interview_scheduled: {
    subject: (position) => `Interview invitation - ${position}`,
    message:
      "We are pleased to invite you to an interview. Please find the interview details below.",
    heading: "Interview invitation",
  },
  rescheduled: {
    subject: (position) => `Your interview has been rescheduled - ${position}`,
    message:
      "Please note that your interview has been rescheduled. The updated details are below.",
    heading: "Interview rescheduled",
  },
  cancelled: {
    subject: (position) => `Interview update - ${position}`,
    message:
      "We regret to inform you that your scheduled interview has been cancelled. Our recruitment team will contact you if a new time is arranged.",
    heading: "Interview cancelled",
  },
  selected: {
    subject: (position) => `Congratulations - ${position}`,
    message:
      "We are delighted to inform you that you have been selected for the position. Our HR team will contact you shortly to discuss the next steps.",
    heading: "Congratulations",
  },
  rejected: {
    subject: (position) => `An update on your application - ${position}`,
    message:
      "Thank you for your interest in joining Godavari Wave Technologies and for the time you invested in your application. After careful consideration, we will not be moving forward at this time. We wish you every success in your career.",
    heading: "Application update",
  },
  delivery_test: {
    subject: () => "Godavari Wave recruitment email delivery test",
    message:
      "This is an authorized test message to verify the recruitment email configuration. No application decision has been made.",
    heading: "Email delivery test",
  },
};

const getInterviewDetails = (interview = {}) => {
  interview = interview || {};
  const date = interview.date || "";
  const time = interview.time || "";
  let dateLabel = date;
  if (date) {
    const parsedDate = new Date(`${date}T12:00:00Z`);
    if (!Number.isNaN(parsedDate.getTime())) {
      dateLabel = new Intl.DateTimeFormat("en-IN", {
        dateStyle: "long",
        timeZone: "UTC",
      }).format(parsedDate);
    }
  }
  const timeZone = interview.timeZone || "Asia/Kolkata";
  const mode = {
    online: "Online",
    offline: "In person",
    telephonic: "Telephonic",
  }[interview.mode] || "";

  return [
    ["Date", dateLabel],
    ["Time", time ? `${time} (${timeZone})` : ""],
    ["Mode", mode],
    ["Location / meeting link", interview.location],
    ["Interviewer", interview.interviewerName],
  ].filter(([, value]) => value);
};

const renderInterviewDetails = (interview) => {
  const rows = getInterviewDetails(interview);
  if (!rows.length) return "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0;border:1px solid #dbe5f0;border-radius:10px;background:#f6f9fc;">${rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:10px 14px;color:#52647a;font-size:13px;width:38%;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:10px 14px;color:#142c4d;font-size:13px;font-weight:600;word-break:break-word;">${escapeHtml(value)}</td></tr>`
    )
    .join("")}</table>`;
};

const renderTemplate = ({ application, type, interview }) => {
  const template = templates[type];
  if (!template) throw new Error("Unsupported application email template");

  const logo = fs.existsSync(LOGO_PATH)
    ? '<img src="cid:godavari-wave-logo" width="190" alt="Godavari Wave Technologies" style="display:block;max-width:190px;height:auto;margin:0 auto 10px;">'
    : process.env.CAREERS_LOGO_URL
      ? `<img src="${escapeHtml(process.env.CAREERS_LOGO_URL)}" width="190" alt="Godavari Wave Technologies" style="display:block;max-width:190px;height:auto;margin:0 auto 10px;">`
      : `<div style="font-size:21px;font-weight:700;letter-spacing:.3px;color:#fff;">GODAVARI WAVE</div><div style="font-size:11px;letter-spacing:1.2px;color:#cfe3ff;">TECHNOLOGIES PVT. LTD.</div>`;
  const contactEmail =
    process.env.CAREERS_CONTACT_EMAIL || "hrgodavariwavetech@gmail.com";
  const contactPhone = process.env.CAREERS_CONTACT_PHONE || "";
  const companyWebsite = process.env.COMPANY_WEBSITE_URL || "";
  const subject = template.subject(application.position);
  const positionLabel =
    type === "shortlisted" ? "Shortlisted position" : "Applied position";
  const interviewDetails = renderInterviewDetails(interview || {});
  const customMessage = interview?.message
    ? `<div style="margin:20px 0;padding:14px 16px;border-left:3px solid #1684c8;background:#f2f7fc;color:#34465d;font-size:13px;line-height:1.7;white-space:pre-line;">${escapeHtml(interview.message)}</div>`
    : "";
  const contactLinks = [
    `<a href="mailto:${escapeHtml(contactEmail)}" style="color:#17659d;text-decoration:none;">${escapeHtml(contactEmail)}</a>`,
    contactPhone
      ? `<a href="tel:${escapeHtml(contactPhone)}" style="color:#17659d;text-decoration:none;">${escapeHtml(contactPhone)}</a>`
      : "",
    companyWebsite
      ? `<a href="${escapeHtml(companyWebsite)}" style="color:#17659d;text-decoration:none;">${escapeHtml(companyWebsite)}</a>`
      : "",
  ]
    .filter(Boolean)
    .join(" &nbsp;|&nbsp; ");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#edf2f7;font-family:Arial,Helvetica,sans-serif;color:#203047;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#fff;border-radius:14px;overflow:hidden;"><tr><td align="center" style="padding:26px 24px;background:#102b4e;">${logo}</td></tr><tr><td style="padding:30px 34px 18px;"><p style="margin:0 0 8px;color:#1684c8;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Careers at Godavari Wave</p><h1 style="margin:0 0 20px;color:#142c4d;font-size:24px;line-height:1.3;">${escapeHtml(template.heading)}</h1><p style="margin:0 0 14px;font-size:15px;line-height:1.7;">Dear ${escapeHtml(application.fullName)},</p><p style="margin:0;font-size:14px;line-height:1.8;">${escapeHtml(template.message)}</p><p style="margin:20px 0 0;padding:13px 15px;border-radius:9px;background:#f6f9fc;color:#34465d;font-size:13px;">${escapeHtml(positionLabel)}: <strong style="color:#142c4d;">${escapeHtml(application.position)}</strong></p>${interviewDetails}${customMessage}<p style="margin:22px 0 0;font-size:14px;line-height:1.8;">If you have any questions, please contact our HR team using the details below.</p><p style="margin:22px 0 0;font-size:14px;line-height:1.7;">Warm regards,<br><strong>Human Resources Department</strong><br>Godavari Wave Technologies Pvt. Ltd.</p></td></tr><tr><td style="padding:18px 34px;background:#f6f9fc;border-top:1px solid #e3eaf2;text-align:center;"><p style="margin:0 0 9px;color:#586b80;font-size:12px;line-height:1.7;">${contactLinks}</p><p style="margin:0;color:#7a899a;font-size:11px;line-height:1.6;">This is an official recruitment communication from Godavari Wave Technologies Pvt. Ltd.<br>Please do not reply with confidential personal or financial information.</p></td></tr></table></td></tr></table></body></html>`;

  return { subject, html };
};

const createEmailError = (code, message) => Object.assign(new Error(message), { code });

const isValidEmail = (email) =>
  typeof email === "string" &&
  email.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

const getCareerEmailConfig = () => {
  refreshEmailEnvironment();
  const provider = (process.env.EMAIL_PROVIDER || "smtp").trim().toLowerCase();
  const from =
    process.env.CAREERS_EMAIL_FROM?.trim() ||
    (provider === "smtp" ? process.env.SMTP_USER?.trim() : "");
  if (!["smtp", "resend"].includes(provider)) {
    throw createEmailError(
      "EMAIL_CONFIG_INVALID",
      "EMAIL_PROVIDER must be set to smtp or resend."
    );
  }
  if (!from) {
    throw createEmailError("EMAIL_CONFIG_MISSING", "CAREERS_EMAIL_FROM is required.");
  }
  const fromAddress = from.match(/<([^>]+)>/)?.[1] || from;
  if (!isValidEmail(fromAddress)) {
    throw createEmailError(
      "EMAIL_CONFIG_INVALID",
      "CAREERS_EMAIL_FROM must contain a valid sender email address."
    );
  }

  if (provider === "resend") {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) {
      throw createEmailError("EMAIL_CONFIG_MISSING", "RESEND_API_KEY is required when EMAIL_PROVIDER=resend.");
    }
    return { provider, from, fromAddress, apiKey };
  }

  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT);
  const user = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_PASS;
  const missing = [
    ["SMTP_HOST", host],
    ["SMTP_PORT", Number.isInteger(port) && port > 0 && port <= 65535],
    ["SMTP_USER", user],
    ["SMTP_PASS", typeof password === "string" && password.trim()],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length) {
    throw createEmailError(
      "EMAIL_CONFIG_MISSING",
      `Email configuration is incomplete: ${missing.join(", ")}.`
    );
  }
  if (host.toLowerCase() === "smtp.gmail.com" && port !== 587) {
    throw createEmailError(
      "EMAIL_CONFIG_INVALID",
      "Gmail SMTP requires SMTP_PORT=587 and STARTTLS."
    );
  }
  return {
    provider,
    from,
    fromAddress,
    host,
    port,
    user,
    password:
      host.toLowerCase() === "smtp.gmail.com"
        ? password.replace(/\s+/g, "")
        : password,
  };
};

const makeSmtpTransporter = (config) =>
  nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    requireTLS: config.port === 587,
    tls: { minVersion: "TLSv1.2" },
    auth: { user: config.user, pass: config.password },
  });

const getRuntimeName = () => {
  if (process.env.RENDER === "true" || process.env.RENDER_SERVICE_ID) {
    return "render";
  }
  return process.env.NODE_ENV === "production" ? "production" : "local";
};

const getProviderDiagnostics = (config) => ({
  provider: config.provider,
  runtime: getRuntimeName(),
  ...(config.provider === "smtp"
    ? {
        host: config.host,
        port: config.port,
        secure: config.port === 465,
        starttls: config.port === 587,
        authConfigured: Boolean(config.user && config.password),
        configSources: {
          provider: getEnvSource("EMAIL_PROVIDER"),
          from: getEnvSource("CAREERS_EMAIL_FROM"),
          host: getEnvSource("SMTP_HOST"),
          port: getEnvSource("SMTP_PORT"),
          user: getEnvSource("SMTP_USER"),
          password: getEnvSource("SMTP_PASS"),
        },
      }
    : {
        transport: "https",
        authConfigured: Boolean(config.apiKey),
        configSources: {
          provider: getEnvSource("EMAIL_PROVIDER"),
          from: getEnvSource("CAREERS_EMAIL_FROM"),
          apiKey: getEnvSource("RESEND_API_KEY"),
        },
      }),
});

const logProviderDiagnostic = (event, config, code) => {
  console.info(
    "[careers-email]",
    JSON.stringify({
      event,
      ...getProviderDiagnostics(config),
      ...(code ? { code } : {}),
    })
  );
};

const normalizeProviderError = (error) => {
  if (error.code === "EAUTH" || error.responseCode === 535) {
    return createEmailError(
      "EMAIL_AUTH_FAILED",
      "The email provider rejected the SMTP login. Verify SMTP_USER and SMTP_PASS; for Gmail, use a Google App Password."
    );
  }
  if (error.name === "AbortError" || error.code === "ETIMEDOUT") {
    return createEmailError(
      "EMAIL_PROVIDER_TIMEOUT",
      "The email provider timed out. Check the connection and retry."
    );
  }
  return createEmailError(
    "EMAIL_PROVIDER_FAILED",
    "The email provider could not accept this notification. Check the provider settings and retry."
  );
};

const requestResend = async (config, pathName, options = {}) => {
  let response;
  try {
    response = await fetch(`https://api.resend.com${pathName}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    throw normalizeProviderError(error);
  }
  return response;
};

const buildEmailContent = ({ application, type, interview }) => {
  const { subject, html } = renderTemplate({ application, type, interview });
  const interviewText = getInterviewDetails(interview)
    .map(([label, value]) => `${label}: ${value}`)
    .join("\n");
  return {
    subject,
    html,
    text: `Dear ${application.fullName},\n\n${templates[type].message}\n\n${type === "shortlisted" ? "Shortlisted position" : "Applied position"}: ${application.position}${interviewText ? `\n\n${interviewText}` : ""}${interview?.message ? `\n\n${interview.message}` : ""}\n\nRegards,\nHuman Resources Department\nGodavari Wave Technologies Pvt. Ltd.`,
  };
};

const sendCareerEmail = async ({ application, type, interview }) => {
  if (!isValidEmail(application?.email)) {
    throw createEmailError(
      "EMAIL_INVALID_CANDIDATE",
      "The candidate email address is invalid. Correct it before retrying."
    );
  }
  const config = getCareerEmailConfig();
  const content = buildEmailContent({ application, type, interview });
  const hasLogo = fs.existsSync(LOGO_PATH);
  logProviderDiagnostic("send_started", config);

  if (config.provider === "resend") {
    try {
      const attachments = hasLogo
        ? [
            {
              filename: "godavari-wave-logo.png",
              content: fs.readFileSync(LOGO_PATH).toString("base64"),
              content_id: "godavari-wave-logo",
            },
          ]
        : [];
      const response = await requestResend(config, "/emails", {
        method: "POST",
        body: JSON.stringify({
          from: config.from,
          to: [application.email.trim()],
          subject: content.subject,
          html: content.html,
          text: content.text,
          attachments,
        }),
      });
      if (!response.ok) {
        const message =
          response.status === 401 || response.status === 403
            ? "Resend rejected the API key. Verify RESEND_API_KEY and its sending permissions."
            : response.status === 422
              ? "Resend rejected the sender or email payload. Verify CAREERS_EMAIL_FROM and the sender domain."
              : `Resend could not accept the email (HTTP ${response.status}).`;
        throw createEmailError("EMAIL_PROVIDER_REJECTED", message);
      }
      let result;
      try {
        result = await response.json();
      } catch {
        throw createEmailError(
          "EMAIL_PROVIDER_REJECTED",
          "Resend returned an invalid acceptance response."
        );
      }
      if (typeof result.id !== "string" || !result.id) {
        throw createEmailError(
          "EMAIL_PROVIDER_REJECTED",
          "Resend did not confirm acceptance of the email."
        );
      }
      logProviderDiagnostic("provider_accepted", config);
      return {
        subject: content.subject,
        messageId: result.id,
        provider: "resend",
      };
    } catch (error) {
      const normalized = error.code?.startsWith("EMAIL_")
        ? error
        : normalizeProviderError(error);
      logProviderDiagnostic("send_failed", config, normalized.code);
      throw normalized;
    }
  }

  const transporter = makeSmtpTransporter(config);
  const attachments = hasLogo
    ? [{ filename: "godavari-wave-logo.png", path: LOGO_PATH, cid: "godavari-wave-logo" }]
    : [];
  try {
    const info = await transporter.sendMail({
      from: config.from,
      to: application.email.trim(),
      ...content,
      attachments,
    });
    const accepted = Array.isArray(info.accepted)
      ? info.accepted.some(
          (address) =>
            String(address).toLowerCase() === application.email.trim().toLowerCase()
        )
      : false;
    if (!accepted) {
      throw createEmailError(
        "EMAIL_PROVIDER_REJECTED",
        "The SMTP provider did not accept the candidate email address."
      );
    }
    logProviderDiagnostic("provider_accepted", config);
    return {
      subject: content.subject,
      messageId: info.messageId || "",
      provider: "smtp",
    };
  } catch (error) {
    const normalized = error.code?.startsWith("EMAIL_")
      ? error
      : normalizeProviderError(error);
    logProviderDiagnostic("send_failed", config, normalized.code);
    throw normalized;
  } finally {
    transporter.close?.();
  }
};

const verifyCareerEmailConfiguration = async () => {
  const config = getCareerEmailConfig();
  if (config.provider === "resend") {
    const response = await requestResend(config, "/domains");
    if (response.status === 403) {
      return {
        ...getProviderDiagnostics(config),
        provider: "resend",
        verified: false,
        authentication: "unverified",
        message:
          "Resend does not allow this API key to list domains. Sending permission is not verified; email delivery will be confirmed only when Resend accepts a notification.",
      };
    }
    if (!response.ok) {
      const message =
        response.status === 401
          ? "Resend rejected the API key. Verify RESEND_API_KEY."
          : `Resend verification failed (HTTP ${response.status}).`;
      throw createEmailError("EMAIL_PROVIDER_VERIFY_FAILED", message);
    }
    let result;
    try {
      result = await response.json();
    } catch {
      throw createEmailError(
        "EMAIL_PROVIDER_VERIFY_FAILED",
        "Resend returned an invalid domain verification response."
      );
    }
    if (!Array.isArray(result.data)) {
      throw createEmailError(
        "EMAIL_PROVIDER_VERIFY_FAILED",
        "Resend returned an invalid domain verification response."
      );
    }
    const senderDomain = config.fromAddress.split("@").pop().toLowerCase();
    const verified = result.data.some(
      (domain) =>
        typeof domain.name === "string" &&
        domain.name.toLowerCase() === senderDomain &&
        domain.status === "verified"
    );
    logProviderDiagnostic(
      verified ? "sender_domain_verified" : "sender_domain_unverified",
      config
    );
    return {
      ...getProviderDiagnostics(config),
      provider: "resend",
      verified,
      authentication: "api_key_verified",
      ...(!verified
        ? {
            message: `Verify the ${senderDomain} sender domain in Resend before sending candidate notifications.`,
          }
        : {}),
    };
  }

  const transporter = makeSmtpTransporter(config);
  try {
    await transporter.verify();
    logProviderDiagnostic("smtp_authentication_succeeded", config);
    return {
      ...getProviderDiagnostics(config),
      verified: true,
      authentication: "successful",
    };
  } catch (error) {
    const normalized = normalizeProviderError(error);
    logProviderDiagnostic("smtp_authentication_failed", config, normalized.code);
    throw normalized;
  } finally {
    transporter.close?.();
  }
};

module.exports = {
  getCareerEmailConfig,
  getProviderDiagnostics,
  isValidEmail,
  sendCareerEmail,
  templates,
  verifyCareerEmailConfiguration,
};
