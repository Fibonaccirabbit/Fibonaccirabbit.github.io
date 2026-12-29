// Resolves content/world.json against the localized content. The 3D scene sees ids,
// station styles and the titles and figures shown on its screens; everything comes from content/.
import worldJson from '@content/world.json'
import { withBase } from '../utils/asset'
import { comparePublicationDates, getLocalizedData } from './index'
import type { ArticleItem, Award, ExperienceEntry, ProjectItem, Publication } from '../types'

export type PlaceItem =
  | { kind: 'publication'; data: Publication }
  | { kind: 'project'; data: ProjectItem }
  | { kind: 'article'; data: ArticleItem }
  | { kind: 'experience'; data: ExperienceEntry }
  | { kind: 'reviewing'; data: { venue: string; role: string } }
  | { kind: 'education'; data: { course: string; institution: string; year: string } }
  | { kind: 'award'; data: Award }
  | { kind: 'profile' }

export interface PlaceSheet { title: string; note?: string; image?: string; body?: string }
export interface WorldPlace { id: string; style: string; color?: string; plot?: number; label: string; items: PlaceItem[] }

interface RawPlace { id: string; style: string; color?: string; plot?: number; label: { en: string; zh: string }; items: string[] }
const raw = worldJson as { headline: { en: string; zh: string }; hide: string[]; places: RawPlace[] }

export function getWorld(lang: string) {
  const data = getLocalizedData(lang), key = lang?.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  const hidden = new Set(raw.hide), named = new Set(raw.places.flatMap(p => p.items))
  const pubs = [...data.publications].sort(comparePublicationDates).filter(p => !hidden.has(`publication:${p.id}`))
  const projects = data.projects.filter(p => !hidden.has(`project:${p.slug}`))
  const articles = [...data.articles].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))

  const resolve = (ref: string): PlaceItem[] => {
    const [kind, id] = ref.split(':')
    switch (kind) {
      case 'publication': return pubs.filter(p => (id === 'rest' ? !named.has(`publication:${p.id}`) : p.id === id)).map(d => ({ kind, data: d }))
      case 'project': return projects.filter(p => (id === 'rest' ? !named.has(`project:${p.slug}`) : p.slug === id)).map(d => ({ kind, data: d }))
      case 'article': return articles.filter(a => id === '*' || a.slug === id).map(d => ({ kind, data: d }))
      case 'experience': return data.experienceTimeline.map(d => ({ kind, data: d }))
      case 'reviewing': return (data.experience.reviewing ?? []).map(d => ({ kind, data: d }))
      case 'education': return data.experience.education.courses.map(d => ({ kind, data: d }))
      case 'awards': return data.awards.map(d => ({ kind: 'award', data: d }))
      case 'profile': return [{ kind }]
      default: return []
    }
  }
  const places: WorldPlace[] = raw.places.map(p => ({ ...p, label: p.label[key], items: p.items.flatMap(resolve) }))
  return { headline: raw.headline[key], places }
}

// Small copies made by scripts/make-world-figures.mjs; a figure without one is used at full size.
const small = import.meta.glob('../assets/world-figures/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const figure = (path?: string) => path && (small[`../assets/world-figures/${path.split('/').pop()!.replace(/\.\w+$/, '')}.webp`] ?? withBase(path))

/** What the screens and posters of a place show; entries with a figure come first. */
export function placeSheets(place: WorldPlace, owner: string, all: WorldPlace[]): PlaceSheet[] {
  // The poster wall shows every paper that has a figure, after its own entries.
  const others = ['posters', 'gallery'].includes(place.style) ? all.flatMap(p => (p === place ? [] : p.items)).filter(i => i.kind === 'publication' && i.data.featuredImage) : []
  const sheets = [...place.items, ...others].map((i): PlaceSheet => {
    switch (i.kind) {
      case 'publication': return { title: i.data.title, note: `${i.data.authors.join(', ')} · ${i.data.venue}`, image: figure(i.data.featuredImage), body: i.data.summary }
      case 'project': return { title: i.data.title, note: i.data.tags.join(' · '), image: figure(i.data.featuredImage) }
      case 'article': return { title: i.data.title, note: i.data.date, image: figure(i.data.featuredImage) }
      case 'experience': return { title: i.data.company, note: i.data.title }
      case 'reviewing': return { title: i.data.venue, note: i.data.role }
      case 'education': return { title: i.data.institution, note: i.data.course }
      case 'award': return { title: i.data.title, note: i.data.org }
      default: return { title: owner, note: place.label }
    }
  })
  return sheets.sort((a, b) => Number(Boolean(b.image)) - Number(Boolean(a.image)))
}
