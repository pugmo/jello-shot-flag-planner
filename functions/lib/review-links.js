const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const key = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const validId = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);

export function asBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

export async function tokenHash(token) {
  const data = new TextEncoder().encode(token);
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
}

export async function createReview() {
  const id = crypto.randomUUID();
  const approve = key(), reject = key(), remove = key();
  // Do not trust the request's Host header when building emailed links.
  // Fragments keep credentials out of HTTP request URLs and referrers.
  const url = (action, token) => 'https://jelloshotplanner.com/api/tray#' + action + '/' + id + '/' + token;
  const links = {
    approve: url('approve', approve),
    reject: url('reject', reject),
    remove: url('remove', remove),
  };
  const [reviewHash, rejectHash, removeHash] = await Promise.all(
    [approve, reject, remove].map(tokenHash));
  return { record: { id, reviewHash, rejectHash, removeHash }, links };
}

export function reviewEmail({ id }, links) {
  const intro = 'A visitor gave permission to feature the attached tray. It stays private until you approve it.';
  const instructions = 'Open a link to preview the photo and confirm your choice. The review links expire in 14 days.';
  const later = 'Keep this email. After approval, use Remove to take this photo out of the gallery.';
  const warning = 'Keep these links private. Anyone with a link can use it once.';
  function button(label, url, shade) {
    return '<a style="display:inline-block;margin:4px 6px 4px 0;padding:14px 22px;background:' +
      shade + ';border-radius:10px;color:#fff;text-decoration:none;font-weight:700" href="' + url + '">' + label + '</a>';
  }
  return {
    // Keep each tray in its own mail thread so controls and attachments stay together.
    subject: '[Pending review] Jello Shot Planner tray ' + id.slice(0, 8).toUpperCase(),
    text: [intro, instructions, 'Approve\n' + links.approve, 'Reject\n' + links.reject,
      later, 'Remove\n' + links.remove, warning].join('\n\n'),
    html: '<div style="max-width:480px;margin:auto;padding:20px;color:#32232d;background:#fcf8f4;font:16px/1.5 Arial,sans-serif">' +
      '<b style="color:#a51648">Jello Shot Planner</b><h1 style="font-size:26px">A new tray to review</h1>' +
      '<p>' + intro + '</p><p>' + instructions + '</p>' +
      button('Approve', links.approve, '#a51648') + button('Reject', links.reject, '#472f3f') +
      '<p>' + later + '</p><p><a style="color:#94123e" href="' + links.remove + '">Remove from gallery</a></p>' +
      '<p style="font-size:14px">' + warning + '</p></div>',
  };
}
