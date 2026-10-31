import { Router, Request, Response } from "express";
import crypto from "crypto";
import path from "path";
import QRCode from "qrcode";
import { getSupabase } from "../models/database";
import { createPass } from "../services/passService";
import { isGoogleWalletEnabled, createGoogleSaveUrl } from "../services/googleWalletService";
import { sendCardLinkEmail } from "../services/emailService";

const router = Router();

const VIEWS_DIR = path.join(process.cwd(), "src/views");
const WEB_SERVICE_URL = process.env.WEB_SERVICE_URL || "http://localhost:3000";

// Card links are signed and short-lived, so a member's ID on its own (which is
// printed in their QR code) can't be used to fetch their card. "download"
// tokens go straight to the card; "email" tokens are the longer-lived ones sent
// to a member's inbox and can't be used on the download routes directly.
const LINK_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const LINK_LIFETIME_MS = { download: 15 * 60 * 1000, email: 30 * 60 * 1000 };
type LinkPurpose = keyof typeof LINK_LIFETIME_MS;

function linkSignature(purpose: LinkPurpose, customerId: string, expires: string): string {
  return crypto.createHmac("sha256", LINK_SECRET).update(`${purpose}.${customerId}.${expires}`).digest("hex");
}

function createLinkToken(purpose: LinkPurpose, customerId: string): string {
  const expires = String(Date.now() + LINK_LIFETIME_MS[purpose]);
  return `${expires}.${linkSignature(purpose, customerId, expires)}`;
}

function isValidLinkToken(purpose: LinkPurpose, customerId: string, token: unknown): boolean {
  if (typeof token !== "string") return false;
  const [expires, signature] = token.split(".");
  if (!expires || !signature || Date.now() > Number(expires)) return false;
  const expected = Buffer.from(linkSignature(purpose, customerId, expires));
  const provided = Buffer.from(signature);
  return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}

const MAX_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 254;

const EXPIRED_LINK_MESSAGE = "This link has expired. Please go back to the sign-up page and enter your details again.";

// Stops the join form being used to flood someone's inbox.
const EMAIL_COOLDOWN_MS = 2 * 60 * 1000;
const lastEmailSent = new Map<string, number>();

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

  if (
    typeof name !== "string" || typeof email !== "string" ||
    name.length > MAX_NAME_LENGTH || email.length > MAX_EMAIL_LENGTH
  ) {
    return res.status(400).json({ error: "Please enter a shorter name and email" });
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

    // Anyone can type an email address, so an existing member's card only ever
    // goes to their inbox. The name in the email comes from their record, not
    // the form, so the form can't be used to put text in someone's inbox.
    const lastSent = lastEmailSent.get(normalizedEmail);
    if (lastSent && Date.now() - lastSent < EMAIL_COOLDOWN_MS) {
      return res.json({ emailSent: true });
    }

    try {
      const token = createLinkToken("email", existing.id);
      const link = `${WEB_SERVICE_URL}/join/confirm/${existing.id}?token=${token}`;
      await sendCardLinkEmail(normalizedEmail, existing.name, link);
      lastEmailSent.set(normalizedEmail, Date.now());
      return res.json({ emailSent: true });
    } catch (err: any) {
      console.error("Card link email failed:", err.message);
      return res.status(503).json({ error: "We couldn't send your confirmation email. Please try again in a few minutes." });
    }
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

    res.json({ id, token: createLinkToken("download", id) });
  } catch (err: any) {
    console.error("Join error:", err.message);
    res.status(500).json({ error: "Could not create your loyalty card. Please try again." });
  }
});

// Link from the confirmation email — sends the phone to the right kind of card.
router.get("/join/confirm/:id", (req: Request, res: Response) => {
  const customerId = req.params.id as string;

  if (!isValidLinkToken("email", customerId, req.query.token)) {
    return res.status(403).send(EXPIRED_LINK_MESSAGE);
  }

  const userAgent = req.get("user-agent") || "";
  const query = `?token=${createLinkToken("download", customerId)}`;
  if (/Android/i.test(userAgent)) {
    return res.redirect(`/api/join/google/${customerId}${query}`);
  }
  if (/iPhone|iPad|iPod/i.test(userAgent)) {
    return res.redirect(`/api/join/pass/${customerId}${query}`);
  }
  res.send("Please open this link on your phone to add your loyalty card.");
});

// Download pass — Safari needs a direct GET navigation to handle .pkpass files
router.get("/api/join/pass/:id", async (req: Request, res: Response) => {
  const customerId = req.params.id as string;

  if (!isValidLinkToken("download", customerId, req.query.token)) {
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

  if (!isValidLinkToken("download", customerId, req.query.token)) {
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
