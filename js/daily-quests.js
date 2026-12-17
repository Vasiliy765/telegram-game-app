/* ==== Щоденні завдання (Daily Quests) ==== */
window.DailyQuests = (() => {
  const QUEST_DEFINITIONS = [
    {
      id: 'play_any_3',
      title: 'Зіграти 3 будь-які партії',
      target: 3,
      reward: 50,
      icon: '🎯',
    },
    {
      id: 'win_any_1',
      title: 'Здобути 1 перемогу в грі',
      target: 1,
      reward: 50,
      icon: '🏆',
    },
    {
      id: 'big_stake_1',
      title: 'Зіграти зі ставкою від 50 🪙',
      target: 1,
      reward: 50,
      icon: '💰',
    },
    {
      id: 'online_match_1',
      title: 'Зіграти 1 онлайн-матч',
      target: 1,
      reward: 50,
      icon: '🌐',
    },
  ];

  const STORAGE_KEY = 'tga_daily_quests_v1';
  let state = null;
  let claimingId = null;

  function todayKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function freshState() {
    const progress = {};
    const claimed = {};
    QUEST_DEFINITIONS.forEach((q) => {
      progress[q.id] = 0;
      claimed[q.id] = false;
    });
    return { date: todayKey(), progress, claimed };
  }

  function loadLocal() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (raw && raw.date === todayKey() && raw.progress && raw.claimed) {
        const base = freshState();
        QUEST_DEFINITIONS.forEach((q) => {
          base.progress[q.id] = Math.min(q.target, Math.max(0, Math.round(Number(raw.progress[q.id]) || 0)));
          base.claimed[q.id] = Boolean(raw.claimed[q.id]);
        });
        return base;
      }
    } catch (_) {}
    return freshState();
  }

  function saveLocal() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  async function syncToFirestore() {
    try {
      if (typeof window.getCurrentUserDocumentRef !== 'function') return;
      const userRef = await window.getCurrentUserDocumentRef();
      await userRef.set({ dailyQuests: state }, { merge: true });
    } catch (_) {}
  }

  function ensureToday() {
    if (!state || state.date !== todayKey()) {
      state = loadLocal();
      saveLocal();
    }
  }

  function recordMatch({ stake = 0, won = false, online = false } = {}) {
    ensureToday();
    let changed = false;

    const add = (id, amount = 1) => {
      const def = QUEST_DEFINITIONS.find((q) => q.id === id);
      if (!def || state.claimed[id]) return;
      const next = Math.min(def.target, (state.progress[id] || 0) + amount);
      if (next !== state.progress[id]) {
        state.progress[id] = next;
        changed = true;
      }
    };

    add('play_any_3', 1);
    if (won) add('win_any_1', 1);
    if (Number(stake) >= 50) add('big_stake_1', 1);
    if (online) add('online_match_1', 1);

    if (changed) {
      saveLocal();
      render();
      void syncToFirestore();
    }
  }

  async function claim(questId) {
    ensureToday();
    if (claimingId || window.APP_STATE?.isBanned) return;
    const def = QUEST_DEFINITIONS.find((q) => q.id === questId);
    if (!def) return;
    if ((state.progress[questId] || 0) < def.target || state.claimed[questId]) return;

    claimingId = questId;
    render();
    try {
      let rewarded = false;
      if (typeof window.getCurrentUserDocumentRef === 'function' && window.firebase?.firestore) {
        const userRef = await window.getCurrentUserDocumentRef();
        const firestore = window.firebase.firestore();
        const result = await firestore.runTransaction(async (transaction) => {
          const snap = await transaction.get(userRef);
          if (!snap.exists) throw new Error('Профіль не знайдено.');
          const remoteQuests = snap.get('dailyQuests');
          if (remoteQuests?.date === todayKey() && remoteQuests?.claimed?.[questId]) {
            return { alreadyClaimed: true, balance: window.parseNum(snap.get('balance')) };
          }
          const currentBalance = window.parseNum(snap.get('balance'));
          const nextBalance = Math.round(currentBalance + def.reward);
          const nextQuests = {
            ...state,
            claimed: { ...state.claimed, [questId]: true },
          };
          transaction.update(userRef, {
            balance: nextBalance,
            dailyQuests: nextQuests,
            updatedAt: Date.now(),
          });
          return { alreadyClaimed: false, balance: nextBalance };
        });

        state.claimed[questId] = true;
        saveLocal();
        if (!result.alreadyClaimed) {
          if (typeof window.applyRemoteUserStoreState === 'function') {
            window.applyRemoteUserStoreState({ balance: result.balance }, 'daily-quest');
          } else if (typeof window.updateUserBalance === 'function') {
            window.updateUserBalance(def.reward);
          }
          rewarded = true;
        }
      } else if (typeof window.updateUserBalance === 'function') {
        state.claimed[questId] = true;
        saveLocal();
        window.updateUserBalance(def.reward);
        rewarded = true;
      }

      if (rewarded) {
        window.TWA?.haptic?.();
        window.TWA?.toast?.(`🎁 Нагорода отримана: +${def.reward} 🪙`);
      }
    } catch (error) {
      console.error('Daily quest claim error:', error);
      window.TWA?.toast?.(error.message || 'Не вдалося забрати нагороду');
    } finally {
      claimingId = null;
      render();
    }
  }

  function ensureContainer() {
    let section = document.getElementById('daily-quests-section');
    if (section) return section;

    const homeWrapper = document.querySelector('#view-home .home-wrapper');
    const gameList = homeWrapper?.querySelector('.game-list');
    if (!homeWrapper || !gameList) return null;

    section = document.createElement('section');
    section.id = 'daily-quests-section';
    section.className = 'dq-section';
    homeWrapper.insertBefore(section, gameList);
    return section;
  }

  function render() {
    ensureToday();
    const section = ensureContainer();
    if (!section) return;

    const completedCount = QUEST_DEFINITIONS.filter(
      (q) => (state.progress[q.id] || 0) >= q.target
    ).length;

    const cardsHtml = QUEST_DEFINITIONS.map((q) => {
      const current = Math.min(q.target, state.progress[q.id] || 0);
      const isDone = current >= q.target;
      const isClaimed = Boolean(state.claimed[q.id]);
      const pct = Math.round((current / q.target) * 100);
      const isBusy = claimingId === q.id;

      let rightHtml = '';
      if (isClaimed) {
        rightHtml = `<span class="dq-claimed-badge">Отримано ✓</span>`;
      } else if (isDone) {
        rightHtml = `<button class="dq-claim-btn" type="button" data-dq-claim="${q.id}" ${isBusy ? 'disabled' : ''}>${isBusy ? '...' : `Забрати +${q.reward} 🪙`}</button>`;
      } else {
        rightHtml = `<div class="dq-progress-meta">
          <span class="dq-count">${current}/${q.target}</span>
          <span class="dq-reward">+${q.reward} 🪙</span>
        </div>`;
      }

      return `<article class="dq-card${isDone && !isClaimed ? ' ready' : ''}${isClaimed ? ' claimed' : ''}">
        <div class="dq-icon">${q.icon}</div>
        <div class="dq-body">
          <div class="dq-title">${q.title}</div>
          <div class="dq-bar"><span style="width:${pct}%"></span></div>
        </div>
        <div class="dq-side">${rightHtml}</div>
      </article>`;
    }).join('');

    section.innerHTML = `
      <div class="dq-header">
        <span class="dq-heading">АКТИВНІ КВЕСТИ</span>
        <span class="dq-summary">${completedCount}/4 · 200 🪙</span>
      </div>
      <div class="dq-list">${cardsHtml}</div>
    `;

    section.querySelectorAll('[data-dq-claim]').forEach((btn) => {
      btn.addEventListener('click', () => {
        void claim(btn.dataset.dqClaim);
      });
    });
  }

  function hookWagers() {
    const origSettle = window.settleUserWager;
    if (typeof origSettle === 'function' && !origSettle.__dqHooked) {
      const wrapped = function (matchId, payout = 0, options = {}) {
        const result = origSettle.apply(this, arguments);
        if (result) {
          let stake = 0;
          try {
            const rec = JSON.parse(localStorage.getItem(`tga_wager_${encodeURIComponent(matchId)}`) || 'null');
            stake = Number(rec?.stake) || 0;
          } catch (_) {}
          const won = Number(payout) > stake;
          recordMatch({ stake, won, online: Boolean(options?.online) });
        }
        return result;
      };
      wrapped.__dqHooked = true;
      window.settleUserWager = wrapped;
    }
  }

  function init() {
    state = loadLocal();
    hookWagers();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.onViewShow = window.onViewShow || {};
  const prevHomeShow = window.onViewShow.home;
  window.onViewShow.home = function () {
    if (typeof prevHomeShow === 'function') prevHomeShow();
    render();
  };

  return { init, render, recordMatch, claim };
})();
