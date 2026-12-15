const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { after, before, beforeEach, mock, test } = require("node:test");
const rateLimitModule = require("express-rate-limit");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const nodemailer = require("nodemailer");
const ExcelJS = require("exceljs");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "qa-test-secret-that-is-not-used-outside-tests";
process.env.OPENAI_API_KEY = "";
process.env.MONGOMS_LAUNCH_TIMEOUT = "30000";
process.env.RESUME_UPLOAD_DIR = path.join(
  os.tmpdir(),
  `godavari-qa-resumes-${crypto.randomUUID()}`
);

const Admin = require("../models/Admin");
const AdminActivity = require("../models/AdminActivity");
const SecurityLog = require("../models/SecurityLog");
const Branch = require("../models/Branch");
const ChatConversation = require("../models/ChatConversation");
const Enquiry = require("../models/enquiry");
const JobApplication = require("../models/JobApplication");
const JobOpening = require("../models/JobOpening");
const SiteContent = require("../models/SiteContent");
const User = require("../models/user");
const WebsiteVisitor = require("../models/WebsiteVisitor");
const { buildVerifiedFallbackReply } = require("../controllers/chatController");

let memoryServer;
let appServer;
let apiBase;
let app;
let tempRoot;

const userToken = (user) =>
  jwt.sign({ userId: user._id.toString() }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });

// Provider mocks replace global.fetch. Local requests must still reach Express.
const localFetch = global.fetch;
const rateLimitStores = [];
const request = (route, { method = "GET", body, token } = {}) => {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (token) {
    if (token.startsWith("gw_admin_sid=")) {
      headers.cookie = token;
    } else {
      headers.authorization = `Bearer ${token}`;
    }
  }
  return localFetch(`${apiBase}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
};

const readJson = async (response) => ({
  status: response.status,
  body: await response.json(),
});

const createAdmin = async ({
  username = "qa-admin",
  role = "admin",
  permissions = ["*"],
} = {}) => {
  const bcrypt = require("bcryptjs");
  const password = "qa-password-123";
  const admin = await Admin.create({
    username,
    passwordHash: await bcrypt.hash(password, 4),
    role,
    permissions,
    isActive: true,
  });
  const login = await request("/api/admin/auth/login", {
    method: "POST",
    body: { username, password },
  });
  assert.equal(login.status, 200);
  const sessionCookie = login.headers
    .get("set-cookie")
    ?.match(/gw_admin_sid=[^;]+/)?.[0];
  assert.ok(sessionCookie, "admin login should set its session cookie");
  return { admin, token: sessionCookie };
};

const loginAdmin = async (username, password) => {
  const response = await request("/api/admin/auth/login", {
    method: "POST",
    body: { username, password },
  });
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie")?.match(/gw_admin_sid=[^;]+/)?.[0];
};

const createUser = async ({ email = "qa-admin@example.test", role = "admin" } = {}) => {
  const user = await User.create({
    name: "QA Administrator",
    email,
    password: "test-password-hash",
    role,
    isActive: true,
  });
  return { user, token: userToken(user) };
};

const branchPayload = (overrides = {}) => ({
  city: "Rajahmundry",
  isHeadquarters: true,
  address: "100 Godavari Road, Rajahmundry",
  phones: ["+91 8000000000"],
  imageUrl: "https://example.test/branch.jpg",
  lat: 17.0001,
  lng: 81.804,
  region: "Andhra Pradesh",
  openTime: "09:00",
  closeTime: "18:00",
  mapPosition: { x: 52, y: 70 },
  isActive: true,
  order: 0,
  ...overrides,
});

const applicationPayload = (resumeFile) => ({
  fullName: "QA Applicant",
  email: "applicant@example.test",
  phone: "8000000001",
  position: "Software Engineer",
  experience: "2 years",
  resumeFile,
});

const pdfResume = {
  fileName: "resume.pdf",
  mimeType: "application/pdf",
  base64Data: Buffer.from("%PDF-1.4 QA resume").toString("base64"),
};

before(async () => {
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "godavari-qa-test-"));
  process.env.RESUME_UPLOAD_DIR = path.join(tempRoot, "resumes");
  memoryServer = await MongoMemoryServer.create({
    instance: { args: ["--setParameter", "ttlMonitorSleepSecs=1"] },
  });
  await mongoose.connect(memoryServer.getUri("godavari_qa_test"));
  // Keep the real middleware and limits, with resettable counters for each test.
  const { rateLimit, MemoryStore } = rateLimitModule;
  const factory = mock.method(rateLimitModule, "rateLimit", (options) => {
    const store = new MemoryStore();
    rateLimitStores.push(store);
    return rateLimit({ ...options, store });
  });
  try {
    app = require("../server");
  } finally {
    factory.mock.restore();
  }
  appServer = await new Promise((resolve) => {
    const server = app.listen(0, () => resolve(server));
  });
  apiBase = `http://127.0.0.1:${appServer.address().port}`;
});

beforeEach(async () => {
  await Promise.all(rateLimitStores.map((store) => store.resetAll()));
  await Promise.all([
    Admin.deleteMany({}),
    AdminActivity.deleteMany({}),
    SecurityLog.deleteMany({}),
    Branch.deleteMany({}),
    ChatConversation.deleteMany({}),
    Enquiry.deleteMany({}),
    JobApplication.deleteMany({}),
    JobOpening.deleteMany({}),
    SiteContent.deleteMany({}),
    User.deleteMany({}),
    WebsiteVisitor.deleteMany({}),
  ]);
  await fs.rm(process.env.RESUME_UPLOAD_DIR, { recursive: true, force: true });
  await fs.mkdir(process.env.RESUME_UPLOAD_DIR, { recursive: true });
});

after(async () => {
  if (appServer) {
    await new Promise((resolve, reject) =>
      appServer.close((error) => (error ? reject(error) : resolve()))
    );
  }
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
  if (tempRoot) await fs.rm(tempRoot, { recursive: true, force: true });
});

test("health and enquiry routes report database and validation status", async () => {
  const health = await readJson(await request("/api/health"));
  assert.equal(health.status, 200);
  assert.equal(health.body.db, "connected");

  const unauthorized = await readJson(await request("/api/enquiries"));
  assert.equal(unauthorized.status, 401);

  const missing = await readJson(
    await request("/api/enquiries", { method: "POST", body: { name: "Missing fields" } })
  );
  assert.equal(missing.status, 400);

  const created = await readJson(
    await request("/api/enquiries", {
      method: "POST",
      body: {
        name: "QA Visitor",
        email: "visitor@example.test",
        phone: "8000000002",
        subject: "Website enquiry",
        message: "Please contact me about your services.",
      },
    })
  );
  assert.equal(created.status, 201);
  assert.equal(created.body.success, true);

  const { token } = await createUser();
  const listed = await readJson(
    await request("/api/enquiries", { token })
  );
  assert.equal(listed.status, 200);
  assert.equal(listed.body.count, 1);

  const enquiryId = created.body.data.enquiry._id;
  const updated = await readJson(
    await request(`/api/enquiries/${enquiryId}/status`, {
      method: "PUT",
      token,
      body: { status: "contacted" },
    })
  );
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.enquiry.status, "contacted");

  const deleted = await readJson(
    await request(`/api/enquiries/${enquiryId}`, { method: "DELETE", token })
  );
  assert.equal(deleted.status, 200);
});

test("branch API validates writes, filters regions, and protects mutations", async () => {
  const unauthorized = await readJson(
    await request("/api/branches", { method: "POST", body: branchPayload() })
  );
  assert.equal(unauthorized.status, 401);

  const { token } = await createAdmin();
  const invalid = await readJson(
    await request("/api/branches", {
      method: "POST",
      token,
      body: branchPayload({ lat: 100 }),
    })
  );
  assert.equal(invalid.status, 400, JSON.stringify(invalid.body));

  const created = await readJson(
    await request("/api/branches", {
      method: "POST",
      token,
      body: branchPayload(),
    })
  );
  assert.equal(created.status, 201);
  const branchId = created.body.data._id;

  const filtered = await readJson(
    await request("/api/branches?region=Andhra%20Pradesh")
  );
  assert.equal(filtered.status, 200);
  assert.equal(filtered.body.data.length, 1);

  const updated = await readJson(
    await request(`/api/branches/${branchId}`, {
      method: "PATCH",
      token,
      body: { region: "South India" },
    })
  );
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.region, "South India");

  const duplicateHeadquarters = await readJson(
    await request("/api/branches", {
      method: "POST",
      token,
      body: branchPayload({ city: "Visakhapatnam" }),
    })
  );
  assert.equal(duplicateHeadquarters.status, 409);

  const deleted = await readJson(
    await request(`/api/branches/${branchId}`, { method: "DELETE", token })
  );
  assert.equal(deleted.status, 200);

  const savedContent = await readJson(
    await request("/api/admin/content", {
      method: "PUT",
      token,
      body: {
        branches: [
          {
            id: "rajahmundry",
            name: "Head Office",
            region: "Godavari Region",
            description: "Regional headquarters.",
            address: "100 Godavari Road",
          },
        ],
      },
    })
  );
  assert.equal(savedContent.status, 200);
  assert.equal(savedContent.body.data.content.branches[0].region, "Godavari Region");

  const publicContent = await readJson(await request("/api/content"));
  assert.equal(publicContent.status, 200);
  assert.equal(publicContent.body.data.content.branches[0].region, "Godavari Region");
});

test("expired and inactive jobs are excluded from public listings and chatbot replies", async () => {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);

  await JobOpening.create([
    {
      title: "Current QA Role",
      department: "Engineering",
      description: "A current role.",
      isActive: true,
      deadline: tomorrow,
    },
    {
      title: "Expired Secret Role",
      department: "Engineering",
      description: "An expired role.",
      isActive: true,
      deadline: yesterday,
    },
    {
      title: "Inactive Secret Role",
      department: "Engineering",
      description: "An inactive role.",
      isActive: false,
      deadline: null,
    },
  ]);

  const listed = await readJson(await request("/api/job-openings"));
  assert.equal(listed.status, 200);
  assert.ok(JSON.stringify(listed.body).includes("Current QA Role"));
  assert.ok(!JSON.stringify(listed.body).includes("Expired Secret Role"));
  assert.ok(!JSON.stringify(listed.body).includes("Inactive Secret Role"));

  const chat = await readJson(
    await request("/api/chat", {
      method: "POST",
      body: { messages: [{ role: "user", content: "What jobs are open?" }] },
    })
  );
  assert.equal(chat.status, 200);
  assert.ok(chat.body.data.reply.includes("Current QA Role"));
  assert.ok(!chat.body.data.reply.includes("Expired Secret Role"));
});

test("chatbot answers common customer questions from context in supported languages", () => {
  const typoQuestion = "I need a webiste for my shop.";
  const typoMessages = [{ role: "user", content: typoQuestion }];
  const typoReply = buildVerifiedFallbackReply(typoQuestion, [], typoMessages);
  assert.match(typoReply.reply, /responsive websites.*payment integrations/i);
  assert.match(typoReply.reply, /features/i);
  assert.match(typoReply.reply, /tel:\+917799822121/);

  const pricingMessages = [
    { role: "user", content: "We need an online store for local retailers." },
    { role: "assistant", content: "What features will it need?" },
    { role: "user", content: "How much would that cost?" },
  ];
  const pricingReply = buildVerifiedFallbackReply(
    pricingMessages[2].content,
    [],
    pricingMessages
  );
  assert.match(pricingReply.reply, /payment|e-commerce|website/i);
  assert.match(pricingReply.reply, /no standard pricing or delivery timeline/i);
  assert.match(pricingReply.reply, /tel:\+917799822121/);

  const userQuestions = [
    {
      question: "Can you build an Android app for appointment booking?",
      expected: /Android and cross-platform mobile applications/,
    },
    {
      question: "Can you host my website and maintain it?",
      expected: /cloud hosting, IT support, maintenance/i,
    },
    {
      question: "Can you add payment integrations to my shop?",
      expected: /payment integrations/i,
    },
    {
      question: "How long does an Android app take?",
      expected: /no standard pricing or delivery timeline/i,
    },
    {
      question: "मुझे अपनी दुकान के लिए वेबसाइट चाहिए",
      expected: /हम responsive websites/,
    },
    {
      question: "నాకు వెబ్‌సైట్ కావాలి",
      expected: /మేము responsive websites/,
    },
    {
      question: "माझ्या व्यवसायासाठी वेबसाइट हवी आहे",
      expected: /आम्ही responsive websites/,
    },
  ];

  for (const { question, expected } of userQuestions) {
    const messages = [{ role: "user", content: question }];
    const reply = buildVerifiedFallbackReply(question, [], messages).reply;
    assert.match(reply, expected, `Unexpected reply for: ${question}`);
    assert.match(reply, /tel:\+917799822121/);
    assert.doesNotMatch(reply, /7799822744|7799 822 811|81216 72244|8688 883 323/);
  }
});

test("AI replies retain conversation context and expose only the approved phone number", async () => {
  const previousApiKey = process.env.OPENAI_API_KEY;
  const previousWhatsAppNumber = process.env.HR_WHATSAPP_NUMBER;
  const originalFetch = global.fetch;
  const apiKey = "test-openai-key-that-must-not-leak";
  let capturedRequest;
  let mockReply =
    "For a quote, call +91 88888 11111 and we can discuss it.";

  process.env.OPENAI_API_KEY = apiKey;
  process.env.HR_WHATSAPP_NUMBER = "+91 88888 11111";
  global.fetch = async (_url, options) => {
    capturedRequest = {
      headers: options.headers,
      body: JSON.parse(options.body),
    };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: mockReply,
            },
          },
        ],
      }),
    };
  };

  try {
    const messages = [
      { role: "user", content: "We need an online store for local retailers." },
      { role: "assistant", content: "What features will it need?" },
      { role: "user", content: "Vendor accounts and inventory sync. Please quote." },
    ];
    const chat = await readJson(
      await request("/api/chat", {
        method: "POST",
        body: { messages, sessionId: "chat-context-session-1234" },
      })
    );
    assert.equal(chat.status, 200);
    assert.equal(chat.body.data.source, "ai");
    assert.match(chat.body.data.reply, /tel:\+917799822121/);
    assert.doesNotMatch(chat.body.data.reply, /88888|7799822744|7799 822 811/);
    assert.deepEqual(
      capturedRequest.body.messages.slice(1).map(({ role, content }) => ({
        role,
        content,
      })),
      messages
    );
    assert.match(capturedRequest.body.messages[0].content, /payment integrations/i);
    assert.ok(capturedRequest.headers.Authorization.endsWith(apiKey));

    const status = await readJson(await request("/api/chat/status"));
    assert.equal(status.body.data.configured, true);
    assert.equal(status.body.data.whatsappNumber, null);
    assert.ok(!JSON.stringify(status.body).includes(apiKey));

    mockReply = "A website costs $500 and takes 2 weeks.";
    const estimate = await readJson(
      await request("/api/chat", {
        method: "POST",
        body: {
          messages: [
            {
              role: "user",
              content: "How much would a website cost and how long will it take?",
            },
          ],
        },
      })
    );
    assert.equal(estimate.status, 200);
    assert.equal(estimate.body.data.isFallback, true);
    assert.doesNotMatch(estimate.body.data.reply, /\$500|2 weeks/);
    assert.match(estimate.body.data.reply, /no standard pricing or delivery timeline/i);
  } finally {
    global.fetch = originalFetch;
    if (previousApiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousApiKey;
    if (previousWhatsAppNumber === undefined) {
      delete process.env.HR_WHATSAPP_NUMBER;
    } else {
      process.env.HR_WHATSAPP_NUMBER = previousWhatsAppNumber;
    }
  }
});

test("chatbot falls back to a scoped answer when the AI provider errors", async () => {
  const previousApiKey = process.env.OPENAI_API_KEY;
  const originalFetch = global.fetch;
  process.env.OPENAI_API_KEY = "test-openai-key";
  global.fetch = async () => ({
    ok: false,
    status: 503,
    json: async () => ({
      error: { type: "service_unavailable", message: "provider unavailable" },
    }),
  });

  try {
    const response = await readJson(
      await request("/api/chat", {
        method: "POST",
        body: {
          messages: [
            {
              role: "user",
              content: "How much would a website for my shop cost?",
            },
          ],
        },
      })
    );
    assert.equal(response.status, 200);
    assert.equal(response.body.data.isFallback, true);
    assert.match(
      response.body.data.reply,
      /websites.*no standard pricing or delivery timeline/i
    );
    assert.match(response.body.data.reply, /tel:\+917799822121/);
  } finally {
    global.fetch = originalFetch;
    if (previousApiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousApiKey;
  }
});

test("chat history clearing removes only the addressed visitor conversation", async () => {
  const sessionId = "chat-clear-session-1234";
  await ChatConversation.create([
    {
      sessionId,
      messages: [{ role: "user", content: "A private visitor message" }],
    },
    {
      sessionId: "another-chat-session-1234",
      messages: [{ role: "user", content: "Keep this conversation" }],
    },
  ]);

  const invalid = await readJson(
    await request("/api/chat/conversations/invalid%2Fsession", {
      method: "DELETE",
    })
  );
  assert.equal(invalid.status, 400);

  const cleared = await readJson(
    await request(`/api/chat/conversations/${sessionId}`, {
      method: "DELETE",
    })
  );
  assert.equal(cleared.status, 200);
  assert.equal(
    await ChatConversation.exists({ sessionId }),
    null,
    "the requested visitor conversation should be deleted"
  );
  assert.ok(
    await ChatConversation.exists({ sessionId: "another-chat-session-1234" }),
    "other visitor conversations must remain untouched"
  );
});

test("admin sessions enforce domain permissions and validate assigned permissions", async () => {
  const { admin: actor, token: actorToken } = await createAdmin();
  const created = await readJson(
    await request("/api/admin/accounts", {
      method: "POST",
      token: actorToken,
      body: {
        username: "limited-manager",
        password: "QA-password-123",
        role: "sales_manager",
        permissions: ["leads:manage"],
      },
    })
  );
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.data.admin.permissions, ["leads:manage"]);
  const managerId = created.body.data.admin._id;
  const managerToken = await loginAdmin("limited-manager", "QA-password-123");

  const updatePermissions = await readJson(
    await request(`/api/admin/accounts/${managerId}`, {
      method: "PATCH",
      token: actorToken,
      body: { permissions: ["careers:manage"] },
    })
  );
  assert.equal(updatePermissions.status, 200);
  assert.deepEqual(updatePermissions.body.data.admin.permissions, ["careers:manage"]);
  assert.deepEqual(
    (await Admin.findById(managerId).lean()).permissions,
    ["careers:manage"]
  );

  const wildcard = await readJson(
    await request(`/api/admin/accounts/${managerId}`, {
      method: "PATCH",
      token: actorToken,
      body: { permissions: ["*"] },
    })
  );
  assert.equal(wildcard.status, 400);

  const unknownPermission = await readJson(
    await request("/api/admin/accounts", {
      method: "POST",
      token: actorToken,
      body: {
        username: "invalid-manager",
        password: "QA-password-123",
        role: "hr_manager",
        permissions: ["admins:root"],
      },
    })
  );
  assert.equal(unknownPermission.status, 400);

  const { token: legacyToken } = await createAdmin({
    username: "legacy-wildcard-manager",
    role: "sales_manager",
    permissions: ["*"],
  });
  const deniedAccounts = await readJson(
    await request("/api/admin/accounts", { token: legacyToken })
  );
  const deniedCareers = await readJson(
    await request("/api/admin/jobs", { token: legacyToken })
  );
  assert.equal(deniedAccounts.status, 403);
  assert.equal(deniedCareers.status, 403);

  const deniedActivity = await readJson(
    await request("/api/admin/activity-logs", { token: managerToken })
  );
  assert.equal(deniedActivity.status, 403);

  const scopedAdmin = await createAdmin({
    username: "scoped-sales-manager",
    role: "sales_manager",
    permissions: ["leads:manage"],
  });
  await Enquiry.create({
    name: "Visible lead",
    email: "visible@example.test",
    phone: "+91 8000000003",
    subject: "Lead subject",
    message: "Lead message",
    status: "new",
  });
  await JobApplication.create({
    fullName: "Hidden applicant",
    email: "hidden@example.test",
    phone: "+91 8000000004",
    position: "Engineer",
  });
  await AdminActivity.create({
    actorId: actor._id,
    actorUsername: actor.username,
    action: "admin.test",
    targetType: "admin",
    summary: "Private activity",
  });

  const overview = await readJson(
    await request("/api/admin/overview", { token: scopedAdmin.token })
  );
  assert.equal(overview.status, 200);
  assert.equal(overview.body.data.summary.totalLeads, 1);
  assert.equal(overview.body.data.summary.totalJobApplications, 0);

  const notifications = await readJson(
    await request("/api/admin/notifications", { token: scopedAdmin.token })
  );
  assert.equal(notifications.status, 200);
  assert.equal(notifications.body.data.newLeads.length, 1);
  assert.equal(notifications.body.data.newApplications.length, 0);
  assert.equal(notifications.body.data.adminActivity.length, 0);
  assert.ok(actor);
});

test("filtered lead export returns a formatted Excel workbook", async () => {
  const { token } = await createAdmin();
  await Enquiry.create({
    name: "Excel Export Lead",
    email: "excel-lead@example.test",
    phone: "+91 08001234567",
    company: "Godavari Client",
    subject: "Website Development",
    message: "Needs a professional company website.",
    status: "new",
    priority: "high",
    assignedTo: "Sales Team",
    followUpDate: new Date("2030-07-15T12:00:00.000Z"),
  });
  await Enquiry.create({
    name: "Filtered Out Lead",
    email: "filtered-out@example.test",
    phone: "+91 8000000000",
    subject: "Mobile Application",
    message: "This lead should not appear in the export.",
    status: "new",
  });

  const response = await request(
    "/api/admin/leads/export?status=new&service=Website%20Development&sort=oldest",
    { token }
  );
  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-type"),
    /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/
  );
  assert.match(response.headers.get("content-disposition"), /\.xlsx/);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()));
  const worksheet = workbook.getWorksheet("Leads");
  assert.ok(worksheet);
  assert.equal(worksheet.getCell("A1").value, "Godavari Wave Technologies | Lead Report");
  assert.match(worksheet.getCell("A2").value, /Status: new/);
  assert.match(worksheet.getCell("A2").value, /Service: Website Development/);
  assert.equal(worksheet.getCell("B4").value, "Customer Name");
  assert.equal(worksheet.getCell("B5").value, "Excel Export Lead");
  assert.equal(worksheet.getCell("D5").value, "+91 08001234567");
  assert.equal(worksheet.getCell("M5").value, "Needs a professional company website.");
  assert.equal(worksheet.rowCount, 5);
  assert.equal(worksheet.getCell("B4").fill.fgColor.argb, "FF1D5FA8");
  assert.equal(worksheet.views[0].ySplit, 4);
});

test("admin login accepts valid credentials and rejects invalid credentials", async () => {
  const bcrypt = require("bcryptjs");
  await Admin.create({
    username: "login-admin",
    passwordHash: await bcrypt.hash("valid-test-password", 4),
    role: "admin",
    permissions: ["*"],
    isActive: true,
  });

  const invalid = await readJson(
    await request("/api/admin/auth/login", {
      method: "POST",
      body: { username: "login-admin", password: "wrong-password" },
    })
  );
  assert.equal(invalid.status, 401);

  const valid = await readJson(
    await request("/api/admin/auth/login", {
      method: "POST",
      body: { username: "login-admin", password: "valid-test-password" },
    })
  );
  assert.equal(valid.status, 200);
  assert.equal(valid.body.success, true);

  const logout = await readJson(
    await request("/api/admin/auth/logout", { method: "POST" })
  );
  assert.equal(logout.status, 200);

  const securityEvents = await SecurityLog.find().lean();
  assert.equal(
    securityEvents.filter((event) => event.eventType === "admin_login_failure")
      .length,
    1
  );
  assert.equal(
    securityEvents.filter((event) => event.eventType === "admin_login_success")
      .length,
    1
  );
  assert.equal(
    JSON.stringify(securityEvents).includes("wrong-password"),
    false
  );
  for (const event of securityEvents) {
    for (const key of ["password", "passwordHash", "apiKey", "accessToken"]) {
      assert.equal(Object.hasOwn(event, key), false);
    }
  }
});

test("admin log views use creation-time windows and preserve authorized retention holds", async () => {
  const { admin, token } = await createAdmin({ username: "log-admin" });
  const now = Date.now();
  const oldDate = new Date(now - 31 * 24 * 60 * 60 * 1000);
  const recentDate = new Date(now - 2 * 24 * 60 * 60 * 1000);
  const [recentSecurity, archivedSecurity] = await SecurityLog.create([
    {
      eventType: "admin_login_failure",
      severity: "warning",
      summary: "Administrator sign-in attempt failed.",
      createdAt: recentDate,
    },
    {
      eventType: "admin_login_failure",
      severity: "warning",
      summary: "Administrator sign-in attempt failed.",
      createdAt: oldDate,
    },
  ]);
  const [recentActivity, archivedActivity] = await AdminActivity.create([
    {
      actorId: admin._id,
      actorUsername: admin.username,
      action: "admin.test",
      targetType: "admin",
      summary: "Recent activity",
      createdAt: recentDate,
    },
    {
      actorId: admin._id,
      actorUsername: admin.username,
      action: "admin.test",
      targetType: "admin",
      summary: "Archived activity",
      createdAt: oldDate,
    },
  ]);

  const recent = await readJson(
    await request("/api/admin/activity-logs", { token })
  );
  assert.equal(recent.status, 200);
  assert.equal(recent.body.data.retentionPolicy.visibleDays, 30);
  assert.ok(
    recent.body.data.securityLogs.some(
      (log) => log._id === recentSecurity._id.toString()
    )
  );
  assert.ok(
    !recent.body.data.securityLogs.some(
      (log) => log._id === archivedSecurity._id.toString()
    )
  );
  assert.ok(
    recent.body.data.logs.some(
      (log) => log._id === recentActivity._id.toString()
    )
  );
  assert.ok(
    !recent.body.data.logs.some(
      (log) => log._id === archivedActivity._id.toString()
    )
  );
  assert.equal(recent.body.data.summary.successfulLoginAttempts, 1);
  assert.equal(recent.body.data.summary.failedLoginAttempts, 1);
  assert.equal(recent.body.data.summary.securityAlerts, 1);

  const archive = await readJson(
    await request("/api/admin/activity-logs?days=180", { token })
  );
  assert.equal(archive.status, 200);
  assert.ok(
    archive.body.data.securityLogs.some(
      (log) => log._id === archivedSecurity._id.toString()
    )
  );
  assert.ok(
    archive.body.data.logs.some(
      (log) => log._id === archivedActivity._id.toString()
    )
  );

  const held = await readJson(
    await request(
      `/api/admin/logs/security/${archivedSecurity._id}/retention-hold`,
      {
        method: "PATCH",
        token,
        body: { held: true, reason: "legal_hold" },
      }
    )
  );
  assert.equal(held.status, 200);
  assert.equal(held.body.data.log.retentionExempt, true);
  assert.equal(held.body.data.log.retentionHoldReason, "legal_hold");

  const heldActivity = await readJson(
    await request(
      `/api/admin/logs/activity/${archivedActivity._id}/retention-hold`,
      {
        method: "PATCH",
        token,
        body: { held: true, reason: "security_investigation" },
      }
    )
  );
  assert.equal(heldActivity.status, 200);
  assert.equal(
    heldActivity.body.data.log.retentionHoldReason,
    "security_investigation"
  );

  const invalidWindow = await readJson(
    await request("/api/admin/activity-logs?days=9999", { token })
  );
  assert.equal(invalidWindow.status, 400);

  const scopedAdmin = await createAdmin({
    username: "limited-log-admin",
    role: "sales_manager",
    permissions: ["leads:manage"],
  });
  const denied = await readJson(
    await request("/api/admin/activity-logs", { token: scopedAdmin.token })
  );
  assert.equal(denied.status, 403);
});

test("MongoDB TTL indexes expire old routine logs by createdAt and retain recent or held logs", async () => {
  const collectionName = "retention_ttl_test";
  const collection = mongoose.connection.db.collection(collectionName);
  await collection.drop().catch((error) => {
    if (error.code !== 26 && error.codeName !== "NamespaceNotFound") throw error;
  });
  await collection.createIndex(
    { createdAt: 1 },
    {
      name: "createdAt_ttl_test",
      expireAfterSeconds: 1,
      partialFilterExpression: { retentionExempt: false },
    }
  );

  const now = Date.now();
  await collection.insertMany([
    {
      marker: "expired-routine",
      createdAt: new Date(now - 5000),
      retentionExempt: false,
    },
    {
      marker: "recent-routine",
      createdAt: new Date(now),
      retentionExempt: false,
    },
    {
      marker: "legal-hold",
      createdAt: new Date(now - 5000),
      retentionExempt: true,
    },
    {
      marker: "legacy-unclassified",
      createdAt: new Date(now - 5000),
    },
  ]);

  const deadline = Date.now() + 10000;
  while (
    Date.now() < deadline &&
    (await collection.countDocuments({ marker: "expired-routine" })) > 0
  ) {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  assert.equal(await collection.countDocuments({ marker: "expired-routine" }), 0);
  assert.equal(await collection.countDocuments({ marker: "recent-routine" }), 1);
  assert.equal(await collection.countDocuments({ marker: "legal-hold" }), 1);
  assert.equal(
    await collection.countDocuments({ marker: "legacy-unclassified" }),
    1
  );

  const {
    ensureTtlIndex,
    getRetentionReport,
  } = require("../scripts/manageLogRetention");
  const dryRunReport = await getRetentionReport();
  assert.equal(dryRunReport.collections.length, 2);
  assert.match(dryRunReport.note, /Counts only/);
  const idempotentCollection = mongoose.connection.db.collection(
    "retention_index_idempotency_test"
  );
  await ensureTtlIndex(
    { collection: idempotentCollection },
    "retention_index_idempotency_test",
    30
  );
  await ensureTtlIndex(
    { collection: idempotentCollection },
    "retention_index_idempotency_test",
    30
  );
  await ensureTtlIndex(
    { collection: idempotentCollection },
    "retention_index_idempotency_test",
    31
  );
  const retentionIndex = (await idempotentCollection.indexes()).find(
    (index) => index.name === "retention_index_idempotency_test_createdAt_ttl"
  );
  assert.equal(retentionIndex.expireAfterSeconds, 31 * 24 * 60 * 60);
  await collection.drop();
  await idempotentCollection.drop();
});

test("job opening CRUD validates payloads and exposes only active records", async () => {
  const { token } = await createUser();
  const invalid = await readJson(
    await request("/api/job-openings", {
      method: "POST",
      token,
      body: { title: "Incomplete" },
    })
  );
  assert.equal(invalid.status, 400);

  const created = await readJson(
    await request("/api/job-openings", {
      method: "POST",
      token,
      body: {
        title: "Test Opening",
        department: "Engineering",
        description: "An opening created by an isolated integration test.",
        location: "Remote",
        jobType: "Full-time",
        experience: "2 years",
        isActive: true,
      },
    })
  );
  assert.equal(created.status, 201);
  const id = created.body.data.opening._id;

  const updated = await readJson(
    await request(`/api/job-openings/${id}`, {
      method: "PUT",
      token,
      body: { location: "Hybrid" },
    })
  );
  assert.equal(updated.status, 200);

  const deleted = await readJson(
    await request(`/api/job-openings/${id}`, { method: "DELETE", token })
  );
  assert.equal(deleted.status, 200);
});

test("application status changes persist independently from candidate email delivery", async () => {
  const submitted = await readJson(
    await request("/api/job-applications", {
      method: "POST",
      body: applicationPayload(pdfResume),
    })
  );
  const applicationId = submitted.body.data.application._id;
  const { token } = await createAdmin();
  const applicationList = await readJson(
    await request("/api/admin/applications", { token })
  );
  assert.equal(applicationList.status, 200);
  assert.equal(applicationList.body.data.summary.total, 1);
  assert.equal(applicationList.body.data.summary.new, 1);
  assert.equal(
    (await JobApplication.findById(applicationId).lean()).activity[0].action,
    "application_received"
  );
  const originalCreateTransport = nodemailer.createTransport;
  const previousMailSettings = {
    EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: process.env.SMTP_PORT,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS,
    CAREERS_EMAIL_FROM: process.env.CAREERS_EMAIL_FROM,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
  };
  const originalFetch = global.fetch;
  const transportOptions = [];
  const sentMessages = [];
  let shouldFailDelivery = false;
  let deliveryGate;
  Object.assign(process.env, {
    EMAIL_PROVIDER: "smtp",
    SMTP_HOST: "smtp.gmail.com",
    SMTP_PORT: "587",
    SMTP_USER: "careers@example.test",
    SMTP_PASS: "test-only-smtp-passphrase",
    CAREERS_EMAIL_FROM: "Godavari Wave Careers <careers@example.test>",
  });
  nodemailer.createTransport = (options) => {
    transportOptions.push(options);
    return {
      verify: async () => true,
      close: () => {},
      sendMail: async (message) => {
        if (deliveryGate) await deliveryGate;
        if (shouldFailDelivery) {
          throw Object.assign(new Error("Invalid login"), {
            code: "EAUTH",
            responseCode: 535,
          });
        }
        sentMessages.push(message);
        return { accepted: [message.to] };
      },
    };
  };

  try {
    delete process.env.SMTP_HOST;
    const missingConfiguration = await readJson(
      await request(`/api/admin/applications/${applicationId}`, {
        method: "PATCH",
        token,
        body: { status: "shortlisted" },
      })
    );
    assert.equal(missingConfiguration.status, 200);
    assert.equal(missingConfiguration.body.data.application.status, "shortlisted");
    assert.equal(missingConfiguration.body.data.emailDelivery.status, "failed");
    assert.match(missingConfiguration.body.data.emailDelivery.warning, /SMTP_HOST/);
    assert.equal(sentMessages.length, 0);
    const firstFailedNotification = missingConfiguration.body.data.application.emailNotifications.find(
      (notification) => notification.status === "failed"
    );
    assert.ok(firstFailedNotification);

    process.env.SMTP_HOST = "smtp.gmail.com";
    const verified = await readJson(
      await request("/api/admin/email/verify", {
        method: "POST",
        token,
      })
    );
    assert.equal(verified.status, 200);
    assert.equal(verified.body.data.provider, "smtp");
    assert.equal(verified.body.data.authentication, "successful");
    assert.equal(verified.body.data.authConfigured, true);
    assert.equal(verified.body.data.port, 587);
    assert.equal(verified.body.data.secure, false);
    assert.equal(verified.body.data.starttls, true);
    assert.equal(transportOptions[0].secure, false);
    assert.equal(transportOptions[0].requireTLS, true);
    assert.equal(transportOptions[0].auth.pass, "test-only-smtp-passphrase");
    assert.equal(
      JSON.stringify(verified.body).includes("test-only-smtp-passphrase"),
      false
    );
    assert.equal(
      JSON.stringify(verified.body).includes("careers@example.test"),
      false
    );

    const { sendCareerEmail, verifyCareerEmailConfiguration } =
      require("../utils/careerEmail");
    const originalResendApiKey = process.env.RESEND_API_KEY;
    process.env.EMAIL_PROVIDER = "resend";
    process.env.RESEND_API_KEY = "test-resend-key";
    process.env.CAREERS_EMAIL_FROM = "Godavari Wave <careers@godavariwave.example>";
    let resendRequest;
    let resendDomainStatus = 200;
    let resendAcceptanceId = "email_test_id";
    global.fetch = async (url, options) => {
      resendRequest = { url, options };
      return {
        ok: String(url).endsWith("/domains") ? resendDomainStatus === 200 : true,
        status: String(url).endsWith("/domains") ? resendDomainStatus : 200,
        json: async () =>
          String(url).endsWith("/domains")
            ? {
                data:
                  resendDomainStatus === 200
                    ? [{ name: "godavariwave.example", status: "verified" }]
                    : [],
              }
            : { id: resendAcceptanceId },
      };
    };
    const verifiedResend = await verifyCareerEmailConfiguration();
    assert.equal(verifiedResend.provider, "resend");
    assert.equal(verifiedResend.verified, true);
    assert.equal(verifiedResend.authentication, "api_key_verified");
    resendDomainStatus = 403;
    const limitedResendVerification = await verifyCareerEmailConfiguration();
    assert.equal(limitedResendVerification.provider, "resend");
    assert.equal(limitedResendVerification.verified, false);
    const resendDelivery = await sendCareerEmail({
      application: {
        email: "applicant@example.test",
        fullName: "QA Applicant",
        position: "Software Engineer",
      },
      type: "shortlisted",
    });
    assert.equal(resendDelivery.messageId, "email_test_id");
    assert.equal(resendRequest.url, "https://api.resend.com/emails");
    assert.equal(resendRequest.options.method, "POST");
    const shortlistedEmail = JSON.parse(resendRequest.options.body);
    assert.match(shortlistedEmail.subject, /Software Engineer/);
    assert.match(shortlistedEmail.html, /Shortlisted position:/);
    assert.match(shortlistedEmail.html, /Software Engineer/);
    assert.match(shortlistedEmail.text, /Shortlisted position: Software Engineer/);
    assert.doesNotMatch(shortlistedEmail.html, />Online</);
    assert.doesNotMatch(shortlistedEmail.text, /Mode: Online/);
    assert.equal(
      resendRequest.options.headers.Authorization,
      "Bearer test-resend-key"
    );
    assert.equal(JSON.stringify(resendDelivery).includes("test-resend-key"), false);
    resendAcceptanceId = "";
    await assert.rejects(
      sendCareerEmail({
        application: {
          email: "applicant@example.test",
          fullName: "QA Applicant",
          position: "Software Engineer",
        },
        type: "shortlisted",
      }),
      { code: "EMAIL_PROVIDER_REJECTED" }
    );
    global.fetch = originalFetch;
    process.env.EMAIL_PROVIDER = "smtp";
    process.env.RESEND_API_KEY = originalResendApiKey || "";
    process.env.CAREERS_EMAIL_FROM =
      "Godavari Wave Careers <careers@example.test>";
    process.env.SMTP_HOST = "smtp.gmail.com";

    await assert.rejects(
      sendCareerEmail({
        application: {
          email: "not-an-email",
          fullName: "QA Applicant",
          position: "Software Engineer",
        },
        type: "shortlisted",
      }),
      { code: "EMAIL_INVALID_CANDIDATE" }
    );

    const firstRetry = await readJson(
      await request(
        `/api/admin/applications/${applicationId}/emails/${firstFailedNotification._id}/retry`,
        { method: "POST", token }
      )
    );
    assert.equal(firstRetry.status, 200, JSON.stringify(firstRetry.body));
    assert.ok(firstRetry.body.data, JSON.stringify(firstRetry.body));
    assert.equal(firstRetry.body.data.application.status, "shortlisted");
    assert.deepEqual(transportOptions[1], transportOptions[0]);
    assert.deepEqual(firstRetry.body.data.emailDelivery, {
      status: "sent",
      provider: "smtp",
      providerAccepted: true,
      recipientDeliveryStatus: "unknown",
    });
    assert.equal(
      firstRetry.body.data.application.emailNotifications.find(
        (notification) =>
          notification._id === firstFailedNotification._id
      ).status,
      "sent"
    );
    assert.equal(sentMessages[0].to, "applicant@example.test");
    assert.match(sentMessages[0].subject, /shortlisted/i);
    assert.match(sentMessages[0].from, /Godavari Wave Careers/);

    const unchangedShortlist = await readJson(
      await request(`/api/admin/applications/${applicationId}`, {
        method: "PATCH",
        token,
        body: { status: "shortlisted" },
      })
    );
    assert.equal(unchangedShortlist.status, 200);
    assert.equal(
      sentMessages.length,
      1,
      "unchanged status must not send a duplicate email"
    );

    shouldFailDelivery = true;
    const failedDelivery = await readJson(
      await request(`/api/admin/applications/${applicationId}`, {
        method: "PATCH",
        token,
        body: { status: "rejected" },
      })
    );
    assert.equal(failedDelivery.status, 200, JSON.stringify(failedDelivery.body));
    assert.equal(failedDelivery.body.data.application.status, "rejected");
    assert.equal(failedDelivery.body.data.emailDelivery.status, "failed");
    assert.equal(failedDelivery.body.data.emailDelivery.providerAccepted, false);
    assert.equal(
      failedDelivery.body.data.emailDelivery.recipientDeliveryStatus,
      "unknown"
    );
    assert.match(
      failedDelivery.body.data.emailDelivery.warning,
      /SMTP_USER and SMTP_PASS/
    );
    const failedNotification =
      failedDelivery.body.data.application.emailNotifications.find(
        (notification) => notification.type === "rejected"
      );
    assert.equal(failedNotification.status, "failed");

    shouldFailDelivery = false;
    const missingInterviewDate = await readJson(
      await request(`/api/admin/applications/${applicationId}`, {
        method: "PATCH",
        token,
        body: { status: "interview_scheduled" },
      })
    );
    assert.equal(missingInterviewDate.status, 400);
    assert.equal(sentMessages.length, 1);

    const retried = await readJson(
      await request(
        `/api/admin/applications/${applicationId}/emails/${failedNotification._id}/retry`,
        { method: "POST", token }
      )
    );
    assert.equal(retried.status, 200);
    assert.equal(retried.body.data.application.status, "rejected");
    assert.equal(
      retried.body.data.application.emailNotifications.find(
        (notification) => notification._id === failedNotification._id.toString()
      ).status,
      "sent"
    );

    const rejected = await readJson(
      await request(`/api/admin/applications/${applicationId}`, {
        method: "PATCH",
        token,
        body: { status: "rejected" },
      })
    );
    assert.equal(rejected.status, 200);
    assert.match(sentMessages[1].subject, /application/i);
    assert.equal(sentMessages.length, 2, "unchanged status must not send a duplicate email");

    const scheduled = await readJson(
      await request(`/api/admin/applications/${applicationId}`, {
        method: "PATCH",
        token,
        body: {
          status: "interview_scheduled",
          interviewDate: "2030-07-14",
        },
      })
    );
    assert.equal(scheduled.status, 200);
    assert.equal(sentMessages[2].to, "applicant@example.test");
    assert.match(sentMessages[2].text, /14 July 2030/);
    assert.equal(
      (await JobApplication.findById(applicationId).lean()).interviewDate
        .toISOString()
        .slice(0, 10),
      "2030-07-14"
    );
    const unchangedInterview = await readJson(
      await request(`/api/admin/applications/${applicationId}`, {
        method: "PATCH",
        token,
        body: { status: "interview_scheduled", interviewDate: "2030-07-14" },
      })
    );
    assert.equal(unchangedInterview.status, 200);
    assert.equal(sentMessages.length, 3, "unchanged interview details must not resend");

    const pastInterview = await readJson(
      await request(`/api/admin/applications/${applicationId}`, {
        method: "PATCH",
        token,
        body: {
          status: "interview_scheduled",
          interview: {
            date: "2020-01-01",
            time: "09:00",
            timeZone: "Asia/Kolkata",
            mode: "online",
            location: "https://meet.example.test/room",
          },
        },
      })
    );
    assert.equal(pastInterview.status, 400);
    assert.match(pastInterview.body.message, /future/);

    const rescheduled = await readJson(
      await request(`/api/admin/applications/${applicationId}`, {
        method: "PATCH",
        token,
        body: {
          status: "interview_scheduled",
          interview: {
            date: "2030-07-15",
            time: "12:30",
            timeZone: "Asia/Kolkata",
            mode: "online",
            location: "https://meet.example.test/room",
            interviewerName: "QA Interviewer",
            message: "Please join five minutes early.",
          },
        },
      })
    );
    assert.equal(rescheduled.status, 200);
    assert.equal(rescheduled.body.data.application.interview.time, "12:30");
    assert.match(sentMessages[3].text, /https:\/\/meet\.example\.test\/room/);

    const cancelled = await readJson(
      await request(`/api/admin/applications/${applicationId}/interview/cancel`, {
        method: "POST",
        token,
      })
    );
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.data.application.status, "under_review");
    assert.ok(cancelled.body.data.application.interview.cancelledAt);

    let release;
    deliveryGate = new Promise((resolve) => { release = resolve; });
    const safetyTimer = setTimeout(release, 5000);
    const selected = await readJson(
      await request(`/api/admin/applications/${applicationId}`, {
        method: "PATCH",
        token,
        body: { status: "selected" },
      })
    );
    clearTimeout(safetyTimer);
    release();
    assert.equal(selected.status, 200);
    assert.equal(selected.body.data.application.status, "selected");
    assert.equal(selected.body.data.emailDelivery.status, "pending");
    const notificationId = selected.body.data.emailDelivery.notificationId;
    const deadline = Date.now() + 3000;
    const delivered = () => JobApplication.exists({
      _id: applicationId, status: "selected",
      emailNotifications: { $elemMatch: { _id: notificationId, status: "sent" } },
    });
    while (!(await delivered()) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.ok(await delivered());
    const emailPath = `/api/admin/applications/${applicationId}/emails/${notificationId}`;
    assert.equal((await request(emailPath)).status, 401);
    const tracked = await readJson(await request(emailPath, { token }));
    assert.equal(tracked.body.data.status, "sent");
    assert.equal(sentMessages.length, 6);
    assert.match(sentMessages[5].subject, /congratulations/i);
    const persisted = await JobApplication.findById(applicationId).lean();
    assert.ok(persisted.activity.some((event) => event.action === "interview_rescheduled"));
    assert.ok(persisted.activity.some((event) => event.action === "email_sent"));
  } finally {
    nodemailer.createTransport = originalCreateTransport;
    global.fetch = originalFetch;
    for (const [key, value] of Object.entries(previousMailSettings)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("resume upload failures clean up files and admin deletion removes resumes", async () => {
  const submitted = await readJson(
    await request("/api/job-applications", {
      method: "POST",
      body: applicationPayload(pdfResume),
    })
  );
  assert.equal(submitted.status, 201);
  const applicationId = submitted.body.data.application._id;
  const application = await JobApplication.findById(applicationId)
    .select("+resumeStoredPath")
    .lean();
  const uploadedPath = path.join(process.env.RESUME_UPLOAD_DIR, application.resumeStoredPath);
  await fs.access(uploadedPath);

  const { token } = await createAdmin();
  const deleted = await readJson(
    await request(`/api/admin/applications/${applicationId}`, {
      method: "DELETE",
      token,
    })
  );
  assert.equal(deleted.status, 200);
  await assert.rejects(fs.access(uploadedPath));
  assert.equal(await JobApplication.findById(applicationId), null);

  const originalCreate = JobApplication.create;
  JobApplication.create = async () => {
    throw new Error("forced isolated-test database failure");
  };
  try {
    const failed = await readJson(
      await request("/api/job-applications", {
        method: "POST",
        body: applicationPayload(pdfResume),
      })
    );
    assert.equal(failed.status, 500);
  } finally {
    JobApplication.create = originalCreate;
  }
  assert.deepEqual(await fs.readdir(process.env.RESUME_UPLOAD_DIR), []);
});

test("resume is restored if database deletion fails and legacy deletion removes it", async () => {
  const { token: adminTokenValue } = await createAdmin();
  const submitted = await readJson(
    await request("/api/job-applications", {
      method: "POST",
      body: applicationPayload(pdfResume),
    })
  );
  const applicationId = submitted.body.data.application._id;
  const record = await JobApplication.findById(applicationId)
    .select("+resumeStoredPath")
    .lean();
  const resumePath = path.join(process.env.RESUME_UPLOAD_DIR, record.resumeStoredPath);

  const originalDelete = JobApplication.findByIdAndDelete;
  JobApplication.findByIdAndDelete = () => {
    throw new Error("forced isolated-test database failure");
  };
  try {
    const failed = await readJson(
      await request(`/api/admin/applications/${applicationId}`, {
        method: "DELETE",
        token: adminTokenValue,
      })
    );
    assert.equal(failed.status, 500);
  } finally {
    JobApplication.findByIdAndDelete = originalDelete;
  }
  await fs.access(resumePath);
  assert.ok(await JobApplication.findById(applicationId));

  const { token: userAdminToken } = await createUser({
    email: "legacy-admin@example.test",
  });
  const legacyDelete = await readJson(
    await request(`/api/job-applications/${applicationId}`, {
      method: "DELETE",
      token: userAdminToken,
    })
  );
  assert.equal(legacyDelete.status, 200);
  await assert.rejects(fs.access(resumePath));
});

test("phone migration preserves branch data and seed and chat agree", async () => {
  const { seedBranches } = require("../seeds/branchSeed");
  const old = await Branch.create(branchPayload({ city: "RAJAHMUNDRY" }));
  const before = await Branch.findById(old._id).lean();
  await seedBranches();
  assert.equal(await Branch.countDocuments(), 1);
  await seedBranches({ insertMissing: true });
  await seedBranches({ insertMissing: true });
  assert.equal(await Branch.countDocuments(), 4);
  assert.deepEqual(await Branch.findById(old._id).lean(), {
    ...before, phones: ["+91 7799822811"],
  });
  for (const [city, number] of Object.entries({
    Rajahmundry: "7799822811", Hyderabad: "7799822121",
    Visakhapatnam: "7799822366", Vijayawada: "7799822811",
  })) {
    const row = await Branch.findOne({ city }).collation({ locale: "en", strength: 2 });
    assert.deepEqual(row.phones, ["+91 " + number]);
    const { reply } = buildVerifiedFallbackReply(city + " branch phone", []);
    assert.ok(reply.includes("(tel:+91" + number + ")"));
  }
  assert.match(buildVerifiedFallbackReply("Kakinada phone", []).reply, /tel:\+917799822488/);
  const chat = await readJson(await request("/api/chat", {
    method: "POST",
    body: { sessionId: "branch-directory-test", messages: [{ role: "user", content: "List all branch phone numbers" }] },
  }));
  assert.equal(chat.status, 200);
  assert.deepEqual(chat.body.data.reply.match(/tel:\+91\d{10}/g).sort(), [
    "tel:+917799822121", "tel:+917799822366", "tel:+917799822488", "tel:+917799822811", "tel:+917799822811",
  ]);
  // The chat endpoint saves history asynchronously after responding.
  const deadline = Date.now() + 3000;
  let saved;
  do {
    saved = await ChatConversation.findOne({ sessionId: "branch-directory-test" }).lean();
    if (!saved) await new Promise((resolve) => setTimeout(resolve, 20));
  } while (!saved && Date.now() < deadline);
  assert.equal(saved?.lastReply, chat.body.data.reply);
});
