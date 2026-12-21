// Countdown engine. Every tick recomputes from the wall clock and the absolute deadline,
// so a suspended tab shows the right figure the moment it resumes.
export function startCountdown(onTick) {
  let raf = 0; let timer = 0; let stopped = false;
  const tick = () => { if (stopped) return; onTick(Date.now()); timer = setTimeout(() => { raf = requestAnimationFrame(tick); }, 1000 - (Date.now() % 1000) + 5); };
  const onVis = () => { if (!document.hidden) { clearTimeout(timer); cancelAnimationFrame(raf); tick(); } };
  document.addEventListener('visibilitychange', onVis);
  tick();
  return () => { stopped = true; clearTimeout(timer); cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onVis); };
}
