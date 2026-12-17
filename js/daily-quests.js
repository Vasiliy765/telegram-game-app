/* ==== Щоденні завдання (Daily Quests) — стиль BloodNexus ==== */
window.DailyQuests = (() => {
  const STORAGE_PREFIX = 'tga_daily_quests_v2_';
  const QUESTS = [
    {
      id: 'play_3',
      title: 'Зіграти 3 будь-які партії',
      target: 3,
      reward: 50,
      badge: 'Щоденні',
      subIcon: '🎲',
    },
    {
      id: 'win_1',
      title: 'Здобути 1 перемогу в грі',
      target: 1,
      reward: 50,
      badge: 'Щоденні',
      subIcon: '🏆',
    },
    {
      id: 'stake_50',
      title: 'Зіграти зі ставкою від 50 🪙',
      target: 1,
      reward: 50,
      badge: 'Щоденні',
      subIcon: '🪙',
    },
    {
      id: 'online_1',
      title: 'Зіграти 1 онлайн-матч',
      target: 1,
      reward: 50,
      badge: 'Щоденні',
      subIcon: '🌐',
    },
  ];

  const trackedMatches = new Map();
  let claimingId = null;

  function todayKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function userKey() {
    const tgId = window.Telegram?.WebApp?.initDataUnsafe?.user?.id;
    return `${STORAGE_PREFIX}${tgId || 'local'}_${todayKey()}`;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(userKey());
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (_) {}
    return {
      progress: { play_3: 0, win_1: 0, stake_50: 0, online_1: 0 },
      claimed: {},
    };
  }

  function saveState(state) {
    try {
      localStorage.setItem(userKey(), JSON.stringify(state));
    } catch (_) {}
  }

  function isCompleted(quest, state) {
    return (Number(state.progress?.[quest.id]) || 0) >= quest.target;
  }

  function recordMatch(matchId, { stake = 0, payout = 0, online = false } = {}) {
    if (!matchId) return;
    const state = loadState();
    let changed = false;

    const add = (id, inc = 1) => {
      const q = QUESTS.find((item) => item.id === id);
      if (!q || state.claimed?.[id]) return;
      const prev = Number(state.progress?.[id]) || 0;
      const next = Math.min(q.target, prev + inc);
      if (next !== prev) {
        state.progress[id] = next;
        changed = true;
      }
    };

    add('play_3', 1);
    if (payout > stake || (stake === 0 && payout > 0)) add('win_1', 1);
    if (stake >= 50) add('stake_50', 1);
    if (online) add('online_1', 1);

    if (changed) {
      saveState(state);
      render();
    }
  }

  function hookWagers() {
    if (typeof window.beginUserWager === 'function' && !window.beginUserWager.__dqHooked) {
      const origBegin = window.beginUserWager;
      const wrappedBegin = function (matchId, stake) {
        const ok = origBegin.apply(this, arguments);
        if (ok && matchId) {
          trackedMatches.set(matchId, { stake: Number(stake) || 0, settled: false });
        }
        return ok;
      };
      wrappedBegin.__dqHooked = true;
      window.beginUserWager = wrappedBegin;
    }

    if (typeof window.settleUserWager === 'function' && !window.settleUserWager.__dqHooked) {
      const origSettle = window.settleUserWager;
      const wrappedSettle = function (matchId, payout = 0, opts = {}) {
        const ok = origSettle.apply(this, arguments);
        if (ok && matchId) {
          const info = trackedMatches.get(matchId);
          if (!info || !info.settled) {
            const stake = info ? info.stake : 0;
            trackedMatches.set(matchId, { stake, settled: true });
            recordMatch(matchId, {
              stake,
              payout: Number(payout) || 0,
              online: Boolean(opts?.online),
            });
          }
        }
        return ok;
      };
      wrappedSettle.__dqHooked = true;
      window.settleUserWager = wrappedSettle;
    }
  }

  async function claimQuest(id) {
    if (claimingId) return;
    const quest = QUESTS.find((item) => item.id === id);
    if (!quest) return;
    const state = loadState();
    if (!isCompleted(quest, state) || state.claimed?.[id]) return;

    claimingId = id;
    render();
    try {
      if (typeof window.updateUserBalance === 'function') {
        const ok = window.updateUserBalance(quest.reward);
        if (!ok) throw new Error('Не вдалося нарахувати нагороду.');
      }
      state.claimed ||= {};
      state.claimed[id] = true;
      saveState(state);
      window.TWA?.haptic?.();
      window.TWA?.toast?.(`🎉 Отримано +${quest.reward} 🪙!`);
    } catch (error) {
      console.error('Daily quest claim error:', error);
      window.TWA?.toast?.(error.message || 'Помилка отримання нагороди.');
    } finally {
      claimingId = null;
      render();
    }
  }

  function targetIconMarkup() {
    return `<span class="dq-target-badge" aria-hidden="true"><span class="dq-target-ring"><span class="dq-target-dot"></span></span></span>`;
  }

  function buildCard(quest, state, { detailed = false } = {}) {
    const current = Math.min(quest.target, Number(state.progress?.[quest.id]) || 0);
    const done = current >= quest.target;
    const claimed = Boolean(state.claimed?.[quest.id]);
    const pct = Math.round((current / quest.target) * 100);

    const card = document.createElement('article');
    card.className = `dq-card${done && !claimed ? ' ready' : ''}${claimed ? ' claimed' : ''}`;

    const metaRow = detailed
      ? `<span class="dq-tag">${quest.badge}</span><span class="dq-subicon">${quest.subIcon}</span>`
      : '';

    let rightHtml = '';
    if (claimed) {
      rightHtml = `<span class="dq-claimed-badge">Отримано ✓</span>`;
    } else if (done) {
      rightHtml = `<button class="dq-claim-btn" type="button" data-dq-claim="${quest.id}" ${claimingId === quest.id ? 'disabled' : ''}>Забрати +${quest.reward} 🪙</button>`;
    } else {
      rightHtml = `
        <div class="dq-progress-meta">
          <span class="dq-count">${current}/${quest.target}</span>
          <span class="dq-reward">+${quest.reward}</span>
        </div>`;
    }

    card.innerHTML = `
      ${targetIconMarkup()}
      <div class="dq-body">
        <div class="dq-title-row">
          <div class="dq-title">${quest.title}</div>
          ${metaRow}
        </div>
        <div class="dq-bar"><span style="width:${pct}%"></span></div>
      </div>
      <div class="dq-side">${rightHtml}</div>
    `;

    const btn = card.querySelector('[data-dq-claim]');
    btn?.addEventListener('click', (e) => {
      e.stopPropagation();
      void claimQuest(quest.id);
    });

    return card;
  }

  function openQuestsView() {
    ensureQuestsView();
    if (typeof window.showView === 'function') {
      window.showView('quests');
    } else {
      document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-quests'));
    }
    renderQuestsPage();
  }

  function closeQuestsView() {
    if (typeof window.showView === 'function') {
      window.showView('home');
    } else {
      document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-home'));
    }
    renderHomePreview();
  }

  function ensureQuestsView() {
    const viewsContainer = document.getElementById('views');
    if (!viewsContainer) return null;
    let view = document.getElementById('view-quests');
    if (!view) {
      view = document.createElement('section');
      view.id = 'view-quests';
      view.className = 'view dq-page-view';
      viewsContainer.appendChild(view);
    }
    return view;
  }

  function renderQuestsPage() {
    const view = ensureQuestsView();
    if (!view) return;
    const state = loadState();

    const inProgress = QUESTS.filter((q) => {
      const p = Number(state.progress?.[q.id]) || 0;
      return p > 0 || state.claimed?.[q.id];
    });
    const notStarted = QUESTS.filter((q) => {
      const p = Number(state.progress?.[q.id]) || 0;
      return p === 0 && !state.claimed?.[q.id];
    });

    view.innerHTML = `
      <div class="dq-page">
        <header class="dq-page-topbar">
          <button class="dq-back-btn" type="button" data-dq-back aria-label="Назад">←</button>
        </header>
        <div class="dq-page-hero">
          <h1 class="dq-page-title">Квести</h1>
          <p class="dq-page-subtitle">Виконуйте завдання та отримуйте нагороди (всього 200 🪙/день)</p>
        </div>
        <div class="dq-groups">
          ${inProgress.length ? `<section class="dq-group"><h2 class="dq-group-title">В ПРОЦЕСІ</h2><div class="dq-list" data-dq-group="active"></div></section>` : ''}
          ${notStarted.length ? `<section class="dq-group"><h2 class="dq-group-title">НЕ РОЗПОЧАТО</h2><div class="dq-list" data-dq-group="idle"></div></section>` : ''}
        </div>
      </div>
    `;

    view.querySelector('[data-dq-back]')?.addEventListener('click', closeQuestsView);

    const activeList = view.querySelector('[data-dq-group="active"]');
    if (activeList) {
      inProgress.forEach((q) => activeList.appendChild(buildCard(q, state, { detailed: true })));
    }

    const idleList = view.querySelector('[data-dq-group="idle"]');
    if (idleList) {
      notStarted.forEach((q) => idleList.appendChild(buildCard(q, state, { detailed: true })));
    }
  }

  function renderHomePreview() {
    const homeView = document.getElementById('view-home');
    if (!homeView) return;

    let section = document.getElementById('daily-quests-section');
    if (!section) {
      section = document.createElement('section');
      section.id = 'daily-quests-section';
      section.className = 'dq-section';
      const gameCards = homeView.querySelector('.game-cards, .home-cards, .games-grid') || homeView.children[1];
      if (gameCards && gameCards.parentNode === homeView) {
        homeView.insertBefore(section, gameCards);
      } else {
        homeView.appendChild(section);
      }
    }

    const state = loadState();
    const readyCount = QUESTS.filter((q) => isCompleted(q, state) && !state.claimed?.[q.id]).length;

    // Показуємо 2 найактуальніші квести на головній (спочатку готові до забору або розпочаті)
    const sorted = [...QUESTS].sort((a, b) => {
      const aReady = isCompleted(a, state) && !state.claimed?.[a.id] ? 2 : (Number(state.progress?.[a.id]) > 0 && !state.claimed?.[a.id] ? 1 : 0);
      const bReady = isCompleted(b, state) && !state.claimed?.[b.id] ? 2 : (Number(state.progress?.[b.id]) > 0 && !state.claimed?.[b.id] ? 1 : 0);
      return bReady - aReady;
    });
    const previewQuests = sorted.slice(0, 2);

    section.innerHTML = `
      <div class="dq-header">
        <span class="dq-heading">АКТИВНІ КВЕСТИ</span>
        <button class="dq-all-link" type="button" data-dq-open-all>
          ${readyCount > 0 ? `Забрати (${readyCount}) →` : 'Усі квести →'}
        </button>
      </div>
      <div class="dq-list" id="dq-home-list"></div>
    `;

    section.querySelector('[data-dq-open-all]')?.addEventListener('click', openQuestsView);

    const list = section.querySelector('#dq-home-list');
    previewQuests.forEach((quest) => {
      list.appendChild(buildCard(quest, state, { detailed: false }));
    });
  }

  function render() {
    renderHomePreview();
    if (document.getElementById('view-quests')?.classList.contains('active')) {
      renderQuestsPage();
    }
  }

  function init() {
    hookWagers();
    ensureQuestsView();
    render();
    setTimeout(hookWagers, 800);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { init, render, recordMatch, claimQuest, openQuestsView };
})();
