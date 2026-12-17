(function () {
  const STORAGE_KEY = 'pixpool-theme';
  const root = document.documentElement;
  const btn = document.getElementById('theme-toggle');
  const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  const SUN_SVG =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>';
  const MOON_SVG =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

  function currentTheme() {
    if (root.dataset.theme === 'dark' || root.dataset.theme === 'light') return root.dataset.theme;
    return media && media.matches ? 'dark' : 'light';
  }

  function syncUi(theme) {
    if (btn) {
      const isDark = theme === 'dark';
      btn.innerHTML = isDark ? SUN_SVG : MOON_SVG;
      btn.setAttribute('aria-pressed', String(isDark));
      const label = isDark ? 'Zu hellem Design wechseln' : 'Zu dunklem Design wechseln';
      btn.setAttribute('aria-label', label);
      btn.title = label;
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const bg = document.body
        ? getComputedStyle(document.body).getPropertyValue('--color-bg').trim()
        : '';
      meta.content = bg || (theme === 'dark' ? '#121216' : '#96691a');
    }
  }

  function applyTheme(theme, persist) {
    root.dataset.theme = theme;
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, theme);
      } catch (e) {}
    }
    syncUi(theme);
  }

  syncUi(currentTheme());

  if (btn) {
    btn.addEventListener('click', () => {
      applyTheme(currentTheme() === 'dark' ? 'light' : 'dark', true);
    });
  }

  if (media && media.addEventListener) {
    media.addEventListener('change', (e) => {
      let saved = null;
      try {
        saved = localStorage.getItem(STORAGE_KEY);
      } catch (err) {}
      if (saved !== 'dark' && saved !== 'light') {
        applyTheme(e.matches ? 'dark' : 'light', false);
      }
    });
  }
})();
