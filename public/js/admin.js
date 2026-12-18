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

  // Link kopieren (wiederverwendbar für Gast-Link & NFC-Modal)
  function attachCopyHandler(btn) {
    if (!btn) return;
    btn.addEventListener('click', async () => {
      const original = btn.textContent;
      try {
        await navigator.clipboard.writeText(btn.dataset.url);
        btn.textContent = 'Kopiert ✓';
      } catch (err) {
        const guestUrlEl = document.getElementById('guest-url');
        if (guestUrlEl) {
          const range = document.createRange();
          range.selectNodeContents(guestUrlEl);
          const sel = getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
        }
        btn.textContent = 'Markiert – Strg+C';
      }
      setTimeout(() => {
        btn.textContent = original;
      }, 2000);
    });
  }
  attachCopyHandler(document.getElementById('copy-link'));
  attachCopyHandler(document.getElementById('copy-guestbook-link'));
  attachCopyHandler(document.getElementById('nfc-copy-url'));

  // NFC-Tag Modal & Web NFC
  const nfcModal = document.getElementById('nfc-modal');
  const openNfcBtn = document.getElementById('open-nfc-modal');
  if (nfcModal && openNfcBtn) {
    const closeBtn = document.getElementById('nfc-close-btn');
    const writeBtn = document.getElementById('nfc-write-btn');
    const cancelBtn = document.getElementById('nfc-cancel-btn');
    const statusBox = document.getElementById('nfc-status');
    let writeController = null;

    function setStatus(kind, msg) {
      statusBox.className = `alert alert-${kind} mb-0`;
      statusBox.textContent = msg;
      statusBox.hidden = false;
    }

    function abortWrite() {
      if (writeController) {
        writeController.abort();
        writeController = null;
      }
    }

    function closeModal() {
      abortWrite();
      nfcModal.classList.remove('open');
    }

    openNfcBtn.addEventListener('click', () => {
      const webNfcSupported = 'NDEFReader' in window && window.isSecureContext;
      writeBtn.hidden = !webNfcSupported;
      cancelBtn.hidden = true;
      if (!webNfcSupported) {
        setStatus(
          'info',
          'Direktes Beschreiben im Browser erfordert Chrome/Edge auf Android über HTTPS. Nutze unten den .ndef-Download oder eine App wie NFC Tools.'
        );
      } else {
        statusBox.hidden = true;
      }
      nfcModal.classList.add('open');
    });

    closeBtn?.addEventListener('click', closeModal);
    cancelBtn?.addEventListener('click', abortWrite);
    nfcModal.addEventListener('click', (e) => {
      if (e.target === nfcModal) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && nfcModal.classList.contains('open')) closeModal();
    });

    writeBtn.addEventListener('click', async () => {
      if (writeController) return;
      writeController = new AbortController();
      writeBtn.disabled = true;
      cancelBtn.hidden = false;
      setStatus('info', 'Bitte NFC-Tag jetzt an die Rückseite des Smartphones halten …');

      try {
        const ndef = new window.NDEFReader();
        await ndef.write(
          { records: [{ recordType: 'url', data: writeBtn.dataset.url }] },
          { signal: writeController.signal }
        );
        setStatus('success', 'NFC-Tag erfolgreich beschrieben ✓');
      } catch (err) {
        if (err.name === 'AbortError') {
          setStatus('info', 'Schreibvorgang abgebrochen.');
        } else if (err.name === 'NotAllowedError') {
          setStatus('error', 'NFC-Berechtigung wurde verweigert oder NFC ist deaktiviert.');
        } else if (err.name === 'NotSupportedError') {
          setStatus('error', 'Dieser NFC-Tag wird nicht unterstützt oder ist schreibgeschützt.');
        } else if (err.name === 'NetworkError') {
          setStatus('error', 'Verbindung zum NFC-Tag unterbrochen. Bitte erneut ruhig auflegen.');
        } else {
          setStatus('error', `NFC-Fehler: ${err.message || 'Unbekannter Fehler.'}`);
        }
      } finally {
        writeController = null;
        writeBtn.disabled = false;
        cancelBtn.hidden = true;
      }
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
      master
        .closest('.guest-group')
        .querySelectorAll('.photo-checkbox')
        .forEach((cb) => {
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
    visible.forEach((cb) => {
      cb.checked = !allOn;
    });
    updateCount();
  });

  form.addEventListener('submit', (e) => {
    if (form.querySelectorAll('.photo-checkbox:checked').length === 0) {
      e.preventDefault();
      alert('Bitte zuerst mindestens ein Foto auswählen.');
    }
  });
})();
