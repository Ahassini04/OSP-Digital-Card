# OSP Digital Stamp

A digital loyalty card for the OSP Coffee Cart, delivered via Apple Wallet. Customers earn points with every purchase and redeem them for free drinks and treats.

## How It Works

1. Customer visits `/join` and enters their name and email
2. Server generates a signed Apple Wallet pass (.pkpass) with a QR code
3. Customer adds the pass to their iPhone Wallet
4. Barista scans the QR code via the admin dashboard and adds points
5. Points accumulate and can be redeemed for rewards

## Features

- **Apple Wallet integration** — passes auto-update via push notifications when points change
- **Admin dashboard** — scan QR codes, manage members, add/redeem points
- **Self-service join page** — customers register and get their pass instantly
- **Voiding support** — deactivated members see a "Deactivated" status on their pass
- **Re-join flow** — voided members can re-register to get a fresh card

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

`POINTS_CHANGE_PASSWORD` confirms manual balance edits and `DESIGN_CHANGE_PASSWORD` unlocks the wallet design editor. If either is unset, that action is refused.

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

### Customer API

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/customers/register` | Register a new customer |
| GET | `/api/customers/:id` | Get customer info |
| GET | `/api/customers` | List all customers |
| GET | `/api/customers/lookup/:identifier` | Look up by phone or email |
| POST | `/api/customers/:id/add-points` | Add points |
| POST | `/api/customers/:id/redeem-points` | Redeem points |
| POST | `/api/customers/:id/pass` | Generate & download .pkpass |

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
| POST | `/admin/api/scan` | Scan a QR code to look up a member |
| POST | `/admin/api/members/:id/add-points` | Add points to a member |
| POST | `/admin/api/members/:id/redeem-points` | Redeem points for a member |

### Apple Wallet Web Service

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/v1/devices/:deviceId/registrations/:passTypeId/:serial` | Register device for push updates |
| DELETE | `/v1/devices/:deviceId/registrations/:passTypeId/:serial` | Unregister device |
| GET | `/v1/devices/:deviceId/registrations/:passTypeId` | Get updated serial numbers |
| GET | `/v1/passes/:passTypeId/:serial` | Get latest pass |
| POST | `/v1/log` | Apple Wallet client error logs |

## Project Structure

```
├── src/
│   ├── server.ts              # Express app entry point
│   ├── types.ts               # Shared TypeScript types
│   ├── routes/
│   │   ├── admin.ts           # Admin dashboard & member management
│   │   ├── customers.ts       # Customer registration & lookup
│   │   ├── stamps.ts          # Points add/redeem & pass download
│   │   ├── join.ts            # Public self-service join flow
│   │   └── wallet.ts          # Apple Wallet web service protocol
│   ├── services/
│   │   ├── passService.ts     # Apple Wallet pass generation & points logic
│   │   └── apnsService.ts     # APNs push notifications for pass updates
│   ├── utils/
│   │   └── certs.ts           # Certificate loader (env var or file fallback)
│   ├── models/
│   │   └── database.ts        # Supabase client
│   └── views/
│       ├── dashboard.html     # Admin dashboard UI
│       ├── login.html         # Admin login page
│       └── join.html          # Public join page
├── assets/
│   └── pass/                  # Pass images (icon, logo, thumbnail)
├── certs/                     # Apple certificates (gitignored)
├── public/                    # Static web files (CSS, JS)
└── tsconfig.json
```

## Deployment

The app is designed to deploy on **Railway** ($1/month) with a **Supabase** free-tier database.

1. Push to GitHub
2. Connect the repo in Railway
3. Set all environment variables (including base64-encoded certs)
4. Railway builds with `npm run build` and starts with `npm start`

Set up a cron job to ping `/api/health` every few days to prevent the Supabase free-tier database from sleeping.
