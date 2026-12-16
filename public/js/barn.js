/* Barn Terskol — страница домика: галерея, данные из API, другие барны */
(() => {
  const el = (id) => document.getElementById(id);
  const fmtRub = (n) => n.toLocaleString('ru-RU') + ' ₽';
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('on'); io.unobserve(e.target); } });
  }, { threshold: 0.12 });

  // id барна из URL
  const params = new URLSearchParams(location.search);
  let cabinId = Number(params.get('id')) || 1;

  // ---------- заполнение страницы ----------
  async function load() {
    let cabins = [];
    try { cabins = await (await fetch('/api/cabins')).json(); }
    catch { cabins = (window.BT_DEFAULTS && window.BT_DEFAULTS.cabins) || []; if (!cabins.length) return; }
    cabins.forEach((c) => {
      c.image_url = String(c.image_url || '').replace(/^\//, '');
      c.gallery = (c.gallery || []).map((g) => String(g).replace(/^\//, ''));
    });
    const c = cabins.find((x) => x.id === cabinId);
    if (!c) { location.replace('barn.html?id=' + (cabins[0] ? cabins[0].id : 1)); return; }
    cabinId = c.id;
    document.body.dataset.cabinId = String(c.id);
    window.barnData = window.barnData || {};
    window.barnData.cabins = cabins;

    document.title = c.name + ' — Barn Terskol, Терскол';
    el('bhTitle').textContent = c.name.replace(/^Барн\s*/, '');
    el('bhCrumb').textContent = c.name.replace(/^Барн\s*/, '');
    el('bhType').textContent = c.type + ' · ' + c.area + ' м²';
    el('bhPrice').innerHTML = fmtRub(c.price_per_night) + '<small> / ночь · до ' + c.capacity + ' гостей</small>';
    el('bhDesc').textContent = c.description;
    el('bsPrice').textContent = fmtRub(c.price_per_night);
    el('bhImg').src = c.image_url;
    el('bhImg').alt = c.name;

    // галерея: обложка + фото
    const photos = [c.image_url].concat(Array.isArray(c.gallery) ? c.gallery : []);
    const main = el('galMain');
    const thumbs = el('galThumbs');
    let idx = 0;
    const show = (i) => {
      idx = i;
      main.src = photos[i];
      thumbs.querySelectorAll('.barn-thumb').forEach((t, j) => t.classList.toggle('is-on', j === i));
    };
    thumbs.innerHTML = photos.map((p, i) => `
      <button type="button" class="barn-thumb" data-i="${i}" aria-label="Фото ${i + 1}">
        <img src="${p}" alt="" loading="lazy">
      </button>`).join('');
    thumbs.addEventListener('click', (e) => {
      const t = e.target.closest('.barn-thumb');
      if (t) show(Number(t.dataset.i));
    });
    show(0);

    // удобства
    el('bhFeatures').innerHTML = (Array.isArray(c.features) ? c.features : []).map((f) => `
      <span class="barn-feat">
        <svg viewBox="0 0 24 24" fill="none" stroke-width="2"><path d="M20 6L9 17l-5-5"/></svg>
        ${f}
      </span>`).join('');

    // другие барны
    el('othersGrid').innerHTML = cabins.filter((x) => x.id !== c.id).map((x, i) => `
      <a class="barn-mini reveal" href="barn.html?id=${x.id}" style="--d:${(i * 0.12).toFixed(2)}s">
        <img src="${x.image_url}" alt="${x.name}" loading="lazy">
        <div class="barn-mini-cap">
          <div><h4>${x.name}</h4><span>${x.type} · ${x.area} м² · до ${x.capacity} гостей</span></div>
          <b>${fmtRub(x.price_per_night)}</b>
        </div>
      </a>`).join('');
    document.querySelectorAll('.reveal:not(.on)').forEach((x) => io.observe(x));
  }

  load();
})();
