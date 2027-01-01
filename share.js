// This is deliberately independent of the source image and planner state.
(() => {
  const details = document.getElementById('shareTray');
  const form = document.getElementById('trayForm');
  const status = document.getElementById('shareStatus');
  const file = document.getElementById('trayFile');
  const preview = document.getElementById('trayPreview');
  const consent = document.getElementById('trayConsent');
  const send = document.getElementById('sendTray');
  const endpoint = '/api/submissions';
  let prepared = null;
  let finished = false;
  let busy = false;

  details.addEventListener('toggle', async () => {
    if (!details.open || finished || !form.hidden || busy) return;
    busy = true;
    try {
      const result = location.protocol !== 'file:' && await fetch(endpoint, { cache: 'no-store' });
      if (!result || !result.ok || !(await result.json()).enabled) throw new Error();
      form.hidden = false;
      status.textContent = '';
    } catch {
      status.textContent = 'Photo submissions are closed right now. You can still plan and export your layout.';
    } finally {
      busy = false;
    }
  });

  function clearPreview() {
    if (prepared) URL.revokeObjectURL(preview.src);
    prepared = null;
    preview.hidden = true;
    preview.removeAttribute('src');
    send.disabled = true;
    consent.checked = false;
  }

  // Render only image pixels onto a new canvas, discarding file metadata and
  // reducing the attachment size. The user sees this exact copy before sending.
  async function makeJpeg(source) {
    const image = new Image();
    image.src = URL.createObjectURL(source);
    try {
      await image.decode();
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 1440 / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [.86, .68, .5]) {
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob && blob.size <= 1024 * 1024) return blob;
      }
      throw new Error();
    } finally {
      URL.revokeObjectURL(image.src);
    }
  }

  file.addEventListener('change', async () => {
    clearPreview();
    const source = file.files[0];
    status.textContent = '';
    if (!source) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(source.type) || source.size > 20 * 1024 * 1024) {
      status.textContent = 'Choose a JPEG, PNG or WebP photo up to 20 MB.';
      return;
    }
    status.textContent = 'Preparing a smaller copy…';
    try {
      const jpeg = await makeJpeg(source);
      if (file.files[0] !== source) return;
      prepared = jpeg;
      preview.src = URL.createObjectURL(jpeg);
      preview.hidden = false;
      status.textContent = 'Check the preview below before sending.';
      send.disabled = !consent.checked;
    } catch {
      if (file.files[0] === source) status.textContent = 'Couldn’t read this photo. Try a smaller JPEG.';
    }
  });

  consent.addEventListener('change', () => { send.disabled = !prepared || !consent.checked; });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!prepared || !consent.checked || busy) return;
    busy = true;
    file.disabled = consent.disabled = send.disabled = true;
    status.textContent = 'Sending for review…';
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'X-Photo-Consent': 'yes' }, body: prepared,
      });
      if (response.status === 429) {
        status.textContent = 'The inbox is full for today. Please try again tomorrow.';
        return;
      }
      if (response.status !== 202) throw new Error();
      finished = true;
      clearPreview();
      form.reset();
      form.hidden = true;
      status.textContent = 'Thanks! Your photo was sent for review. It hasn’t been published.';
    } catch {
      status.textContent = 'We couldn’t confirm delivery. Please try again later.';
    } finally {
      busy = false;
      if (!finished) file.disabled = consent.disabled = send.disabled = false;
    }
  });
})();
