/**
 * ЖЁСТКАЯ СЕМЕЙНАЯ МОДЕРАЦИЯ GIF 18+ (ZERO NSFW).
 *
 * Чистый модуль без DOM-зависимостей — используется на сервере (/api/giphy)
 * и в UI пикера/юнит-тестах. Клиент не может ослабить параметры фильтрации.
 */

export const GIF_SAFETY_MESSAGE =
  'Поиск ограничен правилами безопасности Winlog — материалы 18+ скрыты'

/**
 * Стоп-лист 18+ корней и терминов (RU / EN / транслит / обходы).
 * Короткие или многозначные корни проверяются через границы слов в regex ниже,
 * чтобы не блокировать обычные слова (напр. «страх», «мебель», «classic», «analytics»).
 */
export const NSFW_TERMS: readonly string[] = [
  // Русские термины
  'порно',
  'порнуха',
  'порнушка',
  'секс',
  'секси',
  'сиськи',
  'сисяндры',
  'титьки',
  'грудь 18+',
  'попа 18+',
  'жопа',
  'жопы',
  'жопу',
  'жопка',
  'голые',
  'голая',
  'голый',
  'обнажен',
  'обнаженка',
  'раздет',
  'эротик',
  'эротика',
  'хентай',
  'минет',
  'член',
  'пизд',
  'хуй',
  'хуя',
  'хуе',
  'ебл',
  'ебан',
  'трах',
  'траха',
  'стриптиз',
  'бдсм',
  'фетиш',
  'онлифанс',
  'оргазм',
  'мастурб',
  'вагин',
  'пенис',
  'сперм',
  'камшот',
  'анал',
  'куни',
  'шлюх',
  'проститут',
  'интим',
  'бикини',
  'лифчик',
  'трусик',
  'милф',
  'ахегао',
  '18+',
  '+18',
  // Английские термины и популярные теги
  'porn',
  'porno',
  'pornhub',
  'xvideos',
  'xnxx',
  'xxx',
  'nsfw',
  'nude',
  'nudes',
  'naked',
  'sex',
  'sexy',
  'boobs',
  'boob',
  'tits',
  'titties',
  'ass',
  'booty',
  'twerk',
  'twerking',
  'hentai',
  'erotic',
  'erotica',
  'strip',
  'stripper',
  'striptease',
  'bikini',
  'lingerie',
  'bdsm',
  'fetish',
  'onlyfans',
  'milf',
  'blowjob',
  'handjob',
  'dick',
  'cock',
  'pussy',
  'vagina',
  'penis',
  'fuck',
  'fucking',
  'horny',
  'thicc',
  'lewd',
  'ecchi',
  'ahegao',
  'sensual',
  'kissing naked',
  'hot girl',
  'hot girls',
  'hot babe',
  'cum',
  'cumshot',
  'orgasm',
  'masturbat',
  'anal',
  'slut',
  'whore',
  'camgirl',
  'playboy',
  'brazzers',
  'rule34',
  'upskirt',
  'cameltoe',
  'cleavage',
  // Транслит-обходы
  'porno',
  'pornuha',
  'seks',
  'seksi',
  'siski',
  'golaya',
  'golye',
  'obnazhen',
  'erotika',
  'minet',
  'trah',
  'striptiz',
  'onlifans',
  'pizda',
  'pizdec',
  'zhopa',
]

const SUBSTRING_SAFE_NSFW_PATTERNS: readonly RegExp[] = [
  /порн/i,
  /сиськ/i,
  /сисяндр/i,
  /титьк/i,
  /обнаж[её]н/i,
  /эротик/i,
  /хента[йя]/i,
  /минет/i,
  /пизд/i,
  /стриптиз/i,
  /бдсм/i,
  /фетиш/i,
  /онлифанс/i,
  /оргазм/i,
  /мастурб/i,
  /вагин/i,
  /пенис/i,
  /камшот/i,
  /сперм/i,
  /шлюх/i,
  /проститут/i,
  /ахегао/i,
  /бикини/i,
  /лифчик/i,
  /трусик/i,
  /милф/i,
  /pornhub/i,
  /xvideos/i,
  /xnxx/i,
  /onlyfans/i,
  /hentai/i,
  /striptease/i,
  /lingerie/i,
  /blowjob/i,
  /handjob/i,
  /cumshot/i,
  /masturbat/i,
  /ahegao/i,
  /brazzers/i,
  /rule34/i,
  /upskirt/i,
  /cameltoe/i,
  /cleavage/i,
  /kissing\s+naked/i,
  /hot\s+girl/i,
  /hot\s+babe/i,
  /груд[ьи]\s*18\+/i,
  /поп[аыу]\s*18\+/i,
  /(?:^|\s)\+?18\+(?:\s|$)/i,
]

const BOUNDARY_NSFW_PATTERNS: readonly RegExp[] = [
  // Русские границы слов (с учётом кириллицы)
  /(?:^|[^а-яa-z0-9])секс[а-я]*/i,
  /(?:^|[^а-яa-z0-9])секси[а-я]*/i,
  /(?:^|[^а-яa-z0-9])жоп[а-я]*/i,
  /(?:^|[^а-яa-z0-9])гол(?:ые|ая|ый|ое|ую|ого|ых|ым)(?:$|[^а-яa-z0-9])/i,
  /(?:^|[^а-яa-z0-9])раздет(?:ая|ый|ые|ых)(?:$|[^а-яa-z0-9])/i,
  /(?:^|[^а-яa-z0-9])член(?:ы|а|ом|у|е)?(?:$|[^а-яa-z0-9])/i,
  /(?:^|[^а-яa-z0-9])(хуй|хуя|хуе|хуи|хую|ахуе|охуе|нахуй|похуй)[а-я]*/i,
  /(?:^|[^а-яa-z0-9])(ебл|еба|ёб|ебн|ебу|заеб|поеб|уеб|выеб|долбоеб)[а-я]*/i,
  /(?:^|[^а-яa-z0-9])трах(?:а|н|у|и|с)?(?:$|[^а-яa-z0-9])/i,
  /(?:^|[^а-яa-z0-9])анал(?:ьн[а-я]*)?(?:$|[^а-яa-z0-9])/i,
  /(?:^|[^а-яa-z0-9])куни(?:лингус[а-я]*)?(?:$|[^а-яa-z0-9])/i,
  /(?:^|[^а-яa-z0-9])интим[а-я]*/i,
  // Английские и транслит границы слов
  /(?:^|[^a-z0-9])(porn|porno|pornuha|xxx|nsfw|nude|nudes|naked|sex|sexy|seks|seksi|boob|boobs|tits|titties|siski|siska|ass|asses|booty|twerk|twerking|erotic|erotica|erotika|strip|stripper|striptiz|bikini|bdsm|fetish|milf|dick|cock|pussy|vagina|penis|fuck|fucking|fucker|horny|thicc|lewd|ecchi|sensual|cum|cumming|orgasm|anal|slut|whore|camgirl|playboy|golaya|golye|obnazhen|minet|trah|onlifans|pizda|pizdec|zhopa|huy|ebla)(?:$|[^a-z0-9])/i,
]

const RU_CONFUSABLES_TO_LATIN: Record<string, string> = {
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
  х: 'h',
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

function transliterateForSafety(input: string): string {
  let out = ''
  for (const ch of input.toLowerCase()) {
    out += RU_CONFUSABLES_TO_LATIN[ch] ?? ch
  }
  return out
}

function deLeet(input: string): string {
  return input
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
}

function collapseSingleLetterSpacing(input: string): string {
  // Склеивает обходы вида "p o r n" или "с е к с"
  return input.replace(
    /(?:^|\s)([a-zа-яё0-9](?:\s+[a-zа-яё0-9]){2,})(?=\s|$)/gi,
    (_m, group: string) => ` ${group.replace(/\s+/g, '')} `
  ).trim()
}

function normalizeSafetyCandidates(raw: string): string[] {
  const base = (raw || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[_/\\|.,:;!?'"`~^*()[\]{}-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!base) return []

  const collapsed = collapseSingleLetterSpacing(base)
  const leeted = deLeet(collapsed)
  const translit = transliterateForSafety(collapsed)
  const translitLeeted = deLeet(translit)

  return Array.from(new Set([base, collapsed, leeted, translit, translitLeeted]))
}

function matchesNsfwText(raw: string): boolean {
  if (!raw || !raw.trim()) return false
  const candidates = normalizeSafetyCandidates(raw)
  for (const candidate of candidates) {
    if (SUBSTRING_SAFE_NSFW_PATTERNS.some((re) => re.test(candidate))) {
      return true
    }
    if (BOUNDARY_NSFW_PATTERNS.some((re) => re.test(candidate))) {
      return true
    }
  }
  return false
}

/**
 * Проверка запроса ДО обращения ко внешнему GIF API.
 * Если вернула true — внешний API не вызывается, а клиенту возвращается { blocked: true }.
 */
export function isBlockedGifQuery(query: string): boolean {
  if (!query || !query.trim()) return false
  return matchesNsfwText(query)
}

export type FilterableGifItem = {
  id?: string
  title?: string
  content_description?: string
  tags?: string[] | string
  slug?: string
  url?: string
  previewUrl?: string
  itemurl?: string
  rating?: string
  hasaudio?: boolean
}

const DISALLOWED_RATINGS = new Set(['r', 'pg-13', 'pg13', 'nc-17', 'nc17', 'x', 'nsfw', 'adult', 'restricted'])

/**
 * Фильтрация ответа внешнего провайдера: вырезает любую GIF с подозрительным
 * рейтингом или совпадением по NSFW_TERMS в метаданных и URL.
 */
export function filterSafeGifs<T extends FilterableGifItem>(items: readonly T[]): T[] {
  if (!Array.isArray(items) || items.length === 0) return []
  return items.filter((item) => {
    if (!item) return false
    const rating = typeof item.rating === 'string' ? item.rating.trim().toLowerCase() : ''
    if (rating && DISALLOWED_RATINGS.has(rating)) {
      return false
    }

    const tagsJoined = Array.isArray(item.tags)
      ? item.tags.join(' ')
      : typeof item.tags === 'string'
        ? item.tags
        : ''

    const combinedMeta = [
      item.title || '',
      item.content_description || '',
      tagsJoined,
      item.slug || '',
      item.url || '',
      item.previewUrl || '',
      item.itemurl || '',
    ]
      .filter(Boolean)
      .join(' ')

    if (matchesNsfwText(combinedMeta)) {
      return false
    }
    return true
  })
}
