// Use one provider and one private destination for all owner mail. Never
// forward private content to a second provider when the first one fails.
export function mailConfigured(env) {
  const provider = env.CF_EMAIL_TOKEN ? /^[a-f0-9]{32}$/i.test(env.CF_ACCOUNT_ID) : env.RESEND_API_KEY;
  return Boolean(provider && env.REVIEW_EMAIL && env.MAIL_FROM);
}

// A Cloudflare 200 can still describe a bounced or suppressed recipient.
function accepted(receipt, recipient) {
  const result = receipt?.result;
  if (receipt?.success !== true || !result?.message_id || receipt.errors?.length ||
      result.permanent_bounces?.length || result.suppressed_recipients?.length) return false;
  return [result.delivered, result.queued].some(list =>
    Array.isArray(list) && list.includes(recipient));
}

export async function sendOwnerEmail(env, { subject, text, html, attachments }) {
  const cloudflare = Boolean(env.CF_EMAIL_TOKEN);
  const endpoint = cloudflare
    ? `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/email/sending/send`
    : 'https://api.resend.com/emails';
  const token = cloudflare ? env.CF_EMAIL_TOKEN : env.RESEND_API_KEY;
  // Older Pages runtimes reject redirect: 'error' before making a request.
  // With manual mode, 3xx fails the ok check without forwarding credentials.
  const result = await fetch(endpoint, {
    method: 'POST', redirect: 'manual',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.MAIL_FROM, to: [env.REVIEW_EMAIL], subject, text, html, attachments,
    }),
  });
  if (!result.ok) return false;
  const receipt = await result.json();
  return cloudflare ? accepted(receipt, env.REVIEW_EMAIL) : Boolean(receipt?.id);
}
