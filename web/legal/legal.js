// Inside the game these pages open with ?fs=<text scale>&hc=<0|1>. Without the script they are plain readable pages.
(() => {
  const q = new URLSearchParams(location.search), fs = Number(q.get('fs'));
  if(fs >= 1 && fs <= 3) document.documentElement.style.fontSize = 17*fs + 'px';
  if(q.get('hc') === '1') document.documentElement.classList.add('hc');
  const inApp = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.fly);
  for(const a of document.querySelectorAll('a[href]')){
    const href = a.getAttribute('href');
    if(/^[a-z]+\.html$/.test(href)) a.setAttribute('href', href + location.search);
    // The app hands outside links to Safari. A browser opens them beside the game.
    else if(/^https:/.test(href) && !inApp){ a.target = '_blank'; a.rel = 'noopener'; }
  }
})();
