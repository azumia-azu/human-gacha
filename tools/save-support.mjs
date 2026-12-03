export function createSaveSupport(storage) {
  const gameKey = 'human-archive-pixel-2';
  const skillsKey = 'human-gacha:skills-v1';
  const reserves = ['baseReserve', 'shelfReserve'];

  function read(key) {
    const value = JSON.parse(storage.getItem(key));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  }

  function restore(raw) {
    let saved;
    try {
      saved = read(skillsKey);
    } catch (error) {
      console.warn('[Human Gacha] Could not read the separate skill save.', error);
    }
    if (!saved) return raw;

    const restored = { ...raw, skills: raw.skills ?? saved.skills };
    if (raw.market && saved.market) {
      restored.market = { ...raw.market };
      for (const field of reserves) {
        const originalClaimed = field === 'baseReserve' && raw.market.baseAt !== saved.market.baseAt;
        if (!originalClaimed && !Object.hasOwn(raw.market, field) && Object.hasOwn(saved.market, field)) {
          restored.market[field] = saved.market[field];
        }
      }
    }
    return restored;
  }

  function remember(raw) {
    if (!raw?.skills || typeof raw.skills !== 'object') return;
    try {
      const restored = restore(raw);
      const market = Object.fromEntries(
        reserves.filter(field => Object.hasOwn(restored.market ?? {}, field))
          .map(field => [field, restored.market[field]]),
      );
      if (Object.hasOwn(market, 'baseReserve')) market.baseAt = restored.market.baseAt;
      const text = JSON.stringify({ skills: raw.skills, market });
      if (storage.getItem(skillsKey) !== text) storage.setItem(skillsKey, text);
    } catch (error) {
      console.warn('[Human Gacha] Could not write the separate skill save.', error);
    }
  }

  return {
    remember,
    restore,
    capture() {
      try {
        remember(read(gameKey));
      } catch (error) {
        console.warn('[Human Gacha] Could not read the game save.', error);
      }
    },
    exportText() {
      const raw = read(gameKey);
      return raw ? JSON.stringify(restore(raw), null, 2) : null;
    },
  };
}

export function mountSaveDownload(saves) {
  const mount = () => {
    if (!document.body || document.getElementById('saveButton') ||
        document.getElementById('human-gacha-save-download')) return;

    const zh = !navigator.language || navigator.language.toLowerCase().startsWith('zh') ||
      document.documentElement.lang.toLowerCase().startsWith('zh');
    const button = document.createElement('button');
    button.id = 'human-gacha-save-download';
    button.className = 'lang-button';
    button.type = 'button';
    button.textContent = zh ? '下载存档' : 'Download save';
    button.style.minHeight = '44px';
    button.style.maxWidth = 'none';

    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    status.hidden = true;
    const container = document.createElement('div');
    container.append(button, status);
    const footer = document.querySelector('#langButton')?.closest('.foot-left');
    if (!footer) {
      container.style.cssText = 'position:fixed;top:max(12px,env(safe-area-inset-top));right:12px;z-index:10000;display:grid;justify-items:end;gap:4px;max-width:calc(100% - 24px)';
      button.style.cssText = 'min-height:44px;padding:0 12px;border:1px solid #947b55;border-radius:10px;background:#fffaf0;color:#694514;font:600 14px system-ui;cursor:pointer';
    }
    status.style.cssText = 'padding:4px 8px;background:#fffaf0;color:#694514;border-radius:6px;font:14px system-ui';
    (footer ?? document.body).append(container);

    button.addEventListener('click', () => {
      status.hidden = true;
      try {
        const text = saves.exportText();
        if (!text) {
          status.textContent = zh ? '还没有可导出的存档。' : 'No save to download yet.';
          status.hidden = false;
          return;
        }
        const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `100bcards-save-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      } catch (error) {
        status.textContent = zh ? '无法读取存档。' : 'Could not read the save.';
        status.hidden = false;
        console.warn('[Human Gacha] Save download failed.', error);
      }
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
}
