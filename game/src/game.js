// Lantern Tide — an original pier-fishing game.
// One-button loop: hold to charge a cast, release to throw, wait for the
// bobber to dip, strike inside the bite window, then reel a fish that
// surges in bursts while watching line tension. Ten species keep their
// own depth band and favourite hour; every catch is weighed, priced and
// written into the day log. Coins buy gear at the stall. All art is
// procedural canvas, all sound is synthesized WebAudio, no network.
'use strict';

const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
const W = 1280, H = 720;
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';

// ---------- seeded rng (stable screenshots / fair days) ----------
let seed = (parseInt(params.get('seed') || '7', 10) >>> 0) || 7;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function rr(a, b) { return a + rnd() * (b - a); }
function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }

// ---------- species table ----------
// depth: 0 shallow .. 1 deep. hour: 0 dawn .. 1 dusk favourite time.
const SPECIES = [
  { name: 'Ember Sprat',    depth: 0.12, hour: 0.05, kg: [0.05, 0.3],  price: 6,   hue: 18,  len: 34, fight: 0.25 },
  { name: 'Glass Minnow',   depth: 0.2,  hour: 0.3,  kg: [0.04, 0.22], price: 8,   hue: 195, len: 30, fight: 0.2 },
  { name: 'Reed Perch',     depth: 0.35, hour: 0.45, kg: [0.3, 1.1],   price: 16,  hue: 95,  len: 52, fight: 0.45 },
  { name: 'Copper Bream',   depth: 0.5,  hour: 0.6,  kg: [0.5, 1.8],   price: 24,  hue: 32,  len: 60, fight: 0.55 },
  { name: 'Lantern Koi',    depth: 0.45, hour: 0.9,  kg: [0.8, 2.6],   price: 55,  hue: 45,  len: 68, fight: 0.6 },
  { name: 'Slate Pike',     depth: 0.62, hour: 0.2,  kg: [1.2, 4.5],   price: 48,  hue: 150, len: 88, fight: 0.85 },
  { name: 'Moon Eel',       depth: 0.78, hour: 0.95, kg: [0.9, 3.2],   price: 70,  hue: 265, len: 96, fight: 0.8 },
  { name: 'Gilded Sunfish', depth: 0.3,  hour: 0.5,  kg: [0.6, 2.0],   price: 90,  hue: 52,  len: 58, fight: 0.65 },
  { name: 'Harbor Sturgeon',depth: 0.9,  hour: 0.7,  kg: [4, 14],      price: 150, hue: 220, len: 120, fight: 1.0 },
  { name: 'Old Bell Carp',  depth: 0.7,  hour: 0.12, kg: [3, 9],       price: 130, hue: 38,  len: 104, fight: 0.95 },
];

const GEAR = [
  { id: 'rod',  name: 'Longer Rod',   cost: 60,  desc: '+cast reach' },
  { id: 'line', name: 'Braided Line', cost: 80,  desc: '+tension limit' },
  { id: 'lure', name: 'Glimmer Lure', cost: 70,  desc: 'rarer fish bite' },
  { id: 'bait', name: 'Honey Bait',   cost: 45,  desc: 'faster bites' },
];

// ---------- state ----------
const S = {
  mode: 'idle',            // idle | charge | fly | wait | bite | reel | caught | shop | dayend
  t: 0, day: 1, dayT: 0,   // dayT 0..1 dawn..dusk
  coins: 25, caught: 0, earned: 0,
  gear: { rod: 0, line: 0, lure: 0, bait: 0 },
  power: 0, powerDir: 1,
  bob: { x: 0, y: 0, vx: 0, vy: 0, depth: 0 },
  fish: null, tension: 0, reelDist: 0, surge: 0, surgeT: 0,
  biteT: 0, waitT: 0, msg: '', msgT: 0, lastCatch: null,
  log: [], ripples: [], splashes: [], birds: [],
  holding: false, shopSel: 0,
};
for (let i = 0; i < 7; i++) S.birds.push({ x: rr(0, W), y: rr(40, 170), s: rr(0.5, 1.1), ph: rr(0, 9) });

const PIER_X = 300, WATER_Y = 430;
const ROD_TIP = { x: 392, y: 268 };

function say(m) { S.msg = m; S.msgT = 3.2; }
function depthAt(x) { return Math.max(0, Math.min(1, (x - 430) / 780)); }

// ---------- audio (synthesized, lazy) ----------
let AC = null;
function audio() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
  if (AC && AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(f, d, type, gain, slide) {
  const ac = audio(); if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type || 'sine'; o.frequency.value = f;
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), ac.currentTime + d);
  g.gain.setValueAtTime(gain || 0.08, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + d);
  o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + d);
}
const sfx = {
  cast: () => tone(520, 0.25, 'sine', 0.05, 420),
  splash: () => tone(210, 0.18, 'triangle', 0.09, -120),
  bite: () => { tone(880, 0.09, 'square', 0.04); setTimeout(() => tone(1174, 0.12, 'square', 0.04), 90); },
  reel: () => tone(1400 + rnd() * 500, 0.03, 'square', 0.015),
  snap: () => tone(160, 0.3, 'sawtooth', 0.09, -110),
  coin: () => { tone(988, 0.08, 'square', 0.045); setTimeout(() => tone(1319, 0.16, 'square', 0.045), 80); },
  buy: () => tone(659, 0.14, 'triangle', 0.07, 180),
};

// ---------- gameplay ----------
function startCharge() {
  if (S.mode !== 'idle') return;
  S.mode = 'charge'; S.power = 0; S.powerDir = 1;
}
function releaseCast() {
  if (S.mode !== 'charge') return;
  const reach = 0.62 + S.gear.rod * 0.14;
  const tx = 470 + S.power * 720 * reach;
  S.bob = { x: ROD_TIP.x, y: ROD_TIP.y, vx: (tx - ROD_TIP.x) / 0.85, vy: -330, depth: 0 };
  S.mode = 'fly'; sfx.cast();
}
function landBobber() {
  S.bob.y = WATER_Y + 6 + S.bob.depth * 150;
  S.mode = 'wait';
  S.waitT = rr(1.6, 4.2) * (S.gear.bait ? 0.55 : 1);
  ripple(S.bob.x, S.bob.y); sfx.splash();
  say(S.bob.depth < 0.3 ? 'Shallows… sprat country.' : S.bob.depth < 0.65 ? 'Mid-water. Something will come.' : 'Deep water. Big shadows here.');
}
function chooseFish() {
  const d = S.bob.depth, h = S.dayT;
  let best = null, bestScore = -1;
  for (const sp of SPECIES) {
    let score = 1.6 - Math.abs(sp.depth - d) * 2.2 - Math.abs(sp.hour - h) * 1.1;
    if (S.gear.lure && sp.price >= 55) score += 0.55;
    score += rnd() * 0.9;
    if (score > bestScore) { bestScore = score; best = sp; }
  }
  const kg = rr(best.kg[0], best.kg[1]);
  return { sp: best, kg, value: Math.round(best.price * (0.55 + kg / best.kg[1] * 0.9)) };
}
function strike() {
  if (S.mode === 'bite') {
    S.mode = 'reel'; S.tension = 0.25; S.reelDist = 1;
    S.surgeT = rr(0.7, 1.6); S.surge = 0;
    say('Hooked! Reel gently — ease off when it surges.');
  } else if (S.mode === 'wait') {
    S.mode = 'idle'; say('Too soon — you scared it off.');
  }
}
function landFish() {
  const f = S.fish;
  S.caught++; S.coins += f.value; S.earned += f.value;
  S.lastCatch = f;
  S.log.unshift({ day: S.day, name: f.sp.name, kg: f.kg, value: f.value });
  S.mode = 'caught'; sfx.coin();
  splash(S.bob.x, WATER_Y + 4, 26);
}
function loseFish(why) {
  S.mode = 'idle'; S.fish = null; sfx.snap();
  say(why);
}
function ripple(x, y) { S.ripples.push({ x, y, r: 4, a: 0.7 }); }
function splash(x, y, n) {
  for (let i = 0; i < n; i++) S.splashes.push({ x, y, vx: rr(-90, 90), vy: rr(-210, -60), life: rr(0.3, 0.7) });
}
function buy(i) {
  const g = GEAR[i];
  if (S.gear[g.id]) { say(g.name + ' already yours.'); return; }
  if (S.coins < g.cost) { say('Not enough coins for ' + g.name + '.'); return; }
  S.coins -= g.cost; S.gear[g.id] = 1; sfx.buy();
  say(g.name + ' bought! ' + g.desc + '.');
}
function nextDay() {
  S.day++; S.dayT = 0; S.mode = 'idle'; S.fish = null;
  say('Day ' + S.day + ' — the lanterns are lit again.');
}

// ---------- update ----------
function update(dt) {
  S.t += dt;
  if (S.msgT > 0) S.msgT -= dt;
  if (!SHOT && S.mode !== 'shop' && S.mode !== 'dayend') {
    S.dayT += dt / 240; // a day lasts four minutes
    if (S.dayT >= 1) { S.dayT = 1; S.mode = 'dayend'; }
  }
  for (const b of S.birds) { b.x += dt * 14 * b.s; if (b.x > W + 40) { b.x = -40; b.y = rr(40, 170); } }
  S.ripples = S.ripples.filter(r => (r.r += dt * 46, r.a -= dt * 0.55, r.a > 0));
  S.splashes = S.splashes.filter(p => (p.x += p.vx * dt, p.y += p.vy * dt, p.vy += 620 * dt, p.life -= dt, p.life > 0));

  if (S.mode === 'charge') {
    S.power += S.powerDir * dt * 0.85;
    if (S.power > 1) { S.power = 1; S.powerDir = -1; }
    if (S.power < 0) { S.power = 0; S.powerDir = 1; }
  } else if (S.mode === 'fly') {
    S.bob.x += S.bob.vx * dt; S.bob.y += S.bob.vy * dt; S.bob.vy += 780 * dt;
    S.bob.depth = depthAt(S.bob.x);
    if (S.bob.vy > 0 && S.bob.y >= WATER_Y + 6 + S.bob.depth * 150) landBobber();
  } else if (S.mode === 'wait') {
    S.waitT -= dt;
    if (rnd() < dt * 0.5) ripple(S.bob.x + rr(-26, 26), S.bob.y + rr(-4, 8));
    if (S.waitT <= 0) {
      S.fish = chooseFish(); S.mode = 'bite'; S.biteT = 0.85;
      ripple(S.bob.x, S.bob.y); sfx.bite(); say('Bite! Strike now!');
    }
  } else if (S.mode === 'bite') {
    S.biteT -= dt;
    if (S.biteT <= 0) { S.mode = 'idle'; S.fish = null; say('It slipped the hook…'); }
  } else if (S.mode === 'reel') {
    S.surgeT -= dt;
    if (S.surgeT <= 0) { S.surge = S.surge ? 0 : 1; S.surgeT = S.surge ? rr(0.6, 1.3) : rr(0.8, 1.8); }
    const fight = S.fish.sp.fight;
    const limit = 1 + S.gear.line * 0.35;
    if (S.holding) {
      S.reelDist -= dt * (S.surge ? 0.05 : 0.24);
      S.tension += dt * (S.surge ? 0.85 : 0.34) * (0.6 + fight * 0.7);
      if (rnd() < dt * 9) sfx.reel();
    } else {
      S.tension -= dt * 0.55;
      S.reelDist += dt * (S.surge ? 0.1 * fight : 0.015);
    }
    S.tension = Math.max(0, S.tension);
    S.bob.x = 470 + S.reelDist * (S.bob.depth * 720 + 60);
    if (rnd() < dt * 6) splash(S.bob.x, WATER_Y + 6, 3);
    if (S.tension >= limit) loseFish('Snap! The line gave way.');
    else if (S.reelDist <= 0.02) landFish();
    else if (S.reelDist > 1.25) loseFish('It ran to deep water and was gone.');
  }
}

// ---------- drawing helpers ----------
function lerp(a, b, t) { return a + (b - a) * t; }
function mix(c1, c2, t) { return [0, 1, 2].map(i => Math.round(lerp(c1[i], c2[i], t))); }
function rgb(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (a == null ? 1 : a) + ')'; }
// sky stops: dawn, morning, noon, afternoon, dusk
const SKY = [
  { top: [58, 62, 110], mid: [232, 150, 105], bot: [250, 205, 150], sun: [255, 190, 110] },
  { top: [74, 140, 205], mid: [150, 200, 235], bot: [215, 238, 245], sun: [255, 236, 170] },
  { top: [52, 130, 215], mid: [130, 195, 240], bot: [205, 240, 248], sun: [255, 250, 205] },
  { top: [70, 110, 190], mid: [240, 170, 120], bot: [250, 215, 160], sun: [255, 205, 120] },
  { top: [38, 36, 84], mid: [150, 80, 120], bot: [235, 140, 110], sun: [255, 150, 95] },
];
function skyAt(t) {
  const x = Math.min(0.999, Math.max(0, t)) * (SKY.length - 1);
  const i = Math.floor(x), f = x - i, a = SKY[i], b = SKY[i + 1];
  return { top: mix(a.top, b.top, f), mid: mix(a.mid, b.mid, f), bot: mix(a.bot, b.bot, f), sun: mix(a.sun, b.sun, f) };
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size, color, align, weight) {
  ctx.font = (weight || 600) + ' ' + size + 'px Georgia, "Times New Roman", serif';
  ctx.textAlign = align || 'left'; ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function drawSky() {
  const s = skyAt(S.dayT);
  const g = ctx.createLinearGradient(0, 0, 0, WATER_Y);
  g.addColorStop(0, rgb(s.top)); g.addColorStop(0.62, rgb(s.mid)); g.addColorStop(1, rgb(s.bot));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, WATER_Y);
  // sun travels an arc
  const sx = lerp(180, 1120, S.dayT), sy = 360 - Math.sin(S.dayT * Math.PI) * 265;
  const glow = ctx.createRadialGradient(sx, sy, 8, sx, sy, 150);
  glow.addColorStop(0, rgb(s.sun, 0.95)); glow.addColorStop(0.25, rgb(s.sun, 0.45)); glow.addColorStop(1, rgb(s.sun, 0));
  ctx.fillStyle = glow; ctx.fillRect(sx - 160, sy - 160, 320, 320);
  ctx.fillStyle = rgb(s.sun); ctx.beginPath(); ctx.arc(sx, sy, 34, 0, 7); ctx.fill();
  // far hills + lighthouse
  ctx.fillStyle = 'rgba(46,64,92,0.55)';
  ctx.beginPath(); ctx.moveTo(0, WATER_Y);
  for (let x = 0; x <= W; x += 80) ctx.lineTo(x, WATER_Y - 46 - Math.sin(x * 0.006 + 2) * 34 - Math.sin(x * 0.017) * 12);
  ctx.lineTo(W, WATER_Y); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e8e2d4'; ctx.fillRect(1158, WATER_Y - 128, 22, 92);
  ctx.fillStyle = '#b8452f'; ctx.fillRect(1158, WATER_Y - 104, 22, 16); ctx.fillRect(1158, WATER_Y - 72, 22, 16);
  ctx.fillStyle = '#33404f'; ctx.beginPath(); ctx.moveTo(1152, WATER_Y - 128); ctx.lineTo(1169, WATER_Y - 148); ctx.lineTo(1186, WATER_Y - 128); ctx.closePath(); ctx.fill();
  if (S.dayT > 0.72 || S.dayT < 0.12) {
    const beam = ctx.createLinearGradient(1169, WATER_Y - 138, 760, WATER_Y - 60);
    beam.addColorStop(0, 'rgba(255,240,180,0.35)'); beam.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = beam;
    ctx.beginPath(); ctx.moveTo(1169, WATER_Y - 138); ctx.lineTo(750, WATER_Y - 96); ctx.lineTo(750, WATER_Y - 18); ctx.closePath(); ctx.fill();
  }
  // birds
  ctx.strokeStyle = 'rgba(30,40,60,0.75)'; ctx.lineWidth = 2;
  for (const b of S.birds) {
    const f = Math.sin(S.t * 7 + b.ph) * 5 * b.s;
    ctx.beginPath();
    ctx.moveTo(b.x - 11 * b.s, b.y + f); ctx.quadraticCurveTo(b.x, b.y - 5 * b.s, b.x + 2, b.y);
    ctx.quadraticCurveTo(b.x + 6, b.y - 5 * b.s, b.x + 15 * b.s, b.y + f);
    ctx.stroke();
  }
}

function drawWater() {
  const s = skyAt(S.dayT);
  const g = ctx.createLinearGradient(0, WATER_Y, 0, H);
  g.addColorStop(0, rgb(mix(s.mid, [24, 84, 110], 0.55)));
  g.addColorStop(0.35, '#17506e'); g.addColorStop(1, '#0a2c44');
  ctx.fillStyle = g; ctx.fillRect(0, WATER_Y, W, H - WATER_Y);
  // sun glitter path
  const sx = lerp(180, 1120, S.dayT);
  for (let i = 0; i < 46; i++) {
    const y = WATER_Y + 8 + i * 6.2;
    const wob = Math.sin(S.t * 2.2 + i * 1.7) * (10 + i * 0.9);
    ctx.fillStyle = rgb(s.sun, Math.max(0, 0.34 - i * 0.006));
    ctx.fillRect(sx + wob - 26 - i * 1.4, y, 52 + i * 2.8, 2.4);
  }
  // wave strokes
  ctx.strokeStyle = 'rgba(220,240,250,0.28)'; ctx.lineWidth = 2;
  for (let row = 0; row < 7; row++) {
    ctx.beginPath();
    for (let x = 0; x <= W; x += 26) {
      const y = WATER_Y + 16 + row * 38 + Math.sin(x * 0.02 + S.t * (1.1 + row * 0.14) + row * 2.4) * 3.4;
      x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // depth zone labels
  ctx.font = '600 15px Georgia, serif'; ctx.fillStyle = 'rgba(230,245,252,0.55)'; ctx.textAlign = 'center';
  ctx.fillText('shallows', 560, H - 18); ctx.fillText('mid-water', 820, H - 18); ctx.fillText('the deep', 1100, H - 18);
  // fish shadows drifting at their depths
  for (let i = 0; i < 9; i++) {
    const sp = SPECIES[i % SPECIES.length];
    const fx = ((S.t * (9 + i * 2.4) + i * 190) % (W + 160)) - 80;
    const fy = WATER_Y + 44 + sp.depth * 190 + Math.sin(S.t + i * 2) * 5;
    ctx.fillStyle = 'rgba(8,30,48,0.4)';
    ctx.beginPath(); ctx.ellipse(fx, fy, sp.len * 0.42, sp.len * 0.13, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(fx - sp.len * 0.4, fy); ctx.lineTo(fx - sp.len * 0.62, fy - sp.len * 0.16);
    ctx.lineTo(fx - sp.len * 0.62, fy + sp.len * 0.16); ctx.closePath(); ctx.fill();
  }
  for (const r of S.ripples) {
    ctx.strokeStyle = 'rgba(235,248,255,' + r.a + ')'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.32, 0, 0, 7); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(240,250,255,0.9)';
  for (const p of S.splashes) { ctx.beginPath(); ctx.arc(p.x, p.y, 2.4, 0, 7); ctx.fill(); }
}

function drawPier() {
  // posts
  ctx.fillStyle = '#5d4230';
  for (const x of [70, 180, 292]) ctx.fillRect(x, 396, 20, 240);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (const x of [70, 180, 292]) ctx.fillRect(x, 470, 20, 166);
  // planks
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = i % 2 ? '#8a6547' : '#7c5a3e';
    ctx.fillRect(28 + i * 42, 384, 40, 15);
  }
  ctx.fillStyle = '#6b4c34'; ctx.fillRect(24, 399, 384, 9);
  // lantern posts with warm glow at dawn/dusk
  for (const x of [86, 332]) {
    ctx.fillStyle = '#4c3626'; ctx.fillRect(x, 292, 7, 94);
    const lit = S.dayT < 0.22 || S.dayT > 0.66;
    if (lit) {
      const gl = ctx.createRadialGradient(x + 3, 282, 4, x + 3, 282, 74);
      gl.addColorStop(0, 'rgba(255,196,96,0.85)'); gl.addColorStop(1, 'rgba(255,196,96,0)');
      ctx.fillStyle = gl; ctx.fillRect(x - 72, 208, 150, 150);
    }
    ctx.fillStyle = lit ? '#ffd98a' : '#cfd6d2';
    roundRect(x - 6, 270, 19, 24, 5); ctx.fill();
    ctx.fillStyle = '#3c2c1e'; ctx.fillRect(x - 8, 264, 23, 7);
  }
  // crates, bucket, coiled rope
  ctx.fillStyle = '#966f4b'; ctx.fillRect(120, 344, 44, 40);
  ctx.strokeStyle = '#6f4f32'; ctx.lineWidth = 3; ctx.strokeRect(120, 344, 44, 40);
  ctx.beginPath(); ctx.moveTo(120, 344); ctx.lineTo(164, 384); ctx.moveTo(164, 344); ctx.lineTo(120, 384); ctx.stroke();
  ctx.fillStyle = '#7d8b93'; ctx.beginPath(); ctx.moveTo(238, 352); ctx.lineTo(272, 352); ctx.lineTo(266, 384); ctx.lineTo(244, 384); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#c9b18a'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.ellipse(206, 380, 22, 6, 0, 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(206, 376, 15, 4.4, 0, 0, 7); ctx.stroke();
}

function drawAngler() {
  const x = 330, y = 384; // feet on pier
  const lean = S.mode === 'charge' ? -S.power * 0.16 : S.mode === 'reel' ? 0.1 + S.tension * 0.06 : 0.03;
  ctx.save(); ctx.translate(x, y); ctx.rotate(lean);
  // legs + boots
  ctx.fillStyle = '#33506b'; ctx.fillRect(-13, -58, 11, 52); ctx.fillRect(3, -58, 11, 52);
  ctx.fillStyle = '#2c2c30'; ctx.fillRect(-16, -8, 17, 8); ctx.fillRect(2, -8, 17, 8);
  // coat
  ctx.fillStyle = '#c25e3a';
  ctx.beginPath(); ctx.moveTo(-17, -58); ctx.lineTo(-14, -116); ctx.quadraticCurveTo(0, -126, 15, -116);
  ctx.lineTo(18, -58); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#a34c2d'; ctx.fillRect(-17, -66, 35, 7);
  // head + hat
  ctx.fillStyle = '#e8b48c'; ctx.beginPath(); ctx.arc(1, -132, 13, 0, 7); ctx.fill();
  ctx.fillStyle = '#e3c169'; ctx.beginPath(); ctx.ellipse(1, -141, 24, 6, 0, 0, 7); ctx.fill();
  ctx.fillRect(-12, -156, 26, 15);
  ctx.fillStyle = '#b8452f'; ctx.fillRect(-12, -145, 26, 5);
  // arm to rod grip
  ctx.strokeStyle = '#c25e3a'; ctx.lineWidth = 10; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(10, -108); ctx.lineTo(38, -88); ctx.stroke();
  ctx.restore();
  // rod (bends with tension / charge)
  const bend = S.mode === 'charge' ? S.power * 46 : S.mode === 'reel' ? 18 + S.tension * 44 : 8;
  const grip = { x: x + 40, y: y - 88 };
  ROD_TIP.x = grip.x + 118 - bend * 0.55;
  ROD_TIP.y = grip.y - 104 + bend * 0.8;
  ctx.strokeStyle = '#4a3423'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(grip.x - 16, grip.y + 12);
  ctx.quadraticCurveTo(grip.x + 66, grip.y - 66 + bend * 0.4, ROD_TIP.x, ROD_TIP.y); ctx.stroke();
  ctx.fillStyle = '#8d99a3'; ctx.beginPath(); ctx.arc(grip.x + 6, grip.y + 6, 7, 0, 7); ctx.fill();
}

function drawLine() {
  if (S.mode === 'idle' || S.mode === 'caught' || S.mode === 'shop' || S.mode === 'dayend') return;
  const bx = S.bob.x, by = S.bob.y + (S.mode === 'wait' || S.mode === 'bite' ? Math.sin(S.t * 3.1) * 3 : 0);
  ctx.strokeStyle = 'rgba(245,250,252,0.85)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(ROD_TIP.x, ROD_TIP.y);
  const sag = S.mode === 'reel' ? 6 : 42;
  ctx.quadraticCurveTo((ROD_TIP.x + bx) / 2, Math.max(ROD_TIP.y, by) + sag, bx, by);
  ctx.stroke();
  // bobber
  const dip = S.mode === 'bite' ? 7 + Math.sin(S.t * 26) * 3 : 0;
  ctx.fillStyle = '#e8e2d4'; ctx.beginPath(); ctx.arc(bx, by + dip, 7, 0, 7); ctx.fill();
  ctx.fillStyle = '#d64533'; ctx.beginPath(); ctx.arc(bx, by + dip, 7, Math.PI, 0); ctx.fill();
  ctx.fillRect(bx - 1.4, by - 13 + dip, 2.8, 8);
  if (S.mode === 'reel' && S.fish) drawFishAt(bx + 26, by + 20, S.fish.sp, 1, Math.sin(S.t * 9) * 0.35);
  if (S.mode === 'bite') {
    text('!', bx, by - 26, 34, '#ffd34d', 'center', 800);
  }
}

function drawFishAt(x, y, sp, scale, rot) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.scale(scale || 1, scale || 1);
  const L = sp.len;
  const body = ctx.createLinearGradient(0, -L * 0.22, 0, L * 0.22);
  body.addColorStop(0, 'hsl(' + sp.hue + ',72%,62%)');
  body.addColorStop(0.55, 'hsl(' + sp.hue + ',65%,46%)');
  body.addColorStop(1, 'hsl(' + sp.hue + ',60%,30%)');
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.ellipse(0, 0, L * 0.5, L * 0.21, 0, 0, 7); ctx.fill();
  // tail + fins
  ctx.fillStyle = 'hsla(' + sp.hue + ',70%,40%,0.9)';
  ctx.beginPath(); ctx.moveTo(-L * 0.46, 0); ctx.lineTo(-L * 0.72, -L * 0.24); ctx.lineTo(-L * 0.66, 0);
  ctx.lineTo(-L * 0.72, L * 0.24); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-L * 0.05, -L * 0.18); ctx.quadraticCurveTo(L * 0.12, -L * 0.42, L * 0.3, -L * 0.16);
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(L * 0.08, L * 0.12); ctx.quadraticCurveTo(L * 0.22, L * 0.34, L * 0.34, L * 0.14);
  ctx.closePath(); ctx.fill();
  // scale arcs + gill + eye
  ctx.strokeStyle = 'hsla(' + sp.hue + ',80%,78%,0.55)'; ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath(); ctx.arc(-L * 0.18 + i * L * 0.16, 0, L * 0.13, -1.1, 1.1); ctx.stroke();
  }
  ctx.strokeStyle = 'hsla(' + sp.hue + ',60%,24%,0.8)';
  ctx.beginPath(); ctx.arc(L * 0.3, 0, L * 0.15, -1.25, 1.25); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(L * 0.36, -L * 0.06, L * 0.055, 0, 7); ctx.fill();
  ctx.fillStyle = '#14202c'; ctx.beginPath(); ctx.arc(L * 0.38, -L * 0.06, L * 0.03, 0, 7); ctx.fill();
  ctx.restore();
}

function panel(x, y, w, h, alpha) {
  ctx.fillStyle = 'rgba(10,24,40,' + (alpha == null ? 0.72 : alpha) + ')';
  roundRect(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,220,160,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
}

function drawHUD() {
  panel(18, 16, 430, 86);
  text('LANTERN TIDE', 38, 52, 30, '#ffd98a', 'left', 800);
  text('Day ' + S.day + '   ·   ' + S.coins + ' coins   ·   ' + S.caught + ' caught', 38, 84, 19, '#e8f2f8');
  // day arc
  ctx.strokeStyle = 'rgba(255,220,160,0.4)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(392, 78, 34, Math.PI, 0); ctx.stroke();
  const a = Math.PI + S.dayT * Math.PI;
  ctx.fillStyle = '#ffd34d';
  ctx.beginPath(); ctx.arc(392 + Math.cos(a) * 34, 78 + Math.sin(a) * 34, 6, 0, 7); ctx.fill();
  text(S.dayT < 0.18 ? 'dawn' : S.dayT < 0.42 ? 'morning' : S.dayT < 0.6 ? 'midday' : S.dayT < 0.84 ? 'afternoon' : 'dusk',
    392, 96, 14, '#cfe2ee', 'center');

  // catch log (right)
  panel(982, 16, 280, 196);
  text('CATCH LOG', 1002, 46, 19, '#ffd98a', 'left', 800);
  if (!S.log.length) text('Nothing yet — cast!', 1002, 78, 16, '#b9cfdd');
  S.log.slice(0, 6).forEach((e, i) => {
    const y = 78 + i * 22;
    text(e.name, 1002, y, 16, '#eef6fb');
    text(e.kg.toFixed(2) + ' kg', 1168, y, 15, '#b9cfdd', 'right');
    text('+' + e.value, 1242, y, 15, '#ffd34d', 'right', 700);
  });
  text('Day total earned: ' + S.earned, 1002, 202, 15, '#cfe2ee');

  // context prompt / message
  let prompt = '';
  if (S.mode === 'idle') prompt = 'Hold SPACE / mouse to charge your cast · B = stall';
  else if (S.mode === 'charge') prompt = 'Release to cast — further is deeper';
  else if (S.mode === 'wait') prompt = 'Watch the bobber…';
  else if (S.mode === 'bite') prompt = 'STRIKE! Press SPACE / click!';
  else if (S.mode === 'reel') prompt = S.surge ? 'It surges — EASE OFF!' : 'Hold to reel it in';
  else if (S.mode === 'caught') prompt = 'Press SPACE to cast again · B = stall';
  panel(340, 640, 600, 58);
  text(S.msgT > 0 && S.msg ? S.msg : prompt, 640, 677, 21,
    S.mode === 'bite' ? '#ffd34d' : '#f2f7fb', 'center', S.mode === 'bite' ? 800 : 600);

  if (S.mode === 'charge') {
    panel(490, 560, 300, 34);
    ctx.fillStyle = '#22384e'; roundRect(502, 570, 276, 14, 7); ctx.fill();
    const pg = ctx.createLinearGradient(502, 0, 778, 0);
    pg.addColorStop(0, '#7fd08a'); pg.addColorStop(0.6, '#ffd34d'); pg.addColorStop(1, '#e2603f');
    ctx.fillStyle = pg; roundRect(502, 570, 276 * S.power, 14, 7); ctx.fill();
    text('CAST', 640, 556, 15, '#ffe9bd', 'center', 800);
  }
  if (S.mode === 'reel') {
    panel(490, 548, 300, 46);
    text('LINE TENSION', 640, 566, 14, '#ffe9bd', 'center', 800);
    ctx.fillStyle = '#22384e'; roundRect(502, 574, 276, 13, 6); ctx.fill();
    const frac = Math.min(1, S.tension / (1 + S.gear.line * 0.35));
    ctx.fillStyle = frac > 0.78 ? '#e64533' : frac > 0.52 ? '#ffb13d' : '#7fd08a';
    roundRect(502, 574, 276 * frac, 13, 6); ctx.fill();
  }
}

function drawCaught() {
  const f = S.lastCatch; if (!f) return;
  panel(390, 150, 500, 300, 0.88);
  text('CAUGHT!', 640, 205, 36, '#ffd34d', 'center', 800);
  drawFishAt(640, 292, f.sp, 1.5, Math.sin(S.t * 2.4) * 0.06);
  text(f.sp.name, 640, 392, 30, '#ffffff', 'center', 800);
  text(f.kg.toFixed(2) + ' kg   ·   sold for ' + f.value + ' coins', 640, 426, 20, '#cfe2ee', 'center');
}

function drawShop() {
  ctx.fillStyle = 'rgba(6,16,28,0.62)'; ctx.fillRect(0, 0, W, H);
  panel(340, 120, 600, 470, 0.94);
  // stall awning
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = i % 2 ? '#e8e2d4' : '#b8452f';
    ctx.beginPath();
    ctx.moveTo(340 + i * 60, 120); ctx.lineTo(400 + i * 60, 120);
    ctx.lineTo(392 + i * 60, 152); ctx.lineTo(348 + i * 60, 152); ctx.closePath(); ctx.fill();
  }
  text('THE LANTERN STALL', 640, 198, 32, '#ffd98a', 'center', 800);
  text('You have ' + S.coins + ' coins · press 1–4 or click · B / Esc to leave', 640, 228, 17, '#cfe2ee', 'center');
  GEAR.forEach((g, i) => {
    const y = 252 + i * 78;
    const owned = S.gear[g.id];
    ctx.fillStyle = owned ? 'rgba(90,140,90,0.35)' : 'rgba(255,255,255,0.07)';
    roundRect(376, y, 528, 64, 12); ctx.fill();
    text((i + 1) + '. ' + g.name, 398, y + 28, 22, '#ffffff', 'left', 700);
    text(g.desc, 398, y + 52, 16, '#b9cfdd');
    text(owned ? 'OWNED' : g.cost + ' coins', 882, y + 40, 20,
      owned ? '#9fe8a8' : S.coins >= g.cost ? '#ffd34d' : '#e88a7a', 'right', 800);
  });
  if (S.msgT > 0 && S.msg) text(S.msg, 640, 578, 18, '#ffe9bd', 'center');
}

function drawDayEnd() {
  ctx.fillStyle = 'rgba(6,14,30,0.66)'; ctx.fillRect(0, 0, W, H);
  panel(390, 170, 500, 360, 0.94);
  text('DUSK — DAY ' + S.day + ' DONE', 640, 238, 34, '#ffd98a', 'center', 800);
  text(S.caught + ' fish caught', 640, 300, 24, '#ffffff', 'center');
  text(S.earned + ' coins earned all told', 640, 340, 22, '#cfe2ee', 'center');
  const best = S.log.slice().sort((a, b) => b.value - a.value)[0];
  if (best) text('Best: ' + best.name + ' (' + best.kg.toFixed(2) + ' kg, ' + best.value + ' coins)', 640, 384, 19, '#ffe9bd', 'center');
  text('Press SPACE for day ' + (S.day + 1), 640, 462, 21, '#ffd34d', 'center', 700);
}

function draw() {
  drawSky(); drawWater(); drawPier(); drawAngler(); drawLine();
  drawHUD();
  if (S.mode === 'caught') drawCaught();
  if (S.mode === 'shop') drawShop();
  if (S.mode === 'dayend') drawDayEnd();
}

// ---------- input ----------
function press() {
  audio();
  if (S.mode === 'idle') startCharge();
  else if (S.mode === 'wait' || S.mode === 'bite') strike();
  else if (S.mode === 'caught') { S.mode = 'idle'; startCharge(); }
  else if (S.mode === 'dayend') nextDay();
}
function release() { if (S.mode === 'charge') releaseCast(); }
addEventListener('keydown', e => {
  if (e.repeat) return;
  if (e.code === 'Space') { e.preventDefault(); S.holding = true; press(); }
  else if (e.code === 'KeyB' || e.code === 'Escape') {
    if (S.mode === 'shop') S.mode = 'idle';
    else if (S.mode === 'idle' || S.mode === 'caught') S.mode = 'shop';
  } else if (S.mode === 'shop' && /^Digit[1-4]$/.test(e.code)) buy(+e.code.slice(5) - 1);
});
addEventListener('keyup', e => {
  if (e.code === 'Space') { S.holding = false; release(); }
});
cv.addEventListener('pointerdown', e => {
  audio();
  const r = cv.getBoundingClientRect();
  const x = (e.clientX - r.left) * W / r.width, y = (e.clientY - r.top) * H / r.height;
  if (S.mode === 'shop') {
    GEAR.forEach((g, i) => { if (x > 376 && x < 904 && y > 252 + i * 78 && y < 316 + i * 78) buy(i); });
    return;
  }
  S.holding = true; press();
});
addEventListener('pointerup', () => { S.holding = false; release(); });

// ---------- screenshot staging (real game state, posed) ----------
function stage(shot) {
  S.dayT = 0.08; S.coins = 186; S.caught = 5; S.earned = 214;
  S.log = [
    { day: 1, name: 'Lantern Koi', kg: 1.84, value: 52 },
    { day: 1, name: 'Copper Bream', kg: 1.22, value: 31 },
    { day: 1, name: 'Reed Perch', kg: 0.74, value: 19 },
    { day: 1, name: 'Ember Sprat', kg: 0.21, value: 7 },
    { day: 1, name: 'Glass Minnow', kg: 0.16, value: 6 },
  ];
  if (shot === 'cover') {
    S.dayT = 0.86; S.mode = 'reel';
    S.fish = { sp: SPECIES[4], kg: 1.84, value: 52 };
    S.bob = { x: 880, y: WATER_Y + 70, depth: 0.62 };
    S.tension = 0.55; S.surge = 1; S.reelDist = 0.62; S.msg = ''; S.msgT = 0;
  } else if (shot === 'reel') {
    S.dayT = 0.34; S.mode = 'reel';
    S.fish = { sp: SPECIES[5], kg: 2.9, value: 44 };
    S.bob = { x: 940, y: WATER_Y + 92, depth: 0.7 };
    S.tension = 0.72; S.surge = 1; S.reelDist = 0.7; S.msg = ''; S.msgT = 0;
  } else if (shot === 'catch') {
    S.dayT = 0.52; S.mode = 'caught';
    S.lastCatch = { sp: SPECIES[7], kg: 1.47, value: 78 };
    S.msg = ''; S.msgT = 0;
  } else if (shot === 'shop') {
    S.dayT = 0.78; S.mode = 'shop';
    S.gear = { rod: 1, line: 0, lure: 0, bait: 1 };
    S.msg = ''; S.msgT = 0;
  }
  for (let i = 0; i < 14; i++) ripple(rr(480, 1180), WATER_Y + rr(10, 130));
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (SHOT) { S.t += dt; } else update(dt);
  draw();
  requestAnimationFrame(frame);
}
if (SHOT) stage(SHOT);
draw();
requestAnimationFrame(frame);
