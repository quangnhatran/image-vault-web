let currentUser = null;
let selectedFiles = [];

const $ = (id) => document.getElementById(id);
const authSection = $('authSection');
const vaultSection = $('vaultSection');
const userBox = $('userBox');
const toast = $('toast');

function notify(message, isError = false) {
  toast.textContent = message;
  toast.style.background = isError ? '#dc2626' : '#111827';
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), 3600);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: options.body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request thất bại.');
  return data;
}

function bytes(size) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function setUser(user) {
  currentUser = user;
  authSection.classList.toggle('hidden', !!user);
  vaultSection.classList.toggle('hidden', !user);
  userBox.classList.toggle('hidden', !user);
  if (user) {
    userBox.innerHTML = `<b>${user.email}</b><p class="muted">Đã đăng nhập</p>`;
    loadImages();
    loadLogs();
  }
}

async function init() {
  const { user } = await api('/api/me');
  setUser(user);
}

async function handleAuth(form, endpoint) {
  const body = Object.fromEntries(new FormData(form).entries());
  const data = await api(endpoint, { method: 'POST', body: JSON.stringify(body) });
  form.reset();
  setUser(data.user);
  notify(endpoint.includes('signup') ? 'Tạo tài khoản thành công.' : 'Đăng nhập thành công.');
}

$('signupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await handleAuth(e.currentTarget, '/api/signup'); } catch (err) { notify(err.message, true); }
});

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await handleAuth(e.currentTarget, '/api/login'); } catch (err) { notify(err.message, true); }
});

$('logoutBtn').addEventListener('click', async () => {
  try {
    await api('/api/logout', { method: 'POST' });
    selectedFiles = [];
    setUser(null);
    notify('Đã đăng xuất.');
  } catch (err) { notify(err.message, true); }
});

function updateSelected(files) {
  selectedFiles = Array.from(files).filter(file => file.type.startsWith('image/'));
  $('uploadBtn').disabled = selectedFiles.length === 0;
  const total = selectedFiles.reduce((sum, file) => sum + file.size, 0);
  $('selectedInfo').textContent = selectedFiles.length
    ? `Đã chọn ${selectedFiles.length} ảnh, tổng dung lượng ${bytes(total)}.`
    : 'Chưa chọn ảnh.';
}

$('fileInput').addEventListener('change', (e) => updateSelected(e.target.files));
$('folderInput').addEventListener('change', (e) => updateSelected(e.target.files));

$('uploadBtn').addEventListener('click', async () => {
  if (!selectedFiles.length) return;
  const fd = new FormData();
  for (const file of selectedFiles) {
    const relative = file.webkitRelativePath || file.name;
    fd.append('images', file, relative);
  }
  $('uploadBtn').disabled = true;
  $('uploadBtn').textContent = 'Đang lưu...';
  try {
    const data = await api('/api/upload', { method: 'POST', body: fd });
    notify(`Đã lưu ${data.uploaded} ảnh lên web.`);
    selectedFiles = [];
    $('selectedInfo').textContent = 'Chưa chọn ảnh.';
    $('fileInput').value = '';
    $('folderInput').value = '';
    await loadImages();
  } catch (err) {
    notify(err.message, true);
  } finally {
    $('uploadBtn').textContent = 'Lưu toàn bộ hình ảnh lên web';
    $('uploadBtn').disabled = selectedFiles.length === 0;
  }
});

$('refreshBtn').addEventListener('click', loadImages);

async function loadImages() {
  const gallery = $('gallery');
  gallery.innerHTML = '<p class="muted">Đang tải...</p>';
  try {
    const { images } = await api('/api/images');
    if (!images.length) {
      gallery.innerHTML = '<p class="muted">Chưa có ảnh nào được lưu.</p>';
      return;
    }
    gallery.innerHTML = images.map(img => `
      <article class="photo">
        <img src="${img.url}" alt="${escapeHtml(img.original_name)}" loading="lazy" />
        <div class="meta"><b>${escapeHtml(img.original_name)}</b><br>${bytes(img.size_bytes)}<br>${new Date(img.created_at).toLocaleString('vi-VN')}</div>
        <button class="danger" data-delete="${img.id}">Xoá</button>
      </article>
    `).join('');
    gallery.querySelectorAll('[data-delete]').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/images/${btn.dataset.delete}`, { method: 'DELETE' });
          notify('Đã xoá ảnh.');
          loadImages();
        } catch (err) { notify(err.message, true); }
      });
    });
  } catch (err) {
    gallery.innerHTML = `<p class="muted">${escapeHtml(err.message)}</p>`;
  }
}

async function loadLogs() {
  const logsEl = $('logs');
  logsEl.innerHTML = '<p class="muted">Đang tải log...</p>';
  try {
    const { logs } = await api('/api/logs');
    if (!logs.length) {
      logsEl.innerHTML = '<p class="muted">Chưa có log.</p>';
      return;
    }
    logsEl.innerHTML = logs.map(log => `
      <div class="log">
        <b>${escapeHtml(log.action)}</b>
        <span>${new Date(log.created_at).toLocaleString('vi-VN')}</span>
        <span>IP: ${escapeHtml(log.ip || '')}</span>
      </div>
    `).join('');
  } catch (err) {
    logsEl.innerHTML = `<p class="muted">${escapeHtml(err.message)}</p>`;
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
}

init().catch(err => notify(err.message, true));
