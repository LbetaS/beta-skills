// UI appearance stays separate from the article's palette and project backups.
(() => {
  const storageKey='graphic-layout-ui-theme';
  const root=document.documentElement;
  let theme='light';
  try {
    const saved=localStorage.getItem(storageKey);
    if(saved==='light' || saved==='dark')theme=saved;
  } catch { /* Switching also works when browser storage is unavailable. */ }

  function applyTheme() {
    root.dataset.theme=theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='dark'?'#1c1c1e':'#f5f5f7');
  }
  applyTheme();

  document.addEventListener('DOMContentLoaded',() => {
    const button=document.getElementById('themeToggle');
    if(!button)return;
    function syncButton() {
      const dark=theme==='dark';
      const action=dark?'切换到浅色外观':'切换到深色外观';
      button.setAttribute('aria-label',action);
      button.title=action;
      button.querySelector('span').textContent=dark?'深色':'浅色';
      button.querySelector('use').setAttribute('href',dark?'#i-moon':'#i-sun');
    }
    syncButton();
    button.addEventListener('click',() => {
      theme=theme==='dark'?'light':'dark';
      applyTheme();syncButton();
      try { localStorage.setItem(storageKey,theme); } catch {}
    });
  });
})();
