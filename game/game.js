/* Floodlight Final · 灯光决赛
 * A 5v5 night derby under dying floodlights. Three minutes, one cup.
 * Every goal lights a lamp and buys the night thirty more seconds of light.
 * Original code, canvas only, no network, sounds synthesized with WebAudio.
 */
'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const W = 1280, H = 720;
const HUD_H = 62;
const PITCH = { x: 44, y: 96, w: 1192, h: 560 };
const GOAL_MOUTH = 150;          // goal mouth height
const GOAL_DEPTH = 30;
const MATCH_SECONDS = 180;       // a 3 minute derby
const HOME_NAME = 'FLOODLIGHT';
const AWAY_NAME = 'RIVALS';
const HOME_KIT = '#f7c948';      // gold
const HOME_TRIM = '#8a6d1d';
const AWAY_KIT = '#3fb7ef';      // sky blue
const AWAY_TRIM = '#155a7d';
const GOAL_LINES = [
  '金黄闪电！一脚世界波！',
  '灯光又亮了一盏！这球太漂亮了！',
  '看台沸腾了！这就是德比！',
  '门将毫无办法！直挂死角！',
  '全场起立！今夜属于金黄！',
];

const params = new URLSearchParams(location.search);
const shotMode = params.get('shot') || '';
const FROZEN = shotMode === 'start' || shotMode === 'play' || shotMode === 'goal' || shotMode === 'end';

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }
function fmtClock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

/* ---------------- state ---------------- */

const state = {
  phase: 'title',           // title | play | goal | fulltime
  scoreHome: 0,
  scoreAway: 0,
  timeLeft: MATCH_SECONDS,
  lampsLit: 0,              // lamps relit by goals (0..5)
  banner: null,             // { text, sub, until }
  bannerAt: 0,
  controlled: 4,            // index into players (home forward)
  stamina: 100,
  possession: 'home',       // who last touched the ball
  possHome: 0, possAway: 0,
  shotsHome: 0, shotsAway: 0,
  savesHome: 0, savesAway: 0,
  goalFlash: 0,             // 0..1 lamp flare after a goal
  whistleAt: 0,
  lastTick: 0,
  kickoffTimer: 0,
  kickoffHold: 0,           // seconds after a kickoff during which the AI lays off instead of charging
  settleTimer: 0,           // seconds after a kickoff when the defence presses at full tilt and nobody sprints off the spot with the ball
  kickoffTaker: -1,         // who took the kickoff — they lay the ball off within half a second, human or AI
  autoLayoff: 0,            // countdown to that forced lay-off
  commentIndex: 0,
};

const ball = {
  x: W / 2, y: (PITCH.y + PITCH.h / 2),
  vx: 0, vy: 0, z: 0, vz: 0, // z = height off the ground for rising shots
  carrier: -1,              // player index dribbling, or -1 when free
  trail: [],
};

function makePlayer(team, role, num, x, y) {
  return {
    team, role, num,
    x, y, vx: 0, vy: 0,
    homeX: x, homeY: y,
    speed: role === 'FW' ? 235 : role === 'MF' ? 225 : role === 'DF' ? 215 : 200,
    kickCooldown: 0,
    passCooldown: 0,
    press: 0,
  };
}

const midY = PITCH.y + PITCH.h / 2;
const players = [
  makePlayer(0, 'GK', 1, PITCH.x + 42, midY),
  makePlayer(0, 'DF', 2, PITCH.x + 230, midY - 150),
  makePlayer(0, 'DF', 3, PITCH.x + 230, midY + 150),
  makePlayer(0, 'MF', 8, PITCH.x + 470, midY),
  makePlayer(0, 'FW', 9, PITCH.x + 660, midY - 60),
  makePlayer(1, 'GK', 1, PITCH.x + PITCH.w - 42, midY),
  makePlayer(1, 'DF', 4, PITCH.x + PITCH.w - 230, midY - 150),
  makePlayer(1, 'DF', 5, PITCH.x + PITCH.w - 230, midY + 150),
  makePlayer(1, 'MF', 7, PITCH.x + PITCH.w - 470, midY),
  makePlayer(1, 'FW', 10, PITCH.x + PITCH.w - 660, midY + 60),
];

/* ---------------- sound: synthesized crowd and whistle ---------------- */

let audioCtx = null;
function ensureAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; }
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function playCheer() {
  const ac = ensureAudio();
  if (!ac) return;
  const dur = 2.2;
  const buffer = ac.createBuffer(1, ac.sampleRate * dur, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    const t = i / ac.sampleRate;
    const env = Math.min(1, t * 6) * Math.pow(1 - t / dur, 1.4);
    data[i] = (Math.random() * 2 - 1) * env * 0.5;
  }
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 900;
  filter.Q.value = 0.6;
  const gain = ac.createGain();
  gain.gain.value = 0.55;
  src.connect(filter).connect(gain).connect(ac.destination);
  src.start();
  // a rising "oooh" underneath: three detuned triangle voices
  [392, 494, 587].forEach((f, i) => {
    const o = ac.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(f * 0.9, ac.currentTime);
    o.frequency.linearRampToValueAtTime(f * 1.12, ac.currentTime + 1.1);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, ac.currentTime);
    g.gain.linearRampToValueAtTime(0.07, ac.currentTime + 0.25);
    g.gain.linearRampToValueAtTime(0.0001, ac.currentTime + 2.0);
    o.connect(g).connect(ac.destination);
    o.start(ac.currentTime + i * 0.05);
    o.stop(ac.currentTime + 2.1);
  });
}

function playWhistle(blasts) {
  const ac = ensureAudio();
  if (!ac) return;
  const now = ac.currentTime;
  for (let b = 0; b < blasts; b++) {
    const t0 = now + b * 0.45;
    const o = ac.createOscillator();
    o.type = 'square';
    o.frequency.value = 2350;
    const trem = ac.createOscillator();
    trem.frequency.value = 28;
    const tremGain = ac.createGain();
    tremGain.gain.value = 180;
    trem.connect(tremGain).connect(o.frequency);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.06, t0 + 0.03);
    g.gain.setValueAtTime(0.06, t0 + 0.32);
    g.gain.linearRampToValueAtTime(0.0001, t0 + 0.38);
    o.connect(g).connect(ac.destination);
    o.start(t0); o.stop(t0 + 0.4);
    trem.start(t0); trem.stop(t0 + 0.4);
  }
}

function playKick(power) {
  const ac = ensureAudio();
  if (!ac) return;
  const o = ac.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(150 + power * 0.12, ac.currentTime);
  o.frequency.exponentialRampToValueAtTime(55, ac.currentTime + 0.12);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.22, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.14);
  o.connect(g).connect(ac.destination);
  o.start();
  o.stop(ac.currentTime + 0.15);
}

/* ---------------- input ---------------- */

const keys = {};
const mouse = { x: W / 2, y: midY, clicked: false, clickX: 0, clickY: 0 };

addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  ensureAudio();
  if (state.phase === 'title' && (e.key === 'Enter' || e.key === ' ')) startMatch();
  else if (state.phase === 'fulltime' && (e.key === 'r' || e.key === 'R' || e.key === 'Enter')) restartMatch();
  else if (state.phase === 'play' && e.key === ' ') shootOrPass();
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

function canvasPoint(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) * (W / r.width),
    y: (e.clientY - r.top) * (H / r.height),
  };
}
canvas.addEventListener('mousemove', (e) => {
  const p = canvasPoint(e);
  mouse.x = p.x; mouse.y = p.y;
});
canvas.addEventListener('click', (e) => {
  ensureAudio();
  const p = canvasPoint(e);
  mouse.clicked = true; mouse.clickX = p.x; mouse.clickY = p.y;
  if (state.phase === 'title') { startMatch(); return; }
  if (state.phase === 'fulltime') {
    if (p.x > W / 2 - 150 && p.x < W / 2 + 150 && p.y > 560 && p.y < 612) restartMatch();
    return;
  }
  if (state.phase === 'play') clickAction(p.x, p.y);
});

/* ---------------- match flow ---------------- */

function resetPositions(kickoffTeam) {
  for (const p of players) { p.x = p.homeX; p.y = p.homeY; p.vx = 0; p.vy = 0; p.kickCooldown = 0; p.passCooldown = 0; }
  ball.x = W / 2; ball.y = midY; ball.vx = 0; ball.vy = 0; ball.z = 0; ball.vz = 0; ball.trail = [];
  ball.shotErr = 0;
  state.kickoffHold = 1.2; // the kickoff taker lays the ball off instead of sprinting at goal
  state.settleTimer = 3; // the restart is contested at once: full press, no sprinting off the spot
  ball.carrier = kickoffTeam === 0 ? 4 : 9;
  state.controlled = kickoffTeam === 0 ? 4 : 9;
  state.kickoffTaker = ball.carrier;
  state.autoLayoff = 0.4; // the taker lays it off within half a second — nobody dribbles from the spot
  state.stamina = 100;
}

function startMatch() {
  state.phase = 'play';
  state.scoreHome = 0; state.scoreAway = 0;
  state.timeLeft = MATCH_SECONDS;
  state.lampsLit = 0;
  state.shotsHome = 0; state.shotsAway = 0;
  state.savesHome = 0; state.savesAway = 0;
  state.possHome = 0; state.possAway = 0;
  state.banner = null; state.goalFlash = 0;
  state.commentIndex = 0;
  resetPositions(0);
  playWhistle(1);
}

function restartMatch() { startMatch(); }

function celebrateGoal(scoringTeam) {
  if (scoringTeam === 0) {
    state.scoreHome++;
    state.lampsLit = Math.min(5, state.lampsLit + 1);
    state.goalFlash = 1;
    state.banner = {
      text: 'GOAL!',
      sub: GOAL_LINES[state.commentIndex % GOAL_LINES.length],
    };
    state.commentIndex++;
    playCheer();
  } else {
    state.scoreAway++;
    // an away goal blows one lamp out: the night gets darker again
    state.lampsLit = Math.max(0, state.lampsLit - 1);
    state.banner = { text: 'GOAL!', sub: '客队扳回一城！灯光又暗了几分……' };
    playCheer();
  }
  state.bannerAt = performance.now();
  state.phase = 'goal';
  state.kickoffTimer = 2.8;
  ball.vx = 0; ball.vy = 0; ball.vz = 0; ball.carrier = -1;
}

function endMatch() {
  state.phase = 'fulltime';
  state.banner = null;
  playWhistle(3);
}

function kickoffAfterGoal() {
  const conceding = state.possession === 'home' ? 1 : 0;
  resetPositions(conceding === 0 ? 0 : 1);
  // the team that conceded restarts from the centre
  state.phase = 'play';
}

/* ---------------- shooting & passing ---------------- */

function goalTarget(team) {
  // the goal the team attacks: home attacks right, away attacks left
  const gx = team === 0 ? PITCH.x + PITCH.w : PITCH.x;
  return { x: gx, y: midY + (Math.random() * 60 - 30) };
}

function shootOrPass() {
  const me = players[state.controlled];
  if (!me || ball.carrier !== state.controlled) return;
  shootBall(state.controlled, goalTarget(0), 640, true);
}

function shootBall(playerIndex, target, power, isShot) {
  const p = players[playerIndex];
  if (isShot) {
    // a shot taken with a defender on the shooter's back is rushed: it can miss wide.
    // close-range finishes stay dangerous even under pressure, so the error shrinks
    // as the shooter gets closer to goal.
    let foeD = Infinity;
    for (const q of players) {
      if (q.team !== p.team) foeD = Math.min(foeD, dist(p.x, p.y, q.x, q.y));
    }
    const shotD = Math.hypot(target.x - ball.x, target.y - ball.y);
    const err = shotD < 220 ? 40 : 70;
    if (foeD < 80) target = { x: target.x, y: target.y + (Math.random() * 2 - 1) * err };
  }
  const dx = target.x - ball.x, dy = target.y - ball.y;
  const d = Math.hypot(dx, dy) || 1;
  const sp = Math.min(power, 720);
  ball.vx = (dx / d) * sp;
  ball.vy = (dy / d) * sp;
  ball.vz = isShot ? 260 : 60; // shots rise, passes stay low
  // a shot's placement error: the keeper reads it slightly wrong and dives off-line
  ball.shotErr = isShot ? (Math.random() * 2 - 1) * 65 : 0;
  ball.carrier = -1;
  p.kickCooldown = 0.6;
  if (isShot) {
    if (p.team === 0) state.shotsHome++; else state.shotsAway++;
  }
  playKick(sp);
}

function clickAction(x, y) {
  const me = players[state.controlled];
  if (!me || ball.carrier !== state.controlled) return;
  // click inside the opponent goal area: aim a shot at that spot
  const inGoalArea = x > PITCH.x + PITCH.w - 190 && Math.abs(y - midY) < GOAL_MOUTH;
  if (inGoalArea) {
    shootBall(state.controlled, { x, y }, 660, true);
    return;
  }
  // otherwise pass to the teammate nearest the click
  let best = -1, bestD = Infinity;
  for (let i = 0; i < 5; i++) {
    if (i === state.controlled) continue;
    const d = dist(x, y, players[i].x, players[i].y);
    if (d < bestD) { bestD = d; best = i; }
  }
  if (best >= 0) {
    const t = players[best];
    // lead the receiver a little along the pass direction
    shootBall(state.controlled, { x: t.x + t.vx * 0.25, y: t.y + t.vy * 0.25 }, 520, false);
  }
}

/* ---------------- AI ---------------- */

function nearestToBall(team) {
  let best = -1, bestD = Infinity;
  const from = team === 0 ? 0 : 5;
  for (let i = from; i < from + 5; i++) {
    if (players[i].role === 'GK') continue; // the keeper holds his line, never chases
    const d = dist(ball.x, ball.y, players[i].x, players[i].y);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

function steerPlayer(p, tx, ty, dt, speedMul) {
  const dx = tx - p.x, dy = ty - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 4) { p.vx *= 0.8; p.vy *= 0.8; return; }
  const sp = p.speed * (speedMul || 1);
  const want = Math.min(sp, d * 4);
  p.vx += ((dx / d) * want - p.vx) * Math.min(1, dt * 8);
  p.vy += ((dy / d) * want - p.vy) * Math.min(1, dt * 8);
}

function supportSpot(p) {
  // where a player stands when their team has the ball: push up, stay goal-side
  const attack = p.team === 0 ? 1 : -1;
  const spread = (p.num % 3 - 1) * 120;
  const push = p.role === 'FW' ? 260 : p.role === 'MF' ? 150 : 40;
  const x = clamp(p.homeX + attack * push + (ball.x - W / 2) * 0.18, PITCH.x + 30, PITCH.x + PITCH.w - 30);
  const y = clamp(p.homeY + spread * 0.4 + (ball.y - midY) * 0.3, PITCH.y + 30, PITCH.y + PITCH.h - 30);
  return { x, y };
}

function defendSpot(p) {
  // goal-side position between the ball and our own goal
  const ownGoalX = p.team === 0 ? PITCH.x : PITCH.x + PITCH.w;
  const t = p.role === 'GK' ? 0.06 : p.role === 'DF' ? 0.3 : p.role === 'MF' ? 0.5 : 0.72;
  const x = ownGoalX + (ball.x - ownGoalX) * t;
  const y = p.role === 'GK'
    ? clamp(ball.y, midY - 70, midY + 70)
    : clamp(p.homeY + (ball.y - p.homeY) * 0.35, PITCH.y + 30, PITCH.y + PITCH.h - 30);
  return { x, y };
}

function updateAI(dt) {
  const homeHasBall = ball.carrier >= 0 && ball.carrier < 5;
  const awayHasBall = ball.carrier >= 5;
  const chaserHome = nearestToBall(0);
  const chaserAway = nearestToBall(1);

  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    p.kickCooldown = Math.max(0, p.kickCooldown - dt);
    p.passCooldown = Math.max(0, p.passCooldown - dt);
    if (p.team === 0 && i === state.controlled) continue; // human
    if (ball.carrier === i) {
      if (p.role === 'GK') {
        // a keeper who traps it distributes at once, never dribbles upfield
        let mate = -1, mateD = Infinity;
        for (let j = 0; j < 5; j++) {
          const q = players[(p.team === 0 ? 0 : 5) + j];
          if (q === p) continue;
          const d = dist(p.x, p.y, q.x, q.y);
          if (d < mateD) { mateD = d; mate = (p.team === 0 ? 0 : 5) + j; }
        }
        if (mate >= 0) shootBall(i, { x: players[mate].x, y: players[mate].y }, 520, false);
        continue;
      }
      // kickoff: lay it off to midfield at once, no free sprint at the keeper
      if (state.kickoffHold > 0 && p.kickCooldown <= 0) {
        const mf = players[(p.team === 0 ? 0 : 5) + 3];
        shootBall(i, { x: mf.x + mf.vx * 0.25, y: mf.y + mf.vy * 0.25 }, 520, false);
        state.kickoffHold = 0;
        continue;
      }
      // dribble toward the goal we attack
      const target = goalTarget(p.team);
      const tx = target.x, ty = clamp(ball.y + (target.y - ball.y) * 0.4, PITCH.y + 40, PITCH.y + PITCH.h - 40);
      // pressed by a defender: lay it off to the furthest-forward teammate instead
      let nearestFoe = Infinity;
      for (let j = 0; j < players.length; j++) {
        if (players[j].team === p.team) continue;
        nearestFoe = Math.min(nearestFoe, dist(p.x, p.y, players[j].x, players[j].y));
      }
      if (nearestFoe < 75 && p.kickCooldown <= 0) {
        let mate = -1, bestAhead = -Infinity;
        for (let j = 0; j < players.length; j++) {
          const q = players[j];
          if (q.team !== p.team || q === p || q.role === 'GK') continue;
          const ahead = p.team === 0 ? q.x - p.x : p.x - q.x;
          if (ahead > 40 && ahead > bestAhead && dist(p.x, p.y, q.x, q.y) < 480) { bestAhead = ahead; mate = j; }
        }
        if (mate >= 0) {
          shootBall(i, { x: players[mate].x + players[mate].vx * 0.25, y: players[mate].y + players[mate].vy * 0.25 }, 520, false);
          continue;
        }
      }
      // build-up: outside shooting range, feed an open teammate further forward
      // instead of dribbling alone into the press — midfielders look for it most
      const dGoalNow = dist(p.x, p.y, target.x, midY);
      const passUrge = p.role === 'MF' ? 0.8 : p.role === 'FW' ? 0.5 : 0.65;
      if (dGoalNow > 300 && p.kickCooldown <= 0 && p.passCooldown <= 0 && Math.random() < passUrge) {
        let mate = -1, bestGain = 60;
        for (let j = 0; j < players.length; j++) {
          const q = players[j];
          if (q.team !== p.team || q === p || q.role === 'GK') continue;
          const ahead = p.team === 0 ? q.x - p.x : p.x - q.x;
          const gain = dGoalNow - dist(q.x, q.y, target.x, midY);
          // only feed a teammate who is open and clearly further forward
          if (ahead > 60 && gain > bestGain && dist(p.x, p.y, q.x, q.y) < 520) {
            let foeD = Infinity;
            for (let k = 0; k < players.length; k++) {
              if (players[k].team === p.team) continue;
              foeD = Math.min(foeD, dist(q.x, q.y, players[k].x, players[k].y));
            }
            if (foeD > 70) { bestGain = gain; mate = j; }
          }
        }
        if (mate >= 0) {
          shootBall(i, { x: players[mate].x + players[mate].vx * 0.25, y: players[mate].y + players[mate].vy * 0.25 }, 520, false);
          p.passCooldown = 1.2;
          continue;
        } else {
          p.passCooldown = 0.5; // no lane this time; try again shortly
        }
      }
      steerPlayer(p, tx, ty, dt, 0.86);
      // shoot when in range — closer than before, so the press has time to arrive
      const dGoal = dist(p.x, p.y, target.x, midY);
      if (p.kickCooldown <= 0 && dGoal < 260) {
        shootBall(i, goalTarget(p.team), 620 + Math.random() * 60, true);
      }
      continue;
    }
    if (p.role === 'GK') {
      // hold the line; dive across when a shot is flying at our goal
      const ownGoalX = p.team === 0 ? PITCH.x : PITCH.x + PITCH.w;
      const incoming = ball.carrier === -1 && Math.hypot(ball.vx, ball.vy) > 260 &&
        (p.team === 0 ? ball.vx < -60 : ball.vx > 60) &&
        Math.abs(ball.x - ownGoalX) < 520;
      if (incoming) {
        const t = Math.abs(ball.x - ownGoalX) / Math.max(60, Math.abs(ball.vx));
        const predY = clamp(ball.y + ball.vy * t + (ball.shotErr || 0), midY - 72, midY + 72);
        steerPlayer(p, ownGoalX + (p.team === 0 ? 14 : -14), predY, dt, 1.7);
      } else {
        const s = defendSpot(p);
        steerPlayer(p, s.x, s.y, dt, 1.05);
      }
      continue;
    }
    if (p.team === 0) {
      if (homeHasBall) { const s = supportSpot(p); steerPlayer(p, s.x, s.y, dt, 0.75); }
      else if (i === chaserHome) {
        // press hard when the ball is in our half, hardest near our goal: no free run at the keeper
        // right after a kickoff the press is full-pitch — the restart must be contested at once
        const dGoal = Math.abs(ball.x - PITCH.x);
        const press = state.settleTimer > 0 ? 1.35 : dGoal < 350 ? 1.35 : ball.x < W / 2 + 100 ? 1.18 : 1.0;
        steerPlayer(p, ball.x, ball.y, dt, press);
      }
      else { const s = defendSpot(p); steerPlayer(p, s.x, s.y, dt, 0.8); }
    } else {
      if (awayHasBall) { const s = supportSpot(p); steerPlayer(p, s.x, s.y, dt, 0.75); }
      else if (i === chaserAway) {
        const dGoal = Math.abs(ball.x - (PITCH.x + PITCH.w));
        const press = state.settleTimer > 0 ? 1.35 : dGoal < 350 ? 1.35 : ball.x > W / 2 - 100 ? 1.18 : 1.0;
        steerPlayer(p, ball.x, ball.y, dt, press);
      }
      else { const s = defendSpot(p); steerPlayer(p, s.x, s.y, dt, 0.8); }
    }
  }
}

/* ---------------- update ---------------- */

function updatePlayerControlled(dt) {
  const me = players[state.controlled];
  if (!me) return;
  let ix = 0, iy = 0;
  if (keys['w'] || keys['arrowup']) iy -= 1;
  if (keys['s'] || keys['arrowdown']) iy += 1;
  if (keys['a'] || keys['arrowleft']) ix -= 1;
  if (keys['d'] || keys['arrowright']) ix += 1;
  const len = Math.hypot(ix, iy) || 1;
  const sprinting = (keys['shift']) && state.stamina > 1 && (ix !== 0 || iy !== 0) &&
    !(ball.carrier === state.controlled && state.settleTimer > 0); // no sprinting straight off the kickoff spot with the ball
  if (sprinting) state.stamina = Math.max(0, state.stamina - 28 * dt);
  else state.stamina = Math.min(100, state.stamina + 16 * dt);
  me.sprinting = sprinting;
  // sprinting with the ball is a heavy touch: a carrier cannot outrun a press
  const sp = me.speed * (sprinting ? (ball.carrier === state.controlled ? 1.18 : 1.45) : 1);
  const tx = (ix / len) * sp, ty = (iy / len) * sp;
  me.vx += (tx - me.vx) * Math.min(1, dt * 10);
  me.vy += (ty - me.vy) * Math.min(1, dt * 10);
}

function updateBall(dt) {
  if (ball.carrier >= 0) {
    const c = players[ball.carrier];
    const dir = Math.hypot(c.vx, c.vy) > 20 ? Math.atan2(c.vy, c.vx) : (c.team === 0 ? 0 : Math.PI);
    ball.x = c.x + Math.cos(dir) * 22;
    ball.y = c.y + Math.sin(dir) * 22;
    ball.z = 0;
    return;
  }
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;
  if (ball.z > 0) ball.vz -= 900 * dt;
  if (ball.z <= 0) { ball.z = 0; if (ball.vz < 0) ball.vz = 0; }
  const fr = Math.pow(0.42, dt); // friction: the ball slows on grass
  ball.vx *= fr; ball.vy *= fr;
  if (Math.hypot(ball.vx, ball.vy) < 8) { ball.vx = 0; ball.vy = 0; }

  // trail for fast balls
  if (Math.hypot(ball.vx, ball.vy) > 260) {
    ball.trail.push({ x: ball.x, y: ball.y, a: 0.5 });
    if (ball.trail.length > 14) ball.trail.shift();
  }
  for (const t of ball.trail) t.a -= dt * 1.4;
  ball.trail = ball.trail.filter((t) => t.a > 0);

  const speed = Math.hypot(ball.vx, ball.vy);
  // goalkeeper save: a set keeper parries a fast ball on target
  if (speed > 240) {
    for (const g of [players[0], players[5]]) {
      const gx = g.team === 0 ? PITCH.x : PITCH.x + PITCH.w;
      const incoming = g.team === 0 ? ball.vx < -60 : ball.vx > 60;
      if (!incoming) continue;
      if (Math.abs(ball.x - gx) < 70 && Math.abs(ball.y - g.y) < 30) {
        ball.vx = (g.team === 0 ? 1 : -1) * (280 + Math.random() * 140);
        ball.vy = (Math.random() < 0.5 ? -1 : 1) * (150 + Math.random() * 170);
        ball.vz = 180;
        if (g.team === 0) state.savesHome++; else state.savesAway++;
        playKick(320);
        break;
      }
    }
  }
  // pick up: a slow ball near a player is trapped and dribbled
  if (speed < 420) {
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.kickCooldown > 0.2) continue;
      if (dist(ball.x, ball.y, p.x, p.y) < 26) {
        ball.carrier = i;
        ball.shotErr = 0;
        state.possession = p.team === 0 ? 'home' : 'away';
        if (p.team === 0) state.controlled = i;
        ball.vx = 0; ball.vy = 0; ball.vz = 0;
        break;
      }
    }
  }

  // goal mouths: the ball crosses the line between the posts
  const inMouth = Math.abs(ball.y - midY) < GOAL_MOUTH / 2 - 6;
  if (ball.x < PITCH.x - 4 && inMouth) { celebrateGoal(1); return; }
  if (ball.x > PITCH.x + PITCH.w + 4 && inMouth) { celebrateGoal(0); return; }

  // posts and walls: bounce off the frame and the touchlines
  if (ball.x < PITCH.x) {
    if (Math.abs(ball.y - (midY - GOAL_MOUTH / 2)) < 12 || Math.abs(ball.y - (midY + GOAL_MOUTH / 2)) < 12) {
      ball.x = PITCH.x; ball.vx = Math.abs(ball.vx) * 0.55; // off the post
    } else { ball.x = PITCH.x; ball.vx = Math.abs(ball.vx) * 0.5; }
  }
  if (ball.x > PITCH.x + PITCH.w) {
    if (Math.abs(ball.y - (midY - GOAL_MOUTH / 2)) < 12 || Math.abs(ball.y - (midY + GOAL_MOUTH / 2)) < 12) {
      ball.x = PITCH.x + PITCH.w; ball.vx = -Math.abs(ball.vx) * 0.55;
    } else { ball.x = PITCH.x + PITCH.w; ball.vx = -Math.abs(ball.vx) * 0.5; }
  }
  if (ball.y < PITCH.y + 8) { ball.y = PITCH.y + 8; ball.vy = Math.abs(ball.vy) * 0.5; }
  if (ball.y > PITCH.y + PITCH.h - 8) { ball.y = PITCH.y + PITCH.h - 8; ball.vy = -Math.abs(ball.vy) * 0.5; }

  // out of play behind the goal but outside the mouth: restart from the centre
  if ((ball.x <= PITCH.x + 1 || ball.x >= PITCH.x + PITCH.w - 1) && !inMouth && speed < 30) {
    resetPositions(state.possession === 'home' ? 1 : 0);
  }
}

function updateTackles(dt) {
  // a defender glued to the carrier for a beat pokes the ball loose
  if (ball.carrier < 0) return;
  const c = players[ball.carrier];
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (p.team === c.team || p.role === 'GK') continue;
    const d = dist(ball.x, ball.y, p.x, p.y);
    if (d < 30) {
      // a sprinting carrier is easier to rob: the press builds twice as fast
      p.press += dt * (c.sprinting ? 2.2 : 1);
      if (p.press > 0.32) {
        const a = Math.atan2(ball.y - p.y, ball.x - p.x) + (Math.random() - 0.5) * 1.2;
        ball.carrier = -1;
        ball.vx = Math.cos(a) * 240; ball.vy = Math.sin(a) * 240; ball.vz = 70;
        ball.shotErr = 0;
        p.press = 0; p.kickCooldown = 0.9;
        c.kickCooldown = 0.5; // the tackled carrier cannot trap it straight back
        state.possession = p.team === 0 ? 'home' : 'away';
        playKick(240);
      }
    } else if (d > 60) p.press = 0;
  }
}

function update(dt) {
  if (state.phase === 'play') {
    state.timeLeft -= dt;
    state.kickoffHold = Math.max(0, state.kickoffHold - dt);
    state.settleTimer = Math.max(0, state.settleTimer - dt);
    // a kickoff is a pass, never a dribble from the spot: the taker lays it off
    // to midfield within half a second, whether the taker is human or AI
    if (state.autoLayoff > 0) {
      if (ball.carrier !== state.kickoffTaker) state.autoLayoff = 0;
      else {
        state.autoLayoff -= dt;
        if (state.autoLayoff <= 0 && ball.carrier >= 0) {
          const p = players[ball.carrier];
          const mf = players[(p.team === 0 ? 0 : 5) + 3];
          shootBall(ball.carrier, { x: mf.x + mf.vx * 0.25, y: mf.y + mf.vy * 0.25 }, 520, false);
          if (state.controlled === state.kickoffTaker) state.controlled = (p.team === 0 ? 0 : 5) + 3;
        }
      }
    }
    if (state.possession === 'home') state.possHome += dt; else state.possAway += dt;
    state.goalFlash = Math.max(0, state.goalFlash - dt * 0.5);
    updatePlayerControlled(dt);
    updateAI(dt);
    for (const p of players) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.x = clamp(p.x, PITCH.x - 10, PITCH.x + PITCH.w + 10);
      p.y = clamp(p.y, PITCH.y + 8, PITCH.y + PITCH.h - 8);
    }
    updateBall(dt);
    updateTackles(dt);
    // switch control to the home player nearest the ball when we lose it
    if (ball.carrier < 0 || ball.carrier >= 5) {
      const n = nearestToBall(0);
      if (n >= 0 && dist(ball.x, ball.y, players[n].x, players[n].y) < 260) state.controlled = n;
    }
    if (state.timeLeft <= 0) {
      state.timeLeft = 0;
      endMatch();
    }
  } else if (state.phase === 'goal') {
    state.goalFlash = Math.max(0, state.goalFlash - dt * 0.4);
    state.kickoffTimer -= dt;
    for (const p of players) { p.x += p.vx * dt * 0.2; p.y += p.vy * dt * 0.2; }
    if (state.kickoffTimer <= 0) {
      if (state.timeLeft <= 0) endMatch();
      else kickoffAfterGoal();
    }
  }
}

/* ---------------- drawing ---------------- */

function darknessLevel() {
  // the night deepens as the clock runs down; each lit lamp buys back light
  const elapsed = 1 - state.timeLeft / MATCH_SECONDS;
  return clamp(0.10 + elapsed * 0.42 - state.lampsLit * 0.055, 0.04, 0.52);
}

function drawCrowdStrip(y, h) {
  ctx.fillStyle = '#0b1226';
  ctx.fillRect(0, y, W, h);
  const rows = 2;
  for (let r = 0; r < rows; r++) {
    for (let x = 8; x < W; x += 17) {
      const n = (x * 31 + r * 57 + y) % 10;
      ctx.fillStyle = ['#e8b23a', '#e2574c', '#4c9be8', '#e8e8e8', '#7dd069', '#c77dd0'][n % 6];
      ctx.beginPath();
      ctx.arc(x + ((r * 7) % 9), y + 8 + r * 13, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(0, y + h - 2, W, 2);
}

function drawPitch() {
  // grass with mowing stripes
  const stripes = 12;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#2f9e4f' : '#2a8f47';
    ctx.fillRect(PITCH.x + (PITCH.w / stripes) * i, PITCH.y, PITCH.w / stripes + 1, PITCH.h);
  }
  // border
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 3;
  ctx.strokeRect(PITCH.x, PITCH.y, PITCH.w, PITCH.h);
  ctx.lineWidth = 2;
  // halfway line and centre circle
  ctx.beginPath();
  ctx.moveTo(W / 2, PITCH.y);
  ctx.lineTo(W / 2, PITCH.y + PITCH.h);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W / 2, midY, 78, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(W / 2, midY, 4, 0, Math.PI * 2);
  ctx.fill();
  // penalty boxes and six-yard boxes, both ends
  for (const side of [0, 1]) {
    const gx = side === 0 ? PITCH.x : PITCH.x + PITCH.w;
    const dir = side === 0 ? 1 : -1;
    ctx.strokeRect(Math.min(gx, gx + dir * 150), midY - 150, 150, 300);
    ctx.strokeRect(Math.min(gx, gx + dir * 62), midY - 84, 62, 168);
    ctx.beginPath();
    ctx.arc(gx + dir * 108, midY, 4, 0, Math.PI * 2);
    ctx.fill();
    // penalty arc
    ctx.beginPath();
    ctx.arc(gx + dir * 108, midY, 62, side === 0 ? -Math.PI / 3.2 : Math.PI - Math.PI / 3.2, side === 0 ? Math.PI / 3.2 : Math.PI + Math.PI / 3.2);
    ctx.stroke();
    // corner arcs
    for (const cy of [PITCH.y, PITCH.y + PITCH.h]) {
      ctx.beginPath();
      ctx.arc(gx, cy, 16, side === 0 ? (cy === PITCH.y ? 0 : -Math.PI / 2) : (cy === PITCH.y ? Math.PI / 2 : Math.PI), side === 0 ? (cy === PITCH.y ? Math.PI / 2 : 0) : (cy === PITCH.y ? Math.PI : Math.PI * 1.5));
      ctx.stroke();
    }
  }
}

function drawGoals() {
  for (const side of [0, 1]) {
    const gx = side === 0 ? PITCH.x : PITCH.x + PITCH.w;
    const dir = side === 0 ? -1 : 1;
    // net
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(Math.min(gx, gx + dir * GOAL_DEPTH), midY - GOAL_MOUTH / 2, GOAL_DEPTH, GOAL_MOUTH);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 5; i++) {
      const ny = midY - GOAL_MOUTH / 2 + (GOAL_MOUTH / 5) * i;
      ctx.beginPath();
      ctx.moveTo(gx, ny);
      ctx.lineTo(gx + dir * GOAL_DEPTH, ny);
      ctx.stroke();
    }
    // posts and crossbar
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(gx, midY - GOAL_MOUTH / 2);
    ctx.lineTo(gx + dir * GOAL_DEPTH, midY - GOAL_MOUTH / 2);
    ctx.lineTo(gx + dir * GOAL_DEPTH, midY + GOAL_MOUTH / 2);
    ctx.lineTo(gx, midY + GOAL_MOUTH / 2);
    ctx.stroke();
    ctx.fillStyle = '#ffd65a';
    for (const py of [midY - GOAL_MOUTH / 2, midY + GOAL_MOUTH / 2]) {
      ctx.beginPath();
      ctx.arc(gx, py, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawFloodlightTowers() {
  const towers = [
    { x: PITCH.x + 60, y: PITCH.y - 14 },
    { x: PITCH.x + PITCH.w - 60, y: PITCH.y - 14 },
    { x: PITCH.x + 60, y: PITCH.y + PITCH.h + 14 },
    { x: PITCH.x + PITCH.w - 60, y: PITCH.y + PITCH.h + 14 },
  ];
  towers.forEach((t, i) => {
    const lit = i < state.lampsLit + 1; // one tower always burns; goals light the rest
    const glow = lit ? 0.20 + state.goalFlash * 0.35 : 0.05;
    const g = ctx.createRadialGradient(t.x, t.y, 4, t.x, t.y, 260);
    g.addColorStop(0, 'rgba(255,236,160,' + glow + ')');
    g.addColorStop(1, 'rgba(255,236,160,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(t.x, t.y, 260, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = lit ? '#ffe98a' : '#5a5340';
    ctx.beginPath();
    ctx.arc(t.x, t.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(t.x - 10, t.y - 4);
    ctx.lineTo(t.x + 10, t.y - 4);
    ctx.stroke();
  });
}

function drawPlayers() {
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const isControlled = i === state.controlled && p.team === 0 && state.phase === 'play';
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 13, 14, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    if (isControlled) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 24, 0, Math.PI * 2);
      ctx.stroke();
      // direction arrow above the controlled player
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 34);
      ctx.lineTo(p.x - 7, p.y - 24);
      ctx.lineTo(p.x + 7, p.y - 24);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = p.team === 0 ? HOME_KIT : AWAY_KIT;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = p.team === 0 ? HOME_TRIM : AWAY_TRIM;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = p.team === 0 ? '#3a2c05' : '#06283d';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(p.num), p.x, p.y + 0.5);
  }
}

function drawBall() {
  for (const t of ball.trail) {
    ctx.fillStyle = 'rgba(255,255,255,' + t.a.toFixed(2) + ')';
    ctx.beginPath();
    ctx.arc(t.x, t.y, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  const lift = ball.z * 0.35;
  const bx = ball.x, by = ball.y - lift;
  // shadow stays on the grass
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(ball.x, ball.y + 8, 9 - Math.min(4, ball.z * 0.01), 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(bx, by, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#1c2733';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#1c2733';
  ctx.beginPath();
  ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
  ctx.fill();
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.6;
    ctx.beginPath();
    ctx.arc(bx + Math.cos(a) * 6.5, by + Math.sin(a) * 6.5, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawHUD() {
  // scoreboard bar
  const grad = ctx.createLinearGradient(0, 0, 0, HUD_H);
  grad.addColorStop(0, '#101a30');
  grad.addColorStop(1, '#0a1224');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, HUD_H);
  ctx.fillStyle = '#ffd65a';
  ctx.fillRect(0, HUD_H - 2, W, 2);

  ctx.textBaseline = 'middle';
  // home name + score
  ctx.textAlign = 'right';
  ctx.fillStyle = HOME_KIT;
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText(HOME_NAME, 470, HUD_H / 2 - 1);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(state.scoreHome + '  —  ' + state.scoreAway, 640, HUD_H / 2);
  ctx.textAlign = 'left';
  ctx.fillStyle = AWAY_KIT;
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText(AWAY_NAME, 810, HUD_H / 2 - 1);

  // clock
  ctx.fillStyle = '#0d1526';
  ctx.strokeStyle = '#ffd65a';
  ctx.lineWidth = 2;
  roundRect(1010, 10, 110, 42, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px monospace, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(fmtClock(state.timeLeft), 1065, HUD_H / 2 + 1);

  // floodlight lamps: lit lamps glow gold, dead ones are dark
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9fb0d0';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText('灯光', 1140, 20);
  for (let i = 0; i < 5; i++) {
    const lx = 1140 + i * 22;
    const ly = 40;
    const lit = i < state.lampsLit + 1;
    if (lit) {
      const g = ctx.createRadialGradient(lx, ly, 1, lx, ly, 12);
      g.addColorStop(0, 'rgba(255,214,90,0.9)');
      g.addColorStop(1, 'rgba(255,214,90,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lx, ly, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = lit ? '#ffd65a' : '#3a4358';
    ctx.beginPath();
    ctx.arc(lx, ly, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0a1224';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // stamina bar for the controlled player
  if (state.phase === 'play') {
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(24, 18, 150, 10, 5);
    ctx.fill();
    ctx.fillStyle = state.stamina > 30 ? '#7dd069' : '#e2574c';
    roundRect(24, 18, 150 * (state.stamina / 100), 10, 5);
    ctx.fill();
    ctx.fillStyle = '#9fb0d0';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('体力  Shift 冲刺', 24, 44);
    // possession hint — bottom-center strip below the pitch, clear of the HUD
    ctx.textAlign = 'center';
    ctx.fillStyle = '#c8d4ea';
    ctx.font = '600 13px system-ui, sans-serif';
    const hint = ball.carrier >= 0 && ball.carrier < 5 ? '控球中 · 空格射门 · 点击传球' : '无球 · 靠近球抢断';
    ctx.fillText(hint, W / 2, H - 26);
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBanner() {
  if (!state.banner) return;
  const cx = W / 2, cy = 300;
  ctx.save();
  ctx.globalAlpha = 0.92;
  ctx.fillStyle = '#0a1224';
  roundRect(cx - 330, cy - 66, 660, 132, 16);
  ctx.fill();
  ctx.strokeStyle = '#ffd65a';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd65a';
  ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.fillText(state.banner.text, cx, cy - 8);
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 22px system-ui, sans-serif';
  ctx.fillText(state.banner.sub, cx, cy + 38);
}

function drawNight() {
  const d = darknessLevel();
  if (d <= 0.01) return;
  const g = ctx.createRadialGradient(W / 2, H / 2, 180, W / 2, H / 2, 760);
  g.addColorStop(0, 'rgba(4,8,20,' + (d * 0.55).toFixed(3) + ')');
  g.addColorStop(1, 'rgba(4,8,20,' + d.toFixed(3) + ')');
  ctx.fillStyle = g;
  ctx.fillRect(0, HUD_H, W, H - HUD_H);
  if (state.goalFlash > 0) {
    ctx.fillStyle = 'rgba(255,236,160,' + (state.goalFlash * 0.16).toFixed(3) + ')';
    ctx.fillRect(0, HUD_H, W, H - HUD_H);
  }
}

function drawTitleScreen() {
  ctx.fillStyle = 'rgba(5,9,20,0.72)';
  ctx.fillRect(0, HUD_H, W, H - HUD_H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd65a';
  ctx.font = 'bold 58px system-ui, sans-serif';
  ctx.fillText('Floodlight Final', W / 2, 250);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillText('灯 光 决 赛', W / 2, 306);
  ctx.fillStyle = '#c8d4ea';
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillText('天黑前最后的决赛：3 分钟德比，灯光随时间熄灭，每进一球点亮一盏灯。', W / 2, 356);
  ctx.fillText('终场哨响时，领先者捧杯。', W / 2, 388);
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillText('WASD / 方向键移动　·　空格射门　·　点击队友传球 / 点击对方球门瞄准　·　Shift 冲刺', W / 2, 448);
  ctx.fillStyle = '#ffd65a';
  ctx.font = 'bold 26px system-ui, sans-serif';
  const pulse = 0.65 + 0.35 * Math.sin(performance.now() / 350);
  ctx.globalAlpha = pulse;
  ctx.fillText('点击 或 按 Enter 开球', W / 2, 516);
  ctx.globalAlpha = 1;
}

function drawTrophy(cx, cy, scale) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffd65a';
  ctx.strokeStyle = '#8a6d1d';
  ctx.lineWidth = 3;
  // cup
  ctx.beginPath();
  ctx.moveTo(-34, -38);
  ctx.lineTo(34, -38);
  ctx.quadraticCurveTo(30, 6, 0, 10);
  ctx.quadraticCurveTo(-30, 6, -34, -38);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // handles
  ctx.beginPath();
  ctx.arc(-38, -22, 13, Math.PI * 0.4, Math.PI * 1.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(38, -22, 13, Math.PI * 1.5, Math.PI * 0.6);
  ctx.stroke();
  // stem and base
  ctx.fillRect(-5, 10, 10, 18);
  ctx.fillRect(-22, 28, 44, 8);
  ctx.fillRect(-30, 36, 60, 8);
  // star
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★', 0, -20);
  ctx.restore();
}

function drawEndScreen() {
  ctx.fillStyle = 'rgba(5,9,20,0.78)';
  ctx.fillRect(0, HUD_H, W, H - HUD_H);
  const homeWon = state.scoreHome > state.scoreAway;
  const drew = state.scoreHome === state.scoreAway;
  const result = drew ? '平局 · 共享灯光' : homeWon ? '金黄赢得灯光决赛！' : '客队带走了奖杯';
  drawTrophy(W / 2, 210, homeWon || drew ? 1.5 : 1.1);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd65a';
  ctx.font = 'bold 44px system-ui, sans-serif';
  ctx.fillText('终场哨响 · FULL TIME', W / 2, 330);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText(HOME_NAME + '  ' + state.scoreHome + '  —  ' + state.scoreAway + '  ' + AWAY_NAME, W / 2, 386);
  ctx.fillStyle = homeWon ? '#ffd65a' : '#c8d4ea';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText(result, W / 2, 432);
  const totalPoss = Math.max(1, state.possHome + state.possAway);
  const possPct = Math.round((state.possHome / totalPoss) * 100);
  ctx.fillStyle = '#c8d4ea';
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillText('射门  ' + HOME_NAME + ' ' + state.shotsHome + '  ·  ' + AWAY_NAME + ' ' + state.shotsAway +
    '      控球率  ' + possPct + '%  ·  点亮灯光 ' + state.lampsLit + ' 盏  ·  扑救 ' + state.savesHome + '–' + state.savesAway, W / 2, 486);
  // restart button
  ctx.fillStyle = '#ffd65a';
  roundRect(W / 2 - 150, 560, 300, 52, 12);
  ctx.fill();
  ctx.fillStyle = '#231a02';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText('再来一局  (R)', W / 2, 587);
}

function render() {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#070d1a';
  ctx.fillRect(0, 0, W, H);
  drawHUD();
  drawCrowdStrip(HUD_H + 2, PITCH.y - HUD_H - 2);
  drawPitch();
  drawGoals();
  drawFloodlightTowers();
  drawPlayers();
  drawBall();
  drawNight();
  drawBanner();
  if (state.phase === 'title') drawTitleScreen();
  if (state.phase === 'fulltime') drawEndScreen();
}

/* ---------------- deterministic photo setups (?shot=…) ---------------- */

function setupShot(mode) {
  state.phase = 'play';
  state.banner = null;
  state.goalFlash = 0;
  state.timeLeft = MATCH_SECONDS;
  state.scoreHome = 0; state.scoreAway = 0;
  state.lampsLit = 0;
  state.shotsHome = 0; state.shotsAway = 0;
  state.savesHome = 0; state.savesAway = 0;
  state.possHome = 61; state.possAway = 46;
  resetPositions(0);

  if (mode === 'start') {
    // kickoff shape: everyone in place, 0-0, full light, clock 3:00
    state.timeLeft = 180;
    state.lampsLit = 5;
    ball.carrier = 4;
    state.controlled = 4;
  } else if (mode === 'play') {
    // mid-match: a shot flying at the right goal, 1-0, 1:47 left, one lamp relit
    state.scoreHome = 1;
    state.timeLeft = 107;
    state.lampsLit = 1;
    state.shotsHome = 4; state.shotsAway = 2;
    state.possHome = 61; state.possAway = 46;
    players[4].x = PITCH.x + 880; players[4].y = midY - 40;
    players[3].x = PITCH.x + 700; players[3].y = midY + 120;
    players[1].x = PITCH.x + 420; players[1].y = midY - 160;
    players[2].x = PITCH.x + 420; players[2].y = midY + 160;
    players[0].x = PITCH.x + 46; players[0].y = midY - 20;
    players[5].x = PITCH.x + PITCH.w - 46; players[5].y = midY + 46; // diving keeper
    players[6].x = PITCH.x + PITCH.w - 260; players[6].y = midY - 130;
    players[7].x = PITCH.x + PITCH.w - 260; players[7].y = midY + 130;
    players[8].x = PITCH.x + PITCH.w - 480; players[8].y = midY - 60;
    players[9].x = PITCH.x + PITCH.w - 620; players[9].y = midY + 90;
    ball.carrier = -1;
    ball.x = PITCH.x + 1010; ball.y = midY - 18;
    ball.vx = 620; ball.vy = -40; ball.vz = 150;
    ball.trail = [
      { x: PITCH.x + 960, y: midY - 14, a: 0.45 },
      { x: PITCH.x + 920, y: midY - 10, a: 0.35 },
      { x: PITCH.x + 885, y: midY - 6, a: 0.25 },
    ];
    state.controlled = 4;
  } else if (mode === 'goal') {
    // the ball is in the net, GOAL! banner up, lamps flaring, 2-0
    state.scoreHome = 2;
    state.timeLeft = 96;
    state.lampsLit = 2;
    state.goalFlash = 1;
    state.shotsHome = 5; state.shotsAway = 2;
    state.banner = { text: 'GOAL!', sub: GOAL_LINES[1] };
    players[4].x = PITCH.x + 940; players[4].y = midY - 70;
    players[3].x = PITCH.x + 760; players[3].y = midY + 110;
    players[5].x = PITCH.x + PITCH.w - 60; players[5].y = midY + 70;
    players[6].x = PITCH.x + PITCH.w - 200; players[6].y = midY - 120;
    ball.carrier = -1;
    ball.x = PITCH.x + PITCH.w + 2; ball.y = midY + 8;
    ball.vx = 0; ball.vy = 0; ball.z = 0;
    state.controlled = 4;
  } else if (mode === 'end') {
    // full time: 2-1, trophy, stats, restart button
    state.phase = 'fulltime';
    state.scoreHome = 2; state.scoreAway = 1;
    state.timeLeft = 0;
    state.lampsLit = 3;
    state.shotsHome = 7; state.shotsAway = 5;
    state.possHome = 104; state.possAway = 76;
    ball.carrier = -1;
    ball.x = W / 2; ball.y = midY;
  }
}

/* ---------------- main loop ---------------- */

function frame(now) {
  const dt = Math.min(0.05, (now - (state.lastTick || now)) / 1000 || 0);
  state.lastTick = now;
  if (!FROZEN) update(dt);
  render();
  requestAnimationFrame(frame);
}

if (FROZEN) {
  setupShot(shotMode);
  render();
  requestAnimationFrame(frame);
} else {
  resetPositions(0);
  requestAnimationFrame(frame);
}
