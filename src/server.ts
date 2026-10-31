import "dotenv/config";
import express, { Request, Response, NextFunction } from "express";
import cookieSession from "cookie-session";
import path from "path";
import crypto from "crypto";
import { getSupabase } from "./models/database";
import { restoreImages } from "./services/imageStore";
import adminRouter from "./routes/admin";
import walletRouter from "./routes/wallet";
import joinRouter from "./routes/join";

const app = express();
const PORT = process.env.PORT || 3000;

// Railway's proxy sits in front of the app; without this every visitor would
// look like the same IP to the login limit.
app.set("trust proxy", 1);

app.use(express.json({ limit: "10mb" }));

// cookie-session keeps the session payload signed in the cookie itself, so it
// survives server restarts (Railway idle scaling, redeploys). The 12-hour cookie
// is the source of truth — no in-memory store to wipe, so changing SESSION_SECRET
// is what signs everyone out at once.
app.use(
  cookieSession({
    name: "session",
    keys: [process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex")],
    maxAge: 12 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: "lax",
  })
);

app.use(express.static(path.join(process.cwd(), "public")));
app.use("/assets/pass", express.static(path.join(process.cwd(), "assets/pass")));

app.use("/admin", adminRouter);
app.use(walletRouter);
app.use(joinRouter);

app.get("/api/health", async (_req: Request, res: Response) => {
  try {
    const supabase = getSupabase();
    const { error } = await supabase
      .from("customers")
      .select("*", { count: "exact", head: true });

    if (error) throw error;

    res.json({ status: "ok", service: "OSP Digital Stamp", db: "connected" });
  } catch (err: any) {
    res.status(500).json({ status: "degraded", db: "unreachable", error: err.message });
  }
});

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err.stack);
  res.status(500).json({ error: "Internal server error" });
});

// Bring uploaded card images back before taking traffic. A failure is logged,
// not fatal: the site should still start, falling back to the bundled images.
restoreImages()
  .then((count) => console.log(`Restored ${count} card image files`))
  .catch((err) => console.error("Could not restore card images:", err))
  .finally(() => {
    app.listen(PORT, () => {
      console.log(`OSP Digital Stamp server running on http://localhost:${PORT}`);
      console.log(`Admin dashboard: http://localhost:${PORT}/admin`);
    });
  });

export default app;
