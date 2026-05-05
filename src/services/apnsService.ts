import http2 from "http2";
import path from "path";
import { getSupabase } from "../models/database";
import { loadCert } from "../utils/certs";

const CERTS_DIR = path.join(process.cwd(), "certs");
const PASS_TYPE_ID = process.env.PASS_TYPE_ID || "pass.com.osp.digitalstamp";
const APNS_HOST = process.env.APNS_HOST || "api.push.apple.com";

export async function pushUpdateToCustomer(customerId: string): Promise<void> {
  const supabase = getSupabase();
  const tag = `push[${customerId.substring(0, 8)}]`;

  const { data: passes } = await supabase
    .from("passes")
    .select("serial_number")
    .eq("customer_id", customerId);

  if (!passes || passes.length === 0) {
    console.log(`${tag}: skip — no passes for customer`);
    return;
  }

  const serialNumbers = passes.map((p) => p.serial_number);

  const { data: registrations } = await supabase
    .from("registrations")
    .select("push_token, serial_number")
    .in("serial_number", serialNumbers);

  if (!registrations || registrations.length === 0) {
    console.log(`${tag}: skip — no device registrations (passes=${serialNumbers.length})`);
    return;
  }

  const newLastUpdated = new Date().toISOString();
  const { error: updateErr } = await supabase
    .from("passes")
    .update({ last_updated: newLastUpdated })
    .eq("customer_id", customerId);

  if (updateErr) {
    console.error(`${tag}: FAIL — last_updated update error:`, updateErr.message);
    return;
  }

  const uniqueTokens = [...new Set(registrations.map((r) => r.push_token))];
  console.log(
    `${tag}: passes=${serialNumbers.length} regs=${registrations.length} tokens=${uniqueTokens.length} last_updated=${newLastUpdated}`
  );

  await sendPushToTokens(uniqueTokens);
}

export async function pushUpdateToAllUsers(): Promise<number> {
  const supabase = getSupabase();

  // Fetch active customer IDs first, then their passes — avoids a cross-table
  // filter that can silently return empty results in some Supabase versions.
  const { data: activeCustomers, error: custErr } = await supabase
    .from("customers")
    .select("id")
    .eq("voided", false);

  if (custErr) {
    console.error("Error fetching active customers for bulk push:", custErr.message);
    return 0;
  }

  if (!activeCustomers || activeCustomers.length === 0) {
    return 0;
  }

  const activeCustomerIds = activeCustomers.map((c) => c.id);

  const { data: activePasses, error: passErr } = await supabase
    .from("passes")
    .select("serial_number")
    .in("customer_id", activeCustomerIds);

  if (passErr) {
    console.error("Error fetching passes for bulk push:", passErr.message);
    return 0;
  }

  if (!activePasses || activePasses.length === 0) {
    return 0;
  }

  const activeSerials = activePasses.map((p) => p.serial_number);

  const { data: registrations } = await supabase
    .from("registrations")
    .select("push_token, serial_number")
    .in("serial_number", activeSerials);

  if (!registrations || registrations.length === 0) {
    return 0;
  }

  // Mark these passes as updated so the wallet's next poll picks up the change.
  const updateTimestamp = new Date().toISOString();
  const { error: updateErr } = await supabase
    .from("passes")
    .update({ last_updated: updateTimestamp })
    .in("serial_number", activeSerials);

  if (updateErr) {
    console.error("Bulk push: failed to update last_updated:", updateErr.message);
    return 0;
  }

  const uniqueTokens = [...new Set(registrations.map((r) => r.push_token))];
  // Returns the count of pushes that APNs actually accepted (status 200), not
  // the count of tokens we tried — so the dashboard toast reflects reality.
  return sendPushToTokens(uniqueTokens);
}

// Returns the number of pushes that APNs actually accepted (status 200).
// Failed deliveries (bad token, expired cert, etc.) are logged and excluded.
async function sendPushToTokens(uniqueTokens: string[]): Promise<number> {
  let cert: Buffer, key: Buffer;
  try {
    cert = loadCert("SIGNER_CERT", path.join(CERTS_DIR, "signerCert.pem"));
    key = loadCert("SIGNER_KEY", path.join(CERTS_DIR, "signerKey.pem"));
  } catch (err) {
    console.error("Missing certificates for APNs push");
    return 0;
  }

  const clientOptions: http2.SecureClientSessionOptions = { cert, key };

  if (process.env.SIGNER_KEY_PASSPHRASE) {
    clientOptions.passphrase = process.env.SIGNER_KEY_PASSPHRASE;
  }

  let client: http2.ClientHttp2Session;
  try {
    client = http2.connect(`https://${APNS_HOST}`, clientOptions);
  } catch (err) {
    console.error("Failed to connect to APNs:", err);
    return 0;
  }

  client.on("error", (err: Error) => console.error("APNs connection error:", err));

  const pushPromises = uniqueTokens.map(
    (token) =>
      new Promise<boolean>((resolve) => {
        const req = client.request({
          ":method": "POST",
          ":path": `/3/device/${token}`,
          "apns-topic": PASS_TYPE_ID,
          "apns-push-type": "background",
          "apns-priority": "5",
        });

        req.setEncoding("utf8");
        req.write(JSON.stringify({}));

        let status: number | undefined;
        req.on("response", (headers) => {
          status = headers[":status"] as number;
        });

        let body = "";
        req.on("data", (chunk: string) => {
          body += chunk;
        });

        req.on("end", () => {
          if (status === 200) {
            console.log(`APNs push sent to ${token.substring(0, 8)}...`);
            resolve(true);
          } else {
            console.error(
              `APNs push failed for ${token.substring(0, 8)}...: ${status} ${body}`
            );
            resolve(false);
          }
        });

        req.on("error", (err: Error) => {
          console.error(`APNs push error for ${token.substring(0, 8)}...:`, err);
          resolve(false);
        });

        req.end();
      })
  );

  const results = await Promise.all(pushPromises);
  client.close();
  return results.filter(Boolean).length;
}
