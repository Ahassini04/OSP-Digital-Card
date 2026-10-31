// Google Apps Script that sends the "here's your card" email from the OSP
// mailbox. Railway blocks outbound SMTP on the Hobby plan, so the server calls
// this over HTTPS instead. Deploy it as a web app from the mailbox that should
// send the email: execute as "Me", access "Anyone". The server's
// EMAIL_SCRIPT_SECRET must match SECRET below.

const SECRET = "PASTE_SECRET_HERE";
const SITE = "https://osp-digital-card-production.up.railway.app/";

function doPost(e) {
  const { secret, to, name, link } = JSON.parse(e.postData.contents);

  // The script's URL is public, so it only sends this one email, and only with
  // a link back to the OSP site.
  if (secret !== SECRET || !link.startsWith(SITE)) return reply("refused");

  MailApp.sendEmail({
    to,
    name: "OSP Loyalty",
    subject: "Your OSP loyalty card",
    body:
      `Hi ${name},\n\n` +
      `Open this link on your phone to get your OSP loyalty card:\n${link}\n\n` +
      `The link works for 30 minutes. If you didn't ask for this, you can ignore this email.`,
    htmlBody:
      `<p>Hi ${escapeHtml(name)},</p>` +
      `<p><a href="${escapeHtml(link)}">Open this link on your phone</a> to get your OSP loyalty card.</p>` +
      `<p>The link works for 30 minutes. If you didn't ask for this, you can ignore this email.</p>`,
  });
  return reply("sent");
}

function reply(text) {
  return ContentService.createTextOutput(text);
}

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
