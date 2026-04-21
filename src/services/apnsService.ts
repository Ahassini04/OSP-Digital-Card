import http2 from "http2";
import fs from "fs";
import path from "path";
import { getSupabase } from "../models/database";

const CERTS_DIR = path.join(process.cwd(), "certs");
const PASS_TYPE_ID = process.env.PASS_TYPE_ID || "pass.com.osp.digitalstamp";

const APNS_HOST = process.env.APNS_HOST || "api.push.apple.com"; // use api.sandbox.push.apple.com for dev

/**
 * Send push notifications directly to a list of device tokens.
 * Used when deactivating passes (e.g. after admin deletes a member).
 */
export async function pushUpdateToDevices(pushTokens: string[]): Promise<void> {
  if (pushTokens.length === 0) return;
  const uniqueTokens = [...new Set(pushTokens)];
  return sendPushToTokens(uniqueTokens);
}

export async function pushUpdateToCustomer(customerId: string): Promise<void> {
  const supabase = getSupabase();

  // Find all registrations for this customer's passes
  const { data: passes } = await supabase
    .from("passes")
    .select("serial_number")
    .eq("customer_id", customerId);

  if (!passes || passes.length === 0) {
    console.log(`No passes found for customer ${customerId}`);
    return;
  }

  const serialNumbers = passes.map((p) => p.serial_number);

  const { data: registrations } = await supabase
    .from("registrations")
    .select("push_token, serial_number")
    .in("serial_number", serialNumbers);

  if (!registrations || registrations.length === 0) {
    console.log(`No device registrations found for customer ${customerId}`);
    return;
  }

  // Mark passes as updated
  await supabase
    .from("passes")
    .update({ last_updated: new Date().toISOString() })
    .in("serial_number", serialNumbers);

  // Deduplicate push tokens
  const uniqueTokens = [...new Set(registrations.map((r) => r.push_token))];

  return sendPushToTokens(uniqueTokens);
}

async function sendPushToTokens(uniqueTokens: string[]): Promise<void> {
  function loadCert(envVar: string, filePath: string): Buffer {
    if (process.env[envVar]) {
      return Buffer.from(process.env[envVar]!, "base64");
    }
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath);
    }
    throw new Error(`Missing certificate: set ${envVar} env var or provide ${filePath}`);
  }

  let cert: Buffer, key: Buffer;
  try {
    cert = loadCert("SIGNER_CERT", path.join(CERTS_DIR, "signerCert.pem"));
    key = loadCert("SIGNER_KEY", path.join(CERTS_DIR, "signerKey.pem"));
  } catch (err) {
    console.error("Missing certificates for APNs push");
    return;
  }

  const clientOptions: http2.SecureClientSessionOptions = {
    cert,
    key,
  };

  if (process.env.SIGNER_KEY_PASSPHRASE) {
    clientOptions.passphrase = process.env.SIGNER_KEY_PASSPHRASE;
  }

  let client: http2.ClientHttp2Session;
  try {
    client = http2.connect(`https://${APNS_HOST}`, clientOptions);
  } catch (err) {
    console.error("Failed to connect to APNs:", err);
    return;
  }

  client.on("error", (err: Error) => console.error("APNs connection error:", err));

  const pushPromises = uniqueTokens.map(
    (token) =>
      new Promise<void>((resolve) => {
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
          } else {
            console.error(
              `APNs push failed for ${token.substring(0, 8)}...: ${status} ${body}`
            );
          }
          resolve();
        });

        req.on("error", (err: Error) => {
          console.error(`APNs push error for ${token.substring(0, 8)}...:`, err);
          resolve();
        });

        req.end();
      })
  );

  await Promise.all(pushPromises);
  client.close();
}
