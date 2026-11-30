import { NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/auth'
import {
  runExploreSearch,
  type ExplorePeopleFilter,
  type ExploreSort,
  type ExploreTab,
  type ExploreUiScope,
} from '@/lib/server/explore-search'

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const authUser = await getAuthenticatedUser(request).catch(() => null)
    const viewerId = authUser?.userId ?? null

    const q = searchParams.get('q') || ''
    const rawTab = searchParams.get('tab')
    const tab: ExploreTab = rawTab === 'posts' ? 'posts' : 'people'

    const rawScope = searchParams.get('scope')
    const scope: ExploreUiScope =
      rawScope === 'all' ||
      rawScope === 'friends' ||
      rawScope === 'public' ||
      rawScope === 'mine'
        ? rawScope
        : 'community'
    const includeMineOnSearch = searchParams.get('includeMineOnSearch') === '1'

    const topic = searchParams.get('topic') || null
    const rawMinScore = searchParams.get('minScore')
    const minScore = rawMinScore !== null && rawMinScore !== '' ? Number(rawMinScore) : null
    const hasPhoto = searchParams.get('hasPhoto') === '1' || searchParams.get('hasPhoto') === 'true'
    const milestonesOnly =
      searchParams.get('milestonesOnly') === '1' || searchParams.get('milestonesOnly') === 'true'
    const sort: ExploreSort = searchParams.get('sort') === 'top' ? 'top' : 'recent'
    const peopleFilter: ExplorePeopleFilter =
      searchParams.get('peopleFilter') === 'friends' ? 'friends' : 'all'

    const rawLimit = Number(searchParams.get('limit') || 12)
    const rawOffset = Number(searchParams.get('offset') || 0)
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 36) : 12
    const offset = Number.isFinite(rawOffset) ? Math.max(rawOffset, 0) : 0

    const result = await runExploreSearch({
      viewerId,
      q,
      tab,
      scope,
      includeMineOnSearch,
      topic,
      minScore: Number.isFinite(minScore) ? minScore : null,
      hasPhoto,
      milestonesOnly,
      sort,
      peopleFilter,
      limit,
      offset,
    })

    return NextResponse.json(result)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Ошибка поиска'
    return NextResponse.json(
      {
        error: message,
        topics: [],
        posts: [],
        totalPosts: 0,
        hasMore: false,
        people: [],
        totalPeople: 0,
        counts: { people: 0, posts: 0, milestones: 0 },
      },
      { status: 500 }
    )
  }
}
