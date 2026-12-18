(function () {
  const app = document.getElementById('gb-app');
  if (!app) return;

  const eventId = app.dataset.eventId || '';
  const csrfToken = app.dataset.csrf || '';
  const maxMb = Number.parseInt(app.dataset.maxMb || '100', 10) || 100;
  const promptsEnabled = app.dataset.promptsEnabled === 'true';
  let prompts = [];
  try {
    prompts = JSON.parse(app.dataset.prompts || '[]');
  } catch (_e) {
    prompts = [];
  }

  const nameInput = document.getElementById('gb-guest-name');
  const modeAudioBtn = document.getElementById('gb-mode-audio');
  const modeVideoBtn = document.getElementById('gb-mode-video');
  const promptToggle = document.getElementById('gb-use-prompt');
  const promptTextEl = document.getElementById('gb-prompt-text');
  const nextPromptBtn = document.getElementById('gb-next-prompt');
  const liveVideo = document.getElementById('gb-live-video');
  const recDot = document.getElementById('gb-rec-dot');
  const timerEl = document.getElementById('gb-timer');
  const previewAudio = document.getElementById('gb-preview-audio');
  const previewVideo = document.getElementById('gb-preview-video');
  const statusBox = document.getElementById('gb-status');
  const recordBtn = document.getElementById('gb-record-btn');
  const stopBtn = document.getElementById('gb-stop-btn');
  const sendBtn = document.getElementById('gb-send-btn');
  const retakeBtn = document.getElementById('gb-retake-btn');
  const fileInput = document.getElementById('gb-file-input');
  const sentList = document.getElementById('gb-sent-list');

  if (!recordBtn || !stopBtn || !sendBtn || !retakeBtn) return;

  const MAX_SECONDS = 180;
  let mediaType = 'audio';
  let currentPromptIndex = prompts.length > 0 ? Math.floor(Math.random() * prompts.length) : -1;
  let stream = null;
  let recorder = null;
  let chunks = [];
  let recordedBlob = null;
  let recordedExt = '.webm';
  let recordedDuration = 0;
  let previewObjectUrl = null;
  const sentObjectUrls = [];
  let timerHandle = null;
  let startedAt = 0;

  function formatDuration(sec) {
    const clamped = Math.max(0, Math.floor(sec));
    const m = String(Math.floor(clamped / 60)).padStart(2, '0');
    const s = String(clamped % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  function updateTimerDisplay(sec) {
    if (timerEl) {
      timerEl.textContent = `${formatDuration(sec)} / ${formatDuration(MAX_SECONDS)}`;
    }
  }

  function setStatus(kind, message) {
    if (!statusBox) return;
    if (!message) {
      statusBox.hidden = true;
      return;
    }
    statusBox.className = `alert alert-${kind} mb-0`;
    statusBox.textContent = message;
    statusBox.hidden = false;
  }

  function stopStream() {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    if (liveVideo) {
      liveVideo.srcObject = null;
      liveVideo.hidden = true;
    }
  }

  function clearPreview() {
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }
    if (previewAudio) {
      previewAudio.src = '';
      previewAudio.hidden = true;
    }
    if (previewVideo) {
      previewVideo.src = '';
      previewVideo.hidden = true;
    }
    recordedBlob = null;
    recordedDuration = 0;
  }

  function renderPrompt() {
    if (!promptTextEl) return;
    if (!promptsEnabled || !prompts.length) {
      promptTextEl.textContent = '';
      return;
    }
    const useIt = !promptToggle || promptToggle.checked;
    promptTextEl.textContent = useIt
      ? prompts[currentPromptIndex] || prompts[0]
      : 'Freie Botschaft – sag einfach, was dir am Herzen liegt.';
    if (nextPromptBtn) nextPromptBtn.disabled = !useIt;
  }

  function setMode(nextMode) {
    if (recorder && recorder.state === 'recording') return;
    clearPreview();
    mediaType = nextMode;
    if (modeAudioBtn && modeVideoBtn) {
      modeAudioBtn.className = nextMode === 'audio' ? 'btn btn-primary' : 'btn btn-secondary';
      modeVideoBtn.className = nextMode === 'video' ? 'btn btn-primary' : 'btn btn-secondary';
    }
    recordBtn.hidden = false;
    stopBtn.hidden = true;
    sendBtn.hidden = true;
    retakeBtn.hidden = true;
    updateTimerDisplay(0);
    setStatus('', '');
  }

  function pickRecorderMime(kind) {
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
    const candidates =
      kind === 'video'
        ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
        : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    for (const mime of candidates) {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    }
    return '';
  }

  function extensionForMime(mime) {
    if (!mime) return '.webm';
    if (mime.includes('mp4')) return '.mp4';
    if (mime.includes('ogg')) return '.ogg';
    if (mime.includes('wav')) return '.wav';
    if (mime.includes('mpeg')) return '.mp3';
    return '.webm';
  }

  function showPreview(blob) {
    clearPreview();
    recordedBlob = blob;
    previewObjectUrl = URL.createObjectURL(blob);
    if (mediaType === 'video' && previewVideo) {
      previewVideo.src = previewObjectUrl;
      previewVideo.hidden = false;
    } else if (previewAudio) {
      previewAudio.src = previewObjectUrl;
      previewAudio.hidden = false;
    }
    recordBtn.hidden = true;
    stopBtn.hidden = true;
    sendBtn.hidden = false;
    retakeBtn.hidden = false;
  }

  function stopRecording() {
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
    if (recDot) recDot.hidden = true;
    if (recorder && recorder.state === 'recording') {
      recorder.stop();
    }
  }

  async function startRecording() {
    setStatus('', '');
    clearPreview();
    if (
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setStatus(
        'error',
        'Direkte Aufnahme wird in diesem Browser nicht unterstützt. Bitte nutze unten den Datei-Upload.'
      );
      return;
    }

    try {
      const constraints =
        mediaType === 'video' ? { audio: true, video: { facingMode: 'user' } } : { audio: true };
      stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (mediaType === 'video' && liveVideo) {
        liveVideo.srcObject = stream;
        liveVideo.hidden = false;
      }
      const mimeType = pickRecorderMime(mediaType);
      recordedExt = extensionForMime(mimeType);
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunks = [];
      recorder.addEventListener('dataavailable', (evt) => {
        if (evt.data && evt.data.size > 0) chunks.push(evt.data);
      });
      recorder.addEventListener('stop', () => {
        recordedDuration = (Date.now() - startedAt) / 1000;
        const type =
          recorder.mimeType || mimeType || (mediaType === 'video' ? 'video/webm' : 'audio/webm');
        recordedExt = extensionForMime(type);
        const blob = new Blob(chunks, { type });
        stopStream();
        showPreview(blob);
      });

      startedAt = Date.now();
      updateTimerDisplay(0);
      if (recDot) recDot.hidden = false;
      recordBtn.hidden = true;
      stopBtn.hidden = false;
      sendBtn.hidden = true;
      retakeBtn.hidden = true;

      recorder.start(500);
      timerHandle = setInterval(() => {
        const elapsed = (Date.now() - startedAt) / 1000;
        updateTimerDisplay(elapsed);
        if (elapsed >= MAX_SECONDS) stopRecording();
      }, 250);
    } catch (_err) {
      stopStream();
      setStatus(
        'error',
        'Mikrofon- oder Kamerazugriff wurde blockiert. Bitte erlaube den Zugriff oder lade unten eine Datei hoch.'
      );
    }
  }

  async function sendRecording() {
    const guestName = nameInput ? nameInput.value.trim() : '';
    if (!guestName) {
      setStatus('error', 'Bitte gib zuerst deinen Namen ein.');
      nameInput?.focus();
      return;
    }
    if (!recordedBlob) return;

    if (recordedBlob.size > maxMb * 1024 * 1024) {
      setStatus('error', `Die Datei ist größer als das Limit von ${maxMb} MB.`);
      return;
    }

    sendBtn.disabled = true;
    retakeBtn.disabled = true;
    setStatus('info', 'Botschaft wird gespeichert …');

    const formData = new FormData();
    formData.append('guestName', guestName);
    formData.append('mediaType', mediaType);
    if (recordedDuration > 0) {
      formData.append('durationSeconds', String(Math.round(recordedDuration * 10) / 10));
    }
    let usedPrompt = '';
    if (promptsEnabled && prompts.length > 0 && (!promptToggle || promptToggle.checked)) {
      const promptValue = prompts[currentPromptIndex] || '';
      if (promptValue) {
        usedPrompt = promptValue;
        formData.append('promptText', promptValue);
      }
    }
    const sentBlob = recordedBlob;
    const sentType = mediaType;
    formData.append('recording', sentBlob, `botschaft${recordedExt}`);

    try {
      const res = await fetch(`/e/${eventId}/gaestebuch/upload`, {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrfToken },
        body: formData,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Speichern fehlgeschlagen.');
      }
      appendSentCard(guestName, sentType, sentBlob, usedPrompt);
      clearPreview();
      updateTimerDisplay(0);
      recordBtn.hidden = false;
      sendBtn.hidden = true;
      retakeBtn.hidden = true;
      if (fileInput) fileInput.value = '';
      setStatus('success', 'Vielen Dank! Deine Botschaft wurde im Gästebuch gespeichert.');
    } catch (err) {
      setStatus('error', err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      sendBtn.disabled = false;
      retakeBtn.disabled = false;
    }
  }

  modeAudioBtn?.addEventListener('click', () => setMode('audio'));
  modeVideoBtn?.addEventListener('click', () => setMode('video'));
  promptToggle?.addEventListener('change', renderPrompt);
  nextPromptBtn?.addEventListener('click', () => {
    if (prompts.length <= 1) return;
    currentPromptIndex = (currentPromptIndex + 1) % prompts.length;
    renderPrompt();
  });
  recordBtn.addEventListener('click', startRecording);
  stopBtn.addEventListener('click', stopRecording);
  sendBtn.addEventListener('click', sendRecording);
  retakeBtn.addEventListener('click', () => setMode(mediaType));
  fileInput?.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    if (file.type && file.type.startsWith('video/')) {
      setMode('video');
    } else if (file.type && file.type.startsWith('audio/')) {
      setMode('audio');
    }
    recordedExt = extensionForMime(file.type) || '.webm';
    showPreview(file);
    setStatus('info', 'Datei ausgewählt – prüfe die Vorschau und klicke auf „Botschaft absenden“.');
  });

  function appendSentCard(name, kind, blob, promptValue) {
    if (!sentList) return;
    const item = document.createElement('div');
    item.className = 'card-flat stack';

    const header = document.createElement('div');
    header.className = 'row-between text-sm';
    const title = document.createElement('strong');
    title.textContent = `${name} · ${kind === 'video' ? 'Videobotschaft' : 'Sprachnachricht'}`;
    const badge = document.createElement('span');
    badge.className = 'badge badge-approved';
    badge.textContent = `Gespeichert · ${new Date().toLocaleTimeString('de-DE')}`;
    header.appendChild(title);
    header.appendChild(badge);
    item.appendChild(header);

    if (promptValue) {
      const pEl = document.createElement('div');
      pEl.className = 'text-muted text-sm';
      pEl.textContent = `Aufgabe: ${promptValue}`;
      item.appendChild(pEl);
    }

    const url = URL.createObjectURL(blob);
    sentObjectUrls.push(url);
    const player = document.createElement(kind === 'video' ? 'video' : 'audio');
    player.className = 'gb-media-player';
    player.controls = true;
    if (kind === 'video') player.playsInline = true;
    player.src = url;
    item.appendChild(player);

    sentList.appendChild(item);
    sentList.hidden = false;
  }

  window.addEventListener('beforeunload', () => {
    stopStream();
    sentObjectUrls.forEach((url) => URL.revokeObjectURL(url));
  });
  renderPrompt();
  updateTimerDisplay(0);
})();
