const mongoose = require("mongoose");

const securityLogSchema = new mongoose.Schema(
  {
    eventType: {
      type: String,
      enum: [
        "admin_login_success",
        "admin_login_failure",
        "admin_login_blocked",
      ],
      required: true,
    },
    severity: {
      type: String,
      enum: ["info", "warning", "critical"],
      required: true,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    actorUsername: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    summary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    retentionExempt: {
      type: Boolean,
      default: false,
    },
    retentionHoldReason: {
      type: String,
      enum: ["legal_hold", "security_investigation"],
      default: null,
    },
  },
  {
    timestamps: { createdAt: "createdAt", updatedAt: false },
    collection: "securitylogs",
  }
);

securityLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model("SecurityLog", securityLogSchema);
