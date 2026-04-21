import { Router, Request, Response } from "express";
import crypto from "crypto";
import { getSupabase } from "../models/database";

const router = Router();

router.post("/register", async (req: Request, res: Response) => {
  const { name, phone, email } = req.body;

  if (!name) {
    return res.status(400).json({ error: "Name is required" });
  }
  if (!phone && !email) {
    return res
      .status(400)
      .json({ error: "Either phone or email is required" });
  }

  const supabase = getSupabase();
  const id = crypto.randomUUID();

  const { error: insertErr } = await supabase
    .from("customers")
    .insert({ id, name, phone: phone || null, email: email || null });

  if (insertErr) {
    if (insertErr.code === "23505") {
      return res
        .status(409)
        .json({ error: "Customer with this phone or email already exists" });
    }
    throw insertErr;
  }

  const { data: customer } = await supabase
    .from("customers")
    .select("*")
    .eq("id", id)
    .single();

  res.status(201).json(customer);
});

router.get("/:id", async (req: Request, res: Response) => {
  const supabase = getSupabase();
  const { data: customer } = await supabase
    .from("customers")
    .select("*")
    .eq("id", req.params.id)
    .maybeSingle();

  if (!customer) {
    return res.status(404).json({ error: "Customer not found" });
  }

  res.json(customer);
});

router.get("/", async (_req: Request, res: Response) => {
  const supabase = getSupabase();
  const { data: customers } = await supabase
    .from("customers")
    .select(
      "id, name, phone, email, points_balance, total_points_earned, total_points_redeemed"
    )
    .order("created_at", { ascending: false });

  res.json(customers);
});

router.get("/lookup/:identifier", async (req: Request, res: Response) => {
  const supabase = getSupabase();
  const { identifier } = req.params;

  const { data: customer } = await supabase
    .from("customers")
    .select("*")
    .or(`phone.eq.${identifier},email.eq.${identifier}`)
    .maybeSingle();

  if (!customer) {
    return res.status(404).json({ error: "Customer not found" });
  }

  res.json(customer);
});

export default router;
