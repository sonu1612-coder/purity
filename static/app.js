(() => {
  const PROFILE_KEY = 'purity.profile.v1';
  const HISTORY_KEY = 'purity.history.v1';
  const safeRead = (key, fallback) => { try { const value = JSON.parse(localStorage.getItem(key)); return value ?? fallback; } catch { return fallback; } };
  const safeWrite = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
  const normalize = (value) => String(value || '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const profile = safeRead(PROFILE_KEY, { name: '', allergies: '', sensitivities: '', notes: '', reminders: false });

  const resultNode = document.getElementById('scan-result-data');
  if (resultNode) {
    try {
      const result = JSON.parse(resultNode.textContent);
      const history = safeRead(HISTORY_KEY, []);
      const item = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, productName: result.productName || 'Product label', scannedAt: result.scannedAt || new Date().toISOString(), overallConfidence: result.overallConfidence || 'low', ingredientCount: (result.ingredients || []).length, ingredients: result.ingredients || [], allergenStatements: result.allergenStatements || [], sources: result.sources || [], sourceStatus: result.sourceStatus || {} };
      if (!history.some((entry) => entry.productName === item.productName && entry.scannedAt === item.scannedAt)) {
        history.unshift(item);
        safeWrite(HISTORY_KEY, history.slice(0, 100));
      }
      renderMatches(result, profile);
    } catch { /* malformed data does not affect the server-rendered results */ }
  }

  function renderMatches(result, savedProfile) {
    const groups = [savedProfile.allergies, savedProfile.sensitivities].filter(Boolean).join(', ').split(/[,;\n]+/).map(normalize).filter((x) => x.length > 2);
    if (!groups.length) return;
    const haystack = normalize([...(result.ingredients || []).map((i) => i.name), ...(result.allergenStatements || [])].join(' '));
    const matches = groups.filter((item) => haystack.includes(item) || item.split(' ').some((word) => word.length > 3 && haystack.includes(word)));
    const panel = document.querySelector('.profile-check');
    if (!panel) return;
    const note = document.createElement('div');
    note.className = matches.length ? 'notice' : 'privacy-note';
    note.setAttribute('role', 'status');
    note.textContent = matches.length ? `Possible profile match: ${matches.join(', ')}. Verify the package and follow qualified medical advice; this is not a diagnosis.` : 'No possible match was detected in the text read. This is not a guarantee of safety.';
    panel.append(note);
  }

  const historyList = document.getElementById('history-list');
  if (historyList) {
    const history = safeRead(HISTORY_KEY, []);
    if (!history.length) {
      historyList.innerHTML = '<div class="empty-state"><h2>No saved scans yet</h2><p>After you scan a label, its text result will be saved on this device. Photos are not stored in history.</p><a class="button button-primary" href="/scan">Scan a label →</a></div>';
    } else {
      historyList.replaceChildren(...history.map((entry) => {
        const link = document.createElement('a'); link.className = 'recent-card'; link.href = `/history#${encodeURIComponent(entry.id)}`; link.style.textDecoration = 'none';
        const name = document.createElement('strong'); name.textContent = entry.productName || 'Product label';
        const details = document.createElement('span'); const date = entry.scannedAt ? new Date(entry.scannedAt).toLocaleString() : 'Date not available'; details.textContent = `${date} · ${entry.ingredientCount || 0} ingredients · ${entry.overallConfidence || 'low'} confidence`;
        link.append(name, details); return link;
      }));
      const selectedId = decodeURIComponent(location.hash.slice(1));
      const selected = history.find((entry) => entry.id === selectedId);
      if (selected) renderHistoryDetail(selected);
    }
  }
  function renderHistoryDetail(entry) {
    const host = document.getElementById('history-detail'); if (!host) return;
    const title = document.createElement('h2'); title.textContent = entry.productName;
    const date = document.createElement('p'); date.className = 'muted'; date.textContent = `Saved scan · ${new Date(entry.scannedAt).toLocaleString()}`;
    const heading = document.createElement('h3'); heading.textContent = 'Ingredients read';
    const list = document.createElement('ul');
    (entry.ingredients || []).forEach((ingredient) => { const li = document.createElement('li'); li.textContent = `${ingredient.name}: ${ingredient.purpose || 'Purpose not identified'}`; list.append(li); });
    const warnings = document.createElement('p'); warnings.className = 'muted'; warnings.textContent = (entry.allergenStatements || []).length ? `Package statements: ${entry.allergenStatements.join('; ')}` : 'No package allergen statement was captured.';
    host.append(title, date, heading, list, warnings);
  }

  const profileForm = document.getElementById('profile-form');
  if (profileForm) {
    for (const [key, value] of Object.entries(profile)) { const field = profileForm.elements.namedItem(key); if (field) { if (field.type === 'checkbox') field.checked = Boolean(value); else field.value = value || ''; } }
    profileForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(profileForm));
      values.reminders = profileForm.elements.namedItem('reminders').checked;
      if (safeWrite(PROFILE_KEY, values)) { const status = document.getElementById('profile-status'); status.textContent = 'Saved on this device.'; setTimeout(() => status.textContent = '', 3500); }
    });
    document.getElementById('clear-profile')?.addEventListener('click', () => { localStorage.removeItem(PROFILE_KEY); profileForm.reset(); document.getElementById('profile-status').textContent = 'Profile cleared from this device.'; });
  }
  document.getElementById('clear-history')?.addEventListener('click', () => {
    if (!confirm('Clear all saved scan results from this device? This cannot be undone.')) return;
    localStorage.removeItem(HISTORY_KEY); location.reload();
  });

  const cameraButton = document.getElementById('open-camera');
  if (cameraButton) {
    const panel = document.getElementById('camera-panel');
    const video = document.getElementById('camera-preview');
    const status = document.getElementById('camera-status');
    const message = document.getElementById('camera-message');
    const deviceWrap = document.getElementById('lens-control');
    const deviceSelect = document.getElementById('camera-device');
    const zoomWrap = document.getElementById('zoom-control');
    const zoomSlider = document.getElementById('zoom-range');
    const zoomValue = document.getElementById('zoom-value');
    const torchButton = document.getElementById('torch-toggle');
    const captureButton = document.getElementById('capture-photo');
    const closeButton = document.getElementById('close-camera');
    const fileInput = document.getElementById('photo');
    let stream = null;
    let track = null;
    let torchOn = false;
    let zoomTimer = null;

    const stopStream = () => {
      if (stream) stream.getTracks().forEach((item) => item.stop());
      stream = null;
      track = null;
      torchOn = false;
      if (video) video.srcObject = null;
    };
    const setStatus = (text) => { if (status) status.textContent = text; };
    const setMessage = (text) => {
      if (!message) return;
      message.textContent = text;
      message.classList.remove('hidden');
    };

    const refreshDevices = async () => {
      if (!navigator.mediaDevices?.enumerateDevices || !deviceSelect || !deviceWrap) return;
      try {
        const currentId = track?.getSettings?.().deviceId || '';
        const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((item) => item.kind === 'videoinput');
        deviceSelect.replaceChildren();
        cameras.forEach((camera, index) => {
          const option = document.createElement('option');
          option.value = camera.deviceId;
          option.textContent = camera.label || `Available camera ${index + 1}`;
          deviceSelect.append(option);
        });
        deviceWrap.classList.toggle('hidden', cameras.length < 2);
        if (currentId && cameras.some((camera) => camera.deviceId === currentId)) deviceSelect.value = currentId;
      } catch { deviceWrap.classList.add('hidden'); }
    };

    const refreshCapabilities = async () => {
      let capabilities = {};
      let settings = {};
      try {
        capabilities = track?.getCapabilities?.() || {};
        settings = track?.getSettings?.() || {};
      } catch {
        zoomWrap?.classList.add('hidden');
        torchButton?.classList.add('hidden');
        return;
      }
      const canApplyConstraints = typeof track?.applyConstraints === 'function';
      const zoom = capabilities.zoom;
      if (canApplyConstraints && zoom && Number(zoom.max) > Number(zoom.min) && zoomSlider && zoomWrap) {
        zoomSlider.min = String(zoom.min);
        zoomSlider.max = String(zoom.max);
        zoomSlider.step = String(zoom.step || 0.1);
        zoomSlider.value = String(settings.zoom || zoom.min);
        if (zoomValue) zoomValue.textContent = `${Number(zoomSlider.value).toFixed(1).replace(/\.0$/, '')}×`;
        zoomWrap.classList.remove('hidden');
      } else {
        zoomWrap?.classList.add('hidden');
      }
      torchButton?.classList.toggle('hidden', !canApplyConstraints || !capabilities.torch);
      if (canApplyConstraints && capabilities.focusMode?.includes('continuous')) {
        try { await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch { /* camera keeps its built-in autofocus */ }
      }
    };

    const startCamera = async (deviceId = '') => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot open the camera here. Use the photo picker below instead.');
      stopStream();
      const camera = { width: { ideal: 2560 }, height: { ideal: 1440 }, frameRate: { ideal: 30, max: 30 } };
      if (deviceId) camera.deviceId = { exact: deviceId };
      else camera.facingMode = { ideal: 'environment' };
      stream = await navigator.mediaDevices.getUserMedia({ video: camera, audio: false });
      track = stream.getVideoTracks()[0];
      video.srcObject = stream;
      await video.play();
      await refreshDevices();
      await refreshCapabilities();
      setStatus('Tap the preview to focus when supported. Center the ingredients text inside the frame.');
    };

    const closeCamera = () => {
      stopStream();
      panel?.classList.add('hidden');
      cameraButton.classList.remove('hidden');
    };

    const canvasBlob = (canvas, quality) => new Promise((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Your browser could not capture this frame.')), 'image/jpeg', quality);
    });

    cameraButton.addEventListener('click', async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMessage('Camera access is unavailable in this browser or page context. Choose a photo below; camera access requires HTTPS and permission.');
        return;
      }
      panel.classList.remove('hidden');
      cameraButton.classList.add('hidden');
      message?.classList.add('hidden');
      setStatus('Requesting camera permission…');
      try {
        await startCamera();
      } catch (error) {
        stopStream();
        const reason = error?.name === 'NotAllowedError' ? 'Camera permission was denied. Allow camera access in your browser settings, or choose a photo below.' : (error?.message || 'The camera could not be opened. Choose a photo below.');
        setStatus(reason);
      }
    });

    deviceSelect?.addEventListener('change', async () => {
      setStatus('Switching camera…');
      try { await startCamera(deviceSelect.value); }
      catch (error) { setStatus(error?.message || 'That camera could not be opened.'); }
    });

    zoomSlider?.addEventListener('input', () => {
      if (zoomValue) zoomValue.textContent = `${Number(zoomSlider.value).toFixed(1).replace(/\.0$/, '')}×`;
      clearTimeout(zoomTimer);
      zoomTimer = setTimeout(() => {
        if (typeof track?.applyConstraints === 'function') track.applyConstraints({ advanced: [{ zoom: Number(zoomSlider.value) }] }).catch(() => setStatus('This camera could not apply that zoom level.'));
      }, 90);
    });

    torchButton?.addEventListener('click', async () => {
      if (typeof track?.applyConstraints !== 'function') return;
      torchOn = !torchOn;
      try {
        await track.applyConstraints({ advanced: [{ torch: torchOn }] });
        torchButton.textContent = torchOn ? 'Turn light off' : 'Turn light on';
      } catch {
        torchOn = false;
        setStatus('This camera could not switch its light.');
      }
    });

    video?.addEventListener('click', async () => {
      let modes = [];
      try { modes = track?.getCapabilities?.().focusMode || []; } catch { /* use built-in autofocus */ }
      if (modes.includes('single-shot')) {
        try { await track.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] }); setStatus('Focusing on the label…'); }
        catch { setStatus('Autofocus is managed by your phone camera.'); }
      } else {
        setStatus('Autofocus is managed by your camera. Move closer slowly until the small print is sharp.');
      }
    });

    captureButton?.addEventListener('click', async () => {
      if (!video?.videoWidth || !video?.videoHeight || !fileInput) { setStatus('Wait for the camera preview, then try again.'); return; }
      captureButton.disabled = true;
      setStatus('Capturing a full-resolution frame…');
      try {
        const sourceWidth = video.videoWidth;
        const sourceHeight = video.videoHeight;
        let scale = Math.min(1, 3000 / Math.max(sourceWidth, sourceHeight));
        let blob;
        const canvas = document.createElement('canvas');
        for (let attempt = 0; attempt < 6; attempt += 1) {
          canvas.width = Math.max(1, Math.round(sourceWidth * scale));
          canvas.height = Math.max(1, Math.round(sourceHeight * scale));
          const context = canvas.getContext('2d', { alpha: false });
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          blob = await canvasBlob(canvas, attempt < 2 ? 0.92 : 0.84);
          if (blob.size <= 3.8 * 1024 * 1024) break;
          scale *= 0.82;
        }
        if (!blob || blob.size > 3.95 * 1024 * 1024) throw new Error('The captured photo is too large. Move closer, reduce zoom, or use the photo picker.');
        if (typeof DataTransfer === 'undefined' || typeof File === 'undefined') throw new Error('This browser cannot attach an in-page capture to the scan. Use the photo picker below to open your phone camera instead.');
        const file = new File([blob], `purity-label-${Date.now()}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
        const transfer = new DataTransfer();
        transfer.items.add(file);
        fileInput.files = transfer.files;
        closeCamera();
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        setMessage('Photo ready. Review the preview, then analyze the label.');
      } catch (error) {
        setStatus(error?.message || 'The photo could not be captured. Use the photo picker below.');
      } finally {
        captureButton.disabled = false;
      }
    });

    closeButton?.addEventListener('click', closeCamera);
    document.getElementById('scan-form')?.addEventListener('submit', stopStream);
    window.addEventListener('pagehide', closeCamera);
  }

  const input = document.getElementById('photo');
  if (input) {
    const label = document.querySelector('.upload-area'); const preview = document.getElementById('photo-preview'); const image = document.getElementById('preview-image'); const button = document.getElementById('submit-scan');
    const maxBytes = 4 * 1024 * 1024;
    const supportedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const photoMessage = document.getElementById('camera-message');
    let previewUrl = null;
    let selectionId = 0;
    const assignFile = (file) => {
      if (typeof DataTransfer === 'undefined') return false;
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      return true;
    };
    const decodeFile = async (file) => {
      if (window.createImageBitmap) {
        try { return await createImageBitmap(file); } catch { /* try the browser image decoder below */ }
      }
      const objectUrl = URL.createObjectURL(file);
      try {
        const decoded = await new Promise((resolve, reject) => {
          const element = new Image();
          element.onload = () => resolve(element);
          element.onerror = () => reject(new Error('This browser cannot decode this photo format. Try the camera button or choose a JPEG.'));
          element.src = objectUrl;
        });
        return decoded;
      } finally { URL.revokeObjectURL(objectUrl); }
    };
    const normalizePhoto = async (file) => {
      const drawable = await decodeFile(file);
      const width = drawable.width || drawable.naturalWidth;
      const height = drawable.height || drawable.naturalHeight;
      if (!width || !height) throw new Error('The selected photo could not be read. Try another image.');
      let scale = Math.min(1, 3000 / Math.max(width, height));
      const canvas = document.createElement('canvas');
      let blob;
      for (let attempt = 0; attempt < 7; attempt += 1) {
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext('2d', { alpha: false });
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(drawable, 0, 0, canvas.width, canvas.height);
        blob = await new Promise((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Photo optimization failed in this browser.')),'image/jpeg', attempt < 2 ? 0.92 : 0.84));
        if (blob.size <= 3.8 * 1024 * 1024) break;
        scale *= 0.82;
      }
      drawable.close?.();
      if (!blob || blob.size > 3.95 * 1024 * 1024) throw new Error('This photo is still too large. Crop to the ingredients panel and try again.');
      return new File([blob], `purity-label-${Date.now()}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
    };
    input.addEventListener('change', async () => {
      const requestId = ++selectionId;
      let file = input.files?.[0]; if (!file) return;
      const originalType = file.type.toLowerCase();
      const recognizedExtension = /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(file.name);
      if (!originalType.startsWith('image/') && !recognizedExtension) { setPhotoError('Choose an image file from your camera or gallery.'); input.value = ''; return; }
      if (file.size > maxBytes || !supportedTypes.has(originalType)) {
        if (photoMessage) { photoMessage.textContent = 'Preparing this photo on your device…'; photoMessage.classList.remove('hidden'); }
        try {
          const normalized = await normalizePhoto(file);
          if (requestId !== selectionId) return;
          if (!assignFile(normalized)) throw new Error('This browser cannot attach an optimized photo automatically. Use the camera button or choose a JPEG under 4 MB.');
          file = normalized;
          if (photoMessage) photoMessage.textContent = 'Photo optimized on this device for scanning.';
        } catch (error) {
          if (requestId === selectionId) { setPhotoError(error?.message || 'Photo preparation failed. Try a JPEG image or the camera button.'); input.value = ''; }
          return;
        }
      }
      if (file.size > maxBytes) { setPhotoError('Choose a smaller photo or crop to the ingredients panel.'); input.value = ''; return; }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(file);
      image.src = previewUrl;
      label?.classList.add('hidden');
      preview?.classList.remove('hidden');
    });
    function setPhotoError(text) {
      if (photoMessage) { photoMessage.textContent = text; photoMessage.classList.remove('hidden'); }
      else alert(text);
    }
    document.getElementById('change-photo')?.addEventListener('click', () => { input.value = ''; preview?.classList.add('hidden'); label?.classList.remove('hidden'); });
    document.getElementById('scan-form')?.addEventListener('submit', () => { button.disabled = true; button.innerHTML = '<span class="spinner" aria-hidden="true"></span> Reading label…'; });
  }
  const recent = document.getElementById('recent-scans');
  if (recent) {
    const history = safeRead(HISTORY_KEY, []);
    if (history.length) recent.replaceChildren(...history.slice(0, 3).map((entry) => { const a = document.createElement('a'); a.className = 'recent-card'; a.href = '/history'; a.style.textDecoration = 'none'; const name = document.createElement('strong'); name.textContent = entry.productName; const date = document.createElement('span'); date.textContent = entry.scannedAt ? new Date(entry.scannedAt).toLocaleDateString() : 'Saved scan'; a.append(name, date); return a; }));
  }
})();
