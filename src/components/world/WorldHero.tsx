import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link as RouterLink } from 'react-router-dom'
import { useColorMode } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { FaChevronDown, FaEnvelope, FaGithub } from 'react-icons/fa'
import { SiGooglescholar } from 'react-icons/si'
import { useLocalizedData } from '@/hooks/useLocalizedData'
import { getWorld } from '@/data/world'
import { withBase } from '@/utils/asset'
import PlaceCard from './PlaceCard'
import './world.css'

// three.js and the scene live in their own chunk and load after the page is usable.
const WorldStage = lazy(() => import('./WorldStage'))

const hasWebGL = () => {
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return Boolean(gl)
  } catch { return false }
}

class Guard extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onError() }
  render() { return this.state.failed ? null : this.props.children }
}

export default function WorldHero() {
  const { t, i18n } = useTranslation()
  const { siteOwner, siteConfig } = useLocalizedData()
  const world = useMemo(() => getWorld(i18n.language), [i18n.language])
  const { colorMode } = useColorMode()
  const root = useRef<HTMLElement>(null)
  const [mode, setMode] = useState<'wait' | 'ask' | '3d' | 'still'>('wait')
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const [card, setCard] = useState<string | null>(null)
  const [vision, setVision] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [near, setNear] = useState(false)

  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let idle = 0, timer = 0
    const decide = () => {
      if (motion.matches || !hasWebGL()) { setMode('still'); setReady(false); setExpanded(false); setVision(false); return }
      if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) { setMode('ask'); return }
      // Let the ordinary page finish first.
      if ('requestIdleCallback' in window) idle = requestIdleCallback(() => setMode('3d'), { timeout: 1500 })
      else timer = setTimeout(() => setMode('3d'), 300) as unknown as number
    }
    if (document.readyState === 'complete') decide()
    else addEventListener('load', decide, { once: true })
    motion.addEventListener('change', decide)
    return () => {
      removeEventListener('load', decide)
      motion.removeEventListener('change', decide)
      if (idle) cancelIdleCallback(idle)
      clearTimeout(timer)
    }
  }, [])
  // The site's bar goes dark together with robot vision, while the hero is under it.
  useEffect(() => {
    const el = root.current, html = document.documentElement
    if (!vision || !el) return
    const io = new IntersectionObserver(([e]) => { html.toggleAttribute('data-hero-vision', e.isIntersecting) }, { rootMargin: '-80px 0px 0px 0px' })
    io.observe(el)
    return () => { io.disconnect(); html.removeAttribute('data-hero-vision') }
  }, [vision])
  const fail = useCallback(() => { setFailed(true); setMode('still'); setReady(false); setExpanded(false); setVision(false) }, [])
  const toContent = () => {
    setExpanded(false)
    requestAnimationFrame(() => {
      const el = root.current
      if (el) scrollTo({ top: el.offsetTop + el.offsetHeight - (document.querySelector('nav')?.clientHeight ?? 0), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    })
  }

  const still = mode === 'still', place = world.places.find(p => p.id === card)
  return (
    <section ref={root} className={`rw${vision ? ' rw-dark' : ''}${expanded ? ' rw-expanded' : ''}${ready ? ' rw-ready' : ''}${near && ready ? ' rw-near' : ''}`} aria-label={t('world.region')} data-mode={mode}>
      <picture className="rw-poster">
        <source media="(max-width: 767px)" srcSet={withBase('/media/world/poster-mobile.webp')} />
        <img src={withBase('/media/world/poster.webp')} alt="" />
      </picture>
      {mode === '3d' && (
        <Guard onError={fail}>
          <Suspense fallback={null}>
            <WorldStage places={world.places} owner={siteOwner.name.display} root={root} night={colorMode === 'dark'} vision={vision} setVision={setVision} expanded={expanded} setExpanded={setExpanded} onReady={() => setReady(true)} onClose={setNear} onFail={fail} />
          </Suspense>
        </Guard>
      )}

      <div className="rw-id">
        <p className="rw-name">{siteOwner.name.display}</p>
        <p className="rw-headline">{world.headline}</p>
        <p className="rw-tagline">{siteConfig.tagline}</p>
        <nav className="rw-cta" aria-label={siteOwner.name.display}>
          <RouterLink className="rw-primary" to="/publications">{t('world.papers')}</RouterLink>
          <RouterLink to="/experience">{t('world.resume')}</RouterLink>
          <RouterLink to="/articles">{t('world.blog')}</RouterLink>
          <span className="rw-social">
            <a href={`mailto:${siteOwner.contact.email}`} aria-label="Email" title="Email"><FaEnvelope /></a>
            <a href={siteOwner.social.googleScholar} target="_blank" rel="noopener noreferrer" aria-label="Google Scholar" title="Google Scholar"><SiGooglescholar /></a>
            <a href={siteOwner.social.github} target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub"><FaGithub /></a>
          </span>
        </nav>
      </div>

      {!expanded && <button type="button" className="rw-scroll" onClick={toContent}><span className="rw-wide">{t('world.scroll')}</span><span className="rw-narrow">{t('world.scrollShort')}</span> <FaChevronDown /></button>}
      {(mode === 'wait' || (mode === '3d' && !ready)) && <p className="rw-status" role="status">{t('world.loading')}</p>}
      {mode === 'ask' && <button type="button" className="rw-status rw-load" onClick={() => setMode('3d')}>{t('world.load')}</button>}
      {still && (
        <div className="rw-still">
          <p>{failed ? t('world.failed') : t('world.still')}</p>
          <div className="rw-strip" role="group" aria-label={t('world.places')}>
            {world.places.map(p => <button key={p.id} type="button" aria-pressed={card === p.id} onClick={() => setCard(card === p.id ? null : p.id)}>{p.label}</button>)}
          </div>
        </div>
      )}
      {still && place && <PlaceCard place={place} onClose={() => setCard(null)} focus={false} />}
    </section>
  )
}
