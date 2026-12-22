// Moods are discovery categories: each one is just a set of TMDB discover filters.
import { MAX_PAGE, normalizePage } from './normalize.js'
import { HttpError } from '../utils/httpError.js'

const DAY = 24 * 60 * 60 * 1000
const GENRE = { action: 28, comedy: 35, crime: 80, family: 10751, horror: 27, music: 10402, mystery: 9648, scifi: 878, thriller: 53, war: 10752 }

export const MOODS = {
  comedy: { with_genres: String(GENRE.comedy) },
  action: { with_genres: String(GENRE.action) },
  'mind-bending': {
    // Theme names, resolved to TMDB keyword ids at run time. The genres are the fallback if none resolve.
    keywords: ['time travel', 'time loop', 'alternate reality', 'dream', 'parallel world', 'surrealism'],
    with_genres: `${GENRE.scifi},${GENRE.mystery}`,
  },
  thriller: { with_genres: String(GENRE.thriller) },
  'feel-good': {
    with_genres: [GENRE.comedy, GENRE.family, GENRE.music].join('|'),
    without_genres: [GENRE.horror, GENRE.thriller, GENRE.crime, GENRE.war].join(','),
    'vote_average.gte': 6.5,
  },
  mystery: { with_genres: String(GENRE.mystery) },
}

async function keywordIds(tmdb, names) {
  const found = await Promise.allSettled(names.map(async (name) => {
    const { results = [] } = await tmdb.get('/search/keyword', { query: name }, DAY)
    return results.find((k) => k.name.toLowerCase() === name)?.id
  }))
  return found.map((r) => r.value).filter(Boolean)
}

export async function moodMovies({ tmdb, mood, page: rawPage = 1, loadGenres, region, today = new Date().toISOString().slice(0, 10) }) {
  if (!Object.hasOwn(MOODS, mood)) throw new HttpError(400, `"mood" must be one of: ${Object.keys(MOODS).join(', ')}.`)
  const page = Number(rawPage)
  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) throw new HttpError(400, `"page" must be a whole number from 1 to ${MAX_PAGE}.`)

  const { keywords, ...filters } = MOODS[mood]
  const ids = keywords ? await keywordIds(tmdb, keywords) : []
  if (ids.length) {
    delete filters.with_genres
    filters.with_keywords = ids.join('|')
  }
  const [raw, genres] = await Promise.all([
    tmdb.get('/discover/movie', {
      page, region, include_adult: false, sort_by: 'popularity.desc', 'vote_count.gte': 200, 'primary_release_date.lte': today, ...filters,
    }),
    loadGenres(),
  ])
  return normalizePage(raw, genres)
}
