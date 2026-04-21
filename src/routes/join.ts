import { Router, Request, Response } from "express";
import crypto from "crypto";
import path from "path";
import QRCode from "qrcode";
import { getSupabase } from "../models/database";
import { createPass } from "../services/passService";

const router = Router();

const VIEWS_DIR = path.join(process.cwd(), "src/views");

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

// Public registration + pass download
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
    // If the member was voided (deleted by admin), reset and re-activate them
    if (existing.voided) {
      await supabase
        .from("customers")
        .update({
          voided: false,
          name: name.trim(),
          points_balance: 0,
          total_points_earned: 0,
          total_points_redeemed: 0,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id);

      // Clean up old pass and registration data
      const { data: oldPasses } = await supabase
        .from("passes")
        .select("serial_number")
        .eq("customer_id", existing.id);

      if (oldPasses && oldPasses.length > 0) {
        const serialNumbers = oldPasses.map((p) => p.serial_number);
        await supabase
          .from("registrations")
          .delete()
          .in("serial_number", serialNumbers);
      }

      await supabase
        .from("point_events")
        .delete()
        .eq("customer_id", existing.id);

      await supabase
        .from("passes")
        .delete()
        .eq("customer_id", existing.id);

      try {
        const { buffer } = await createPass(existing.id);
        res.set({
          "Content-Type": "application/vnd.apple.pkpass",
          "Content-Disposition": "attachment; filename=osp-coffee-card.pkpass",
        });
        return res.send(buffer);
      } catch (err: any) {
        console.error("Re-join error:", err.message);
        return res.status(500).json({ error: "Could not create your loyalty card. Please try again." });
      }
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

    // No active wallet — re-issue a pass for the existing member
    try {
      const { buffer } = await createPass(existing.id);
      res.set({
        "Content-Type": "application/vnd.apple.pkpass",
        "Content-Disposition": "attachment; filename=osp-coffee-card.pkpass",
      });
      return res.send(buffer);
    } catch (err: any) {
      console.error("Re-join error:", err.message);
      return res.status(500).json({ error: "Could not create your loyalty card. Please try again." });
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

    const { buffer } = await createPass(id);

    res.set({
      "Content-Type": "application/vnd.apple.pkpass",
      "Content-Disposition": "attachment; filename=osp-coffee-card.pkpass",
    });
    res.send(buffer);
  } catch (err: any) {
    console.error("Join error:", err.message);
    res.status(500).json({ error: "Could not create your loyalty card. Please try again." });
  }
});

export default router;
