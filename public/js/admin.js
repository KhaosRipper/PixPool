(function () {
  // Bestätigungsdialog für gefährliche Aktionen (data-confirm an Formular/Knopf)
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-confirm]');
    if (el && el.tagName === 'BUTTON' && !confirm(el.dataset.confirm)) e.preventDefault();
  });
  document.addEventListener('submit', (e) => {
    const f = e.target;
    if (f.dataset && f.dataset.confirm && !confirm(f.dataset.confirm)) e.preventDefault();
  });

  // Link kopieren
  const copyBtn = document.getElementById('copy-link');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const original = copyBtn.textContent;
      try {
        await navigator.clipboard.writeText(copyBtn.dataset.url);
        copyBtn.textContent = 'Kopiert ✓';
      } catch (err) {
        const range = document.createRange();
        range.selectNodeContents(document.getElementById('guest-url'));
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        copyBtn.textContent = 'Markiert – Strg+C';
      }
      setTimeout(() => { copyBtn.textContent = original; }, 2000);
    });
  }

  const form = document.getElementById('bulk-form');
  if (!form) return;
  const selCount = document.getElementById('sel-count');
  const boxes = () => Array.from(form.querySelectorAll('.photo-checkbox'));
  const isVisible = (cb) => !cb.closest('.photo-tile').hidden;

  function updateCount() {
    selCount.textContent = form.querySelectorAll('.photo-checkbox:checked').length;
  }

  boxes().forEach((cb) => cb.addEventListener('change', updateCount));

  form.querySelectorAll('.select-all-guest').forEach((master) => {
    master.addEventListener('change', () => {
      master.closest('.guest-group').querySelectorAll('.photo-checkbox').forEach((cb) => {
        if (isVisible(cb)) cb.checked = master.checked;
      });
      updateCount();
    });
  });

  // Status-Filter (nur Anzeige; Auswahl nicht sichtbarer Fotos wird aufgehoben)
  const chips = form.querySelectorAll('.chip');
  chips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const filter = chip.dataset.filter;
      chips.forEach((c) => c.classList.toggle('active', c === chip));
      form.querySelectorAll('.photo-tile').forEach((tile) => {
        const show = filter === 'all' || tile.dataset.status === filter;
        tile.hidden = !show;
        if (!show) tile.querySelector('.photo-checkbox').checked = false;
      });
      form.querySelectorAll('.guest-group').forEach((g) => {
        g.hidden = !g.querySelector('.photo-tile:not([hidden])');
      });
      updateCount();
    });
  });

  document.getElementById('select-visible')?.addEventListener('click', () => {
    const visible = boxes().filter(isVisible);
    const allOn = visible.length > 0 && visible.every((cb) => cb.checked);
    visible.forEach((cb) => { cb.checked = !allOn; });
    updateCount();
  });

  form.addEventListener('submit', (e) => {
    if (form.querySelectorAll('.photo-checkbox:checked').length === 0) {
      e.preventDefault();
      alert('Bitte zuerst mindestens ein Foto auswählen.');
    }
  });
})();
