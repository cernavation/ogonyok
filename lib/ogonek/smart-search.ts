/**
 * СЕМАНТИЧЕСКИЙ ДВИЖОК УМНОГО ПОИСКА 2.0 (WINLOG EXPLORE).
 *
 * Чистый модуль без DOM-зависимостей — используется на сервере
 * (/api/explore/search), на клиенте и в unit-тестах.
 */

export type SmartTopicId =
  | 'sport'
  | 'business'
  | 'education'
  | 'health'
  | 'coding'
  | 'family'
  | 'creativity'

type TermMatcher =
  | { kind: 'substring'; value: string }
  | { kind: 'prefix'; value: string }
  | { kind: 'exact'; value: string }
  | { kind: 'phrase'; value: string }

export type SmartTopic = {
  id: SmartTopicId
  tag: string
  label: string
  emoji: string
  description: string
  aliases: string[]
  roots: string[]
  matchers: TermMatcher[]
}

const sub = (value: string): TermMatcher => ({ kind: 'substring', value })
const pfx = (value: string): TermMatcher => ({ kind: 'prefix', value })
const exact = (value: string): TermMatcher => ({ kind: 'exact', value })
const phrase = (value: string): TermMatcher => ({ kind: 'phrase', value })

export const SMART_TOPICS: readonly SmartTopic[] = [
  {
    id: 'sport',
    tag: '#Спорт',
    label: 'Спорт',
    emoji: '💪',
    description: 'Пробежки, зал, железо, игры и выносливость',
    aliases: ['спорт', 'sport', 'фитнес', 'fitness', 'workout', 'тренировки'],
    roots: [
      'спорт',
      'бег',
      'бегал',
      'пробеж',
      'км',
      'километр',
      'метр',
      'марафон',
      'босиком',
      'зал',
      'качал',
      'жим',
      'штанга',
      'гантел',
      'вес',
      'подход',
      'трениров',
      'отжиман',
      'турник',
      'подтягиван',
      'волейбол',
      'теннис',
      'падел',
      'плаван',
      'бассейн',
      'велосипед',
      'футбол',
      'шахмат',
      'кардио',
      'workout',
      'gym',
      'run',
    ],
    matchers: [
      pfx('спорт'),
      pfx('бег'),
      pfx('пробеж'),
      pfx('побег'),
      exact('км'),
      sub('километр'),
      pfx('метр'),
      sub('марафон'),
      sub('босиком'),
      pfx('зал'),
      sub('качал'),
      pfx('жим'),
      pfx('пожал'),
      sub('штанг'),
      sub('гантел'),
      exact('вес'),
      exact('веса'),
      exact('весом'),
      exact('весу'),
      exact('весы'),
      pfx('взвес'),
      pfx('подход'),
      sub('трениров'),
      pfx('тренир'),
      sub('отжиман'),
      pfx('отжал'),
      sub('турник'),
      sub('подтягиван'),
      pfx('подтян'),
      sub('волейбол'),
      sub('теннис'),
      sub('падел'),
      sub('плаван'),
      sub('бассейн'),
      sub('велосипед'),
      sub('футбол'),
      sub('шахмат'),
      sub('кардио'),
      sub('workout'),
      exact('gym'),
      exact('run'),
      pfx('running'),
    ],
  },
  {
    id: 'business',
    tag: '#Бизнес',
    label: 'Бизнес',
    emoji: '🚀',
    description: 'Проекты, клиенты, выручка, запуски и сделки',
    aliases: ['бизнес', 'business', 'стартап', 'работа', 'деньги', 'продажи'],
    roots: [
      'бизнес',
      'проект',
      'стартап',
      'клиент',
      'продаж',
      'заказ',
      'деньг',
      'доход',
      'прибыл',
      'выручк',
      'заработ',
      'маркетинг',
      'реклам',
      'сайт',
      'запуск',
      'релиз',
      'переговор',
      'сделк',
      'предпринимат',
      'инвест',
    ],
    matchers: [
      sub('бизнес'),
      pfx('проект'),
      sub('стартап'),
      sub('клиент'),
      sub('продаж'),
      pfx('продал'),
      pfx('заказ'),
      sub('деньг'),
      exact('денег'),
      pfx('доход'),
      pfx('прибыл'),
      sub('выручк'),
      sub('заработ'),
      sub('маркетинг'),
      sub('реклам'),
      pfx('сайт'),
      pfx('запуск'),
      pfx('релиз'),
      sub('переговор'),
      sub('сделк'),
      sub('предпринимат'),
      sub('инвест'),
    ],
  },
  {
    id: 'education',
    tag: '#Учёба',
    label: 'Учёба',
    emoji: '📚',
    description: 'Книги, курсы, языки, экзамены и конспекты',
    aliases: ['учеба', 'учёба', 'education', 'study', 'книги', 'обучение'],
    roots: [
      'учеб',
      'учеба',
      'экзамен',
      'сесси',
      'тест',
      'зачет',
      'урок',
      'школ',
      'лицей',
      'книг',
      'прочитал',
      'английск',
      'математик',
      'физик',
      'хими',
      'выучил',
      'конспект',
      'курс',
      'домашк',
      'оценк',
    ],
    matchers: [
      sub('учеб'),
      pfx('учил'),
      pfx('учу'),
      sub('экзамен'),
      sub('сесси'),
      pfx('тест'),
      pfx('зачет'),
      pfx('урок'),
      sub('школ'),
      sub('лицей'),
      pfx('книг'),
      pfx('книж'),
      sub('прочитал'),
      sub('английск'),
      sub('математик'),
      sub('физик'),
      pfx('хими'),
      sub('выучил'),
      sub('конспект'),
      pfx('курс'),
      sub('домашк'),
      pfx('оценк'),
    ],
  },
  {
    id: 'health',
    tag: '#Здоровье',
    label: 'Здоровье',
    emoji: '🌿',
    description: 'Сон, ранний подъём, вода, питание и закаливание',
    aliases: ['здоровье', 'health', 'сон', 'энергия', 'режим'],
    roots: [
      'здоров',
      'сон',
      'выспал',
      'рано встал',
      'вода',
      'питан',
      'диета',
      'сахар',
      'баня',
      'саун',
      'закалив',
      'холодн',
      'прогулк',
      'зарядк',
      'витамин',
      'медитац',
      'осанк',
      'растяжк',
    ],
    matchers: [
      sub('здоров'),
      exact('сон'),
      exact('сна'),
      exact('сну'),
      exact('сном'),
      sub('выспал'),
      phrase('рано встал'),
      exact('вода'),
      exact('воды'),
      exact('воду'),
      exact('водой'),
      sub('питан'),
      pfx('диет'),
      pfx('сахар'),
      exact('баня'),
      exact('бани'),
      exact('бане'),
      exact('баню'),
      exact('баней'),
      sub('саун'),
      sub('закалив'),
      sub('холодн'),
      sub('прогулк'),
      sub('зарядк'),
      sub('витамин'),
      sub('медитац'),
      sub('осанк'),
      sub('растяжк'),
    ],
  },
  {
    id: 'coding',
    tag: '#Код и проекты',
    label: 'Код и проекты',
    emoji: '⚡',
    description: 'Разработка, дизайн, фичи, ИИ и деплой',
    aliases: ['код', 'код и проекты', 'coding', 'dev', 'it', 'программирование', 'ai'],
    roots: [
      'код',
      'программ',
      'фич',
      'баг',
      'пофиксил',
      'деплой',
      'верстк',
      'дизайн',
      'интерфейс',
      'приложен',
      'бот',
      'нейросет',
      'ai',
      'api',
      'гитхаб',
      'github',
      'vercel',
      'supabase',
      'next',
    ],
    matchers: [
      exact('код'),
      exact('кода'),
      exact('коду'),
      exact('кодом'),
      sub('покодил'),
      sub('кодинг'),
      sub('программ'),
      pfx('фич'),
      exact('баг'),
      exact('бага'),
      exact('баги'),
      exact('багов'),
      sub('пофиксил'),
      sub('депло'),
      sub('верстк'),
      sub('дизайн'),
      sub('интерфейс'),
      sub('приложен'),
      pfx('бот'),
      sub('нейросет'),
      sub('ии'),
      exact('ai'),
      exact('api'),
      sub('гитхаб'),
      sub('github'),
      sub('vercel'),
      sub('supabase'),
      pfx('next'),
      sub('nextjs'),
    ],
  },
  {
    id: 'family',
    tag: '#Люди и семья',
    label: 'Люди и семья',
    emoji: '🤝',
    description: 'Близкие, команда, встречи, помощь и тепло',
    aliases: ['семья', 'люди', 'люди и семья', 'family', 'друзья', 'команда'],
    roots: [
      'семь',
      'мам',
      'пап',
      'брат',
      'сестр',
      'бабушк',
      'дедушк',
      'друг',
      'друзь',
      'подруг',
      'команд',
      'помог',
      'встрет',
      'поговорил',
      'поддержал',
      'благодарен',
    ],
    matchers: [
      pfx('семь'),
      pfx('семей'),
      pfx('мам'),
      pfx('пап'),
      pfx('брат'),
      pfx('сестр'),
      sub('бабушк'),
      sub('дедушк'),
      pfx('друг'),
      pfx('друз'),
      sub('подруг'),
      sub('команд'),
      pfx('помог'),
      pfx('встрет'),
      pfx('встреч'),
      sub('поговорил'),
      sub('поддержал'),
      sub('благодарен'),
      sub('благодарн'),
    ],
  },
  {
    id: 'creativity',
    tag: '#Творчество',
    label: 'Творчество',
    emoji: '🎨',
    description: 'Музыка, видео, фото, тексты, идеи и стиль',
    aliases: ['творчество', 'creativity', 'музыка', 'фото', 'видео', 'контент'],
    roots: [
      'творчеств',
      'музык',
      'гитар',
      'видео',
      'монтаж',
      'фото',
      'рисовал',
      'написал',
      'пост',
      'стать',
      'идея',
      'стиль',
    ],
    matchers: [
      sub('творчеств'),
      sub('музык'),
      sub('гитар'),
      sub('видео'),
      sub('монтаж'),
      pfx('фото'),
      pfx('фотк'),
      sub('рисовал'),
      sub('написал'),
      pfx('пост'),
      pfx('стать'),
      exact('идея'),
      exact('идеи'),
      exact('идею'),
      exact('идей'),
      pfx('стил'),
    ],
  },
]

export const SMART_TOPIC_BY_ID: Record<SmartTopicId, SmartTopic> = SMART_TOPICS.reduce(
  (acc, topic) => {
    acc[topic.id] = topic
    return acc
  },
  {} as Record<SmartTopicId, SmartTopic>
)

export function normalizeSmartText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokenizeWithPositions(raw: string): Array<{
  word: string
  rawSlice: string
  start: number
  end: number
}> {
  const out: Array<{ word: string; rawSlice: string; start: number; end: number }> = []
  const re = /[a-zа-яё0-9]+/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(raw)) !== null) {
    out.push({
      word: m[0].toLowerCase().replace(/ё/g, 'е'),
      rawSlice: m[0],
      start: m.index,
      end: m.index + m[0].length,
    })
  }
  return out
}

function matcherHitsText(
  matcher: TermMatcher,
  normText: string,
  tokens: ReturnType<typeof tokenizeWithPositions>
): string[] {
  const hits: string[] = []
  if (matcher.kind === 'phrase') {
    if (normText.includes(matcher.value)) {
      hits.push(matcher.value)
    }
    return hits
  }

  for (const tok of tokens) {
    if (matcher.kind === 'exact' && tok.word === matcher.value) {
      hits.push(tok.rawSlice)
    } else if (matcher.kind === 'prefix' && tok.word.startsWith(matcher.value)) {
      hits.push(tok.rawSlice)
    } else if (matcher.kind === 'substring' && tok.word.includes(matcher.value)) {
      hits.push(tok.rawSlice)
    }
  }
  return hits
}

/**
 * Определяет все семантические темы, присутствующие в тексте дня/гордости/благодарности.
 */
export function extractTopicsFromText(rawText: string): {
  topicIds: SmartTopicId[]
  highlightsByTopic: Record<SmartTopicId, string[]>
} {
  const normText = normalizeSmartText(rawText)
  if (!normText) {
    return {
      topicIds: [],
      highlightsByTopic: {
        sport: [],
        business: [],
        education: [],
        health: [],
        coding: [],
        family: [],
        creativity: [],
      },
    }
  }

  const tokens = tokenizeWithPositions(rawText)
  const topicIds: SmartTopicId[] = []
  const highlightsByTopic: Record<SmartTopicId, string[]> = {
    sport: [],
    business: [],
    education: [],
    health: [],
    coding: [],
    family: [],
    creativity: [],
  }

  for (const topic of SMART_TOPICS) {
    const matched = new Set<string>()
    for (const matcher of topic.matchers) {
      for (const hit of matcherHitsText(matcher, normText, tokens)) {
        matched.add(hit)
      }
    }
    if (matched.size > 0) {
      topicIds.push(topic.id)
      highlightsByTopic[topic.id] = Array.from(matched)
    }
  }

  return { topicIds, highlightsByTopic }
}

export type SearchExpansion = {
  cleanQuery: string
  normalizedQuery: string
  matchedTopics: SmartTopic[]
  tokens: string[]
}

/**
 * Умное расширение поискового запроса:
 * «спорт» / «#Спорт» / «бег» → разворачивается в тему `sport` и находит все
 * записи со словами «пробежал 10 км», «жим 80 кг в зале» и т.д.
 */
export function resolveSearchExpansion(rawQuery: string): SearchExpansion {
  const cleanQuery = (rawQuery || '').trim()
  const withoutHash = cleanQuery.replace(/^[#@]+/, '').trim()
  const normalizedQuery = normalizeSmartText(withoutHash)
  if (!normalizedQuery) {
    return {
      cleanQuery,
      normalizedQuery: '',
      matchedTopics: [],
      tokens: [],
    }
  }

  const queryTokens = tokenizeWithPositions(withoutHash).map((t) => t.word)
  const matchedTopics: SmartTopic[] = []

  for (const topic of SMART_TOPICS) {
    const normTag = normalizeSmartText(topic.tag.replace(/^#/, ''))
    const normLabel = normalizeSmartText(topic.label)

    const isDirectTopicMatch =
      normTag === normalizedQuery ||
      normLabel === normalizedQuery ||
      topic.id === normalizedQuery ||
      topic.aliases.some((alias) => normalizeSmartText(alias) === normalizedQuery)

    // Если запрос в точности совпадает с именем/алиасом темы или тегом — расширяем полностью
    // Также расширяем, если в запросе одно из ключевых слов темы
    const hasTopicSignal =
      isDirectTopicMatch ||
      topic.matchers.some((m) => matcherHitsText(m, normalizedQuery, tokenizeWithPositions(withoutHash)).length > 0)

    if (hasTopicSignal) {
      matchedTopics.push(topic)
    }
  }

  return {
    cleanQuery,
    normalizedQuery,
    matchedTopics,
    tokens: queryTokens,
  }
}

export function scoreAndMatchPost(input: {
  text: string
  tags?: string[]
  authorName?: string
  authorUsername?: string
  rawQuery?: string
  topicFilter?: string | null
}): {
  matched: boolean
  relevance: number
  matchedTopics: SmartTopicId[]
  matchedHighlights: string[]
} {
  const tagsText = Array.isArray(input.tags) ? input.tags.join(' ') : ''
  const combinedBody = `${input.text || ''} ${tagsText}`.trim()
  const extracted = extractTopicsFromText(combinedBody)

  // Фильтр по выбранной теме-пилюле (#Спорт, #Бизнес и т.д.)
  if (input.topicFilter) {
    const cleanFilter = normalizeSmartText(input.topicFilter.replace(/^#/, ''))
    const targetTopic = SMART_TOPICS.find(
      (t) =>
        t.id === cleanFilter ||
        normalizeSmartText(t.label) === cleanFilter ||
        normalizeSmartText(t.tag.replace(/^#/, '')) === cleanFilter
    )
    if (targetTopic && !extracted.topicIds.includes(targetTopic.id)) {
      return {
        matched: false,
        relevance: 0,
        matchedTopics: extracted.topicIds,
        matchedHighlights: [],
      }
    }
  }

  const rawQuery = (input.rawQuery || '').trim()
  if (!rawQuery) {
    const topicHighlights = input.topicFilter && input.topicFilter in extracted.highlightsByTopic
      ? extracted.highlightsByTopic[input.topicFilter as SmartTopicId]
      : []
    return {
      matched: true,
      relevance: 1,
      matchedTopics: extracted.topicIds,
      matchedHighlights: topicHighlights,
    }
  }

  const expansion = resolveSearchExpansion(rawQuery)
  const normBody = normalizeSmartText(combinedBody)
  const bodyTokens = tokenizeWithPositions(combinedBody)
  const normAuthor = normalizeSmartText(`${input.authorName || ''} ${input.authorUsername || ''}`)

  const highlights = new Set<string>()
  let relevance = 0

  // 1. Прямое вхождение запроса в текст или в автора
  if (expansion.normalizedQuery && normBody.includes(expansion.normalizedQuery)) {
    relevance += 10
    for (const tok of bodyTokens) {
      if (tok.word.includes(expansion.normalizedQuery) || expansion.normalizedQuery.includes(tok.word)) {
        if (tok.word.length >= 2) highlights.add(tok.rawSlice)
      }
    }
    highlights.add(expansion.cleanQuery.replace(/^[#@]+/, ''))
  }

  if (expansion.normalizedQuery && normAuthor.includes(expansion.normalizedQuery)) {
    relevance += 8
  }

  // 2. Пословное совпадение (если запрос из нескольких слов)
  if (expansion.tokens.length > 0) {
    let tokenHits = 0
    for (const qTok of expansion.tokens) {
      if (qTok.length < 2) continue
      const hitTokens = bodyTokens.filter(
        (bt) => bt.word.includes(qTok) || (qTok.length >= 4 && bt.word.startsWith(qTok.slice(0, 4)))
      )
      if (hitTokens.length > 0) {
        tokenHits++
        hitTokens.forEach((h) => highlights.add(h.rawSlice))
      } else if (normAuthor.includes(qTok)) {
        tokenHits++
      }
    }
    if (tokenHits === expansion.tokens.length) {
      relevance += 7
    } else if (tokenHits > 0 && expansion.tokens.length > 1) {
      relevance += tokenHits * 2
    }
  }

  // 3. Семантическое расширение по темам (напр. "спорт" → "пробежал 10 км", "жим 80 кг в зале")
  for (const topic of expansion.matchedTopics) {
    if (extracted.topicIds.includes(topic.id)) {
      relevance += 6
      for (const h of extracted.highlightsByTopic[topic.id]) {
        highlights.add(h)
      }
    }
  }

  return {
    matched: relevance > 0,
    relevance,
    matchedTopics: extracted.topicIds,
    matchedHighlights: Array.from(highlights).filter((h) => h.trim().length >= 2).slice(0, 8),
  }
}

/**
 * Вехи и сотые дни:
 * День #1, #7, #30, #50, #100, #200, #365, #500, #700, #1000 и любые кратные 50/100.
 */
export function isMilestoneDay(dayNumber: number | null | undefined): boolean {
  const n = Number(dayNumber)
  if (!Number.isFinite(n) || n <= 0) return false
  if (n === 1 || n === 7 || n === 30 || n === 365) return true
  if (n >= 50 && n % 50 === 0) return true
  return false
}

export function getMilestoneLabel(dayNumber: number): string | null {
  if (!isMilestoneDay(dayNumber)) return null
  if (dayNumber === 1) return 'Старт пути · День #1'
  if (dayNumber === 7) return 'Неделя силы · День #7'
  if (dayNumber === 30) return 'Месяц · День #30'
  if (dayNumber === 365) return 'Год огня · День #365'
  return `Веха · День #${dayNumber}`
}

export type ExploreScope = 'all' | 'friends' | 'public' | 'mine'

/**
 * Строгая серверная проверка права просмотра дня в Поиске 2.0:
 *  - никогда не отдаёт чужие `private` и `group` дни;
 *  - никогда не отдаёт записи пользователей из ЧС (`blockedIds`);
 *  - `friends` дни видны только взаимным друзьям.
 */
export function canViewerSeeExploreDay(input: {
  dayUserId: string
  dayVisibility: string
  viewerId: string | null
  scope: ExploreScope
  mutualFriendIds: ReadonlySet<string>
  blockedIds: ReadonlySet<string>
}): boolean {
  const { dayUserId, dayVisibility, viewerId, scope, mutualFriendIds, blockedIds } = input
  if (!dayUserId) return false
  const vis = (dayVisibility || 'private').toLowerCase()
  const isOwner = Boolean(viewerId && dayUserId === viewerId)

  if (!isOwner && blockedIds.has(dayUserId)) {
    return false
  }

  if (scope === 'mine') {
    return isOwner
  }

  if (scope === 'public') {
    return vis === 'public'
  }

  if (scope === 'friends') {
    if (isOwner) return false
    return mutualFriendIds.has(dayUserId) && (vis === 'public' || vis === 'friends')
  }

  // scope === 'all'
  if (isOwner) {
    return true
  }
  if (vis === 'public') {
    return true
  }
  if (vis === 'friends') {
    return mutualFriendIds.has(dayUserId)
  }
  // Чужие private / group дни строго запрещены
  return false
}

export function canViewerSeeExploreChildItem(input: {
  dayUserId: string
  itemVisibility?: string | null
  viewerId: string | null
  mutualFriendIds: ReadonlySet<string>
}): boolean {
  const { dayUserId, itemVisibility, viewerId, mutualFriendIds } = input
  if (viewerId && dayUserId === viewerId) return true
  const vis = (itemVisibility || 'public').toLowerCase()
  if (vis === 'private' || vis === 'group') return false
  if (vis === 'friends') return mutualFriendIds.has(dayUserId)
  return vis === 'public'
}
