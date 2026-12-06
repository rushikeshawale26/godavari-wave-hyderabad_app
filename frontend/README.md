# React + TypeScript + Vite

## Local development with the API

Run the backend and frontend in separate terminals. From `backend`, run
`npm run dev`; from `frontend`, run `npm run dev`. The backend needs a valid
`MONGO_URI` in `backend/.env` and listens on port `5000` by default. Vite proxies
`/api` requests to `http://localhost:5000`; set `API_PROXY_TARGET` if the backend
uses a different address. An empty careers list is a valid response when there
are no active openings.

## Careers, assistant, and visitor count

Set `VITE_RECRUITMENT_EMAIL` in the frontend environment to override the
verified recruitment email in `frontend/.env.example`. The careers form opens
a prefilled email draft; the visitor must attach a resume and send it manually.
Opening the draft does not submit an application to the website.

The backend uses `OPENAI_API_KEY` for AI replies. Set `HR_WHATSAPP_NUMBER` only
after the official number is verified; when unset, the assistant offers the HR
email instead. For production visitor counting, set a private
`VISITOR_ID_HASH_SECRET`; `VISITOR_COUNT_PERIOD_DAYS` defaults to 30. Visitor
tracking is disabled outside production.

Admin application status emails (shortlisting, selection, rejection, and
interview scheduling, rescheduling, or cancellation) use the configured email
provider. Status and interview changes are saved independently of email
delivery. Pending, sent, and failed attempts are recorded on the application;
failed notifications can be retried from its profile. The admin dashboard's
**Verify Email Setup** action checks provider connectivity without sending a
candidate email or returning credentials.

The backend CLI uses the same environment loader, provider configuration, and
transporter as the dashboard:

```powershell
cd backend
npm run email:verify
```

This confirms SMTP authentication/configuration, not email acceptance or
recipient delivery. To send one branded test email through the same service,
use only an address you own or are explicitly authorized to test:

```powershell
npm run email:test -- --to authorized-test-address@example.com --confirm-authorized-recipient
```

The test command reports provider acceptance separately; it does not claim
that the message reached the recipient's inbox. Email diagnostic logs include
the active backend runtime, SMTP host/port/TLS mode, and configuration source
labels, but never credentials or applicant contact details. The local email
service refreshes these settings from `backend/.env` before each verification
or send (shell/platform environment variables retain precedence). Render
environment changes still require a service restart or redeploy.

For SMTP, set `EMAIL_PROVIDER=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
`SMTP_PASS`, and optionally `CAREERS_EMAIL_FROM` in `backend/.env`. Gmail must
use `SMTP_HOST=smtp.gmail.com` and `SMTP_PORT=587` (STARTTLS); `SMTP_USER` is
the Gmail address and `SMTP_PASS` must be a Google App Password created with
2-Step Verification enabled, not the normal account password. For Render Free
Plan deployments where outbound SMTP is unavailable, use Resend over HTTPS:
set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and `CAREERS_EMAIL_FROM` to a
sender on a domain verified with Resend. The Render blueprint declares both
provider configurations but contains no secrets; only set the credentials for
the selected provider. Resend's setup check also confirms that the configured
sender domain is verified. A sending-only API key may not permit domain-list
verification; in that case, the dashboard clearly reports the check as
unverified, while actual email delivery is marked sent only after Resend accepts
the message.

Optional `CAREERS_CONTACT_EMAIL`, `CAREERS_CONTACT_PHONE`,
`COMPANY_WEBSITE_URL`, and `CAREERS_LOGO_URL` customize the candidate-facing
email footer and branding. Email environment variables are loaded from
`backend/.env` for local runs and from the service environment on Render.

## Admin security and activity log retention

The Admin Settings log panel displays the configured recent window by default
and lets authorized administrators view the security-log archive. Routine
admin activity is retained for 30 days by default; security events are retained
for at least 180 days by default. Retention uses each record's original
`createdAt` timestamp. Security events do not include passwords, API keys,
tokens, or submitted credentials.

Configure these values in `backend/.env` or the Render service environment:

```env
ADMIN_ACTIVITY_LOG_RETENTION_DAYS=30
SECURITY_LOG_RETENTION_DAYS=180
DASHBOARD_LOG_VISIBLE_DAYS=30
```

The settings are validated at backend startup. Security retention cannot be
configured below 180 days, and the dashboard-visible period cannot exceed
either retention period. MongoDB 5.1 or later is required for the partial TTL
indexes that protect records placed on legal hold or an active investigation.
MongoDB's TTL monitor performs expiration independently of the dashboard and
continues while the API is offline.

TTL indexes are deliberately not created automatically on API startup. Before
applying them to an existing database, run the dry-run report against the
intended MongoDB environment:

```powershell
cd backend
npm run logs:retention:dry-run
```

Review the counts and mark any legal-hold or investigation records in
**Admin Settings → Security & Admin Activity Logs**. If the report shows
unclassified legacy records, include the explicit acknowledgement below only
after reviewing those records. The apply command prints the report again and
requires confirmation:

```powershell
npm run logs:retention:apply -- --confirm-retention-changes --include-unclassified
```

Omit `--include-unclassified` when the report shows no unclassified records.
The script only classifies eligible legacy log records and creates TTL indexes
on `adminactivities.createdAt` and `securitylogs.createdAt`; it does not touch
business collections. MongoDB expires eligible records asynchronously after
the configured age. Records marked for legal hold or an active investigation
are excluded from the TTL indexes until an authorized administrator releases
the hold. The indexes persist across backend restarts and must be applied
separately in each MongoDB environment. Do not run the apply command against
production until the dry-run results and any required holds have been
reviewed.

Run `node scripts/seedJobOpenings.js` from `backend` to create the three
approved openings idempotently. Admin job-opening create/update/delete routes
remain protected by the existing authentication middleware.

The visitor API exposes `GET /api/website-visitors` and
`POST /api/website-visitors/visit`. The chatbot continues to use
`GET /api/chat/status` and `POST /api/chat`.

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://npmx.dev/package/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://npmx.dev/package/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```
