(function () {
  const sheetsContainer = document.getElementById('print-sheets');
  const targetSelect = document.getElementById('print-target');
  const formatSelect = document.getElementById('print-format');
  const subtitleField = document.getElementById('print-subtitle-field');
  const subtitleInput = document.getElementById('print-subtitle');
  const challengeControls = document.getElementById('print-challenge-controls');
  const occasionSelect = document.getElementById('print-occasion');
  const challengeCountSelect = document.getElementById('print-challenge-count');
  const shuffleBtn = document.getElementById('print-shuffle');
  const showPass = document.getElementById('print-show-pass');
  const showUrl = document.getElementById('print-show-url');
  const showGuides = document.getElementById('print-show-guides');
  const darkCards = document.getElementById('print-dark-cards');
  const printBtn = document.getElementById('print-now');

  if (!sheetsContainer || !formatSelect) return;

  const eventName = sheetsContainer.dataset.eventName || 'PixPool Event';
  const galleryUrl = sheetsContainer.dataset.guestUrl || '';
  const password = sheetsContainer.dataset.password || '';
  const galleryQrSrc = sheetsContainer.dataset.qr || '';
  const gbUrl = sheetsContainer.dataset.guestbookUrl || galleryUrl;
  const gbQrSrc = sheetsContainer.dataset.guestbookQr || galleryQrSrc;
  const eventTemplate = sheetsContainer.dataset.template || '';
  const challengeSets = window.PIXPOOL_CHALLENGES || {};

  const DEFAULT_SUBTITLE_GALLERY = 'Scanne den QR-Code und teile deine Fotos & Videos mit uns!';
  const DEFAULT_SUBTITLE_GUESTBOOK =
    'Scanne den QR-Code und hinterlasse eine persönliche Sprach- oder Videobotschaft!';
  let subtitleEditedByUser = false;

  const urlTargetParam = new URLSearchParams(window.location.search).get('target');
  if (targetSelect && urlTargetParam === 'guestbook') {
    targetSelect.value = 'guestbook';
  }
  if (subtitleInput && targetSelect?.value === 'guestbook') {
    subtitleInput.value = DEFAULT_SUBTITLE_GUESTBOOK;
  }

  function isGuestbookTarget() {
    return targetSelect?.value === 'guestbook';
  }

  function activeUrl() {
    return isGuestbookTarget() ? gbUrl : galleryUrl;
  }

  function activeQrSrc() {
    return isGuestbookTarget() ? gbQrSrc : galleryQrSrc;
  }

  const FORMAT_COUNTS = {
    a4: 1,
    a5: 2,
    'table-tent': 2,
    a6: 4,
    business: 8,
  };

  const DEFAULT_OCCASION_BY_TEMPLATE = {
    'elegant-wedding': 'hochzeit',
    'botanical-garden': 'hochzeit',
    'rustic-fest': 'hochzeit',
    'bordeaux-gold': 'hochzeit',
    'boho-sunset': 'hochzeit',
    'corporate-event': 'firmenevent',
    'midnight-gala': 'firmenevent',
    'modern-minimal': 'firmenevent',
    'fun-birthday': 'geburtstag',
    'colorful-party': 'geburtstag',
    'neon-night': 'geburtstag',
    'retro-polaroid': 'geburtstag',
  };

  if (occasionSelect && DEFAULT_OCCASION_BY_TEMPLATE[eventTemplate]) {
    occasionSelect.value = DEFAULT_OCCASION_BY_TEMPLATE[eventTemplate];
  }

  const orderCache = {};

  function getOrder(occasion, length) {
    if (!orderCache[occasion] || orderCache[occasion].length !== length) {
      orderCache[occasion] = Array.from({ length }, (_, idx) => idx);
    }
    return orderCache[occasion];
  }

  function shuffleOrder(occasion) {
    const items = challengeSets[occasion]?.items || [];
    const order = getOrder(occasion, items.length).slice();
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }
    orderCache[occasion] = order;
  }

  function displayUrlText() {
    const raw = activeUrl();
    try {
      const parsed = new URL(raw);
      return showPass.checked ? `${parsed.origin}${parsed.pathname}` : raw;
    } catch (_e) {
      return raw;
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function buildQrBox() {
    const wrap = el('div', 'print-qr-wrap');
    const img = document.createElement('img');
    img.src = activeQrSrc();
    img.alt = isGuestbookTarget()
      ? `Gästebuch-QR-Code für ${eventName}`
      : `QR-Code für ${eventName}`;
    wrap.appendChild(img);
    return wrap;
  }

  function buildMeta(includeEventName) {
    const meta = el('div', 'print-meta');
    if (includeEventName) {
      meta.appendChild(el('div', '', eventName));
    }
    if (showPass.checked && password) {
      const pLine = el('div');
      pLine.appendChild(document.createTextNode('Passwort: '));
      pLine.appendChild(el('strong', '', password));
      meta.appendChild(pLine);
    }
    if (showUrl.checked && activeUrl()) {
      meta.appendChild(el('div', '', displayUrlText()));
    }
    return meta;
  }

  function buildTextNodes() {
    const badgeLabel = isGuestbookTarget()
      ? 'PixPool · Audio- & Videogästebuch'
      : 'PixPool · Foto-Upload';
    const nodes = [el('div', 'print-badge', badgeLabel), el('h2', 'print-title', eventName)];
    const sub = subtitleInput ? subtitleInput.value.trim() : '';
    if (sub) nodes.push(el('p', 'print-subtitle', sub));
    return nodes;
  }

  function buildStandardCard(horizontal) {
    const card = el('article', 'print-card');
    if (horizontal) {
      const col = el('div', 'print-text-col');
      buildTextNodes().forEach((n) => col.appendChild(n));
      const meta = buildMeta(false);
      if (meta.childNodes.length) col.appendChild(meta);
      card.appendChild(col);
      card.appendChild(buildQrBox());
      return card;
    }
    buildTextNodes().forEach((n) => card.appendChild(n));
    card.appendChild(buildQrBox());
    const meta = buildMeta(false);
    if (meta.childNodes.length) card.appendChild(meta);
    return card;
  }

  function buildChallengeCard(badge, challengeText, number) {
    const card = el('article', 'print-card');
    const col = el('div', 'print-text-col');
    col.appendChild(el('div', 'print-badge', `${badge} · #${number}`));
    col.appendChild(el('p', 'print-challenge-text', challengeText));
    const meta = buildMeta(true);
    if (meta.childNodes.length) col.appendChild(meta);
    card.appendChild(col);
    card.appendChild(buildQrBox());
    return card;
  }

  function buildTentHalf(cls) {
    const half = el('div', `tent-half ${cls}`);
    buildTextNodes().forEach((n) => half.appendChild(n));
    half.appendChild(buildQrBox());
    const meta = buildMeta(false);
    if (meta.childNodes.length) half.appendChild(meta);
    return half;
  }

  function buildTentCard() {
    const card = el('article', 'print-card');
    card.appendChild(buildTentHalf('tent-back'));
    card.appendChild(el('div', 'tent-fold'));
    card.appendChild(buildTentHalf('tent-front'));
    return card;
  }

  function createSheetElement(extraClasses) {
    const sheet = el('div', `print-sheet ${extraClasses}`);
    if (showGuides.checked) sheet.classList.add('show-guides');
    if (darkCards.checked) sheet.classList.add('print-dark');
    return sheet;
  }

  function renderChallenges() {
    const occasion = occasionSelect?.value || 'allgemein';
    const set = challengeSets[occasion] ||
      challengeSets.allgemein || { badge: 'Foto-Challenge', items: [] };
    const requested = Number.parseInt(challengeCountSelect?.value || '32', 10) || 32;
    const total = Math.min(requested, set.items.length);
    const order = getOrder(occasion, set.items.length);

    for (let start = 0; start < total; start += 8) {
      const sheet = createSheetElement('format-business format-challenges');
      const end = Math.min(start + 8, total);
      for (let i = start; i < end; i += 1) {
        const text = set.items[order[i]];
        sheet.appendChild(buildChallengeCard(set.badge, text, i + 1));
      }
      sheetsContainer.appendChild(sheet);
    }
  }

  function render() {
    const fmt = formatSelect.value;
    const isChallenges = fmt === 'challenges';
    if (challengeControls) challengeControls.hidden = !isChallenges;
    if (subtitleField) subtitleField.hidden = isChallenges;

    sheetsContainer.innerHTML = '';
    if (isChallenges) {
      renderChallenges();
      return;
    }

    const sheet = createSheetElement(`format-${fmt}`);
    const count = FORMAT_COUNTS[fmt] || 1;
    const horizontal = fmt === 'a5' || fmt === 'business';
    for (let i = 0; i < count; i += 1) {
      sheet.appendChild(fmt === 'table-tent' ? buildTentCard() : buildStandardCard(horizontal));
    }
    sheetsContainer.appendChild(sheet);
  }

  targetSelect?.addEventListener('change', () => {
    if (subtitleInput && !subtitleEditedByUser) {
      subtitleInput.value = isGuestbookTarget()
        ? DEFAULT_SUBTITLE_GUESTBOOK
        : DEFAULT_SUBTITLE_GALLERY;
    }
    render();
  });

  [
    formatSelect,
    occasionSelect,
    challengeCountSelect,
    showPass,
    showUrl,
    showGuides,
    darkCards,
  ].forEach((ctrl) => {
    ctrl?.addEventListener('change', render);
  });
  subtitleInput?.addEventListener('input', () => {
    subtitleEditedByUser = true;
    render();
  });
  shuffleBtn?.addEventListener('click', () => {
    const occasion = occasionSelect?.value || 'allgemein';
    shuffleOrder(occasion);
    render();
  });
  printBtn?.addEventListener('click', () => window.print());

  render();
})();
