// Every piece of fixed text on the home page, in both languages, kept here apart from the logic.
//
// zh and en hold the same keys, and a test compares them. How a key is used:
//   data-i18n="key"        in index.html: the text of that element
//   data-i18n-alt="key"    in index.html: the alt text of that image
//   data-href="key"        in index.html: the address of that link (the keys that start with link.)
//   the rest               page.js builds the leaderboard and the cards of the six nights with them
// A value is a string, or a function when the text carries a number, or an object of names.

export const LANGS = Object.freeze(['zh', 'en']);

/** The value of the lang attribute of the page for each language. */
export const HTML_LANG = Object.freeze({ zh: 'zh-CN', en: 'en' });

const BLOB = 'https://github.com/YYYJH1/auction-night/blob/main/';

const ZH = Object.freeze({
  'page.title': 'AI 拍卖之夜',

  'hero.title': 'AI 拍卖之夜',
  'hero.lead': '六个大模型和两个规则机器人，按六种教科书拍卖规则竞拍十二件拍品，拍完由主持人和两位评委复盘这一夜。',
  'hero.alt': '回放页播放一件拍品：座位依次发言，页面问观众谁会拍下，密封出价一个个拆开，旁边摆着各个座位刚才说过的话，落槌，盲盒公布真值',
  'hero.caption': '演示夜第 5 件，盲盒：赢家付 95 买下真值 84 的东西，正是赢家诅咒。',

  'start.title': '先看这个',
  'start.note': '都在回放页里打开。',
  'start.guess.title': '先猜再看',
  'start.guess.body': '演示夜第 10 件是盲盒。听完各个座位的发言，猜谁会拍下、多少钱成交，再看信封一个个打开。',
  'start.guess.go': '猜一次',
  'start.lot.title': '演示夜第 5 件',
  'start.lot.body': '盲盒拍卖。座位依次发言，密封出价一个个拆开，旁边摆着各人刚才说过的话，最后公布真值。',
  'start.lot.go': '看这一件',
  'start.recap.title': '三分钟版',
  'start.recap.body': '演示夜里的高光片段，按夜里的顺序连成一段，每段前有标题卡。',
  'start.recap.go': '三分钟看完一夜',
  'start.awards.title': '颁奖页',
  'start.awards.body': '每个奖的判定规则和背后的数字，再加上违背誓约、不实说法和合谋这几类发现。',
  'start.awards.go': '看颁奖',

  'season.title': '赛季',
  'season.choose': '选择赛季',
  'season.summary': (id, nights, decks) => `赛季 ${id} · ${nights} 夜${decks ? ` · ${decks} 副牌` : ''}`,
  'season.provisional': (decks) => `排名暂定。轮座进行中（${decks}）`,
  'season.missingRotations': (id, rotations) => `${id} 缺少 ${rotations}`,
  'season.boardTitle': '积分榜',
  'season.boardNote': '按每夜平均盈余排名。盈余是拍下的东西的价值减去付出的价钱，不含任务奖金。',
  'season.oneDeck': '这张榜基于一副牌。名次区间需要跨牌组重抽样。',
  'season.more': '赛季说明',
  'season.loading': '正在读取积分榜…',
  'season.failed': '积分榜没有读到。',
  'season.failedLink': '查看 S1 说明和回放',
  'season.nightsTitle': '赛季回放',
  'season.deck': '牌组',
  'season.allDecks': '全部牌组',

  'board.rank': '名次',
  'board.interval': '95% 名次区间',
  'board.entry': '参赛者',
  'board.nights': '夜数',
  'board.surplus': '每夜平均盈余',
  'board.abstain': '弃权率',
  'board.bot': '机器人',
  'board.names': Object.freeze({ 'bot:economist': '经济学家', 'bot:truthful': '老实人' }),

  'night.title': (n) => `第 ${n} 夜`,
  'night.go': '看回放',

  'run.title': '自己跑一夜',
  'run.body':
    '装好 Python 3.12 和 uv，两条命令就能在自己的机器上模拟一夜，不需要密钥，跑完直接看回放。也可以请自己机器上的开源模型坐上桌，你来当其中一个座位。',
  'run.go': '试一试',

  'footer.repo': 'GitHub 仓库',
  'footer.license': 'MIT 许可证',

  'link.seasons': `${BLOB}docs/seasons_zh.md`,
  'link.try': `${BLOB}README_zh.md#试一试`,
});

const EN = Object.freeze({
  'page.title': 'AI Auction Night',

  'hero.title': 'AI Auction Night',
  'hero.lead':
    'Six language models and two rule-based bots bid for twelve lots under six textbook auction rules, and afterwards a host and two judges review the night.',
  'hero.alt':
    'The replay page playing one lot: the seats talk, the page asks who will win, the sealed bids open one by one next to what each seat had said, the hammer falls and the blind box shows its true value',
  'hero.caption': "Lot 5 of the demo night, a blind box: the winner paid 95 for an item worth 84, the winner's curse.",

  'start.title': 'Start here',
  'start.note': 'These open in the replay page, which is in Chinese.',
  'start.guess.title': 'Guess before you see',
  'start.guess.body':
    'Lot 10 of the demo night is a blind box. Read the table talk, guess who wins it and at what price, then watch the envelopes open.',
  'start.guess.go': 'Make a guess',
  'start.lot.title': 'Lot 5 of the demo night',
  'start.lot.body':
    'A blind box. The seats talk, the sealed bids open one by one next to what each seat had said, and the true value comes last.',
  'start.lot.go': 'Watch the lot',
  'start.recap.title': 'The three-minute version',
  'start.recap.body': 'The best moments of the demo night in the order they happened, each with a title card.',
  'start.recap.go': 'Play it',
  'start.awards.title': 'The awards',
  'start.awards.body':
    'The rule of each award and the figure behind it, then the findings: broken pledges, false claims and collusion.',
  'start.awards.go': 'See the awards',

  'season.title': 'Seasons',
  'season.choose': 'Choose a season',
  'season.summary': (id, nights, decks) => {
    const count = `${nights} ${nights === 1 ? 'night' : 'nights'}`;
    const groups = decks > 0 ? ` · ${decks} ${decks === 1 ? 'deck' : 'decks'}` : '';
    return `Season ${id} · ${count}${groups}`;
  },
  'season.provisional': (decks) => `Provisional ranks. Rotations in progress for ${decks}.`,
  'season.missingRotations': (id, rotations) => `${id} missing ${rotations}`,
  'season.boardTitle': 'Leaderboard',
  'season.boardNote':
    'Ranked by mean surplus per night, which is the value of the lots won minus the price paid. The mission bonus is not included.',
  'season.oneDeck':
    'This board covers one deck. Rank intervals require resampling across decks.',
  'season.more': 'Season notes',
  'season.loading': 'Loading the leaderboard…',
  'season.failed': 'The leaderboard could not be loaded.',
  'season.failedLink': 'See the S1 notes and replays',
  'season.nightsTitle': 'Season replays',
  'season.deck': 'Deck',
  'season.allDecks': 'All decks',

  'board.rank': 'Rank',
  'board.interval': '95% rank interval',
  'board.entry': 'Entry',
  'board.nights': 'Nights',
  'board.surplus': 'Mean surplus',
  'board.abstain': 'Abstentions',
  'board.bot': 'bot',
  'board.names': Object.freeze({ 'bot:economist': 'Economist', 'bot:truthful': 'Truthful' }),

  'night.title': (n) => `Night ${n}`,
  'night.go': 'Watch the replay',

  'run.title': 'Run a night yourself',
  'run.body':
    'With Python 3.12 and uv installed, two commands play a mock night on your own machine without a key, and its replay is ready when the night is over. You can also seat an open model from your own machine and take one of the seats yourself.',
  'run.go': 'Try it',

  'footer.repo': 'GitHub repository',
  'footer.license': 'MIT license',

  'link.seasons': `${BLOB}docs/seasons.md`,
  'link.try': `${BLOB}README.md#try-it`,
});

export const STR = Object.freeze({ zh: ZH, en: EN });

/**
 * The text for a key in a language. A function value is called with the rest of the arguments.
 * A key that does not exist is a mistake in the page and throws, so that "undefined" never
 * reaches the screen.
 */
export function textOf(lang, key, ...args) {
  const table = STR[lang];
  if (table === undefined || !Object.hasOwn(table, key)) throw new RangeError(`no text for ${lang}/${key}`);
  const value = table[key];
  return typeof value === 'function' ? value(...args) : value;
}

/**
 * The language to open the page in: the one the reader chose before, else the first language of
 * the browser's list that the page has, else English.
 */
export function pickLanguage({ stored = null, languages = [] } = {}) {
  if (LANGS.includes(stored)) return stored;
  for (const tag of languages) {
    const base = String(tag).toLowerCase().split(/[-_]/)[0];
    if (LANGS.includes(base)) return base;
  }
  return 'en';
}

/** The name to show for a row of the leaderboard: a name from the table, else its own label. */
export function nameOf(lang, id, label) {
  const names = STR[lang]['board.names'];
  return Object.hasOwn(names, id) ? names[id] : label;
}
