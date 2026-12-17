(function () {
  const sheet = document.getElementById('print-sheet');
  const formatSelect = document.getElementById('print-format');
  const subtitleInput = document.getElementById('print-subtitle');
  const showPass = document.getElementById('print-show-pass');
  const showUrl = document.getElementById('print-show-url');
  const showGuides = document.getElementById('print-show-guides');
  const darkCards = document.getElementById('print-dark-cards');
  const printBtn = document.getElementById('print-now');

  if (!sheet || !formatSelect) return;

  const eventName = sheet.dataset.eventName || 'PixPool Event';
  const guestUrl = sheet.dataset.guestUrl || '';
  const password = sheet.dataset.password || '';
  const qrSrc = sheet.dataset.qr || '';

  const FORMAT_COUNTS = {
    a4: 1,
    a5: 2,
    'table-tent': 2,
    a6: 4,
    business: 8,
  };

  function displayUrlText() {
    try {
      const parsed = new URL(guestUrl);
      return showPass.checked ? `${parsed.origin}${parsed.pathname}` : guestUrl;
    } catch (e) {
      return guestUrl;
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
    img.src = qrSrc;
    img.alt = `QR-Code für ${eventName}`;
    wrap.appendChild(img);
    return wrap;
  }

  function buildMeta() {
    const meta = el('div', 'print-meta');
    if (showPass.checked && password) {
      const pLine = el('div');
      pLine.appendChild(document.createTextNode('Passwort: '));
      pLine.appendChild(el('strong', '', password));
      meta.appendChild(pLine);
    }
    if (showUrl.checked && guestUrl) {
      meta.appendChild(el('div', '', displayUrlText()));
    }
    return meta;
  }

  function buildTextNodes() {
    const nodes = [
      el('div', 'print-badge', 'PixPool · Foto-Upload'),
      el('h2', 'print-title', eventName),
    ];
    const sub = subtitleInput.value.trim();
    if (sub) nodes.push(el('p', 'print-subtitle', sub));
    return nodes;
  }

  function buildStandardCard(horizontal) {
    const card = el('article', 'print-card');
    if (horizontal) {
      const col = el('div', 'print-text-col');
      buildTextNodes().forEach((n) => col.appendChild(n));
      const meta = buildMeta();
      if (meta.childNodes.length) col.appendChild(meta);
      card.appendChild(col);
      card.appendChild(buildQrBox());
      return card;
    }
    buildTextNodes().forEach((n) => card.appendChild(n));
    card.appendChild(buildQrBox());
    const meta = buildMeta();
    if (meta.childNodes.length) card.appendChild(meta);
    return card;
  }

  function buildTentHalf(cls) {
    const half = el('div', `tent-half ${cls}`);
    buildTextNodes().forEach((n) => half.appendChild(n));
    half.appendChild(buildQrBox());
    const meta = buildMeta();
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

  function render() {
    const fmt = formatSelect.value;
    sheet.className = `print-sheet format-${fmt}`;
    if (showGuides.checked) sheet.classList.add('show-guides');
    if (darkCards.checked) sheet.classList.add('print-dark');

    sheet.innerHTML = '';
    const count = FORMAT_COUNTS[fmt] || 1;
    const horizontal = fmt === 'a5' || fmt === 'business';
    for (let i = 0; i < count; i += 1) {
      sheet.appendChild(fmt === 'table-tent' ? buildTentCard() : buildStandardCard(horizontal));
    }
  }

  [formatSelect, showPass, showUrl, showGuides, darkCards].forEach((ctrl) => {
    ctrl?.addEventListener('change', render);
  });
  subtitleInput?.addEventListener('input', render);
  printBtn?.addEventListener('click', () => window.print());

  render();
})();
