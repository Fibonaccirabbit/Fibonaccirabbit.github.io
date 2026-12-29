// Resolves content/world.json against the localized content. The 3D scene only ever sees ids and
// building styles; every title, author and link in a card comes from content/ and content/zh/.
import worldJson from '@content/world.json'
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
