// Sends the "here's your card" email through the Google Apps Script in
// scripts/send-card-email.gs, which runs on the OSP mailbox. Railway blocks
// outbound SMTP on the Hobby plan, so email has to go over HTTPS.

const SEND_TIMEOUT_MS = 15_000;

export async function sendCardLinkEmail(to: string, name: string, link: string): Promise<void> {
  const url = process.env.EMAIL_SCRIPT_URL;
  const secret = process.env.EMAIL_SCRIPT_SECRET;
  if (!url || !secret) {
    throw new Error("Email isn't configured: set EMAIL_SCRIPT_URL and EMAIL_SCRIPT_SECRET");
  }

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    body: JSON.stringify({ secret, to, name, link }),
  });

  // Apps Script answers 200 even when the script fails, so check the reply.
  const reply = await res.text();
  if (reply !== "sent") {
    throw new Error(`Email script didn't send (${res.status}): ${reply.slice(0, 200)}`);
  }
}
