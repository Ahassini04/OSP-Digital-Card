import { PKPass } from "passkit-generator";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { getSupabase } from "../models/database";
import type { AddPointsResult, RedeemPointsResult, PassResult } from "../types";

const PASS_TYPE_ID = process.env.PASS_TYPE_ID || "pass.com.osp.digitalstamp";
const TEAM_ID = process.env.TEAM_ID || "YOUR_TEAM_ID";
const WEB_SERVICE_URL = process.env.WEB_SERVICE_URL || "";

const TEMPLATE_DIR = path.join(process.cwd(), "assets/pass");
const CERTS_DIR = path.join(process.cwd(), "certs");

export async function createPass(customerId: string): Promise<PassResult> {
  const supabase = getSupabase();

  const { data: customer, error: custErr } = await supabase
    .from("customers")
    .select("*")
    .eq("id", customerId)
    .maybeSingle();

  if (custErr) throw custErr;
  if (!customer) throw new Error("Customer not found");

  const { data: existingPass } = await supabase
    .from("passes")
    .select("serial_number, auth_token")
    .eq("customer_id", customerId)
    .order("last_updated", { ascending: false })
    .limit(1)
    .maybeSingle();

  const serialNumber = existingPass?.serial_number || crypto.randomUUID();
  const authToken = existingPass?.auth_token || crypto.randomUUID();

  // Load certs from env vars (base64-encoded) or fall back to local files
  function loadCert(envVar: string, filePath: string): Buffer {
    if (process.env[envVar]) {
      return Buffer.from(process.env[envVar]!, "base64");
    }
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath);
    }
    throw new Error(`Missing certificate: set ${envVar} env var or provide ${filePath}`);
  }

  const certOptions: Record<string, Buffer | string> = {
    wwdr: loadCert("WWDR_CERT", path.join(CERTS_DIR, "wwdr.pem")),
    signerCert: loadCert("SIGNER_CERT", path.join(CERTS_DIR, "signerCert.pem")),
    signerKey: loadCert("SIGNER_KEY", path.join(CERTS_DIR, "signerKey.pem")),
  };
  if (process.env.SIGNER_KEY_PASSPHRASE) {
    certOptions.signerKeyPassphrase = process.env.SIGNER_KEY_PASSPHRASE;
  }

  const passFields: Record<string, any> = {
    formatVersion: 1,
    serialNumber,
    passTypeIdentifier: PASS_TYPE_ID,
    teamIdentifier: TEAM_ID,
    organizationName: "Orphan Sponsorship Program",
    description: "OSP Coffee Cart Loyalty Card",
    foregroundColor: "rgb(40, 55, 80)",
    backgroundColor: "rgb(240, 245, 252)",
    labelColor: "rgb(0, 122, 255)",
    sharingProhibited: true,
  };

  if (WEB_SERVICE_URL) {
    passFields.webServiceURL = WEB_SERVICE_URL;
    passFields.authenticationToken = authToken;
  }

  const pass = new PKPass(
    {},
    certOptions as any,
    passFields
  );

  const staticImages = [
    "icon.png",
    "icon@2x.png",
    "logo.png",
    "logo@2x.png",
    "strip.png",
    "strip@2x.png",
    "thumbnail.png",
    "thumbnail@2x.png",
  ];
  for (const img of staticImages) {
    const imgPath = path.join(TEMPLATE_DIR, img);
    if (fs.existsSync(imgPath)) {
      pass.addBuffer(img, fs.readFileSync(imgPath));
    }
  }

  pass.type = "storeCard";

  if (customer.voided) {
    (pass.props as any).voided = true;

    pass.headerFields.push({
      key: "status",
      label: "STATUS",
      value: "Deactivated",
    });

    pass.backFields.push({
      key: "info",
      label: "Card Deactivated",
      value: "This loyalty card has been deactivated. Please visit the coffee cart or register again at the join page to get a new card.",
    });
  } else {
    pass.headerFields.push({
      key: "points",
      label: "POINTS",
      value: `${customer.points_balance}`,
      changeMessage: "You now have %@ points.",
    });

    pass.secondaryFields.push({
      key: "earned",
      label: "TOTAL EARNED",
      value: `${customer.total_points_earned}`,
    });

    pass.secondaryFields.push({
      key: "redeemed",
      label: "REDEEMED",
      value: `${customer.total_points_redeemed}`,
    });

    pass.backFields.push({
      key: "info",
      label: "How it works",
      value: "Earn points with every purchase! Show your QR code to the barista and they\u2019ll add points to your card.\n\nSave up your points and redeem them for free drinks and treats.",
    });
  }

  pass.setBarcodes({
    message: `osp-stamp://${customerId}`,
    format: "PKBarcodeFormatQR",
    messageEncoding: "iso-8859-1",
  });

  if (existingPass) {
    await supabase
      .from("passes")
      .update({ last_updated: new Date().toISOString() })
      .eq("serial_number", serialNumber);
  } else {
    await supabase.from("passes").insert({
      serial_number: serialNumber,
      customer_id: customerId,
      auth_token: authToken,
    });
  }

  const buffer = pass.getAsBuffer();
  return { buffer, serialNumber, authToken };
}

export async function addPoints(customerId: string, points: number): Promise<AddPointsResult> {
  if (points <= 0) {
    throw new Error("Points must be greater than zero");
  }

  const supabase = getSupabase();

  const { data: customer, error: custErr } = await supabase
    .from("customers")
    .select("*")
    .eq("id", customerId)
    .maybeSingle();

  if (custErr) throw custErr;
  if (!customer) throw new Error("Customer not found");

  const newBalance = customer.points_balance + points;
  const newTotalEarned = customer.total_points_earned + points;

  await supabase
    .from("customers")
    .update({
      points_balance: newBalance,
      total_points_earned: newTotalEarned,
      updated_at: new Date().toISOString(),
    })
    .eq("id", customerId);

  await supabase.from("point_events").insert({
    customer_id: customerId,
    event_type: "earn",
    points,
  });

  return {
    pointsAdded: points,
    newBalance,
    totalEarned: newTotalEarned,
  };
}

export async function redeemPoints(customerId: string, points: number): Promise<RedeemPointsResult> {
  if (points <= 0) {
    throw new Error("Points must be greater than zero");
  }

  const supabase = getSupabase();

  const { data: customer, error: custErr } = await supabase
    .from("customers")
    .select("*")
    .eq("id", customerId)
    .maybeSingle();

  if (custErr) throw custErr;
  if (!customer) throw new Error("Customer not found");

  if (customer.points_balance < points) {
    throw new Error(`Not enough points. Balance: ${customer.points_balance}`);
  }

  const newBalance = customer.points_balance - points;
  const newTotalRedeemed = customer.total_points_redeemed + points;

  await supabase
    .from("customers")
    .update({
      points_balance: newBalance,
      total_points_redeemed: newTotalRedeemed,
      updated_at: new Date().toISOString(),
    })
    .eq("id", customerId);

  await supabase.from("point_events").insert({
    customer_id: customerId,
    event_type: "redeem",
    points,
  });

  return {
    pointsRedeemed: points,
    newBalance,
    totalRedeemed: newTotalRedeemed,
  };
}
