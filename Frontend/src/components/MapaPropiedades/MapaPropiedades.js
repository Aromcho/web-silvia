'use client'

// Mapa (/mapa): todas las propiedades disponibles en un mapa, para que los clientes las ubiquen.
// Sección propia del menú, armada como la de Videos (mismo encabezado verde y misma barra de filtros).
// Pines con el precio, grupos al alejar y una tarjeta con fotos, datos, la ficha y WhatsApp.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  FaBath,
  FaBed,
  FaChevronLeft,
  FaChevronRight,
  FaList,
  FaMapMarkedAlt,
  FaMapMarkerAlt,
  FaRulerCombined,
  FaSearch,
  FaTimes,
  FaUsers,
  FaWater,
  FaWhatsapp,
} from 'react-icons/fa'
import { getPropertiesForMap } from '../../services/propertyService'
import { getNextWhatsAppAgent, logWhatsAppClick } from '../../services/whatsappService'
import {
  CONSULTAR_PRECIO,
  formatDistanceToSea,
  formatOperationPrice,
  formatPropertyLocation,
  isOperationPriceHidden,
  isPlaceholderPrice,
  normalizeCurrency,
  tidyPlaceName,
} from '../../helpers/index.js'
import {
  MAP_STYLE,
  ZONE_CENTER,
  ZONE_ZOOM,
  TYPE_LABELS,
  coordsOf,
  iconSvg,
  loadMaplibre,
  shortMoney,
  typeKey,
} from './mapaMotor'
import '../../app/lotes-terrenos/page.css'
import '../Videoteca/Videoteca.css'
import './MapaPropiedades.css'

const SITE = 'https://www.silviafernandezpropiedades.com.ar'
const FALLBACK_PHONE = '5492255626092'
const SALE_COLOR = '#00815c'
const RENT_COLOR = '#0f6fb5'

const TABS = [
  { key: 'todas', label: 'Todas' },
  { key: 'venta', label: 'Venta' },
  { key: 'temporario', label: 'Temporario' },
  { key: 'anual', label: 'Alquiler anual' },
]

const TYPE_FILTERS = [
  { key: 'casa', label: 'Casas' },
  { key: 'depto', label: 'Departamentos' },
  { key: 'lote', label: 'Lotes y terrenos' },
  { key: 'complejo', label: 'Complejos' },
  { key: 'local', label: 'Locales' },
]

const norm = (value) => String(value ?? '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').trim()

const operationKind = (op) => {
  const t = norm(op?.operation_type)
  if (t.includes('temporar') || t.includes('temporal')) return 'temporario'
  if (t.includes('alquiler') || t === 'rent') return 'anual'
  if (t.includes('venta') || t === 'sale' || op?.operation_id === 1) return 'venta'
  return ''
}

const placeOf = (property) => tidyPlaceName(property?.location?.name || property?.address?.city || '')

const positive = (...values) => {
  for (const value of values) {
    const n = Number(String(value ?? '').replace(',', '.'))
    if (Number.isFinite(n) && n > 0) return n
  }
  return null
}

const formatNumber = (n) => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 })

// La operación que manda en el pin y la tarjeta: la de la pestaña elegida, o la venta, o la primera
const operationFor = (property, tab) => {
  const ops = Array.isArray(property.operations) ? property.operations : []
  if (tab !== 'todas') {
    const match = ops.find((op) => operationKind(op) === tab)
    if (match) return match
  }
  return ops.find((op) => operationKind(op) === 'venta') || ops[0] || null
}

// Texto corto del pin: precio si se muestra; si no, la capacidad (temporario) o el tipo
const pillLabel = (entry, op) => {
  const { property } = entry
  if (property.status === 'reservada') return 'Reservada'
  if (op && !isOperationPriceHidden(op)) {
    const price = op.prices?.[0] || {}
    if (!isPlaceholderPrice(op, price.price, price.currency)) {
      return shortMoney(price.price, normalizeCurrency(price.currency))
    }
  }
  if (operationKind(op) === 'temporario' && property.guests_capacity > 0) return `${property.guests_capacity} pers.`
  return TYPE_LABELS[entry.type]
}

const whatsappTitle = (property) => property.publication_title || `la propiedad #${property.id}`

function buildEntries(items) {
  return items
    .map((property) => {
      const coords = coordsOf(property)
      if (!coords) return null
      const kinds = new Set((property.operations || []).map(operationKind).filter(Boolean))
      return {
        id: String(property.id),
        property,
        coords,
        kinds,
        type: typeKey(property),
        place: placeOf(property),
        search: norm(`${property.publication_title} ${placeOf(property)} ${property.type?.name} ${property.id}`),
      }
    })
    .filter(Boolean)
}

// Un pin por ubicación: complejos y edificios con varias unidades comparten el mismo punto
function buildGeojson(entries, tab) {
  const groups = new Map()
  entries.forEach((entry) => {
    const key = `${entry.coords.lat.toFixed(5)},${entry.coords.lng.toFixed(5)}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(entry)
  })
  const features = []
  groups.forEach((list, key) => {
    const first = list[0]
    const op = operationFor(first.property, tab)
    const rent = operationKind(op) === 'temporario' || operationKind(op) === 'anual'
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [first.coords.lng, first.coords.lat] },
      properties: {
        key,
        ids: list.map((entry) => entry.id).join(','),
        count: list.length,
        label: list.length > 1 ? `${list.length} unidades` : pillLabel(first, op),
        type: first.type,
        rent: rent ? 1 : 0,
        reserved: list.length === 1 && first.property.status === 'reservada' ? 1 : 0,
      },
    })
  })
  return { type: 'FeatureCollection', features }
}

function makePill(props) {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = `mp-pill${props.rent ? ' is-rent' : ''}${props.reserved ? ' is-reserved' : ''}`
  el.innerHTML = iconSvg(props.type)
  const text = document.createElement('span')
  text.textContent = props.label
  el.appendChild(text)
  el.setAttribute('aria-label', props.count > 1 ? `${props.count} propiedades en este lugar` : `Ver ${props.label}`)
  return el
}

function makeCluster(count) {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = 'mp-cluster'
  const size = count < 10 ? 38 : count < 30 ? 46 : 54
  el.style.width = `${size}px`
  el.style.height = `${size}px`
  el.textContent = String(count)
  el.setAttribute('aria-label', `${count} propiedades, acercar`)
  return el
}

export default function MapaPropiedades() {
  const [state, setState] = useState({ loading: true, error: false, items: [] })
  const [tab, setTab] = useState('todas')
  const [type, setType] = useState('')
  const [place, setPlace] = useState('')
  const [query, setQuery] = useState('')
  const [selectedIds, setSelectedIds] = useState(null) // ids del pin elegido (varios si es un complejo)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [hoverId, setHoverId] = useState(null)
  const [bounds, setBounds] = useState(null) // «Buscar en esta zona»
  const [moved, setMoved] = useState(false)
  const [mapReady, setMapReady] = useState(false)
  const [mapError, setMapError] = useState(false)
  const [mobileList, setMobileList] = useState(false)

  const mapEl = useRef(null)
  const mapRef = useRef(null)
  const markersRef = useRef(new Map())
  const cardRef = useRef(null)
  const carouselRef = useRef(null)
  const selectRef = useRef(null)
  const fittedRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    getPropertiesForMap()
      .then((data) => { if (!cancelled) setState({ loading: false, error: false, items: Array.isArray(data) ? data : [] }) })
      .catch(() => { if (!cancelled) setState({ loading: false, error: true, items: [] }) })
    return () => { cancelled = true }
  }, [])

  const entries = useMemo(() => buildEntries(state.items), [state.items])

  const counts = useMemo(() => {
    const c = { todas: entries.length, venta: 0, temporario: 0, anual: 0 }
    entries.forEach(({ kinds }) => kinds.forEach((k) => { c[k] += 1 }))
    return c
  }, [entries])

  const byTab = useMemo(
    () => entries.filter(({ kinds }) => tab === 'todas' || kinds.has(tab)),
    [entries, tab],
  )

  const places = useMemo(() => {
    const map = new Map()
    byTab.forEach(({ place: p }) => { if (p) map.set(p, (map.get(p) || 0) + 1) })
    return [...map.entries()].sort((a, b) => b[1] - a[1])
  }, [byTab])

  const types = useMemo(() => {
    const present = new Map()
    byTab.forEach(({ type: t }) => present.set(t, (present.get(t) || 0) + 1))
    return TYPE_FILTERS.filter((t) => present.has(t.key)).map((t) => ({ ...t, count: present.get(t.key) }))
  }, [byTab])

  useEffect(() => { if (place && !places.some(([p]) => p === place)) setPlace('') }, [places, place])
  useEffect(() => { if (type && !types.some((t) => t.key === type)) setType('') }, [types, type])

  // Lo que va en el mapa (filtros) y lo que va en la lista (filtros + zona del mapa, si se pidió)
  const filtered = useMemo(() => {
    const q = norm(query).replace(/^#/, '')
    return byTab.filter((entry) => {
      if (type && entry.type !== type) return false
      if (place && entry.place !== place) return false
      if (!q) return true
      if (/^\d+$/.test(q)) return entry.id.includes(q)
      return entry.search.includes(q)
    })
  }, [byTab, type, place, query])

  const listed = useMemo(() => {
    if (!bounds) return filtered
    const [[w, s], [e, n]] = bounds
    return filtered.filter(({ coords }) => coords.lng >= w && coords.lng <= e && coords.lat >= s && coords.lat <= n)
  }, [filtered, bounds])

  const byId = useMemo(() => new Map(entries.map((entry) => [entry.id, entry])), [entries])
  const selected = useMemo(
    () => (selectedIds || []).map((id) => byId.get(id)).filter(Boolean),
    [selectedIds, byId],
  )
  const current = selected[Math.min(selectedIndex, Math.max(selected.length - 1, 0))] || null

  // Si un filtro deja afuera lo elegido, se cierra la tarjeta
  useEffect(() => {
    if (!selectedIds) return
    const visible = new Set(filtered.map((entry) => entry.id))
    if (!selectedIds.some((id) => visible.has(id))) setSelectedIds(null)
  }, [filtered, selectedIds])

  // Al cambiar los filtros, la zona del mapa vuelve a «todas»
  useEffect(() => { setBounds(null); setMoved(false) }, [tab, type, place, query])

  const select = useCallback((ids, { fly = false } = {}) => {
    setSelectedIds(ids)
    setSelectedIndex(0)
    const map = mapRef.current
    const entry = ids && byId.get(ids[0])
    if (fly && map && entry) {
      map.easeTo({ center: [entry.coords.lng, entry.coords.lat], zoom: Math.max(map.getZoom(), 15), duration: 600 })
    }
  }, [byId])
  selectRef.current = select

  // ── El mapa ────────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    let map = null
    let cancelled = false
    loadMaplibre()
      .then((maplibregl) => {
        if (cancelled || !mapEl.current) return
        map = new maplibregl.Map({
          container: mapEl.current,
          style: MAP_STYLE,
          center: ZONE_CENTER,
          zoom: ZONE_ZOOM,
          minZoom: 9,
          maxZoom: 18.5,
          attributionControl: { compact: true },
          cooperativeGestures: false,
          dragRotate: false,
          pitchWithRotate: false,
        })
        map.touchZoomRotate.disableRotation()
        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
        map.addControl(new maplibregl.GeolocateControl({ trackUserLocation: false, showAccuracyCircle: false }), 'top-right')
        map.addControl(new maplibregl.FullscreenControl(), 'top-right')
        mapRef.current = map
        map.on('load', () => {
          map.addSource('props', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
            cluster: true,
            clusterRadius: 48,
            clusterMaxZoom: 14,
          })
          // Capa invisible: hace falta para que la fuente se procese y se pueda consultar
          map.addLayer({ id: 'props-hit', type: 'circle', source: 'props', paint: { 'circle-radius': 0, 'circle-opacity': 0 } })
          setMapReady(true)
        })
        map.on('dragstart', () => setMoved(true))
        map.on('zoomstart', (ev) => { if (ev.originalEvent) setMoved(true) })
        map.on('click', (ev) => {
          if (ev.originalEvent?.target === map.getCanvas()) setSelectedIds(null)
        })
        map.on('error', (ev) => {
          // Un mosaico suelto que falla no es motivo para avisar; el estilo entero sí
          if (ev?.error && !ev.sourceId && !map.isStyleLoaded()) {
            console.error('[mapa]', ev.error)
            setMapError(String(ev.error?.message || ev.error))
          }
        })
      })
      .catch((err) => {
        console.error('[mapa]', err)
        if (!cancelled) setMapError(String(err?.message || err || 'error'))
      })
    return () => {
      cancelled = true
      markersRef.current.forEach((marker) => marker.remove())
      markersRef.current = new Map()
      if (map) map.remove()
      mapRef.current = null
    }
  }, [])

  // Datos del mapa: cambian con los filtros
  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map) return
    const source = map.getSource('props')
    if (!source) return
    source.setData(buildGeojson(filtered, tab))
    // Primera vez con datos: se encuadran todas las propiedades
    if (!fittedRef.current && filtered.length > 0) {
      fittedRef.current = true
      // Se encuadra donde está la mayoría (sin las pocas que quedan lejos, que alejarían todo el mapa)
      const lngs = filtered.map((entry) => entry.coords.lng).sort((a, b) => a - b)
      const lats = filtered.map((entry) => entry.coords.lat).sort((a, b) => a - b)
      const at = (list, q) => list[Math.min(list.length - 1, Math.max(0, Math.round((list.length - 1) * q)))]
      const cut = filtered.length >= 20 ? 0.05 : 0
      map.fitBounds([[at(lngs, cut), at(lats, cut)], [at(lngs, 1 - cut), at(lats, 1 - cut)]], {
        padding: 50, maxZoom: 14, duration: 0,
      })
    }
  }, [filtered, tab, mapReady])

  // Pines y grupos como HTML (píldoras con precio), sincronizados con lo que hay en pantalla
  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map) return undefined
    const maplibregl = window.maplibregl
    let frame = 0

    const sync = () => {
      frame = 0
      if (!map.getSource('props')) return
      const next = new Map()
      const features = map.querySourceFeatures('props')
      features.forEach((feature) => {
        const p = feature.properties
        const id = p.cluster ? `c-${p.cluster_id}-${p.point_count}` : `p-${p.key}|${p.label}|${p.rent}|${p.reserved}|${p.ids}`
        if (next.has(id)) return
        let marker = markersRef.current.get(id)
        if (!marker) {
          const el = p.cluster ? makeCluster(p.point_count) : makePill(p)
          if (p.cluster) {
            el.addEventListener('click', (ev) => {
              ev.stopPropagation()
              map.getSource('props').getClusterExpansionZoom(p.cluster_id)
                .then((zoom) => map.easeTo({ center: feature.geometry.coordinates, zoom: Math.min(zoom + 0.3, 17) }))
                .catch(() => map.easeTo({ center: feature.geometry.coordinates, zoom: map.getZoom() + 2 }))
            })
          } else {
            el.dataset.ids = p.ids
            el.addEventListener('click', (ev) => {
              ev.stopPropagation()
              selectRef.current(String(el.dataset.ids).split(','))
            })
          }
          marker = new maplibregl.Marker({ element: el, anchor: p.cluster ? 'center' : 'bottom' })
            .setLngLat(feature.geometry.coordinates)
            .addTo(map)
        }
        next.set(id, marker)
      })
      markersRef.current.forEach((marker, id) => { if (!next.has(id)) marker.remove() })
      markersRef.current = next
      // El estado (elegido / resaltado) se pinta en otro efecto, que escucha este evento
      map.fire('mp:markers')
    }

    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(sync) }
    map.on('render', schedule)
    map.on('sourcedata', schedule)
    schedule()
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      map.off('render', schedule)
      map.off('sourcedata', schedule)
    }
  }, [mapReady])

  // Píldora elegida y resaltada (al pasar por una tarjeta de la lista)
  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map) return undefined
    const paint = () => {
      const chosen = new Set(selectedIds || [])
      markersRef.current.forEach((marker) => {
        const el = marker.getElement()
        const ids = String(el.dataset.ids || '').split(',')
        const isChosen = ids.some((id) => chosen.has(id))
        const isHover = hoverId && ids.includes(hoverId)
        el.classList.toggle('is-active', isChosen)
        el.classList.toggle('is-hover', Boolean(isHover))
      })
    }
    paint()
    map.on('mp:markers', paint)
    return () => { map.off('mp:markers', paint) }
  }, [mapReady, selectedIds, hoverId])

  // Tarjeta flotante (compu): sigue al pin mientras se mueve el mapa
  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map || !current) return undefined
    const place = () => {
      const card = cardRef.current
      if (!card) return
      const point = map.project([current.coords.lng, current.coords.lat])
      const { clientWidth: w, clientHeight: h } = map.getContainer()
      const cw = card.offsetWidth
      const ch = card.offsetHeight
      let x = point.x - cw / 2
      let y = point.y - ch - 46
      if (y < 12) y = point.y + 18
      x = Math.max(12, Math.min(x, w - cw - 12))
      y = Math.max(12, Math.min(y, h - ch - 12))
      card.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
    }
    place()
    map.on('move', place)
    const ro = new ResizeObserver(place)
    if (cardRef.current) ro.observe(cardRef.current)
    return () => { map.off('move', place); ro.disconnect() }
  }, [mapReady, current])

  // Celular: el carrusel de abajo sigue al pin elegido
  useEffect(() => {
    if (!current || !carouselRef.current) return
    const card = carouselRef.current.querySelector(`[data-id="${current.id}"]`)
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
  }, [current])

  const onCarouselScroll = useCallback(() => {
    const box = carouselRef.current
    if (!box) return
    window.clearTimeout(box._t)
    box._t = window.setTimeout(() => {
      const mid = box.scrollLeft + box.clientWidth / 2
      let best = null
      box.querySelectorAll('[data-id]').forEach((card) => {
        const center = card.offsetLeft + card.offsetWidth / 2
        if (!best || Math.abs(center - mid) < best.d) best = { d: Math.abs(center - mid), id: card.dataset.id }
      })
      if (best && (!selectedIds || selectedIds[0] !== best.id)) select([best.id], { fly: true })
    }, 140)
  }, [select, selectedIds])

  const searchHere = () => {
    const map = mapRef.current
    if (!map) return
    const b = map.getBounds()
    setBounds([[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]])
    setMoved(false)
  }

  const openWhatsApp = async (property) => {
    const op = operationFor(property, tab)
    const rotation = operationKind(op) === 'venta' ? undefined : 'alquiler'
    const agent = await getNextWhatsAppAgent(rotation)
    const phone = agent?.phone || FALLBACK_PHONE
    const title = whatsappTitle(property)
    logWhatsAppClick({
      name: agent?.name,
      phone,
      source: 'mapa',
      propertyId: String(property.id),
      propertyTitle: title,
      assigned: Boolean(agent),
      op: rotation,
    })
    const text = `Hola, me interesa esta propiedad: ${title}\n\n${SITE}/propiedad/${property.id}`
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
  }

  const resultsLabel = state.loading
    ? 'Cargando propiedades…'
    : `${listed.length} ${listed.length === 1 ? 'propiedad' : 'propiedades'}${bounds ? ' en esta zona del mapa' : ' en el mapa'}`

  return (
    <div className="vt-page mp-page">
      <div className="page-hero page-hero--with-panel">
        <div className="container">
          <h1>Mapa de propiedades</h1>
          <p>Ubicá cada propiedad en Mar Azul, Mar de las Pampas y la zona</p>
        </div>
      </div>

      <section className="vt-container vt-body mp-body">
        <div className="vt-toolbar mp-toolbar">
          <div className="vt-tabs" role="tablist" aria-label="Tipo de operación">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                className={`vt-tab${tab === t.key ? ' is-active' : ''}`}
                onClick={() => setTab(t.key)}
              >
                {t.label}
                <span className="vt-tab-count">{counts[t.key] || 0}</span>
              </button>
            ))}
          </div>
          <div className="vt-filters mp-filters">
            <label className="vt-field">
              <FaMapMarkedAlt aria-hidden="true" />
              <select value={type} onChange={(ev) => setType(ev.target.value)} aria-label="Tipo de propiedad">
                <option value="">Todos los tipos</option>
                {types.map((t) => (
                  <option key={t.key} value={t.key}>{t.label} ({t.count})</option>
                ))}
              </select>
            </label>
            <label className="vt-field">
              <FaMapMarkerAlt aria-hidden="true" />
              <select value={place} onChange={(ev) => setPlace(ev.target.value)} aria-label="Zona">
                <option value="">Todas las zonas</option>
                {places.map(([p, n]) => (
                  <option key={p} value={p}>{p} ({n})</option>
                ))}
              </select>
            </label>
            <label className="vt-field vt-field--search">
              <FaSearch aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(ev) => setQuery(ev.target.value)}
                placeholder="Buscar por ID o nombre"
                aria-label="Buscar por ID o nombre"
                inputMode="search"
              />
            </label>
          </div>
        </div>

        <div className="mp-mobilebar">
          <span>{resultsLabel}</span>
          <button type="button" className="mp-switch" onClick={() => setMobileList((v) => !v)}>
            {mobileList ? <><FaMapMarkedAlt aria-hidden="true" /> Ver mapa</> : <><FaList aria-hidden="true" /> Ver lista</>}
          </button>
        </div>

        <div className={`mp-layout${mobileList ? ' is-list' : ''}`}>
          <aside className="mp-list" aria-label="Propiedades del mapa">
            <p className="vt-results mp-results">
              {resultsLabel}
              {bounds && (
                <button type="button" className="mp-link" onClick={() => setBounds(null)}>Ver todas</button>
              )}
            </p>
            {state.error ? (
              <p className="vt-empty">No pudimos cargar las propiedades. Probá de nuevo en un rato.</p>
            ) : state.loading ? (
              <div className="mp-list-items" aria-busy="true">
                {Array.from({ length: 5 }).map((_, i) => <div key={i} className="mp-item mp-item--skeleton" aria-hidden="true" />)}
              </div>
            ) : listed.length === 0 ? (
              <p className="vt-empty">No hay propiedades con esos filtros.</p>
            ) : (
              <div className="mp-list-items">
                {listed.map((entry) => (
                  <ListItem
                    key={entry.id}
                    entry={entry}
                    tab={tab}
                    active={selectedIds?.includes(entry.id)}
                    onHover={setHoverId}
                    onPick={() => { setMobileList(false); select([entry.id], { fly: true }) }}
                  />
                ))}
              </div>
            )}
          </aside>

          <div className="mp-map-wrap">
            <div ref={mapEl} className="mp-map" role="region" aria-label="Mapa de propiedades" />
            {!mapReady && !mapError && <div className="mp-map-loading">Cargando el mapa…</div>}
            {mapError && (
              <div className="mp-map-loading" data-error={mapError}>No pudimos cargar el mapa. Probá de nuevo en un rato.</div>
            )}
            {moved && mapReady && (
              <button type="button" className="mp-here" onClick={searchHere}>
                <FaSearch aria-hidden="true" /> Buscar en esta zona
              </button>
            )}

            {current && (
              <div ref={cardRef} className="mp-card" role="dialog" aria-label={whatsappTitle(current.property)}>
                <MapCard
                  entry={current}
                  tab={tab}
                  siblings={selected}
                  index={Math.min(selectedIndex, selected.length - 1)}
                  onIndex={setSelectedIndex}
                  onClose={() => setSelectedIds(null)}
                  onWhatsApp={openWhatsApp}
                />
              </div>
            )}

            {filtered.length > 0 && (
              <div className="mp-carousel" ref={carouselRef} onScroll={onCarouselScroll}>
                {filtered.map((entry) => (
                  <div key={entry.id} data-id={entry.id} className={`mp-slide${current?.id === entry.id ? ' is-active' : ''}`}>
                    <MapCard entry={entry} tab={tab} compact onWhatsApp={openWhatsApp} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}

function coverOf(property, i = 0) {
  const photos = Array.isArray(property.photos) ? property.photos : []
  const photo = photos[i] || photos[0]
  return photo ? photo.image || photo.thumb || photo.original || '' : ''
}

function Facts({ property, op }) {
  const rent = operationKind(op) === 'temporario' || operationKind(op) === 'anual'
  const surface = positive(property.total_surface, property.surface)
  const rooms = positive(property.suite_amount, property.room_amount)
  const baths = positive(property.bathroom_amount)
  const front = positive(property.front_measure)
  const depth = positive(property.depth_measure)
  const sea = formatDistanceToSea(property.distanciaMar)
  const guests = operationKind(op) === 'temporario' ? property.guests_capacity_label : ''
  return (
    <div className="mp-facts">
      {guests && <span><FaUsers aria-hidden="true" /> {guests}</span>}
      {rooms && <span><FaBed aria-hidden="true" /> {rooms} dorm.</span>}
      {baths && <span><FaBath aria-hidden="true" /> {baths} {baths === 1 ? 'baño' : 'baños'}</span>}
      {!rent && surface && (
        <span><FaRulerCombined aria-hidden="true" /> {formatNumber(surface)} m²{front && depth ? ` (${formatNumber(front)} × ${formatNumber(depth)})` : ''}</span>
      )}
      {sea && <span><FaWater aria-hidden="true" /> {sea} del mar</span>}
    </div>
  )
}

function opLabel(op) {
  const kind = operationKind(op)
  if (kind === 'temporario') return 'Alquiler temporario'
  if (kind === 'anual') return 'Alquiler'
  return 'Venta'
}

function ListItem({ entry, tab, active, onHover, onPick }) {
  const { property } = entry
  const op = operationFor(property, tab)
  const cover = coverOf(property)
  return (
    <button
      type="button"
      className={`mp-item${active ? ' is-active' : ''}`}
      onMouseEnter={() => onHover(entry.id)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(entry.id)}
      onBlur={() => onHover(null)}
      onClick={onPick}
    >
      <span className="mp-item-img">
        {cover ? <img src={cover} alt="" loading="lazy" /> : <span className="mp-item-noimg" />}
        {property.status === 'reservada' && <span className="mp-tag mp-tag--reserved">Reservada</span>}
      </span>
      <span className="mp-item-info">
        <span className="mp-item-meta">
          <span className={`mp-dot${operationKind(op) === 'venta' ? '' : ' is-rent'}`} />
          {opLabel(op)} · {TYPE_LABELS[entry.type]}
        </span>
        <span className="mp-item-title">{property.publication_title || 'Propiedad'}</span>
        <span className="mp-item-price">{formatOperationPrice(op)}</span>
        <span className="mp-item-place"><FaMapMarkerAlt aria-hidden="true" /> {formatPropertyLocation(property) || entry.place} · #{property.id}</span>
      </span>
    </button>
  )
}

function MapCard({ entry, tab, siblings = [], index = 0, onIndex, onClose, onWhatsApp, compact = false }) {
  const { property } = entry
  const op = operationFor(property, tab)
  const photos = (Array.isArray(property.photos) ? property.photos : []).filter((p) => p && (p.image || p.thumb))
  const [photo, setPhoto] = useState(0)
  useEffect(() => { setPhoto(0) }, [entry.id])
  const src = coverOf(property, photo)
  const price = formatOperationPrice(op)
  const href = `/propiedad/${property.id}`

  return (
    <article className={`mp-pcard${compact ? ' is-compact' : ''}`}>
      <div className="mp-pcard-img">
        {src ? <img src={src} alt="" loading="lazy" /> : <span className="mp-item-noimg" />}
        <span className={`mp-tag${operationKind(op) === 'venta' ? '' : ' mp-tag--rent'}`}>{opLabel(op)}</span>
        {property.status === 'reservada' && <span className="mp-tag mp-tag--reserved mp-tag--right">Reservada</span>}
        {!compact && photos.length > 1 && (
          <>
            <button type="button" className="mp-photo-nav is-prev" aria-label="Foto anterior"
              onClick={() => setPhoto((i) => (i - 1 + photos.length) % photos.length)}><FaChevronLeft /></button>
            <button type="button" className="mp-photo-nav is-next" aria-label="Foto siguiente"
              onClick={() => setPhoto((i) => (i + 1) % photos.length)}><FaChevronRight /></button>
            <span className="mp-photo-dots">{photos.map((_, i) => <i key={i} className={i === photo ? 'on' : ''} />)}</span>
          </>
        )}
        {onClose && (
          <button type="button" className="mp-close" aria-label="Cerrar" onClick={onClose}><FaTimes /></button>
        )}
      </div>
      <div className="mp-pcard-body">
        <div className="mp-pcard-meta">
          <span>{TYPE_LABELS[entry.type]} · {formatPropertyLocation(property) || entry.place}</span>
          <span className="vt-id">#{property.id}</span>
        </div>
        <h2 className="mp-pcard-title"><Link href={href}>{property.publication_title || 'Propiedad'}</Link></h2>
        <p className={`mp-pcard-price${price === CONSULTAR_PRECIO ? ' is-ask' : ''}`}>{price}</p>
        <Facts property={property} op={op} />
        {(property.aptoCredito || property.aptoFinanciacion) && (
          <div className="mp-badges">
            {property.aptoCredito && <span>Apto crédito</span>}
            {property.aptoFinanciacion && <span>Apto financiación</span>}
          </div>
        )}
        <div className="mp-pcard-actions">
          <Link href={href} className="vt-btn mp-btn-main">Ver propiedad</Link>
          <button type="button" className="vt-btn vt-btn--whatsapp" onClick={() => onWhatsApp(property)}>
            <FaWhatsapp aria-hidden="true" /> WhatsApp
          </button>
        </div>
        {siblings.length > 1 && onIndex && (
          <div className="mp-units">
            <span>{siblings.length} unidades en este lugar</span>
            <span className="mp-units-nav">
              <button type="button" aria-label="Unidad anterior" onClick={() => onIndex((index - 1 + siblings.length) % siblings.length)}><FaChevronLeft /></button>
              {index + 1}/{siblings.length}
              <button type="button" aria-label="Unidad siguiente" onClick={() => onIndex((index + 1) % siblings.length)}><FaChevronRight /></button>
            </span>
          </div>
        )}
      </div>
    </article>
  )
}
