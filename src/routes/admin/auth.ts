// Login, logout, and the dashboard HTML entrypoint.

import { Router, Request, Response } from "express";
import path from "path";
import fs from "fs";
import { getSupabase } from "../../models/database";
import {
  VIEWS_DIR,
  ASSET_VERSION,
  hashPassword,
  ensureAdmin,
  requireAuth,
} from "./_shared";

const router = Router();

router.get("/login", (_req: Request, res: Response) => {
  res.sendFile(path.join(VIEWS_DIR, "login.html"));
});

router.post("/api/login", async (req: Request, res: Response) => {
  const { username, password } = req.body;
  const supabase = getSupabase();
  await ensureAdmin();

  const { data: admin } = await supabase
    .from("admins")
    .select("*")
    .eq("username", username)
    .eq("password_hash", hashPassword(password))
    .maybeSingle();

  if (!admin) {
    return res.status(401).json({ error: "Invalid credentials" });
  }

  req.session.admin = { id: admin.id, username: admin.username };
  res.json({ success: true });
});

router.post("/api/logout", (req: Request, res: Response) => {
  req.session.destroy(() => {});
  res.json({ success: true });
});

// Serve the dashboard with a per-server-start cache-bust appended to each
// CSS/JS asset URL so browsers don't reuse stale files after a deploy.
router.get("/", requireAuth, (_req: Request, res: Response) => {
  let html = fs.readFileSync(path.join(VIEWS_DIR, "dashboard.html"), "utf8");

  // Match every "/css/..." and "/js/..." href/src and append ?v=<version>.
  html = html.replace(
    /(href|src)="(\/(?:css|js)\/[^"]+\.(?:css|js))"/g,
    (_m, attr, url) => `${attr}="${url}?v=${ASSET_VERSION}"`
  );

  res.type("html").send(html);
});

export default router;
