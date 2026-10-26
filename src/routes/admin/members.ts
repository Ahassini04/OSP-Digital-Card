// Member CRUD, scan, and points operations.

import { Router, Request, Response } from "express";
import crypto from "crypto";
import { getSupabase } from "../../models/database";
import { createPass, addPoints, redeemPoints } from "../../services/passService";
import { pushUpdateToCustomer } from "../../services/apnsService";
import { syncGoogleCustomer } from "../../services/googleWalletService";
import { requireAuth, checkActionPassword } from "./_shared";

const router = Router();

// List members (with has_wallet enrichment from the registrations table).
router.get("/api/members", requireAuth, async (req: Request, res: Response) => {
  const supabase = getSupabase();
  const includeVoided = req.query.voided === "1";

  let query = supabase
    .from("customers")
    .select(
      "id, name, email, phone, points_balance, total_points_earned, total_points_redeemed, voided, created_at, last_scan"
    )
    .order("created_at", { ascending: false });

  if (!includeVoided) {
    query = query.eq("voided", false);
  }

  const { data: members, error } = await query;
  if (error) throw error;

  const memberIds = (members || []).map((m: any) => m.id);
  const walletSet = new Set<string>();

  if (memberIds.length > 0) {
    const { data: passes } = await supabase
      .from("passes")
      .select("customer_id, serial_number")
      .in("customer_id", memberIds);

    if (passes && passes.length > 0) {
      const serialNumbers = passes.map((p: any) => p.serial_number);
      const { data: regs } = await supabase
        .from("registrations")
        .select("serial_number")
        .in("serial_number", serialNumbers);

      const activeSerials = new Set((regs || []).map((r: any) => r.serial_number));
      passes.forEach((p: any) => {
        if (activeSerials.has(p.serial_number)) {
          walletSet.add(p.customer_id);
        }
      });
    }
  }

  const enriched = (members || []).map((m: any) => ({
    ...m,
    has_wallet: walletSet.has(m.id),
  }));

  res.json(enriched);
});

// Single member with point-event history.
router.get("/api/members/:id", requireAuth, async (req: Request, res: Response) => {
  const supabase = getSupabase();
  const { data: member } = await supabase
    .from("customers")
    .select("*")
    .eq("id", req.params.id as string)
    .maybeSingle();

  if (!member) {
    return res.status(404).json({ error: "Member not found" });
  }

  const { data: history } = await supabase
    .from("point_events")
    .select("*")
    .eq("customer_id", req.params.id as string)
    .order("created_at", { ascending: false })
    .limit(50);

  res.json({ ...member, history });
});

// Create member.
router.post("/api/members", requireAuth, async (req: Request, res: Response) => {
  const { name, email } = req.body;

  if (!name || !email) {
    return res.status(400).json({ error: "Name and email are required" });
  }

  const supabase = getSupabase();
  const id = crypto.randomUUID();

  const { error: insertErr } = await supabase
    .from("customers")
    .insert({ id, name, email });

  if (insertErr) {
    if (insertErr.code === "23505") {
      return res.status(409).json({ error: "A member with this email already exists" });
    }
    throw insertErr;
  }

  try {
    await createPass(id);
    res.status(201).json({ id, name, email });
  } catch (passErr: any) {
    console.error("Pass creation error:", passErr.message);
    res.status(201).json({ id, name, email, passError: passErr.message });
  }
});

// Edit member info.
router.put("/api/members/:id", requireAuth, async (req: Request, res: Response) => {
  const supabase = getSupabase();
  const id = req.params.id as string;
  const { name, email } = req.body;

  const { data: customer } = await supabase
    .from("customers")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!customer) {
    return res.status(404).json({ error: "Member not found" });
  }

  const { error: updateErr } = await supabase
    .from("customers")
    .update({
      name: name || customer.name,
      email: email || customer.email,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);

  if (updateErr) {
    if (updateErr.code === "23505") {
      return res.status(409).json({ error: "A member with this email already exists" });
    }
    throw updateErr;
  }

  const { data: updated } = await supabase
    .from("customers")
    .select("*")
    .eq("id", id)
    .single();

  syncGoogleCustomer(id).catch((e: any) =>
    console.error("Google Wallet sync failed:", e)
  );

  res.json(updated);
});

// Soft-delete (void) a member and push the voided pass to their devices.
router.delete("/api/members/:id", requireAuth, async (req: Request, res: Response) => {
  const supabase = getSupabase();
  const id = req.params.id as string;

  const { data: customer } = await supabase
    .from("customers")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!customer) {
    return res.status(404).json({ error: "Member not found" });
  }

  await supabase
    .from("customers")
    .update({ voided: true, updated_at: new Date().toISOString() })
    .eq("id", id);

  await supabase
    .from("passes")
    .update({ last_updated: new Date().toISOString() })
    .eq("customer_id", id);

  await supabase.from("point_events").insert({
    customer_id: id,
    event_type: "deactivate",
    points: 0,
  });

  pushUpdateToCustomer(id).catch((e: any) =>
    console.error("APNs deactivation push failed:", e)
  );
  syncGoogleCustomer(id).catch((e: any) =>
    console.error("Google Wallet sync failed:", e)
  );

  res.json({ success: true });
});

// Reactivate a previously-voided member.
router.post("/api/members/:id/reactivate", requireAuth, async (req: Request, res: Response) => {
  const supabase = getSupabase();
  const id = req.params.id as string;

  const { data: customer } = await supabase
    .from("customers")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!customer) {
    return res.status(404).json({ error: "Member not found" });
  }

  if (!customer.voided) {
    return res.status(400).json({ error: "Member is already active" });
  }

  await supabase
    .from("customers")
    .update({ voided: false, updated_at: new Date().toISOString() })
    .eq("id", id);

  await supabase
    .from("passes")
    .update({ last_updated: new Date().toISOString() })
    .eq("customer_id", id);

  await supabase.from("point_events").insert({
    customer_id: id,
    event_type: "reactivate",
    points: 0,
  });

  pushUpdateToCustomer(id).catch((e: any) =>
    console.error("APNs reactivation push failed:", e)
  );
  syncGoogleCustomer(id).catch((e: any) =>
    console.error("Google Wallet sync failed:", e)
  );

  res.json({ success: true });
});

// Scan QR — looks up the member, does NOT auto-add points.
router.post("/api/scan", requireAuth, async (req: Request, res: Response) => {
  const { qrData } = req.body;

  const match = qrData.match(/osp-(?:stamp|loyalty):\/\/(.+)/);
  if (!match) {
    return res.status(400).json({ error: "Invalid QR code" });
  }

  const customerId = match[1];
  const supabase = getSupabase();

  const { data: customer } = await supabase
    .from("customers")
    .select("*")
    .eq("id", customerId)
    .maybeSingle();

  if (!customer) {
    return res.status(404).json({ error: "Member not found" });
  }

  if (customer.voided) {
    return res.status(410).json({ error: "This loyalty card has been deactivated" });
  }

  await supabase
    .from("customers")
    .update({ last_scan: new Date().toISOString() })
    .eq("id", customerId);

  res.json({
    success: true,
    id: customer.id,
    name: customer.name,
    email: customer.email,
    pointsBalance: customer.points_balance,
    totalEarned: customer.total_points_earned,
    totalRedeemed: customer.total_points_redeemed,
  });
});

// Add points.
router.post("/api/members/:id/add-points", requireAuth, async (req: Request, res: Response) => {
  const memberId = req.params.id as string;
  const points = parseInt(req.body.points, 10);

  if (!points || points <= 0) {
    return res.status(400).json({ error: "Points must be a positive number" });
  }

  try {
    const result = await addPoints(memberId, points);

    const supabase = getSupabase();
    const { data: customer } = await supabase
      .from("customers")
      .select("*")
      .eq("id", memberId)
      .maybeSingle();

    pushUpdateToCustomer(memberId).catch((e: any) =>
      console.error("APNs push failed:", e)
    );
    syncGoogleCustomer(memberId).catch((e: any) =>
      console.error("Google Wallet sync failed:", e)
    );

    res.json({ success: true, memberName: customer?.name, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Redeem points.
router.post("/api/members/:id/redeem-points", requireAuth, async (req: Request, res: Response) => {
  const memberId = req.params.id as string;
  const points = parseInt(req.body.points, 10);

  if (!points || points <= 0) {
    return res.status(400).json({ error: "Points must be a positive number" });
  }

  try {
    const result = await redeemPoints(memberId, points);

    const supabase = getSupabase();
    const { data: customer } = await supabase
      .from("customers")
      .select("*")
      .eq("id", memberId)
      .maybeSingle();

    pushUpdateToCustomer(memberId).catch((e: any) =>
      console.error("APNs push failed:", e)
    );
    syncGoogleCustomer(memberId).catch((e: any) =>
      console.error("Google Wallet sync failed:", e)
    );

    res.json({ success: true, memberName: customer?.name, ...result });
  } catch (err: any) {
    if (err.message.startsWith("Not enough points")) {
      return res.status(400).json({ error: err.message });
    }
    res.status(500).json({ error: err.message });
  }
});

// Set the points balance directly (password-protected admin tool).
router.post("/api/members/:id/set-points", requireAuth, async (req: Request, res: Response) => {
  const memberId = req.params.id as string;
  const { points, password, isRedemption } = req.body;

  if (!checkActionPassword(password, "POINTS_CHANGE_PASSWORD")) {
    return res.status(403).json({ error: "Incorrect password" });
  }

  const newBalance = parseInt(points, 10);
  if (isNaN(newBalance) || newBalance < 0) {
    return res.status(400).json({ error: "Points must be a non-negative number" });
  }

  const supabase = getSupabase();

  const { data: customer } = await supabase
    .from("customers")
    .select("*")
    .eq("id", memberId)
    .maybeSingle();

  if (!customer) {
    return res.status(404).json({ error: "Member not found" });
  }

  const diff = newBalance - customer.points_balance;

  const updates: Record<string, any> = {
    points_balance: newBalance,
    updated_at: new Date().toISOString(),
  };

  if (diff > 0) {
    updates.total_points_earned = customer.total_points_earned + diff;
  } else if (diff < 0) {
    if (isRedemption) {
      updates.total_points_redeemed = customer.total_points_redeemed + Math.abs(diff);
    } else {
      updates.total_points_earned = Math.max(0, customer.total_points_earned - Math.abs(diff));
    }
  }

  await supabase.from("customers").update(updates).eq("id", memberId);

  if (diff !== 0) {
    await supabase.from("point_events").insert({
      customer_id: memberId,
      event_type: diff > 0 ? "admin_adjust_add" : "admin_adjust_subtract",
      points: Math.abs(diff),
    });
  }

  pushUpdateToCustomer(memberId).catch((e: any) =>
    console.error("APNs push failed:", e)
  );
  syncGoogleCustomer(memberId).catch((e: any) =>
    console.error("Google Wallet sync failed:", e)
  );

  const { data: updated } = await supabase
    .from("customers")
    .select("*")
    .eq("id", memberId)
    .single();

  res.json({
    success: true,
    memberName: updated?.name,
    previousBalance: customer.points_balance,
    newBalance,
    diff,
  });
});

export default router;
