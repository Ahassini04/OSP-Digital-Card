// Permanent copy of uploaded card images.
//
// Railway's disk is wiped on every deploy, so anything uploaded in the design
// editor is also kept in Supabase Storage and copied back to assets/pass at
// startup. Everything that reads images keeps using the files on disk.

import path from "path";
import fs from "fs";
import { getSupabase } from "../models/database";

const BUCKET = "pass-images";
const ASSETS_DIR = path.join(process.cwd(), "assets/pass");

// Both sizes are stored, matching what passkit-generator looks for on disk.
function fileNames(imageType: string): string[] {
  return [`${imageType}.png`, `${imageType}@2x.png`];
}

async function ensureBucket(): Promise<void> {
  const { error } = await getSupabase().storage.createBucket(BUCKET, { public: false });
  if (error && !/already exists/i.test(error.message)) throw error;
}

// Storage is written first: if it fails the upload is reported as failed,
// rather than appearing to work and then vanishing on the next deploy.
export async function saveImage(imageType: string, buffer: Buffer): Promise<void> {
  await ensureBucket();
  const bucket = getSupabase().storage.from(BUCKET);
  for (const name of fileNames(imageType)) {
    const { error } = await bucket.upload(name, buffer, { contentType: "image/png", upsert: true });
    if (error) throw error;
  }
  for (const name of fileNames(imageType)) {
    fs.writeFileSync(path.join(ASSETS_DIR, name), buffer);
  }
}

export async function removeImage(imageType: string): Promise<void> {
  await ensureBucket();
  const { error } = await getSupabase().storage.from(BUCKET).remove(fileNames(imageType));
  if (error) throw error;
  for (const name of fileNames(imageType)) {
    const filePath = path.join(ASSETS_DIR, name);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
}

// Copy every stored image back to disk. Stored images win over the defaults
// bundled in the repo. Returns how many files were restored.
export async function restoreImages(): Promise<number> {
  await ensureBucket();
  const bucket = getSupabase().storage.from(BUCKET);
  const { data: files, error } = await bucket.list();
  if (error) throw error;

  let restored = 0;
  for (const file of files || []) {
    const { data, error: downloadErr } = await bucket.download(file.name);
    if (downloadErr) throw downloadErr;
    fs.writeFileSync(path.join(ASSETS_DIR, file.name), Buffer.from(await data.arrayBuffer()));
    restored++;
  }
  return restored;
}
