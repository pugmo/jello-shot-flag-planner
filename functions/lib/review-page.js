// The email opens a preview. Only the explicit confirmation form can change a photo.
const decisions = {
  approve: {
    title: 'Publish this tray?',
    detail: 'Anyone can see this photo in the public gallery. Check for faces and personal details before approving.',
    button: 'Approve and publish',
  },
  reject: {
    title: 'Reject this photo?',
    detail: 'This permanently deletes the pending photo from the planner. The attachment will stay in your email.',
    button: 'Reject and delete',
  },
  remove: {
    title: 'Remove this photo?',
    detail: 'This takes the photo out of the public gallery and deletes the planner’s copy. The attachment will stay in your email.',
    button: 'Remove from gallery',
  },
};

const results = {
  approved: ['Photo published', 'Your tray is in the public gallery. Keep the email so you can remove the photo later.'],
  rejected: ['Photo rejected', 'The planner deleted this submission without publishing it.'],
  removed: ['Photo removed', 'The planner deleted this photo from the public gallery.'],
  expired: ['Link unavailable', 'This link may have expired or already been used. Removal links only work for published photos.'],
  error: ['Couldn’t confirm the change', 'Check the gallery before trying the link in your email again.'],
};

function page(title, detail, controls) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <meta name="referrer" content="strict-origin">
  <title>${title} | Jello Shot Planner</title>
  <style>
    :root { color-scheme: light; --bg: #fbf8f3; --panel: #fff; --line: #e8dfda; --ink: #301f29;
      --muted: #705f68; --accent: #a2194e; --danger: #a21938; --on: white; }
    @media (prefers-color-scheme: dark) {
      :root { color-scheme: dark; --bg: #14151a; --panel: #1c1e26; --line: #373c4a; --ink: #e9eaee;
        --muted: #b7bdcb; --accent: #2dd4bf; --danger: #ff8989; --on: #14151a; }
    }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; min-height: 100svh; padding: 14px; background: var(--bg);
      color: var(--ink); display: grid; place-items: center; font: 1rem/1.45 system-ui, sans-serif; }
    main { width: min(100%, 29rem); min-width: 0; background: var(--panel); border: 1px solid var(--line);
      border-radius: 20px; padding: clamp(16px, 5vw, 26px); box-shadow: 0 8px 24px -16px #3c1d2426; }
    header { display: flex; align-items: center; gap: 12px; font-weight: 800; color: var(--accent); }
    .heart { flex: none; width: 7px; height: 7px; margin: 0 18px 18px 0; border-radius: 50%;
      background: #ff666d; box-shadow: 18px 0 #ffbd40, 0 9px #a2194e, 9px 9px #ff666d,
      18px 9px #ffbd40, 9px 18px #a2194e; }
    h1 { margin: 18px 0 8px; font-size: clamp(1.45rem, 6vw, 1.85rem); line-height: 1.15; letter-spacing: -.04em; }
    p { margin: 0; color: var(--muted); }
    img { display: block; width: 100%; max-height: min(39vh, 22rem); object-fit: contain;
      background: var(--bg); border-radius: 12px; margin-top: 16px; }
    button, a { display: block; width: 100%; min-height: 48px; margin-top: 16px; padding: 12px;
      background: var(--accent); color: var(--on); border: 0; border-radius: 12px; cursor: pointer;
      text-align: center; text-decoration: none; font: inherit; font-weight: 750; }
    .danger { background: var(--danger); }
    :focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
    small { display: block; margin-top: 12px; text-align: center; color: var(--muted); }
  </style>
</head>
<body>
  <main>
    <header><span class="heart" aria-hidden="true"></span>Jello Shot Planner</header>
    <h1>${title}</h1>
    <p>${detail}</p>
    ${controls}
  </main>
</body>
</html>`;
}

export function reviewPage({ id, token, action, photo }) {
  // Only interpolate URL-safe link fields and base64 photo data into attributes.
  const safe = value => typeof value === 'string' && /^[\w.-]+$/.test(value);
  if (!safe(id) || !safe(token) || !safe(action) || !Object.hasOwn(decisions, action) ||
      typeof photo !== 'string' || !photo || /[^A-Za-z0-9+/=]/.test(photo)) return resultPage('expired');
  const { title, detail, button } = decisions[action];
  return page(title, detail, `<img src="data:image/jpeg;base64,${photo}" alt="Submitted tray photo">
    <form method="post" action="/api/review">
      <input type="hidden" name="stage" value="confirm">
      <input type="hidden" name="id" value="${id}">
      <input type="hidden" name="token" value="${token}">
      <input type="hidden" name="action" value="${action}">
      <button type="submit" class="${action === 'approve' ? 'publish' : 'danger'}">${button}</button>
    </form>
    <small>Close this tab to leave the photo unchanged.</small>`);
}

export function resultPage(status) {
  const [title, detail] = typeof status === 'string' && Object.hasOwn(results, status)
    ? results[status] : results.error;
  return page(title, detail, status === 'approved'
    ? '<a href="/#gallery">View the gallery</a>'
    : '<a href="/">Back to the planner</a>');
}
