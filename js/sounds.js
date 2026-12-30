/* Dźwięki: nagrania z sound-data.js przez Web Audio, żeby pop był od razu przy dotknięciu. */
{
  const G = { ten: 1.4, tap: .8 }, buf = {}; let c = null;
  const load = k => buf[k] ||= new Promise((ok, no) => c.decodeAudioData(Uint8Array.from(atob(window.SOUND_DATA[k]), x => x.charCodeAt(0)).buffer, ok, no));
  // najpierw dźwięk, o który prosi dotknięcie, reszta po kolei w wolnych chwilach
  const idle = window.requestIdleCallback || (f => setTimeout(f, 60)), warm = () => idle(() => { const k = Object.keys(window.SOUND_DATA || {}).find(x => !buf[x]); if (k) load(k).catch(() => {}).then(warm); });
  function wake() {
    if (!c) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; c = new A({ latencyHint: 'interactive' }); warm(); }
    if (c.state !== 'running') c.resume().catch(() => {});
  }
  ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click'].forEach(e => document.addEventListener(e, wake, { capture: true, passive: true }));
  window.sfxReady = () => c?.state === 'running'; // przeglądarka pozwala na dźwięk dopiero po pierwszym dotknięciu
  let last = 0, was = -1; // stęknięcia przy pompkach: pięć nagrań, nigdy dwa razy to samo pod rząd
  window.sfx = (k, on = true) => {
    const rep = k === 'rep'; if (on && rep) { was = (was + 1 + Math.floor(Math.random() * 4)) % 5; k = 'rep' + was; }
    if (!on || !window.SOUND_DATA?.[k] || document.hidden) return; wake(); if (!c) return;
    const now = performance.now(); if (k === 'tap' && now - last < 120) return; last = now;
    load(k).then(b => { const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.playbackRate.value = rep ? 1 + (Math.random() - .5) * .06 : 1; g.gain.value = G[k] || 1; s.connect(g).connect(c.destination); s.start(); }).catch(() => {});
  };
}
