const { PKPass } = require("passkit-generator");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { getDb } = require("../models/database");

const MAX_STAMPS = 10;
const PASS_TYPE_ID = process.env.PASS_TYPE_ID || "pass.com.osp.digitalstamp";
const TEAM_ID = process.env.TEAM_ID || "YOUR_TEAM_ID";

const TEMPLATE_DIR = path.join(__dirname, "../../pass-template/storeCard.pass");
const CERTS_DIR = path.join(__dirname, "../../certs");

function getStampProgressBar(current, max) {
  const filled = "●".repeat(current);
  const empty = "○".repeat(max - current);
  return filled + empty;
}

async function createPass(customerId) {
  const db = getDb();
  const customer = db
    .prepare("SELECT * FROM customers WHERE id = ?")
    .get(customerId);

  if (!customer) {
    throw new Error("Customer not found");
  }

  const serialNumber = crypto.randomUUID();
  const authToken = crypto.randomUUID();

  // Check for certificate files
  const signerCertPath = path.join(CERTS_DIR, "signerCert.pem");
  const signerKeyPath = path.join(CERTS_DIR, "signerKey.pem");
  const wwdrPath = path.join(CERTS_DIR, "wwdr.pem");

  if (
    !fs.existsSync(signerCertPath) ||
    !fs.existsSync(signerKeyPath) ||
    !fs.existsSync(wwdrPath)
  ) {
    throw new Error(
      "Missing Apple certificates. See README for setup instructions."
    );
  }

  const certOptions = {
    wwdr: fs.readFileSync(wwdrPath),
    signerCert: fs.readFileSync(signerCertPath),
    signerKey: fs.readFileSync(signerKeyPath),
  };
  if (process.env.SIGNER_KEY_PASSPHRASE) {
    certOptions.signerKeyPassphrase = process.env.SIGNER_KEY_PASSPHRASE;
  }

  const pass = new PKPass(
    {},
    certOptions,
    {
      formatVersion: 1,
      serialNumber,
      passTypeIdentifier: PASS_TYPE_ID,
      teamIdentifier: TEAM_ID,
      organizationName: "OSP Coffee Cart",
      description: "OSP Coffee Cart Loyalty Card",
      logoText: "OSP Coffee",
      foregroundColor: "rgb(255, 255, 255)",
      backgroundColor: "rgb(101, 67, 33)",
      labelColor: "rgb(255, 222, 173)",
    }
  );

  // Add images from template
  const imageFiles = [
    "icon.png",
    "icon@2x.png",
    "logo.png",
    "logo@2x.png",
    "strip.png",
    "strip@2x.png",
  ];
  for (const img of imageFiles) {
    const imgPath = path.join(TEMPLATE_DIR, img);
    if (fs.existsSync(imgPath)) {
      pass.addBuffer(img, fs.readFileSync(imgPath));
    }
  }

  pass.type = "storeCard";

  pass.headerFields.push({
    key: "stamps",
    label: "STAMPS",
    value: `${customer.current_stamps} / ${MAX_STAMPS}`,
  });

  pass.primaryFields.push({
    key: "reward",
    label: "REWARD",
    value: "Free Coffee",
  });

  pass.secondaryFields.push({
    key: "name",
    label: "CUSTOMER",
    value: customer.name,
  });

  pass.auxiliaryFields.push({
    key: "progress",
    label: "PROGRESS",
    value: getStampProgressBar(customer.current_stamps, MAX_STAMPS),
  });

  pass.backFields.push(
    {
      key: "info",
      label: "How it works",
      value: `Collect ${MAX_STAMPS} stamps to earn a free coffee! Show your QR code to the barista each time you make a purchase.`,
    },
    {
      key: "terms",
      label: "Terms & Conditions",
      value:
        "One stamp per purchase. Reward must be redeemed within 30 days of earning. Cannot be combined with other offers.",
    }
  );

  pass.setBarcodes({
    message: `osp-stamp://${customerId}`,
    format: "PKBarcodeFormatQR",
    messageEncoding: "iso-8859-1",
  });

  // Save pass record to database
  db.prepare(
    "INSERT INTO passes (serial_number, customer_id, auth_token) VALUES (?, ?, ?)"
  ).run(serialNumber, customerId, authToken);

  const buffer = pass.getAsBuffer();
  return { buffer, serialNumber, authToken };
}

function addStamp(customerId) {
  const db = getDb();
  const customer = db
    .prepare("SELECT * FROM customers WHERE id = ?")
    .get(customerId);

  if (!customer) {
    throw new Error("Customer not found");
  }

  let newStamps = customer.current_stamps + 1;
  let rewardEarned = false;

  if (newStamps >= MAX_STAMPS) {
    // Earned a free coffee!
    db.prepare(
      `UPDATE customers
       SET current_stamps = 0,
           total_stamps = total_stamps + 1,
           rewards_earned = rewards_earned + 1,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(customerId);
    newStamps = 0;
    rewardEarned = true;
  } else {
    db.prepare(
      `UPDATE customers
       SET current_stamps = ?,
           total_stamps = total_stamps + 1,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(newStamps, customerId);
  }

  // Log the event
  db.prepare(
    "INSERT INTO stamp_events (customer_id, event_type) VALUES (?, 'stamp')"
  ).run(customerId);

  return {
    currentStamps: newStamps,
    maxStamps: MAX_STAMPS,
    rewardEarned,
    totalStamps: customer.total_stamps + 1,
  };
}

function redeemReward(customerId) {
  const db = getDb();
  const customer = db
    .prepare("SELECT * FROM customers WHERE id = ?")
    .get(customerId);

  if (!customer) {
    throw new Error("Customer not found");
  }

  const availableRewards = customer.rewards_earned - customer.rewards_redeemed;
  if (availableRewards <= 0) {
    throw new Error("No rewards available to redeem");
  }

  db.prepare(
    `UPDATE customers
     SET rewards_redeemed = rewards_redeemed + 1,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(customerId);

  db.prepare(
    "INSERT INTO stamp_events (customer_id, event_type) VALUES (?, 'redeem')"
  ).run(customerId);

  return {
    remainingRewards: availableRewards - 1,
    totalRedeemed: customer.rewards_redeemed + 1,
  };
}

module.exports = { createPass, addStamp, redeemReward, MAX_STAMPS };
