(() => {
  'use strict';

  const saveKey = 'human-archive-pixel-2';
  const byId = id => document.getElementById(id);
  const current = byId('current-save');
  const download = byId('download');
  const copy = byId('copy');
  const copyFallback = byId('copy-fallback');
  const copyText = byId('copy-text');
  const exportStatus = byId('export-status');
  const input = byId('save-text');
  const fileInput = byId('save-file');
  const reviewButton = byId('review-button');
  const importStatus = byId('import-status');
  const review = byId('review');
  let stored = null;
  let staged = null;
  let fileRequest = 0;

  function parseSave(text) {
    const parsed = JSON.parse(text);
    const data = parsed && Object.hasOwn(parsed, saveKey) ? parsed[saveKey] : parsed;
    const save = typeof data === 'string' ? JSON.parse(data) : data;
    if (!Array.isArray(save?.keys) || !save.keys.every(key => typeof key === 'string') ||
        !Number.isSafeInteger(save.draws) || save.draws < 0) {
      throw new Error('Invalid Human Gacha save');
    }
    return save;
  }

  function describe(save) {
    const level = Number.isSafeInteger(save.level?.lv) && save.level.lv >= 1 ? save.level.lv : 1;
    return `等级 ${level} · ${new Set(save.keys).size} 张卡片 · 开包 ${save.draws} 次`;
  }

  function status(element, message, error = false) {
    element.textContent = message;
    element.classList.toggle('error', error);
  }

  function refreshStoredSave() {
    stored = null;
    copyFallback.hidden = true;
    status(exportStatus, '');
    let message = '当前网址没有存档。若要找旧版进度，请从此前玩游戏的网址打开此页。';
    let error = false;
    try {
      const text = localStorage.getItem(saveKey);
      if (text !== null) {
        stored = parseSave(text);
        message = describe(stored);
      }
    } catch {
      message = '无法读取当前存档。请检查浏览器的存储权限或导入已有备份。';
      error = true;
    }
    status(current, message, error);
    download.disabled = copy.disabled = stored === null;
  }

  function resetReview() {
    staged = null;
    review.hidden = true;
  }

  download.addEventListener('click', () => {
    if (!stored) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(stored, null, 2)], {
      type: 'application/json',
    }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'human-gacha-save.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    status(exportStatus, '已请求下载 JSON 备份。');
  });

  copy.addEventListener('click', async () => {
    if (!stored) return;
    const save = stored;
    const text = JSON.stringify(save);
    try {
      await navigator.clipboard.writeText(text);
      if (save !== stored) return;
      copyFallback.hidden = true;
      status(exportStatus, '已复制存档。');
    } catch {
      if (save !== stored) return;
      copyText.value = text;
      copyFallback.hidden = false;
      copyText.focus();
      copyText.select();
      status(exportStatus, '请手动复制已选中的存档文本。');
    }
  });

  input.addEventListener('input', () => {
    fileRequest++;
    resetReview();
    status(importStatus, '');
  });

  function preview(text) {
    resetReview();
    if (!text.trim()) {
      status(importStatus, '请先粘贴存档或选择备份文件。', true);
      input.focus();
      return;
    }
    try {
      staged = parseSave(text);
    } catch {
      status(importStatus, '无法识别此存档，请检查备份是否完整。', true);
      return;
    }
    status(importStatus, '');
    byId('preview').textContent = describe(staged);
    review.hidden = false;
    byId('review-title').focus();
  }

  byId('import-form').addEventListener('submit', event => {
    event.preventDefault();
    fileRequest++;
    preview(input.value);
  });

  byId('choose-file').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    const request = ++fileRequest;
    resetReview();
    status(importStatus, '正在读取备份文件…');
    try {
      const text = await file.text();
      if (request !== fileRequest) return;
      input.value = text;
      preview(text);
    } catch {
      if (request === fileRequest) status(importStatus, '无法读取文件，请重新选择。', true);
    }
  });

  byId('cancel').addEventListener('click', () => {
    resetReview();
    reviewButton.focus();
  });
  byId('apply').addEventListener('click', () => {
    if (!staged) return;
    try {
      localStorage.setItem(saveKey, JSON.stringify(staged));
    } catch {
      status(importStatus, '无法写入存档，请检查浏览器的存储权限。', true);
      return;
    }
    resetReview();
    input.value = '';
    refreshStoredSave();
    status(importStatus, '已将备份导入当前网址。');
    reviewButton.focus();
  });

  window.addEventListener('storage', event => {
    if (event.key === null || event.key === saveKey) refreshStoredSave();
  });
  refreshStoredSave();
})();
