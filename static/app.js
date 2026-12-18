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

  const input = document.getElementById('photo');
  if (input) {
    const label = document.querySelector('.upload-area'); const preview = document.getElementById('photo-preview'); const image = document.getElementById('preview-image'); const button = document.getElementById('submit-scan');
    input.addEventListener('change', () => {
      const file = input.files?.[0]; if (!file) return;
      if (file.size > 4 * 1024 * 1024) { alert('Choose an image smaller than 4 MB.'); input.value = ''; return; }
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { alert('Choose a JPEG, PNG, or WebP image.'); input.value = ''; return; }
      image.src = URL.createObjectURL(file); label?.classList.add('hidden'); preview?.classList.remove('hidden');
    });
    document.getElementById('change-photo')?.addEventListener('click', () => { input.value = ''; preview?.classList.add('hidden'); label?.classList.remove('hidden'); });
    document.getElementById('scan-form')?.addEventListener('submit', () => { button.disabled = true; button.innerHTML = '<span class="spinner" aria-hidden="true"></span> Reading label…'; });
  }
  const recent = document.getElementById('recent-scans');
  if (recent) {
    const history = safeRead(HISTORY_KEY, []);
    if (history.length) recent.replaceChildren(...history.slice(0, 3).map((entry) => { const a = document.createElement('a'); a.className = 'recent-card'; a.href = '/history'; a.style.textDecoration = 'none'; const name = document.createElement('strong'); name.textContent = entry.productName; const date = document.createElement('span'); date.textContent = entry.scannedAt ? new Date(entry.scannedAt).toLocaleDateString() : 'Saved scan'; a.append(name, date); return a; }));
  }
})();
