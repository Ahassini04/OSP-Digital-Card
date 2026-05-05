// Stats panel — feeds the dashboard charts.

import { Router, Request, Response } from "express";
import { getSupabase } from "../../models/database";
import { requireAuth } from "./_shared";

const router = Router();

router.get("/api/stats", requireAuth, async (_req: Request, res: Response) => {
  const supabase = getSupabase();

  // All members (including voided ones — needed for accurate growth charts).
  const { data: members } = await supabase
    .from("customers")
    .select("id, name, points_balance, total_points_earned, total_points_redeemed, voided, created_at, last_scan")
    .order("created_at", { ascending: true });

  const { data: events } = await supabase
    .from("point_events")
    .select("event_type, points, created_at, customer_id")
    .order("created_at", { ascending: true });

  res.json({ members: members || [], events: events || [] });
});

export default router;
