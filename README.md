# OSP Digital Stamp

A digital loyalty card for the Orphan Sponsorship Program (OSP) at the University of Toronto Muslim Students' Association, used at its coffee cart, bake sales and events. Members sign up on their phone, get a card in Apple Wallet or Google Wallet, and earn points on every purchase that they redeem for free drinks and treats. It is in production and currently being piloted with MSA members.

**Stack:** TypeScript, Node.js, Express 5, Supabase (Postgres + Storage), Apple Wallet (PassKit), APNs over HTTP/2, Google Wallet API, Railway.

## How it works

1. A customer opens `/join` and enters their name and email.
2. The server signs an Apple Wallet pass (`.pkpass`) with a QR code, or sends Android users to Google's "Add to Google Wallet" page.
3. At the cart, a volunteer scans the QR code from the admin dashboard and adds or redeems points.
4. The server pushes the change to the phone, and the card in Wallet updates within seconds.

## Highlights

- **Apple Wallet web service.** Implements Apple's 5-endpoint pass web service protocol (device registration, unregistration, serial lookup, latest pass, client logs) so phones register for and fetch card updates.
- **Live updates.** Point changes trigger an APNs push over HTTP/2 to every device holding that card; Google cards are patched through the Google Wallet API.
- **Admin dashboard.** QR scanning, member search and history, add/redeem/set points, deactivate and reactivate cards, usage stats, and a wallet design editor with live test passes.
- **Security.** Session cookies expire after 12 hours, password checks use constant-time comparison, failed logins are rate limited per client IP, and balance edits and design changes need their own passwords.
- **Free-tier friendly.** Uploaded card images live in a private Supabase Storage bucket and are restored on boot, because Railway's disk is wiped on every deploy.

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure Apple Wallet certificates

You need an [Apple Developer account](https://developer.apple.com) ($99/year) to sign passes.

1. Go to **Certificates, Identifiers & Profiles** in the Apple Developer portal
2. Under **Identifiers**, create a new **Pass Type ID** (e.g., `pass.com.osp.digitalstamp`)
3. Create a **Pass Type ID Certificate** for it
4. Download the certificate and export it from Keychain Access as a `.p12` file
5. Convert to PEM files:

```bash
mkdir certs

# Extract the certificate
openssl pkcs12 -in certificate.p12 -clcerts -nokeys -out certs/signerCert.pem

# Extract the private key
openssl pkcs12 -in certificate.p12 -nocerts -out certs/signerKey.pem

# Download Apple's WWDR certificate (G4)
curl -o certs/wwdr.pem https://www.apple.com/certificateauthority/AppleWWDRCAG4.cer
openssl x509 -inform DER -in certs/wwdr.pem -out certs/wwdr.pem
```

For production deployment, base64-encode the PEM files and set them as environment variables (`WWDR_CERT`, `SIGNER_CERT`, `SIGNER_KEY`).

### 3. Configure environment

Create a `.env` file with the following variables:

```
SUPABASE_URL=your_supabase_project_url
SUPABASE_SECRET_KEY=your_supabase_secret_key
PASS_TYPE_ID=pass.com.osp.digitalstamp
TEAM_ID=your_apple_team_id
WEB_SERVICE_URL=https://your-deployed-domain.com
SESSION_SECRET=your_session_secret
ADMIN_USERNAME=admin
ADMIN_PASSWORD=your_admin_password
POINTS_CHANGE_PASSWORD=your_points_edit_password
DESIGN_CHANGE_PASSWORD=your_wallet_design_password
```

Optional: Google Wallet (Android) cards. Leave these unset to keep Android off; the join page then tells Android users cards aren't available yet:

```
GOOGLE_WALLET_ISSUER_ID=your_issuer_id
GOOGLE_WALLET_CREDENTIALS=base64_of_service_account_json
```

Locally you can instead drop the service account JSON at `certs/google-wallet-key.json`. `WEB_SERVICE_URL` must be set, because Google fetches the card's logo and banner from it.

Required for card re-downloads. If someone enters an email that's already registered, their card link is emailed to them rather than shown in the browser. Railway blocks SMTP on the Hobby plan, so this goes through the Google Apps Script in `scripts/send-card-email.gs`. Deploy it as a web app from the mailbox that should send the email (execute as "Me", access "Anyone"), with `SECRET` set to the same value as `EMAIL_SCRIPT_SECRET`:

```
EMAIL_SCRIPT_URL=your_apps_script_web_app_url
EMAIL_SCRIPT_SECRET=a_long_random_secret
```

`ADMIN_USERNAME` and `ADMIN_PASSWORD` are the dashboard login, so changing them takes effect on the next deploy. `POINTS_CHANGE_PASSWORD` confirms manual balance edits and `DESIGN_CHANGE_PASSWORD` unlocks the wallet design editor. If any of these passwords is unset, that action is refused.

Dashboard logins last 12 hours. To sign everyone out sooner, for example after losing a phone, change `SESSION_SECRET`.

### 4. Run the server

```bash
# Development (auto-reload)
npm run dev

# Production
npm run build
npm start
```

## Pages

| URL | Description |
|-----|-------------|
| `/join` | Public sign-up page for new members |
| `/admin` | Admin dashboard (login required) |
| `/admin/login` | Admin login page |

## API Endpoints

### Public

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/join` | Register and download a .pkpass |
| GET | `/api/invite-qr` | Generate a QR code PNG linking to the join page |
| GET | `/api/health` | Health check (also pings the database) |

### Admin API (requires login)

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/admin/api/login` | Log in |
| POST | `/admin/api/logout` | Log out |
| GET | `/admin/api/members` | List all members |
| POST | `/admin/api/members` | Create a member |
| GET | `/admin/api/members/:id` | Get member detail + point history |
| PUT | `/admin/api/members/:id` | Edit member info |
| DELETE | `/admin/api/members/:id` | Void (deactivate) a member |
| POST | `/admin/api/members/:id/reactivate` | Reactivate a voided member |
| POST | `/admin/api/scan` | Scan a QR code to look up a member |
| POST | `/admin/api/members/:id/add-points` | Add points to a member |
| POST | `/admin/api/members/:id/redeem-points` | Redeem points for a member |
| POST | `/admin/api/members/:id/set-points` | Set a balance directly (needs `POINTS_CHANGE_PASSWORD`) |
| GET | `/admin/api/stats` | Dashboard stats |
| GET/POST | `/admin/api/wallet-design` | Read or save the card design (saving needs `DESIGN_CHANGE_PASSWORD`) |

### Apple Wallet Web Service

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/v1/devices/:deviceId/registrations/:passTypeId/:serial` | Register device for push updates |
| DELETE | `/v1/devices/:deviceId/registrations/:passTypeId/:serial` | Unregister device |
| GET | `/v1/devices/:deviceId/registrations/:passTypeId` | Get updated serial numbers |
| GET | `/v1/passes/:passTypeId/:serial` | Get latest pass |
| POST | `/v1/log` | Apple Wallet client error logs |

## Project structure

```
src/
  server.ts                  Express app entry point
  types.ts                   Shared TypeScript types
  routes/
    join.ts                  Public self-service join flow
    wallet.ts                Apple Wallet web service protocol
    admin/
      auth.ts                Login, logout, failed-login limits
      members.ts             Members, scanning, points
      stats.ts               Dashboard stats
      wallet-design.ts       Card design editor and test passes
      _shared.ts             Auth middleware and password checks
  services/
    passService.ts           Pass generation and points logic
    apnsService.ts           APNs pushes for pass updates
    googleWalletService.ts   Google Wallet cards
    emailService.ts          Card re-download emails
    imageStore.ts            Card images in Supabase Storage
  models/database.ts         Supabase client
  utils/certs.ts             Certificate loader (env var or file)
  views/                     Dashboard, login and join pages
assets/pass/                 Default pass images
public/                      Dashboard CSS and JS
scripts/send-card-email.gs   Google Apps Script mail relay
supabase-schema.sql          Database schema
```

## Google Wallet (Android)

Android visitors to `/join` are sent to Google's "Add to Google Wallet" page instead of downloading a `.pkpass`. Each member's Google card carries the same `osp-loyalty://<id>` QR code, so the dashboard scanner works for both. Points, deactivation and design changes are synced to Google, and Google pushes them to the phone.

One-time setup:

1. In the [Google Pay & Wallet Console](https://pay.google.com/business/console), create an issuer account and note the **Issuer ID**.
2. In [Google Cloud Console](https://console.cloud.google.com), create a project, enable the **Google Wallet API**, create a **service account**, and download a JSON key for it.
3. Back in the Wallet Console, under **Users**, invite the service account's email with **Developer** access.
4. Set `GOOGLE_WALLET_ISSUER_ID` and `GOOGLE_WALLET_CREDENTIALS` (`base64 -i key.json`).
5. Until Google approves publishing access, only accounts added as test users in the console can save the card. Request publishing access in the console once you've tested it.

Google's loyalty layout is fixed: background colour, logo, banner (strip image), program name, member name, points and earned total, plus the back-of-card text. Text colour, label colour and custom field layouts are Apple-only.

## Deployment

The app is designed to deploy on **Railway** ($1/month) with a **Supabase** free-tier database.

1. Push to GitHub
2. Connect the repo in Railway
3. Set all environment variables (including base64-encoded certs)
4. Railway builds with `npm run build` and starts with `npm start`

Images uploaded in the design editor are kept in a private Supabase Storage bucket (`pass-images`, created automatically) and copied back to `assets/pass` at startup, because Railway's disk is wiped on every deploy. The defaults in `assets/pass` are used for anything not in the bucket, so removing an uploaded logo or icon brings the bundled one back after the next deploy.

Set up a cron job to ping `/api/health` every few days to prevent the Supabase free-tier database from sleeping.
