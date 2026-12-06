const mongoose = require("mongoose");

const applicationNoteSchema = new mongoose.Schema(
  {
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    addedBy: {
      type: String,
      trim: true,
      default: "Admin",
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const applicationActivitySchema = new mongoose.Schema(
  {
    action: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    performedBy: { type: String, default: "System", trim: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const interviewSchema = new mongoose.Schema(
  {
    date: { type: String, default: "" },
    time: { type: String, default: "" },
    timeZone: { type: String, default: "Asia/Kolkata" },
    mode: { type: String, enum: ["online", "offline", "telephonic"], default: "online" },
    location: { type: String, default: "" },
    interviewerName: { type: String, default: "" },
    message: { type: String, default: "" },
    scheduledBy: { type: String, default: "" },
    updatedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
  },
  { _id: false }
);

const emailNotificationSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    type: { type: String, required: true },
    targetStatus: { type: String, default: "" },
    status: { type: String, enum: ["pending", "sent", "failed"], default: "pending" },
    provider: { type: String, enum: ["", "smtp", "resend"], default: "" },
    providerMessageId: { type: String, default: "" },
    providerAcceptedAt: { type: Date, default: null },
    recipientDeliveryStatus: {
      type: String,
      enum: ["unknown", "delivered", "bounced", "complained"],
      default: "unknown",
    },
    recipient: { type: String, required: true, trim: true },
    subject: { type: String, default: "" },
    error: { type: String, default: "" },
    interview: { type: mongoose.Schema.Types.Mixed, default: null },
    createdAt: { type: Date, default: Date.now },
    sentAt: { type: Date, default: null },
  },
  { _id: true }
);
const jobApplicationSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      required: true,
    },
    position: {
      type: String,
      required: true,
      trim: true,
    },
    experience: {
      type: String,
      default: "Fresher",
    },
    education: {
      type: String,
      trim: true,
      default: "",
    },
    address: {
      type: String,
      trim: true,
      default: "",
    },
    resumeUrl: {
      type: String,
      default: "",
    },
    resumeFileName: {
      type: String,
      trim: true,
      default: "",
    },
    resumeStoredPath: {
      type: String,
      default: "",
      select: false,
    },
    resumeMimeType: {
      type: String,
      default: "",
    },
    coverLetter: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      enum: [
        "new",
        "under_review",
        "pending",
        "reviewed",
        "shortlisted",
        "interview_scheduled",
        "selected",
        "rejected",
      ],
      default: "new",
    },
    interviewDate: {
      type: Date,
      default: null,
    },
    interview: {
      type: interviewSchema,
      default: () => ({}),
    },
    notes: {
      type: [applicationNoteSchema],
      default: [],
    },
    activity: {
      type: [applicationActivitySchema],
      default: [],
    },
    emailNotifications: {
      type: [emailNotificationSchema],
      default: [],
    },
  },
  {
    timestamps: true,
    collection: "jobapplications",
  }
);

jobApplicationSchema.index({ createdAt: -1 });
jobApplicationSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model("JobApplication", jobApplicationSchema);
