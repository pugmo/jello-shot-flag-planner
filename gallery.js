// Only the public list and its matching image routes belong in the planner.
(() => {
  const gallery = document.getElementById('gallery');
  if (!gallery || location.protocol === 'file:') return;

  gallery.innerHTML = `
    <div class="gallery-heading">
      <h2 id="galleryTitle">Community gallery</h2>
      <a href="#shareTray">Share your tray <span aria-hidden="true">↑</span></a>
    </div>
    <div class="gallery-grid"></div>
    <p class="hint" role="status"></p>
    <button type="button" class="btn gallery-more" hidden>Show more trays</button>
    <dialog class="gallery-view" aria-labelledby="trayTitle">
      <div class="gallery-bar">
        <h3 id="trayTitle" aria-live="polite"></h3>
        <button type="button" class="icon-btn" aria-label="Previous photo">←</button>
        <button type="button" class="icon-btn" aria-label="Next photo">→</button>
        <button type="button" class="icon-btn" aria-label="Close photo" autofocus>×</button>
      </div>
      <div class="gallery-frame">
        <span role="status"></span>
        <img alt="Finished jello shot tray" hidden />
      </div>
    </dialog>`;

  const grid = gallery.querySelector('.gallery-grid');
  const share = gallery.querySelector('a');
  const more = gallery.querySelector('.gallery-more');
  const status = gallery.querySelector('p');
  const dialog = gallery.querySelector('dialog');
  const [previous, next, close] = dialog.querySelectorAll('button');
  const photo = dialog.querySelector('img');
  const notice = dialog.querySelector('[role=status]');
  const title = dialog.querySelector('h3');
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
  const ids = new Set();
  const options = { cache: 'no-store', redirect: 'error' };
  let cursor = null;
  let current;
  let loading;

  share.addEventListener('click', () => {
    const form = document.getElementById('shareTray');
    form.open = true;
    form.querySelector('summary').focus({ preventScroll: true });
  });

  function update() {
    const tiles = [...grid.children];
    gallery.hidden = !tiles.length && !cursor;
    gallery.classList.toggle('gallery-single', tiles.length === 1 && !cursor);
    tiles.forEach((button, i) => button.setAttribute('aria-label', 'View tray photo ' + (i + 1)));
    more.hidden = !cursor;
    if (!current?.isConnected) return;
    previous.hidden = next.hidden = tiles.length < 2;
    title.textContent = 'Tray ' + (tiles.indexOf(current) + 1) + ' of ' + tiles.length;
  }

  function remove(button) {
    const focused = button === current || button === document.activeElement;
    if (button === current) dialog.close();
    const neighbor = button.nextElementSibling || button.previousElementSibling;
    button.remove();
    update();
    if (focused) {
      status.textContent = 'This tray is no longer available.';
      (neighbor || (cursor ? more : document.querySelector('#shareTray summary'))).focus();
    }
  }

  function resetPhoto() {
    loading?.abort();
    if (photo.src) URL.revokeObjectURL(photo.src);
    photo.removeAttribute('src');
    photo.hidden = true;
    current = null;
  }

  async function show(button) {
    resetPhoto();
    current = button;
    update();
    status.textContent = '';
    notice.textContent = 'Loading photo…';
    if (!dialog.open) dialog.showModal();

    // Recheck approval even when a thumbnail is already in browser memory.
    const request = loading = new AbortController();
    try {
      const response = await fetch(button.querySelector('img').src, { ...options, signal: request.signal });
      if (request.signal.aborted) return;
      if (response.status === 404 || response.status === 410) return remove(button);
      if (!response.ok || response.headers.get('Content-Type')?.split(';')[0] !== 'image/jpeg') throw new Error();
      const blob = await response.blob();
      if (request.signal.aborted) return;
      photo.src = URL.createObjectURL(blob);
      await photo.decode();
      if (request.signal.aborted) return;
      photo.hidden = false;
      notice.textContent = '';
    } catch {
      if (!request.signal.aborted) notice.textContent = 'Couldn’t load this photo. Try again later.';
    }
  }

  previous.onclick = () => show(current.previousElementSibling || grid.lastElementChild);
  next.onclick = () => show(current.nextElementSibling || grid.firstElementChild);
  close.onclick = () => dialog.close();
  dialog.addEventListener('close', () => { if (!dialog.open) resetPhoto(); });
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || next.hidden) return;
    if (event.key === 'ArrowLeft') previous.click();
    if (event.key === 'ArrowRight') next.click();
  });

  async function loadPage() {
    if (more.disabled) return;
    more.disabled = true;
    more.textContent = 'Loading…';
    status.textContent = '';
    try {
      const response = await fetch('/api/gallery' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), options);
      if (!response.ok) throw new Error();
      const page = await response.json();
      if (!Array.isArray(page?.items)) throw new Error();
      const firstNew = grid.childElementCount;
      for (const item of page.items) {
        if (typeof item?.id !== 'string' || !uuid.test(item.id) || ids.has(item.id) ||
            typeof item.approved !== 'string' || !item.approved || item.url !== '/api/gallery/' + item.id) continue;
        ids.add(item.id);
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('aria-haspopup', 'dialog');
        const image = new Image();
        image.alt = '';
        image.loading = 'lazy';
        image.decoding = 'async';
        image.onerror = () => remove(button);
        button.onclick = () => show(button);
        button.append(image);
        grid.append(button);
        image.src = item.url;
      }
      const initial = !cursor;
      cursor = typeof page.next === 'string' && page.next !== cursor ? page.next : null;
      update();
      if (initial && location.hash === '#gallery' && !gallery.hidden) gallery.scrollIntoView();
      if (!initial) grid.children[firstNew]?.focus();
    } catch {
      if (!gallery.hidden) status.textContent = 'Couldn’t load more trays. Please try again.';
    } finally {
      more.disabled = false;
      more.textContent = 'Show more trays';
    }
  }

  more.addEventListener('click', loadPage);
  window.addEventListener('pagehide', () => dialog.close());
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    grid.replaceChildren();
    ids.clear();
    cursor = null;
    update();
    loadPage();
  });
  loadPage();
})();
