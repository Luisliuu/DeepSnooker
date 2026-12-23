(() => {
  const link = document.getElementById('language');
  if (!link) return;
  const base = link.getAttribute('href');
  function update() { link.href = base + location.search + location.hash; }
  update();
  window.addEventListener('hashchange', update);
  link.addEventListener('click', update);
})();
