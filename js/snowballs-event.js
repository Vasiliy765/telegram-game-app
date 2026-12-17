/* ==== Зимовий івент: Сніжки (автоматично активний до 05.01.2027 23:59) ==== */
const SNOWBALL_COOLDOWN_MS = 30 * 60 * 1000;
const WINTER_EVENT_END_MS = Date.parse('2027-01-05T23:59:59+02:00');

function isWinterEventActive() {
  return Date.now() <= WINTER_EVENT_END_MS;
}

function getSnowballBalanceLine(snapshot, formatCoins) {
  if (!isWinterEventActive()) return '';
  const count = Math.round(Number(snapshot?.get?.('snowballs')) || 0);
  return '\n❄️ Сніжки: <b>' + formatCoins(count) + '</b>';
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
    phrase + '\nОтримано: <b>+' + reward + ' ❄️</b> (баланс: <b>' + result.total + ' ❄️</b>)',
    { parse_mode: 'HTML' },
  );
  return true;
}

module.exports = {
  isWinterEventActive,
  getSnowballBalanceLine,
  handleSnowballRp,
};
