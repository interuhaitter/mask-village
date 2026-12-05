const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const PHASE_TIMERS = {
  roleReveal: 2500,
  toDay: 3800,
  toNight: 3500,
  nightEvent: 15400,
  nightEmpty: 1500,
  morningDeath: 4800,
  morningRat: 5200,
  exile: 7500,
  toResult: 2500
};

const COLORS = [
  { id: 0,  name: 'レッド',     hex: '#e53935', light: '#ff8a80' },
  { id: 1,  name: 'ブルー',     hex: '#1e88e5', light: '#82b1ff' },
  { id: 2,  name: 'グリーン',   hex: '#43a047', light: '#b9f6ca' },
  { id: 3,  name: 'イエロー',   hex: '#fdd835', light: '#ffff8d' },
  { id: 4,  name: 'オレンジ',   hex: '#fb8c00', light: '#ffd180' },
  { id: 5,  name: 'パープル',   hex: '#8e24aa', light: '#ea80fc' },
  { id: 6,  name: 'ピンク',     hex: '#ec407a', light: '#ff80ab' },
  { id: 7,  name: 'シアン',     hex: '#00acc1', light: '#84ffff' },
  { id: 8,  name: 'ライム',     hex: '#7cb342', light: '#ccff90' },
  { id: 9,  name: 'ブラウン',   hex: '#6d4c41', light: '#bcaaa4' },
  { id: 10, name: 'ホワイト',   hex: '#eceff1', light: '#ffffff' },
  { id: 11, name: 'ブラック',   hex: '#37474f', light: '#90a4ae' },
  { id: 12, name: 'インディゴ', hex: '#3949ab', light: '#8c9eff' }
];

const N = {
  imp: 'インポスター',
  rat: 'ねずみ',
  inv: 'インベスティゲーター',
  pol: 'ポリス',
  trap: 'トラッパー',
  look: 'ルックアウト',
  trk: 'トラッカー',
  prov: '挑発者',
  doc: 'ドクター',
  fool: 'バカ',
  blm: 'ブレイマー',
  cln: 'クリーナー',
  sk: 'シリアルキラー',
  mag: '魔術師',
  gho: 'ゴースト',
  bom: 'ボマー',
  thf: 'シーフ',
  sur: 'サバイバー'
};

const CN = { g: '緑', r: '赤', b: '青' };
const G = ['rat', 'inv', 'pol', 'trap', 'look', 'trk', 'prov', 'doc'];
const R_SHARED = G.filter(r => r !== 'doc');
const R = ['blm', 'cln'];
const B = ['sk', 'mag', 'gho', 'bom', 'thf', 'sur'];
const TG = ['rat', 'inv', 'pol', 'trap', 'look', 'trk', 'prov', 'doc', 'blm', 'cln', 'sk', 'bom', 'thf'];
const LIM = {
  rat: 1,
  prov: 2,
  blm: 2,
  thf: 1,
  sur: 3
};
const GUESS = [...G, 'fool', 'imp', ...B];

const DEFAULT_RANDOM_POOLS = {
  g: [...G, 'fool'],
  r: [...R, ...R_SHARED],
  b: [...B]
};

const META = { COLORS, N, CN, G, R, B, TG, LIM, GUESS, DEFAULT_RANDOM_POOLS };

const BOT_NAMES = [
  'ボット太郎', 'ボット花子', 'ボット次郎', 'ボット美咲', 'ボット健太',
  'ボット翔太', 'ボット陽菜', 'ボット大輔', 'ボット結衣', 'ボット拓海',
  'ボットさくら', 'ボット蓮', 'ボット葵', 'ボット湊', 'ボット凛',
  'ボット樹', 'ボット芽依', 'ボット悠真', 'ボット紬', 'ボット律'
];

function rand(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function slotLabel(c, role) {
  if (!role) return `${CN[c]}ランダム`;
  if (c === 'r' && R_SHARED.includes(role)) return `赤${N[role]}`;
  return N[role] || role;
}

function roleLabel(c, role) {
  if (role === 'unknown') return '???';
  if (c === 'r' && role === 'imp') return N.imp;
  if (c === 'r' && R_SHARED.includes(role)) return `赤${N[role]}`;
  return N[role] || role;
}

const room = {
  mode: 'lobby',
  hostUid: null,
  users: [],
  totalPlayers: 6,
  slots: [
    { c: 'g', role: 'pol' },
    { c: 'g', role: 'trap' },
    { c: 'g', role: 'doc' },
    { c: 'g', role: 'inv' },
    { c: 'r', role: 'blm' },
    { c: 'b', role: 'sk' }
  ],
  settings: {
    specialMode: 'none',
    randomPools: {
      g: [...DEFAULT_RANDOM_POOLS.g],
      r: [...DEFAULT_RANDOM_POOLS.r],
      b: [...DEFAULT_RANDOM_POOLS.b]
    }
  },
  chatMessages: [],
  game: null
};

let transitionTimers = [];

function clearTransitionTimers() {
  transitionTimers.forEach(t => clearTimeout(t));
  transitionTimers = [];
}

function scheduleTimer(fn, ms) {
  const t = setTimeout(fn, ms);
  transitionTimers.push(t);
  return t;
}

function nextLogSeq(g) {
  if (!g) return 0;
  g.logSeq = (g.logSeq || 0) + 1;
  return g.logSeq;
}

function validateSlots() {
  const errs = [];
  const n = room.slots.length;
  if (n < 3) errs.push('総人数は3人以上にしてください。');
  if (n > 20) errs.push('総人数は20人以下にしてください。');

  const rCount = room.slots.filter(s => s.c === 'r').length;
  const bPool = room.settings.randomPools.b;
  const bHasKillInPool = bPool.some(r => r === 'sk' || r === 'mag' || r === 'bom');
  const bKillCount = room.slots.filter(
    s => s.c === 'b' && (s.role === 'sk' || s.role === 'mag' || s.role === 'bom' || (!s.role && bHasKillInPool))
  ).length;
  if (rCount === 0 && bKillCount === 0) {
    errs.push('赤陣営またはキル能力を持つ第三陣営を1人以上入れてください。');
  }

  ['g', 'r', 'b'].forEach(c => {
    if (room.slots.some(s => s.c === c && !s.role) && (!room.settings.randomPools[c] || room.settings.randomPools[c].length === 0)) {
      errs.push(`${CN[c]}ランダムの候補が0個です。1つ以上選択してください。`);
    }
  });

  return errs;
}

function getAvailableColor(preferredColor, excludeUid = null) {
  const taken = new Set(room.users.filter(u => u.uid !== excludeUid).map(u => u.color));
  if (typeof preferredColor === 'number' && preferredColor >= 0 && preferredColor < COLORS.length && !taken.has(preferredColor)) {
    return preferredColor;
  }
  for (let i = 0; i < COLORS.length; i++) {
    if (!taken.has(i)) return i;
  }
  return 0;
}

function resolveRandomSlot(slot) {
  if (slot.role) {
    if (slot.c === 'r' && slot.role === 'doc') {
      return { c: 'r', role: rand(R) };
    }
    return { c: slot.c, role: slot.role };
  }
  const rawPool = (room.settings.randomPools[slot.c] && room.settings.randomPools[slot.c].length > 0)
    ? room.settings.randomPools[slot.c]
    : DEFAULT_RANDOM_POOLS[slot.c];
  const pool = slot.c === 'r' ? rawPool.filter(r => r !== 'doc') : rawPool;
  return { c: slot.c, role: rand(pool.length ? pool : DEFAULT_RANDOM_POOLS[slot.c]) };
}

function pickFoolFakeRole(players) {
  const villageGreenRoles = Array.from(new Set(
    players
      .filter(pl => pl.rc === 'g' && G.includes(pl.trueRole) && pl.trueRole !== 'prov')
      .map(pl => pl.trueRole)
  ));
  if (villageGreenRoles.length > 0) {
    return rand(villageGreenRoles);
  }
  const fallbackPool = G.filter(r => r !== 'prov');
  return rand(fallbackPool);
}

function startNewGame() {
  clearTransitionTimers();
  room.chatMessages = [];

  const onlineUsers = room.users.filter(u => u.online);
  const total = room.slots.length;
  const players = [];
  const usedColors = new Set();

  onlineUsers.slice(0, total).forEach((u, idx) => {
    usedColors.add(u.color);
    players.push({
      id: idx,
      uid: u.uid,
      isBot: false,
      name: u.name,
      color: u.color,
      alive: true,
      exiled: false,
      isAsh: false,
      bombed: false,
      bombPlanted: false,
      blamed: false,
      cleaned: false,
      shieldActive: false,
      extraVotes: 0,
      uses: {},
      last: {},
      nightEvents: [],
      privateLogs: [],
      pendingPrivateLogs: [],
      thiefNotice: null,
      pendingThiefNotice: null,
      roleHistory: []
    });
  });

  const availBotNames = shuffle(BOT_NAMES);
  let botNameIdx = 0;
  while (players.length < total) {
    let col = 0;
    for (let c = 0; c < COLORS.length; c++) {
      if (!usedColors.has(c)) {
        col = c;
        break;
      }
    }
    usedColors.add(col);
    const id = players.length;
    players.push({
      id,
      uid: `bot_${id}`,
      isBot: true,
      name: availBotNames[botNameIdx % availBotNames.length],
      color: col,
      alive: true,
      exiled: false,
      isAsh: false,
      bombed: false,
      bombPlanted: false,
      blamed: false,
      cleaned: false,
      shieldActive: false,
      extraVotes: 0,
      uses: {},
      last: {},
      nightEvents: [],
      privateLogs: [],
      pendingPrivateLogs: [],
      thiefNotice: null,
      pendingThiefNotice: null,
      roleHistory: []
    });
    botNameIdx++;
  }

  const indexedSlots = room.slots.map((s, slotIdx) => ({
    slotIdx,
    c: s.c,
    role: s.role || null
  }));
  const shuffledSlots = shuffle(indexedSlots);
  const resolvedRoles = shuffledSlots.map(s => ({
    ...resolveRandomSlot(s),
    slotIdx: s.slotIdx,
    fromRandom: !s.role
  }));

  players.forEach((p, idx) => {
    const res = resolvedRoles[idx];
    p.rc = res.c;
    p.trueRole = res.role;
    p.slotIdx = res.slotIdx;
    p.fromRandom = res.fromRandom;
    p.sur = (res.role === 'sur');
    p.roleHistory.push({ c: p.rc, role: p.trueRole });
  });

  players.forEach((p) => {
    if (p.trueRole === 'fool') {
      p.camp = 'g';
      p.er = pickFoolFakeRole(players);
    } else {
      p.camp = p.rc;
      p.er = p.trueRole;
    }
  });

  const gid = Date.now();
  room.mode = 'game';
  room.game = {
    gid,
    day: 1,
    ph: 'day',
    phaseTransition: 'roleReveal',
    showResult: false,
    over: null,
    winners: [],
    specialMode: room.settings.specialMode || 'none',
    players,
    roleBarBase: indexedSlots,
    logSeq: 0,
    publicLogs: [],
    votes: {},
    nightActions: {},
    lastExile: null,
    newDeaths: [],
    morningDeathIdx: 0,
    morningRats: [],
    morningRatIdx: 0,
    pendingMorningRats: []
  };

  broadcastState();

  scheduleTimer(() => {
    if (!room.game || room.game.gid !== gid) return;
    room.game.phaseTransition = null;
    submitBotDayVotes();
    broadcastState();
  }, PHASE_TIMERS.roleReveal);
}

function addPublicLog(day, icons) {
  if (!room.game) return;
  const seq = nextLogSeq(room.game);
  room.game.publicLogs.push({ seq, day, scope: 'public', icons });
}

function addImmediatePrivateLog(player, day, icons) {
  if (!player || !room.game) return;
  const seq = nextLogSeq(room.game);
  player.privateLogs.push({ seq, day, scope: 'private', icons });
}

function queuePrivateLog(player, day, icons, afterEventIdx) {
  if (!player) return;
  player.pendingPrivateLogs.push({
    day,
    scope: 'private',
    icons,
    afterEventIdx: typeof afterEventIdx === 'number' ? afterEventIdx : 0
  });
}

function flushPrivateLogsUpTo(player, maxEventIdx) {
  if (!player || !player.pendingPrivateLogs.length || !room.game) return false;
  const ready = [];
  const remain = [];
  player.pendingPrivateLogs.forEach(item => {
    if (item.afterEventIdx <= maxEventIdx) {
      ready.push({
        seq: nextLogSeq(room.game),
        day: item.day,
        scope: 'private',
        icons: item.icons
      });
    } else {
      remain.push(item);
    }
  });
  if (ready.length > 0) {
    player.privateLogs.push(...ready);
    player.pendingPrivateLogs = remain;
    return true;
  }
  return false;
}

function flushAllPendingPrivateLogs() {
  if (!room.game) return;
  room.game.players.forEach(p => {
    if (p.pendingPrivateLogs.length > 0) {
      p.pendingPrivateLogs.forEach(item => {
        p.privateLogs.push({
          seq: nextLogSeq(room.game),
          day: item.day,
          scope: 'private',
          icons: item.icons
        });
      });
      p.pendingPrivateLogs = [];
    }
  });
}

function submitBotDayVotes() {
  const g = room.game;
  if (!g || g.ph !== 'day' || g.phaseTransition || g.over) return;
  const alive = g.players.filter(p => p.alive);
  alive.forEach(p => {
    if (p.isBot && g.votes[p.id] === undefined) {
      if (g.day === 1) {
        g.votes[p.id] = -1;
      } else {
        const candidates = alive.filter(x => x.id !== p.id);
        if (candidates.length > 0 && Math.random() < 0.72) {
          g.votes[p.id] = rand(candidates).id;
        } else {
          g.votes[p.id] = -1;
        }
      }
    }
  });
  checkDayComplete();
}

function submitBotNightActions() {
  const g = room.game;
  if (!g || g.ph !== 'night' || g.phaseTransition || g.over) return;
  const alive = g.players.filter(p => p.alive);
  alive.forEach(p => {
    if (!p.isBot || g.nightActions[p.id] !== undefined) return;
    const others = alive.filter(x => x.id !== p.id);
    if (!others.length) {
      g.nightActions[p.id] = {};
      return;
    }

    if (p.sur && (p.uses.sur || 0) < 3 && Math.random() < 0.55) {
      g.nightActions[p.id] = { sh: 1 };
      return;
    }

    if (p.er === 'bom') {
      const plantedCount = g.players.filter(x => x.alive && x.bombPlanted).length;
      if (plantedCount >= 2 || (plantedCount >= 1 && Math.random() < 0.5)) {
        g.nightActions[p.id] = { det: 1 };
        return;
      }
    }

    if (p.rc === 'r') {
      const nonMates = others.filter(x => x.rc !== 'r');
      const targetPool = nonMates.length ? nonMates : others;
      const limit = LIM[p.er];
      const used = p.uses[p.er] || 0;
      const canSub = TG.includes(p.er) && (!limit || used < limit);
      if (canSub && Math.random() < 0.35) {
        const noRepeat = ['doc', 'pol', 'trk'].includes(p.er);
        const valid = targetPool.filter(x => !noRepeat || p.last[p.er] !== x.id);
        if (valid.length) {
          g.nightActions[p.id] = { t: rand(valid).id };
          return;
        }
      }
      g.nightActions[p.id] = { t: rand(targetPool).id, kill: 1 };
      return;
    }

    if (p.er === 'mag') {
      if (Math.random() < 0.5) {
        const target = rand(others);
        g.nightActions[p.id] = { t: target.id, guess: rand(GUESS) };
      } else {
        g.nightActions[p.id] = {};
      }
      return;
    }

    const limit = LIM[p.er];
    const used = p.uses[p.er] || 0;
    if (TG.includes(p.er) && (!limit || used < limit)) {
      const noRepeat = ['doc', 'pol', 'trk'].includes(p.er);
      const valid = others.filter(x => !noRepeat || p.last[p.er] !== x.id);
      if (valid.length) {
        g.nightActions[p.id] = { t: rand(valid).id };
        return;
      }
    }

    g.nightActions[p.id] = {};
  });
  checkNightComplete();
}

function getVoteTally(g) {
  const tally = {};
  let skipCount = 0;
  g.players.forEach(p => {
    if (p.alive && p.extraVotes > 0) {
      tally[p.id] = (tally[p.id] || 0) + p.extraVotes;
    }
  });
  Object.entries(g.votes).forEach(([voterIdStr, targetId]) => {
    const voter = g.players.find(p => p.id === Number(voterIdStr));
    if (!voter || !voter.alive) return;
    if (targetId === -1) {
      skipCount++;
    } else {
      const target = g.players.find(p => p.id === targetId);
      if (target && target.alive) {
        tally[target.id] = (tally[target.id] || 0) + 1;
      }
    }
  });
  return { tally, skipCount };
}

function checkDayComplete() {
  const g = room.game;
  if (!g || g.ph !== 'day' || g.phaseTransition || g.over) return;
  const alive = g.players.filter(p => p.alive);
  const votedCount = alive.filter(p => g.votes[p.id] !== undefined).length;
  // 初日（Day 1）は人間プレイヤーが全員完了したらボットを待たずに進行可能にして停滞防止
  if (g.day === 1) {
    const aliveHumans = alive.filter(p => !p.isBot);
    const humanDone = aliveHumans.filter(p => g.votes[p.id] !== undefined).length;
    if (aliveHumans.length > 0 && humanDone >= aliveHumans.length) {
      resolveDayPhase();
      return;
    }
  }
  if (votedCount >= alive.length) {
    resolveDayPhase();
  }
}

function resolveDayPhase() {
  const g = room.game;
  if (!g) return;
  const gid = g.gid;
  const alive = g.players.filter(p => p.alive);

  if (g.day === 1) {
    g.players.forEach(p => { p.extraVotes = 0; });
    transitionToNight(gid);
    return;
  }

  const { tally } = getVoteTally(g);
  const majority = Math.floor(alive.length / 2) + 1;
  let exiledPlayer = null;
  let maxVotes = 0;

  alive.forEach(p => {
    const v = tally[p.id] || 0;
    if (v >= majority && v > maxVotes) {
      maxVotes = v;
      exiledPlayer = p;
    }
  });

  g.players.forEach(p => { p.extraVotes = 0; });

  if (!exiledPlayer) {
    transitionToNight(gid);
    return;
  }

  exiledPlayer.alive = false;
  exiledPlayer.exiled = true;
  exiledPlayer.rev = {
    c: exiledPlayer.rc,
    role: exiledPlayer.trueRole,
    t: roleLabel(exiledPlayer.rc, exiledPlayer.trueRole)
  };

  let ghostVictimId = null;
  if (exiledPlayer.trueRole === 'gho') {
    exiledPlayer.ghostWon = true;
    const votersForGhost = alive.filter(p => p.id !== exiledPlayer.id && g.votes[p.id] === exiledPlayer.id);
    if (votersForGhost.length > 0) {
      const victim = rand(votersForGhost);
      victim.alive = false;
      victim.rev = {
        c: victim.rc,
        role: victim.trueRole,
        t: roleLabel(victim.rc, victim.trueRole)
      };
      ghostVictimId = victim.id;
    }
  }

  g.lastExile = {
    id: exiledPlayer.id,
    name: exiledPlayer.name,
    c: exiledPlayer.rc,
    role: exiledPlayer.trueRole,
    roleText: roleLabel(exiledPlayer.rc, exiledPlayer.trueRole),
    ghostVictimId
  };

  const logIcons = [
    { type: 'kick' },
    { type: 'char', id: exiledPlayer.id },
    { type: 'role', c: exiledPlayer.rc, role: exiledPlayer.trueRole }
  ];
  if (ghostVictimId !== null) {
    logIcons.push({ type: 'ghost' }, { type: 'char', id: ghostVictimId });
  }
  addPublicLog(g.day, logIcons);

  g.phaseTransition = 'exile';
  broadcastState();

  scheduleTimer(() => {
    if (!room.game || room.game.gid !== gid) return;
    if (checkGameOver()) {
      triggerToResult(gid);
      return;
    }
    transitionToNight(gid);
  }, PHASE_TIMERS.exile);
}

function transitionToNight(gid) {
  const g = room.game;
  if (!g || g.gid !== gid) return;
  g.ph = 'night';
  g.votes = {};
  g.nightActions = {};
  g.lastExile = null;
  g.players.forEach(p => {
    p.thiefNotice = null;
    p.pendingThiefNotice = null;
    p.nightEvents = [];
  });
  g.phaseTransition = 'toNight';
  broadcastState();

  scheduleTimer(() => {
    if (!room.game || room.game.gid !== gid) return;
    g.phaseTransition = null;
    submitBotNightActions();
    broadcastState();
  }, PHASE_TIMERS.toNight);
}

function checkNightComplete() {
  const g = room.game;
  if (!g || g.ph !== 'night' || g.phaseTransition || g.over) return;
  const alive = g.players.filter(p => p.alive);
  const doneCount = alive.filter(p => g.nightActions[p.id] !== undefined).length;
  if (doneCount >= alive.length) {
    resolveNightPhase();
  }
}

/**
 * 速度順定義（数値が小さいほど先に行動する、同速はランダム）
 * 10: シリアルキラー(sk) - 最速攻撃帯（インポスターより先に動くため1vs1で相打ちにならない）
 * 15: 魔術師(mag)
 * 20: サバイバー(sur)シールド
 * 30: ポリス(pol)・トラッパー(trap)
 * 40: ドクター(doc) - ここで速度10〜30のキル対象を蘇生可能（蘇生された対象は速度50以降の行動が可能）
 * 45: ボマー(bom)起爆
 * 50: インポスター(rc==='r' kill)・シーフ(thf)・挑発者(prov)・ブレイマー(blm)・クリーナー(cln)・ボマー設置
 * 60: 情報系（インベ・ねずみ・ルックアウト・トラッカー）
 */
function getActionSpeed(player, act) {
  if (!player) return 99;
  if (act && act.sh && player.sur) return 20;
  const r = player.trueRole;
  if (r === 'sk') return 10;
  if (r === 'mag') return 15;
  if (r === 'pol' && !act?.kill) return 30;
  if (r === 'trap' && !act?.kill) return 30;
  if (player.trueRole === 'fool' && (player.er === 'pol' || player.er === 'trap')) return 30;
  if (r === 'doc' && !act?.kill) return 40;
  if (player.trueRole === 'fool' && player.er === 'doc') return 40;
  if (r === 'bom' && act?.det) return 45;
  if (['inv', 'rat', 'look', 'trk'].includes(player.er) && !act?.kill) return 60;
  return 50;
}

function resolveNightPhase() {
  const g = room.game;
  if (!g) return;
  const gid = g.gid;

  const aliveAtNightStart = new Set(g.players.filter(p => p.alive).map(p => p.id));

  g.players.forEach(p => {
    p.nightEvents = [];
    p.shieldActive = false;
    p.cleaned = false;
    p.blamed = false;
    p.thiefNotice = null;
    p.pendingThiefNotice = null;
  });

  const actions = {};
  g.players.forEach(p => {
    if (aliveAtNightStart.has(p.id)) {
      actions[p.id] = g.nightActions[p.id] || {};
    }
  });

  const visitedTargets = new Map();
  const recordVisit = (actorId, targetId) => {
    if (!visitedTargets.has(actorId)) visitedTargets.set(actorId, new Set());
    visitedTargets.get(actorId).add(targetId);
  };

  // deathState: playerId -> { dead: boolean, uncurable: boolean, kills: [] }
  const deathState = new Map();
  const getDeathInfo = (id) => {
    if (!deathState.has(id)) {
      deathState.set(id, { dead: false, uncurable: false, kills: [] });
    }
    return deathState.get(id);
  };

  const docSavedTargets = new Set();
  const docAttempts = [];
  const foolDocVisits = [];
  const blockedPlayers = new Set();
  const pendingThiefCopies = [];
  const pendingProvokes = [];
  const activeTrappers = [];
  const activeHouseTraps = new Map();
  const infoChecks = [];

  // サバイバーシールドは攻撃より先に展開されるよう事前チェック
  g.players.forEach(p => {
    if (!p.alive) return;
    const act = actions[p.id];
    if (act && act.sh && p.sur && (p.uses.sur || 0) < 3) {
      p.uses.sur = (p.uses.sur || 0) + 1;
      p.shieldActive = true;
      p.nightEvents.push({ kind: 'self_act', actor: p.id, role: 'sur' });
    }
  });

  const checkAndTriggerHouseTrap = (visitor, targetId) => {
    const traps = activeHouseTraps.get(targetId);
    if (traps && traps.length > 0) {
      const trapEntry = traps.shift();
      trapEntry.triggeredByVisitor = true;
      blockedPlayers.add(visitor.id);

      const visTrigIdx = visitor.nightEvents.push({
        kind: 'trap_triggered', trapperId: trapEntry.player.id, visitorId: visitor.id, house: targetId
      }) - 1;
      const trapTrigIdx = trapEntry.player.nightEvents.push({
        kind: 'trap_triggered', trapperId: trapEntry.player.id, visitorId: visitor.id, house: targetId, anonymousActor: true
      }) - 1;

      queuePrivateLog(trapEntry.player, g.day, [
        { type: 'char', id: trapEntry.player.id },
        { type: 'role', c: 'g', role: 'trap' },
        { type: 'grayChar' }
      ], trapTrigIdx);
      queuePrivateLog(visitor, g.day, [
        { type: 'grayChar' },
        { type: 'role', c: 'g', role: 'trap' },
        { type: 'char', id: visitor.id }
      ], visTrigIdx);
      return true;
    }
    return false;
  };

  // =========================================================================
// server.js 修正①: resolveNightPhase 内の applyAttackToTarget とドクター部分
// （被害者側の nightEvents にも actor を持たせて訪問アニメーションを正常化）
// =========================================================================
  const applyAttackToTarget = (actor, target, info) => {
    const killerIcon = info.isImpostorKill
      ? { type: 'skull' }
      : { type: 'role', c: info.camp, role: info.role };

    if (target.shieldActive) {
      const kIdx = actor.nightEvents.push({
        kind: 'act',
        actor: actor.id,
        target: target.id,
        role: info.isImpostorKill ? '' : info.role,
        camp: info.isImpostorKill ? 'n' : info.camp,
        isKill: true,
        result: 'ok'
      }) - 1;
      queuePrivateLog(actor, g.day, [killerIcon, { type: 'char', id: target.id }, { type: 'mark', val: 'ok' }], kIdx);

      // ★ actor: actor.id を追加し、被害者視点でも訪問者が歩いてくる演出にする
      const shIdx = target.nightEvents.push({
        kind: 'shield_block',
        actor: actor.id,
        target: target.id,
        role: info.isImpostorKill ? '' : info.role,
        camp: info.isImpostorKill ? 'n' : info.camp,
        anonymousActor: true
      }) - 1;
      queuePrivateLog(target, g.day, [{ type: 'role', c: 'b', role: 'sur' }, killerIcon, { type: 'mark', val: 'ok' }], shIdx);
      return;
    }

    const kIdx = actor.nightEvents.push({
      kind: 'act',
      actor: actor.id,
      target: target.id,
      role: info.isImpostorKill ? '' : info.role,
      camp: info.isImpostorKill ? 'n' : info.camp,
      isKill: true,
      result: 'ok'
    }) - 1;
    queuePrivateLog(actor, g.day, [killerIcon, { type: 'char', id: target.id }, { type: 'mark', val: 'ok' }], kIdx);

    // ★ actor: actor.id を追加
    const tKillIdx = target.nightEvents.push({
      kind: 'killed',
      actor: actor.id,
      target: target.id,
      role: info.isImpostorKill ? '' : info.role,
      camp: info.isImpostorKill ? 'n' : info.camp,
      anonymousActor: true
    }) - 1;
    queuePrivateLog(target, g.day, [{ type: 'grayChar' }, killerIcon, { type: 'char', id: target.id }], tKillIdx);

    const dInfo = getDeathInfo(target.id);
    if (docSavedTargets.has(target.id)) {
      const tRevIdx = target.nightEvents.push({
          kind: 'revived', actor: actor.id, target: target.id, saved: true, anonymousActor: true
        }) - 1;
      queuePrivateLog(target, g.day, [{ type: 'grayChar' }, { type: 'role', c: 'g', role: 'doc' }, { type: 'char', id: target.id }], tRevIdx);
      return;
    }

    dInfo.dead = true;
    dInfo.kills.push(info);
  };

  // 全生存プレイヤーを速度順（同速ランダム）でソートして順番に解決
  const orderedActors = g.players
    .filter(p => aliveAtNightStart.has(p.id))
    .map(p => ({ player: p, act: actions[p.id] || {}, speed: getActionSpeed(p, actions[p.id]), tie: Math.random() }))
    .sort((a, b) => (a.speed - b.speed) || (a.tie - b.tie));

  for (const entry of orderedActors) {
    const actor = entry.player;
    const act = entry.act;

    // この時点で死亡状態（かつ未蘇生）またはブロック済みなら行動不可
    if (getDeathInfo(actor.id).dead || blockedPlayers.has(actor.id)) {
      continue;
    }

    if (act.sh && actor.sur) continue;

    // ボマー起爆 (speed: 45)
    if (actor.trueRole === 'bom' && act.det) {
      const bombTargets = g.players.filter(x => aliveAtNightStart.has(x.id) && x.bombPlanted).map(x => x.id);
      if (bombTargets.length > 0) {
        const killedTargets = [];
        const blastEv = { kind: 'bomb_blast', targets: bombTargets, killedTargets };
        g.players.forEach(pl => pl.nightEvents.push(blastEv));

        bombTargets.forEach(tid => {
          const tPlayer = g.players.find(x => x.id === tid);
          if (tPlayer && aliveAtNightStart.has(tPlayer.id)) {
            tPlayer.bombPlanted = false;
            tPlayer.bombed = true;
            if (!tPlayer.shieldActive) {
              const dInfo = getDeathInfo(tPlayer.id);
              dInfo.dead = true;
              dInfo.uncurable = true;
              killedTargets.push(tid);
              const tIdx = tPlayer.nightEvents.length - 1;
              queuePrivateLog(tPlayer, g.day, [
                { type: 'grayChar' },
                { type: 'role', c: 'b', role: 'bom' },
                { type: 'char', id: tPlayer.id }
              ], tIdx);
            }
          }
        });
        const bomIdx = actor.nightEvents.length - 1;
        queuePrivateLog(actor, g.day, [
          { type: 'role', c: 'b', role: 'bom' },
          ...bombTargets.map(tid => ({ type: 'char', id: tid })),
          { type: 'mark', val: 'ok' }
        ], bomIdx);
      }
      continue;
    }

    if (act.t === undefined || act.t === null) continue;
    const target = g.players.find(x => x.id === act.t);
    if (!target || !aliveAtNightStart.has(target.id) || target.id === actor.id) continue;

    // 1. シリアルキラー (speed: 10)
    if (actor.trueRole === 'sk') {
      recordVisit(actor.id, target.id);
      applyAttackToTarget(actor, target, {
        killer: actor,
        role: 'sk',
        camp: 'b',
        isImpostorKill: false,
        isThief: false,
        forceUnknown: true
      });
      continue;
    }

    // 2. 魔術師 (speed: 15) - 呪殺はドクターで防げない（2B仕様整理済み）
    if (actor.trueRole === 'mag' && act.guess) {
      const isCorrect = act.guess === 'imp'
        ? (target.rc === 'r')
        : (act.guess === target.trueRole);

      if (isCorrect) {
        const magEvIdx = actor.nightEvents.push({
          kind: 'mag_cast', actor: actor.id, target: target.id, success: true
        }) - 1;
        queuePrivateLog(actor, g.day, [
          { type: 'role', c: 'b', role: 'mag' },
          { type: 'char', id: target.id },
          { type: 'mark', val: 'ok' }
        ], magEvIdx);

       if (target.shieldActive) {
          const shIdx = target.nightEvents.push({
            kind: 'shield_block', actor: actor.id, target: target.id, role: 'mag', camp: 'b', anonymousActor: true
          }) - 1;
          queuePrivateLog(target, g.day, [
            { type: 'role', c: 'b', role: 'sur' },
            { type: 'role', c: 'b', role: 'mag' },
            { type: 'mark', val: 'ok' }
          ], shIdx);
        } else {
          const dInfo = getDeathInfo(target.id);
          dInfo.dead = true;
          dInfo.uncurable = true;
          const tMagIdx = target.nightEvents.push({
            kind: 'mag_hit', actor: actor.id, target: target.id, anonymousActor: true
          }) - 1;
          queuePrivateLog(target, g.day, [
            { type: 'grayChar' },
            { type: 'role', c: 'b', role: 'mag' },
            { type: 'char', id: target.id }
          ], tMagIdx);
        }
      } else {
        const selfD = getDeathInfo(actor.id);
        selfD.dead = true;
        selfD.uncurable = true;
        actor.isAsh = true;
        // ★ 失敗時は自分の家で灰になるため self_act 扱いにして自宅前ウロウロを防ぐ
        const evIdx1 = actor.nightEvents.push({
          kind: 'mag_cast', actor: actor.id, target: actor.id, success: false
        }) - 1;
        queuePrivateLog(actor, g.day, [
          { type: 'role', c: 'b', role: 'mag' },
          { type: 'char', id: target.id },
          { type: 'mark', val: 'fail' }
        ], evIdx1);
      }
      continue;
    }

    // 3. トラッパー (speed: 30)
    if (actor.trueRole === 'trap' && !act.kill) {
      actor.uses.trap = (actor.uses.trap || 0) + 1;
      recordVisit(actor.id, target.id);
      const placeIdx = actor.nightEvents.push({
        kind: 'trap_place', actor: actor.id, target: target.id
      }) - 1;
      const trEntry = {
        player: actor,
        targetId: target.id,
        stoppedByPolice: false,
        triggeredByVisitor: false,
        placeEventIdx: placeIdx
      };
      activeTrappers.push(trEntry);
      if (!activeHouseTraps.has(target.id)) activeHouseTraps.set(target.id, []);
      activeHouseTraps.get(target.id).push(trEntry);
      continue;
    }

    // 4. ポリス (speed: 30)
    if (actor.trueRole === 'pol' && !act.kill) {
      if (actor.last.pol === target.id) continue;
      actor.last.pol = target.id;
      recordVisit(actor.id, target.id);

      if (checkAndTriggerHouseTrap(actor, target.id)) {
        continue;
      }

      if (target.trueRole === 'sk' || target.trueRole === 'mag') {
        const evIdx = actor.nightEvents.push({
          kind: 'act', actor: actor.id, target: target.id, role: 'pol', camp: actor.camp, result: 'fail'
        }) - 1;
        queuePrivateLog(actor, g.day, [
          { type: 'role', c: actor.camp, role: 'pol' },
          { type: 'char', id: target.id },
          { type: 'mark', val: 'fail' }
        ], evIdx);
        continue;
      }

      blockedPlayers.add(target.id);
      const evIdx = actor.nightEvents.push({
        kind: 'act', actor: actor.id, target: target.id, role: 'pol', camp: actor.camp, result: 'ok'
      }) - 1;
      queuePrivateLog(actor, g.day, [
        { type: 'role', c: actor.camp, role: 'pol' },
        { type: 'char', id: target.id },
        { type: 'mark', val: 'ok' }
      ], evIdx);

      const blkIdx = target.nightEvents.push({
        kind: 'blocked_pol', actor: actor.id, target: target.id, anonymousActor: true
      }) - 1;
      queuePrivateLog(target, g.day, [
        { type: 'grayChar' },
        { type: 'role', c: 'g', role: 'pol' },
        { type: 'char', id: target.id }
      ], blkIdx);
      continue;
    }

    // 5. ドクター (speed: 40) - 先行キルで死亡判定の相手を蘇生し、後続(速度50+)の行動を可能にする
    if (actor.trueRole === 'doc' && !act.kill) {
      if (actor.last.doc === target.id) continue;
      actor.last.doc = target.id;
      recordVisit(actor.id, target.id);
      if (checkAndTriggerHouseTrap(actor, target.id)) continue;

      docSavedTargets.add(target.id);
      const tDeath = getDeathInfo(target.id);
      let savedNow = false;
      if (tDeath.dead && !tDeath.uncurable) {
        tDeath.dead = false;
        tDeath.kills = [];
        savedNow = true;
        const tRevIdx = target.nightEvents.push({
          kind: 'revived', actor: actor.id, target: target.id, saved: true, anonymousActor: true
        }) - 1;
        queuePrivateLog(target, g.day, [
          { type: 'grayChar' },
          { type: 'role', c: 'g', role: 'doc' },
          { type: 'char', id: target.id }
        ], tRevIdx);
      }

      const docEvObj = {
        kind: 'act', actor: actor.id, target: target.id, role: 'doc', camp: actor.camp, result: savedNow ? 'ok' : 'fail'
      };
      const evIdx = actor.nightEvents.push(docEvObj) - 1;
      docAttempts.push({ actor, targetId: target.id, evObj: docEvObj, evIdx, alreadySaved: savedNow });
      continue;
    }

    // 6. バカ (fool)
    if (actor.trueRole === 'fool') {
      recordVisit(actor.id, target.id);
      if (checkAndTriggerHouseTrap(actor, target.id)) continue;
      if (['pol', 'trap', 'doc', 'trk'].includes(actor.er)) actor.last[actor.er] = target.id;

      if (['inv', 'rat', 'look', 'trk'].includes(actor.er)) {
        infoChecks.push({ actor, target, isFool: true });
      } else if (actor.er === 'doc') {
        const randomRes = Math.random() < 0.5 ? 'ok' : 'fail';
        const evIdx = actor.nightEvents.push({
          kind: 'act', actor: actor.id, target: target.id, role: 'doc', camp: 'g', result: randomRes
        }) - 1;
        queuePrivateLog(actor, g.day, [
          { type: 'role', c: 'g', role: 'doc' },
          { type: 'char', id: target.id },
          { type: 'mark', val: randomRes }
        ], evIdx);
        foolDocVisits.push({ actor, target });
      } else {
        const evIdx = actor.nightEvents.push({
          kind: 'act', actor: actor.id, target: target.id, role: actor.er, camp: 'g', result: 'fail'
        }) - 1;
        queuePrivateLog(actor, g.day, [
          { type: 'role', c: 'g', role: actor.er },
          { type: 'char', id: target.id },
          { type: 'mark', val: 'fail' }
        ], evIdx);
      }
      continue;
    }

    // 7. 赤陣営キル (speed: 50)
    if (actor.rc === 'r' && act.kill) {
      recordVisit(actor.id, target.id);
      if (checkAndTriggerHouseTrap(actor, target.id)) continue;
      applyAttackToTarget(actor, target, {
        killer: actor,
        role: actor.trueRole,
        camp: 'r',
        isImpostorKill: true,
        isThief: false,
        forceUnknown: false
      });
      continue;
    }

    // 8. その他能力 (speed: 50 / 60)
    const r = actor.trueRole;
    recordVisit(actor.id, target.id);
    if (checkAndTriggerHouseTrap(actor, target.id)) continue;

    if (r === 'prov') {
      if ((actor.uses.prov || 0) >= (LIM.prov || 2)) continue;
      pendingProvokes.push({ actor, target });
    } else if (r === 'blm') {
      if ((actor.uses.blm || 0) >= (LIM.blm || 2)) continue;
      actor.uses.blm = (actor.uses.blm || 0) + 1;
      target.blamed = true;
      const evIdx = actor.nightEvents.push({
        kind: 'act', actor: actor.id, target: target.id, role: 'blm', camp: 'r', result: 'ok'
      }) - 1;
      queuePrivateLog(actor, g.day, [
        { type: 'role', c: 'r', role: 'blm' },
        { type: 'char', id: target.id },
        { type: 'mark', val: 'ok' }
      ], evIdx);
    } else if (r === 'cln') {
      target.cleaned = true;
      const evIdx = actor.nightEvents.push({
        kind: 'act', actor: actor.id, target: target.id, role: 'cln', camp: 'r', result: 'ok'
      }) - 1;
      queuePrivateLog(actor, g.day, [
        { type: 'role', c: 'r', role: 'cln' },
        { type: 'char', id: target.id },
        { type: 'mark', val: 'ok' }
      ], evIdx);
    } else if (r === 'bom') {
      target.bombPlanted = true;
      const evIdx = actor.nightEvents.push({
        kind: 'act', actor: actor.id, target: target.id, role: 'bom', camp: 'b', result: 'ok'
      }) - 1;
      queuePrivateLog(actor, g.day, [
        { type: 'role', c: 'b', role: 'bom' },
        { type: 'char', id: target.id },
        { type: 'mark', val: 'ok' }
      ], evIdx);
    } else if (r === 'thf') {
      if ((actor.uses.thf || 0) >= (LIM.thf || 1)) continue;
      actor.uses.thf = (actor.uses.thf || 0) + 1;
      applyAttackToTarget(actor, target, {
        killer: actor,
        role: 'thf',
        camp: 'b',
        isImpostorKill: false,
        isThief: true,
        forceUnknown: false
      });
    } else if (['inv', 'rat', 'look', 'trk'].includes(r)) {
      if (r === 'trk') {
        if (actor.last.trk === target.id) continue;
        actor.last.trk = target.id;
      }
      if (r === 'rat') {
        if ((actor.uses.rat || 0) >= (LIM.rat || 1)) continue;
        actor.uses.rat = (actor.uses.rat || 0) + 1;
      }
      infoChecks.push({ actor, target, isFool: false });
    }
  }

  // トラッパー未使用ログ確定
  activeTrappers.forEach(tr => {
    if (!tr.stoppedByPolice && !tr.triggeredByVisitor && tr.placeEventIdx !== undefined) {
      queuePrivateLog(tr.player, g.day, [
        { type: 'char', id: tr.player.id },
        { type: 'role', c: 'g', role: 'trap' }
      ], tr.placeEventIdx);
    }
  });

  // ドクターログ確定
  docAttempts.forEach(({ actor, targetId, evObj, evIdx, alreadySaved }) => {
    evObj.result = alreadySaved ? 'ok' : 'fail';
    queuePrivateLog(actor, g.day, [
      { type: 'role', c: actor.camp, role: 'doc' },
      { type: 'char', id: targetId },
      { type: 'mark', val: alreadySaved ? 'ok' : 'fail' }
    ], evIdx);
  });

  foolDocVisits.forEach(({ actor, target }) => {
    const tDeath = getDeathInfo(target.id);
    if (!target || tDeath.dead || docSavedTargets.has(target.id)) return;
    const tRevIdx = target.nightEvents.push({
      kind: 'revived', actor: actor.id, target: target.id, saved: true, anonymousActor: true
    }) - 1;
    queuePrivateLog(target, g.day, [
      { type: 'grayChar' },
      { type: 'role', c: 'g', role: 'doc' },
      { type: 'char', id: target.id }
    ], tRevIdx);
  });

  // 最終的な死亡確定＆シーフコピー予約
  deathState.forEach((dInfo, targetId) => {
    if (!dInfo.dead) return;
    const target = g.players.find(x => x.id === targetId);
    if (!target) return;
    target.alive = false;
    if (dInfo.kills.some(k => k.forceUnknown || k.role === 'sk')) {
      target.killedByUnknown = true;
    }
    dInfo.kills.forEach(k => {
      if (k.isThief) {
        pendingThiefCopies.push({ thief: k.killer, victim: target });
      }
    });
  });

  // 挑発者の投票加算
  pendingProvokes.forEach(({ actor, target }) => {
    if (!actor.alive) return;
    actor.uses.prov = (actor.uses.prov || 0) + 1;
    target.extraVotes += 2;
    const evIdx = actor.nightEvents.push({
      kind: 'act', actor: actor.id, target: target.id, role: 'prov', camp: actor.camp, result: 'ok'
    }) - 1;
    queuePrivateLog(actor, g.day, [
      { type: 'role', c: actor.camp, role: 'prov' },
      { type: 'char', id: target.id },
      { type: 'mark', val: 'ok' }
    ], evIdx);
  });

  // シーフの役職コピー確定（翌朝に通知＆個人ログ表示するため pendingThiefNotice にセット）
  pendingThiefCopies.forEach(({ thief, victim }) => {
    if (!thief.alive) return;
    thief.rc = victim.rc;
    thief.trueRole = victim.trueRole;
    if (victim.trueRole === 'fool') {
      thief.camp = 'g';
      thief.er = pickFoolFakeRole(g.players);
    } else {
      thief.camp = victim.rc;
      thief.er = victim.trueRole;
    }
    if (victim.trueRole === 'sur') thief.sur = true;
    thief.roleHistory.push({ c: thief.rc, role: thief.trueRole });
    thief.pendingThiefNotice = {
      c: thief.camp,
      role: thief.er,
      label: roleLabel(thief.camp, thief.er),
      victimId: victim.id
    };
  });

  // 情報系役職解決
  const nextMorningRats = [];
  infoChecks.forEach(({ actor, target, isFool }) => {
    if (!actor.alive) return;
    const r = actor.er;
    if (r === 'inv') {
      const greenPool = G.map(x => ({ c: 'g', role: x }));
      const nonGreenPool = [
        ...R.map(x => ({ c: 'r', role: x })),
        ...R_SHARED.map(x => ({ c: 'r', role: x })),
        ...B.map(x => ({ c: 'b', role: x }))
      ];
      let realChoice;
      if (target.blamed) {
        realChoice = { c: 'r', role: rand(R) };
      } else if (target.trueRole === 'fool') {
        realChoice = { c: target.camp, role: target.er };
      } else {
        realChoice = { c: target.rc, role: target.trueRole };
      }

      let choiceIcons;
      if (isFool) {
        const gDecoy = rand(greenPool.filter(x => !(x.c === realChoice.c && x.role === realChoice.role))) || rand(greenPool);
        const ngDecoy = rand(nonGreenPool.filter(x => !(x.c === realChoice.c && x.role === realChoice.role))) || rand(nonGreenPool);
        choiceIcons = shuffle([gDecoy, ngDecoy]);
      } else {
        const oppositePool = (realChoice.c === 'g') ? nonGreenPool : greenPool;
        const decoy = rand(oppositePool);
        choiceIcons = shuffle([realChoice, decoy]);
      }

      const evIdx = actor.nightEvents.push({
        kind: 'act', actor: actor.id, target: target.id, role: 'inv', camp: actor.camp, result: 'ok', choiceIcons
      }) - 1;
      queuePrivateLog(actor, g.day, [
        { type: 'role', c: actor.camp, role: 'inv' },
        { type: 'char', id: target.id },
        ...choiceIcons.map(ic => ({ type: 'role', c: ic.c, role: ic.role }))
      ], evIdx);
    } else if (r === 'rat') {
      const evIdx = actor.nightEvents.push({
        kind: 'act', actor: actor.id, target: target.id, role: 'rat', camp: actor.camp, result: 'ok'
      }) - 1;
      queuePrivateLog(actor, g.day, [
        { type: 'role', c: actor.camp, role: 'rat' },
        { type: 'char', id: target.id },
        { type: 'mark', val: 'ok' }
      ], evIdx);

      let revealedC = target.rc;
      let revealedRole = target.trueRole;
      if (isFool) {
        const fakePool = [
          ...G.map(x => ({ c: 'g', role: x })),
          ...R.map(x => ({ c: 'r', role: x })),
          ...B.map(x => ({ c: 'b', role: x }))
        ].filter(x => !(x.c === target.rc && x.role === target.trueRole));
        const pick = rand(fakePool);
        revealedC = pick.c;
        revealedRole = pick.role;
      } else if (target.blamed) {
        revealedC = 'r';
        revealedRole = 'imp';
      }
      nextMorningRats.push({
        actor: actor.id,
        target: target.id,
        c: revealedC,
        role: revealedRole,
        roleText: roleLabel(revealedC, revealedRole)
      });
    } else if (r === 'look') {
      let visitorIds = [];
      if (!isFool) {
        visitedTargets.forEach((tSet, vId) => {
          if (vId !== actor.id && tSet.has(target.id)) {
            visitorIds.push(vId);
          }
        });
      }
      const evIdx = actor.nightEvents.push({
        kind: 'act', actor: actor.id, target: target.id, role: 'look', camp: actor.camp, result: visitorIds.length ? 'ok' : 'fail', visitorIds
      }) - 1;
      queuePrivateLog(actor, g.day, [
        { type: 'role', c: actor.camp, role: 'look' },
        { type: 'char', id: target.id },
        ...(visitorIds.length
          ? visitorIds.map(vid => ({ type: 'char', id: vid }))
          : [{ type: 'mark', val: 'fail' }])
      ], evIdx);
    } else if (r === 'trk') {
      let destIds = [];
      if (!isFool && visitedTargets.has(target.id)) {
        destIds = Array.from(visitedTargets.get(target.id));
      }
      const evIdx = actor.nightEvents.push({
        kind: 'act', actor: actor.id, target: target.id, role: 'trk', camp: actor.camp, result: destIds.length ? 'ok' : 'fail', destIds
      }) - 1;
      queuePrivateLog(actor, g.day, [
        { type: 'role', c: actor.camp, role: 'trk' },
        { type: 'char', id: target.id },
        ...(destIds.length
          ? destIds.map(did => ({ type: 'char', id: did }))
          : [{ type: 'mark', val: 'fail' }])
      ], evIdx);
    }
  });

  // 新規死亡者リスト作成＆夜の演出再生フェーズ開始
  const newlyDead = [];
  g.players.forEach(p => {
    if (!p.alive && !p.rev) {
      const hideRole = p.cleaned || p.killedByUnknown;
      const revC = hideRole ? 'u' : (p.blamed ? 'r' : p.rc);
      const revRole = hideRole ? 'unknown' : (p.blamed ? 'imp' : p.trueRole);
      const revText = roleLabel(revC, revRole);
      p.rev = { c: revC, role: revRole, t: revText };
      newlyDead.push({
        id: p.id,
        name: p.name,
        c: revC,
        role: revRole,
        roleText: revText
      });
    }
  });

  g.newDeaths = newlyDead;
  g.morningDeathIdx = 0;
  g.pendingMorningRats = nextMorningRats;
  g.morningRats = [];
  g.morningRatIdx = 0;

  const maxEvents = Math.max(0, ...g.players.map(p => p.nightEvents.length));
  const nightAnimMs = maxEvents > 0
    ? maxEvents * PHASE_TIMERS.nightEvent
    : PHASE_TIMERS.nightEmpty;

  g.phaseTransition = 'nightAction';
  broadcastState();

  for (let idx = 0; idx < maxEvents; idx++) {
    scheduleTimer(() => {
      if (!room.game || room.game.gid !== gid) return;
      let anyUpdated = false;
      room.game.players.forEach(pl => {
        if (flushPrivateLogsUpTo(pl, idx)) anyUpdated = true;
      });
      if (anyUpdated) broadcastState();
    }, (idx + 1) * PHASE_TIMERS.nightEvent - 200);
  }

  scheduleTimer(() => {
    if (!room.game || room.game.gid !== gid) return;
    flushAllPendingPrivateLogs();
    startMorningSequence(gid);
  }, nightAnimMs);
}

function startMorningSequence(gid) {
  const g = room.game;
  if (!g || g.gid !== gid) return;

  g.day += 1;
  g.ph = 'day';
  g.votes = {};
  g.nightActions = {};
  g.phaseTransition = 'toDay';

  // 1A: シーフのコピー成功通知と個人ログ履歴を翌朝に反映
  g.players.forEach(p => {
    if (p.pendingThiefNotice) {
      p.thiefNotice = p.pendingThiefNotice;
      p.pendingThiefNotice = null;
      addImmediatePrivateLog(p, g.day, [
        { type: 'role', c: 'b', role: 'thf' },
        { type: 'char', id: p.thiefNotice.victimId },
        { type: 'role', c: p.thiefNotice.c, role: p.thiefNotice.role }
      ]);
    }
  });

  broadcastState();

  scheduleTimer(() => {
    if (!room.game || room.game.gid !== gid) return;

    // =========================================================================
// server.js 修正②: startMorningSequence 内のねずみ有効判定（対象が生存している場合のみ）
// =========================================================================
    const validRats = (g.pendingMorningRats || []).filter(r => {
      const actor = g.players.find(p => p.id === r.actor);
      const target = g.players.find(p => p.id === r.target);
      // ★ target.alive を追加：夜に死亡した対象の役職は見られないようにする
      return actor && actor.alive && target && target.alive;
    });

    if (validRats.length > 0) {
      g.morningRats = validRats.map(r => ({
        actor: r.actor,
        target: r.target,
        c: r.c,
        role: r.role,
        roleText: r.roleText
      }));
      playMorningRats(gid, 0);
      return;
    }

    playMorningDeaths(gid, 0);
  }, PHASE_TIMERS.toDay);
}

function playMorningRats(gid, idx) {
  const g = room.game;
  if (!g || g.gid !== gid) return;

  if (idx < g.morningRats.length) {
    const rInfo = g.morningRats[idx];
    g.phaseTransition = 'morningRat';
    g.morningRatIdx = idx;

    // 全体ログ：使用者キャラ + ねずみアイコン + 対象キャラのみ（役職は非公開）
    addPublicLog(g.day, [
      { type: 'char', id: rInfo.actor },
      { type: 'role', c: 'g', role: 'rat' },
      { type: 'char', id: rInfo.target }
    ]);

    // 個人ログ：ねずみを使った本人にだけ対象の役職を記録（赤ネズミなら赤アイコン）
    const ratActor = g.players.find(p => p.id === rInfo.actor);
    if (ratActor) {
      addImmediatePrivateLog(ratActor, g.day, [
        { type: 'char', id: rInfo.actor },
        { type: 'role', c: ratActor.camp, role: 'rat' },
        { type: 'char', id: rInfo.target },
        { type: 'role', c: rInfo.c, role: rInfo.role }
      ]);
    }

    broadcastState();

    scheduleTimer(() => {
      if (!room.game || room.game.gid !== gid) return;
      playMorningRats(gid, idx + 1);
    }, PHASE_TIMERS.morningRat);
    return;
  }

  playMorningDeaths(gid, 0);
}

function playMorningDeaths(gid, idx) {
  const g = room.game;
  if (!g || g.gid !== gid) return;

  if (idx < g.newDeaths.length) {
    g.phaseTransition = 'morningDeaths';
    g.morningDeathIdx = idx;
    broadcastState();

    scheduleTimer(() => {
      if (!room.game || room.game.gid !== gid) return;
      const deathInfo = g.newDeaths[idx];
      if (deathInfo) {
        addPublicLog(g.day, [
          { type: 'skull' },
          { type: 'char', id: deathInfo.id },
          { type: 'role', c: deathInfo.c, role: deathInfo.role }
        ]);
      }
      playMorningDeaths(gid, idx + 1);
    }, PHASE_TIMERS.morningDeath);
    return;
  }

  // 全員の死亡発表が完了したら newDeaths をクリア（夜移行時に死体が蘇生・帰宅するのを防止）
  g.newDeaths = [];
  g.morningDeathIdx = 0;

  if (checkGameOver()) {
    triggerToResult(gid);
    return;
  }

  g.phaseTransition = null;
  submitBotDayVotes();
  broadcastState();
}

function checkGameOver() {
  const g = room.game;
  if (!g) return false;
  const alive = g.players.filter(p => p.alive);
  const aliveR = alive.filter(p => p.rc === 'r');
  const aliveSK = alive.filter(p => p.trueRole === 'sk');
  const aliveMag = alive.filter(p => p.trueRole === 'mag');
  const aliveBom = alive.filter(p => p.trueRole === 'bom');
  const aliveG = alive.filter(p => p.rc === 'g');

  if (alive.length === 0) {
    const winners = g.players.filter(p => p.ghostWon).map(p => p.id);
    g.over = winners.length ? 'ゴースト勝利！' : '引き分け（全滅）';
    g.winners = winners;
    return true;
  }

  if (aliveSK.length > 0 && alive.length <= 2 && aliveR.length === 0 && aliveMag.length === 0 && aliveBom.length === 0) {
    const winners = new Set(aliveSK.map(p => p.id));
    alive.filter(p => p.sur).forEach(p => winners.add(p.id));
    g.players.filter(p => p.ghostWon).forEach(p => winners.add(p.id));
    g.over = 'シリアルキラー陣営の勝利！';
    g.winners = Array.from(winners);
    return true;
  }

  if (aliveR.length === 0 && aliveSK.length === 0 && alive.length <= 2) {
    if (aliveMag.length > 0 && aliveBom.length === 0) {
      const winners = new Set(aliveMag.map(p => p.id));
      alive.filter(p => p.sur).forEach(p => winners.add(p.id));
      g.players.filter(p => p.ghostWon).forEach(p => winners.add(p.id));
      g.over = '魔術師の勝利！';
      g.winners = Array.from(winners);
      return true;
    }
    if (aliveBom.length > 0 && aliveMag.length === 0) {
      const winners = new Set(aliveBom.map(p => p.id));
      alive.filter(p => p.sur).forEach(p => winners.add(p.id));
      g.players.filter(p => p.ghostWon).forEach(p => winners.add(p.id));
      g.over = 'ボマーの勝利！';
      g.winners = Array.from(winners);
      return true;
    }
  }

  if (aliveR.length > 0 && aliveSK.length === 0 && aliveMag.length === 0 && aliveBom.length === 0) {
    const nonR = alive.length - aliveR.length;
    if (aliveR.length > nonR) {
      const winners = new Set(g.players.filter(p => p.rc === 'r').map(p => p.id));
      alive.filter(p => p.sur).forEach(p => winners.add(p.id));
      g.players.filter(p => p.ghostWon).forEach(p => winners.add(p.id));
      g.over = '赤陣営（インポスター）の勝利！';
      g.winners = Array.from(winners);
      return true;
    }
  }

  if (aliveR.length === 0 && aliveSK.length === 0 && aliveMag.length === 0 && aliveBom.length === 0 && aliveG.length > 0) {
    const winners = new Set(g.players.filter(p => p.rc === 'g').map(p => p.id));
    alive.filter(p => p.sur).forEach(p => winners.add(p.id));
    g.players.filter(p => p.ghostWon).forEach(p => winners.add(p.id));
    g.over = '緑陣営（イノセント）の勝利！';
    g.winners = Array.from(winners);
    return true;
  }

  return false;
}

function triggerToResult(gid) {
  const g = room.game;
  if (!g || g.gid !== gid) return;
  g.phaseTransition = 'toResult';
  broadcastState();

  scheduleTimer(() => {
    if (!room.game || room.game.gid !== gid) return;
    g.phaseTransition = null;
    g.showResult = true;
    broadcastState();
  }, PHASE_TIMERS.toResult);
}

function buildPlayerView(uid) {
  const g = room.game;
  if (!g) return null;

  let mePlayer = g.players.find(p => p.uid === uid);
  const isMidGameSpectator = !mePlayer;

  // 7A: 途中参加観戦者用の仮想ビュー生成
  if (isMidGameSpectator) {
    mePlayer = {
      id: -1,
      uid,
      name: '観戦者',
      color: 10,
      alive: false,
      isAsh: false,
      camp: 'b',
      rc: 'b',
      er: 'unknown',
      uses: {},
      last: {},
      sur: false,
      thiefNotice: null,
      slotIdx: -1,
      privateLogs: [],
      nightEvents: []
    };
  }

  // seq による厳密な時系列ソート保証
  const timeline = [...g.publicLogs, ...(mePlayer.privateLogs || [])].sort((a, b) => {
    if (a.day !== b.day) return a.day - b.day;
    return (a.seq || 0) - (b.seq || 0);
  });

  // 途中観戦者は即座に全役職・爆破状態・夜の動きを閲覧可能
  // =========================================================================
  // server.js 修正③: buildPlayerView 内の票・死亡表示のタイミング制御
  // =========================================================================
  const isNightPhaseOrAnim = (g.ph === 'night' || g.phaseTransition === 'nightAction');

  // ★ 夜フェーズ・夜アニメーション中は挑発者の票を含む全投票数を隠す
  const rawVoteData = isNightPhaseOrAnim ? { tally: {}, skipCount: 0 } : getVoteTally(g);
  const { tally, skipCount } = rawVoteData;

  const aliveCount = g.players.filter(p => p.alive).length;
  const majorityNeeded = Math.floor(aliveCount / 2) + 1;

  // 夜の行動再生中・朝の移動中・ねずみ演出中のみ、昨晩の死亡者をまだ公開しない
  const isNightAnim = (g.ph === 'night' && g.phaseTransition === 'nightAction');
  const unrevealedDeathIds = new Set();
  if (Array.isArray(g.newDeaths)) {
    if (isNightAnim || g.phaseTransition === 'toDay' || g.phaseTransition === 'morningRat') {
      g.newDeaths.forEach(d => unrevealedDeathIds.add(d.id));
    } else if (g.phaseTransition === 'morningDeaths') {
      g.newDeaths.slice((g.morningDeathIdx || 0) + 1).forEach(d => unrevealedDeathIds.add(d.id));
    }
  }

  // 昨晩死亡した未発表の死者が朝フェーズに入った場合のみ家の中に隠す（前日以前の死者は対象外）
  const isMorningBeforeReveal = (
    g.phaseTransition === 'toDay' ||
    g.phaseTransition === 'morningRat' ||
    g.phaseTransition === 'morningDeaths'
  );

  const isNewlyDeadTonight = (!isMidGameSpectator && !mePlayer.alive && unrevealedDeathIds.has(mePlayer.id));
  const canSeeAllRoles = isMidGameSpectator || (!mePlayer.alive && !isNewlyDeadTonight);
  const spMode = g.specialMode || 'none';

  const playersView = g.players.map(p => {
    const isMate = (!isMidGameSpectator && mePlayer.rc === 'r' && p.rc === 'r' && p.id !== mePlayer.id);
    const isUnrevealedDead = unrevealedDeathIds.has(p.id);

    // 未発表の死者は全体目線ではまだ「死亡確定（deadアイコン・役職公開）」を出さない
    const apparentAlive = isUnrevealedDead ? true : p.alive;
    const apparentRev = isUnrevealedDead ? null : (p.rev || null);
    const apparentIsAsh = isUnrevealedDead ? false : p.isAsh;
    // ★ 未発表の死者が朝フェーズに入った場合、家の中から出てこないようにするフラグ
    const hiddenInHouse = isUnrevealedDead && isMorningBeforeReveal;

    let knownFactionCamp = '';
    if (!isMidGameSpectator && p.id !== mePlayer.id) {
      if (spMode === 'fanatic') {
        if (mePlayer.rc === 'b' && p.rc === 'r') {
          knownFactionCamp = 'r';
        }
      } else if (spMode === 'whisper') {
        if (mePlayer.rc === 'b' && p.rc === 'r') {
          knownFactionCamp = 'r';
        } else if (mePlayer.rc === 'r' && p.rc === 'b') {
          knownFactionCamp = 'b';
        }
      }
    }

    const fullRoleData = g.showResult
      ? {
          text: p.roleHistory.map(rh => roleLabel(rh.c, rh.role)).join(' ➔ '),
          icons: p.roleHistory.map(rh => ({ c: rh.c, role: rh.role }))
        }
      : null;
    const deadReveal = canSeeAllRoles
      ? { c: p.rc, role: p.trueRole, t: roleLabel(p.rc, p.trueRole) }
      : null;

    return {
      id: p.id,
      name: p.name,
      color: p.color,
      alive: apparentAlive,
      hiddenInHouse,
      exiled: !!p.exiled,
      isAsh: apparentIsAsh,
      bombed: p.bombed,
      mate: isMate,
      knownFactionCamp,
      rev: apparentRev,
      deadReveal,
      fullRoleData
    };
  });

  const campOrder = { g: 0, r: 1, b: 2 };
  const otherSlots = [];
  let mySlotItem = null;

  g.roleBarBase.forEach(slot => {
    if (!isMidGameSpectator && slot.slotIdx === mePlayer.slotIdx) {
      mySlotItem = {
        c: mePlayer.camp,
        role: mePlayer.er,
        isMe: true
      };
    } else {
      otherSlots.push({
        c: slot.c,
        role: slot.role,
        isMe: false
      });
    }
  });

  otherSlots.sort((a, b) => {
    const ca = campOrder[a.c] ?? 9;
    const cb = campOrder[b.c] ?? 9;
    if (ca !== cb) return ca - cb;
    const aRand = !a.role;
    const bRand = !b.role;
    if (aRand !== bRand) return aRand ? -1 : 1;
    if (!a.role && !b.role) return 0;
    return String(a.role).localeCompare(String(b.role));
  });

  const roleBar = mySlotItem ? [...otherSlots, mySlotItem] : otherSlots;
  const bombsCount = g.players.filter(x => x.alive && x.bombPlanted).length;

  return {
    gid: g.gid,
    day: g.day,
    ph: g.ph,
    over: g.over,
    winners: g.winners,
    specialMode: spMode,
    isSpectator: isMidGameSpectator,
    me: {
      id: mePlayer.id,
      name: mePlayer.name,
      color: mePlayer.color,
      alive: unrevealedDeathIds.has(mePlayer.id) ? true : mePlayer.alive,
      isAsh: unrevealedDeathIds.has(mePlayer.id) ? false : mePlayer.isAsh,
      camp: mePlayer.camp,
      rc: mePlayer.rc,
      er: mePlayer.er,
      label: isMidGameSpectator ? '観戦者' : roleLabel(mePlayer.camp, mePlayer.er),
      uses: mePlayer.uses,
      last: mePlayer.last,
      bombs: bombsCount,
      sur: mePlayer.sur,
      thiefNotice: mePlayer.thiefNotice
    },
    players: playersView,
    timeline,
    tally,
    skipCount,
    majorityNeeded,
    myVote: isMidGameSpectator ? undefined : g.votes[mePlayer.id],
    roleBar,
    myNightEvents: mePlayer.nightEvents || [],
    newDeaths: g.newDeaths || [],
    morningDeathIdx: g.morningDeathIdx || 0,
    morningRats: (g.morningRats || []).map(r => {
      const canSeeRatRole = canSeeAllRoles || r.actor === mePlayer.id;
      return canSeeRatRole
        ? r
        : { actor: r.actor, target: r.target, c: null, role: null, roleText: '' };
    }),
    morningRatIdx: g.morningRatIdx || 0,
    lastExile: g.lastExile
  };
}

function broadcastState() {
  const errors = validateSlots();
  const slotsWithLabel = room.slots.map(s => ({
    c: s.c,
    role: s.role || null,
    label: slotLabel(s.c, s.role)
  }));

  room.users.forEach(u => {
    if (!u.online || !u.socketId) return;
    const sock = io.sockets.sockets.get(u.socketId);
    if (!sock) return;

    let progress = { done: 0, total: 0 };
    let submitted = false;
    let myNightAction = null;

    if (room.mode === 'game' && room.game) {
      const g = room.game;
      const alive = g.players.filter(p => p.alive);
      const meP = g.players.find(p => p.uid === u.uid);
      if (g.ph === 'day') {
        progress = {
          done: alive.filter(p => g.votes[p.id] !== undefined).length,
          total: alive.length
        };
        submitted = meP ? (g.votes[meP.id] !== undefined) : false;
      } else {
        progress = {
          done: alive.filter(p => g.nightActions[p.id] !== undefined).length,
          total: alive.length
        };
        submitted = meP ? (g.nightActions[meP.id] !== undefined) : false;
        myNightAction = meP ? (g.nightActions[meP.id] || null) : null;
      }
    }

    sock.emit('state', {
      mode: room.mode,
      hostUid: room.hostUid,
      users: room.users.map(x => ({
        uid: x.uid,
        name: x.name,
        color: x.color,
        online: x.online
      })),
      totalPlayers: room.slots.length,
      slots: slotsWithLabel,
      settings: room.settings,
      chatMessages: room.chatMessages,
      errors,
      showResult: room.game ? room.game.showResult : false,
      phaseTransition: room.game ? room.game.phaseTransition : null,
      submitted,
      myNightAction,
      progress,
      view: room.mode === 'game' ? buildPlayerView(u.uid) : null,
      meta: META
    });
  });
}

io.on('connection', (socket) => {
  let currentUid = null;

  socket.on('join', ({ uid, name, preferredColor }) => {
    if (!uid) return;
    currentUid = uid;
    const cleanName = String(name || 'プレイヤー').trim().slice(0, 12) || 'プレイヤー';

    let user = room.users.find(u => u.uid === uid);
    if (!user) {
      // 7A: ゲーム進行中の途中参加も観戦者として即時受け入れ
      user = {
        uid,
        name: cleanName,
        color: getAvailableColor(preferredColor),
        online: true,
        socketId: socket.id
      };
      room.users.push(user);
    } else {
      user.name = cleanName;
      user.online = true;
      user.socketId = socket.id;
      if (room.mode === 'lobby' && typeof preferredColor === 'number') {
        user.color = getAvailableColor(preferredColor, uid);
      }
    }

    if (!room.hostUid || !room.users.some(u => u.uid === room.hostUid && u.online)) {
      room.hostUid = uid;
    }

    broadcastState();
  });

  socket.on('transferHost', (targetUid) => {
    if (currentUid !== room.hostUid) return;
    const target = room.users.find(u => u.uid === targetUid && u.online);
    if (target) {
      room.hostUid = target.uid;
      broadcastState();
    }
  });

  socket.on('kickUser', (targetUid) => {
    if (currentUid !== room.hostUid || targetUid === currentUid) return;
    const idx = room.users.findIndex(u => u.uid === targetUid);
    if (idx >= 0) {
      const [kicked] = room.users.splice(idx, 1);
      if (kicked.socketId) {
        const s = io.sockets.sockets.get(kicked.socketId);
        if (s) s.emit('kicked');
      }
      broadcastState();
    }
  });

  socket.on('selectColor', (colorId) => {
    if (room.mode !== 'lobby') return;
    const user = room.users.find(u => u.uid === currentUid);
    if (!user) return;
    const isTaken = room.users.some(u => u.uid !== currentUid && u.color === colorId);
    if (!isTaken && colorId >= 0 && colorId < COLORS.length) {
      user.color = colorId;
      broadcastState();
    }
  });

  socket.on('updateConfig', ({ totalPlayers, slots, settings }) => {
    if (room.mode !== 'lobby' || currentUid !== room.hostUid) return;
    if (Array.isArray(slots)) {
      room.slots = slots.slice(0, 20)
        .filter(s => !(s.c === 'r' && s.role === 'doc'))
        .map(s => ({
          c: ['g', 'r', 'b'].includes(s.c) ? s.c : 'g',
          role: s.role || null
        }));
      room.totalPlayers = room.slots.length;
    } else if (typeof totalPlayers === 'number') {
      const clamped = Math.max(3, Math.min(20, Math.floor(totalPlayers)));
      while (room.slots.length < clamped) {
        room.slots.push({ c: 'g', role: null });
      }
      while (room.slots.length > clamped) {
        room.slots.pop();
      }
      room.totalPlayers = clamped;
    }
    if (settings && typeof settings === 'object') {
      if (['none', 'fanatic', 'whisper'].includes(settings.specialMode)) {
        room.settings.specialMode = settings.specialMode;
      }
      if (settings.randomPools && typeof settings.randomPools === 'object') {
        ['g', 'r', 'b'].forEach(c => {
          if (Array.isArray(settings.randomPools[c])) {
            const allowed = DEFAULT_RANDOM_POOLS[c];
            room.settings.randomPools[c] = settings.randomPools[c].filter(r => allowed.includes(r));
          }
        });
      }
    }
    broadcastState();
  });

  socket.on('sendLobbyChat', (text) => {
    if (room.mode !== 'lobby') return;
    const user = room.users.find(u => u.uid === currentUid);
    if (!user) return;
    const clean = String(text || '').trim().slice(0, 120);
    if (!clean) return;
    room.chatMessages.push({
      id: Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      uid: user.uid,
      name: user.name,
      color: user.color,
      text: clean
    });
    if (room.chatMessages.length > 200) {
      room.chatMessages.splice(0, room.chatMessages.length - 200);
    }
    broadcastState();
  });

  socket.on('startGame', () => {
    if (room.mode !== 'lobby' || currentUid !== room.hostUid) return;
    if (validateSlots().length > 0) return;
    startNewGame();
  });

  socket.on('submitAction', (payload) => {
    if (room.mode !== 'game' || !room.game || room.game.phaseTransition || room.game.over) return;
    const g = room.game;
    const me = g.players.find(p => p.uid === currentUid);
    if (!me || !me.alive) return;

    if (g.ph === 'day') {
      if (g.votes[me.id] !== undefined) return;
      const targetId = Number(payload);
      if (targetId === -1 || g.players.some(p => p.id === targetId && p.alive)) {
        g.votes[me.id] = targetId;
        broadcastState();
        checkDayComplete();
      }
    } else if (g.ph === 'night') {
      const act = (payload && typeof payload === 'object') ? payload : {};
      if (act.t !== undefined && act.t !== null) {
        const target = g.players.find(p => p.id === Number(act.t));
        if (!target || !target.alive || target.id === me.id) return;
      }
      g.nightActions[me.id] = act;
      broadcastState();
      checkNightComplete();
    }
  });

  socket.on('cancelNightAction', () => {
    if (room.mode !== 'game' || !room.game || room.game.ph !== 'night' || room.game.phaseTransition) return;
    const g = room.game;
    const me = g.players.find(p => p.uid === currentUid);
    if (!me || !me.alive) return;
    delete g.nightActions[me.id];
    broadcastState();
  });

  // 朝フェーズの長演出・停滞時のホスト強制スキップ
  socket.on('skipMorningTransition', () => {
    if (room.mode !== 'game' || !room.game || currentUid !== room.hostUid) return;
    const g = room.game;
    if (g.over) return;
    if (g.phaseTransition === 'toDay' || g.phaseTransition === 'morningRat' || g.phaseTransition === 'morningDeaths') {
      clearTransitionTimers();
      // 未消化の朝ログを確定させてから昼フェーズへ移行
      if (g.phaseTransition === 'toDay' && Array.isArray(g.pendingMorningRats)) {
        g.morningRats = g.pendingMorningRats.filter(r => {
          const a = g.players.find(p => p.id === r.actor);
          const t = g.players.find(p => p.id === r.target);
          return a && a.alive && t && t.alive;
        });
        g.morningRats.forEach(rInfo => {
          addPublicLog(g.day, [
            { type: 'char', id: rInfo.actor },
            { type: 'role', c: 'g', role: 'rat' },
            { type: 'char', id: rInfo.target }
          ]);
          const ratActor = g.players.find(p => p.id === rInfo.actor);
          if (ratActor) {
            addImmediatePrivateLog(ratActor, g.day, [
              { type: 'char', id: rInfo.actor },
              { type: 'role', c: ratActor.camp, role: 'rat' },
              { type: 'char', id: rInfo.target },
              { type: 'role', c: rInfo.c, role: rInfo.role }
            ]);
          }
        });
      } else if (g.phaseTransition === 'morningRat' && Array.isArray(g.morningRats)) {
        for (let i = (g.morningRatIdx || 0) + 1; i < g.morningRats.length; i++) {
          const rInfo = g.morningRats[i];
          addPublicLog(g.day, [
            { type: 'char', id: rInfo.actor },
            { type: 'role', c: 'g', role: 'rat' },
            { type: 'char', id: rInfo.target }
          ]);
          const ratActor = g.players.find(p => p.id === rInfo.actor);
          if (ratActor) {
            addImmediatePrivateLog(ratActor, g.day, [
              { type: 'char', id: rInfo.actor },
              { type: 'role', c: ratActor.camp, role: 'rat' },
              { type: 'char', id: rInfo.target },
              { type: 'role', c: rInfo.c, role: rInfo.role }
            ]);
          }
        }
      }

      const startDeathIdx = (g.phaseTransition === 'morningDeaths') ? (g.morningDeathIdx || 0) : 0;
      for (let i = startDeathIdx; i < (g.newDeaths || []).length; i++) {
        const deathInfo = g.newDeaths[i];
        if (deathInfo) {
          addPublicLog(g.day, [
            { type: 'skull' },
            { type: 'char', id: deathInfo.id },
            { type: 'role', c: deathInfo.c, role: deathInfo.role }
          ]);
        }
      }

      g.newDeaths = [];
      g.morningDeathIdx = 0;

      if (checkGameOver()) {
        triggerToResult(g.gid);
        return;
      }
      g.phaseTransition = null;
      submitBotDayVotes();
      broadcastState();
    }
  });

  socket.on('forceAdvance', () => {
    if (room.mode !== 'game' || !room.game || currentUid !== room.hostUid) return;
    const g = room.game;
    if (g.phaseTransition || g.over) return;
    if (g.ph === 'day') {
      g.players.forEach(p => {
        if (p.alive && g.votes[p.id] === undefined) g.votes[p.id] = -1;
      });
      resolveDayPhase();
    } else {
      g.players.forEach(p => {
        if (p.alive && g.nightActions[p.id] === undefined) g.nightActions[p.id] = {};
      });
      resolveNightPhase();
    }
  });

  socket.on('backToLobby', () => {
    if (currentUid !== room.hostUid) return;
    clearTransitionTimers();
    room.mode = 'lobby';
    room.game = null;
    room.users = room.users.filter(u => u.online);
    broadcastState();
  });

  socket.on('disconnect', () => {
    if (!currentUid) return;
    const user = room.users.find(u => u.uid === currentUid && u.socketId === socket.id);
    if (user) {
      user.online = false;
      user.socketId = null;
      if (room.hostUid === currentUid) {
        const nextHost = room.users.find(u => u.online);
        if (nextHost) room.hostUid = nextHost.uid;
      }
      broadcastState();
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Mask Village server running on port ${PORT}`);
});