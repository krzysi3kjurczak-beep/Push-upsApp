/* Dźwięki: nagrania z sound-data.js przez Web Audio, żeby pop był od razu przy dotknięciu. */
{
  const D = window.SOUND_DATA || {}, G = { rep: 2.2, ten: 1.4, tap: .8 }, buf = {}; let c = null;
  const load = k => buf[k] ||= new Promise((ok, no) => c.decodeAudioData(Uint8Array.from(atob(D[k]), x => x.charCodeAt(0)).buffer, ok, no));
  function wake() {
    if (!c) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; c = new A({ latencyHint: 'interactive' }); Object.keys(D).forEach(k => load(k).catch(() => {})); }
    if (c.state !== 'running') c.resume().catch(() => {});
  }
  ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click'].forEach(e => document.addEventListener(e, wake, { capture: true, passive: true }));
  window.sfxReady = () => c?.state === 'running'; // przeglądarka pozwala na dźwięk dopiero po pierwszym dotknięciu
  let last = 0;
  window.sfx = (k, on = true) => {
    if (!on || !D[k] || document.hidden) return; wake(); if (!c) return;
    const now = performance.now(); if (k === 'tap' && now - last < 120) return; last = now;
    load(k).then(b => { const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.playbackRate.value = k === 'rep' ? 1 + (Math.random() - .5) * .06 : 1; g.gain.value = G[k] || 1; s.connect(g).connect(c.destination); s.start(); }).catch(() => {});
  };
}
