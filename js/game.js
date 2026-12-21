(() => {
  const telegramWebApp = window.Telegram?.WebApp;
  telegramWebApp?.ready?.();
  telegramWebApp?.expand?.();

  const BALANCE_KEY = 'tga_balance';
  const DIAMONDS_API_URL = 'https://telegram-game-app.onrender.com';
  const REFERRAL_BOT_USERNAME = 'SecretAgentGame646Bot';
  const DEFAULT_CARD_SKIN = 'classic-red';
  const DEFAULT_SHOP_PRICING = Object.freeze({
    stars10: 20,
    stars50: 90,
    stars100: 170,
    stars300: 480,
    vipPrice: 40,
  });
  const NETWORK_CLAIM_COOLDOWN_MS = 24 * 60 * 60 * 1000;
  const DEFAULT_UPGRADES = Object.freeze({
    diplomat: 0,
    luck: 0,
    rank: 0,
    network: 0,
  });
  const UPGRADE_DEFINITIONS = Object.freeze({
    diplomat: { name: '💼 Дипломат', basePrice: 150, growth: 1.75 },
    luck: { name: '🍀 Удачливий Жучок', basePrice: 200, growth: 1.75 },
    rank: { name: '🎖️ Звання Агента', basePrice: 300, growth: 1.85 },
    network: { name: '📡 Розвідмережа', basePrice: 250, growth: 1.75 },
  });
  const RANK_TITLES = [
    'Стажер',
    'Оперативник',
    'Оперативник',
    'Спецагент',
    'Спецагент',
    'Тінь',
    'Тінь',
    'Резидент',
    'Резидент',
    'Заступник Директора',
    'Директор Розвідки',
  ];
  const parseNum = (value) =>
    Number(String(value ?? 0).replace(',', '.').replace(/\s+/g, '')) || 0;
  window.parseNum = parseNum;
  const readBalance = () => {
    const value = Number(localStorage.getItem(BALANCE_KEY) || '0');
    const balance = Math.round(value);
    return isValidCurrencyBalance(balance) ? balance : 0;
  };
  const isValidCurrencyBalance = (value) =>
    Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
  const formatCurrency = (value) => new Intl.NumberFormat('uk-UA', {
    maximumFractionDigits: 0,
  }).format(Math.round(Number(value) || 0));
  let anonymousAuthPromise = null;
  let playerDocumentRef = null;
  let playerDocumentReadyPromise = null;
  let pendingBalanceDelta = 0;
  let vipExpiryTimer = null;
  let leaderboardVipExpiryTimer = null;

  window.APP_STATE = window.APP_STATE || {};
  window.APP_STATE.balance = readBalance();
  window.APP_STATE.diamonds = 0;
  window.APP_STATE.referralsCount = 0;
  window.APP_STATE.ownedSkins = [DEFAULT_CARD_SKIN];
  window.APP_STATE.activeSkin = DEFAULT_CARD_SKIN;
  window.APP_STATE.vipUntil = 0;
  window.APP_STATE.isBanned = false;
  window.APP_STATE.upgrades = { ...DEFAULT_UPGRADES };
  window.APP_STATE.lastNetworkClaim = 0;
  window.APP_STATE.shopPricing = { ...DEFAULT_SHOP_PRICING };
  window.DEFAULT_SHOP_PRICING = DEFAULT_SHOP_PRICING;

  let roomInviteResolved = false;
  let roomInvite = null;

  function resolveRoomInvite() {
    if (roomInviteResolved) return roomInvite;
    roomInviteResolved = true;

    const params = new URLSearchParams(window.location.search);
    const startParam = window.Telegram?.WebApp?.initDataUnsafe?.start_param;
    let roomCode = '';
    let preferredGame = '';
    if (typeof startParam === 'string' && startParam.startsWith('room_')) {
      roomCode = startParam.slice('room_'.length);
    } else if (params.has('room')) {
      roomCode = params.get('room') || '';
    } else if (params.has('battleshipRoom')) {
      roomCode = params.get('battleshipRoom') || '';
      preferredGame = 'battleship';
    } else if (params.has('tictactoeRoom')) {
      roomCode = params.get('tictactoeRoom') || '';
      preferredGame = 'tictactoe';
    }

    roomCode = roomCode.trim().toUpperCase();
    if (!roomCode) return null;
    const game = /^DURAK-[A-Z0-9]{6}$/.test(roomCode) ? 'durak'
      : /^BS-[A-Z0-9]{6}$/.test(roomCode) ? 'battleship'
        : /^TTT-[A-Z0-9]{6}$/.test(roomCode) ? 'tictactoe'
          : preferredGame || (params.has('room') ? 'durak' : '');
    roomInvite = game ? { game, roomCode } : null;
    return roomInvite;
  }

  window.hasIncomingRoomInvite = function hasIncomingRoomInvite(game) {
    return !window.APP_STATE.roomInviteHandled && resolveRoomInvite()?.game === game;
  };

  window.consumeIncomingRoomInvite = function consumeIncomingRoomInvite(game) {
    if (!window.hasIncomingRoomInvite(game)) return null;
    window.APP_STATE.roomInviteHandled = true;
    return { ...resolveRoomInvite() };
  };

  window.createRoomInviteUrl = function createRoomInviteUrl(roomCode) {
    if (typeof roomCode !== 'string' || !roomCode.trim()) {
      throw new TypeError('A room code is required to create an invite link.');
    }
    return `https://t.me/SecretAgentGame646Bot?startapp=room_${encodeURIComponent(roomCode.trim())}`;
  };

  window.getRoomRole = function getRoomRole(currentUser, room) {
    const currentId = currentUser?.id ?? currentUser?.uid;
    const hostId = room?.meta?.hostId ?? room?.hostId;
    const players = room?.seats ?? room?.players ?? {};
    const entries = Array.isArray(players) ? players.entries() : Object.entries(players);
    const isJoined = currentId != null && [...entries].some(([key, player]) =>
      player && String(player.id ?? key) === String(currentId));
    return {
      isHost: currentId != null && hostId != null && String(currentId) === String(hostId),
      isJoined,
    };
  };

  const publicRoomMounts = new WeakMap();
  const PUBLIC_ROOM_MAX_AGE_MS = 30 * 60 * 1000;
  let latestLeaderboardSnapshot = null;

  window.PublicRooms = {
    mount(container, onJoin, gameFilter) {
      if (!container) return () => {};
      const collectionsByGame = {
        durak: 'durakRooms',
        battleship: 'battleshipRooms',
        tictactoe: 'tictactoeRooms',
      };
      const collection = collectionsByGame[gameFilter];
      if (!collection) {
        container.textContent = 'Не вдалося визначити гру для відкритих столів.';
        return () => {};
      }

      const previousMount = publicRoomMounts.get(container);
      previousMount?.unsubscribers.forEach((unsubscribe) => unsubscribe());
      if (previousMount?.refreshInterval) clearInterval(previousMount.refreshInterval);
      const mountState = { unsubscribers: [], refreshInterval: null };
      publicRoomMounts.set(container, mountState);
      let rooms = [];
      let virtualRooms = [];
      container.replaceChildren();

      function render() {
        if (publicRoomMounts.get(container) !== mountState) return;
        const now = Date.now();
        const visibleRooms = rooms
          .filter((room) => room.game === gameFilter &&
            room.status === 'waiting' &&
            room.playerCount < room.capacity &&
            room.createdAt > 0 &&
            now - room.createdAt <= PUBLIC_ROOM_MAX_AGE_MS)
          .sort((left, right) => (Number(right.createdAt) || 0) - (Number(left.createdAt) || 0));
        if (visibleRooms.length) virtualRooms = [];
        else if (!virtualRooms.length) {
          virtualRooms = window.NpcSystem?.virtualRooms?.(gameFilter) || [];
        }
        const displayedRooms = visibleRooms.length ? visibleRooms : virtualRooms;
        container.replaceChildren();
        if (!displayedRooms.length) {
          const empty = document.createElement('p');
          empty.className = 'public-room-empty';
          empty.textContent = 'Немає відкритих столів';
          container.appendChild(empty);
          return;
        }

        displayedRooms.forEach((room) => {
          const card = document.createElement('article');
          card.className = 'public-room-card';
          const info = document.createElement('div');
          info.className = 'public-room-info';
          const title = document.createElement('strong');
          title.textContent = room.isNpc
            ? `${room.gameTitle || ({ durak: 'Дурак', battleship: 'Морський бій', tictactoe: 'Хрестики-нулики' })[room.game]} · ${room.hostName}`
            : `${room.gameTitle} · ${room.hostName || 'Гравець'}`;
          const details = document.createElement('span');
          details.textContent = `${room.mode} · 🪙 ${room.stake} · ${room.playerCount}/${room.capacity} гравців`;
          info.append(title, details);
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'public-room-join';
          button.textContent = room.isNpc ? 'Приєднатися до столу' : 'Увійти';
          button.disabled = room.playerCount >= room.capacity;
          button.addEventListener('click', () => {
            Promise.resolve(onJoin(room.game, room.roomCode, room)).catch((error) => {
              console.error('Unable to open a public room', error);
              window.TWA?.toast?.(error.message || 'Не вдалося відкрити стіл.');
            });
          });
          card.append(info, button);
          container.appendChild(card);
        });
      }

      function presentRoom(collection, document) {
        const data = document.data();
        const meta = data.meta || {};
        const players = collection === 'durakRooms'
          ? Object.values(data.seats || {}).filter(Boolean)
          : Object.values(data.players || {}).filter(Boolean);
        const host = players.find((player) => String(player.id) === String(meta.hostId));
        const settings = meta.settings || {};
        const isDurak = collection === 'durakRooms';
        const game = isDurak ? 'durak' : collection === 'battleshipRooms' ? 'battleship' : 'tictactoe';
        return {
          game,
          gameTitle: isDurak ? 'Дурак' : game === 'battleship' ? 'Морський бій' : 'Хрестики-нулики',
          roomCode: document.id,
          hostName: meta.hostName || host?.name || 'Гравець',
          mode: isDurak ? `${settings.mode || 'Простий'} · ${settings.deck || 36}` : 'Онлайн 1 на 1',
          stake: Math.round(Number(isDurak ? settings.stake : meta.stake) || 0),
          playerCount: players.length,
          capacity: Number(isDurak ? settings.players : 2) || 2,
          createdAt: Number(meta.createdAt) || 0,
          status: meta.status,
        };
      }

      async function subscribe() {
        try {
          if (!firebaseConfigIsReady() || !window.firebase?.firestore) {
            throw new Error('Відкриті столи потребують налаштованого Firebase.');
          }
          if (!window.firebase.apps.length) window.firebase.initializeApp(window.FIREBASE_CONFIG);
          await getFirebaseUser();
          if (publicRoomMounts.get(container) !== mountState) return;
          const firestore = window.firebase.firestore();
          const unsubscribe = firestore.collection(collection)
            .where('meta.isPublic', '==', true)
            .where('meta.status', '==', 'waiting')
            .onSnapshot((snapshot) => {
              rooms = snapshot.docs.map((document) => presentRoom(collection, document));
              render();
            }, (error) => {
              console.error(`Public ${collection} listener failed`, error);
              if (publicRoomMounts.get(container) === mountState) {
                container.textContent = 'Не вдалося завантажити відкриті столи.';
              }
            });
          mountState.unsubscribers.push(unsubscribe);
          mountState.refreshInterval = setInterval(render, 15_000);
          const onNpcChange = () => {
            virtualRooms = [];
            render();
          };
          window.addEventListener('npcdatachange', onNpcChange);
          mountState.unsubscribers.push(() => window.removeEventListener('npcdatachange', onNpcChange));
          await window.NpcSystem?.load?.();
          render();
        } catch (error) {
          console.error('Unable to subscribe to public rooms', error);
          if (publicRoomMounts.get(container) === mountState) {
            container.textContent = error.message || 'Не вдалося завантажити відкриті столи.';
          }
        }
      }

      void subscribe();
      return () => {
        if (publicRoomMounts.get(container) !== mountState) return;
        mountState.unsubscribers.forEach((unsubscribe) => unsubscribe());
        if (mountState.refreshInterval) clearInterval(mountState.refreshInterval);
        publicRoomMounts.delete(container);
      };
    },
  };

  window.startNpcRoom = async function startNpcRoom(room) {
    let match = null;
    try {
      match = await window.NpcSystem.beginMatch(room);
      if (match.kind !== 'started') {
        const messages = {
          disabled: 'Швидка гра наразі недоступна.',
          busy: 'Зараз немає вільного столу. Спробуйте трохи пізніше.',
          insufficient: 'У суперника недостатньо монет для ставки.',
          'missing-npc': 'Суперник більше недоступний.',
        };
        throw new Error(messages[match.kind] || 'Не вдалося створити стіл.');
      }
      const options = { npc: match.npc, stake: room.stake, matchId: match.matchId };
      if (room.game === 'durak') window.DurakMultiplayer.startNpcGame(options);
      else if (room.game === 'battleship') window.Battleship.startNpcGame(options);
      else if (room.game === 'tictactoe') window.TicTacToe.startNpcGame(options);
      else throw new Error('Ця гра поки не підтримує швидкі столи.');
    } catch (error) {
      if (match?.matchId) {
        try {
          await window.NpcSystem.cancelMatch(match.matchId);
        } catch (cancelError) {
          console.error('Unable to release a reserved NPC stake.', cancelError);
        }
      }
      throw error;
    }
  };

  function getCurrentPlayerProfile() {
    const user = window.Telegram?.WebApp?.initDataUnsafe?.user;
    const username = typeof user?.username === 'string' ? user.username.replace(/^@/, '') : '';
    const firstName = typeof user?.first_name === 'string' ? user.first_name.trim() : '';
    const lastName = typeof user?.last_name === 'string' ? user.last_name.trim() : '';
    const telegramId = user?.id == null ? '' : String(user.id);
    return {
      id: telegramId || 'local-player',
      telegramId,
      name: [firstName, lastName].filter(Boolean).join(' ')
        || (username ? `@${username}` : `Гравець ${telegramId || ''}`.trim()),
      username: username ? `@${username}` : '',
      photoUrl: typeof user?.photo_url === 'string' ? user.photo_url : '',
      activeSkin: window.APP_STATE.activeSkin || DEFAULT_CARD_SKIN,
      vipUntil: Number(window.APP_STATE.vipUntil) || 0,
      isVip: Number(window.APP_STATE.vipUntil || 0) > Date.now(),
      upgrades: { ...window.APP_STATE.upgrades },
      agentRank: window.APP_STATE.upgrades.rank,
    };
  }

  window.getCurrentPlayerProfile = getCurrentPlayerProfile;
  window.getAgentRankTitle = function getAgentRankTitle(level) {
    const rank = Number.isInteger(Number(level))
      ? Math.min(10, Math.max(0, Number(level)))
      : 0;
    return RANK_TITLES[rank];
  };

  function setAccountBanned(isBanned) {
    window.APP_STATE.isBanned = isBanned;
    document.getElementById('account-ban-screen')?.toggleAttribute('hidden', !isBanned);
    document.body.classList.toggle('account-banned', isBanned);
  }

  window.isAccountBanned = () => window.APP_STATE.isBanned === true;

  document.addEventListener('click', (event) => {
    if (!window.isAccountBanned()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  document.addEventListener('keydown', (event) => {
    if (!window.isAccountBanned()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);

  async function getFirebaseUser() {
    const auth = window.firebase.auth();
    if (typeof auth.authStateReady === 'function') await auth.authStateReady();
    if (auth.currentUser) return auth.currentUser;
    if (!anonymousAuthPromise) {
      anonymousAuthPromise = auth.signInAnonymously()
        .then((credential) => credential.user)
        .finally(() => { anonymousAuthPromise = null; });
    }
    return anonymousAuthPromise;
  }

  window.getFirebaseUser = getFirebaseUser;

  window.renderPlayerAvatar = function renderPlayerAvatar(element, player, fallback = '') {
    if (!element) return;
    const name = typeof player?.name === 'string' ? player.name.trim() : '';
    const isVip = Number(player?.vipUntil || 0) > Date.now();
    const npcAvatar = typeof player?.avatar === 'string' ? player.avatar : '';
    let initial = '👤';
    if (fallback) initial = fallback;
    else if (npcAvatar) initial = npcAvatar;
    else if (name) initial = name.charAt(0).toUpperCase();
    const rawUsername = typeof player?.username === 'string'
      ? player.username.replace(/^@/, '').trim()
      : '';
    const photoUrl = typeof player?.photoUrl === 'string'
      ? player.photoUrl
      : typeof player?.photo_url === 'string'
        ? player.photo_url
        : /^https:\/\//i.test(npcAvatar) ? npcAvatar : '';
    element.textContent = initial;
    element.classList.toggle('vip-player-avatar', isVip);
    if (player?.telegramId) element.dataset.telegramId = String(player.telegramId);
    else delete element.dataset.telegramId;

    const candidates = [];
    if (photoUrl) {
      try {
        const parsed = new URL(photoUrl, window.location.href);
        if (parsed.protocol === 'https:') candidates.push(parsed.href);
      } catch (error) {
        console.warn('Ignoring an invalid Telegram profile photo URL.', error);
      }
    }
    if (rawUsername) {
      const encodedUser = encodeURIComponent(rawUsername);
      candidates.push('https://' + 'unavatar.io' + '/telegram/' + encodedUser + '?fallback=false');
      candidates.push('https://' + 't.me' + '/i/userpic/320/' + encodedUser + '.jpg');
    }

    const uniqueCandidates = [...new Set(candidates)];
    if (uniqueCandidates.length) {
      let attempt = 0;
      const image = document.createElement('img');
      image.className = 'player-avatar-image';
      image.alt = '';
      image.onerror = () => {
        attempt += 1;
        if (attempt < uniqueCandidates.length) {
          image.src = uniqueCandidates[attempt];
        } else {
          image.remove();
          element.textContent = initial;
          addVipAvatarBadge(element, isVip);
        }
      };
      image.src = uniqueCandidates[0];
      element.replaceChildren(image);
    }
    addVipAvatarBadge(element, isVip);
  };
  function addVipAvatarBadge(element, isVip) {
    element.querySelector('.vip-avatar-badge')?.remove();
    if (!isVip) return;
    const badge = document.createElement('span');
    badge.className = 'vip-avatar-badge';
    badge.textContent = '👑 VIP';
    badge.setAttribute('aria-label', 'VIP');
    element.appendChild(badge);
  }

  function renderTelegramProfile() {
    const profile = getCurrentPlayerProfile();
    if (vipExpiryTimer) clearTimeout(vipExpiryTimer);
    if (profile.isVip) {
      vipExpiryTimer = setTimeout(
        renderTelegramProfile,
        Math.max(1, profile.vipUntil - Date.now() + 1),
      );
    }
    const name = document.getElementById('profile-name');
    const username = document.getElementById('profile-username');
    const id = document.getElementById('profile-user-id');
    if (name) name.textContent = profile.isVip ? `👑 ${profile.name}` : profile.name;
    if (username) {
      username.textContent = profile.username;
      username.hidden = !profile.username;
    }
    if (id) id.textContent = profile.telegramId || '—';
    const rank = document.getElementById('profile-agent-rank');
    if (rank) rank.textContent = `🎖️ ${window.getAgentRankTitle(profile.agentRank)}`;
    const vipStatus = document.getElementById('profile-vip-status');
    if (vipStatus) {
      vipStatus.hidden = !profile.isVip;
      vipStatus.textContent = profile.isVip
        ? `👑 VIP-статус активний до ${new Date(profile.vipUntil).toLocaleDateString('uk-UA')}`
        : '';
    }
    window.renderPlayerAvatar(document.getElementById('profile-avatar'), profile);
    window.renderPlayerAvatar(document.getElementById('header-avatar'), profile);
    const headerVip = document.getElementById('header-vip-badge');
    if (headerVip) headerVip.hidden = !profile.isVip;
    renderReferralProgram(window.APP_STATE.referralsCount);
    renderInventory();
  }

  function getReferralLink() {
    const userId = window.Telegram?.WebApp?.initDataUnsafe?.user?.id;
    if (userId == null || !/^\d{1,20}$/.test(String(userId))) return '';
    return `https://t.me/${REFERRAL_BOT_USERNAME}?start=ref_${userId}`;
  }

  function renderReferralProgram(referralsCount) {
    const count = document.getElementById('referral-count');
    const link = getReferralLink();
    const shareButton = document.getElementById('referral-share');
    const copyButton = document.getElementById('referral-copy');
    if (count) {
      const safeCount = Number.isSafeInteger(Number(referralsCount))
        ? Math.max(0, Number(referralsCount))
        : 0;
      count.textContent = `Запрошено друзів: ${safeCount}`;
    }
    if (shareButton) shareButton.disabled = !link;
    if (copyButton) copyButton.disabled = !link;
  }

  async function copyReferralLink(link) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(link);
        return;
      } catch (error) {
        console.warn('Clipboard API failed; trying the compatibility fallback.', error);
      }
    }
    const textarea = document.createElement('textarea');
    textarea.value = link;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    let copied;
    try {
      copied = document.execCommand('copy');
    } finally {
      textarea.remove();
    }
    if (!copied) throw new Error('Clipboard copy was not available.');
  }

  function bindReferralProgram() {
    const shareButton = document.getElementById('referral-share');
    const copyButton = document.getElementById('referral-copy');
    const status = document.getElementById('referral-status');
    shareButton?.addEventListener('click', () => {
      const link = getReferralLink();
      if (!link) return;
      const inviteText = 'Приєднуйся до Таємного Клубу та отримай стартовий бонус!';
      const shareUrl = 'https://t.me/share/url?url=' + encodeURIComponent(link)
        + '&text=' + encodeURIComponent(inviteText);
      if (window.Telegram?.WebApp?.openTelegramLink) {
        window.Telegram.WebApp.openTelegramLink(shareUrl);
      } else {
        window.open(shareUrl, '_blank', 'noopener,noreferrer');
      }
    });
    copyButton?.addEventListener('click', async () => {
      const link = getReferralLink();
      if (!link) return;
      try {
        await copyReferralLink(link);
        if (status) status.textContent = 'Посилання скопійовано!';
        window.TWA?.toast?.('Посилання скопійовано!');
      } catch (error) {
        console.error('Could not copy the referral link.', error);
        if (status) status.textContent = 'Не вдалося скопіювати посилання.';
        window.TWA?.toast?.('Не вдалося скопіювати посилання');
      }
    });
  }

  function renderInventory() {
    const grid = document.getElementById('profile-inventory-items');
    const empty = document.getElementById('profile-inventory-empty');
    if (!grid || !empty) return;

    const catalog = window.Store?.getSkinCatalog?.() || [];
    const ownedSkins = Array.isArray(window.APP_STATE.ownedSkins)
      ? window.APP_STATE.ownedSkins
      : [DEFAULT_CARD_SKIN];
    const items = ownedSkins
      .filter((key) => key !== DEFAULT_CARD_SKIN)
      .map((key) => catalog.find((skin) => skin.key === key))
      .filter(Boolean)
      .map((skin) => ({ ...skin, type: 'skins' }));
    const vipUntil = Number(window.APP_STATE.vipUntil) || 0;
    if (vipUntil > Date.now()) {
      items.push({
        key: 'vip-status',
        name: 'VIP-статус Агента',
        desc: `Активний до ${new Date(vipUntil).toLocaleDateString('uk-UA')}`,
        type: 'statuses',
      });
    }

    const search = document.getElementById('profile-inventory-search');
    const filter = document.getElementById('profile-inventory-filter');
    const query = search?.value.trim().toLocaleLowerCase('uk-UA') || '';
    const selectedType = filter?.value || 'all';
    const visibleItems = items.filter((item) =>
      (selectedType === 'all' || item.type === selectedType) &&
      item.name.toLocaleLowerCase('uk-UA').includes(query)
    );
    const count = document.getElementById('profile-inventory-count');
    if (count) count.textContent = `Предметів: ${items.length}`;

    grid.replaceChildren();
    visibleItems.forEach((item) => {
      const card = document.createElement('article');
      card.className = 'profile-inventory-item';

      const preview = document.createElement('div');
      preview.className = `profile-inventory-preview${item.type === 'statuses' ? ' status' : ''}`;
      if (item.type === 'statuses') {
        preview.textContent = '👑';
      } else {
        const image = document.createElement('img');
        image.src = window.CARDS.cardBackImg(item.key, 96);
        image.alt = `Рубашка карт «${item.name}»`;
        preview.appendChild(image);
      }

      const details = document.createElement('div');
      details.className = 'profile-inventory-details';
      const name = document.createElement('h4');
      name.textContent = item.name;
      const description = document.createElement('p');
      description.textContent = item.desc;
      details.append(name, description);
      card.append(preview, details);

      const isActiveSkin = item.type === 'skins' &&
        item.key === window.APP_STATE.activeSkin;
      if (isActiveSkin) {
        const active = document.createElement('span');
        active.className = 'profile-inventory-active';
        active.textContent = 'Активно ✅';
        card.appendChild(active);
      } else if (item.type === 'skins') {
        const button = document.createElement('button');
        button.className = 'profile-inventory-use';
        button.type = 'button';
        button.textContent = 'Використати';
        button.addEventListener('click', () => {
          if (typeof window.Store?.buyOrSelectSkin !== 'function') {
            console.error('The card-skin store is unavailable.');
            return;
          }
          void window.Store.buyOrSelectSkin(item.key);
        });
        card.appendChild(button);
      } else {
        const active = document.createElement('span');
        active.className = 'profile-inventory-active';
        active.textContent = 'Активно ✅';
        card.appendChild(active);
      }
      grid.appendChild(card);
    });

    const noOwnedItems = items.length === 0;
    empty.hidden = visibleItems.length > 0;
    const emptyMessage = document.getElementById('profile-inventory-empty-message');
    if (emptyMessage) {
      emptyMessage.textContent = noOwnedItems
        ? 'Куплені предмети та активний VIP з’являться тут.'
        : 'Спробуйте змінити пошук або фільтр.';
    }
    const shopButton = document.getElementById('profile-inventory-shop');
    if (shopButton) shopButton.hidden = !noOwnedItems;
  }

  function bindInventory() {
    const inventory = document.querySelector('.profile-inventory');
    const toggle = document.getElementById('profile-inventory-toggle');
    const content = document.getElementById('profile-inventory-content');
    const chevron = inventory?.querySelector('.profile-inventory-chevron');
    if (!inventory || !toggle || !content || !chevron) return;

    function setExpanded(expanded) {
      inventory.classList.toggle('is-expanded', expanded);
      toggle.setAttribute('aria-expanded', String(expanded));
      content.setAttribute('aria-hidden', String(!expanded));
      content.inert = !expanded;
      chevron.textContent = expanded ? '▴' : '▾';
    }

    toggle.addEventListener('click', () => {
      setExpanded(toggle.getAttribute('aria-expanded') !== 'true');
    });
    document.getElementById('profile-inventory-search')
      ?.addEventListener('input', renderInventory);
    document.getElementById('profile-inventory-filter')
      ?.addEventListener('change', renderInventory);

    window.onViewShow = window.onViewShow || {};
    window.onViewShow.profile = () => setExpanded(false);
    setExpanded(false);
  }

  function normalizeUpgrades(value) {
    if (value == null) return { ...DEFAULT_UPGRADES };
    if (typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Некоректні дані прокачування у профілі Firestore.');
    }

    return Object.fromEntries(Object.keys(DEFAULT_UPGRADES).map((key) => {
      const level = value[key] ?? 0;
      if (!Number.isInteger(level) || level < 0 || level > 10) {
        throw new Error(`Некоректний рівень прокачування ${key} у Firestore.`);
      }
      return [key, level];
    }));
  }

  function normalizeNetworkClaim(value) {
    if (value == null) return 0;
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error('Некоректний час останнього збору Розвідмережі у Firestore.');
    }
    return value;
  }

  function upgradePrice(key, level) {
    const definition = UPGRADE_DEFINITIONS[key];
    return Math.round(definition.basePrice * Math.pow(definition.growth, level));
  }

  function upgradeBonus(key, level) {
    if (key === 'diplomat') return `+${level * 10}% до виплати «Зп»`;
    if (key === 'luck') return `+${level * 2.5}% кешбеку за поразку онлайн`;
    if (key === 'rank') return `Титул «${window.getAgentRankTitle(level)}»`;
    return `+${level * 30} 🪙 кожні 24 години`;
  }

  function formatCountdown(milliseconds) {
    const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  }

  function updateNetworkClaimControls() {
    const button = document.getElementById('agent-network-claim');
    const status = document.getElementById('agent-network-status');
    if (!button || !status) return;

    const level = window.APP_STATE.upgrades.network;
    if (level < 1) {
      button.hidden = true;
      button.disabled = true;
      status.textContent = 'Покращте гілку до рівня 1, щоб відкрити збір.';
      return;
    }

    button.hidden = false;
    const nextClaimAt = window.APP_STATE.lastNetworkClaim + NETWORK_CLAIM_COOLDOWN_MS;
    const remaining = Math.max(0, nextClaimAt - Date.now());
    button.disabled = networkClaimPending || remaining > 0;
    button.textContent = remaining > 0
      ? `Забрати через ${formatCountdown(remaining)}`
      : `Забрати +${level * 30} 🪙`;
    status.textContent = remaining > 0
      ? `Наступний збір: ${new Date(nextClaimAt).toLocaleString('uk-UA')}`
      : `Готово: +${level * 30} 🪙 за збір`;
  }

  function renderAgentUpgrades() {
    const container = document.getElementById('agent-upgrades');
    if (!container) return;

    const upgrades = window.APP_STATE.upgrades;
    container.innerHTML = Object.entries(UPGRADE_DEFINITIONS).map(([key, definition]) => {
      const level = upgrades[key];
      const nextBonus = level < 10 ? upgradeBonus(key, level + 1) : 'Максимальний рівень досягнуто.';
      const action = level < 10
        ? `<button class="agent-upgrade-button" type="button" data-upgrade-key="${key}">Покращити за ${formatCurrency(upgradePrice(key, level))} 🪙</button>`
        : '<button class="agent-upgrade-button" type="button" disabled>МАКС. РІВЕНЬ</button>';
      const networkClaim = key === 'network'
        ? '<div class="agent-network-claim"><button class="agent-claim-button" id="agent-network-claim" type="button" data-network-claim hidden></button><small id="agent-network-status"></small></div>'
        : '';
      return `<article class="agent-upgrade-card" data-upgrade-card="${key}">
        <header><h3>${definition.name}</h3><span>Рівень ${level}/10</span></header>
        <div class="agent-upgrade-progress" role="progressbar" aria-valuemin="0" aria-valuemax="10" aria-valuenow="${level}">
          <span style="width:${level * 10}%"></span>
        </div>
        <p><b>Зараз:</b> ${upgradeBonus(key, level)}</p>
        <p><b>Наступний бонус:</b> ${nextBonus}</p>
        <div class="agent-upgrade-actions">${action}${networkClaim}</div>
      </article>`;
    }).join('');
    updateNetworkClaimControls();
  }

  function bindAgentUpgrades() {
    const container = document.getElementById('agent-upgrades');
    if (!container || container.dataset.bound) return;
    container.dataset.bound = 'true';
    container.addEventListener('click', (event) => {
      const upgradeButton = event.target.closest?.('[data-upgrade-key]');
      if (upgradeButton) {
        void purchaseAgentUpgrade(upgradeButton.dataset.upgradeKey, upgradeButton);
        return;
      }
      const claimButton = event.target.closest?.('[data-network-claim]');
      if (claimButton) void claimNetworkReward(claimButton);
    });
    setInterval(updateNetworkClaimControls, 1000);
  }

  async function purchaseAgentUpgrade(key, button) {
    if (!Object.hasOwn(UPGRADE_DEFINITIONS, key) || window.APP_STATE.isBanned) return;
    button.disabled = true;
    try {
      const userRef = await window.getCurrentUserDocumentRef();
      const result = await window.firebase.firestore().runTransaction(async (transaction) => {
        const snapshot = await transaction.get(userRef);
        if (!snapshot.exists) throw new Error('Профіль Firestore не знайдено.');
        const upgrades = normalizeUpgrades(snapshot.get('upgrades'));
        const level = upgrades[key];
        if (level >= 10) throw new Error('Ця гілка вже має максимальний рівень.');
        const price = upgradePrice(key, level);
        const balance = parseNum(snapshot.get('balance'));
        if (!isValidCurrencyBalance(balance)) throw new Error('Некоректний баланс монет у Firestore.');
        if (balance < price) throw new Error('Недостатньо монет для покращення.');

        const nextUpgrades = { ...upgrades, [key]: level + 1 };
        const nextBalance = Math.round(balance - price);
        const lastNetworkClaim = normalizeNetworkClaim(snapshot.get('lastNetworkClaim'));
        transaction.update(userRef, {
          ...firestoreProfileFields(),
          balance: nextBalance,
          upgrades: nextUpgrades,
          lastNetworkClaim,
        });
        return { balance: nextBalance, upgrades: nextUpgrades, lastNetworkClaim };
      });
      applyRemoteBalance(result.balance, 'agent-upgrade');
      applyRemoteUpgrades(result);
      window.TWA?.toast?.(`✅ Покращено: ${UPGRADE_DEFINITIONS[key].name}`);
    } catch (error) {
      console.error('Unable to purchase an Agent Headquarters upgrade.', error);
      window.TWA?.toast?.(error.message || 'Не вдалося покращити гілку.');
    } finally {
      renderAgentUpgrades();
    }
  }

  let networkClaimPending = false;

  async function claimNetworkReward(button) {
    if (networkClaimPending || window.APP_STATE.isBanned) return;
    networkClaimPending = true;
    updateNetworkClaimControls();
    try {
      const userRef = await window.getCurrentUserDocumentRef();
      const result = await window.firebase.firestore().runTransaction(async (transaction) => {
        const snapshot = await transaction.get(userRef);
        if (!snapshot.exists) throw new Error('Профіль Firestore не знайдено.');
        const upgrades = normalizeUpgrades(snapshot.get('upgrades'));
        if (upgrades.network < 1) throw new Error('Спершу покращте гілку «Розвідмережа».');
        const lastNetworkClaim = normalizeNetworkClaim(snapshot.get('lastNetworkClaim'));
        const now = Date.now();
        if (now - lastNetworkClaim < NETWORK_CLAIM_COOLDOWN_MS) {
          return { claimed: false, lastNetworkClaim };
        }

        const amount = upgrades.network * 30;
        const balance = parseNum(snapshot.get('balance'));
        if (!isValidCurrencyBalance(balance)) throw new Error('Некоректний баланс монет у Firestore.');
        const nextBalance = Math.round(balance + amount);
        transaction.update(userRef, {
          ...firestoreProfileFields(),
          balance: nextBalance,
          upgrades,
          lastNetworkClaim: now,
        });
        return { claimed: true, balance: nextBalance, upgrades, lastNetworkClaim: now, amount };
      });
      if (!result.claimed) {
        window.APP_STATE.lastNetworkClaim = result.lastNetworkClaim;
        window.TWA?.toast?.('Збір ще не готовий.');
        return;
      }
      applyRemoteBalance(result.balance, 'agent-network');
      applyRemoteUpgrades(result);
      window.TWA?.toast?.(`📡 Отримано +${formatCurrency(result.amount)} 🪙`);
    } catch (error) {
      console.error('Unable to collect the Agent Network reward.', error);
      window.TWA?.toast?.(error.message || 'Не вдалося забрати винагороду.');
    } finally {
      networkClaimPending = false;
      updateNetworkClaimControls();
    }
  }

  function firebaseConfigIsReady() {
    const config = window.FIREBASE_CONFIG;
    return Boolean(config &&
      ['apiKey', 'authDomain', 'projectId', 'appId'].every((key) =>
        typeof config[key] === 'string' &&
        config[key].trim() &&
        !config[key].includes('YOUR_')));
  }

  function renderLeaderboard(snapshot) {
    latestLeaderboardSnapshot = snapshot;
    const list = document.getElementById('leaderboard-list');
    if (!list) return;

    const entries = snapshot.docs
      .map((document) => {
        const player = document.data();
        const balance = Number(player?.balance);
        const roundedBalance = Math.round(balance);
        if (player?.isNpc === true || !isValidCurrencyBalance(roundedBalance)) return null;
        return { ...player, firebaseId: document.id, balance: roundedBalance };
      })
      .filter(Boolean);
    if (window.NpcSystem?.config?.enabled) {
      entries.push(...window.NpcSystem.profiles
        .filter((npc) => npc.isNpc === true && npc.enabled !== false)
        .map((npc) => {
          const balance = Math.round(Number(npc.balance));
          return isValidCurrencyBalance(balance)
            ? { ...npc, firebaseId: npc.id, balance }
            : null;
        })
        .filter(Boolean));
    }
    entries.sort((a, b) => b.balance - a.balance ||
      String(a.firebaseId).localeCompare(String(b.firebaseId)));
    const telegramUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
    let remainingMessage = '';
    if (telegramUser?.id != null) {
      const callerId = String(telegramUser.id);
      const callerIndex = entries.findIndex((player) =>
        String(player.telegramId || player.firebaseId) === callerId);
      if (callerIndex >= 50) {
        remainingMessage = `🎯 До ТОП-50 залишилося ${callerIndex - 49} позицій`;
      } else if (callerIndex >= 0) {
        remainingMessage = '✅ Ви вже в ТОП-50.';
      }
    }
    entries.splice(50);
    list.replaceChildren();

    if (!entries.length) {
      const message = document.createElement('p');
      message.className = 'leaderboard-message';
      message.textContent = 'Поки що немає гравців у рейтингу.';
      list.appendChild(message);
      return;
    }

    entries.forEach((player, index) => {
      const row = document.createElement('div');
      row.className = 'leaderboard-player';
      const place = document.createElement('span');
      place.className = 'leaderboard-place';
      place.textContent = String(index + 1);
      const avatar = document.createElement('span');
      avatar.className = 'leaderboard-avatar';
      const details = document.createElement('span');
      details.className = 'leaderboard-details';
      const isVip = Number(player.vipUntil || 0) > Date.now();
      const name = document.createElement('strong');
      name.textContent = isVip
        ? `👑 ${player.name || 'Гравець'}`
        : player.name || 'Гравець';
      const vipBadge = document.createElement('span');
      vipBadge.className = 'vip-name-badge';
      vipBadge.textContent = 'VIP';
      vipBadge.hidden = !isVip;
      const agentRank = document.createElement('small');
      agentRank.className = 'agent-rank-title';
      agentRank.textContent = window.getAgentRankTitle(player.upgrades?.rank);
      const identifier = document.createElement('small');
      identifier.textContent = [
        player.username,
        player.telegramId ? `ID ${player.telegramId}` : '',
      ].filter(Boolean).join(' · ');
      const stats = document.createElement('small');
      stats.textContent = `Перемоги ${Math.round(Number(player.wins) || 0)} · `
        + `Поразки ${Math.round(Number(player.losses) || 0)} · `
        + `Рейтинг ${Math.round(Number(player.rating) || 1000)}`;
      if (player.telegramId) row.dataset.telegramId = String(player.telegramId);
      details.append(name, vipBadge, agentRank, identifier, stats);
      const balance = document.createElement('strong');
      balance.className = 'leaderboard-balance';
      balance.textContent = `🪙 ${player.balance}`;
      row.append(place, avatar, details, balance);
      list.appendChild(row);
      window.renderPlayerAvatar(avatar, player);
    });
    if (remainingMessage) {
      const remaining = document.createElement('p');
      remaining.className = 'leaderboard-message';
      remaining.textContent = remainingMessage;
      list.appendChild(remaining);
    }
    if (leaderboardVipExpiryTimer) clearTimeout(leaderboardVipExpiryTimer);
    const nextVipExpiry = entries.reduce((nearest, player) => {
      const vipUntil = Number(player.vipUntil || 0);
      return vipUntil > Date.now() && vipUntil < nearest ? vipUntil : nearest;
    }, Number.POSITIVE_INFINITY);
    if (Number.isFinite(nextVipExpiry)) {
      leaderboardVipExpiryTimer = setTimeout(
        () => renderLeaderboard(snapshot),
        Math.max(1, nextVipExpiry - Date.now() + 1),
      );
    }
  }

  window.addEventListener('npcdatachange', () => {
    if (latestLeaderboardSnapshot) renderLeaderboard(latestLeaderboardSnapshot);
  });

  function setLeaderboardMessage(message) {
    const list = document.getElementById('leaderboard-list');
    if (!list) return;
    const element = document.createElement('p');
    element.className = 'leaderboard-message';
    element.textContent = message;
    list.replaceChildren(element);
  }

  function firestoreProfileFields() {
    const profile = getCurrentPlayerProfile();
    return {
      telegramId: profile.telegramId,
      username: profile.username.replace(/^@/, ''),
      name: profile.name,
      photoUrl: profile.photoUrl,
      updatedAt: Date.now(),
    };
  }

  function syncUserBalance(delta) {
    if (!playerDocumentRef) {
      pendingBalanceDelta += delta;
      return;
    }

    window.firebase.firestore().runTransaction(async (transaction) => {
      const snapshot = await transaction.get(playerDocumentRef);
      if (!snapshot.exists) throw new Error('Firestore user document does not exist.');
      const savedBalance = parseNum(snapshot.get('balance'));
      if (!isValidCurrencyBalance(savedBalance)) {
        throw new Error('Invalid balance in Firestore.');
      }
      const balance = Math.round(savedBalance + delta);
      if (!isValidCurrencyBalance(balance)) throw new Error('Balance exceeds the supported range.');
      transaction.update(playerDocumentRef, {
        ...firestoreProfileFields(),
        balance,
      });
    }).catch(async (error) => {
      console.error('Unable to update the Firestore user balance.', error);
      try {
        const snapshot = await playerDocumentRef.get();
        const savedBalance = parseNum(snapshot.get('balance'));
        if (snapshot.exists && isValidCurrencyBalance(savedBalance)) {
          applyRemoteBalance(savedBalance, 'firestore-recovery');
        }
      } catch (recoveryError) {
        console.error('Unable to reload the Firestore user balance.', recoveryError);
      }
      window.TWA?.toast('Не вдалося синхронізувати баланс');
    });
  }

  async function initializeLeaderboard() {
    if (!firebaseConfigIsReady()) {
      setLeaderboardMessage('Рейтинг за балансом потребує налаштованого Firebase.');
      return;
    }
    if (!window.firebase?.firestore) {
      throw new Error('Firebase SDK для рейтингу не завантажився.');
    }

    const telegramUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
    if (telegramUser?.id == null) {
      setLeaderboardMessage('Увійдіть у гру через Telegram, щоб синхронізувати баланс.');
      return;
    }

    if (!window.firebase.apps.length) window.firebase.initializeApp(window.FIREBASE_CONFIG);
    await getFirebaseUser();
    void window.NpcSystem?.load?.().catch((error) =>
      console.error('Unable to load additional leaderboard profiles.', error));
    const firestore = window.firebase.firestore();
    firestore.collection('config').doc('shop').onSnapshot((snapshot) => {
      applyShopPricing(snapshot.exists ? snapshot.data() : DEFAULT_SHOP_PRICING);
    }, (error) => {
      console.error('Unable to listen for Firestore shop pricing changes.', error);
    });
    const userId = String(telegramUser.id);
    const userDocumentRef = firestore.collection('users').doc(userId);
    userDocumentRef.onSnapshot((snapshot) => {
      if (!snapshot.exists) {
        setAccountBanned(false);
        return;
      }
      setAccountBanned(snapshot.get('banned') === true);
      const savedBalance = parseNum(snapshot.get('balance'));
      if (!isValidCurrencyBalance(savedBalance)) {
        console.error(`Invalid balance in Firestore user document ${userId}.`);
      } else {
        applyRemoteBalance(savedBalance, 'firestore');
      }

      const savedDiamonds = snapshot.get('diamonds');
      if (savedDiamonds == null) {
        applyRemoteDiamonds(0);
      } else if (isValidCurrencyBalance(savedDiamonds)) {
        applyRemoteDiamonds(savedDiamonds);
      } else {
        console.error(`Invalid diamonds balance in Firestore user document ${userId}.`);
      }
      applyRemoteShopProfile(snapshot.data());
    }, (error) => {
      console.error('Unable to listen for Firestore user balance changes.', error);
      setLeaderboardMessage('Не вдалося підключити синхронізацію балансу.');
    });

    await firestore.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(userDocumentRef);
      if (!snapshot.exists) {
        setAccountBanned(false);
        transaction.set(userDocumentRef, {
          id: telegramUser.id,
          ...firestoreProfileFields(),
          balance: 100,
          diamonds: 0,
          ownedSkins: [DEFAULT_CARD_SKIN],
          activeSkin: DEFAULT_CARD_SKIN,
          vipUntil: 0,
          upgrades: { ...DEFAULT_UPGRADES },
          lastNetworkClaim: 0,
        });
      } else {
        setAccountBanned(snapshot.get('banned') === true);
        const profileFields = firestoreProfileFields();
        const savedBalance = parseNum(snapshot.get('balance'));
        if (!isValidCurrencyBalance(savedBalance)) {
          throw new Error(`Invalid balance in Firestore user document ${userId}.`);
        }
        profileFields.balance = Math.round(savedBalance);
        if (snapshot.get('diamonds') == null) profileFields.diamonds = 0;
        const knownSkins = window.CARDS?.CARD_SKIN_KEYS || [DEFAULT_CARD_SKIN];
        const savedSkins = snapshot.get('ownedSkins');
        const ownedSkins = Array.isArray(savedSkins)
          ? savedSkins.filter((skin) => knownSkins.includes(skin))
          : [];
        profileFields.ownedSkins = [...new Set([DEFAULT_CARD_SKIN, ...ownedSkins])];
        profileFields.activeSkin = profileFields.ownedSkins.includes(snapshot.get('activeSkin'))
          ? snapshot.get('activeSkin')
          : DEFAULT_CARD_SKIN;
        if (snapshot.get('vipUntil') == null) profileFields.vipUntil = 0;
        profileFields.upgrades = normalizeUpgrades(snapshot.get('upgrades'));
        profileFields.lastNetworkClaim = normalizeNetworkClaim(snapshot.get('lastNetworkClaim'));
        transaction.set(userDocumentRef, profileFields, { merge: true });
      }
    });
    playerDocumentRef = userDocumentRef;

    if (pendingBalanceDelta !== 0) {
      const delta = pendingBalanceDelta;
      pendingBalanceDelta = 0;
      syncUserBalance(delta);
    }

    firestore.collection('users')
      .orderBy('balance', 'desc')
      .onSnapshot(renderLeaderboard, (error) => {
        console.error('Unable to load the Firestore user leaderboard.', error);
        setLeaderboardMessage('Не вдалося завантажити рейтинг.');
      });
  }

  function applyShopPricing(value) {
    const pricing = Object.fromEntries(Object.entries(DEFAULT_SHOP_PRICING).map(([key, fallback]) => {
      const candidate = value?.[key] == null ? fallback : Number(value[key]);
      if (!Number.isSafeInteger(candidate) || candidate < 1) {
        console.error(`Invalid shop price in Firestore config/shop: ${key}.`);
        return [key, fallback];
      }
      return [key, candidate];
    }));
    window.APP_STATE.shopPricing = pricing;

    const packageButtons = [...document.querySelectorAll('[data-diamond-package]')];
    const packagePrices = packageButtons.map((button) => {
      const amount = Number(button.dataset.diamondPackage);
      const stars = pricing[`stars${amount}`];
      if (!Number.isSafeInteger(stars)) return null;

      const price = button.querySelector('.diamond-package-price');
      if (price) price.textContent = `${stars} ⭐️`;
      const badge = button.querySelector('[data-diamond-package-badge]');
      if (badge && amount > 10) {
        const savings = Math.round((1 - (stars / amount) / (pricing.stars10 / 10)) * 100);
        badge.textContent = savings > 0 ? `Вигода ${savings}%` : '';
        badge.style.display = savings > 0 ? '' : 'none';
      }
      const note = button.querySelector('[data-diamond-package-note]');
      if (note) {
        const unitPrice = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 })
          .format(stars / amount);
        note.textContent = `${unitPrice} ⭐️ за 1 💎`;
      }
      return { button, amount, unitPrice: stars / amount };
    }).filter(Boolean);

    const bestAmount = packagePrices.reduce((best, item) =>
      !best || item.unitPrice < best.unitPrice ? item : best, null)?.amount;
    packagePrices.forEach(({ button, amount }) => {
      button.classList.toggle('diamond-package-best', amount === bestAmount);
    });

    window.dispatchEvent(new CustomEvent('shoppricingchange', { detail: pricing }));
  }
  window.applyShopPricing = applyShopPricing;

  window.refreshCurrentUserBalance = async function refreshCurrentUserBalance() {
    if (!firebaseConfigIsReady() || !window.firebase?.firestore) {
      throw new Error('Firebase Firestore недоступний для перевірки балансу.');
    }

    const telegramUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
    if (telegramUser?.id == null) {
      throw new Error('Відкрийте гру через Telegram, щоб перевірити баланс.');
    }

    if (!window.firebase.apps.length) window.firebase.initializeApp(window.FIREBASE_CONFIG);
    await getFirebaseUser();
    const userId = String(telegramUser.id);
    const snapshot = await window.firebase.firestore().collection('users').doc(userId).get();
    if (!snapshot.exists) {
      throw new Error(`Firestore user document ${userId} does not exist.`);
    }

    const balance = parseNum(snapshot.data()?.balance);
    if (!isValidCurrencyBalance(balance)) {
      throw new Error(`Invalid balance in Firestore user document ${userId}.`);
    }
    const roundedBalance = Math.round(balance);
    applyRemoteBalance(roundedBalance, 'firestore-refresh');
    return roundedBalance;
  };

  function renderBalance() {
    const balance = formatCurrency(window.APP_STATE.balance);
    ['balance', 'store-balance', 'durak-balance'].forEach((id) => {
      const element = document.getElementById(id);
      if (element) element.textContent = balance;
    });
    const diamonds = formatCurrency(window.APP_STATE.diamonds);
    ['header-diamonds', 'store-diamonds'].forEach((id) => {
      const element = document.getElementById(id);
      if (element) element.textContent = diamonds;
    });
  }

  function applyRemoteBalance(balance, source) {
    const roundedBalance = Math.round(Number(balance) || 0);
    if (!isValidCurrencyBalance(roundedBalance)) {
      console.error('Unable to apply an invalid coin balance.', balance);
      return;
    }
    window.APP_STATE.balance = roundedBalance;
    localStorage.setItem(BALANCE_KEY, String(roundedBalance));
    renderBalance();
    window.dispatchEvent(new CustomEvent('userbalancechange', {
      detail: { balance: roundedBalance, delta: 0, source },
    }));
  }

  function applyRemoteDiamonds(diamonds) {
    window.APP_STATE.diamonds = diamonds;
    renderBalance();
    window.dispatchEvent(new CustomEvent('userdiamondschange', {
      detail: { diamonds, source: 'firestore' },
    }));
  }

  function applyRemoteShopProfile(profile) {
    const referralsCount = Number(profile.referralsCount);
    window.APP_STATE.referralsCount = Number.isSafeInteger(referralsCount) && referralsCount >= 0
      ? referralsCount
      : 0;
    const knownSkins = window.CARDS?.CARD_SKIN_KEYS || [DEFAULT_CARD_SKIN];
    const savedSkins = Array.isArray(profile.ownedSkins)
      ? profile.ownedSkins.filter((skin) => knownSkins.includes(skin))
      : window.APP_STATE.ownedSkins;
    const ownedSkins = [...new Set([DEFAULT_CARD_SKIN, ...savedSkins])];
    const activeSkin = ownedSkins.includes(profile.activeSkin)
      ? profile.activeSkin
      : DEFAULT_CARD_SKIN;
    const parsedVipUntil = Number(profile.vipUntil);
    const vipUntil = Number.isSafeInteger(parsedVipUntil) && parsedVipUntil > 0
      ? parsedVipUntil
      : 0;
    window.APP_STATE.ownedSkins = ownedSkins;
    window.APP_STATE.activeSkin = activeSkin;
    window.APP_STATE.vipUntil = vipUntil;
    applyRemoteUpgrades(profile);
    window.dispatchEvent(new CustomEvent('usershopprofilechange', {
      detail: { ownedSkins, activeSkin, vipUntil },
    }));
    renderTelegramProfile();
  }

  function applyRemoteUpgrades(profile) {
    try {
      const upgrades = normalizeUpgrades(profile?.upgrades);
      const lastNetworkClaim = normalizeNetworkClaim(profile?.lastNetworkClaim);
      window.APP_STATE.upgrades = upgrades;
      window.APP_STATE.lastNetworkClaim = lastNetworkClaim;
      window.dispatchEvent(new CustomEvent('userupgradeschange', {
        detail: { upgrades: { ...upgrades }, lastNetworkClaim },
      }));
      renderAgentUpgrades();
      return true;
    } catch (error) {
      console.error('Unable to apply Agent Headquarters data from Firestore.', error);
      return false;
    }
  }

  window.applyRemoteUserStoreState = function applyRemoteUserStoreState(profile, source = 'firestore') {
    if (isValidCurrencyBalance(profile.balance)) applyRemoteBalance(profile.balance, source);
    if (isValidCurrencyBalance(profile.diamonds)) applyRemoteDiamonds(profile.diamonds);
    applyRemoteShopProfile(profile);
  };

  window.getCurrentUserDocumentRef = async function getCurrentUserDocumentRef() {
    if (!playerDocumentRef && playerDocumentReadyPromise) await playerDocumentReadyPromise;
    if (!playerDocumentRef) {
      throw new Error('Профіль Firestore ще не готовий. Переконайтеся, що гра відкрита через Telegram.');
    }
    return playerDocumentRef;
  };

  function bindDiamondsShop() {
    const modal = document.getElementById('diamonds-shop-modal');
    const status = modal?.querySelector('[data-diamonds-shop-status]');
    if (!modal || !status) return;

    function closeShop() {
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
    }

    document.querySelectorAll('[data-open-diamonds-shop]').forEach((button) => {
      button.addEventListener('click', () => {
        status.textContent = '';
        modal.classList.add('open');
        modal.setAttribute('aria-hidden', 'false');
        modal.querySelector('[data-close-diamonds-shop]')?.focus();
      });
    });
    document.querySelectorAll('[data-diamond-package]').forEach((button) => {
      button.addEventListener('click', () => {
        const container = button.closest('[data-diamonds-shop]');
        const packageStatus = container?.querySelector('[data-diamonds-shop-status]');
        if (!container || !packageStatus || button.disabled) return;
        void purchaseDiamonds(button.dataset.diamondPackage, packageStatus);
      });
    });
    modal.addEventListener('click', (event) => {
      if (event.target === modal || event.target.closest('[data-close-diamonds-shop]')) {
        closeShop();
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && modal.classList.contains('open')) closeShop();
    });
  }

  async function purchaseDiamonds(packageId, status) {
    const buttons = [...document.querySelectorAll('[data-diamond-package]')];
    const telegramUser = telegramWebApp?.initDataUnsafe?.user;
    const initData = telegramWebApp?.initData;
    if (!telegramUser?.id || !initData) {
      status.textContent = 'Відкрийте магазин у Telegram, щоб купити діаманти.';
      return;
    }
    if (typeof telegramWebApp.openInvoice !== 'function') {
      status.textContent = 'Оплата Telegram Stars не підтримується цією версією Telegram.';
      return;
    }

    buttons.forEach((button) => { button.disabled = true; });
    status.textContent = 'Створюємо захищений рахунок…';
    try {
      const response = await fetch(`${DIAMONDS_API_URL}/api/create-diamonds-invoice`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Init-Data': initData,
        },
        body: JSON.stringify({
          userId: String(telegramUser.id),
          packageId,
          initData,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Не вдалося створити рахунок.');
      }
      if (typeof result.invoiceUrl !== 'string' || !result.invoiceUrl.startsWith('https://')) {
        throw new Error('Сервер повернув некоректне посилання на оплату.');
      }

      status.textContent = 'Відкриваємо оплату Telegram Stars…';
      telegramWebApp.openInvoice(result.invoiceUrl, (invoiceStatus) => {
        if (invoiceStatus === 'paid') {
          status.textContent = 'Оплату прийнято. Баланс діамантів оновиться автоматично.';
          window.TWA?.toast('Оплату прийнято!');
        } else if (invoiceStatus === 'cancelled') {
          status.textContent = 'Оплату скасовано.';
        } else if (invoiceStatus === 'failed') {
          status.textContent = 'Оплата не пройшла. Спробуйте ще раз.';
        } else if (invoiceStatus === 'pending') {
          status.textContent = 'Платіж обробляється. Діаманти нарахуються після підтвердження.';
        }
      });
    } catch (error) {
      console.error('Unable to start a diamonds purchase.', error);
      status.textContent = error.message || 'Не вдалося розпочати оплату.';
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  window.updateUserBalance = function updateUserBalance(delta) {
    if (window.APP_STATE.isBanned) return false;
    const numericDelta = Number(delta);
    const roundedDelta = Math.round(numericDelta);
    if (!Number.isFinite(numericDelta) || !Number.isSafeInteger(roundedDelta)) {
      throw new TypeError('Balance change must round to a safe integer.');
    }

    const balance = Math.round(Number(window.APP_STATE?.balance) || 0);
    const nextBalance = Math.round(balance + roundedDelta);
    if (!isValidCurrencyBalance(nextBalance)) return false;

    localStorage.setItem(BALANCE_KEY, String(nextBalance));
    window.APP_STATE.balance = nextBalance;
    renderBalance();
    syncUserBalance(roundedDelta);
    window.dispatchEvent(new CustomEvent('userbalancechange', {
      detail: { balance: nextBalance, delta: roundedDelta },
    }));
    return true;
  };

  const ROOM_WAGER_PREFIX = 'tga_room_wager_';

  window.joinRoomWithStake = async function joinRoomWithStake(roomPath, roomCode, stake, transform) {
    if (window.APP_STATE.isBanned) {
      throw new Error('⛔ Ваш акаунт заблоковано адміністратором');
    }
    const profile = getCurrentPlayerProfile();
    if (!profile.telegramId) throw new Error('Відкрийте кімнату через Telegram, щоб зробити ставку.');
    if (!window.FirebaseRoomStore?.joinWithStake) {
      throw new Error('Сервіс ставок тимчасово недоступний.');
    }

    const key = `${ROOM_WAGER_PREFIX}${encodeURIComponent(roomCode)}`;
    const previousRecord = localStorage.getItem(key);
    localStorage.setItem(key, JSON.stringify({ stake }));
    try {
      const result = await window.FirebaseRoomStore.joinWithStake(
        roomPath,
        profile.telegramId,
        stake,
        transform,
      );
      if (!result.alreadyJoined) {
        applyRemoteBalance(result.balance, 'room-join');
      } else if (previousRecord) {
        localStorage.setItem(key, previousRecord);
      } else {
        localStorage.removeItem(key);
      }
      return result;
    } catch (error) {
      if (previousRecord) localStorage.setItem(key, previousRecord);
      else localStorage.removeItem(key);
      throw error;
    }
  };

  window.leaveRoomWithRefund = async function leaveRoomWithRefund(roomPath, roomCode, stake, transform) {
    const key = `${ROOM_WAGER_PREFIX}${encodeURIComponent(roomCode)}`;
    const record = JSON.parse(localStorage.getItem(key) || 'null');
    if (!record || record.stake !== stake) {
      return window.FirebaseRoomStore.ref(roomPath).transaction((room) => transform(room)?.room);
    }
    const profile = getCurrentPlayerProfile();
    if (!profile.telegramId) throw new Error('Не вдалося перевірити профіль для повернення ставки.');
    const result = await window.FirebaseRoomStore.leaveWithRefund(
      roomPath,
      profile.telegramId,
      stake,
      transform,
    );
    if (!result.alreadyJoined) {
      localStorage.removeItem(key);
      applyRemoteBalance(result.balance, 'room-leave-refund');
    }
    return result;
  };

  function useRoomWager(matchId, stake) {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(ROOM_WAGER_PREFIX)) continue;
      const roomCode = decodeURIComponent(key.slice(ROOM_WAGER_PREFIX.length));
      const record = JSON.parse(localStorage.getItem(key) || 'null');
      if (!record || record.stake !== stake || !matchId.includes(roomCode)) continue;
      localStorage.removeItem(key);
      localStorage.setItem(`tga_wager_${encodeURIComponent(matchId)}`, JSON.stringify({
        stake, charged: true, settled: false,
      }));
      return true;
    }
    return false;
  }

  window.beginUserWager = function beginUserWager(matchId, stake) {
    if (!matchId || !Number.isSafeInteger(stake) || stake < 0) {
      throw new TypeError('A match id and non-negative integer stake are required.');
    }
    if (window.APP_STATE.isBanned) return false;
    const key = `tga_wager_${encodeURIComponent(matchId)}`;
    const existing = JSON.parse(localStorage.getItem(key) || 'null');
    if (existing?.charged) return true;
    if (useRoomWager(matchId, stake)) return true;
    if (!window.updateUserBalance(-stake)) {
      return false;
    }
    localStorage.setItem(key, JSON.stringify({ stake, charged: true, settled: false }));
    return true;
  };

  window.settleUserWager = function settleUserWager(matchId, payout = 0, { online = false } = {}) {
    if (!matchId || !Number.isSafeInteger(payout) || payout < 0) {
      throw new TypeError('A match id and non-negative integer payout are required.');
    }
    const key = `tga_wager_${encodeURIComponent(matchId)}`;
    const record = JSON.parse(localStorage.getItem(key) || 'null');
    if (!record?.charged) return false;
    if (record.settled) return true;
    const luckLevel = online ? window.APP_STATE.upgrades.luck : 0;
    const cashback = payout === 0
      ? Math.round(Number(record.stake) * luckLevel * 0.025)
      : 0;
    const totalPayout = Math.round(payout + cashback);
    if (totalPayout > 0 && !window.updateUserBalance(totalPayout)) return false;
    record.settled = true;
    record.payout = payout;
    record.cashback = cashback;
    localStorage.setItem(key, JSON.stringify(record));
    if (cashback > 0) window.TWA?.toast?.(`🍀 Повернено кешбек ${formatCurrency(cashback)} 🪙`);
    return true;
  };

  document.addEventListener('DOMContentLoaded', () => {
    renderBalance();
    renderTelegramProfile();
    bindReferralProgram();
    bindInventory();
    renderAgentUpgrades();
    bindAgentUpgrades();
    bindDiamondsShop();
    playerDocumentReadyPromise = initializeLeaderboard().catch((error) => {
      console.error('Unable to initialize the Firestore leaderboard.', error);
      setLeaderboardMessage('Не вдалося підключити рейтинг.');
    });
  });
})();

document.addEventListener('DOMContentLoaded', () => {
  const catalog = document.getElementById('chat-games-catalog');
  if (!catalog) return;

  const commandPhrases = {
    coin: 'Зіграти в монетку',
    dice: 'Зіграти в кубика',
  };

  function updateCommandPreview(input) {
    const game = input.dataset.chatGameStake;
    const preview = catalog.querySelector(`[data-command-preview="${game}"]`);
    if (!preview || !commandPhrases[game]) return;

    const amount = Number(input.value);
    const valid = Number.isSafeInteger(amount) && amount >= 10 && amount <= 300;
    input.setCustomValidity(valid ? '' : 'Введи ціле число від 10 до 300.');
    input.setAttribute('aria-invalid', String(!valid));
    preview.textContent = valid
      ? `${commandPhrases[game]} ${amount}`
      : `${commandPhrases[game]} [10–300]`;
  }

  async function copyCommand(command) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(command);
        return;
      } catch (error) {
        console.warn('Clipboard API failed; trying the compatibility fallback.', error);
      }
    }

    const textarea = document.createElement('textarea');
    textarea.value = command;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    let copied;
    try {
      copied = document.execCommand('copy');
    } finally {
      textarea.remove();
    }
    if (!copied) throw new Error('Clipboard copy was not available.');
  }

  const rpGuide = document.getElementById('rp-commands');
  rpGuide?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-copy-rp-command]');
    if (!button) return;

    try {
      await copyCommand(button.dataset.copyRpCommand);
      if (window.TWA?.toast) window.TWA.toast('РП-команду скопійовано');
      else window.alert('РП-команду скопійовано');
    } catch (error) {
      console.error('Could not copy the RP command.', error);
      if (window.TWA?.toast) window.TWA.toast('Не вдалося скопіювати РП-команду');
      else window.alert('Не вдалося скопіювати РП-команду');
    }
  });

  catalog.querySelectorAll('[data-chat-game-stake]').forEach(updateCommandPreview);
  catalog.addEventListener('input', (event) => {
    const input = event.target.closest('[data-chat-game-stake]');
    if (input) updateCommandPreview(input);
  });
  catalog.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-copy-chat-command]');
    if (!button) return;

    const game = button.dataset.copyChatCommand;
    const input = catalog.querySelector(`[data-chat-game-stake="${game}"]`);
    if (!input || !commandPhrases[game]) return;
    updateCommandPreview(input);
    if (!input.checkValidity()) {
      input.reportValidity();
      return;
    }

    const command = `${commandPhrases[game]} ${Number(input.value)}`;
    try {
      await copyCommand(command);
      if (window.TWA?.toast) window.TWA.toast('Команду скопійовано');
      else window.alert('Команду скопійовано');
    } catch (error) {
      console.error('Could not copy the chat game command.', error);
      if (window.TWA?.toast) window.TWA.toast('Не вдалося скопіювати команду');
      else window.alert('Не вдалося скопіювати команду');
    }
  });
});

window.openBattleshipScreen = function openBattleshipScreen() {
  document.body.classList.remove('tictactoe-active');
  document.querySelectorAll('.view').forEach((view) => {
    view.classList.remove('active');
  });

  const view = document.getElementById('view-battleship');
  const screen = document.getElementById('screen-battleship');
  if (view) {
    view.classList.add('active');
    view.style.display = 'block';
  }
  if (screen) {
    screen.style.display = 'block';
  }

  document.body.classList.add('battleship-active');
  if (window.Battleship) {
    window.Battleship.init();
  } else {
    console.error('Battleship module is not loaded');
  }
};

window.openPublicRoom = async function openPublicRoom(game, roomCode) {
  if (game === 'durak') {
    window.showView?.('durak');
    await window.DurakRoom?.joinRoom(roomCode);
    return;
  }
  if (game === 'tictactoe') {
    window.showView?.('tictactoe');
    await window.TicTacToe?.joinRoom(roomCode);
    return;
  }
  if (game === 'battleship') {
    window.openBattleshipScreen();
    await window.Battleship?.joinRoom(roomCode);
    return;
  }
  throw new Error('Невідома гра для відкритого столу.');
};

function checkRoundCompletion() {
  const g = appState.game;
  const allDefended = g.tablePairs.length > 0 && g.tablePairs.every(pair => pair.defend);
  const allPassed = g.players.every((player, index) =>
    player.isOut || index === g.defenderIndex || Boolean(g.passedPlayers?.[index])
  );

  if (!allDefended || !allPassed) return false;
  endAttackRound(false);
  return true;
}

function handlePrimaryAction() {
  const g = appState.game;

  if (g.defenderIndex === 0 && !g.tablePairs.every(pair => pair.defend)) {
    alert('Не всі карти побиті!');
    return;
  }

  g.passedPlayers ||= {};
  g.passedPlayers[0] = true;
  updateGameTurnStatuses();
  renderGameTable();

  if (!checkRoundCompletion()) runBotAISequence();
}

function handleSecondaryAction() {
  const g = appState.game;
  if (g.defenderIndex === 0) endAttackRound(true);
}

function updateGameTurnStatuses() {
  const g = appState.game;
  g.players.forEach((player, index) => {
    if (player.isOut) {
      player.status = 'Вийшов ✅';
    } else if (index === g.defenderIndex) {
      player.status = 'Захищається 🛡️';
    } else if (g.passedPlayers?.[index]) {
      player.status = 'Пас 🛑';
    } else if (index === g.attackerIndex) {
      player.status = 'Атакує ⚔️';
    } else {
      player.status = 'Гравець 👤';
    }
  });
}

function runBotAISequence() {
  const g = appState.game;
  const openPair = g.tablePairs.find(pair => !pair.defend);
  const defender = g.players[g.defenderIndex];

  if (openPair) {
    if (!defender.isBot) return;

    const botIndex = defender.hand.findIndex(card => canBeat(openPair.attack, card, g.trumpSuit));
    if (botIndex === -1) {
      setTimeout(() => endAttackRound(true), 1200);
      return;
    }

    openPair.defend = defender.hand.splice(botIndex, 1)[0];
    renderGameTable();
    setTimeout(runBotAISequence, 1200);
    return;
  }

  if (g.tablePairs.length === 0) {
    const attacker = g.players[g.attackerIndex];
    if (!attacker.isBot || attacker.hand.length === 0) return;

    g.tablePairs.push({ attack: attacker.hand.pop(), defend: null });
    g.passedPlayers = {};
    updateGameTurnStatuses();
    renderGameTable();
    setTimeout(runBotAISequence, 1200);
    return;
  }

  const tableRanks = new Set();
  g.tablePairs.forEach(pair => {
    tableRanks.add(pair.attack.rank);
    if (pair.defend) tableRanks.add(pair.defend.rank);
  });

  const tosser = g.players.find((player, index) =>
    player.isBot &&
    !player.isOut &&
    index !== g.defenderIndex &&
    player.hand.some(card => tableRanks.has(card.rank)) &&
    g.tablePairs.length < 6
  );

  if (tosser) {
    const cardIndex = tosser.hand.findIndex(card => tableRanks.has(card.rank));
    g.tablePairs.push({ attack: tosser.hand.splice(cardIndex, 1)[0], defend: null });
    g.passedPlayers = {};
    updateGameTurnStatuses();
    renderGameTable();
    setTimeout(runBotAISequence, 1200);
    return;
  }

  const botToPass = g.players.findIndex((player, index) =>
    player.isBot &&
    !player.isOut &&
    index !== g.defenderIndex &&
    !g.passedPlayers?.[index]
  );

  if (botToPass !== -1) {
    g.passedPlayers ||= {};
    g.passedPlayers[botToPass] = true;
    updateGameTurnStatuses();
    renderGameTable();
    setTimeout(runBotAISequence, 1200);
    return;
  }

  checkRoundCompletion();
}
