// Keeps UI panels alive while they're hidden.
//
// Creator SDK 4.0.48 deletes a UI panel's whole object when its scale becomes exactly 0. The games hide themselves
// that way when you're far away (and Holograms Against Humanity hides unused hands that way), so their panels were
// gone for good and the page logged "SET_TRANSFORM: Object not found". This gives them a scale too small to see
// instead. Remove it once the SDK keeps such panels (BSUIPanel.UpdateSleep). Load it before the games.
(function () {
  if (window.__keepHiddenPanels) return;
  window.__keepHiddenPanels = true;
  const TINY = 0.0001;
  const isZero = v => v && v.x === 0 && v.y === 0 && v.z === 0;

  function patch() {
    if (!window.BS || !BS.GameObject || !BS.Vector3) return false;
    const done = new Set();
    for (const name of Object.getOwnPropertyNames(BS)) {
      let proto;
      try { proto = BS[name] && BS[name].prototype; } catch (e) { continue; }
      for (; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
        if (done.has(proto)) continue;
        done.add(proto);
        const d = Object.getOwnPropertyDescriptor(proto, 'localScale');
        if (!d || !d.set || !d.configurable) continue;
        const set = d.set;
        Object.defineProperty(proto, 'localScale', Object.assign({}, d, {
          set(v) { set.call(this, isZero(v) ? new BS.Vector3(TINY, TINY, TINY) : v); }
        }));
        patched.push(name);
      }
    }
    return patched.length > 0;
  }
  const patched = [];
  if (patch()) return;
  const started = Date.now();
  const timer = setInterval(() => {
    if (patch()) clearInterval(timer);
    else if (Date.now() - started > 30000) {
      clearInterval(timer);
      console.warn('Keep hidden panels: found no localScale to look after');
    }
  }, 5);
})();
