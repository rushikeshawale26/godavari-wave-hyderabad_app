require("../config/loadEnv");

const mongoose = require("mongoose");
mongoose.set("autoIndex", false);

const AdminActivity = require("../models/AdminActivity");
const SecurityLog = require("../models/SecurityLog");
const {
  adminActivityDays,
  getCutoffDate,
  securityLogDays,
} = require("../config/logRetention");

const HOLD_REASONS = ["legal_hold", "security_investigation"];
const DAY_SECONDS = 24 * 60 * 60;

class RetentionOperationError extends Error {}

const isCreatedAtTtlIndex = (index) =>
  index.expireAfterSeconds !== undefined &&
  Object.keys(index.key || {}).length === 1 &&
  Object.hasOwn(index.key || {}, "createdAt");

const readIndexes = async (collection) => {
  try {
    return await collection.indexes();
  } catch (error) {
    if (error.code === 26 || error.codeName === "NamespaceNotFound") return [];
    throw error;
  }
};

const getCollectionReport = async (model, name, retentionDays) => {
  const collection = model.collection;
  const cutoff = getCutoffDate(retentionDays);
  const [
    totalRecords,
    expiredByAge,
    expiredEligible,
    expiredHeld,
    expiredUnclassified,
    unclassified,
    missingCreatedAt,
    indexes,
  ] = await Promise.all([
    collection.countDocuments({}),
    collection.countDocuments({ createdAt: { $lt: cutoff } }),
    collection.countDocuments({
      createdAt: { $lt: cutoff },
      retentionExempt: false,
    }),
    collection.countDocuments({
      createdAt: { $lt: cutoff },
      retentionExempt: true,
    }),
    collection.countDocuments({
      createdAt: { $lt: cutoff },
      retentionExempt: { $exists: false },
    }),
    collection.countDocuments({ retentionExempt: { $exists: false } }),
    collection.countDocuments({ createdAt: { $exists: false } }),
    readIndexes(collection),
  ]);
  const ttlIndexes = indexes.filter(isCreatedAtTtlIndex);

  return {
    collection: name,
    retentionDays,
    cutoff: cutoff.toISOString(),
    totalRecords,
    expiredByAge,
    expiredEligible,
    expiredHeld,
    expiredUnclassified,
    potentiallyExpiringAfterLegacyClassification:
      expiredEligible + expiredUnclassified,
    unclassified,
    missingCreatedAt,
    ttlIndexes: ttlIndexes.map((index) => ({
      name: index.name,
      expireAfterSeconds: index.expireAfterSeconds,
      partialFilterExpression: index.partialFilterExpression || null,
    })),
  };
};

const getRetentionReport = async () => ({
  generatedAt: new Date().toISOString(),
  note:
    "Counts only. Applying TTL indexes can cause MongoDB to asynchronously delete expired records.",
  collections: [
    await getCollectionReport(
      AdminActivity,
      "adminactivities",
      adminActivityDays
    ),
    await getCollectionReport(SecurityLog, "securitylogs", securityLogDays),
  ],
});

const assertCompatibleTtlIndex = async (collection, name) => {
  const indexes = await readIndexes(collection);
  const ttlIndexes = indexes.filter(isCreatedAtTtlIndex);
  if (ttlIndexes.length === 0) return null;

  const compatible = ttlIndexes.find(
    (index) =>
      index.key.createdAt === 1 &&
      Object.keys(index.partialFilterExpression || {}).length === 1 &&
      index.partialFilterExpression?.retentionExempt === false
  );
  if (ttlIndexes.length !== 1 || !compatible) {
    throw new RetentionOperationError(
      `The ${name} collection already has an incompatible createdAt TTL index. Review it manually before changing retention.`
    );
  }
  return compatible;
};

const assertPartialTtlSupported = async () => {
  const result = await mongoose.connection.db.admin().command({ buildInfo: 1 });
  const [major, minor] = String(result.version)
    .split(".")
    .slice(0, 2)
    .map(Number);
  if (major < 5 || (major === 5 && minor < 1)) {
    throw new RetentionOperationError(
      "MongoDB 5.1 or later is required for partial TTL indexes."
    );
  }
};

const classifyLegacyRecords = async (collection) => {
  await collection.updateMany(
    {
      retentionExempt: { $exists: false },
      retentionHoldReason: { $in: HOLD_REASONS },
    },
    { $set: { retentionExempt: true } }
  );
  return collection.updateMany(
    { retentionExempt: { $exists: false } },
    { $set: { retentionExempt: false } }
  );
};

const ensureTtlIndex = async (model, name, retentionDays) => {
  const existing = await assertCompatibleTtlIndex(
    model.collection,
    name
  );
  if (existing) {
    const expireAfterSeconds = retentionDays * DAY_SECONDS;
    if (existing.expireAfterSeconds !== expireAfterSeconds) {
      await mongoose.connection.db.command({
        collMod: model.collection.collectionName,
        index: { name: existing.name, expireAfterSeconds },
      });
    }
    return existing.name;
  }
  await model.collection.createIndex(
    { createdAt: 1 },
    {
      name: `${name}_createdAt_ttl`,
      expireAfterSeconds: retentionDays * DAY_SECONDS,
      partialFilterExpression: { retentionExempt: false },
    }
  );
};

const run = async () => {
  const apply = process.argv.includes("--apply");
  await mongoose.connect(process.env.MONGO_URI);

  try {
    const report = await getRetentionReport();
    console.log(JSON.stringify(report, null, 2));
    if (!apply) {
      console.log("Dry run complete; no records or indexes were changed.");
      return;
    }

    if (!process.argv.includes("--confirm-retention-changes")) {
      throw new RetentionOperationError(
        "Applying retention requires --confirm-retention-changes after reviewing the dry-run report."
      );
    }
    const unclassified = report.collections.reduce(
      (total, collection) => total + collection.unclassified,
      0
    );
    if (
      unclassified > 0 &&
      !process.argv.includes("--include-unclassified")
    ) {
      throw new RetentionOperationError(
        `${unclassified} legacy records have no retention classification. Review legal holds, then pass --include-unclassified to classify them as routine retention.`
      );
    }

    await assertPartialTtlSupported();
    await Promise.all([
      assertCompatibleTtlIndex(
        AdminActivity.collection,
        "adminactivities"
      ),
      assertCompatibleTtlIndex(
        SecurityLog.collection,
        "securitylogs"
      ),
    ]);

    await Promise.all([
      classifyLegacyRecords(AdminActivity.collection),
      classifyLegacyRecords(SecurityLog.collection),
    ]);
    await Promise.all([
      ensureTtlIndex(AdminActivity, "adminactivities", adminActivityDays),
      ensureTtlIndex(SecurityLog, "securitylogs", securityLogDays),
    ]);

    console.log(
      "TTL indexes are configured. MongoDB will asynchronously expire eligible records by createdAt; held records are excluded."
    );
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  run().catch((error) => {
    console.error(
      "Log retention operation failed:",
      error instanceof RetentionOperationError
        ? error.message
        : error.code || error.name || "RETENTION_OPERATION_FAILED"
    );
    process.exitCode = 1;
  });
}

module.exports = {
  assertCompatibleTtlIndex,
  assertPartialTtlSupported,
  ensureTtlIndex,
  getCollectionReport,
  getRetentionReport,
};
