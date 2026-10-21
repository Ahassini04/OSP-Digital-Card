// Shared helpers and middleware used across the /admin sub-routers.

import { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import path from "path";
import os from "os";
import { getSupabase } from "../../models/database";

export const VIEWS_DIR = path.join(process.cwd(), "src/views");
export const ASSETS_DIR = path.join(process.cwd(), "assets/pass");

// Cache-bust dashboard assets on every server start so browsers don't keep
// stale dashboard.css / dashboard.js after a deploy.
export const ASSET_VERSION = String(Date.now());

export function getLocalIp(): string {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === "IPv4" && !iface.internal) {
        return iface.address;
      }
    }
  }
  return "localhost";
}

export function hashPassword(password: string): string {
  return crypto.createHash("sha256").update(password).digest("hex");
}

// Check a confirmation password (points edits, wallet design) against an env
// var. Fails closed when the var is unset so a missing config never means "no
// password". Hashing first gives timingSafeEqual equal-length inputs.
export function checkActionPassword(provided: unknown, envVar: string): boolean {
  const expected = process.env[envVar];
  if (!expected || typeof provided !== "string") return false;
  const a = crypto.createHash("sha256").update(provided).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export async function ensureAdmin(): Promise<void> {
  const supabase = getSupabase();
  const { data: admin } = await supabase
    .from("admins")
    .select("*")
    .limit(1)
    .maybeSingle();

  if (!admin) {
    const defaultUser = process.env.ADMIN_USERNAME || "admin";
    const defaultPass = process.env.ADMIN_PASSWORD || "ospadmin";
    await supabase.from("admins").insert({
      username: defaultUser,
      password_hash: hashPassword(defaultPass),
    });
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (req.session?.admin) {
    return next();
  }
  if (req.headers.accept?.includes("application/json")) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  res.redirect("/admin/login");
}
