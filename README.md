# OSP Digital Stamp

A digital loyalty stamp card for OSP Coffee Cart, delivered via Apple Wallet.

Customers collect stamps with each purchase — after 10 stamps, they earn a free coffee.

## How It Works

1. Customer registers (name + phone or email)
2. Server generates an Apple Wallet pass (.pkpass) with a QR code
3. Customer adds the pass to their iPhone Wallet
4. Barista scans the QR code on each visit to add a stamp
5. After 10 stamps, the customer earns a free coffee reward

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

### 3. Configure environment

```bash
cp .env.example .env
# Edit .env with your Team ID and Pass Type ID
```

### 4. Run the server

```bash
npm start
# or for development with auto-reload:
npm run dev
```

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/customers/register` | Register a new customer |
| GET | `/api/customers/:id` | Get customer info |
| GET | `/api/customers` | List all customers |
| POST | `/api/customers/:id/stamp` | Add a stamp |
| POST | `/api/customers/:id/redeem` | Redeem a reward |
| POST | `/api/customers/:id/pass` | Generate & download .pkpass |

### Example: Register a customer

```bash
curl -X POST http://localhost:3000/api/customers/register \
  -H "Content-Type: application/json" \
  -d '{"name": "Jane Doe", "phone": "555-1234"}'
```

### Example: Add a stamp

```bash
curl -X POST http://localhost:3000/api/customers/<id>/stamp
```

## Project Structure

```
├── src/
│   ├── server.js              # Express app entry point
│   ├── routes/
│   │   ├── customers.js       # Customer registration & lookup
│   │   └── stamps.js          # Stamp & reward endpoints
│   ├── services/
│   │   └── passService.js     # Apple Wallet pass generation
│   └── models/
│       └── database.js        # SQLite database schema
├── pass-template/
│   └── storeCard.pass/        # Pass template assets
├── certs/                     # Apple certificates (gitignored)
├── data/                      # SQLite database (gitignored)
└── public/                    # Static web files
```
