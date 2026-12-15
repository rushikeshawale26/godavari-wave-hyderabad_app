const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const JobOpening = require("../models/JobOpening");
const JobApplication = require("../models/JobApplication");
const {
  escapeRegex,
  formatDateKey,
  csvEscape,
  logAdminActivity,
} = require("../utils/adminHelpers");
const {
  RESUME_UPLOAD_DIR,
  deleteApplicationWithResume,
  resolveResumePath,
} = require("../utils/resumeFiles");
const {
  sendCareerEmail,
  templates: emailTemplates,
  verifyCareerEmailConfiguration,
} = require("../utils/careerEmail");

const JOB_TYPES = ["Full-time", "Part-time", "Internship", "Contract"];
const APPLICATION_STATUSES = [
  "new",
  "under_review",
  "shortlisted",
  "interview_scheduled",
  "selected",
  "rejected",
  "pending",
  "reviewed",
];
const normalizeApplicationStatus = (status) => {
  if (!status) return "new";
  if (status === "pending") return "new";
  if (status === "reviewed") return "under_review";
  return status;
};

const zonedDateTimeToUtc = (date, time, timeZone) => {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const wallTime = Date.UTC(year, month - 1, day, hour, minute);
  let timestamp = wallTime;
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = Object.fromEntries(
      formatter.formatToParts(new Date(timestamp)).map((part) => [part.type, part.value])
    );
    const representedWallTime = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute)
    );
    timestamp = wallTime - (representedWallTime - timestamp);
  }
  return new Date(timestamp);
};

const sanitizeInterview = (body, existingInterview, existingInterviewDate) => {
  const input = body.interview && typeof body.interview === "object"
    ? body.interview
    : {};
  const fallbackDate =
    typeof body.interviewDate === "string"
      ? body.interviewDate.slice(0, 10)
      : existingInterview?.date || "";
  const interview = {
    date: input.date || fallbackDate,
    time: input.time || existingInterview?.time || "10:00",
    timeZone: input.timeZone || existingInterview?.timeZone || "Asia/Kolkata",
    mode: input.mode || existingInterview?.mode || "online",
    location:
      input.location ??
      (existingInterview?.location ||
        (body.interviewDate ? "Details will be shared separately" : "")),
    interviewerName: input.interviewerName ?? existingInterview?.interviewerName ?? "",
    message: input.message ?? existingInterview?.message ?? "",
    scheduledBy: input.scheduledBy || "",
    updatedAt: new Date(),
  };
  if (!interview.date && existingInterviewDate) {
    interview.date = new Date(existingInterviewDate).toISOString().slice(0, 10);
  }

  const parsedInterviewDate = new Date(`${interview.date}T00:00:00Z`);
  if (
    typeof interview.date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(interview.date) ||
    Number.isNaN(parsedInterviewDate.getTime()) ||
    parsedInterviewDate.toISOString().slice(0, 10) !== interview.date
  ) {
    return { error: "A valid interview date is required" };
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(interview.time)) {
    return { error: "A valid interview time is required" };
  }
  if (!["online", "offline", "telephonic"].includes(interview.mode)) {
    return { error: "Interview mode must be online, offline, or telephonic" };
  }
  if (typeof interview.location !== "string" || !interview.location.trim()) {
    return { error: "An interview location or meeting link is required" };
  }
  for (const [field, maxLength] of [
    ["timeZone", 80],
    ["location", 500],
    ["interviewerName", 120],
    ["message", 2000],
  ]) {
    if (typeof interview[field] !== "string" || interview[field].length > maxLength) {
      return { error: `${field} must be a string of at most ${maxLength} characters` };
    }
  }
  let interviewDate;
  try {
    interviewDate = zonedDateTimeToUtc(
      interview.date,
      interview.time,
      interview.timeZone
    );
  } catch {
    return { error: "Choose a valid time zone" };
  }
  if (interviewDate <= new Date()) {
    return { error: "Interview date and time must be in the future" };
  }
  return { interview, interviewDate };
};

const sanitizeJobPayload = (body = {}, { creating = false } = {}) => {
  const fields = {};
  const textFields = [
    "title",
    "department",
    "location",
    "experience",
    "description",
    "qualifications",
  ];

  for (const field of textFields) {
    if (Object.hasOwn(body, field)) {
      if (typeof body[field] !== "string") {
        return { error: `${field} must be a string` };
      }
      fields[field] = body[field].trim();
    }
  }

  for (const requiredField of ["title", "department", "description"]) {
    if ((creating || Object.hasOwn(fields, requiredField)) && !fields[requiredField]) {
      return { error: `${requiredField} is required` };
    }
  }

  if (Object.hasOwn(body, "jobType")) {
    if (!JOB_TYPES.includes(body.jobType)) {
      return { error: `jobType must be one of: ${JOB_TYPES.join(", ")}` };
    }
    fields.jobType = body.jobType;
  }

  for (const listField of ["requirements", "responsibilities"]) {
    if (Object.hasOwn(body, listField)) {
      const raw = body[listField];
      if (typeof raw === "string") {
        fields[listField] = raw
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
      } else if (Array.isArray(raw)) {
        fields[listField] = raw
          .map((item) => (typeof item === "string" ? item.trim() : ""))
          .filter(Boolean);
      } else {
        return { error: `${listField} must be an array or newline-separated string` };
      }
    }
  }

  if (Object.hasOwn(body, "vacancies")) {
    const count = Number(body.vacancies);
    if (!Number.isInteger(count) || count < 1 || count > 500) {
      return { error: "vacancies must be an integer between 1 and 500" };
    }
    fields.vacancies = count;
  }

  if (Object.hasOwn(body, "deadline")) {
    if (body.deadline === null || body.deadline === "") {
      fields.deadline = null;
    } else {
      const parsed = new Date(body.deadline);
      if (Number.isNaN(parsed.getTime())) {
        return { error: "deadline must be a valid date" };
      }
      fields.deadline = parsed;
    }
  }

  if (Object.hasOwn(body, "isActive")) {
    if (typeof body.isActive !== "boolean") {
      return { error: "isActive must be a boolean" };
    }
    fields.isActive = body.isActive;
  }

  return { fields };
};

const listAdminJobs = async (req, res) => {
  try {
    const { q, department, jobType, status } = req.query;
    const filter = {};
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    if (department && department !== "all") {
      filter.department = new RegExp(`^${escapeRegex(String(department).trim())}$`, "i");
    }
    if (jobType && jobType !== "all") {
      filter.jobType = String(jobType).trim();
    }
    if (status === "active") {
      filter.isActive = true;
      filter.$or = [
        { deadline: null },
        { deadline: { $exists: false } },
        { deadline: { $gte: startOfToday } },
      ];
    } else if (status === "inactive") {
      filter.isActive = false;
    } else if (status === "expired") {
      filter.deadline = { $lt: startOfToday };
    }

    if (typeof q === "string" && q.trim()) {
      const regex = new RegExp(escapeRegex(q.trim().slice(0, 100)), "i");
      const textOr = [
        { title: regex },
        { department: regex },
        { location: regex },
        { description: regex },
      ];
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, { $or: textOr }];
        delete filter.$or;
      } else {
        filter.$or = textOr;
      }
    }

    const [jobs, appCountsAgg, distinctDepartments] = await Promise.all([
      JobOpening.find(filter).sort({ createdAt: -1 }).lean(),
      JobApplication.aggregate([
        { $group: { _id: { $toLower: "$position" }, count: { $sum: 1 } } },
      ]),
      JobOpening.distinct("department"),
    ]);

    const appCountMap = new Map(
      appCountsAgg.map((entry) => [entry._id, entry.count])
    );

    const enriched = jobs.map((job) => {
      const isExpired = Boolean(
        job.deadline && new Date(job.deadline) < startOfToday
      );
      return {
        ...job,
        _id: job._id.toString(),
        isExpired,
        applicationCount: appCountMap.get(job.title.toLowerCase()) || 0,
      };
    });

    return res.status(200).json({
      success: true,
      data: {
        jobs: enriched,
        departments: distinctDepartments.filter(Boolean).sort(),
      },
    });
  } catch (error) {
    console.error("List admin jobs failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to load job openings",
    });
  }
};

const createAdminJob = async (req, res) => {
  const { error: validationError, fields } = sanitizeJobPayload(req.body, {
    creating: true,
  });
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }

  try {
    const opening = await JobOpening.create(fields);
    void logAdminActivity({
      admin: req.admin,
      action: "job.created",
      targetType: "job",
      targetId: opening._id,
      summary: `Created job opening "${opening.title}" (${opening.department})`,
    });
    return res.status(201).json({
      success: true,
      message: "Job opening created successfully",
      data: { opening: { ...opening.toObject(), _id: opening._id.toString() } },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A job opening with this title already exists",
      });
    }
    console.error("Create admin job failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to create job opening",
    });
  }
};

const updateAdminJob = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: "Invalid job ID" });
  }

  const { error: validationError, fields } = sanitizeJobPayload(req.body);
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }
  if (Object.keys(fields).length === 0) {
    return res.status(400).json({
      success: false,
      message: "No valid fields supplied",
    });
  }

  try {
    const opening = await JobOpening.findByIdAndUpdate(id, fields, {
      returnDocument: "after",
      runValidators: true,
    }).lean();
    if (!opening) {
      return res.status(404).json({ success: false, message: "Job opening not found" });
    }
    void logAdminActivity({
      admin: req.admin,
      action: "job.updated",
      targetType: "job",
      targetId: id,
      summary: `Updated job opening "${opening.title}"`,
    });
    return res.status(200).json({
      success: true,
      message: "Job opening updated successfully",
      data: { opening: { ...opening, _id: opening._id.toString() } },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Another job opening already uses that title",
      });
    }
    console.error("Update admin job failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to update job opening",
    });
  }
};

const toggleAdminJobStatus = async (req, res) => {
  const { id } = req.params;
  const { isActive } = req.body || {};
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: "Invalid job ID" });
  }
  if (typeof isActive !== "boolean") {
    return res.status(400).json({
      success: false,
      message: "isActive boolean is required",
    });
  }

  try {
    const opening = await JobOpening.findByIdAndUpdate(
      id,
      { isActive },
      { returnDocument: "after", runValidators: true }
    ).lean();
    if (!opening) {
      return res.status(404).json({ success: false, message: "Job opening not found" });
    }
    void logAdminActivity({
      admin: req.admin,
      action: isActive ? "job.activated" : "job.deactivated",
      targetType: "job",
      targetId: id,
      summary: `${isActive ? "Activated" : "Deactivated"} job opening "${opening.title}"`,
    });
    return res.status(200).json({
      success: true,
      message: `Job opening ${isActive ? "activated" : "deactivated"} successfully`,
      data: { opening: { ...opening, _id: opening._id.toString() } },
    });
  } catch (error) {
    console.error("Toggle admin job status failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to change job opening status",
    });
  }
};

const deleteAdminJob = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: "Invalid job ID" });
  }

  try {
    const deleted = await JobOpening.findByIdAndDelete(id).lean();
    if (!deleted) {
      return res.status(404).json({ success: false, message: "Job opening not found" });
    }
    void logAdminActivity({
      admin: req.admin,
      action: "job.deleted",
      targetType: "job",
      targetId: id,
      summary: `Deleted job opening "${deleted.title}"`,
    });
    return res.status(200).json({
      success: true,
      message: "Job opening deleted successfully",
    });
  } catch (error) {
    console.error("Delete admin job failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to delete job opening",
    });
  }
};

const buildApplicationQuery = (queryParams = {}) => {
  const filter = {};
  const { q, status, position, dateFrom, dateTo } = queryParams;

  if (typeof status === "string" && status.trim() && status !== "all") {
    const s = status.trim().toLowerCase();
    if (s === "new") {
      filter.status = { $in: ["new", "pending"] };
    } else if (s === "under_review") {
      filter.status = { $in: ["under_review", "reviewed"] };
    } else if (s === "shortlisted") {
      filter.status = "shortlisted";
    } else if (APPLICATION_STATUSES.includes(s)) {
      filter.status = s;
    }
  }

  if (typeof position === "string" && position.trim() && position !== "all") {
    filter.position = new RegExp(`^${escapeRegex(position.trim())}$`, "i");
  }

  if (dateFrom || dateTo) {
    const range = {};
    if (typeof dateFrom === "string" && dateFrom.trim()) {
      const from = new Date(`${dateFrom.trim()}T00:00:00.000Z`);
      if (!Number.isNaN(from.getTime())) range.$gte = from;
    }
    if (typeof dateTo === "string" && dateTo.trim()) {
      const to = new Date(`${dateTo.trim()}T23:59:59.999Z`);
      if (!Number.isNaN(to.getTime())) range.$lte = to;
    }
    if (Object.keys(range).length > 0) filter.createdAt = range;
  }

  if (typeof q === "string" && q.trim()) {
    const regex = new RegExp(escapeRegex(q.trim().slice(0, 120)), "i");
    filter.$or = [
      { fullName: regex },
      { email: regex },
      { phone: regex },
      { position: regex },
      { education: regex },
    ];
  }

  return filter;
};

const listAdminApplications = async (req, res) => {
  try {
    const filter = buildApplicationQuery(req.query);
    const sort = req.query.sort === "oldest" ? { createdAt: 1 } : { createdAt: -1 };
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const skip = (page - 1) * limit;

    const [rawApps, total, distinctPositions, statusCounts] = await Promise.all([
      JobApplication.find(filter).sort(sort).skip(skip).limit(limit).lean(),
      JobApplication.countDocuments(filter),
      JobApplication.distinct("position"),
      JobApplication.aggregate([
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]),
    ]);
    const summary = {
      total: statusCounts.reduce((sum, entry) => sum + entry.count, 0),
      new: 0,
      under_review: 0,
      shortlisted: 0,
      interview_scheduled: 0,
      selected: 0,
      rejected: 0,
    };
    for (const entry of statusCounts) {
      const status = normalizeApplicationStatus(entry._id);
      if (Object.hasOwn(summary, status) && status !== "total") {
        summary[status] += entry.count;
      }
    }

    const applications = rawApps.map((app) => ({
      ...app,
      _id: app._id.toString(),
      status: normalizeApplicationStatus(app.status),
      hasResumeFile: Boolean(app.resumeFileName),
    }));

    return res.status(200).json({
      success: true,
      data: {
        applications,
        total,
        page,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        positions: distinctPositions.filter(Boolean).sort(),
        summary,
      },
    });
  } catch (error) {
    console.error("List admin applications failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to load job applications",
    });
  }
};

const exportApplicationsCsv = async (req, res) => {
  try {
    const filter = buildApplicationQuery(req.query);
    const apps = await JobApplication.find(filter).sort({ createdAt: -1 }).lean();

    const header = [
      "ID",
      "Full Name",
      "Email",
      "Phone",
      "Position",
      "Experience",
      "Education",
      "Status",
      "Interview Date",
      "Resume Link / File",
      "Applied At",
    ];
    const rows = apps.map((app) => [
      app._id.toString(),
      app.fullName,
      app.email,
      app.phone,
      app.position,
      app.experience || "",
      app.education || "",
      normalizeApplicationStatus(app.status),
      app.interviewDate ? new Date(app.interviewDate).toISOString().slice(0, 10) : "",
      app.resumeFileName || app.resumeUrl || "",
      app.createdAt ? new Date(app.createdAt).toISOString() : "",
    ]);

    const csvContent = [header, ...rows]
      .map((row) => row.map(csvEscape).join(","))
      .join("\r\n");

    const stamp = formatDateKey(new Date());
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="godavari-wave-applications-${stamp}.csv"`
    );
    return res.status(200).send(`\uFEFF${csvContent}`);
  } catch (error) {
    console.error("Export applications CSV failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to export applications CSV",
    });
  }
};

const presentApplication = (application) => ({
  ...application,
  _id: application._id.toString(),
  status: normalizeApplicationStatus(application.status),
  hasResumeFile: Boolean(application.resumeFileName),
});

const makeActivity = (action, message, admin) => ({
  action,
  message,
  performedBy: admin?.username || "System",
  createdAt: new Date(),
});

const getStatusActivity = (status) => {
  const entries = {
    under_review: ["application_reviewed", "Application reviewed."],
    shortlisted: ["candidate_shortlisted", "Candidate shortlisted."],
    interview_scheduled: ["interview_scheduled", "Interview scheduled."],
    selected: ["candidate_selected", "Candidate selected."],
    rejected: ["candidate_rejected", "Candidate rejected."],
  };
  return entries[status] || [
    "status_changed",
    `Application status changed to ${status.replaceAll("_", " ")}.`,
  ];
};

const sendTrackedNotification = async ({
  application,
  type,
  targetStatus,
  interview,
  interviewDate,
  req,
  statusMessage,
  allowPending = false,
}) => {
  const keySource = JSON.stringify({
    from: normalizeApplicationStatus(application.status),
    type,
    targetStatus,
    interview,
  });
  const key = crypto.createHash("sha256").update(keySource).digest("hex");
  let notificationId = new mongoose.Types.ObjectId();
  const template = emailTemplates[type];
  const notification = {
    _id: notificationId,
    key,
    type,
    targetStatus: targetStatus || "",
    status: "pending",
    recipient: application.email,
    subject: template.subject(application.position),
    interview: interview || null,
    createdAt: new Date(),
  };
  const statusEvent =
    type === "rescheduled"
      ? ["interview_rescheduled", "Interview rescheduled."]
      : type === "cancelled"
        ? ["interview_cancelled", "Interview cancelled."]
        : getStatusActivity(targetStatus);
  const statusActivity = statusMessage
    ? makeActivity(...statusEvent, req.admin)
    : null;
  const applicationUpdates = {};
  if (targetStatus) applicationUpdates.status = targetStatus;
  if (interview) {
    applicationUpdates.interview = interview;
    applicationUpdates.interviewDate = interviewDate;
  }
  const pendingActivity = makeActivity(
    "email_pending",
    `Email queued for ${type.replaceAll("_", " ")}.`,
    req.admin
  );
  const initialActivities = statusActivity
    ? [statusActivity, pendingActivity]
    : [pendingActivity];
  let reserved = await JobApplication.findOneAndUpdate(
    {
      _id: application._id,
      emailNotifications: { $not: { $elemMatch: { key } } },
    },
    {
      $set: applicationUpdates,
      $push: {
        emailNotifications: notification,
        activity: { $each: initialActivities },
      },
    },
    { returnDocument: "after", runValidators: true }
  ).lean();

  if (!reserved) {
    const existing = await JobApplication.findById(application._id).lean();
    const previousNotification = existing?.emailNotifications?.find(
      (entry) => entry.key === key
    );
    if (previousNotification?.status === "failed") {
      notificationId = previousNotification._id;
      reserved = await JobApplication.findOneAndUpdate(
        {
          _id: application._id,
          emailNotifications: {
            $elemMatch: { _id: notificationId, status: "failed" },
          },
        },
        {
          $set: {
            "emailNotifications.$.status": "pending",
            "emailNotifications.$.error": "",
            "emailNotifications.$.provider": "",
            "emailNotifications.$.providerMessageId": "",
            "emailNotifications.$.providerAcceptedAt": null,
            "emailNotifications.$.recipientDeliveryStatus": "unknown",
          },
          $push: {
            activity: makeActivity("email_pending", "Email retry started.", req.admin),
          },
        },
        { returnDocument: "after" }
      ).lean();
    }
    if (!reserved) {
      const error = new Error(
        "This email has already been sent or is currently being processed."
      );
      error.code = "DUPLICATE_EMAIL";
      throw error;
    }
  }

  // Status and pending notification are already committed together. Limit only
  // the HTTP wait, never cancel or restart an in-flight provider request.
  const deliveryTask = deliverNotification({ application, type, interview, notificationId, admin: req.admin });
  if (!allowPending) return deliveryTask;

  let timer;
  const pending = new Promise((resolve) => {
    timer = setTimeout(() => resolve({
      application: reserved,
      notificationId: notificationId.toString(),
      pending: true,
    }), 1000);
  });
  try {
    const result = await Promise.race([deliveryTask, pending]);
    if (result.pending) {
      deliveryTask.catch((error) => {
        console.error("Failed to record candidate email outcome:", notificationId, error.code);
      });
    }
    return result;
  } finally {
    clearTimeout(timer);
  }
};

const deliverNotification = async ({ application, type, interview, notificationId, admin }) => {
  let delivery;
  try {
    delivery = await sendCareerEmail({ application, type, interview });
  } catch (error) {
    console.error("Send candidate notification failed:", error.code || "EMAIL_PROVIDER_FAILED");
    const deliveryMessage =
      typeof error.message === "string" && error.message
        ? error.message
        : "The email provider could not accept this notification. Retry the email.";
    await JobApplication.updateOne(
      { _id: application._id, "emailNotifications._id": notificationId },
      {
        $set: {
          "emailNotifications.$.status": "failed",
          "emailNotifications.$.error": deliveryMessage,
        },
        $push: {
          activity: makeActivity(
            "email_failed",
            `Email to ${application.email} failed: ${deliveryMessage}`,
            admin
          ),
        },
      }
    );
    return {
      application: await JobApplication.findById(application._id).lean(),
      deliveryError: deliveryMessage,
      notificationId: notificationId.toString(),
    };
  }

  const set = {
    "emailNotifications.$[notification].status": "sent",
    "emailNotifications.$[notification].sentAt": new Date(),
    "emailNotifications.$[notification].subject": delivery.subject,
    "emailNotifications.$[notification].error": "",
    "emailNotifications.$[notification].provider": delivery.provider,
    "emailNotifications.$[notification].providerMessageId": delivery.messageId || "",
    "emailNotifications.$[notification].providerAcceptedAt": new Date(),
    "emailNotifications.$[notification].recipientDeliveryStatus": "unknown",
  };
  await JobApplication.updateOne(
    { _id: application._id, "emailNotifications._id": notificationId },
    {
      $set: set,
      $push: {
        activity: makeActivity(
          "email_sent",
          `Email accepted by the provider for ${application.email}.`,
          admin
        ),
      },
    },
    { arrayFilters: [{ "notification._id": notificationId }] }
  );
  return {
    application: await JobApplication.findById(application._id).lean(),
    deliveryError: null,
    notificationId: notificationId.toString(),
    provider: delivery.provider,
    providerAccepted: true,
    recipientDeliveryStatus: "unknown",
  };
};

const updateAdminApplication = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: "Invalid application ID" });
  }
  const body = req.body || {};
  const validStatuses = ["new", "under_review", "shortlisted", "interview_scheduled", "selected", "rejected"];
  const requestedStatus =
    typeof body.status === "string" ? body.status.trim().toLowerCase() : "";
  if (Object.hasOwn(body, "status") && !validStatuses.includes(requestedStatus)) {
    return res.status(400).json({
      success: false,
      message: `Status must be one of: ${validStatuses.join(", ")}`,
    });
  }

  try {
    const existingApplication = await JobApplication.findById(id).lean();
    if (!existingApplication) {
      return res.status(404).json({ success: false, message: "Application not found" });
    }

    const currentStatus = normalizeApplicationStatus(existingApplication.status);
    const nextStatus = requestedStatus || currentStatus;
    const statusChanged = nextStatus !== currentStatus;
    const hasInterviewInput =
      Object.hasOwn(body, "interview") || Object.hasOwn(body, "interviewDate");
    let interview;
    let interviewDate;
    if (nextStatus === "interview_scheduled" && (hasInterviewInput || !existingApplication.interviewDate)) {
      const result = sanitizeInterview(
        body,
        existingApplication.interview,
        existingApplication.interviewDate
      );
      if (result.error) {
        return res.status(400).json({ success: false, message: result.error });
      }
      interview = result.interview;
      interview.scheduledBy = req.admin?.username || "Admin";
      interviewDate = result.interviewDate;
    } else if (hasInterviewInput && requestedStatus !== "interview_scheduled") {
      return res.status(400).json({
        success: false,
        message: "Interview details can only be changed while scheduling an interview",
      });
    }

    const interviewChanged =
      Boolean(interview) &&
      [
        "date",
        "time",
        "timeZone",
        "mode",
        "location",
        "interviewerName",
        "message",
      ].some(
        (field) =>
          (interview[field] || "") !==
          (existingApplication.interview?.[field] || "")
      );
    const notificationType =
      nextStatus === "interview_scheduled"
        ? currentStatus === "interview_scheduled"
          ? "rescheduled"
          : "interview_scheduled"
        : ["shortlisted", "selected", "rejected"].includes(nextStatus) && statusChanged
          ? nextStatus
          : "";
    const shouldNotify =
      Boolean(notificationType) &&
      (statusChanged || (nextStatus === "interview_scheduled" && interviewChanged));

    if (shouldNotify) {
      try {
        const result = await sendTrackedNotification({
          application: existingApplication,
          allowPending: true,
          type: notificationType,
          targetStatus: nextStatus,
          interview,
          interviewDate,
          req,
          statusMessage: `Application status changed to ${nextStatus.replaceAll("_", " ")}.`,
        });
        const updated = result.application;
        void logAdminActivity({
          admin: req.admin,
          action: "application.updated",
          targetType: "application",
          targetId: id,
          summary: `Updated application for ${updated.fullName} (${updated.position}) to "${nextStatus}"`,
        });
        return res.status(200).json({
          success: true,
          message: result.pending
            ? "Application status saved. Candidate email pending."
            : result.deliveryError
              ? "Application status updated, but the candidate email failed."
              : "Application updated and candidate email accepted by the provider.",
          data: {
            application: presentApplication(updated),
            emailDelivery: {
              status: result.pending ? "pending" : result.deliveryError ? "failed" : "sent",
              notificationId: result.notificationId,
              warning: result.deliveryError,
              provider: result.provider || "",
              providerAccepted: Boolean(result.providerAccepted),
              recipientDeliveryStatus:
                result.recipientDeliveryStatus || "unknown",
            },
          },
        });
      } catch (error) {
        if (error.code === "DUPLICATE_EMAIL") {
          return res.status(409).json({
            success: false,
            message: error.message,
          });
        }
        return res.status(503).json({
          success: false,
          message:
            "The application was saved, but notification processing needs attention. Refresh the application and check its email delivery record.",
        });
      }
    }

    const updates = {};
    const activities = [];
    if (statusChanged) {
      updates.status = nextStatus;
      activities.push(makeActivity(...getStatusActivity(nextStatus), req.admin));
    }
    if (typeof body.note === "string" && body.note.trim()) {
      updates.$push = {
        notes: {
          text: body.note.trim().slice(0, 2000),
          addedBy: req.admin?.username || "Admin",
          createdAt: new Date(),
        },
      };
    }
    if (activities.length) updates.$push = { ...(updates.$push || {}), activity: { $each: activities } };
    if (Object.keys(updates).length === 0) {
      return res.status(200).json({
        success: true,
        message: "Application status is unchanged",
        data: { application: presentApplication(existingApplication) },
      });
    }
    const application = await JobApplication.findByIdAndUpdate(
      id,
      updates,
      { returnDocument: "after", runValidators: true }
    ).lean();
    if (statusChanged) {
      void logAdminActivity({
        admin: req.admin,
        action: "application.updated",
        targetType: "application",
        targetId: id,
        summary: `Updated application for ${application.fullName} (${application.position}) to "${nextStatus}"`,
      });
    }
    return res.status(200).json({
      success: true,
      message: "Application updated successfully",
      data: { application: presentApplication(application) },
    });
  } catch (error) {
    console.error("Update application failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to update application",
    });
  }
};

const getApplicationEmailStatus = async (req, res) => {
  const { id, notificationId } = req.params;
  if (![id, notificationId].every(value => mongoose.isObjectIdOrHexString(value))) {
    return res.status(400).json({ success: false, message: "Invalid application or email ID" });
  }
  const row = await JobApplication.findOne(
    { _id: id, "emailNotifications._id": notificationId },
    { "emailNotifications.$": 1 }
  ).lean();
  if (!row) return res.status(404).json({ success: false, message: "Notification not found" });
  res.set("Cache-Control", "no-store");
  return res.json({ success: true, data: { status: row.emailNotifications[0].status } });
};

const retryApplicationEmail = async (req, res) => {
  const { id, notificationId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(notificationId)) {
    return res.status(400).json({ success: false, message: "Invalid application or email ID" });
  }
  try {
    const application = await JobApplication.findOneAndUpdate(
      {
        _id: id,
        emailNotifications: { $elemMatch: { _id: notificationId, status: "failed" } },
      },
      {
        $set: {
          "emailNotifications.$.status": "pending",
          "emailNotifications.$.error": "",
          "emailNotifications.$.provider": "",
          "emailNotifications.$.providerMessageId": "",
          "emailNotifications.$.providerAcceptedAt": null,
          "emailNotifications.$.recipientDeliveryStatus": "unknown",
        },
        $push: {
          activity: makeActivity("email_pending", "Email retry started.", req.admin),
        },
      },
      { returnDocument: "after" }
    ).lean();
    if (!application) {
      return res.status(409).json({
        success: false,
        message: "This email is not in a retryable failed state.",
      });
    }
    const notification = application.emailNotifications.find(
      (entry) => entry._id.toString() === notificationId
    );
    const applyTargetStatus =
      notification.targetStatus &&
      normalizeApplicationStatus(application.status) !== notification.targetStatus;
    let delivery;
    try {
      delivery = await sendCareerEmail({
        application,
        type: notification.type,
        interview: notification.interview,
      });
    } catch (error) {
      console.error(
        "Retry candidate notification failed:",
        error.code || "EMAIL_PROVIDER_FAILED"
      );
      const deliveryMessage =
        typeof error.message === "string" && error.message
          ? error.message
          : "The email provider could not accept this notification. Retry the email.";
      await JobApplication.updateOne(
        { _id: id, "emailNotifications._id": notificationId },
        {
          $set: {
            "emailNotifications.$.status": "failed",
            "emailNotifications.$.error": deliveryMessage,
          },
          $push: {
            activity: makeActivity(
              "email_failed",
              `Email retry to ${notification.recipient} failed: ${deliveryMessage}`,
              req.admin
            ),
          },
        }
      );
      const updated = await JobApplication.findById(id).lean();
      return res.status(200).json({
        success: true,
        message: "Application remains updated, but email delivery failed.",
        data: {
          application: presentApplication(updated),
          emailDelivery: {
            status: "failed",
            warning: deliveryMessage,
            providerAccepted: false,
            recipientDeliveryStatus: "unknown",
          },
        },
      });
    }

    const set = {
      "emailNotifications.$[notification].status": "sent",
      "emailNotifications.$[notification].sentAt": new Date(),
      "emailNotifications.$[notification].subject": delivery.subject,
      "emailNotifications.$[notification].error": "",
      "emailNotifications.$[notification].provider": delivery.provider,
      "emailNotifications.$[notification].providerMessageId": delivery.messageId || "",
      "emailNotifications.$[notification].providerAcceptedAt": new Date(),
      "emailNotifications.$[notification].recipientDeliveryStatus": "unknown",
    };
    if (applyTargetStatus) set.status = notification.targetStatus;
    if (notification.interview) {
      set.interview = notification.interview;
      if (notification.interview.date && notification.interview.time) {
        set.interviewDate = zonedDateTimeToUtc(
          notification.interview.date,
          notification.interview.time,
          notification.interview.timeZone
        );
      }
    }
    await JobApplication.updateOne(
      { _id: id, "emailNotifications._id": notificationId },
      {
        $set: set,
        $push: {
          activity: {
            $each: [
              ...(applyTargetStatus
                ? [
                    makeActivity(...getStatusActivity(notification.targetStatus), req.admin),
                  ]
                : []),
              makeActivity("email_sent", `Email accepted by the provider for ${notification.recipient}.`, req.admin),
            ],
          },
        },
      },
      { arrayFilters: [{ "notification._id": notificationId }] }
    );
    const updated = await JobApplication.findById(id).lean();
    return res.status(200).json({
      success: true,
      message: "Email accepted by the provider",
      data: {
        application: presentApplication(updated),
        emailDelivery: {
          status: "sent",
          provider: delivery.provider,
          providerAccepted: true,
          recipientDeliveryStatus: "unknown",
        },
      },
    });
  } catch (error) {
    console.error(
      "Retry application email failed:",
      error.code || "APPLICATION_EMAIL_RETRY_FAILED"
    );
    return res.status(500).json({ success: false, message: "Unable to retry candidate email" });
  }
};

const cancelApplicationInterview = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: "Invalid application ID" });
  }
  try {
    const application = await JobApplication.findById(id).lean();
    if (!application) {
      return res.status(404).json({ success: false, message: "Application not found" });
    }
    if (normalizeApplicationStatus(application.status) !== "interview_scheduled") {
      return res.status(409).json({ success: false, message: "There is no scheduled interview to cancel" });
    }
    const interview = {
      ...(application.interview || {}),
      date:
        application.interview?.date ||
        (application.interviewDate
          ? new Date(application.interviewDate).toISOString().slice(0, 10)
          : ""),
      time: application.interview?.time || "10:00",
      timeZone: application.interview?.timeZone || "Asia/Kolkata",
      mode: application.interview?.mode || "online",
      location:
        application.interview?.location || "Details will be shared separately",
      cancelledAt: new Date(),
      scheduledBy: req.admin?.username || "Admin",
    };
    const result = await sendTrackedNotification({
      application,
      type: "cancelled",
      targetStatus: "under_review",
      interview,
      interviewDate: application.interviewDate,
      req,
      statusMessage: "Interview cancelled; application returned to Under Review.",
    });
    const updated = result.application;
    return res.status(200).json({
      success: true,
      message: result.deliveryError
        ? "Interview cancelled, but the candidate email failed."
        : "Interview cancelled and candidate email accepted by the provider.",
      data: {
        application: presentApplication(updated),
        emailDelivery: {
          status: result.deliveryError ? "failed" : "sent",
          notificationId: result.notificationId,
          warning: result.deliveryError,
          provider: result.provider || "",
          providerAccepted: Boolean(result.providerAccepted),
          recipientDeliveryStatus:
            result.recipientDeliveryStatus || "unknown",
        },
      },
    });
  } catch (error) {
    if (error.code === "DUPLICATE_EMAIL") {
      return res.status(409).json({ success: false, message: error.message });
    }
    console.error("Cancel application interview failed:", error.code || "APPLICATION_ERROR");
    return res.status(500).json({
      success: false,
      message: "Unable to complete interview cancellation. Refresh the application and check its current status.",
    });
  }
};

const verifyAdminCareerEmail = async (_req, res) => {
  try {
    const configuration = await verifyCareerEmailConfiguration();
    return res.status(200).json({
      success: true,
      message:
        configuration.message ||
        `${configuration.provider === "smtp" ? "SMTP connection" : "Resend API key and sender domain"} verified successfully.`,
      data: configuration,
    });
  } catch (error) {
    console.error(
      "Careers email verification failed:",
      error.code || "EMAIL_PROVIDER_VERIFY_FAILED"
    );
    return res.status(503).json({
      success: false,
      message:
        typeof error.message === "string"
          ? error.message
          : "Email provider verification failed. Check the backend email configuration.",
    });
  }
};

const downloadApplicationResume = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: "Invalid application ID" });
  }

  try {
    const application = await JobApplication.findById(id)
      .select("+resumeStoredPath resumeFileName resumeMimeType")
      .lean();

    if (!application || !application.resumeStoredPath) {
      return res.status(404).json({
        success: false,
        message: "No uploaded resume file found for this application",
      });
    }

    let resolvedPath;
    try {
      resolvedPath = resolveResumePath(application.resumeStoredPath);
    } catch {
      return res.status(403).json({ success: false, message: "Invalid file path" });
    }
    if (!fs.existsSync(resolvedPath)) {
      return res.status(404).json({
        success: false,
        message: "Uploaded resume file is missing from storage",
      });
    }

    const downloadName =
      application.resumeFileName || `resume-${id}${path.extname(resolvedPath)}`;
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Type",
      application.resumeMimeType || "application/octet-stream"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${downloadName.replace(/"/g, "")}"`
    );
    return res.sendFile(resolvedPath);
  } catch (error) {
    console.error("Download application resume failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to download resume",
    });
  }
};

const deleteAdminApplication = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: "Invalid application ID" });
  }

  try {
    const application = await deleteApplicationWithResume(JobApplication, id);
    if (!application) {
      return res.status(404).json({ success: false, message: "Application not found" });
    }

    void logAdminActivity({
      admin: req.admin,
      action: "application.deleted",
      targetType: "application",
      targetId: id,
      summary: `Deleted application from ${application.fullName} (${application.position})`,
    });

    return res.status(200).json({
      success: true,
      message: "Application deleted successfully",
    });
  } catch (error) {
    console.error("Delete application failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to delete application",
    });
  }
};

module.exports = {
  listAdminJobs,
  createAdminJob,
  updateAdminJob,
  toggleAdminJobStatus,
  deleteAdminJob,
  listAdminApplications,
  getApplicationEmailStatus,
  exportApplicationsCsv,
  updateAdminApplication,
  retryApplicationEmail,
  cancelApplicationInterview,
  verifyAdminCareerEmail,
  downloadApplicationResume,
  deleteAdminApplication,
};
