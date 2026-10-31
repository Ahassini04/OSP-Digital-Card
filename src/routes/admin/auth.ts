// Login, logout, and the dashboard HTML entrypoint.

import { Router, Request, Response } from "express";
import path from "path";
import fs from "fs";
import {
  VIEWS_DIR,
  ASSET_VERSION,
  checkActionPassword,
  requireAuth,
} from "./_shared";

const router = Router();

// Slows down password guessing. Failures are counted per IP in memory, so a
// redeploy clears them.
const MAX_FAILED_LOGINS = 10;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
const failedLogins = new Map<string, { count: number; resetAt: number }>();

function isLockedOut(ip: string): boolean {
  const entry = failedLogins.get(ip);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    failedLogins.delete(ip);
    return false;
  }
  return entry.count >= MAX_FAILED_LOGINS;
}

function recordFailedLogin(ip: string): void {
  const entry = failedLogins.get(ip);
  if (entry) entry.count++;
  else failedLogins.set(ip, { count: 1, resetAt: Date.now() + LOGIN_LOCKOUT_MS });
}

router.get("/login", (_req: Request, res: Response) => {
  res.sendFile(path.join(VIEWS_DIR, "login.html"));
});

router.post("/api/login", (req: Request, res: Response) => {
  // Railway sets X-Real-IP itself. X-Forwarded-For can't be used here because a
  // client can send its own value and get a fresh count on every attempt.
  const ip = req.get("x-real-ip") || req.ip || "unknown";
  if (isLockedOut(ip)) {
    return res.status(429).json({ error: "Too many failed attempts. Please try again in 15 minutes." });
  }

  const { username, password } = req.body;
  const validUser = username === (process.env.ADMIN_USERNAME || "admin");

  if (!validUser || !checkActionPassword(password, "ADMIN_PASSWORD")) {
    recordFailedLogin(ip);
    return res.status(401).json({ error: "Invalid credentials" });
  }

  failedLogins.delete(ip);
  req.session = { admin: { username } };
  res.json({ success: true });
});

router.post("/api/logout", (req: Request, res: Response) => {
  req.session = null;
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
