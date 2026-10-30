// Google Wallet loyalty cards — the Android counterpart to passService.
//
// One loyalty class holds the shared design; each member gets one loyalty
// object (id "<issuer>.<customerId>") holding their name, points and QR code.
// Google pushes object/class changes to devices itself, so there is no device
// registration table like the Apple flow.

import path from "path";
import fs from "fs";
import crypto from "crypto";
import { GoogleAuth } from "google-auth-library";
import { getSupabase } from "../models/database";
import { loadCert } from "../utils/certs";
import { getWalletDesign, resolveTemplate, DEFAULT_DESIGN } from "./passService";

const ISSUER_ID = process.env.GOOGLE_WALLET_ISSUER_ID || "";
const WEB_SERVICE_URL = process.env.WEB_SERVICE_URL || "";
const API_BASE = "https://walletobjects.googleapis.com/walletobjects/v1";
const CLASS_ID = `${ISSUER_ID}.${process.env.GOOGLE_WALLET_CLASS_SUFFIX || "osp_loyalty"}`;
// Separate class for the design editor's "Test on Android" card, so previewing
// unsaved changes never touches the class real members' cards use.
const TEST_CLASS_ID = `${CLASS_ID}_test`;
const KEY_FILE = path.join(process.cwd(), "certs/google-wallet-key.json");
const ASSETS_DIR = path.join(process.cwd(), "assets/pass");

interface ServiceAccount {
  client_email: string;
  private_key: string;
}

let serviceAccount: ServiceAccount | null | undefined;
let auth: GoogleAuth | null = null;

function loadServiceAccount(): ServiceAccount | null {
  if (serviceAccount !== undefined) return serviceAccount;
  try {
    serviceAccount = JSON.parse(loadCert("GOOGLE_WALLET_CREDENTIALS", KEY_FILE).toString("utf8"));
  } catch {
    serviceAccount = null;
  }
  return serviceAccount ?? null;
}

export function isGoogleWalletEnabled(): boolean {
  return Boolean(ISSUER_ID && loadServiceAccount());
}

async function api(method: string, urlPath: string, data?: unknown): Promise<{ status: number; data: any }> {
  if (!auth) {
    auth = new GoogleAuth({
      credentials: loadServiceAccount()!,
      scopes: ["https://www.googleapis.com/auth/wallet_object.issuer"],
    });
  }
  const client = await auth.getClient();
  try {
    const res = await client.request({ url: API_BASE + urlPath, method: method as any, data });
    return { status: res.status, data: res.data };
  } catch (err: any) {
    // Hand 404/409 back to callers (they branch on them); rethrow the rest.
    const status = err.response?.status;
    if (status === 404 || status === 409) return { status, data: err.response.data };
    throw new Error(`Google Wallet ${method} ${urlPath} failed (${status}): ${JSON.stringify(err.response?.data?.error?.message || err.message)}`);
  }
}

// "rgb(18, 38, 64)" → "#122640". Google only accepts hex colours.
function rgbToHex(rgb: string): string {
  const parts = rgb.match(/\d+/g);
  if (!parts || parts.length < 3) return "#122640";
  return "#" + parts.slice(0, 3).map((n) => Number(n).toString(16).padStart(2, "0")).join("");
}

// Google fetches images by URL and caches them, so version the URL by the
// file's content: a new upload gets a new URL, but a redeploy doesn't, which
// would make Google show a placeholder while it re-downloads the same image.
function assetUrl(file: string): string | null {
  const filePath = path.join(ASSETS_DIR, file);
  if (!fs.existsSync(filePath)) return null;
  const hash = crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex").slice(0, 12);
  return `${WEB_SERVICE_URL}/assets/pass/${file}?v=${hash}`;
}

function buildClass(design: Record<string, any>, classId = CLASS_ID): Record<string, any> {
  const loyaltyClass: Record<string, any> = {
    id: classId,
    issuerName: design.organization_name,
    programName: design.logo_text || design.description,
    hexBackgroundColor: rgbToHex(design.background_color),
    reviewStatus: "UNDER_REVIEW",
    // Points / Earned / Redeemed row to match the Apple pass. A custom row
    // replaces Google's default points row, so all three come from each
    // object's text modules.
    classTemplateInfo: {
      cardTemplateOverride: {
        cardRowTemplateInfos: [{
          threeItems: {
            startItem: { firstValue: { fields: [{ fieldPath: "object.textModulesData['points']" }] } },
            middleItem: { firstValue: { fields: [{ fieldPath: "object.textModulesData['earned']" }] } },
            endItem: { firstValue: { fields: [{ fieldPath: "object.textModulesData['redeemed']" }] } },
          },
        }],
      },
    },
  };
  const logo = assetUrl("logo@2x.png");
  if (logo) {
    loyaltyClass.programLogo = {
      sourceUri: { uri: logo },
      contentDescription: { defaultValue: { language: "en-US", value: design.organization_name } },
    };
  }
  const strip = design.image_type === "strip" ? assetUrl("strip@2x.png") : null;
  if (strip) {
    loyaltyClass.heroImage = { sourceUri: { uri: strip } };
  }
  return loyaltyClass;
}

function objectId(customerId: string): string {
  return `${ISSUER_ID}.${customerId}`;
}

function buildObject(customer: Record<string, any>, design: Record<string, any>, classId = CLASS_ID): Record<string, any> {
  const headerDefs = design.header_fields || DEFAULT_DESIGN.header_fields;
  const backDefs = design.back_fields || DEFAULT_DESIGN.back_fields;

  const textModulesData = customer.voided
    ? [{
        id: "deactivated",
        header: "Card Deactivated",
        body: "This loyalty card has been deactivated. Please contact the OSP team to reactivate your account.",
      }]
    : backDefs.map((f: any, i: number) => ({
        id: `back_${i}`,
        header: f.label,
        body: resolveTemplate(f.value, customer),
      }));

  // No accountId: Google prints it under the QR code, and members' emails
  // shouldn't be on the card.
  return {
    id: objectId(customer.id),
    classId,
    state: customer.voided ? "INACTIVE" : "ACTIVE",
    accountName: customer.name,
    loyaltyPoints: {
      label: headerDefs[0]?.label || "Points",
      balance: { int: customer.points_balance },
    },
    secondaryLoyaltyPoints: {
      label: "Earned",
      balance: { int: customer.total_points_earned },
    },
    // Same payload as the Apple pass, so the dashboard scanner works
    // unchanged. alternateText replaces the raw payload printed under the code.
    barcode: { type: "QR_CODE", value: `osp-loyalty://${customer.id}`, alternateText: customer.name },
    textModulesData: [
      { id: "points", header: headerDefs[0]?.label || "Points", body: `${customer.points_balance}` },
      { id: "earned", header: "Earned", body: `${customer.total_points_earned}` },
      { id: "redeemed", header: "Redeemed", body: `${customer.total_points_redeemed}` },
      ...textModulesData,
    ],
  };
}

async function upsertClass(design: Record<string, any>, classId = CLASS_ID): Promise<void> {
  const body = buildClass(design, classId);
  const res = await api("PUT", `/loyaltyClass/${classId}`, body);
  if (res.status === 404) {
    await api("POST", "/loyaltyClass", body);
  }
}

async function getCustomer(customerId: string): Promise<Record<string, any>> {
  const { data: customer, error } = await getSupabase()
    .from("customers")
    .select("*")
    .eq("id", customerId)
    .maybeSingle();
  if (error) throw error;
  if (!customer) throw new Error("Customer not found");
  return customer;
}

// Base64url-encoded RS256 JWT, signed with the service account key.
function signJwt(payload: Record<string, any>): string {
  const sa = loadServiceAccount()!;
  const enc = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const unsigned = `${enc({ alg: "RS256", typ: "JWT" })}.${enc(payload)}`;
  const signature = crypto.sign("RSA-SHA256", Buffer.from(unsigned), sa.private_key).toString("base64url");
  return `${unsigned}.${signature}`;
}

async function upsertObjectAndSign(customer: Record<string, any>, design: Record<string, any>, classId = CLASS_ID): Promise<string> {
  await upsertClass(design, classId);

  const body = buildObject(customer, design, classId);
  const res = await api("POST", "/loyaltyObject", body);
  if (res.status === 409) {
    await api("PUT", `/loyaltyObject/${body.id}`, body);
  }

  const token = signJwt({
    iss: loadServiceAccount()!.client_email,
    aud: "google",
    typ: "savetowallet",
    iat: Math.floor(Date.now() / 1000),
    origins: WEB_SERVICE_URL ? [new URL(WEB_SERVICE_URL).origin] : [],
    payload: { loyaltyObjects: [{ id: body.id, classId }] },
  });
  return `https://pay.google.com/gp/v/save/${token}`;
}

// Create (or refresh) the member's Google card and return an
// "Add to Google Wallet" link for them to open.
export async function createGoogleSaveUrl(customerId: string): Promise<string> {
  const [customer, design] = await Promise.all([getCustomer(customerId), getWalletDesign()]);
  return upsertObjectAndSign(customer, design);
}

// Sample card for previewing the design on an Android phone — the Google
// counterpart to createTestPass. Uses the test class, so unsaved editor
// changes never reach members' cards, and never touches the customers table.
export async function createGoogleTestSaveUrl(designOverride?: Record<string, any>): Promise<string> {
  const design = designOverride || await getWalletDesign();
  return upsertObjectAndSign({
    id: "editor-preview",
    name: "Mohamed Ahmed",
    email: "mohamed@example.com",
    points_balance: 42,
    total_points_earned: 120,
    total_points_redeemed: 78,
    voided: false,
  }, design, TEST_CLASS_ID);
}

// Push the member's latest points/status to their Google card. Members who
// never added a Google card have no object, so a 404 is a silent no-op.
export async function syncGoogleCustomer(customerId: string): Promise<void> {
  if (!isGoogleWalletEnabled()) return;
  const [customer, design] = await Promise.all([getCustomer(customerId), getWalletDesign()]);
  const body = buildObject(customer, design);
  await api("PUT", `/loyaltyObject/${body.id}`, body);
}

// After a design save: update the shared class, then every member's card
// (back-of-card text lives on each object). Returns how many cards changed.
export async function syncGoogleDesign(): Promise<number> {
  if (!isGoogleWalletEnabled()) return 0;
  const design = await getWalletDesign();
  await upsertClass(design);

  const { data: customers, error } = await getSupabase().from("customers").select("*");
  if (error) throw error;

  let updated = 0;
  for (const customer of customers || []) {
    const body = buildObject(customer, design);
    const res = await api("PUT", `/loyaltyObject/${body.id}`, body);
    if (res.status !== 404) updated++;
  }
  return updated;
}
