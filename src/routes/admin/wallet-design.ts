// Wallet design CRUD, image upload/delete, and test-pass generation.

import { Router, Request, Response } from "express";
import crypto from "crypto";
import path from "path";
import fs from "fs";
import QRCode from "qrcode";
import { getSupabase } from "../../models/database";
import { createTestPass, DEFAULT_DESIGN } from "../../services/passService";
import { pushUpdateToAllUsers } from "../../services/apnsService";
import { syncGoogleDesign, createGoogleTestSaveUrl, isGoogleWalletEnabled } from "../../services/googleWalletService";
import { requireAuth, getLocalIp, ASSETS_DIR, checkActionPassword } from "./_shared";

const router = Router();

// Short-lived tokens for test pass downloads — store the design snapshot
// alongside so the test pass reflects the editor's pending state.
const testPassTokens = new Map<string, { expires: number; design: Record<string, any> }>();

// Download a test pass by token.
router.get("/api/wallet-design/test-pass", async (req: Request, res: Response) => {
  const token = req.query.token as string;
  if (!token || !testPassTokens.has(token)) {
    res.status(403).json({ error: "Invalid or expired token" });
    return;
  }
  const entry = testPassTokens.get(token)!;
  if (Date.now() > entry.expires) {
    testPassTokens.delete(token);
    res.status(403).json({ error: "Token expired" });
    return;
  }
  try {
    const buffer = await createTestPass(entry.design);
    res.set({
      "Content-Type": "application/vnd.apple.pkpass",
      "Content-Disposition": 'attachment; filename="OSP-Test-Pass.pkpass"',
    });
    res.send(buffer);
  } catch (err: any) {
    console.error("Test pass generation error:", err);
    res.status(500).json({ error: "Failed to generate test pass: " + err.message });
  }
});

// Android test card by token — redirects to Google's "Add to Google Wallet".
router.get("/api/wallet-design/test-pass-google", async (req: Request, res: Response) => {
  const token = req.query.token as string;
  const entry = token ? testPassTokens.get(token) : undefined;
  if (!entry || Date.now() > entry.expires) {
    if (entry) testPassTokens.delete(token);
    res.status(403).send("This test link has expired. Generate a new QR in the design editor.");
    return;
  }
  try {
    res.redirect(await createGoogleTestSaveUrl(entry.design));
  } catch (err: any) {
    console.error("Google test card error:", err);
    res.status(500).send("Failed to generate test card: " + err.message);
  }
});

// Generate a QR for the test-pass download URL using the current editor
// design. platform "google" links to the Android test card instead.
router.post("/api/wallet-design/test-pass-qr", requireAuth, async (req: Request, res: Response) => {
  try {
    const design = req.body.design;
    if (!design) {
      res.status(400).json({ error: "Missing design data" });
      return;
    }

    const isGoogle = req.body.platform === "google";
    if (isGoogle && !isGoogleWalletEnabled()) {
      res.status(503).json({ error: "Google Wallet isn't set up on this server" });
      return;
    }

    const token = crypto.randomUUID();
    testPassTokens.set(token, { expires: Date.now() + 10 * 60 * 1000, design });

    // Build the download URL from the actual request's host so the QR works
    // wherever the dashboard is being served from (Railway public URL, ngrok,
    // LAN IP). Falling back to getLocalIp() only when host is loopback so a
    // phone scanning a QR while admin runs at localhost can still reach it.
    const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol;
    const fwdHost = req.headers["x-forwarded-host"] as string | undefined;
    const reqHost = fwdHost || req.get("host") || "";
    const isLoopback = /^(localhost|127\.|\[::1\])/i.test(reqHost);
    const host = isLoopback
      ? `${getLocalIp()}${reqHost.includes(":") ? ":" + reqHost.split(":")[1] : ""}`
      : reqHost;
    const route = isGoogle ? "test-pass-google" : "test-pass";
    const downloadUrl = `${proto}://${host}/admin/api/wallet-design/${route}?token=${token}`;

    const qrBuffer = await QRCode.toBuffer(downloadUrl, {
      type: "png",
      width: 200,
      margin: 2,
      color: { dark: "#000000", light: "#ffffff" },
    });

    res.set({ "Content-Type": "image/png", "Cache-Control": "no-cache" });
    res.send(qrBuffer);
  } catch (err: any) {
    res.status(500).json({ error: "Failed to generate QR: " + err.message });
  }
});

// Get the saved wallet design (or a hardcoded fallback if none exists yet).
router.get("/api/wallet-design", requireAuth, async (_req: Request, res: Response) => {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("wallet_design")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  if (error) throw error;

  res.json(data || DEFAULT_DESIGN);
});

// Check the design password server-side so the editor gate never ships it.
router.post("/api/wallet-design/verify-password", requireAuth, (req: Request, res: Response) => {
  if (!checkActionPassword(req.body.password, "DESIGN_CHANGE_PASSWORD")) {
    return res.status(403).json({ error: "Incorrect password" });
  }
  res.json({ success: true });
});

// Save the wallet design (password-protected) and push to all active devices.
router.post("/api/wallet-design", requireAuth, async (req: Request, res: Response) => {
  const { password, ...designFields } = req.body;

  if (!checkActionPassword(password, "DESIGN_CHANGE_PASSWORD")) {
    return res.status(403).json({ error: "Incorrect password" });
  }

  const allowed = [
    "foreground_color", "background_color", "label_color",
    "organization_name", "description", "logo_text",
    "header_fields", "secondary_fields", "auxiliary_fields", "back_fields",
    "barcode_format", "image_type",
  ];

  const updates: Record<string, any> = { updated_at: new Date().toISOString() };
  for (const key of allowed) {
    if (designFields[key] !== undefined) {
      updates[key] = designFields[key];
    }
  }

  const supabase = getSupabase();

  const { data: existing } = await supabase
    .from("wallet_design")
    .select("id")
    .eq("id", 1)
    .maybeSingle();

  if (existing) {
    await supabase.from("wallet_design").update(updates).eq("id", 1);
  } else {
    await supabase.from("wallet_design").insert({ id: 1, ...updates });
  }

  let deviceCount = 0;
  try {
    deviceCount = await pushUpdateToAllUsers();
  } catch (e: any) {
    console.error("Failed to push wallet design update:", e);
  }

  syncGoogleDesign().catch((e: any) =>
    console.error("Google Wallet design sync failed:", e)
  );

  res.json({ success: true, devicesPushed: deviceCount });
});

// Upload a pass image (logo, icon, thumbnail, strip).
router.post("/api/wallet-design/image", requireAuth, async (req: Request, res: Response) => {
  const { password, imageType, imageData } = req.body;

  if (!checkActionPassword(password, "DESIGN_CHANGE_PASSWORD")) {
    return res.status(403).json({ error: "Incorrect password" });
  }

  const validTypes = ["logo", "icon", "thumbnail", "strip"];
  if (!validTypes.includes(imageType)) {
    return res.status(400).json({ error: "Invalid image type. Must be: logo, icon, thumbnail, or strip" });
  }

  if (!imageData) {
    return res.status(400).json({ error: "No image data provided" });
  }

  const match = imageData.match(/^data:image\/png;base64,(.+)$/);
  if (!match) {
    return res.status(400).json({ error: "Image must be a PNG (data:image/png;base64,...)" });
  }

  const buffer = Buffer.from(match[1], "base64");

  // Write both 1x and 2x versions (passkit-generator picks the right one per device).
  const file1x = path.join(ASSETS_DIR, `${imageType}.png`);
  const file2x = path.join(ASSETS_DIR, `${imageType}@2x.png`);

  fs.writeFileSync(file1x, buffer);
  fs.writeFileSync(file2x, buffer);

  let deviceCount = 0;
  try {
    deviceCount = await pushUpdateToAllUsers();
  } catch (e: any) {
    console.error("Failed to push image update:", e);
  }

  syncGoogleDesign().catch((e: any) =>
    console.error("Google Wallet design sync failed:", e)
  );

  res.json({ success: true, imageType, devicesPushed: deviceCount });
});

// Delete a pass image (both 1x and 2x variants).
router.delete("/api/wallet-design/image", requireAuth, async (req: Request, res: Response) => {
  const { password, imageType } = req.body;

  if (!checkActionPassword(password, "DESIGN_CHANGE_PASSWORD")) {
    return res.status(403).json({ error: "Incorrect password" });
  }

  const validTypes = ["logo", "icon", "thumbnail", "strip"];
  if (!validTypes.includes(imageType)) {
    return res.status(400).json({ error: "Invalid image type" });
  }

  const file1x = path.join(ASSETS_DIR, `${imageType}.png`);
  const file2x = path.join(ASSETS_DIR, `${imageType}@2x.png`);

  if (fs.existsSync(file1x)) fs.unlinkSync(file1x);
  if (fs.existsSync(file2x)) fs.unlinkSync(file2x);

  res.json({ success: true, imageType });
});

export default router;
