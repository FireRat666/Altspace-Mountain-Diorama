// The Sword ring: a last-one-standing sword fight, and a training dummy to practise on.
//
// Only someone holding a sword inside the ring plays: they get hearts, and only they can hit or be hit. Everyone else,
// in the ring or not, is left alone. Put the "Sword ring" object anywhere in the scene; this finds it by name.
//
// Each player's own page decides when they are hit, from the swords as they see them, so nobody loses a heart to a
// swing that missed on their screen. What is shared: each player's sword and hearts (user state), sounds and knock-outs
// (one-shots), and wins (space state). The dummy moves by the clock, so it swings alike for everyone with nothing sent. It only
// swings at someone practising alone: with two or more in the ring it just stands guard, out of their fight.
(function () {
  'use strict';

  const HEARTS = 5;
  const RADIUS = 3.5;          // of the ring's floor, in metres
  const MIN_SPEED = 2.2;       // m/s where the blade touches: slower is a touch, not a hit
  const SAFE_MS = 900;         // after losing a heart, before the next can be lost
  const SPENT_MS = 450;        // after a sword hits or is blocked, before it can hit the same one again
  const DUMMY_DOWN_MS = 5000;  // knocked over for this long
  const DUMMY_REST_MS = 20000; // not hit for this long: its hearts come back
  const KEEP_MS = 60000;       // leaving a fight and coming back within this gives back the hearts you had, not new ones
  const TICK_MS = 20;
  const STATE = 'swordring', WIN = 'swordring-win-';
  const SOUND = { clang: 0, hit: 1, wood: 2, win: 3 };

  // The blade of each sword, from its guard to its tip, along the sword's own Y.
  const SWORDS = {
    bee_sword: [0.35, 1.28], big_sword: [0.34, 1.32], emerald_sword: [0.28, 1.14], gold_sword: [0.27, 1.18], iron_sword: [0.35, 1.23]
  };
  // Each shield's box in its own space: centre and half size, in metres.
  const WOODEN = { c: [0.007, -0.085, 0.135], h: [0.36, 0.59, 0.05] }, PAINTED = { c: [0, -0.09, 0.06], h: [0.35, 0.56, 0.09] };
  const SHIELDS = { 'Wooden Shield': WOODEN, 'Wooden Shield (1)': WOODEN, 'PP_Theme_01_Shield_005': PAINTED, 'PP_Theme_01_Shield_005 (1)': PAINTED };

  // ---------------------------------------------------------------------------------------------- maths
  // Points are [x, y, z], turns are [x, y, z, w], as Unity has them.
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = a => Math.sqrt(dot(a, a));
  const mix = (a, b, t) => add(a, mul(sub(b, a), t));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const times = (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  const back = q => [-q[0], -q[1], -q[2], q[3]];
  const turn = (q, v) => { const r = times(times(q, [v[0], v[1], v[2], 0]), back(q)); return [r[0], r[1], r[2]]; };
  const about = (axis, deg) => { const a = deg * Math.PI / 360, s = Math.sin(a); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(a)]; };
  /** Unity's order: pitch (x), then yaw (y). */
  const pitchYaw = (x, y) => times(about([0, 1, 0], y), about([1, 0, 0], x));

  /** The closest points of two segments. @returns {{d: number, s: number}} their distance, and how far along the first. */
  function closest(p1, q1, p2, q2) {
    const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
    const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
    let s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0;
    let t = e > 1e-9 ? (b * s + f) / e : 0;
    if (t < 0) { t = 0; s = a > 1e-9 ? clamp(-c / a, 0, 1) : 0; }
    else if (t > 1) { t = 1; s = a > 1e-9 ? clamp((b - c) / a, 0, 1) : 0; }
    return { d: len(sub(add(p1, mul(d1, s)), add(p2, mul(d2, t)))), s };
  }

  /** Whether a segment passes through a box ({p, q, c, h}: where it is, how it's turned, its centre and half size). */
  function throughBox(a, b, box) {
    const inv = back(box.q);
    const from = sub(turn(inv, sub(a, box.p)), box.c), dir = turn(inv, sub(b, a));
    let lo = 0, hi = 1;
    for (let i = 0; i < 3; i++) {
      const h = box.h[i] + 0.03; // a blade has some width
      if (Math.abs(dir[i]) < 1e-7) { if (Math.abs(from[i]) > h) return false; continue; }
      let t1 = (-h - from[i]) / dir[i], t2 = (h - from[i]) / dir[i];
      if (t1 > t2) [t1, t2] = [t2, t1];
      lo = Math.max(lo, t1); hi = Math.min(hi, t2);
      if (lo > hi) return false;
    }
    return true;
  }

  /**
   * What a blade met on its way from one place to the next: a shield, a body (a capsule, {a, b, r}), or nothing.
   * Whichever comes first counts, and only at the speed of a swing.
   * @param {{a: number[], b: number[], t: number}} from - Guard, tip and time (ms).
   * @param {{a: number[], b: number[], t: number}} to
   * @returns {'block'|'hit'|null}
   */
  function sweep(from, to, body, shields) {
    let dt = (to.t - from.t) / 1000;
    if (!(dt > 0) || dt > 0.25) return null;
    dt = Math.max(dt, 1 / 72); // two places that arrived bunched up are still a frame apart
    const moveA = sub(to.a, from.a), moveB = sub(to.b, from.b), far = Math.max(len(moveA), len(moveB));
    if (far > 4) return null; // it was moved there, not swung
    const steps = clamp(Math.ceil(far / 0.05), 1, 40);
    for (let i = 1; i <= steps; i++) {
      const k = i / steps, a = mix(from.a, to.a, k), b = mix(from.b, to.b, k);
      for (const s of shields) if (throughBox(a, b, s)) return len(moveB) / dt >= MIN_SPEED ? 'block' : null;
      const near = closest(a, b, body.a, body.b);
      if (near.d <= body.r && len(mix(moveA, moveB, near.s)) / dt >= MIN_SPEED) return 'hit';
    }
    return null;
  }

  // ---------------------------------------------------------------------------------------------- the dummy's moves
  const SLOT_MS = 2400, GUARD_MS = 1700;
  const REST = [25, 25];
  // Each swing: where the sword arm is drawn back to, and where it ends ([pitch, yaw] in degrees).
  const SWINGS = [
    [[-40, 5], [112, -12]],   // from overhead
    [[82, 95], [86, -80]],    // across
    [[15, 75], [118, -55]]    // down across
  ];
  const GUARDS = [[-0.3, 0.8, 0.42], [-0.12, 1.12, 0.46], [-0.24, 1.38, 0.42]];
  const ARM = [0.32, 1.28, 0.08];      // its sword arm's shoulder
  const BLADE = [0.65, 1.5];           // its blade along that arm
  const OPEN = [-0.55, 0.95, 0.2];     // where the shield goes while it strikes
  /** The same "random" number (0 to 1) on every device for the same n. */
  const chance = n => { let x = Math.imul(n ^ (n >>> 15), 2246822519); x = Math.imul(x ^ (x >>> 13), 3266489917); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };

  /**
   * How the dummy holds its sword and shield at a time, in its own space.
   * @param {number} now - Milliseconds, the same clock for everyone.
   * @param {boolean} fighting - Whether it swings (nobody near: it stands guard).
   */
  function dummyPose(now, fighting) {
    const n = Math.floor(now / SLOT_MS), into = now - n * SLOT_MS - chance(n * 7 + 1) * 500;
    const swing = SWINGS[Math.floor(chance(n * 7 + 2) * SWINGS.length)];
    const to = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    let arm = REST, striking = false, open = 0;
    if (fighting && chance(n * 7 + 3) > 0.15) { // now and then it only waits
      if (into > 0 && into < 650) arm = to(REST, swing[0], ease(into / 650));
      else if (into >= 650 && into < 1030) { const k = (into - 650) / 380; arm = to(swing[0], swing[1], k * k * (2 - k)); striking = true; }
      else if (into >= 1030 && into < 1650) arm = to(swing[1], REST, ease((into - 1030) / 620));
      open = into < 1200 ? ease((into - 500) / 250) : 1 - ease((into - 1200) / 350);
    }
    const g = Math.floor(now / GUARD_MS), guard = i => GUARDS[Math.floor(chance(i * 5 + 11) * GUARDS.length)];
    const held = mix(guard(g - 1), guard(g), ease((now - g * GUARD_MS) / 350));
    return { arm, striking, shield: mix(held, OPEN, clamp(open, 0, 1)) };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { closest, throughBox, sweep, dummyPose, turn, pitchYaw, times, HEARTS, RADIUS };
  }
  if (typeof window === 'undefined') return;

  // ---------------------------------------------------------------------------------------------- the game
  let scene, V3, Q4;
  const ring = { p: [0, 0, 0], q: [0, 0, 0, 1] };
  const parts = {};                // objects of the ring this page moves or writes on
  const swords = {}, shields = {}; // name -> { name, go, mine, side, watched, last }
  const others = new Map();        // uid -> { sword, hearts, name }, the players fighting (not you)
  const wins = new Map();          // uid -> { n, name }
  const me = { sword: null, hearts: 0, head: null, waiting: false, leaveFirst: false, safeUntil: 0, left: 0, leftAt: -1e9 };
  const dummy = { hearts: HEARTS, downUntil: 0, downAt: -1e9, hitAt: 0, yaw: 180, p: [0, 0, 0], q: [0, 0, 0, 1], fighting: false, slot: -1, last: null };
  const spent = {};                // "sword>target" -> when it may hit that target again
  let timer = null, lastTick = 0, note = '', noteUntil = 0, noteTimer = null;

  const arr = v => [Number(v.x), Number(v.y), Number(v.z)];
  const quat = q => [Number(q.x), Number(q.y), Number(q.z), Number(q.w)];
  const now = () => Date.now();
  const world = p => add(ring.p, turn(ring.q, p));
  const local = p => turn(back(ring.q), sub(p, ring.p));
  const log = (...a) => console.log('[SwordRing]', ...a);
  const quietly = p => { if (p && typeof p.catch === 'function') p.catch(() => {}); };
  const myUid = () => (scene.localUser && scene.localUser.uid) || 'me';

  function inRing(p, spare) {
    const l = local(p);
    return Math.hypot(l[0], l[2]) <= RADIUS + spare && l[1] > -0.6 && l[1] < 3.5;
  }

  function sound(name) { const a = parts.sound; if (a) quietly(a.PlayOneShot(SOUND[name])); }
  function tell(message) { quietly(scene.OneShot(JSON.stringify(Object.assign({ swordring: 1 }, message)))); }
  function buzz(strength, side) {
    for (const s of side === undefined ? [BS.HandSide.LEFT, BS.HandSide.RIGHT] : [side]) quietly(scene.SendHapticImpulse(strength, 0.12, s));
  }

  // ---- hearts and the board
  function show(row, hearts) {
    if (!row || row.shown === hearts) return;
    row.shown = hearts;
    // The hearts' shader draws as many full hearts as the row's scale is deep.
    if (hearts > 0) quietly(row.go.SetLocalScale(new V3(row.w, row.h, hearts)));
    quietly(row.go.SetActive(hearts > 0));
  }

  function showHearts() {
    for (const name of Object.keys(swords)) {
      const mine = me.sword === name ? me.hearts : 0;
      let hearts = mine;
      for (const o of others.values()) if (o.sword === name) hearts = Math.max(hearts, o.hearts);
      show(parts['head ' + name], hearts);
      show(parts['hilt ' + name], mine);
    }
    show(parts.dummyHearts, dummy.hearts);
  }

  function say(text, ms) {
    note = text; noteUntil = now() + ms;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(board, ms + 50);
    board();
  }

  function board() {
    const text = parts.board;
    if (!text) return;
    const names = [...others.values()].map(o => o.name);
    const plain = s => String(s).replace(/[<>]/g, '').slice(0, 20);
    let line = now() < noteUntil ? note : '';
    if (!line && me.waiting) line = 'You were knocked out. You can join again when this round ends.';
    if (!line && me.sword && names.length) line = 'Fight! Last one standing wins.';
    if (!line && me.sword) line = 'Practise on the dummy, or wait for someone to join you.';
    if (!line && names.length) line = `${names.map(plain).join(', ')} ${names.length > 1 ? 'are' : 'is'} in the ring.`;
    if (!line) line = 'Pick up a sword and step into the ring to play.';
    const top = [...wins.values()].sort((a, b) => b.n - a.n).slice(0, 5)
      .map((w, i) => `${i + 1}. ${plain(w.name)}  ${w.n}`).join('\n');
    const full = `<b>Sword ring</b>\n<size=52%>${line}\n${HEARTS} hearts each. A real swing takes one. Shields block.</size>\n\n<b><size=75%>Wins</size></b>\n<size=62%>${top || 'Nobody yet'}</size>`;
    if (parts.boardText !== full) { parts.boardText = full; text.text = full; }
  }

  // ---- taking part
  function share() { scene.SetUserProps({ [STATE]: me.sword ? `${me.hearts}|${me.sword}` : '' }); }

  /** The sword you're playing with: the first one you're holding, if you're in the ring. */
  function check() {
    if (me.sword && !swords[me.sword].mine) { leave(); }
    const held = Object.values(swords).find(s => s.mine);
    if (!held && !me.sword) return;
    // Without your head's place (Unity's Play mode on its own), the sword's does.
    const at = me.head || (held && held.last && held.last.a);
    if (!at) return;
    const inside = inRing(at, me.sword ? 0.4 : 0); // a little over the edge is still in, once you're in
    if (me.leaveFirst && !inside) me.leaveFirst = false;
    if (me.sword && !inside) leave();
    else if (!me.sword && held && inside && !me.leaveFirst) {
      if (me.waiting && others.size >= 2) return;
      me.waiting = false;
      join(held.name);
    }
  }

  function join(name) {
    me.sword = name; me.safeUntil = now() + 1000;
    me.hearts = others.size && me.left > 0 && now() - me.leftAt < KEEP_MS ? me.left : HEARTS;
    log('playing with', name);
    const head = parts['worn ' + name];
    if (head) quietly(head.Attach('me'));
    share(); changed();
  }

  function leave() {
    const head = parts['worn ' + me.sword];
    if (head) quietly(head.Detach('me'));
    me.left = me.hearts; me.leftAt = now();
    me.sword = null; me.hearts = 0;
    share(); changed();
  }

  /** Someone joined, left or lost a heart. */
  function changed() {
    // The swords being fought with are followed, by everyone (the dummy turns to them); no others are.
    const used = new Set([me.sword, ...[...others.values()].map(o => o.sword)]);
    for (const s of Object.values(swords)) watch(s, used.has(s.name) || s.mine);
    for (const s of Object.values(shields)) watch(s, s.mine);
    const active = !!me.sword || others.size > 0 || now() < dummy.downUntil + 1500;
    if (active && !timer) { lastTick = now(); timer = setInterval(tick, TICK_MS); }
    showHearts(); board();
  }

  function watch(thing, on) {
    if (thing.watched === on) return;
    thing.watched = on; thing.last = thing.before = null;
    if (on) quietly(thing.go.WatchTransform([BS.PN.position, BS.PN.rotation], t => moved(thing, t)));
    else quietly(thing.go.WatchTransform([], () => {}));
  }

  function moved(thing, t) {
    if (!thing.watched || !t.position || !t.rotation) return;
    const p = arr(t.position), q = quat(t.rotation);
    if (![...p, ...q].every(Number.isFinite)) return;
    thing.p = p; thing.q = q;
    if (thing.blade) thing.last = { a: add(p, turn(q, [0, thing.blade[0], 0])), b: add(p, turn(q, [0, thing.blade[1], 0])), t: performance.now() };
    if (thing.mine && !me.head) check();
  }

  function held(thing, side) { thing.mine = true; thing.side = side; changed(); check(); }
  function dropped(thing) { thing.mine = false; check(); changed(); }

  // ---- hits
  function ready(key) { return !(spent[key] > now()); }

  function lose(by, byName) {
    me.hearts--; me.safeUntil = now() + SAFE_MS;
    sound('hit'); buzz(0.8);
    tell({ t: 'hit', by });
    if (me.hearts > 0) { share(); changed(); return; }
    // Knocked out: put down just outside, where you came from the middle.
    const fought = by !== 'dummy';
    const out = wayOut(local(me.head || world([0, 0, -1])));
    const face = sub(ring.p, out);
    me.waiting = fought && others.size >= 2; me.leaveFirst = true;
    tell({ t: 'out', by });
    leave();
    say(fought ? `${byName} knocked you out!` : 'The dummy knocked you out! Step back in to try again.', 5000);
    quietly(scene.TeleportTo(new V3(out[0], out[1], out[2]), Math.atan2(face[0], face[2]) * 180 / Math.PI, true));
  }

  /** A place just outside the ring, on the side you were on, but not where the board stands. */
  function wayOut(from) {
    let angle = Math.atan2(from[0], from[2]);
    if (parts.boardAt) {
      const board = Math.atan2(parts.boardAt[0], parts.boardAt[2]), off = Math.atan2(Math.sin(angle - board), Math.cos(angle - board));
      if (Math.abs(off) < 0.6) angle = board + (off < 0 ? -0.6 : 0.6);
    }
    return world([Math.sin(angle) * (RADIUS + 1.8), 0.1, Math.cos(angle) * (RADIUS + 1.8)]);
  }

  function hitDummy() {
    dummy.hearts--; dummy.hitAt = now();
    sound('wood');
    if (dummy.hearts <= 0) knockDummy();
    tell({ t: 'dummy', h: dummy.hearts });
    showHearts();
  }
  function knockDummy() { dummy.hearts = 0; dummy.downAt = now(); dummy.downUntil = now() + DUMMY_DOWN_MS; }

  function won() {
    const uid = myUid(), before = wins.get(uid), n = (before ? before.n : 0) + 1, name = scene.localUser ? scene.localUser.name : 'You';
    wins.set(uid, { n, name });
    scene.SetPublicSpaceProps({ [WIN + uid]: JSON.stringify([n, name]) });
    me.hearts = HEARTS; me.safeUntil = now() + 1500;
    sound('win'); tell({ t: 'win', name });
    share(); changed();
    say('You won the round!', 6000);
  }

  // ---- every moment, while anyone is playing
  function tick() {
    const t = now(), dt = Math.min(0.1, (t - lastTick) / 1000);
    lastTick = t;
    moveDummy(t, dt);
    if (me.sword) {
      fightDummy(t);
      if (me.sword) fightPlayers(t);
    }
    for (const s of Object.values(swords)) if (s.last) s.before = s.last;
    if (!me.sword && !others.size && t > dummy.downUntil + 1500 && dummy.hearts === HEARTS) {
      clearInterval(timer); timer = null;
      moveDummy(t, 0, true);
    }
  }

  const body = () => {
    const top = me.head, foot = add(ring.p, turn(ring.q, local(top).map((v, i) => i === 1 ? 0.25 : v)));
    return { a: foot, b: add(top, [0, 0.03, 0]), r: 0.27 };
  };
  const myShields = () => Object.values(shields).filter(s => s.mine && s.p).map(s => ({ p: s.p, q: s.q, c: s.box.c, h: s.box.h }));

  function fightPlayers(t) {
    if (!me.head || t < me.safeUntil) return;
    for (const [uid, o] of others) {
      const s = swords[o.sword];
      if (!s || s.mine || !s.last || !s.before || s.before === s.last || !ready(o.sword + '>me')) continue;
      const met = sweep(s.before, s.last, body(), myShields());
      if (!met) continue;
      spent[o.sword + '>me'] = t + SPENT_MS;
      if (met === 'block') blocked(uid);
      else { lose(uid, o.name); return; }
    }
  }

  function blocked(by) { sound('clang'); buzz(0.4); tell({ t: 'block', by }); }

  /** Moves a part of the dummy, only when it has somewhere new to be. */
  const sent = {};
  function put(part, value, how) {
    if (!parts[part] || (sent[part] && value.every((v, i) => Math.abs(v - sent[part][i]) < 1e-4))) return;
    sent[part] = value;
    quietly(how(value));
  }

  function moveDummy(t, dt, settle) {
    // It turns to the nearest player, but not in the middle of a strike, so that can be stepped away from.
    let near = null, best = 1e9;
    for (const name of [me.sword, ...[...others.values()].map(o => o.sword)]) {
      const s = swords[name];
      if (!s || !s.last) continue;
      const to = sub(name === me.sword && me.head ? me.head : s.last.a, dummy.p), d = Math.hypot(to[0], to[2]);
      if (d < best) { best = d; near = to; }
    }
    const down = t < dummy.downUntil;
    if (!down && dummy.hearts <= 0) { dummy.hearts = HEARTS; showHearts(); }
    if (dummy.hearts > 0 && dummy.hearts < HEARTS && t - dummy.hitAt > DUMMY_REST_MS) { dummy.hearts = HEARTS; showHearts(); }
    const slot = Math.floor(t / SLOT_MS);
    if (slot !== dummy.slot) { dummy.slot = slot; dummy.fighting = best < 3 && !down && others.size + (me.sword ? 1 : 0) < 2; } // from the start of a swing, never half way in
    if (down || settle) dummy.fighting = false;
    const pose = dummyPose(t, dummy.fighting);
    if (near && !pose.striking && !down) {
      const want = Math.atan2(near[0], near[2]) * 180 / Math.PI, off = ((want - dummy.yaw) % 360 + 540) % 360 - 180;
      dummy.yaw += clamp(off, -140 * dt, 140 * dt);
    }
    const lean = down ? 82 * ease((t - dummy.downAt) / 450) : 82 * (1 - ease((t - dummy.downUntil) / 700));
    dummy.q = times(about([0, 1, 0], dummy.yaw), about([1, 0, 0], -clamp(lean, 0, 82)));
    const armQ = pitchYaw(pose.arm[0], pose.arm[1]);
    const at = p => add(dummy.p, turn(dummy.q, p));
    dummy.pose = pose;
    dummy.shield = { p: at(pose.shield), q: dummy.q, c: WOODEN.c, h: WOODEN.h };
    dummy.before = dummy.last;
    dummy.last = { a: at(add(ARM, turn(armQ, [0, BLADE[0], 0]))), b: at(add(ARM, turn(armQ, [0, BLADE[1], 0]))), t: performance.now() };
    const Q = q => new Q4(q[0], q[1], q[2], q[3]);
    put('dummy', dummy.q, q => parts.dummy.SetRotation(Q(q)));
    put('arm', armQ, q => parts.arm.SetLocalRotation(Q(q)));
    put('shieldArm', pose.shield, p => parts.shieldArm.SetLocalPosition(new V3(p[0], p[1], p[2])));
  }

  function fightDummy(t) {
    if (t < dummy.downUntil + 700) return;
    const standing = { a: add(dummy.p, [0, 0.3, 0]), b: add(dummy.p, [0, 1.72, 0]), r: 0.2 };
    for (const s of Object.values(swords)) {
      if (!s.mine || !s.last || !s.before || s.before === s.last || !ready(s.name + '>dummy')) continue;
      const met = sweep(s.before, s.last, standing, [dummy.shield]);
      if (!met) continue;
      spent[s.name + '>dummy'] = t + SPENT_MS;
      buzz(met === 'hit' ? 0.6 : 0.4, s.side);
      if (met === 'hit') hitDummy(); else { sound('clang'); tell({ t: 'block' }); }
    }
    if (!me.head || !dummy.pose.striking || !dummy.before || t < me.safeUntil || !ready('dummy>me') || t < dummy.downUntil) return;
    const met = sweep(dummy.before, dummy.last, body(), myShields());
    if (!met) return;
    spent['dummy>me'] = t + 700;
    if (met === 'block') blocked('dummy'); else lose('dummy', 'The dummy');
  }

  // ---- what the others say
  function heard(e) {
    let m;
    try { m = JSON.parse(e.detail.data); } catch (err) { return; }
    if (!m || m.swordring !== 1) return;
    const from = Object.values(scene.users).find(u => u.id === e.detail.fromId);
    const mineHit = m.by === myUid() && me.sword;
    if (m.t === 'hit') { sound('hit'); if (mineHit) buzz(0.6, swords[me.sword].side); }
    else if (m.t === 'block') { sound('clang'); if (mineHit) buzz(0.4, swords[me.sword].side); }
    else if (m.t === 'win') { sound('win'); if (!me.sword) say(`${m.name} won the round!`, 6000); }
    else if (m.t === 'dummy') {
      dummy.hearts = clamp(Math.floor(Number(m.h)) || 0, 0, HEARTS); dummy.hitAt = now();
      sound('wood');
      if (dummy.hearts <= 0) knockDummy();
      changed();
    } else if (m.t === 'out' && from) {
      others.delete(from.uid);
      changed();
      if (me.sword && m.by !== 'dummy' && !others.size) won();
    }
  }

  function userState(user, value) {
    if (!user || user.isLocal || user.uid === myUid()) return;
    const [hearts, sword] = String(value || '').split('|'), n = clamp(Math.floor(Number(hearts)) || 0, 0, HEARTS);
    if (n > 0 && SWORDS[sword]) others.set(user.uid, { sword, hearts: n, name: user.name || 'Someone' });
    else others.delete(user.uid);
    if (others.size < 2) me.waiting = false; // that round is over
    changed();
  }

  function spaceState(property, value) {
    if (typeof property !== 'string' || !property.startsWith(WIN)) return;
    try { const [n, name] = JSON.parse(value); if (n > 0) wins.set(property.slice(WIN.length), { n: Number(n), name }); } catch (e) { /* not ours */ }
    board();
  }

  // ---- getting ready
  async function start() {
    scene = BS.BanterScene.GetInstance(); V3 = BS.Vector3; Q4 = BS.Quaternion;
    while (!scene.unityLoaded) await new Promise(r => setTimeout(r, 300));
    const find = n => scene.Find(n);
    const root = await find('Sword ring');
    if (!root) { log('no "Sword ring" in this scene'); return; }
    // Where it was put. (An object tells its place once it's asked to be watched, so each waits for that.)
    const place = go => new Promise(done => {
      const give = t => { clearTimeout(late); quietly(go.WatchTransform([], () => {})); done({ p: arr(t.position), q: quat(t.rotation) }); };
      const late = setTimeout(() => give(go.transform), 1500);
      quietly(go.WatchTransform([BS.PN.position, BS.PN.rotation], give));
    });
    Object.assign(ring, await place(root));
    parts.dummy = await find('Training dummy');
    if (parts.dummy) {
      const at = await place(parts.dummy), facing = turn(at.q, [0, 0, 1]);
      dummy.p = at.p; dummy.yaw = Math.atan2(facing[0], facing[2]) * 180 / Math.PI;
    }
    parts.arm = await find('Dummy sword arm');
    parts.shieldArm = await find('Dummy shield arm');
    const row = async (n, w) => { const go = await find(n); return go && { go, w, h: w / HEARTS, shown: -1 }; };
    parts.dummyHearts = await row('Dummy hearts', 0.7);
    const boardGo = await find('Sword ring board text');
    parts.board = boardGo && boardGo.GetComponent(BS.CT.Text);
    if (boardGo) parts.boardAt = local((await place(boardGo)).p);
    const noise = await find('Sword ring sounds');
    parts.sound = noise && noise.GetComponent(BS.CT.AudioSource);
    for (const name of Object.keys(SWORDS)) {
      const go = await find(name);
      if (!go) { log('no sword called', name); continue; }
      const s = swords[name] = { name, go, blade: SWORDS[name], mine: false, watched: false };
      const worn = await find('Hearts of ' + name);
      parts['worn ' + name] = worn && worn.GetComponent(BS.CT.AttachedObject);
      parts['head ' + name] = await row('Hearts over ' + name, 0.5);
      parts['hilt ' + name] = await row('Hearts on ' + name, 0.17);
      go.On('grab', e => held(s, e.detail.side));
      go.On('drop', () => dropped(s));
    }
    for (const name of Object.keys(SHIELDS)) {
      const go = await find(name);
      if (!go) continue;
      const s = shields[name] = { name, go, box: SHIELDS[name], mine: false, watched: false };
      go.On('grab', e => held(s, e.detail.side));
      go.On('drop', () => dropped(s));
    }
    scene.On('pose-update', e => {
      me.head = arr(e.detail.head.position);
      check();
    });
    scene.On('one-shot', heard);
    scene.On('user-state-changed', e => { for (const c of e.detail.changes) if (c.key === STATE) userState(e.detail.user, c.newValue); });
    scene.On('user-left', e => { const u = e.detail && (e.detail.user || e.detail); if (u && others.delete(u.uid)) { if (others.size < 2) me.waiting = false; changed(); } });
    scene.On('space-state-changed', e => { for (const c of e.detail.changes) spaceState(c.property, c.newValue); });
    // What was already there before this was listening.
    const known = (scene.spaceState && scene.spaceState.public) || {};
    for (const k of Object.keys(known)) spaceState(k, known[k]);
    for (const u of Object.values(scene.users || {})) if (u.props && u.props[STATE]) userState(u, u.props[STATE]);
    changed();
    moveDummy(now(), 0, true);
    log('ready:', Object.keys(swords).length, 'swords,', Object.keys(shields).length, 'shields, ring at', ring.p.map(v => v.toFixed(2)).join(' '));
  }

  let started = false;
  const go = () => { if (started || !window.BS || !BS.BanterScene) return; started = true; start().catch(e => console.error('[SwordRing]', e)); };
  window.addEventListener('bs-loaded', go);
  document.addEventListener('DOMContentLoaded', go);
  go();
  window.__swordRing = { me, others, dummy, swords, shields, wins }; // for looking at from the page's developer tools
})();
