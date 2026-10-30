import { Router, Request, Response } from "express";
import crypto from "crypto";
import path from "path";
import QRCode from "qrcode";
import { getSupabase } from "../models/database";
import { createPass } from "../services/passService";
import { isGoogleWalletEnabled, createGoogleSaveUrl } from "../services/googleWalletService";

const router = Router();

const VIEWS_DIR = path.join(process.cwd(), "src/views");

// Card download links are signed and short-lived, so a member's ID on its own
// (which is printed in their QR code) can't be used to fetch their card.
const LINK_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const LINK_LIFETIME_MS = 15 * 60 * 1000;

function linkSignature(customerId: string, expires: string): string {
  return crypto.createHmac("sha256", LINK_SECRET).update(`${customerId}.${expires}`).digest("hex");
}

function createLinkToken(customerId: string): string {
  const expires = String(Date.now() + LINK_LIFETIME_MS);
  return `${expires}.${linkSignature(customerId, expires)}`;
}

function isValidLinkToken(customerId: string, token: unknown): boolean {
  if (typeof token !== "string") return false;
  const [expires, signature] = token.split(".");
  if (!expires || !signature || Date.now() > Number(expires)) return false;
  const expected = Buffer.from(linkSignature(customerId, expires));
  const provided = Buffer.from(signature);
  return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}

const EXPIRED_LINK_MESSAGE = "This link has expired. Please go back to the sign-up page and enter your details again.";

// Serve the join page
router.get("/join", (_req: Request, res: Response) => {
  res.sendFile(path.join(VIEWS_DIR, "join.html"));
});

// Generate invite QR code as PNG image
router.get("/api/invite-qr", async (req: Request, res: Response) => {
  const joinUrl = `${req.protocol}://${req.get("host")}/join`;
  try {
    const buffer = await QRCode.toBuffer(joinUrl, {
      width: 480,
      margin: 2,
      color: { dark: "#0a1a3a", light: "#ffffff" },
    });
    res.set("Content-Type", "image/png");
    res.send(buffer);
  } catch (err: any) {
    res.status(500).json({ error: "Could not generate QR code" });
  }
});

// Public registration — returns JSON with customer ID for pass download
router.post("/api/join", async (req: Request, res: Response) => {
  const { name, email } = req.body;

  if (!name || !email) {
    return res.status(400).json({ error: "Name and email are required" });
  }

  // Basic email validation
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return res.status(400).json({ error: "Please enter a valid email address" });
  }

  const supabase = getSupabase();
  const normalizedEmail = email.trim().toLowerCase();

  // Check for existing member with this email
  const { data: existing } = await supabase
    .from("customers")
    .select("*")
    .eq("email", normalizedEmail)
    .maybeSingle();

  if (existing) {
    // If the member was voided, check if admin has reactivated them
    if (existing.voided) {
      return res.status(403).json({
        error: "Your account has been deactivated. Please contact the OSP team to help reactivate your account."
      });
    }

    // Check if they have an active wallet (device registrations)
    const { data: passes } = await supabase
      .from("passes")
      .select("serial_number")
      .eq("customer_id", existing.id);

    if (passes && passes.length > 0) {
      const serialNumbers = passes.map((p) => p.serial_number);
      const { count } = await supabase
        .from("registrations")
        .select("*", { count: "exact", head: true })
        .in("serial_number", serialNumbers);

      if (count && count > 0) {
        return res.status(409).json({ error: "A loyalty card is already active with this email" });
      }
    }

    // No active wallet — allow re-download
    return res.json({ id: existing.id, token: createLinkToken(existing.id) });
  }

  const id = crypto.randomUUID();

  try {
    const { error: insertErr } = await supabase
      .from("customers")
      .insert({ id, name: name.trim(), email: normalizedEmail });

    if (insertErr) {
      if (insertErr.code === "23505") {
        return res.status(409).json({ error: "A loyalty card has already been created with this email" });
      }
      throw insertErr;
    }

    res.json({ id, token: createLinkToken(id) });
  } catch (err: any) {
    console.error("Join error:", err.message);
    res.status(500).json({ error: "Could not create your loyalty card. Please try again." });
  }
});

// Download pass — Safari needs a direct GET navigation to handle .pkpass files
router.get("/api/join/pass/:id", async (req: Request, res: Response) => {
  const customerId = req.params.id as string;

  if (!isValidLinkToken(customerId, req.query.token)) {
    return res.status(403).send(EXPIRED_LINK_MESSAGE);
  }

  try {
    // Block pass download if member is deactivated
    const supabase = getSupabase();
    const { data: customer } = await supabase
      .from("customers")
      .select("voided")
      .eq("id", customerId)
      .maybeSingle();

    if (!customer) {
      return res.status(404).send("Member not found.");
    }

    if (customer.voided) {
      return res.status(403).send("Your account has been deactivated. Please contact the OSP team to help reactivate your account.");
    }

    const { buffer } = await createPass(customerId);
    res.set({
      "Content-Type": "application/vnd.apple.pkpass",
      "Content-Disposition": "attachment; filename=osp-loyalty-card.pkpass",
    });
    res.send(buffer);
  } catch (err: any) {
    console.error("Pass download error:", err.message);
    res.status(500).send("Could not generate your loyalty card. Please try again.");
  }
});

// Android — redirect to Google's "Add to Google Wallet" page for this member.
router.get("/api/join/google/:id", async (req: Request, res: Response) => {
  const customerId = req.params.id as string;

  if (!isValidLinkToken(customerId, req.query.token)) {
    return res.status(403).send(EXPIRED_LINK_MESSAGE);
  }

  if (!isGoogleWalletEnabled()) {
    return res.status(503).send("Android loyalty cards aren't available yet. Please check back soon.");
  }

  try {
    const supabase = getSupabase();
    const { data: customer } = await supabase
      .from("customers")
      .select("voided")
      .eq("id", customerId)
      .maybeSingle();

    if (!customer) {
      return res.status(404).send("Member not found.");
    }

    if (customer.voided) {
      return res.status(403).send("Your account has been deactivated. Please contact the OSP team to help reactivate your account.");
    }

    res.redirect(await createGoogleSaveUrl(customerId));
  } catch (err: any) {
    console.error("Google Wallet save error:", err.message);
    res.status(500).send("Could not generate your loyalty card. Please try again.");
  }
});

export default router;
