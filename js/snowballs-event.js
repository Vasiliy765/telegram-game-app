/* ==== Зимовий івент: Сніжки та Новорічні скіни РП-дій (до 05.01.2027 23:59) ==== */
const SNOWBALL_COOLDOWN_MS = 30 * 60 * 1000;
const WINTER_EVENT_END_MS = Date.parse('2027-01-05T23:59:59+02:00');
const RAW_SKINS_URL = 'https://' + 'raw.githubusercontent.com' + '/Vasiliy765/telegram-game-app/main/skins/rp';

const RP_SKIN_CONFIG = {
  rp_hit_ny: {
    image: RAW_SKINS_URL + '/rp_hit_ny.png',
    caption: (from, to) => '🥊❄️ Агент <b>' + from + '</b> по-новорічному вліпив(ла) снігового хука <b>' + to + '</b>!',
  },
  rp_thanks_ny: {
    image: RAW_SKINS_URL + '/rp_thanks_ny.png',
    caption: (from, to) => '❤️❄️ Агент <b>' + from + '</b> щиро подякував(ла) по-новорічному <b>' + to + '</b>!',
  },
  rp_rob_ny: {
    image: RAW_SKINS_URL + '/rp_rob_ny.png',
    caption: (from, to, extra = '') => '💰❄️ <b>' + from + '</b> під шумок поцупив(ла) мішок подарунків у <b>' + to + '</b>!' + extra,
  },
  rp_splash_ny: {
    image: RAW_SKINS_URL + '/rp_splash_ny.png',
    caption: (from, to) => '🪣❄️ <b>' + from + '</b> освіжив(ла) крижаною водою з відра <b>' + to + '</b>!',
  },
  rp_kiss_ny: {
    image: RAW_SKINS_URL + '/rp_kiss_ny.png',
    caption: (from, to) => '😘❄️ <b>' + from + '</b> послав(ла) гарячий новорічний поцілунок <b>' + to + '</b>!',
  },
  rp_hug_ny: {
    image: RAW_SKINS_URL + '/rp_hug_ny.png',
    caption: (from, to) => '🤗❄️ <b>' + from + '</b> тепло по-святковому обійняв(ла) <b>' + to + '</b>!',
  },
  rp_hit_street: {
    image: RAW_SKINS_URL + '/hit.png.jpg',
    caption: (from, to) => '🥊🔥 <b>' + from + '</b> смачно вліпив(ла) супер-ляпаса <b>' + to + '</b>!',
  },
  rp_thanks_street: {
    image: RAW_SKINS_URL + '/thanks.png.jpg',
    caption: (from, to) => '💐✨ <b>' + from + '</b> від щирого серця подякував(ла) <b>' + to + '</b>!',
  },
  rp_hug_street: {
    image: RAW_SKINS_URL + '/hug.png.jpg',
    caption: (from, to) => '🤗💖 <b>' + from + '</b> міцно-міцно обійняв(ла) <b>' + to + '</b>!',
  },
  rp_kiss_street: {
    image: RAW_SKINS_URL + '/kiss.png.jpg',
    caption: (from, to) => '😘💋 <b>' + from + '</b> послав(ла) палкий поцілунок <b>' + to + '</b>!',
  },
  rp_tie_street: {
    image: RAW_SKINS_URL + '/tie.png.jpg',
    caption: (from, to) => '🎀🪢 <b>' + from + '</b> надійно зв’язав(ла) святковою стрічкою <b>' + to + '</b>!',
  },
};

const RP_COMMAND_TO_ACTION = {
  'вдарити': 'вдарити',
  'врізати': 'вдарити',
  'дякую': 'дякую',
  'подякувати': 'дякую',
  'спасибі': 'дякую',
  'пограбувати': 'пограбувати',
  'облити': 'облити',
  'облити водою': 'облити',
  'поцілувати': 'поцілувати',
  'обійняти': 'обійняти',
  "зв'язати": "зв'язати",
  'зв’язати': "зв'язати",
};

function isWinterEventActive() {
  return Date.now() <= WINTER_EVENT_END_MS;
}

function getSnowballBalanceLine(snapshot, formatCoins) {
  if (!isWinterEventActive()) return '';
  const count = Math.round(Number(snapshot?.get?.('snowballs')) || 0);
  return '
❄️ Сніжки: <b>' + formatCoins(count) + '</b>';
}

async function getActiveRpSkinForCommand(users, userId, commandText) {
  const actionKey = RP_COMMAND_TO_ACTION[commandText];
  if (!actionKey) return null;
  try {
    const snap = await users.doc(String(userId)).get();
    if (!snap.exists) return null;
    const activeRpSkins = snap.get('activeRpSkins');
    if (!activeRpSkins || typeof activeRpSkins !== 'object') return null;
    const skinId = activeRpSkins[actionKey];
    return skinId && RP_SKIN_CONFIG[skinId] ? RP_SKIN_CONFIG[skinId] : null;
  } catch (e) {
    console.error('Failed to read activeRpSkins:', e);
    return null;
  }
}

async function handleSnowballRp({
  message,
  text,
  db,
  users,
  ensureUser,
  telegramId,
  displayName,
  escapeHtml,
  isGroupRpEnabled,
  sendMessage,
}) {
  if (!isWinterEventActive()) return false;
  if (!/^(?:кинути\s+сніжку|сніжка|сніжкою)$/u.test(text)) return false;

  let rpEnabled = true;
  try {
    rpEnabled = await isGroupRpEnabled(message.chat.id);
  } catch (error) {
    console.error('Could not read group RP settings for snowball.', error);
    await sendMessage(message.chat.id, 'Не вдалося перевірити налаштування РП-дій.');
    return true;
  }
  if (!rpEnabled) return true;

  const target = message.reply_to_message.from;
  const senderName = escapeHtml(displayName(message.from));
  const targetName = escapeHtml(displayName(target));
  const now = Date.now();
  const reward = 1 + Math.floor(Math.random() * 3);

  let result;
  try {
    await ensureUser(message.from);
    const senderRef = users.doc(telegramId(message.from));
    result = await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(senderRef);
      const lastAt = Number(snap.get('lastSnowballAt') || 0);
      if (now - lastAt < SNOWBALL_COOLDOWN_MS) {
        return { status: 'cooldown', remaining: SNOWBALL_COOLDOWN_MS - (now - lastAt) };
      }
      const current = Math.round(Number(snap.get('snowballs')) || 0);
      const next = current + reward;
      transaction.update(senderRef, {
        snowballs: next,
        lastSnowballAt: now,
        name: displayName(message.from),
        username: message.from.username || '',
      });
      return { status: 'thrown', total: next };
    });
  } catch (error) {
    console.error('Failed to process snowball RP action.', error);
    await sendMessage(message.chat.id, 'Не вдалося кинути сніжку. Спробуй пізніше.');
    return true;
  }

  if (result.status === 'cooldown') {
    const minutes = Math.ceil(result.remaining / 60000);
    await sendMessage(
      message.chat.id,
      '❄️ <b>' + senderName + '</b>, нова сніжка ще ліпиться! Спробуй через <b>' + minutes + ' хв</b>.',
      { parse_mode: 'HTML' },
    );
    return true;
  }

  const phrases = [
    '❄️⛄ <b>' + senderName + '</b> вліпив(ла) сніжкою прямо в обличчя <b>' + targetName + '</b>!',
    '❄️🎯 <b>' + senderName + '</b> прицільно закидав(ла) сніжками <b>' + targetName + '</b>!',
    '❄️🌨 <b>' + senderName + '</b> влаштував(ла) сніговий обстріл для <b>' + targetName + '</b>!',
  ];
  const phrase = phrases[Math.floor(Math.random() * phrases.length)];
  await sendMessage(
    message.chat.id,
    phrase + '
Отримано: <b>+' + reward + ' ❄️</b> (баланс: <b>' + result.total + ' ❄️</b>)',
    { parse_mode: 'HTML' },
  );
  return true;
}

module.exports = {
  isWinterEventActive,
  getSnowballBalanceLine,
  getActiveRpSkinForCommand,
  handleSnowballRp,
};
