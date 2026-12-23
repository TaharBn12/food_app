/** Sends mail through Brevo's HTTPS API; free Render services cannot reach SMTP ports. */
const DAILY_MAX = 280; // Brevo's free plan stops at 300

const wrap = (text, label, link) => `<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;padding:24px;background:#f1eef0;font-family:Tahoma,Arial,sans-serif;color:#24161d">
<div style="max-width:480px;margin:auto;padding:24px;background:#fff;border-top:4px solid #eab02c;border-radius:6px;text-align:right">
<h1 style="margin:0 0 12px;font-size:20px;color:#1f2d3d">هدف بت</h1>
${text.map((line) => `<p style="line-height:1.8">${line}</p>`).join('')}
<p><a href="${link}" style="display:inline-block;padding:10px 24px;background:#eab02c;color:#241a00;text-decoration:none;border-radius:4px;font-weight:bold">${label}</a></p>
<p style="font-size:13px;color:#6b5a62">إن لم يعمل الزر فانسخ هذا الرابط:<br><a href="${link}" dir="ltr" style="word-break:break-all">${link}</a></p>
</div></body></html>`;

export function createMailer({ key, from, siteUrl }) {
  let day = '';
  let sent = 0;
  const mail = {
    enabled: Boolean(key && from),
    lastError: null,
    /** lines: paragraphs without markup; path: page and fragment the button opens. */
    async send({ to, subject, lines, label, path }) {
      const link = `${siteUrl}/${path}`;
      try {
        const today = new Date().toISOString().slice(0, 10);
        if (today !== day) { day = today; sent = 0; }
        if (++sent > DAILY_MAX) throw new Error('daily limit reached');
        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            sender: { name: 'هدف بت', email: from }, to: [{ email: to }], subject,
            htmlContent: wrap(lines, label, link), textContent: [...lines, link].join('\n\n'),
          }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) {
          const answer = await response.json().catch(() => ({}));
          throw new Error(`Brevo ${response.status}: ${answer.message ?? ''}`.trim());
        }
        mail.lastError = null;
        return true;
      } catch (error) {
        mail.lastError = { message: error.message, at: Date.now() };
        console.error('mail not sent:', error.message);
        return false;
      }
    },
  };
  return mail;
}
