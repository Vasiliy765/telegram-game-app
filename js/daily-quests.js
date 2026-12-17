/* ==== Щоденні завдання (Daily Quests) — 4 рандомні щоденні квести по 50 монет (200/день) ==== */
(() => {
  const QUEST_POOL = [
    { id: 'play_2', title: 'Зіграти 2 будь-які ігри', desc: 'Дурень, Морський бій, Хрестики або Монетка', icon: '🎲', target: 2, reward: 50, type: 'play' },
    { id: 'play_3', title: 'Зіграти 3 будь-які ігри', desc: 'Будь-який режим на вибір', icon: '🎲', target: 3, reward: 50, type: 'play' },
    { id: 'play_5', title: 'Зіграти 5 будь-яких ігор', desc: 'Будь-які ігри в клубі', icon: '🔥', target: 5, reward: 50, type: 'play' },
    { id: 'win_1', title: 'Виграти 1 раз у будь-якій грі', desc: 'Перемога в Дураку, Морському бою, Хрестиках чи Монетці', icon: '🏆', target: 1, reward: 50, type: 'win' },
    { id: 'win_2', title: 'Здобути 2 перемоги в іграх', desc: 'Перемагай у будь-яких іграх клубу', icon: '👑', target: 2, reward: 50, type: 'win' },
    { id: 'win_3', title: 'Виграти 3 рази за день', desc: 'Будь-які ігри на монети чи з ботом', icon: '🥇', target: 3, reward: 50, type: 'win' },
    { id: 'stake_25', title: 'Зробити ставку від 25 🪙', desc: 'У Монетці, Дураку, Морському бою чи Хрестиках', icon: '💰', target: 1, reward: 50, type: 'stake25' },
    { id: 'stake_50', title: 'Зробити ставку від 50 🪙', desc: 'У Монетці, Дураку, Морському бою чи Хрестиках', icon: '💎', target: 1, reward: 50, type: 'stake50' },
    { id: 'stake_100', title: 'Зробити ставку від 100 🪙', desc: 'У Монетці, Дураку, Морському бою чи Хрестиках', icon: '🤑', target: 1, reward: 50, type: 'stake100' },
    { id: 'online_1', title: 'Зіграти 1 онлайн-матч', desc: 'Проти гравця або за відкритим столом', icon: '🌐', target: 1, reward: 50, type: 'online' },
    { id: 'online_2', title: 'Зіграти 2 онлайн-матчі', desc: 'Проти живих гравців чи NPC за столом', icon: '⚔️', target: 2, reward: 50, type: 'online' },
    { id: 'online_win_1', title: 'Перемогти в онлайн-матчі', desc: 'Виграй партію за онлайн-столом', icon: '⚡', target: 1, reward: 50, type: 'online_win' },
  ];

  function todayKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function userId() {
    const tgId = window.Telegram?.WebApp?.initDataUnsafe?.user?.id;
    if (tgId) return String(tgId);
    const profile = window.getCurrentPlayerProfile?.();
    return String(profile?.telegramId || profile?.id || 'guest');
  }

  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function getDailyQuests(uid, dateStr) {
    let seed = hashSeed(`${uid}:${dateStr}`);
    const pool = QUEST_POOL.slice();
    const picked = [];
    const usedTypes = new Set();

    while (picked.length < 4 && pool.length > 0) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const idx = seed % pool.length;
      const candidate = pool.splice(idx, 1)[0];
      const baseCategory = candidate.type.replace(/\d+$/, '');
      if (!usedTypes.has(baseCategory) || pool.length < 4 - picked.length) {
        usedTypes.add(baseCategory);
        picked.push(candidate);
      }
    }
    return picked;
  }

  function storageKey() {
    return `tc_daily_quests_v4_${userId()}`;
  }

  function loadState() {
    const date = todayKey();
    const uid = userId();
    const fallback = {
      date,
      questIds: getDailyQuests(uid, date).map((q) => q.id),
      progress: {},
      claimed: {},
    };
    try {
      const raw = localStorage.getItem(storageKey());
      if (!raw) {
        saveState(fallback);
        return fallback;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.date !== date || !Array.isArray(parsed.questIds) || parsed.questIds.length !== 4) {
        saveState(fallback);
        return fallback;
      }
      return {
        date,
        questIds: parsed.questIds,
        progress: parsed.progress || {},
        claimed: parsed.claimed || {},
      };
    } catch (_) {
      return fallback;
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(storageKey(), JSON.stringify(state));
    } catch (_) {}
  }

  function activeQuestsForToday(state) {
    const map = new Map(QUEST_POOL.map((q) => [q.id, q]));
    const list = (state.questIds || []).map((id) => map.get(id)).filter(Boolean);
    return list.length === 4 ? list : getDailyQuests(userId(), state.date);
  }

  function bumpProgress(matchInfo = {}) {
    const state = loadState();
    const quests = activeQuestsForToday(state);
    const won = Boolean(matchInfo.won);
    const stake = Number(matchInfo.stake) || 0;
    const online = Boolean(matchInfo.online);
    let changed = false;

    quests.forEach((q) => {
      if (state.claimed[q.id]) return;
      let inc = 0;
      if (q.type === 'play') inc = 1;
      if (q.type === 'win' && won) inc = 1;
      if (q.type === 'stake25' && stake >= 25) inc = 1;
      if (q.type === 'stake50' && stake >= 50) inc = 1;
      if (q.type === 'stake100' && stake >= 100) inc = 1;
      if (q.type === 'online' && online) inc = 1;
      if (q.type === 'online_win' && online && won) inc = 1;
      if (inc > 0) {
        const prev = Number(state.progress[q.id]) || 0;
        const next = Math.min(q.target, prev + inc);
        if (next !== prev) {
          state.progress[q.id] = next;
          changed = true;
        }
      }
    });

    if (changed) {
      saveState(state);
      render();
    }
  }

  async function creditReward(amount) {
    const bonus = Math.round(Number(amount) || 0);
    if (bonus <= 0) return true;

    const tgId = window.Telegram?.WebApp?.initDataUnsafe?.user?.id;
    const profile = window.getCurrentPlayerProfile?.();
    const docId = String(tgId || profile?.telegramId || '');

    if (docId && window.firebase?.firestore) {
      try {
        if (!window.firebase.apps.length && window.FIREBASE_CONFIG) {
          window.firebase.initializeApp(window.FIREBASE_CONFIG);
        }
        const db = window.firebase.firestore();
        const ref = db.collection('users').doc(docId);
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          const current = snap.exists ? Number(snap.data().balance) || 0 : Number(window.APP_STATE?.balance) || 0;
          tx.set(ref, { balance: current + bonus }, { merge: true });
        });
        if (window.refreshCurrentUserBalance) {
          await window.refreshCurrentUserBalance();
        } else if (window.APP_STATE) {
          window.APP_STATE.balance = (Number(window.APP_STATE.balance) || 0) + bonus;
        }
        return true;
      } catch (err) {
        console.error('Daily quest Firestore payout error', err);
      }
    }

    if (window.APP_STATE) {
      window.APP_STATE.balance = (Number(window.APP_STATE.balance) || 0) + bonus;
      const balEl = document.getElementById('balance');
      if (balEl) balEl.textContent = window.APP_STATE.balance;
    }
    return true;
  }

  async function claimQuest(questId, btn) {
    const state = loadState();
    const quest = activeQuestsForToday(state).find((q) => q.id === questId);
    if (!quest || state.claimed[questId]) return;
    const current = Number(state.progress[questId]) || 0;
    if (current < quest.target) return;

    if (btn) {
      btn.disabled = true;
      btn.textContent = '...';
    }

    const ok = await creditReward(quest.reward);
    if (!ok) {
      if (btn) {
        btn.disabled = false;
        btn.textContent = `Забрати +${quest.reward}`;
      }
      return;
    }

    state.claimed[questId] = true;
    saveState(state);
    render();
    window.TWA?.haptic?.('medium');
    if (window.TWA?.toast) {
      window.TWA.toast(`Нагороду +${quest.reward} 🪙 зараховано!`);
    }
  }

  function cardMarkup(q, state) {
    const current = Math.min(q.target, Number(state.progress[q.id]) || 0);
    const done = current >= q.target;
    const claimed = Boolean(state.claimed[q.id]);
    const pct = Math.round((current / q.target) * 100);

    let rightSide = '';
    if (claimed) {
      rightSide = `<span class="dq-claimed-badge">Отримано</span>`;
    } else if (done) {
      rightSide = `<button class="dq-claim-btn" type="button" data-claim-quest="${q.id}">Забрати +${q.reward}</button>`;
    } else {
      rightSide = `<div class="dq-progress-meta">
        <span class="dq-count">${current}/${q.target}</span>
        <span class="dq-reward">+${q.reward}</span>
      </div>`;
    }

    return `<div class="dq-card${done && !claimed ? ' ready' : ''}${claimed ? ' claimed' : ''}">
      <div class="dq-target-badge" aria-hidden="true">
        <span class="dq-target-ring"><span class="dq-target-dot"></span></span>
      </div>
      <div class="dq-body">
        <div class="dq-title-row">
          <span class="dq-title">${q.title}</span>
          <span class="dq-tag">Щоденні</span>
          <span class="dq-subicon">${q.icon}</span>
        </div>
        ${q.desc ? `<div style="font-size:11px;color:#8f939e;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${q.desc}</div>` : ''}
        <div class="dq-bar"><span style="width:${pct}%"></span></div>
      </div>
      <div class="dq-side">${rightSide}</div>
    </div>`;
  }

  function bindClaims(container) {
    container.querySelectorAll('[data-claim-quest]').forEach((btn) => {
      btn.onclick = () => void claimQuest(btn.dataset.claimQuest, btn);
    });
  }

  function renderHomePreview(state) {
    const homeView = document.getElementById('view-home');
    if (!homeView) return;

    let box = document.getElementById('daily-quests-box');
    if (!box) {
      box = document.createElement('section');
      box.id = 'daily-quests-box';
      box.className = 'dq-section';
      const gameCards = homeView.querySelector('.game-cards, .games-grid, .menu-grid, .home-games');
      if (gameCards && gameCards.parentNode) {
        gameCards.parentNode.insertBefore(box, gameCards);
      } else {
        const hero = homeView.querySelector('.home-hero, header, h1');
        if (hero && hero.parentNode) {
          hero.parentNode.insertBefore(box, hero.nextSibling);
        } else {
          homeView.prepend(box);
        }
      }
    }

    const preview = activeQuestsForToday(state).slice(0, 2);
    box.innerHTML = `
      <div class="dq-header">
        <span class="dq-heading">АКТИВНІ КВЕСТИ</span>
        <button class="dq-all-link" type="button" id="dq-open-all">Усі квести →</button>
      </div>
      <div class="dq-list">
        ${preview.map((q) => cardMarkup(q, state)).join('')}
      </div>
    `;

    bindClaims(box);
    const openAllBtn = box.querySelector('#dq-open-all');
    if (openAllBtn) {
      openAllBtn.onclick = () => {
        window.TWA?.haptic?.();
        openQuestsPage();
      };
    }
  }

  function ensureQuestsView() {
    const viewsRoot = document.getElementById('views') || document.querySelector('main') || document.body;
    let view = document.getElementById('view-quests');
    if (!view) {
      view = document.createElement('section');
      view.id = 'view-quests';
      view.className = 'view';
      viewsRoot.appendChild(view);
    }
    return view;
  }

  function openQuestsPage() {
    ensureQuestsView();
    if (typeof window.showView === 'function') {
      window.showView('quests');
    } else {
      document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-quests'));
    }
    renderQuestsPage(loadState());
  }

  function renderQuestsPage(state) {
    const view = ensureQuestsView();
    const quests = activeQuestsForToday(state);
    const inProgress = quests.filter((q) => (Number(state.progress[q.id]) || 0) > 0 && !state.claimed[q.id]);
    const notStarted = quests.filter((q) => (Number(state.progress[q.id]) || 0) === 0 && !state.claimed[q.id]);
    const completed = quests.filter((q) => state.claimed[q.id]);

    const groupsHtml = [];
    if (inProgress.length) {
      groupsHtml.push(`
        <div class="dq-group">
          <h3 class="dq-group-title">В ПРОЦЕСІ</h3>
          <div class="dq-list">${inProgress.map((q) => cardMarkup(q, state)).join('')}</div>
        </div>
      `);
    }
    if (notStarted.length) {
      groupsHtml.push(`
        <div class="dq-group">
          <h3 class="dq-group-title">НЕ РОЗПОЧАТО</h3>
          <div class="dq-list">${notStarted.map((q) => cardMarkup(q, state)).join('')}</div>
        </div>
      `);
    }
    if (completed.length) {
      groupsHtml.push(`
        <div class="dq-group">
          <h3 class="dq-group-title">ВИКОНАНО СЬОГОДНІ</h3>
          <div class="dq-list">${completed.map((q) => cardMarkup(q, state)).join('')}</div>
        </div>
      `);
    }

    view.innerHTML = `
      <div class="dq-page">
        <div class="dq-page-topbar">
          <button class="dq-back-btn" type="button" id="dq-page-back" aria-label="Назад">←</button>
        </div>
        <div class="dq-page-hero">
          <h1 class="dq-page-title">Квести</h1>
          <p class="dq-page-subtitle">Виконуйте завдання та отримуйте нагороди (всього 200 🪙/день)</p>
        </div>
        <div class="dq-groups">${groupsHtml.join('')}</div>
      </div>
    `;

    bindClaims(view);
    const backBtn = view.querySelector('#dq-page-back');
    if (backBtn) {
      backBtn.onclick = () => {
        window.TWA?.haptic?.();
        if (typeof window.showView === 'function') window.showView('home');
      };
    }
  }

  function render() {
    const state = loadState();
    renderHomePreview(state);
    const qView = document.getElementById('view-quests');
    if (qView && qView.classList.contains('active')) {
      renderQuestsPage(state);
    }
  }

  const activeWagers = new Map();
  let pendingCoinflipStake = 0;

  function installBalanceWatcher() {
    if (!window.APP_STATE || window.APP_STATE.__dqBalanceWatched) return;
    let internalBal = Number(window.APP_STATE.balance) || 0;

    try {
      Object.defineProperty(window.APP_STATE, 'balance', {
        configurable: true,
        enumerable: true,
        get() {
          return internalBal;
        },
        set(nextVal) {
          const next = Number(nextVal) || 0;
          const diff = next - internalBal;
          internalBal = next;

          if (activeWagers.size === 0 && diff !== 0) {
            if (diff < 0 && Math.abs(diff) >= 5 && Math.abs(diff) <= 50000) {
              pendingCoinflipStake = Math.abs(diff);
              bumpProgress({
                won: false,
                stake: pendingCoinflipStake,
                online: false,
              });
            } else if (diff > 0 && pendingCoinflipStake > 0) {
              pendingCoinflipStake = 0;
              const state = loadState();
              const quests = activeQuestsForToday(state);
              let changed = false;
              quests.forEach((q) => {
                if (q.type === 'win' && !state.claimed[q.id]) {
                  const prev = Number(state.progress[q.id]) || 0;
                  if (prev < q.target) {
                    state.progress[q.id] = prev + 1;
                    changed = true;
                  }
                }
              });
              if (changed) {
                saveState(state);
                render();
              }
            }
          }
        },
      });
      window.APP_STATE.__dqBalanceWatched = true;
    } catch (_) {}
  }

  function installHooks() {
    installBalanceWatcher();

    if (typeof window.beginUserWager === 'function' && !window.beginUserWager.__dqWrapped) {
      const origBegin = window.beginUserWager;
      const wrappedBegin = function (matchId, stake, ...rest) {
        const res = origBegin.call(this, matchId, stake, ...rest);
        if (res && matchId) {
          activeWagers.set(String(matchId), Number(stake) || 0);
        }
        return res;
      };
      wrappedBegin.__dqWrapped = true;
      window.beginUserWager = wrappedBegin;
    }

    if (typeof window.settleUserWager === 'function' && !window.settleUserWager.__dqWrapped) {
      const origSettle = window.settleUserWager;
      const wrappedSettle = function (matchId, payout, opts = {}, ...rest) {
        const stake = activeWagers.get(String(matchId)) ?? 0;
        activeWagers.delete(String(matchId));
        const res = origSettle.call(this, matchId, payout, opts, ...rest);
        const numericPayout = Number(payout) || 0;
        const won = stake > 0 ? numericPayout > stake : numericPayout > 0;
        bumpProgress({
          won,
          stake,
          online: Boolean(opts?.online),
        });
        return res;
      };
      wrappedSettle.__dqWrapped = true;
      window.settleUserWager = wrappedSettle;
    }
  }

  window.DailyQuests = {
    render,
    openPage: openQuestsPage,
    recordMatch: bumpProgress,
  };

  window.onViewShow = window.onViewShow || {};
  window.onViewShow.quests = () => renderQuestsPage(loadState());

  document.addEventListener('DOMContentLoaded', () => {
    installHooks();
    render();
    setTimeout(() => {
      installHooks();
      render();
    }, 800);
  });
})();
