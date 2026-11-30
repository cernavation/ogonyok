/**
 * УМНЫЙ RU → EN ПЕРЕВОДЧИК И КАТЕГОРИИ ДЛЯ МЕMОВ И GIF.
 *
 * Чистый модуль без DOM-зависимостей:
 *  - Словарь `RU_TO_EN_GIF_MAP` (75+ тем, эмоций, спорта и мемов)
 *  - Морфологическое сопоставление русских корней и точных фраз
 *  - Авто-транслитерация неизвестных кириллических имён/запросов
 *  - Категории-чипы для пикера GIF (в Чатах, Сторис, Комментариях)
 */

export type GifCategoryChip = {
  id: string
  label: string
  query: string
}

export const GIF_CATEGORIES: readonly GifCategoryChip[] = [
  { id: 'trending', label: '🔥 Тренды', query: '' },
  { id: 'sport', label: '💪 Спорт и зал', query: 'gym workout motivation' },
  { id: 'wins', label: '🚀 Победы', query: 'victory celebration fire' },
  { id: 'memes', label: '😂 Мемы', query: 'funny reaction meme' },
  { id: 'focus', label: '⚡ Фокус', query: 'focus coding grind' },
  { id: 'support', label: '🙌 Поддержка', query: 'applause respect hug' },
]

/**
 * Словарь соответствий RU → EN для популярных GIF-запросов (75+ записей).
 * Ключи хранятся в нижнем регистре с `ё -> е`.
 */
export const RU_TO_EN_GIF_MAP: Record<string, string> = {
  // Спорт и мотивация
  'спортивный зал': 'gym workout lifting',
  'зал': 'gym workout lifting',
  'качалка': 'gym workout lifting',
  'тренажерный зал': 'gym workout lifting',
  'бег': 'running sprint marathon',
  'пробежка': 'running sprint marathon',
  'марафон': 'running sprint marathon',
  'тренировка': 'workout training',
  'фитнес': 'fitness workout',
  'спорт': 'sports fitness workout',
  'жим': 'bench press gym',
  'штанга': 'bench press gym',
  'гантели': 'dumbbell gym workout',
  'отжимания': 'pushups workout',
  'подтягивания': 'pull ups workout',
  'турник': 'pull ups calisthenics',
  'волейбол': 'volleyball',
  'теннис': 'tennis',
  'падел': 'padel tennis',
  'футбол': 'soccer football goal',
  'баскетбол': 'basketball dunk',
  'плавание': 'swimming pool',
  'бокс': 'boxing training',
  'шахматы': 'chess',
  'кардио': 'cardio running workout',
  'дэвид гоггинс': 'david goggins',
  'гоггинс': 'david goggins',
  'рокки': 'rocky balboa',
  'мотивация': 'motivation grind',
  'дисциплина': 'discipline workout',

  // Мемы и персонажи
  'илон маск': 'elon musk',
  'маск': 'elon musk',
  'леонардо ди каприо': 'leonardo dicaprio',
  'ди каприо': 'leonardo dicaprio',
  'дикаприо': 'leonardo dicaprio',
  'райан гослинг': 'ryan gosling',
  'гослинг': 'ryan gosling',
  'гигачад': 'gigachad',
  'сигма': 'sigma patrick bateman',
  'джокер': 'joker',
  'том харди': 'tom hardy',
  'криштиану роналду': 'cristiano ronaldo',
  'криштиану': 'cristiano ronaldo',
  'роналду': 'cristiano ronaldo',
  'лионель месси': 'lionel messi',
  'месси': 'lionel messi',
  'шрек': 'shrek',
  'губка боб': 'spongebob',
  'спанч боб': 'spongebob',
  'кот': 'funny cat',
  'котик': 'funny cat',
  'кошка': 'funny cat',
  'собака': 'funny dog',
  'пес': 'funny dog',
  'пепе': 'pepe frog',
  'майкл джордан': 'michael jordan',
  'арнольд': 'arnold schwarzenegger',
  'киану ривз': 'keanu reeves',
  'человек паук': 'spiderman meme',
  'бэтмен': 'batman',
  'гомер симпсон': 'homer simpson',

  // Эмоции и реакции
  'огонь': 'fire lit',
  'пламя': 'fire lit',
  'победа': 'victory success celebration',
  'успех': 'victory success celebration',
  'триумф': 'victory celebration',
  'уважение': 'respect salute',
  'респект': 'respect salute',
  'красава': 'nice job thumbs up',
  'красавчик': 'nice job thumbs up',
  'молодец': 'good job applause',
  'смех': 'laughing hilarious',
  'ржу': 'laughing hilarious',
  'хаха': 'laughing hilarious',
  'лол': 'lol laughing',
  'шок': 'mind blown shocked',
  'офигеть': 'mind blown shocked',
  'вау': 'wow amazed',
  'грусть': 'sad',
  'грустно': 'sad crying',
  'устал': 'tired exhausted',
  'спать': 'tired exhausted',
  'кофе': 'coffee morning',
  'утро': 'good morning coffee',
  'работа': 'coding typing fast',
  'код': 'coding typing fast',
  'программирование': 'coding programmer',
  'учеба': 'studying exam',
  'экзамен': 'studying exam',
  'книга': 'reading book',
  'привет': 'hello wave',
  'пока': 'goodbye wave',
  'спасибо': 'thank you',
  'обнимаю': 'hug',
  'сердце': 'heart love',
  'любовь': 'love heart',
  'аплодисменты': 'applause clapping',
  'думаю': 'thinking',
  'деньги': 'money business rich',
  'бизнес': 'money business rich',
  'стартап': 'startup launch rocket',
  'ракета': 'rocket launch',
  'танец': 'happy dance',
  'танцы': 'happy dance',
  'праздник': 'party celebration',
  'пятница': 'friday party dance',
  'фокус': 'focus locked in',
  'медитация': 'meditation zen',
}

/** Дополнительные стемминг-правила для русских словоформ (пробежал, отжался, устала и т.п.) */
const RU_STEM_TO_EN: Array<[RegExp, string]> = [
  [/спортивн[а-я]*\s+зал/i, 'gym workout lifting'],
  [/(?:^|[^а-я])качал[а-я]*/i, 'gym workout lifting'],
  [/(?:^|[^а-я])пробеж[а-я]*|(?:^|[^а-я])бег[а-я]*|(?:^|[^а-я])бежал[а-я]*/i, 'running sprint marathon'],
  [/(?:^|[^а-я])трениров[а-я]*|(?:^|[^а-я])тренир[а-я]*/i, 'workout training'],
  [/(?:^|[^а-я])отжиман[а-я]*/i, 'pushups workout'],
  [/(?:^|[^а-я])подтягиван[а-я]*/i, 'pull ups workout'],
  [/(?:^|[^а-я])побед[а-я]*|(?:^|[^а-я])выигр[а-я]*/i, 'victory success celebration'],
  [/(?:^|[^а-я])успех[а-я]*/i, 'victory success celebration'],
  [/(?:^|[^а-я])огон[а-я]*|(?:^|[^а-я])огн[а-я]*/i, 'fire lit'],
  [/(?:^|[^а-я])смех[а-я]*|(?:^|[^а-я])смешн[а-я]*|(?:^|[^а-я])ржу/i, 'laughing hilarious'],
  [/(?:^|[^а-я])танц[а-я]*|(?:^|[^а-я])танцев[а-я]*/i, 'happy dance'],
  [/(?:^|[^а-я])устал[а-я]*/i, 'tired exhausted'],
  [/(?:^|[^а-я])благодар[а-я]*|(?:^|[^а-я])спасиб/i, 'thank you'],
  [/(?:^|[^а-я])обним[а-я]*|(?:^|[^а-я])объяти[а-я]*/i, 'hug'],
  [/(?:^|[^а-я])аплодисмент[а-я]*|(?:^|[^а-я])хлопа[а-я]*/i, 'applause clapping'],
  [/(?:^|[^а-я])дума[а-я]*/i, 'thinking'],
  [/(?:^|[^а-я])котик[а-я]*|(?:^|[^а-я])кош[а-я]*/i, 'funny cat'],
  [/(?:^|[^а-я])собак[а-я]*|(?:^|[^а-я])щен[а-я]*/i, 'funny dog'],
  [/(?:^|[^а-я])экзамен[а-я]*|(?:^|[^а-я])уч[её]б[а-я]*/i, 'studying exam'],
  [/(?:^|[^а-я])бизнес[а-я]*|(?:^|[^а-я])денег|(?:^|[^а-я])деньг[а-я]*/i, 'money business rich'],
]

const TRANSLIT_TABLE: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
}

export function transliterateRuToEn(input: string): string {
  const normalized = (input || '').toLowerCase().trim()
  let out = ''
  for (const ch of normalized) {
    if (ch in TRANSLIT_TABLE) {
      out += TRANSLIT_TABLE[ch]
    } else if (/[a-z0-9\s-]/.test(ch)) {
      out += ch
    } else {
      out += ' '
    }
  }
  return out.replace(/\s+/g, ' ').trim()
}

export type EnhancedGifQuery = {
  originalQuery: string
  primaryQuery: string
  secondaryQueries: string[]
  isCyrillic: boolean
  wasTranslated: boolean
}

const SORTED_DICT_KEYS = Object.keys(RU_TO_EN_GIF_MAP).sort((a, b) => b.length - a.length)

/**
 * Умное преобразование запроса пользователя для GIF API:
 *  1) Точное или фразовое совпадение в `RU_TO_EN_GIF_MAP`
 *  2) Стемминг русских слов
 *  3) Пословный перевод + авто-транслитерация для неизвестных кириллических имён/мемов
 */
export function enhanceGifSearchQuery(rawQuery: string): EnhancedGifQuery {
  const originalQuery = (rawQuery || '').trim()
  if (!originalQuery) {
    return {
      originalQuery: '',
      primaryQuery: '',
      secondaryQueries: [],
      isCyrillic: false,
      wasTranslated: false,
    }
  }

  const normalized = originalQuery
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim()

  const isCyrillic = /[а-яё]/i.test(originalQuery)
  if (!isCyrillic) {
    const words = normalized.split(/\s+/).filter((w) => w.length >= 3)
    const secondary = words.length > 1 ? words.slice(0, 2) : []
    return {
      originalQuery,
      primaryQuery: originalQuery,
      secondaryQueries: secondary,
      isCyrillic: false,
      wasTranslated: false,
    }
  }

  // 1. Точное совпадение в словаре (самые длинные фразы первыми)
  if (RU_TO_EN_GIF_MAP[normalized]) {
    const primaryQuery = RU_TO_EN_GIF_MAP[normalized]
    const tokens = primaryQuery.split(/\s+/).filter((t) => t.length >= 3)
    return {
      originalQuery,
      primaryQuery,
      secondaryQueries: Array.from(new Set([...tokens.slice(0, 2), originalQuery])),
      isCyrillic: true,
      wasTranslated: true,
    }
  }

  // 2. Поиск фразы внутри запроса (напр. "мотивация спортивный зал утром")
  for (const key of SORTED_DICT_KEYS) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`(?:^|[^а-яa-z0-9])${escaped}(?:$|[^а-яa-z0-9])`, 'i')
    if (re.test(normalized)) {
      const mapped = RU_TO_EN_GIF_MAP[key]
      const tokens = mapped.split(/\s+/).filter((t) => t.length >= 3)
      return {
        originalQuery,
        primaryQuery: mapped,
        secondaryQueries: Array.from(new Set([...tokens.slice(0, 2), originalQuery])),
        isCyrillic: true,
        wasTranslated: true,
      }
    }
  }

  // 3. Проверка стемминг-правил для русских окончаний
  for (const [re, mapped] of RU_STEM_TO_EN) {
    if (re.test(normalized)) {
      const tokens = mapped.split(/\s+/).filter((t) => t.length >= 3)
      return {
        originalQuery,
        primaryQuery: mapped,
        secondaryQueries: Array.from(new Set([...tokens.slice(0, 2), originalQuery])),
        isCyrillic: true,
        wasTranslated: true,
      }
    }
  }

  // 4. Пословный перевод + авто-транслитерация неизвестных кириллических запросов
  const words = normalized.split(/\s+/).filter(Boolean)
  const translatedTokens: string[] = []
  let hadDictHit = false
  for (const w of words) {
    if (RU_TO_EN_GIF_MAP[w]) {
      translatedTokens.push(RU_TO_EN_GIF_MAP[w])
      hadDictHit = true
    } else {
      const tr = transliterateRuToEn(w)
      if (tr) translatedTokens.push(tr)
    }
  }

  const transliteratedFull = transliterateRuToEn(normalized)
  const primaryQuery = (hadDictHit ? translatedTokens.join(' ') : transliteratedFull) || originalQuery
  const secondaryQueries = Array.from(
    new Set([transliteratedFull, originalQuery, ...primaryQuery.split(/\s+/).filter((w) => w.length >= 3)])
  ).filter((q) => q && q !== primaryQuery)

  return {
    originalQuery,
    primaryQuery,
    secondaryQueries: secondaryQueries.slice(0, 3),
    isCyrillic: true,
    wasTranslated: primaryQuery.toLowerCase() !== originalQuery.toLowerCase(),
  }
}
