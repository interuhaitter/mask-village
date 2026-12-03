/**
 * Mask Village - Game Engine (engine.js)
 * 役職定義・速度順夜解決・シーフ/魔術師/SK/ドクター/サバイバー/バカ/ボマー/ねずみ処理・途中観戦・特殊モード対応
 */

const ROLES = {
  // 青陣営（市民側）
  citizen:      { id: 'citizen',      name: '市民',               camp: 'blue',  emoji: '🧑', speed: 50 },
  investigator: { id: 'investigator', name: 'インベスティゲーター', camp: 'blue',  emoji: '🔍', speed: 40 },
  fool:         { id: 'fool',         name: 'バカ',               camp: 'blue',  emoji: '🃏', speed: 40 },
  doctor:       { id: 'doctor',       name: 'ドクター',           camp: 'blue',  emoji: '💉', speed: 30 },
  medium:       { id: 'medium',       name: '霊媒師',             camp: 'blue',  emoji: '👻', speed: 45 },
  sheriff:      { id: 'sheriff',      name: '保安官',             camp: 'blue',  emoji: '🔫', speed: 25 },
  lookout:      { id: 'lookout',      name: '見張り',             camp: 'blue',  emoji: '🔭', speed: 35 },
  mayor:        { id: 'mayor',        name: '村長',               camp: 'blue',  emoji: '🎖️', speed: 50 },

  // 赤陣営（インポスター側）
  impostor:     { id: 'impostor',     name: 'インポスター',       camp: 'red',   emoji: '🔪', speed: 20 },
  janitor:      { id: 'janitor',      name: '掃除屋',             camp: 'red',   emoji: '🧹', speed: 22 },
  framer:       { id: 'framer',       name: 'フレーマー',         camp: 'red',   emoji: '🖼️', speed: 15 },
  madman:       { id: 'madman',       name: '狂人',               camp: 'red',   emoji: '🎭', speed: 50 },

  // 第三陣営（ニュートラル）
  sk:           { id: 'sk',           name: 'シリアルキラー',     camp: 'third', emoji: '🪓', speed: 10 },
  magician:     { id: 'magician',     name: '魔術師',             camp: 'third', emoji: '🎩', speed: 18 },
  bomber:       { id: 'bomber',       name: 'ボマー',             camp: 'third', emoji: '💣', speed: 16 },
  thief:        { id: 'thief',        name: 'シーフ',             camp: 'third', emoji: '🦊', speed: 12 },
  survivor:     { id: 'survivor',     name: 'サバイバー',         camp: 'third', emoji: '🛡️', speed: 5  },
  rat:          { id: 'rat',          name: 'ねずみ',             camp: 'third', emoji: '🐭', speed: 38 },
  jester:       { id: 'jester',       name: 'ジェスター',         camp: 'third', emoji: '🤡', speed: 50 }
};

// インベスティゲーター / バカ用の2択結果ペアテーブル
const INVEST_PAIRS = {
  citizen:      ['citizen', 'jester'],
  investigator: ['investigator', 'fool'],
  fool:         ['investigator', 'fool'],
  doctor:       ['doctor', 'sk'],
  medium:       ['medium', 'janitor'],
  sheriff:      ['sheriff', 'impostor'],
  lookout:      ['lookout', 'magician'],
  mayor:        ['mayor', 'bomber'],
  impostor:     ['sheriff', 'impostor'],
  janitor:      ['medium', 'janitor'],
  framer:       ['framer', 'thief'],
  madman:       ['madman', 'survivor'],
  sk:           ['doctor', 'sk'],
  magician:     ['lookout', 'magician'],
  bomber:       ['mayor', 'bomber'],
  thief:        ['framer', 'thief'],
  survivor:     ['madman', 'survivor'],
  rat:          ['rat', 'citizen'],
  jester:       ['citizen', 'jester']
};

class GameEngine {
  constructor() {
    this.reset();
  }

  reset() {
    this.GM = {
      phase: 'lobby', // lobby, night, morning, day, result
      day: 0,
      players: [],
      specialMode: 'normal', // normal, fanatic, whisper
      randomPools: [],
      chat: [],
      factionChat: [],
      nightActions: {},
      votes: {},
      bombs: {},        // targetId -> bomberId (設置中)
      explodedIds: [],  // 爆破済みの家ID一覧（リロード・途中観戦復元用）
      morningRats: [],
      publicNightEvents: [],
      lastExiled: null,
      winner: null,
      winReason: ''
    };
  }

  /**
   * プレイヤー登録（ゲーム進行中の途中参加は即座に観戦モード扱い）
   */
  addPlayer(id, name, icon = '🧑', isHost = false) {
    const existing = this.GM.players.find(p => p.id === id);
    if (existing) {
      existing.name = name || existing.name;
      existing.icon = icon || existing.icon;
      return existing;
    }

    const isMidGame = (this.GM.phase !== 'lobby');
    const p = {
      id,
      name,
      icon,
      isHost: isMidGame ? false : isHost,
      role: null,
      alive: !isMidGame,       // 途中参加は最初から死亡（観戦者）扱い
      spectator: isMidGame,    // 途中参加フラグ
      exiled: false,
      investMarks: {},         // targetId -> ['roleA', 'roleB']
      shieldsLeft: 0,
      nightEvents: [],
      logs: isMidGame ? ['ゲーム進行中に参加したため、観戦モードで参加しています。'] : []
    };
    this.GM.players.push(p);
    return p;
  }

  removePlayer(id) {
    // ロビー中のみ削除、進行中は観戦扱い維持
    if (this.GM.phase === 'lobby') {
      this.GM.players = this.GM.players.filter(p => p.id !== id);
    }
  }

  /**
   * 役職割り当て＆ゲーム開始
   */
  assign(roles, randomPools = [], specialMode = 'normal') {
    const activePlayers = this.GM.players.filter(p => !p.spectator);
    if (activePlayers.length !== roles.length) {
      throw new Error(`参加人数(${activePlayers.length})と役職数(${roles.length})が一致しません`);
    }

    this.GM.specialMode = specialMode || 'normal';
    this.GM.randomPools = Array.isArray(randomPools) ? [...randomPools] : [];

    const poolCopy = [...this.GM.randomPools];
    const resolvedRoles = roles.map(r => {
      if (r !== 'random') return r;
      if (poolCopy.length > 0) {
        const idx = Math.floor(Math.random() * poolCopy.length);
        return poolCopy.splice(idx, 1)[0];
      }
      const fallback = ['citizen', 'investigator', 'doctor', 'impostor'];
      return fallback[Math.floor(Math.random() * fallback.length)];
    });

    // Fisher-Yates シャッフル
    for (let i = resolvedRoles.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [resolvedRoles[i], resolvedRoles[j]] = [resolvedRoles[j], resolvedRoles[i]];
    }

    activePlayers.forEach((p, idx) => {
      p.role = resolvedRoles[idx];
      p.alive = true;
      p.exiled = false;
      p.investMarks = {};
      p.shieldsLeft = (p.role === 'survivor') ? 3 : 0;
      p.nightEvents = [];
      p.logs = [`あなたの役職は【${ROLES[p.role]?.name || p.role}】です。`];
    });

    this.GM.day = 1;
    this.GM.phase = 'night';
    this.GM.nightActions = {};
    this.GM.votes = {};
    this.GM.bombs = {};
    this.GM.explodedIds = [];
    this.GM.morningRats = [];
    this.GM.publicNightEvents = [];
    this.GM.lastExiled = null;
    this.GM.winner = null;
    this.GM.winReason = '';
  }

  /**
   * 夜アクション登録
   */
  submitNightAction(actorId, type, targetId) {
    if (this.GM.phase !== 'night') return false;
    const actor = this.GM.players.find(p => p.id === actorId && p.alive);
    if (!actor) return false;

    this.GM.nightActions[actorId] = {
      actorId,
      role: actor.role,
      type,
      targetId: targetId || null
    };
    return true;
  }

  /**
   * 夜フェーズ解決（速度順・同速ランダム・ドクター蘇生・サバイバーシールド・シーフ・魔術師対応）
   */
  resolveNight() {
    const GM = this.GM;
    GM.morningRats = [];
    GM.publicNightEvents = [];
    GM.players.forEach(p => { p.nightEvents = []; });

    // 行動リストを速度昇順（数値が小さいほど速い）、同速はランダム順でソート
    const actionList = Object.values(GM.nightActions)
      .map(act => {
        const actor = GM.players.find(p => p.id === act.actorId);
        const baseSpeed = actor && ROLES[actor.role] ? ROLES[actor.role].speed : 50;
        return { ...act, speed: baseSpeed, tieBreaker: Math.random() };
      })
      .sort((a, b) => (a.speed - b.speed) || (a.tieBreaker - b.tieBreaker));

    // 夜中の状態管理
    const shieldedIds = new Set();        // サバイバーシールド展開中
    const doctorProtectedIds = new Set(); // ドクター治療対象
    const framedIds = new Set();          // フレーマー細工対象
    const deadMap = new Map();            // playerId -> { cause, killerId, killedAtSpeed, revived }
    const visits = {};                    // targetId -> [visitorId...]

    const recordVisit = (visitorId, targetId) => {
      if (!targetId) return;
      if (!visits[targetId]) visits[targetId] = [];
      visits[targetId].push(visitorId);
    };

    const killPlayer = (target, cause, killerId, speed) => {
      if (!target || !target.alive) return false;
      // サバイバーシールドは攻撃を防ぐ
      if (shieldedIds.has(target.id)) {
        target.nightEvents.push({
          type: 'shield_block',
          text: '🛡️ シールドが夜の襲撃を防ぎきった！'
        });
        target.logs.push('【シールド】夜の攻撃を防ぎました。');
        return false;
      }
      // 既に死亡判定済みなら上書きしない
      const existing = deadMap.get(target.id);
      if (existing && !existing.revived) return false;

      deadMap.set(target.id, {
        cause,
        killerId,
        killedAtSpeed: speed,
        revived: false
      });
      return true;
    };

    // 速度順に1アクションずつ解決
    for (const act of actionList) {
      const actor = GM.players.find(p => p.id === act.actorId);
      if (!actor || !actor.alive) continue;

      // この時点で既に死亡判定を受けており、かつ蘇生されていない場合は行動不能
      const actorDeath = deadMap.get(actor.id);
      if (actorDeath && !actorDeath.revived) {
        continue;
      }

      const target = act.targetId ? GM.players.find(p => p.id === act.targetId) : null;
      const role = actor.role;

      // 1. サバイバー：シールド展開 (speed: 5)
      if (role === 'survivor' && act.type === 'shield') {
        if (actor.shieldsLeft > 0) {
          actor.shieldsLeft -= 1;
          shieldedIds.add(actor.id);
          actor.logs.push(`【シールド】防弾ベストを使用しました（残り${actor.shieldsLeft}回）。`);
        }
        continue;
      }

      // 2. シリアルキラー (SK)：単独襲撃 (speed: 10 - 最速攻撃帯なのでインポスターより先に動く)
      if (role === 'sk' && target) {
        recordVisit(actor.id, target.id);
        killPlayer(target, 'sk', actor.id, act.speed);
        continue;
      }

      // 3. シーフ：役職コピー (speed: 12)
      if (role === 'thief' && target && target.id !== actor.id) {
        recordVisit(actor.id, target.id);
        const copiedRole = target.role;
        const copiedName = ROLES[copiedRole]?.name || copiedRole;
        actor.role = copiedRole;
        if (copiedRole === 'survivor') actor.shieldsLeft = 3;

        // 翌朝にコピー成功の通知演出＆個人ログ履歴を追加（翌日の昼投票制限はなし）
        actor.nightEvents.push({
          type: 'thief_copy',
          targetId: target.id,
          copiedRole,
          text: `🦊 ${target.name} から役職【${copiedName}】のコピーに成功した！`
        });
        actor.logs.push(`【シーフ成功】${target.name} の役職【${copiedName}】をコピーしました。`);
        continue;
      }

      // 4. フレーマー：偽装工作 (speed: 15)
      if (role === 'framer' && target) {
        recordVisit(actor.id, target.id);
        framedIds.add(target.id);
        continue;
      }

      // 5. ボマー：爆弾設置・起爆 (speed: 16)
      if (role === 'bomber') {
        if (act.type === 'detonate') {
          const plantedTargets = Object.entries(GM.bombs)
            .filter(([, bId]) => bId === actor.id)
            .map(([tId]) => tId);

          plantedTargets.forEach(tId => {
            const victim = GM.players.find(p => p.id === tId);
            if (victim && victim.alive) {
              // 爆破はシールド貫通
              deadMap.set(victim.id, {
                cause: 'bomber',
                killerId: actor.id,
                killedAtSpeed: act.speed,
                revived: false
              });
              if (!GM.explodedIds.includes(victim.id)) {
                GM.explodedIds.push(victim.id);
              }
              GM.publicNightEvents.push({
                type: 'bomb_explode',
                actorId: actor.id,
                targetId: victim.id,
                text: `💥 轟音とともに ${victim.name} の家が爆破された！`
              });
            }
            delete GM.bombs[tId];
          });
        } else if (act.type === 'plant' && target) {
          recordVisit(actor.id, target.id);
          GM.bombs[target.id] = actor.id;
          actor.logs.push(`【爆弾設置】${target.name} の家に爆弾を仕掛けました。`);
        }
        continue;
      }

      // 6. 魔術師：呪殺 (speed: 18)
      // ※仕様2B: 呪殺はドクター治療で防げない（無効な docSavedTargets 分岐を削除）
      if (role === 'magician' && target) {
        recordVisit(actor.id, target.id);
        deadMap.set(target.id, {
          cause: 'magician_curse',
          killerId: actor.id,
          killedAtSpeed: act.speed,
          revived: false,
          uncurable: true
        });
        actor.logs.push(`【呪殺】${target.name} に死の呪いをかけました。`);
        continue;
      }

      // 7. インポスター：襲撃 (speed: 20)
      if (role === 'impostor' && target) {
        recordVisit(actor.id, target.id);
        killPlayer(target, 'impostor', actor.id, act.speed);
        continue;
      }

      // 8. 掃除屋：死体清掃 (speed: 22)
      if (role === 'janitor' && target) {
        recordVisit(actor.id, target.id);
        const dInfo = deadMap.get(target.id);
        if (dInfo && !dInfo.revived) {
          dInfo.cleaned = true;
          const rName = ROLES[target.role]?.name || target.role;
          actor.nightEvents.push({
            type: 'janitor_clean',
            targetId: target.id,
            text: `🧹 ${target.name} の痕跡を消し去った（元役職：【${rName}】）。`
          });
          actor.logs.push(`【清掃】${target.name} の役職は【${rName}】でした。`);
        }
        continue;
      }

      // 9. 保安官：射殺 (speed: 25)
      if (role === 'sheriff' && target) {
        recordVisit(actor.id, target.id);
        const tCamp = ROLES[target.role]?.camp;
        const isGuilty = (tCamp === 'red' || target.role === 'sk' || target.role === 'magician' || target.role === 'bomber' || framedIds.has(target.id));
        if (isGuilty) {
          killPlayer(target, 'sheriff', actor.id, act.speed);
          actor.logs.push(`【保安官】${target.name} を処刑しました。`);
        } else {
          // 誤射自決
          killPlayer(actor, 'sheriff_misfire', actor.id, act.speed);
          actor.logs.push(`【保安官】${target.name} は潔白だったため、自決しました。`);
        }
        continue;
      }

      // 10. ドクター：治療・蘇生 (speed: 30)
      // ※仕様3A & 6A: ドクターより速い行動で一度死亡判定になっていた場合でも、蘇生すればドクターより遅い行動順の能力は実行可能になる
      if (role === 'doctor' && target) {
        recordVisit(actor.id, target.id);
        doctorProtectedIds.add(target.id);
        const dInfo = deadMap.get(target.id);
        if (dInfo && !dInfo.revived && !dInfo.uncurable) {
          dInfo.revived = true;
          actor.nightEvents.push({
            type: 'doctor_save',
            targetId: target.id,
            text: `💉 危機一髪で ${target.name} の命を救い出した！`
          });
          actor.logs.push(`【治療成功】${target.name} を蘇生させました。`);
        }
        continue;
      }

      // 11. 見張り：訪問者監視 (speed: 35)
      if (role === 'lookout' && target) {
        const visitors = (visits[target.id] || [])
          .filter(vId => vId !== actor.id)
          .map(vId => GM.players.find(p => p.id === vId)?.name)
          .filter(Boolean);
        const vText = visitors.length > 0 ? visitors.join('、') : '誰も訪れなかった';
        actor.nightEvents.push({
          type: 'lookout_result',
          targetId: target.id,
          text: `🔭 ${target.name} の家への訪問者: ${vText}`
        });
        actor.logs.push(`【見張り】${target.name} への訪問者: ${vText}`);
        continue;
      }

      // 12. ねずみ：正体調査＆朝告発 (speed: 38)
      if (role === 'rat' && target) {
        recordVisit(actor.id, target.id);
        const rName = ROLES[target.role]?.name || target.role;
        actor.nightEvents.push({
          type: 'rat_peek',
          targetId: target.id,
          role: target.role,
          text: `🐭 ${target.name} の正体は【${rName}】だと突き止めた！`
        });
        actor.logs.push(`【ねずみ調査】${target.name} は【${rName}】でした。`);
        GM.morningRats.push({
          actor: actor.id,
          target: target.id
        });
        continue;
      }

      // 13. インベスティゲーター & バカ：2択調査 (speed: 40)
      // ※仕様5A: バカには嘘の2択結果が出る仕様を維持
      if ((role === 'investigator' || role === 'fool') && target) {
        recordVisit(actor.id, target.id);
        let effectiveRole = target.role;
        if (framedIds.has(target.id)) {
          effectiveRole = 'impostor';
        }
        if (role === 'fool') {
          // バカは実際の役職とは異なるランダムな役職ペアを引く
          const allRoleIds = Object.keys(ROLES).filter(k => k !== target.role);
          effectiveRole = allRoleIds[Math.floor(Math.random() * allRoleIds.length)];
        }
        const pair = INVEST_PAIRS[effectiveRole] || ['citizen', 'jester'];
        actor.investMarks[target.id] = pair;

        const n1 = ROLES[pair[0]]?.name || pair[0];
        const n2 = ROLES[pair[1]]?.name || pair[1];
        actor.nightEvents.push({
          type: 'invest_result',
          targetId: target.id,
          pair,
          text: `🔍 ${target.name} は【${n1}】または【${n2}】の可能性が高い。`
        });
        actor.logs.push(`【調査】${target.name} → ${n1} / ${n2}`);
        continue;
      }

      // 14. 霊媒師：追放者の霊視 (speed: 45)
      if (role === 'medium' && GM.lastExiled) {
        const ex = GM.players.find(p => p.id === GM.lastExiled);
        if (ex) {
          const rName = ROLES[ex.role]?.name || ex.role;
          actor.nightEvents.push({
            type: 'medium_result',
            targetId: ex.id,
            text: `👻 追放された ${ex.name} の魂は【${rName}】だった。`
          });
          actor.logs.push(`【霊媒】${ex.name} は【${rName}】でした。`);
        }
        continue;
      }
    }

    // 確定した死亡者の反映
    deadMap.forEach((info, playerId) => {
      if (info.revived) return;
      const victim = GM.players.find(p => p.id === playerId);
      if (!victim || !victim.alive) return;

      victim.alive = false;
      if (info.cause !== 'bomber') {
        GM.publicNightEvents.push({
          type: 'night_death',
          cause: info.cause,
          targetId: victim.id,
          text: `🌅 朝になると、${victim.name} が無残な姿で発見された…`
        });
      }
    });

    GM.nightActions = {};
    GM.phase = 'morning';
    this.checkWin();
  }

  /**
   * 朝フェーズから昼フェーズへ移行（ホストスキップ・自動進行対応）
   */
  startDayPhase() {
    if (this.GM.phase === 'morning') {
      this.GM.phase = 'day';
      this.GM.votes = {};
    }
  }

  /**
   * 昼の投票登録
   */
  submitVote(voterId, targetId) {
    if (this.GM.phase !== 'day') return false;
    const voter = this.GM.players.find(p => p.id === voterId && p.alive);
    if (!voter) return false;
    this.GM.votes[voterId] = targetId;
    return true;
  }

  /**
   * 昼の処刑（追放）解決 -> 夜フェーズへ
   */
  doDay() {
    const GM = this.GM;
    const tally = {};
    GM.players.filter(p => p.alive).forEach(p => { tally[p.id] = 0; });

    Object.entries(GM.votes).forEach(([voterId, targetId]) => {
      const voter = GM.players.find(p => p.id === voterId && p.alive);
      if (!voter || !(targetId in tally)) return;
      const weight = (voter.role === 'mayor') ? 2 : 1;
      tally[targetId] += weight;
    });

    let maxVotes = -1;
    let candidates = [];
    Object.entries(tally).forEach(([id, count]) => {
      if (count > maxVotes) {
        maxVotes = count;
        candidates = [id];
      } else if (count === maxVotes) {
        candidates.push(id);
      }
    });

    GM.lastExiled = null;
    if (candidates.length > 0 && maxVotes > 0) {
      const chosenId = candidates[Math.floor(Math.random() * candidates.length)];
      const t = GM.players.find(p => p.id === chosenId);
      if (t) {
        t.alive = false;
        t.exiled = true;
        GM.lastExiled = t.id;

        if (t.role === 'jester') {
          GM.winner = 'third';
          GM.winReason = `🤡 ジェスター（${t.name}）が追放され、単独勝利しました！`;
          GM.phase = 'result';
          return;
        }
      }
    }

    GM.votes = {};
    if (!this.checkWin()) {
      GM.day += 1;
      GM.phase = 'night';
    }
  }

  /**
   * 勝利条件チェック
   */
  checkWin() {
    const GM = this.GM;
    const alive = GM.players.filter(p => p.alive && !p.spectator);
    const reds = alive.filter(p => ROLES[p.role]?.camp === 'red');
    const sks = alive.filter(p => p.role === 'sk');
    const blues = alive.filter(p => ROLES[p.role]?.camp === 'blue');

    if (sks.length > 0 && alive.length <= sks.length) {
      GM.winner = 'third';
      GM.winReason = `🪓 シリアルキラー（${sks.map(s => s.name).join('・')}）が村を制圧しました！`;
      GM.phase = 'result';
      return true;
    }

    if (reds.length === 0 && sks.length === 0) {
      GM.winner = 'blue';
      GM.winReason = 'すべての脅威が排除され、市民陣営が勝利しました！';
      GM.phase = 'result';
      return true;
    }

    if (reds.length >= (blues.length + sks.length) && sks.length === 0) {
      GM.winner = 'red';
      GM.winReason = 'インポスター陣営が村の過半数を制圧し、勝利しました！';
      GM.phase = 'result';
      return true;
    }

    return false;
  }

  /**
   * チャット送信
   */
  addChat(senderId, text, channel = 'public') {
    const sender = this.GM.players.find(p => p.id === senderId);
    if (!sender || !text.trim()) return;

    const msg = {
      id: Date.now() + Math.random(),
      senderId: sender.id,
      senderName: sender.name,
      senderIcon: sender.icon,
      text: text.trim(),
      channel,
      day: this.GM.day,
      phase: this.GM.phase
    };

    if (channel === 'public') {
      this.GM.chat.push(msg);
    } else {
      this.GM.factionChat.push(msg);
    }
  }

  /**
   * プレイヤー視点の状態ビュー生成（途中参加・観戦・特殊モード・爆破復元対応）
   */
  view(viewerId) {
    const GM = this.GM;
    const me = GM.players.find(p => p.id === viewerId);
    const myRoleDef = me && me.role ? ROLES[me.role] : null;
    const myCamp = myRoleDef ? myRoleDef.camp : null;
    const isGameOver = (GM.phase === 'result');
    const isSpectator = me ? (!me.alive || me.spectator) : true;

    const playersView = GM.players.map(p => {
      const pRoleDef = p.role ? ROLES[p.role] : null;
      const pCamp = pRoleDef ? pRoleDef.camp : null;

      let knownRole = null;
      let knownFactionCamp = null;

      if (me && p.id === me.id && p.role) {
        knownRole = p.role;
      } else if (isGameOver && p.role) {
        knownRole = p.role;
      } else if (me && p.role && !isSpectator) {
        // 赤陣営の相互認識（狂人は除く通常モード、fanatic/whisper時は赤陣営全体）
        if (myCamp === 'red' && pCamp === 'red') {
          if (GM.specialMode === 'fanatic' || GM.specialMode === 'whisper') {
            knownFactionCamp = 'red';
          } else if (me.role !== 'madman' && p.role !== 'madman') {
            knownRole = p.role;
          }
        }
        // whisperモード時は第三陣営同士も陣営認識
        if (GM.specialMode === 'whisper' && myCamp === 'third' && pCamp === 'third') {
          knownFactionCamp = 'third';
        }
      }

      return {
        id: p.id,
        name: p.name,
        icon: p.icon,
        isHost: p.isHost,
        alive: p.alive,
        spectator: p.spectator,
        exiled: p.exiled,
        exploded: GM.explodedIds.includes(p.id),
        knownRole,
        knownFactionCamp,
        // 観戦者（死亡・途中参加）には全役職を公開
        deadReveal: (isSpectator && !isGameOver && p.role) ? p.role : null,
        // 観戦時は二重表示防止のため investMarks を隠す（生存中のみ表示）
        investMarks: (!isSpectator && me && me.investMarks) ? (me.investMarks[p.id] || null) : null,
        voted: Boolean(GM.votes[p.id])
      };
    });

    // 観戦者には現在の夜の動き（誰が誰をターゲットにしているか）もリアルタイム公開
    const spectatorLiveActions = (isSpectator && GM.phase === 'night')
      ? Object.values(GM.nightActions).map(a => ({
          actorId: a.actorId,
          role: a.role,
          type: a.type,
          targetId: a.targetId
        }))
      : [];

    const visibleFactionChat = GM.factionChat.filter(m => {
      if (isGameOver || isSpectator) return true;
      if (!me || !myCamp) return false;
      if (m.channel === 'red') {
        if (GM.specialMode === 'fanatic' || GM.specialMode === 'whisper') return myCamp === 'red';
        return myCamp === 'red' && me.role !== 'madman';
      }
      if (m.channel === 'third') {
        return GM.specialMode === 'whisper' && myCamp === 'third';
      }
      return false;
    });

    return {
      phase: GM.phase,
      day: GM.day,
      specialMode: GM.specialMode,
      randomPools: GM.randomPools,
      explodedIds: GM.explodedIds,
      me: me ? {
        id: me.id,
        name: me.name,
        role: me.role,
        camp: myCamp,
        alive: me.alive,
        spectator: me.spectator,
        isHost: me.isHost,
        exiled: me.exiled,
        shieldsLeft: me.shieldsLeft,
        logs: me.logs,
        nightActionDone: Boolean(GM.nightActions[me.id]),
        voteDone: Boolean(GM.votes[me.id]),
        hasPlantedBomb: Object.values(GM.bombs).includes(me.id)
      } : null,
      players: playersView,
      chat: GM.chat,
      factionChat: visibleFactionChat,
      morningRats: GM.morningRats,
      publicNightEvents: GM.publicNightEvents,
      myNightEvents: me ? me.nightEvents : [],
      spectatorLiveActions,
      winner: GM.winner,
      winReason: GM.winReason
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { GameEngine, ROLES, INVEST_PAIRS };
}