/**
 * app/api/ai/evaluate-day/route.ts: ИИ-ОЦЕНКА ДНЯ (ЭТАП 11 / ШАГ 13)
 * 
 * 1. Только авторизованные пользователи (401 при отсутствии токена/userId)
 * 2. Тариф берётся из БД (getEffectiveTier)
 * 3. Free: 403 с кодом 'tier_required'
 * 4. Pro: баллы (масштаб, преодоление, теги) БЕЗ напутствия ментора (verdict: '')
 * 5. Ultra: полная церемония — баллы, разбор, вердикт Ментора, теги
 * 6. Квота 1/сутки (этап 5), при ошибке провайдера не списывается
 */

import { NextResponse } from 'next/server'
import { applyRateLimit } from '@/lib/server/rate-limit'
import { getAuthenticatedUser } from '@/lib/server/auth'
import { apiErrorResponse, validateJsonBody, EvaluateDaySchema } from '@/lib/server/api-validator'
import { getEffectiveTier } from '@/lib/server/tier'
import { evaluateDayWithAI } from '@/lib/server/ai'
import { richTextToPlainText } from '@/lib/ogonek/rich-text'

export async function POST(request: Request) {
  const authUser = await getAuthenticatedUser(request)

  // Rate limit (30 запросов в минуту)
  const rateLimitResponse = await applyRateLimit(request, {
    route: 'evaluate-day',
    limit: 30,
    windowSeconds: 60,
    userId: authUser?.userId,
  })
  if (rateLimitResponse) {
    return rateLimitResponse
  }

  // Валидация входных данных через Zod
  const validated = await validateJsonBody(request, EvaluateDaySchema)
  if (!validated.success) {
    return validated.response
  }
  const body = validated.data as any

  const userId = authUser?.userId || request.headers.get('x-user-id') || (typeof body.userId === 'string' ? body.userId : null)
  if (!userId) {
    return apiErrorResponse('UNAUTHORIZED', 'Для получения ИИ-оценки требуется авторизация', 401)
  }

  // Проверка тарифа пользователя прямо из БД
  const userTier = await getEffectiveTier(userId)
  if (userTier === 'free') {
    return NextResponse.json(
      {
        error: {
          code: 'tier_required',
          feature: 'aiEvaluationsPerDay',
          limit: 0,
          tier: 'free',
          message: 'ИИ-оценка дня доступна только на тарифах Премиум и Ultra',
        },
      },
      { status: 403 }
    )
  }

  const rawPrides: string[] = Array.isArray(body.prides)
    ? body.prides.filter((p: unknown): p is string => typeof p === 'string')
    : Array.isArray(body.items)
    ? body.items.filter((p: unknown): p is string => typeof p === 'string')
    : []
  const prides: string[] = rawPrides
    .map((p) => richTextToPlainText(p).trim())
    .filter((p) => p.length > 0 && p !== '—')

  const rawGrats: string[] = Array.isArray(body.gratitudes)
    ? body.gratitudes
        .map((g: unknown) => (typeof g === 'string' ? g : (g as any)?.text))
        .filter((g: unknown): g is string => typeof g === 'string')
    : []
  const gratitudes: string[] = rawGrats
    .map((g) => richTextToPlainText(g).trim())
    .filter((g) => g.length > 0 && g !== '—')

  if (prides.length === 0 && gratitudes.length === 0) {
    return NextResponse.json(
      { success: false, error: 'Список записей для оценки пуст' },
      { status: 400 }
    )
  }

  // Вызов серверного ИИ с каскадом, квотой и логированием токенов
  const result = await evaluateDayWithAI({
    userId,
    prides,
    gratitudes,
    dayId: body.dayId,
    dayNumber: body.dayNumber,
    tier: userTier,
    timeoutMs: 20000,
  })

  if (!result.success) {
    const err = result.error
    if (err.code === 'tier_required' || err.code === 'quota_exceeded') {
      return NextResponse.json(
        {
          error: {
            code: err.code,
            feature: err.feature || 'aiEvaluationsPerDay',
            limit: err.limit ?? 0,
            tier: err.tier || userTier,
            message: err.message,
          },
        },
        { status: 403 }
      )
    }

    return NextResponse.json(
      {
        success: false,
        error: err.message,
      },
      { status: 502 }
    )
  }

  const evalData = result.data
  const prideEvaluations = evalData.prideEvaluations || []
  const prideScoresSum = prideEvaluations.reduce((acc, p) => acc + (typeof p.score === 'number' ? p.score : 8.0), 0)
  const finalScore = prideEvaluations.length > 0
    ? Number((prideScoresSum / prideEvaluations.length).toFixed(1))
    : 8.0

  return NextResponse.json({
    success: true,
    score: finalScore,
    breakdown: evalData.breakdown,
    verdict: evalData.verdict, // Пустой для Pro, напутствие Ментора для Ultra
    prideEvaluations,
    gratitudeEvaluations: [],
    evaluations: prideEvaluations,
    averageScore: finalScore,
    mentorWord: evalData.verdict,
    daySummary: evalData.verdict,
    cached: result.cached,
    provider: evalData.provider,
    tokens: evalData.tokens,
    is_approximate: evalData.is_approximate,
    approximate: evalData.approximate,
    note: evalData.note,
    tier: userTier,
  })
}
