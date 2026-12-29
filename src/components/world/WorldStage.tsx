import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { FaCompress, FaExpand, FaMinus, FaPlus, FaRegEye, FaRegMap, FaTimes } from 'react-icons/fa'
import { placeSheets, type WorldPlace } from '@/data/world'
import { ARM_PLACE, World, type Speaker, type WorldEvent } from '@/world/engine'
import { STYLES, type StationStyle } from '@/world/stations'
import { LAYERS, type Layer } from '@/world/vision'
import PlaceCard from './PlaceCard'

interface Props {
  places: WorldPlace[]
  owner: string
  root: RefObject<HTMLElement>
  night: boolean
  vision: boolean
  setVision: (f: (v: boolean) => boolean) => void
  expanded: boolean
  setExpanded: (v: boolean) => void
  onReady: () => void
  onClose: (close: boolean) => void
  onFail: () => void
}
declare global { interface Window { __world?: World } }

const SPEAKERS: Speaker[] = ['guide', 'cart']
type Bubble = { key: string; place?: string } | null

export default function WorldStage({ places, owner, root, night, vision, setVision, expanded, setExpanded, onReady, onClose, onFail }: Props) {
  const { t } = useTranslation()
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<World | null>(null)
  const [ready, setReady] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [going, setGoing] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [visited, setVisited] = useState<Set<string>>(new Set())
  const [bubbles, setBubbles] = useState<Record<Speaker, Bubble>>({ guide: null, cart: null })
  const [placed, setPlaced] = useState(0)
  const [goals, setGoals] = useState(0)
  const [layers, setLayers] = useState<Record<Layer, boolean>>(() => Object.fromEntries(LAYERS.map(l => [l, true])) as Record<Layer, boolean>)
  const [tip, setTip] = useState(true)
  const timers = useRef<Partial<Record<Speaker, number>>>({})
  const byKeyboard = useRef(false)
  const nightNow = useRef(night)
  const callbacks = useRef({ onReady, onClose, onFail })
  callbacks.current = { onReady, onClose, onFail }
  const touch = useMemo(() => matchMedia('(pointer: coarse)').matches, [])
  // The scene is built once per visit; a language switch only repaints its screens and posters.
  const stations = useMemo(() => places.filter(p => p.style in STYLES).map(p => ({ id: p.id, style: p.style as StationStyle, color: p.color, plot: p.plot, sheets: placeSheets(p, owner, places) })), [places, owner])
  const scene = useRef(stations)

  const speak = useCallback((who: Speaker, b: Bubble, ms = 5200) => {
    clearTimeout(timers.current[who])
    setBubbles(old => ({ ...old, [who]: b }))
    if (b) timers.current[who] = setTimeout(() => setBubbles(old => ({ ...old, [who]: null })), ms) as unknown as number
  }, [])

  useEffect(() => {
    if (!host.current) return
    let world: World | null = null
    let alive = true
    const onEvent = (e: WorldEvent) => {
      if (!alive) return
      if (e.type === 'ready') { setReady(true); callbacks.current.onReady() }
      if (e.type === 'lost') callbacks.current.onFail()
      if (e.type === 'say') speak(e.who, e.key ? { key: e.key, place: e.place } : null)
      if (e.type === 'going') { setGoing(e.place); setTip(false) }
      if (e.type === 'arrive') { setGoing(null); setOpen(e.place); setVisited(v => new Set(v).add(e.place)) }
      if (e.type === 'close') callbacks.current.onClose(e.on)
      if (e.type === 'hover') setHover(e.place)
      if (e.type === 'placed') setPlaced(e.count)
      if (e.type === 'goal') setGoals(e.count)
      if (e.type === 'tap' && e.what === 'cart') speak('cart', { key: 'cart' }, 7000)
    }
    const forced = new URLSearchParams(location.search).get('tier')
    // Render only while the hero is on screen and the tab is visible.
    let onScreen = true, warm = false
    const sync = () => { if (!world) return; if (warm && onScreen && !document.hidden) world.start(); else world.stop() }
    const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; sync() }, { threshold: 0.02, rootMargin: '-80px 0px 0px 0px' })
    io.observe(host.current)
    document.addEventListener('visibilitychange', sync)
    void (async () => {
      try {
        const w = await World.create(host.current!, scene.current, onEvent, forced === null ? undefined : Number(forced))
        if (!alive) { w.dispose(); return }
        engine.current = world = w
        w.setNight(nightNow.current, true)
        if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug3d')) window.__world = w
        await w.warmUp()
        if (alive) { warm = true; sync() }
      } catch (error) {
        console.warn('3D scene unavailable', error)
        if (alive) callbacks.current.onFail()
      }
    })()
    const running = timers.current
    return () => {
      alive = false
      io.disconnect()
      document.removeEventListener('visibilitychange', sync)
      Object.values(running).forEach(clearTimeout)
      world?.dispose()
      engine.current = null
      delete window.__world
    }
  }, [speak])

  useEffect(() => { engine.current?.setVision(vision) }, [vision])
  useEffect(() => { nightNow.current = night; engine.current?.setNight(night) }, [night])
  useEffect(() => { if (scene.current !== stations) { scene.current = stations; engine.current?.setSheets(stations) } }, [stations, ready])
  useEffect(() => { if (engine.current) engine.current.layers = layers }, [layers])
  useEffect(() => { if (engine.current) engine.current.detectionNames = { cart: t('world.det.cart'), dog: t('world.det.dog'), duck: t('world.det.duck'), crate: t('world.det.crate'), block: t('world.det.block'), ball: t('world.det.ball') } }, [t, ready])
  useEffect(() => {
    engine.current?.setExpanded(expanded)
    document.documentElement.style.overflow = expanded ? 'hidden' : ''
    return () => { document.documentElement.style.overflow = '' }
  }, [expanded])

  const visit = (id: string) => {
    setOpen(null)
    if (id !== ARM_PLACE && !scene.current.some(p => p.id === id)) { setOpen(id); return }
    engine.current?.visit(id)
  }
  const close = useCallback(() => { setOpen(null); setGoing(null); engine.current?.leave() }, [])
  const showNow = () => {
    if (!going) return
    engine.current?.reveal(going)
    setOpen(going)
    setVisited(v => new Set(v).add(going))
    setGoing(null)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.key === 'Escape') { if (open || going) close(); else if (expanded) setExpanded(false); return }
      if (e.code !== 'Space' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || el.closest('input,textarea,select,button,a,summary,video,[contenteditable],[role=dialog]')) return
      const r = root.current?.getBoundingClientRect()
      if (!r || (!expanded && Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) < r.height * 0.5)) return
      e.preventDefault()
      setVision(v => !v)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [open, going, expanded, close, root, setExpanded, setVision])

  const anchor = (id: string) => (el: HTMLElement | null) => engine.current?.setAnchor(id, el)
  const label = (id?: string) => (id === ARM_PLACE ? t('world.arm') : places.find(p => p.id === id)?.label ?? '')
  const card = places.find(p => p.id === open), total = places.length + 1

  return (
    <div className="rw-stage" onClickCapture={e => {
      byKeyboard.current = e.detail === 0
      // Keep Space free for robot vision after a mouse click on a control.
      if (e.detail > 0) requestAnimationFrame(() => { if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur() })
    }}>
      <div ref={host} className="rw-canvas" />
      {ready && (
        <>
          <div className={`rw-labels${open || going ? ' rw-quiet' : ''}`} role="group" aria-label={t('world.places')}>
            {places.map(p => scene.current.some(s => s.id === p.id) && (
              <button key={p.id} ref={anchor(`place:${p.id}`)} type="button" data-label={p.id} className={`rw-label${hover === p.id || going === p.id ? ' rw-on' : ''}${visited.has(p.id) ? ' rw-seen' : ''}`} onClick={() => visit(p.id)}><span>{p.label}</span></button>
            ))}
            <button ref={anchor(ARM_PLACE)} type="button" data-label={ARM_PLACE} className={`rw-label rw-label-arm${hover === ARM_PLACE || going === ARM_PLACE ? ' rw-on' : ''}${visited.has(ARM_PLACE) ? ' rw-seen' : ''}`} onClick={() => visit(ARM_PLACE)}><span>{t('world.arm')}</span></button>
          </div>
          {SPEAKERS.map(who => (
            <div key={who} ref={anchor(who)} className="rw-anchor" aria-live={who === 'guide' ? 'polite' : undefined}>
              {bubbles[who] && bubbles[who]!.key !== 'cart' && !(bubbles[who]!.key === 'here' && touch) && !(who === 'guide' && bubbles.cart && bubbles.guide!.key === 'hello') && (
                <div className={`rw-bubble rw-from-${who}`}>
                  {t(`world.say.${bubbles[who]!.key}`, { place: label(bubbles[who]!.place) })}
                </div>
              )}
            </div>
          ))}
          <div aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <span key={i} ref={anchor(`det:${i}`)} className="rw-det" />)}</div>

          {vision && (
            <div className="rw-readout" aria-hidden="true">
              <b ref={anchor('state')} className="rw-state" />
              {Array.from({ length: 6 }, (_, i) => <span key={i}>J{i + 1}<b ref={anchor(`q:${i}`)} /></span>)}
            </div>
          )}
          {vision && (
            <div className="rw-vision">
              <div className="rw-pip" ref={el => { if (engine.current) engine.current.pip = el }}><span>{t('world.headCam')}</span></div>
              <div className="rw-layers">
                {LAYERS.map(l => <button key={l} type="button" data-layer={l} aria-pressed={layers[l]} onClick={() => { if (l === 'joints' && engine.current) engine.current.jointsAsked = true; setLayers(o => ({ ...o, [l]: !o[l] })) }}>{t(`world.layers.${l}`)}</button>)}
              </div>
            </div>
          )}

          <div className="rw-dock">
            <button type="button" className="rw-eye" aria-pressed={vision} onClick={() => setVision(v => !v)}><FaRegEye /> {vision ? t('world.visionOff') : t('world.vision')}{!touch && <kbd>{t('world.space')}</kbd>}</button>
            <div className="rw-tools">
              <button type="button" className="rw-icon" onClick={() => engine.current?.zoom(0.8)} aria-label={t('world.zoomIn')} title={t('world.zoomIn')}><FaPlus /></button>
              <button type="button" className="rw-icon" onClick={() => engine.current?.zoom(1.25)} aria-label={t('world.zoomOut')} title={t('world.zoomOut')}><FaMinus /></button>
              <button type="button" className="rw-icon" onClick={() => engine.current?.overview()} aria-label={t('world.overview')} title={t('world.overview')}><FaRegMap /></button>
              <button type="button" className="rw-icon" onClick={() => setExpanded(!expanded)} aria-label={t(expanded ? 'world.collapse' : 'world.expand')} title={t(expanded ? 'world.collapse' : 'world.expand')}>{expanded ? <FaCompress /> : <FaExpand />}</button>
            </div>
          </div>
          <div className="rw-foot">
            {(visited.size > 0 || goals > 0) && <p className="rw-count">{[visited.size > 0 && t('world.visited', { n: visited.size, total }), goals > 0 && t('world.goals', { n: goals })].filter(Boolean).join(' · ')}</p>}
            {tip && !visited.size && <p className="rw-tip">{t(touch ? 'world.tipTouch' : 'world.tip')}</p>}
            <p className="rw-note">{t('world.note')}</p>
          </div>

          {going && <div className="rw-going" role="status">{t('world.going', { place: label(going) })}<button type="button" onClick={showNow}>{t('world.showNow')}</button></div>}
          {!going && !open && bubbles.cart?.key === 'cart' && <div className="rw-going">{t('world.say.cart')}<button type="button" onClick={() => { engine.current?.blockCart(); speak('cart', null) }}>{t('world.blockCart')}</button></div>}
          {card && <PlaceCard place={card} onClose={close} focus={byKeyboard.current} />}
          {open === ARM_PLACE && (
            <section className="rw-card rw-card-small" role="dialog" aria-label={t('world.arm')} data-place={ARM_PLACE}>
              <header><h2>{t('world.armTitle')}</h2><button type="button" className="rw-icon" onClick={close} aria-label={t('world.close')}><FaTimes /></button></header>
              <div className="rw-card-body"><p>{t('world.armBody')}</p><p className="rw-meta" data-placed={placed}>{t('world.armCount', { n: placed })}</p><button type="button" className="rw-stack" onClick={() => engine.current?.stack()}>{t('world.stack')}</button></div>
            </section>
          )}
        </>
      )}
    </div>
  )
}
