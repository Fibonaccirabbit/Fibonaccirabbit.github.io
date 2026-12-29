import { useEffect, useRef } from 'react'
import { Link as RouterLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FaTimes } from 'react-icons/fa'
import { useLocalizedData } from '@/hooks/useLocalizedData'
import { withBase } from '@/utils/asset'
import type { PlaceItem, WorldPlace } from '@/data/world'
import type { Publication } from '@/types'

const LINKS = [['paper', 'paper'], ['arxiv', 'arXiv'], ['code', 'code'], ['projectPage', 'project'], ['dataset', 'dataset'], ['demo', 'demo'], ['scholar', 'scholar']] as const
const LIST_ROUTE: Partial<Record<PlaceItem['kind'], [string, string]>> = {
  publication: ['/publications', 'publication'], project: ['/projects', 'project'], experience: ['/experience', 'experience'], article: ['/articles', 'article'],
}
const month = (d?: string) => d?.slice(0, 7).replace('-', '.') ?? ''

function PublicationItem({ p }: { p: Publication }) {
  const { t } = useTranslation()
  const { siteOwner } = useLocalizedData()
  const mine = siteOwner.name.authorVariants
  return (
    <article className="rw-item">
      <h3>{p.title}</h3>
      <p className="rw-authors">
        {p.authors.map((a, i) => (
          <span key={a}>{i > 0 && ', '}<span className={mine.includes(a) ? 'rw-me' : undefined}>{a}{p.coFirstAuthors?.includes(a) && '*'}</span></span>
        ))}
      </p>
      {p.isCoFirst && <p className="rw-fine">{t('about.equalContribution')}</p>}
      <p className="rw-meta">{p.venue} · {p.year}{p.status === 'accepted' && ` · ${t('about.accepted')}`}</p>
      {p.featuredImage && <img src={withBase(p.featuredImage)} alt={p.featuredImageAlt ?? ''} loading="lazy" />}
      {p.summary && <p>{p.summary}</p>}
      {p.abstract && <details><summary>{t('world.details')}</summary><p>{p.abstract}</p></details>}
      <p className="rw-links">
        {LINKS.map(([key, label]) => p.links[key] && <a key={key} href={p.links[key]} target="_blank" rel="noopener noreferrer">{t(`about.${label}`)}</a>)}
      </p>
    </article>
  )
}

function Item({ item }: { item: PlaceItem }) {
  const { t } = useTranslation()
  const { siteOwner, siteConfig, research } = useLocalizedData()
  switch (item.kind) {
    case 'publication': return <PublicationItem p={item.data} />
    case 'project': {
      const p = item.data
      return (
        <article className="rw-item">
          <h3>{p.title}</h3>
          <p className="rw-meta">{[month(p.date), p.role && t(`projects.${p.role === 'tech-lead' ? 'techLead' : p.role}`)].filter(Boolean).join(' · ')}</p>
          {p.badge && <p className="rw-badge">{p.badge}</p>}
          <p>{p.summary}</p>
          {p.highlights && <ul>{p.highlights.map(h => <li key={h}>{h}</li>)}</ul>}
          <p className="rw-links">
            {p.link && <a href={p.link} target="_blank" rel="noopener noreferrer">{t('about.code')}</a>}
            {p.extraLinks?.map(l => <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer">{l.label}</a>)}
          </p>
        </article>
      )
    }
    case 'article': return (
      <article className="rw-item">
        <h3>{item.data.title}</h3>
        <p className="rw-meta">{item.data.date}</p>
        <p>{item.data.summary}</p>
        <p className="rw-links"><RouterLink to={`/articles/${item.data.slug}`}>{t('world.readPost')}</RouterLink></p>
      </article>
    )
    case 'experience': {
      const e = item.data
      return (
        <article className="rw-item">
          <h3>{e.title}</h3>
          <p className="rw-meta">{e.company} · {month(e.start)} - {e.end ? month(e.end) : t('experience.present')}</p>
          {e.summary && <p>{e.summary}</p>}
          {e.highlights.length > 0 && <ul>{e.highlights.map(h => <li key={h}>{h}</li>)}</ul>}
        </article>
      )
    }
    case 'reviewing': return <article className="rw-item"><h3>{t('world.reviewer')}</h3><p>{item.data.venue} · {item.data.role}</p></article>
    case 'education': return <article className="rw-item"><h3>{item.data.course}</h3><p className="rw-meta">{[item.data.institution, item.data.year].filter(Boolean).join(' · ')}</p></article>
    case 'award': return <article className="rw-item rw-award"><h3>{item.data.title}</h3><p className="rw-meta">{[item.data.date, item.data.org].filter(Boolean).join(' · ')}</p></article>
    case 'profile': return (
      <article className="rw-item">
        <h3>{siteOwner.name.display}</h3>
        <p>{siteConfig.tagline}</p>
        <ul>{research.currentResearch.map(r => <li key={r.lab}>{r.lab}: {r.focus}</li>)}</ul>
        <p className="rw-links">
          <a href={`mailto:${siteOwner.contact.email}`}>{siteOwner.contact.email}</a>
          <a href={siteOwner.social.googleScholar} target="_blank" rel="noopener noreferrer">{t('about.scholar')}</a>
          <a href={siteOwner.social.github} target="_blank" rel="noopener noreferrer">GitHub</a>
        </p>
      </article>
    )
  }
}

export default function PlaceCard({ place, onClose, focus }: { place: WorldPlace; onClose: () => void; focus: boolean }) {
  const { t } = useTranslation()
  const close = useRef<HTMLButtonElement>(null), body = useRef<HTMLDivElement>(null)
  useEffect(() => { body.current?.scrollTo(0, 0); if (focus) close.current?.focus() }, [place.id, focus])
  const routes = [...new Map(place.items.map(i => LIST_ROUTE[i.kind]).filter(r => r !== undefined).map(r => [r[0], r])).values()]
  return (
    <section className="rw-card" role="dialog" aria-label={place.label} data-place={place.id}>
      <header>
        <h2>{place.label}</h2>
        <button ref={close} type="button" className="rw-icon" onClick={onClose} aria-label={t('world.close')}><FaTimes /></button>
      </header>
      <div className="rw-card-body" ref={body}>
        {place.items.map((item, i) => <Item key={i} item={item} />)}
        {routes.length > 0 && <p className="rw-more">{routes.map(([to, key]) => <RouterLink key={to} to={to}>{t(`world.openList.${key}`)} →</RouterLink>)}</p>}
      </div>
    </section>
  )
}
