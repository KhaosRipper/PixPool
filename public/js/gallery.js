(function () {
  const csrfToken = document.querySelector('meta[name="csrf-token"]')?.content;
  const eventId = window.EVENT_ID;
  const selected = new Set();

  const grid = document.getElementById('gallery-grid');
  const downloadBtn = document.getElementById('download-selected');
  const clearBtn = document.getElementById('clear-selection');
  const countEl = document.getElementById('selected-count');
  const lightbox = document.getElementById('lightbox');
  const lightboxContent = document.getElementById('lightbox-content');
  const lightboxClose = document.getElementById('lightbox-close');
  const lightboxPrev = document.getElementById('lightbox-prev');
  const lightboxNext = document.getElementById('lightbox-next');
  const lightboxDownload = document.getElementById('lightbox-download');

  const tiles = grid ? Array.from(grid.querySelectorAll('.photo-tile')) : [];
  let currentIndex = -1;
  let lastFocus = null;

  function updateSelectionUI() {
    countEl.textContent = selected.size;
    downloadBtn.disabled = selected.size === 0;
  }

  function showError(message) {
    let box = document.getElementById('gallery-error');
    if (!box) {
      box = document.createElement('div');
      box.id = 'gallery-error';
      box.className = 'alert alert-error mt-2';
      box.setAttribute('role', 'alert');
      grid.parentNode.insertBefore(box, grid);
    }
    box.textContent = message;
    clearTimeout(showError.timer);
    showError.timer = setTimeout(() => box.remove(), 6000);
  }

  function openLightbox(index) {
    if (index < 0 || index >= tiles.length) return;
    currentIndex = index;
    const tile = tiles[index];
    const { id, type } = tile.dataset;
    lightboxContent.innerHTML = '';
    let el;
    if (type === 'video') {
      el = document.createElement('video');
      el.controls = true;
      el.autoplay = true;
      el.playsInline = true;
    } else {
      el = document.createElement('img');
      el.alt = '';
    }
    el.src = `/e/${eventId}/media/${id}/original`;
    lightboxContent.appendChild(el);
    lightboxDownload.href = `/e/${eventId}/photos/${id}/download`;
    lightboxPrev.hidden = index === 0;
    lightboxNext.hidden = index === tiles.length - 1;
    if (!lightbox.classList.contains('open')) {
      lastFocus = document.activeElement;
      lightbox.classList.add('open');
      document.body.style.overflow = 'hidden';
      lightboxClose.focus();
    }
  }

  function closeLightbox() {
    lightbox.classList.remove('open');
    lightboxContent.innerHTML = '';
    document.body.style.overflow = '';
    currentIndex = -1;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  if (grid) {
    grid.querySelectorAll('img').forEach((img) => {
      const done = () => img.closest('.photo-tile')?.classList.remove('skeleton');
      img.addEventListener('load', done);
      img.addEventListener('error', done);
      if (img.complete) done();
    });
    grid.querySelectorAll('video').forEach((v) => {
      v.addEventListener('loadedmetadata', () =>
        v.closest('.photo-tile')?.classList.remove('skeleton')
      );
    });

    grid.querySelectorAll('.select-check').forEach((cb) => {
      cb.addEventListener('change', () => {
        if (cb.checked) selected.add(cb.dataset.id);
        else selected.delete(cb.dataset.id);
        updateSelectionUI();
      });
      cb.addEventListener('click', (e) => e.stopPropagation());
      cb.addEventListener('keydown', (e) => e.stopPropagation());
    });

    grid.querySelectorAll('.like-btn').forEach((btn) => {
      btn.addEventListener('keydown', (e) => e.stopPropagation());
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        btn.disabled = true;
        try {
          const res = await fetch(`/e/${eventId}/photos/${btn.dataset.id}/like`, {
            method: 'POST',
            headers: { 'X-CSRF-Token': csrfToken },
          });
          if (!res.ok) throw new Error();
          const data = await res.json();
          btn.querySelector('.like-count').textContent = data.likes;
          btn.classList.toggle('liked', !!data.liked);
          btn.setAttribute('aria-pressed', data.liked ? 'true' : 'false');
        } catch (err) {
          showError('Das Like konnte nicht gespeichert werden. Bitte erneut versuchen.');
        } finally {
          btn.disabled = false;
        }
      });
    });

    tiles.forEach((tile, i) => {
      tile.addEventListener('click', () => openLightbox(i));
      tile.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openLightbox(i);
        }
      });
    });
  }

  lightboxClose?.addEventListener('click', closeLightbox);
  lightboxPrev?.addEventListener('click', () => openLightbox(currentIndex - 1));
  lightboxNext?.addEventListener('click', () => openLightbox(currentIndex + 1));
  lightbox?.addEventListener('click', (e) => {
    if (e.target === lightbox) closeLightbox();
  });
  document.addEventListener('keydown', (e) => {
    if (!lightbox?.classList.contains('open')) return;
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowLeft') openLightbox(currentIndex - 1);
    else if (e.key === 'ArrowRight') openLightbox(currentIndex + 1);
  });

  // Wischen auf dem Handy
  let touchX = null;
  lightbox?.addEventListener(
    'touchstart',
    (e) => {
      touchX = e.touches[0].clientX;
    },
    { passive: true }
  );
  lightbox?.addEventListener('touchend', (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (Math.abs(dx) > 60) openLightbox(currentIndex + (dx < 0 ? 1 : -1));
  });

  clearBtn?.addEventListener('click', () => {
    selected.clear();
    grid?.querySelectorAll('.select-check').forEach((cb) => {
      cb.checked = false;
    });
    updateSelectionUI();
  });

  // ZIP per normalem Formular-Post: der Browser streamt die Datei direkt auf die
  // Platte (kein Zwischenspeichern im Arbeitsspeicher wie bei fetch + blob).
  downloadBtn?.addEventListener('click', () => {
    if (!selected.size) return;
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = `/e/${eventId}/download-zip`;
    form.style.display = 'none';
    const add = (name, value) => {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = value;
      form.appendChild(input);
    };
    add('_csrf', csrfToken);
    selected.forEach((id) => add('photoIds', id));
    document.body.appendChild(form);
    form.submit();
    form.remove();
  });
})();
