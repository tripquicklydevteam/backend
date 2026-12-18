// Settings → Image sizes: live progress of "Regenerate all images".
(() => {
  const box = document.getElementById('regen-status');
  const bar = document.getElementById('regen-bar');
  if (!box || !box.dataset.running) return;
  const tick = async () => {
    try {
      const res = await fetch(box.dataset.statusUrl, { headers: { accept: 'application/json', 'x-requested-with': 'fetch' }, credentials: 'same-origin' });
      const { data: j } = await res.json();
      box.textContent = `${j.running ? 'Working' : 'Finished'}: ${j.done} of ${j.total} image(s)${j.failed ? ` · ${j.failed} failed` : ''}`;
      if (bar) { bar.hidden = false; bar.max = j.total || 1; bar.value = j.done; }
      if (j.running) setTimeout(tick, 1500);
    } catch { setTimeout(tick, 4000); }
  };
  setTimeout(tick, 1000);
})();
