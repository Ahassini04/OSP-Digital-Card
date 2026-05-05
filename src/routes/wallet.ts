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
    const rawPassesUpdatedSince = req.query.passesUpdatedSince as string | undefined;
    // Apple Wallet sends the `+` in the timezone offset unencoded; Express
    // decodes that `+` as a space. Restore it before timestamp comparison.
    const passesUpdatedSince = rawPassesUpdatedSince?.replace(/ /g, "+");
    const devTag = deviceLibraryId.substring(0, 8);

    if (passTypeId !== PASS_TYPE_ID) {
      console.log(`Wallet poll [${devTag}]: 404 (passTypeId mismatch)`);
      return res.sendStatus(404);
    }

    const supabase = getSupabase();

    const { data: regs } = await supabase
      .from("registrations")
      .select("serial_number")
      .eq("device_library_id", deviceLibraryId);

    if (!regs || regs.length === 0) {
      console.log(`Wallet poll [${devTag}]: 204 (no registrations)`);
      return res.sendStatus(204);
    }

    const serialNumbers = regs.map((r) => r.serial_number);

    let filteredSerials: string[];
    if (passesUpdatedSince) {
      const { data: updatedPasses } = await supabase
        .from("passes")
        .select("serial_number")
        .in("serial_number", serialNumbers)
        .gt("last_updated", passesUpdatedSince);
      filteredSerials = updatedPasses?.map((p) => p.serial_number) || [];
    } else {
      filteredSerials = serialNumbers;
    }

    if (filteredSerials.length === 0) {
      console.log(
        `Wallet poll [${devTag}]: 204 (since=${passesUpdatedSince ?? "none"}, raw=${rawPassesUpdatedSince ?? "none"}, regs=${serialNumbers.length}, matched=0)`
      );
      return res.sendStatus(204);
    }

    // Wall-clock UTC `Z` format — matches commit 5b817a2 behavior. The wallet
    // echoes this back verbatim as `passesUpdatedSince` on the next poll;
    // using `Z` keeps `+` out of the URL round-trip entirely.
    const lastUpdated = new Date().toISOString();
    console.log(
      `Wallet poll [${devTag}]: 200 since=${passesUpdatedSince ?? "none"} regs=${serialNumbers.length} matched=${filteredSerials.length} lastUpdated=${lastUpdated}`
    );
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
