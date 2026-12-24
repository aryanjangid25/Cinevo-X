import { useState } from 'react'
import { Loader2, Save } from 'lucide-react'
import Button from '../ui/Button'
import { useToast } from '../../context/ToastContext'
import useApi from '../../hooks/useApi'
import { api } from '../../lib/api'
import ImagePicker from './ImagePicker'
import { field } from './styles'

const Label = ({ htmlFor, children, hint }) => (
  <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-bold">{children}{hint && <span className="ml-2 font-normal text-muted">{hint}</span>}</label>
)

// Edit what viewers see about a movie: text, genres, release date, poster and backdrop, and whether it is featured on the home page.
// Availability is not edited here: it follows from the movie's verified video (Videos) and the Publish button.
export default function MovieEditor({ movie, onClose, onSaved }) {
  const { notify } = useToast()
  const genreList = useApi('/movies/genres')
  const images = useApi(`/admin/tmdb/${movie.tmdbId}/images`)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState({})
  const [form, setForm] = useState(() => ({
    title: movie.title ?? '',
    tagline: movie.tagline ?? '',
    overview: movie.overview ?? '',
    credit: movie.credit ?? '',
    releaseDate: movie.releaseDate ? String(movie.releaseDate).slice(0, 10) : '',
    runtime: movie.runtime ?? '',
    featured: Boolean(movie.featured),
    posterPath: movie.posterPath ?? '',
    backdropPath: movie.backdropPath ?? '',
    genres: movie.genres ?? [],
  }))
  const set = (name, value) => { setForm((f) => ({ ...f, [name]: value })); setErrors((e) => ({ ...e, [name]: '' })) }

  // Every TMDB genre, plus any the movie already has that TMDB no longer lists.
  const options = new Map((genreList.data?.genres ?? []).map((g) => [g.id, g.name]))
  for (const g of form.genres) if (!options.has(g.tmdbId)) options.set(g.tmdbId, g.name)
  const chosen = new Set(form.genres.map((g) => g.tmdbId))
  const toggleGenre = (id, name) => set('genres', chosen.has(id) ? form.genres.filter((g) => g.tmdbId !== id) : [...form.genres, { tmdbId: id, name }])

  const submit = async (e) => {
    e.preventDefault()
    if (saving) return
    const title = form.title.trim()
    if (!title) { setErrors({ title: 'Title is required.' }); return }
    const body = { title, tagline: form.tagline.trim(), overview: form.overview.trim(), credit: form.credit.trim(), genres: form.genres, featured: form.featured }
    if (form.releaseDate) body.releaseDate = form.releaseDate
    if (form.runtime !== '') body.runtime = Number(form.runtime)
    if (form.posterPath) body.posterPath = form.posterPath
    if (form.backdropPath) body.backdropPath = form.backdropPath
    setSaving(true)
    try {
      const saved = await api(`/catalog/movies/${movie.id}`, { method: 'PATCH', body })
      notify(`Saved ${saved.title}.`)
      onSaved(saved)
    } catch (err) {
      setErrors(err.fieldErrors ?? {})
      notify(err.message, { type: 'error' })
    } finally { setSaving(false) }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div>
        <Label htmlFor="m-title">Title</Label>
        <input id="m-title" value={form.title} onChange={(e) => set('title', e.target.value)} maxLength={300} aria-invalid={Boolean(errors.title)} className={`${field} ${errors.title ? 'border-ember' : ''}`} />
        {errors.title && <p className="mt-1 text-sm text-ember">{errors.title}</p>}
      </div>
      <div>
        <Label htmlFor="m-tag">Tagline</Label>
        <input id="m-tag" value={form.tagline} onChange={(e) => set('tagline', e.target.value)} maxLength={500} className={field} />
      </div>
      <div>
        <Label htmlFor="m-over" hint={`${form.overview.length}/5000`}>Description</Label>
        <textarea id="m-over" value={form.overview} onChange={(e) => set('overview', e.target.value)} maxLength={5000} rows={5} aria-invalid={Boolean(errors.overview)}
          className="w-full rounded-xl border border-line bg-raised px-4 py-3 text-sm outline-none transition focus:border-amber" />
        {errors.overview && <p className="mt-1 text-sm text-ember">{errors.overview}</p>}
      </div>
      <div>
        <Label htmlFor="m-credit" hint="only for licensed movies">Credit / licence</Label>
        <textarea id="m-credit" value={form.credit} onChange={(e) => set('credit', e.target.value)} maxLength={500} rows={2} aria-invalid={Boolean(errors.credit)}
          placeholder='"Title" by Creator, licensed under CC BY. Source: https://…'
          className="w-full rounded-xl border border-line bg-raised px-4 py-3 text-sm outline-none transition focus:border-amber" />
        <p className="mt-1 text-sm text-muted">Shown under the movie while it is available to watch. Leave empty to show nothing.</p>
        {errors.credit && <p className="mt-1 text-sm text-ember">{errors.credit}</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="m-date">Release date</Label>
          <input id="m-date" type="date" value={form.releaseDate} onChange={(e) => set('releaseDate', e.target.value)} className={field} />
          {errors.releaseDate && <p className="mt-1 text-sm text-ember">{errors.releaseDate}</p>}
        </div>
        <div>
          <Label htmlFor="m-run" hint="minutes">Runtime</Label>
          <input id="m-run" type="number" inputMode="numeric" min={1} max={1000} value={form.runtime} onChange={(e) => set('runtime', e.target.value)} className={field} />
          {errors.runtime && <p className="mt-1 text-sm text-ember">{errors.runtime}</p>}
        </div>
      </div>

      <fieldset>
        <legend className="mb-1.5 text-sm font-bold">Genres</legend>
        {genreList.loading && options.size === 0 ? <p className="text-sm text-muted">Loading genres…</p> : (
          <div className="flex flex-wrap gap-2">
            {[...options].map(([id, name]) => (
              <button key={id} type="button" aria-pressed={chosen.has(id)} onClick={() => toggleGenre(id, name)}
                className={`rounded-full px-3.5 py-1.5 text-sm font-bold transition ${chosen.has(id) ? 'bg-amber text-ink' : 'bg-white/10 text-muted hover:text-cream'}`}>{name}</button>
            ))}
          </div>
        )}
        {genreList.error && <p className="mt-2 text-sm text-muted">The full genre list could not be loaded; you can still remove the current genres.</p>}
      </fieldset>

      <ImagePicker label="Poster" kind="poster" current={form.posterPath} options={images.data?.posters ?? []} loading={images.loading} error={images.error} onPick={(p) => set('posterPath', p)} />
      <ImagePicker label="Backdrop (home page banner)" kind="backdrop" current={form.backdropPath} options={images.data?.backdrops ?? []} loading={images.loading} error={images.error} onPick={(p) => set('backdropPath', p)} />

      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-raised p-4">
        <input type="checkbox" checked={form.featured} onChange={(e) => set('featured', e.target.checked)} className="mt-1 size-4 accent-amber" />
        <span><span className="block font-bold">Feature on the home page</span><span className="text-sm text-muted">Featured movies with a backdrop replace the trending banner at the top of the home page.</span></span>
      </label>

      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Save changes</Button>
      </div>
    </form>
  )
}
