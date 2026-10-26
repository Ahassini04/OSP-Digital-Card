import { PKPass } from "passkit-generator";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { getSupabase } from "../models/database";
import { loadCert } from "../utils/certs";
import type { AddPointsResult, RedeemPointsResult, PassResult } from "../types";

const PASS_TYPE_ID = process.env.PASS_TYPE_ID || "pass.com.osp.digitalstamp";
const TEAM_ID = process.env.TEAM_ID || "YOUR_TEAM_ID";
const WEB_SERVICE_URL = process.env.WEB_SERVICE_URL || "";

const TEMPLATE_DIR = path.join(process.cwd(), "assets/pass");
const CERTS_DIR = path.join(process.cwd(), "certs");

// Deep navy with teal labels to match the OSP logo.
export const DEFAULT_DESIGN = {
  foreground_color: "rgb(255, 255, 255)",
  background_color: "rgb(18, 38, 64)",
  label_color: "rgb(120, 214, 224)",
  organization_name: "Orphan Sponsorship Program",
  description: "OSP Digital Loyalty Card",
  logo_text: "",
  header_fields: [{ key: "points", label: "POINTS", value: "{{points_balance}}", changeMessage: "You now have %@ points." }],
  secondary_fields: [
    { key: "name", label: "MEMBER", value: "{{name}}" },
    { key: "earned", label: "EARNED", value: "{{total_points_earned}}" },
    { key: "redeemed", label: "REDEEMED", value: "{{total_points_redeemed}}" },
  ],
  auxiliary_fields: [],
  back_fields: [{ key: "info", label: "How it works", value: "Earn points with every purchase! Show your QR code and points will be added to your card.\n\nSave up your points and redeem them for rewards." }],
  barcode_format: "PKBarcodeFormatQR",
  image_type: "thumbnail",
};

export async function getWalletDesign(): Promise<Record<string, any>> {
  const supabase = getSupabase();
  const { data } = await supabase
    .from("wallet_design")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  return data || DEFAULT_DESIGN;
}

export function resolveTemplate(template: string, customer: Record<string, any>): string {
  return template
    .replace(/\{\{points_balance\}\}/g, `${customer.points_balance}`)
    .replace(/\{\{name\}\}/g, customer.name || "")
    .replace(/\{\{email\}\}/g, customer.email || "")
    .replace(/\{\{total_points_earned\}\}/g, `${customer.total_points_earned}`)
    .replace(/\{\{total_points_redeemed\}\}/g, `${customer.total_points_redeemed}`);
}

export async function createPass(customerId: string): Promise<PassResult> {
  const supabase = getSupabase();

  const [customerResult, existingPassResult, design] = await Promise.all([
    supabase
      .from("customers")
      .select("*")
      .eq("id", customerId)
      .maybeSingle(),
    supabase
      .from("passes")
      .select("serial_number, auth_token")
      .eq("customer_id", customerId)
      .order("last_updated", { ascending: false })
      .limit(1)
      .maybeSingle(),
    getWalletDesign(),
  ]);

  if (customerResult.error) throw customerResult.error;
  const customer = customerResult.data;
  if (!customer) throw new Error("Customer not found");

  const existingPass = existingPassResult.data;
  const serialNumber = existingPass?.serial_number || crypto.randomUUID();
  const authToken = existingPass?.auth_token || crypto.randomUUID();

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
    organizationName: design.organization_name,
    description: design.description,
    foregroundColor: design.foreground_color,
    backgroundColor: design.background_color,
    labelColor: design.label_color,
    sharingProhibited: true,
  };

  if (design.logo_text) {
    passFields.logoText = design.logo_text;
  }

  if (WEB_SERVICE_URL) {
    passFields.webServiceURL = WEB_SERVICE_URL;
    passFields.authenticationToken = authToken;
  }

  const pass = new PKPass(
    {},
    certOptions as any,
    passFields
  );

  // Load images based on design image_type setting
  const imageFiles = ["icon.png", "icon@2x.png", "logo.png", "logo@2x.png"];
  if (design.image_type === "strip") {
    imageFiles.push("strip.png", "strip@2x.png");
  } else {
    imageFiles.push("thumbnail.png", "thumbnail@2x.png");
  }
  for (const img of imageFiles) {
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
      value: "This loyalty card has been deactivated. Please contact the OSP team to reactivate your account.",
    });
  } else {
    // Dynamic header fields
    const headerDefs = design.header_fields || DEFAULT_DESIGN.header_fields;
    for (const f of headerDefs) {
      const entry = {
        key: f.key,
        label: f.label,
        value: resolveTemplate(f.value, customer),
        ...(f.changeMessage ? { changeMessage: f.changeMessage } : {}),
      };
      pass.headerFields.push(entry);
    }

    // Dynamic secondary fields
    const secondaryDefs = design.secondary_fields || DEFAULT_DESIGN.secondary_fields;
    for (const f of secondaryDefs) {
      pass.secondaryFields.push({
        key: f.key,
        label: f.label,
        value: resolveTemplate(f.value, customer),
      });
    }

    // Dynamic auxiliary fields
    const auxDefs = design.auxiliary_fields || [];
    for (const f of auxDefs) {
      pass.auxiliaryFields.push({
        key: f.key,
        label: f.label,
        value: resolveTemplate(f.value, customer),
      });
    }

    // Dynamic back fields
    const backDefs = design.back_fields || DEFAULT_DESIGN.back_fields;
    for (const f of backDefs) {
      pass.backFields.push({
        key: f.key,
        label: f.label,
        value: resolveTemplate(f.value, customer),
      });
    }

    // Auto-inject a design version field so the wallet shows a notification
    // whenever the admin saves a new design. Apple Wallet only fires
    // changeMessage when the field's VALUE changes between pass versions, so
    // include time + seconds — two saves on the same day produced the same
    // date string and Apple silently skipped the update (no notification, and
    // newly-added back fields didn't render either).
    if (design.updated_at) {
      const designStamp = new Date(design.updated_at).toLocaleString("en-US", {
        month: "short", day: "numeric", year: "numeric",
        hour: "numeric", minute: "2-digit", second: "2-digit",
        hour12: true,
      });
      (pass.backFields as any[]).push({
        key: "design_version",
        label: "Card Version",
        value: designStamp,
        changeMessage: "Card design updated",
      });
    }
  }

  pass.setBarcodes({
    message: `osp-loyalty://${customerId}`,
    format: design.barcode_format || "PKBarcodeFormatQR",
    messageEncoding: "iso-8859-1",
  });

  if (!existingPass) {
    await supabase.from("passes").insert({
      serial_number: serialNumber,
      customer_id: customerId,
      auth_token: authToken,
    });
  }

  const buffer = pass.getAsBuffer();
  return { buffer, serialNumber, authToken };
}

export async function createTestPass(designOverride?: Record<string, any>): Promise<Buffer> {
  const design = designOverride || await getWalletDesign();

  const sampleCustomer = {
    name: "Mohamed Ahmed",
    email: "mohamed@example.com",
    points_balance: 42,
    total_points_earned: 120,
    total_points_redeemed: 78,
  };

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
    serialNumber: "test-preview-" + Date.now(),
    passTypeIdentifier: PASS_TYPE_ID,
    teamIdentifier: TEAM_ID,
    organizationName: design.organization_name,
    description: design.description,
    foregroundColor: design.foreground_color,
    backgroundColor: design.background_color,
    labelColor: design.label_color,
    sharingProhibited: true,
  };

  if (design.logo_text) {
    passFields.logoText = design.logo_text;
  }

  const pass = new PKPass(
    {},
    certOptions as any,
    passFields
  );

  // Load images
  const imageFiles = ["icon.png", "icon@2x.png", "logo.png", "logo@2x.png"];
  if (design.image_type === "strip") {
    imageFiles.push("strip.png", "strip@2x.png");
  } else {
    imageFiles.push("thumbnail.png", "thumbnail@2x.png");
  }
  for (const img of imageFiles) {
    const imgPath = path.join(TEMPLATE_DIR, img);
    if (fs.existsSync(imgPath)) {
      pass.addBuffer(img, fs.readFileSync(imgPath));
    }
  }

  pass.type = "storeCard";

  // Dynamic fields from design
  const headerDefs = design.header_fields || DEFAULT_DESIGN.header_fields;
  for (const f of headerDefs) {
    const entry = {
      key: f.key,
      label: f.label,
      value: resolveTemplate(f.value, sampleCustomer),
      ...(f.changeMessage ? { changeMessage: f.changeMessage } : {}),
    };
    pass.headerFields.push(entry);
  }

  const secondaryDefs = design.secondary_fields || DEFAULT_DESIGN.secondary_fields;
  for (const f of secondaryDefs) {
    pass.secondaryFields.push({
      key: f.key,
      label: f.label,
      value: resolveTemplate(f.value, sampleCustomer),
    });
  }

  const auxDefs = design.auxiliary_fields || [];
  for (const f of auxDefs) {
    pass.auxiliaryFields.push({
      key: f.key,
      label: f.label,
      value: resolveTemplate(f.value, sampleCustomer),
    });
  }

  const backDefs = design.back_fields || DEFAULT_DESIGN.back_fields;
  for (const f of backDefs) {
    pass.backFields.push({
      key: f.key,
      label: f.label,
      value: resolveTemplate(f.value, sampleCustomer),
    });
  }

  pass.setBarcodes({
    message: "osp-loyalty://test-preview",
    format: "PKBarcodeFormatQR",
    messageEncoding: "iso-8859-1",
  });

  return pass.getAsBuffer();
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
