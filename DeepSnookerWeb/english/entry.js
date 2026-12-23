// Loaded after the existing feedback controls on the Chinese landing page.
(() => {
  const nav = document.querySelector('header nav');
  if (!nav || document.getElementById('language')) return;
  const link = document.createElement('a');
  link.id = 'language';
  link.lang = link.hreflang = 'en';
  link.textContent = 'English';
  link.href = '/en' + location.search + location.hash;
  nav.insertBefore(link, nav.querySelector('a[target="_blank"]'));
  const style = document.createElement('style');
  style.textContent = '/* shared */';
  document.head.append(style);
})();
