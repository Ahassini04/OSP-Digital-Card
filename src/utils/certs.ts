import fs from "fs";

/**
 * Load a certificate from a base64-encoded env var, falling back to a local file.
 */
export function loadCert(envVar: string, filePath: string): Buffer {
  if (process.env[envVar]) {
    return Buffer.from(process.env[envVar]!, "base64");
  }
  if (fs.existsSync(filePath)) {
    return fs.readFileSync(filePath);
  }
  throw new Error(`Missing certificate: set ${envVar} env var or provide ${filePath}`);
}
