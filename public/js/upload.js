(function () {
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('file-input');
  const previewGrid = document.getElementById('preview-grid');
  const submitBtn = document.getElementById('submit-btn');
  const form = document.getElementById('upload-form');
  const progressBar = document.getElementById('progress-bar');
  const progressFill = document.getElementById('progress-fill');
  const summary = document.getElementById('file-summary');
  const errorBox = document.getElementById('client-error');

  if (!dropzone || !fileInput) return;

  const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp'];
  const VIDEO_EXT = ['.mp4', '.mov'];
  const MAX_FILES = Number(window.MAX_FILES) || 30;
  let currentFiles = [];
  let uploading = false;

  function extOf(name) {
    const i = name.lastIndexOf('.');
    return i === -1 ? '' : name.slice(i).toLowerCase();
  }

  function formatSize(bytes) {
    return bytes >= 1048576
      ? `${(bytes / 1048576).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  function showErrors(list) {
    if (!list.length) {
      errorBox.style.display = 'none';
      return;
    }
    errorBox.textContent = '';
    const strong = document.createElement('strong');
    strong.textContent = 'Nicht übernommen:';
    errorBox.appendChild(strong);
    const ul = document.createElement('ul');
    ul.style.margin = '6px 0 0 18px';
    ul.style.padding = '0';
    list.forEach((msg) => {
      const li = document.createElement('li');
      li.textContent = msg;
      ul.appendChild(li);
    });
    errorBox.appendChild(ul);
    errorBox.style.display = 'block';
  }

  function renderPreviews() {
    previewGrid.querySelectorAll('img').forEach((img) => URL.revokeObjectURL(img.src));
    previewGrid.innerHTML = '';
    currentFiles.forEach((file, index) => {
      const div = document.createElement('div');
      div.className = 'thumb';
      if (IMAGE_EXT.includes(extOf(file.name))) {
        const img = document.createElement('img');
        img.src = URL.createObjectURL(file);
        img.alt = file.name;
        // Nicht darstellbare Formate (z.B. HEIC im Desktop-Browser): neutrales Symbol
        img.addEventListener('error', () => {
          img.remove();
          div.classList.add('thumb-icon');
          div.textContent = '🖼';
        });
        div.appendChild(img);
      } else {
        div.classList.add('thumb-icon');
        div.textContent = '🎬';
      }
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'thumb-remove';
      remove.setAttribute('aria-label', `${file.name} entfernen`);
      remove.textContent = '×';
      remove.addEventListener('click', () => {
        currentFiles.splice(index, 1);
        renderPreviews();
      });
      div.appendChild(remove);
      previewGrid.appendChild(div);
    });
    const total = currentFiles.reduce((n, f) => n + f.size, 0);
    summary.textContent = currentFiles.length
      ? `${currentFiles.length} Datei${currentFiles.length === 1 ? '' : 'en'} ausgewählt (${formatSize(total)})`
      : '';
    submitBtn.disabled = currentFiles.length === 0 || uploading;
  }

  function addFiles(fileList) {
    const rejected = [];
    for (const file of Array.from(fileList)) {
      const ext = extOf(file.name);
      const isImage = IMAGE_EXT.includes(ext);
      const isVideo = VIDEO_EXT.includes(ext);
      if (!isImage && !isVideo) {
        rejected.push(`${file.name}: nicht unterstütztes Format.`);
        continue;
      }
      const limit = isImage ? window.MAX_IMAGE_MB : window.MAX_VIDEO_MB;
      if (file.size > limit * 1024 * 1024) {
        rejected.push(`${file.name}: zu groß (max. ${limit} MB).`);
        continue;
      }
      if (
        currentFiles.some(
          (f) =>
            f.name === file.name && f.size === file.size && f.lastModified === file.lastModified
        )
      ) {
        continue; // schon in der Auswahl
      }
      if (currentFiles.length >= MAX_FILES) {
        rejected.push(`${file.name}: höchstens ${MAX_FILES} Dateien pro Upload.`);
        continue;
      }
      currentFiles.push(file);
    }
    showErrors(rejected);
    renderPreviews();
  }

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener('change', () => {
    addFiles(fileInput.files);
    fileInput.value = ''; // gleiche Datei erneut wählbar
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
    });
  });
  dropzone.addEventListener('drop', (e) => {
    if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
  });

  // Beim Verlassen während des Uploads warnen
  window.addEventListener('beforeunload', (e) => {
    if (uploading) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  function finishWithError(message) {
    uploading = false;
    progressBar.style.display = 'none';
    submitBtn.textContent = 'Hochladen';
    showErrors([message]);
    renderPreviews();
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!currentFiles.length || uploading) return;

    const formData = new FormData();
    formData.append('_csrf', form.querySelector('[name="_csrf"]').value);
    currentFiles.forEach((file) => formData.append('photos', file));

    uploading = true;
    showErrors([]);
    submitBtn.disabled = true;
    submitBtn.textContent = 'Wird hochgeladen … 0 %';
    progressBar.style.display = 'block';
    progressFill.style.width = '0%';

    const xhr = new XMLHttpRequest();
    xhr.open('POST', form.action);
    xhr.upload.addEventListener('progress', (evt) => {
      if (!evt.lengthComputable) return;
      const pct = Math.round((evt.loaded / evt.total) * 100);
      progressFill.style.width = `${pct}%`;
      progressBar.setAttribute('aria-valuenow', pct);
      submitBtn.textContent = pct >= 100 ? 'Wird verarbeitet …' : `Wird hochgeladen … ${pct} %`;
    });
    xhr.onload = () => {
      uploading = false;
      document.open();
      document.write(xhr.responseText);
      document.close();
    };
    xhr.onerror = () =>
      finishWithError(
        'Upload fehlgeschlagen (Verbindung unterbrochen). Deine Auswahl ist noch da – bitte erneut versuchen.'
      );
    xhr.ontimeout = xhr.onerror;
    xhr.send(formData);
  });
})();
