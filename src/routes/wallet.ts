import { Router, Request, Response } from "express";
import { getSupabase } from "../models/database";
import { createPass } from "../services/passService";

const router = Router();

const PASS_TYPE_ID = process.env.PASS_TYPE_ID || "pass.com.osp.digitalstamp";

/**
 * Apple Wallet Web Service endpoints
 * See: https://developer.apple.com/documentation/walletpasses/adding-a-web-service-to-update-passes
 */

// Register a device for push notifications for a pass
router.post(
  "/v1/devices/:deviceLibraryId/registrations/:passTypeId/:serialNumber",
  async (req: Request, res: Response) => {
    const { deviceLibraryId, passTypeId, serialNumber } = req.params as Record<string, string>;
    const authHeader = req.headers.authorization;

    if (passTypeId !== PASS_TYPE_ID) {
      return res.sendStatus(401);
    }

    const supabase = getSupabase();

    const { data: pass } = await supabase
      .from("passes")
      .select("*")
      .eq("serial_number", serialNumber)
      .maybeSingle();

    if (!pass || !authHeader || authHeader !== `ApplePass ${pass.auth_token}`) {
      return res.sendStatus(401);
    }

    const pushToken = req.body?.pushToken;
    if (!pushToken) {
      return res.sendStatus(400);
    }

    // Check if already registered
    const { data: existing } = await supabase
      .from("registrations")
      .select("*")
      .eq("device_library_id", deviceLibraryId)
      .eq("serial_number", serialNumber)
      .maybeSingle();

    if (existing) {
      // Update push token if changed
      await supabase
        .from("registrations")
        .update({ push_token: pushToken })
        .eq("device_library_id", deviceLibraryId)
        .eq("serial_number", serialNumber);
      return res.sendStatus(200);
    }

    await supabase.from("registrations").insert({
      device_library_id: deviceLibraryId,
      serial_number: serialNumber,
      push_token: pushToken,
    });

    console.log(`Device ${deviceLibraryId.substring(0, 8)}... registered for pass ${serialNumber.substring(0, 8)}...`);
    res.sendStatus(201);
  }
);

// Unregister a device
router.delete(
  "/v1/devices/:deviceLibraryId/registrations/:passTypeId/:serialNumber",
  async (req: Request, res: Response) => {
    const { deviceLibraryId, passTypeId, serialNumber } = req.params as Record<string, string>;
    const authHeader = req.headers.authorization;

    if (passTypeId !== PASS_TYPE_ID) {
      return res.sendStatus(401);
    }

    const supabase = getSupabase();

    const { data: pass } = await supabase
      .from("passes")
      .select("*")
      .eq("serial_number", serialNumber)
      .maybeSingle();

    if (!pass || !authHeader || authHeader !== `ApplePass ${pass.auth_token}`) {
      return res.sendStatus(401);
    }

    await supabase
      .from("registrations")
      .delete()
      .eq("device_library_id", deviceLibraryId)
      .eq("serial_number", serialNumber);

    // Check if this was the last device for this pass
    const { count } = await supabase
      .from("registrations")
      .select("*", { count: "exact", head: true })
      .eq("serial_number", serialNumber);

    if (!count || count === 0) {
      // No more devices — mark member as deactivated (wallet removed)
      await supabase
        .from("customers")
        .update({ voided: true, updated_at: new Date().toISOString() })
        .eq("id", pass.customer_id);

      await supabase.from("point_events").insert({
        customer_id: pass.customer_id,
        event_type: "deactivate",
        points: 0,
      }).then(({ error }) => {
        if (error) console.error("Failed to log deactivate event:", error.message);
      });

      console.log(`Pass ${serialNumber.substring(0, 8)}... has no devices — member deactivated`);
    }

    console.log(`Device ${deviceLibraryId.substring(0, 8)}... unregistered from pass ${serialNumber.substring(0, 8)}...`);
    res.sendStatus(200);
  }
);

// Get serial numbers of passes registered for a device (updated since tag)
router.get(
  "/v1/devices/:deviceLibraryId/registrations/:passTypeId",
  async (req: Request, res: Response) => {
    const { deviceLibraryId, passTypeId } = req.params as Record<string, string>;
    // Apple Wallet sends `+` in the timezone offset unencoded (e.g.
    // `2026-05-05T03:03:26.302+00:00`); Express's query parser decodes that
    // `+` as a space, which then fails to parse as a timestamp. Restore it.
    const passesUpdatedSince = (req.query.passesUpdatedSince as string | undefined)
      ?.replace(/ /g, "+");

    if (passTypeId !== PASS_TYPE_ID) {
      return res.sendStatus(404);
    }

    const supabase = getSupabase();

    // Get all serial numbers registered for this device
    const { data: regs } = await supabase
      .from("registrations")
      .select("serial_number")
      .eq("device_library_id", deviceLibraryId);

    if (!regs || regs.length === 0) {
      return res.sendStatus(204);
    }

    const serialNumbers = regs.map((r) => r.serial_number);

    // If passesUpdatedSince is set, filter by passes updated after that time
    let filteredSerials: string[];
    if (passesUpdatedSince) {
      const { data: updatedPasses } = await supabase
        .from("passes")
        .select("serial_number")
        .in("serial_number", serialNumbers)
        .gte("last_updated", passesUpdatedSince);

      filteredSerials = updatedPasses?.map((p) => p.serial_number) || [];
    } else {
      filteredSerials = serialNumbers;
    }

    if (filteredSerials.length === 0) {
      return res.sendStatus(204);
    }

    // Return the actual max last_updated from the passes rather than the current
    // clock time. Using wall-clock time causes the stored tag to drift ahead of
    // any last_updated set by a push that the wallet didn't immediately process
    // (e.g. a design push followed by a points poll), hiding future updates.
    const { data: latestPass } = await supabase
      .from("passes")
      .select("last_updated")
      .in("serial_number", serialNumbers)
      .order("last_updated", { ascending: false })
      .limit(1)
      .maybeSingle();

    // Normalize to ISO `Z` format (no `+` in the timezone) so when Apple
    // Wallet echoes this back as `passesUpdatedSince`, there's no `+` to be
    // mis-decoded as a space by the query parser.
    const lastUpdatedRaw = latestPass?.last_updated || new Date().toISOString();
    const lastUpdated = new Date(lastUpdatedRaw).toISOString();
    res.json({
      serialNumbers: filteredSerials,
      lastUpdated,
    });
  }
);

// Get the latest version of a pass
router.get(
  "/v1/passes/:passTypeId/:serialNumber",
  async (req: Request, res: Response) => {
    const { passTypeId, serialNumber } = req.params as Record<string, string>;
    const authHeader = req.headers.authorization;

    if (passTypeId !== PASS_TYPE_ID) {
      return res.sendStatus(401);
    }

    const supabase = getSupabase();

    const { data: pass } = await supabase
      .from("passes")
      .select("*")
      .eq("serial_number", serialNumber)
      .maybeSingle();

    if (!pass || !authHeader || authHeader !== `ApplePass ${pass.auth_token}`) {
      return res.sendStatus(401);
    }

    try {
      const { buffer } = await createPass(pass.customer_id);
      res.set({
        "Content-Type": "application/vnd.apple.pkpass",
        "Last-Modified": new Date(pass.last_updated).toUTCString(),
      });
      res.send(buffer);
    } catch (err: any) {
      console.error("Error generating pass for update:", err.message);
      res.sendStatus(500);
    }
  }
);

// Log endpoint — Apple sends client-side errors here
router.post("/v1/log", (req: Request, res: Response) => {
  if (req.body?.logs) {
    console.log("Apple Wallet logs:", req.body.logs);
  }
  res.sendStatus(200);
});

export default router;
