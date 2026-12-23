'use client'

import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  FaHome,
  FaBed,
  FaBath,
  FaCar,
  FaRuler,
  FaArrowsAltH,
  FaArrowsAltV,
  FaUniversity,
  FaDollarSign,
  FaPaw,
  FaUsers,
  FaWater,
  FaCalendarAlt,
  FaMapMarkerAlt,
  FaWhatsapp,
  FaEnvelope,
  FaPhone,
  FaChevronLeft,
  FaChevronRight,
  FaTimes,
  FaExpand,
  FaShare,
  FaPrint,
  FaCopy,
  FaPlay
} from 'react-icons/fa'
import { FaWandMagicSparkles } from 'react-icons/fa6'
import Print from '../Print/Print'
import TemporaryRentalCalendarCard from './TemporaryRentalCalendarCard'
import { getNextWhatsAppAgent, logWhatsAppClick, rotationOpOf, onStickyAgentChange } from '../../services/whatsappService'
import { getAttribution } from '../../services/attribution'
import {
  isOperationPriceHidden,
  CONSULTAR_PRECIO,
  formatOperationPrice as formatSharedOperationPrice,
  formatDistanceToSea,
  formatPropertyLocation,
  tidyPlaceName,
  getCoverPhoto,
  getPropertyVideos,
  VIDEO_KIND_LABEL,
  imgUrl,
} from '../../helpers/index.js'
import { buildSearchTitle } from '../../helpers/seo.js'
import './PropertyDetail.css'

// Foto de la galería: una <img> común. Además baja de antemano la foto siguiente y la anterior,
// así al tocar la flecha ya está en el celular y cambia al instante.
function GalleryImage({ src, preload = [], ...rest }) {
  useEffect(() => {
    preload.filter((u) => u && u !== src).forEach((u) => { const img = new Image(); img.src = u })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, preload.join('|')])
  return <img src={src} {...rest} />
}

// Espejo del seed de WhatsAppContact en el backend, solo para el fallback cuando
// /api/whatsapp/next-agent no responde (no debería repartirse siempre a la misma persona).
const FALLBACK_CONTACTS = [
  { name: 'Silvia', phone: '5492255509408' },
  { name: 'Fabiana', phone: '5492255626092' },
  { name: 'Valentin', phone: '5492255622841' },
  { name: 'Paul', phone: '5492254602453' },
  { name: 'Cecilia', phone: '5492216006474' },
  { name: 'Pablo', phone: '5492255609992' },
]

// Rotación de WhatsApp: sin operación de venta = alquiler/temporario (ahí no van Silvia ni Pablo)
const rotationOp = rotationOpOf
const RENT_EXCLUDED = /^(silvia|pablo)$/i

export default function PropertyDetail({ property }) {
  const [currentMediaIndex, setCurrentMediaIndex] = useState(0)
  const [lightboxIndex, setLightboxIndex] = useState(0)
  const [showLightbox, setShowLightbox] = useState(false)
  // El componente de impresión se monta vía portal en <body> (solo en cliente)
  const [printMounted, setPrintMounted] = useState(false)
  useEffect(() => setPrintMounted(true), [])
  const [showAIModal, setShowAIModal] = useState(false)
  const [aiLightboxIndex, setAiLightboxIndex] = useState(null)
  const [showContactForm, setShowContactForm] = useState(false)
  const [sidebarMode, setSidebarMode] = useState('relative') // 'relative' | 'fixed' | 'bottom'
  const [contactForm, setContactForm] = useState({ name: '', email: '', phone: '', message: '' })
  const [contactStatus, setContactStatus] = useState('idle')
  const [idCopied, setIdCopied] = useState(false)
  const [assignedAgent, setAssignedAgent] = useState(null)
  const sidebarRef = useRef(null)
  const sidebarTopRef = useRef(0)
  const galleryRef = useRef(null)
  // Reel de Instagram abierto en grande (el embed de Instagram es vertical y no entra en la galería)
  const [reelModal, setReelModal] = useState(null)
  const touchStartX = useRef(null)
  const touchStartY = useRef(null)
  const galleryLenRef = useRef(0)

  // Galería a pantalla completa: Esc cierra y las flechas pasan de foto (W7)
  useEffect(() => {
    if (!showLightbox) return undefined
    const onKey = (ev) => {
      const n = galleryLenRef.current || 1
      if (ev.key === 'Escape') setShowLightbox(false)
      else if (ev.key === 'ArrowRight') setLightboxIndex((i) => (i + 1) % n)
      else if (ev.key === 'ArrowLeft') setLightboxIndex((i) => (i - 1 + n) % n)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showLightbox])

  // Link corto /v/:id o ?video=1 → la ficha abre directo en el primer video
  useEffect(() => {
    if (typeof window === 'undefined' || !property) return
    const params = new URLSearchParams(window.location.search)
    if (!params.has('video') || !getPropertyVideos(property).length) return
    const hasPhotos = (property.photos || []).some((p) => String(p?.description || '').trim().toLowerCase() !== 'pf')
    setCurrentMediaIndex(hasPhotos ? 1 : 0)
    // El header es fijo: se deja su alto de margen para que el video no quede tapado
    const t = setTimeout(() => {
      const el = galleryRef.current
      if (!el) return
      const header = document.querySelector('header')
      const offset = (header?.getBoundingClientRect().height || 80) + 12
      window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - offset), behavior: 'smooth' })
    }, 350)
    return () => clearTimeout(t)
  }, [property?.id])

  useEffect(() => {
    if (!reelModal) return
    const onKey = (ev) => { if (ev.key === 'Escape') setReelModal(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [reelModal])

  // Asesor por rotación para repartir las consultas entre el equipo. El visitante que ya consultó
  // desde este dispositivo sigue con el mismo asesor en todas las fichas (también si las tiene
  // abiertas en otras pestañas y consulta en una).
  useEffect(() => {
    let cancelled = false
    const load = () => getNextWhatsAppAgent(rotationOp(property)).then((agent) => {
      if (!cancelled && agent?.phone) setAssignedAgent(agent)
    })
    load()
    const off = onStickyAgentChange(load)
    return () => { cancelled = true; off() }
  }, [property?.id])

  const normalizePropertyTypeLabel = (text) => {
    if (!text || typeof text !== 'string') return text
    return text
      .replace(/\bhoteles\b/gi, 'Complejos')
      .replace(/\bhotel\b/gi, 'Complejo')
  }

  if (!property) {
    return (
      <div className="property-detail-loading">
        <div className="loading-spinner"></div>
        <p>Cargando propiedad...</p>
      </div>
    )
  }

  const photos = property.photos || []
  const operations = property.operations || []
  const mainOperation = operations[0] || {}
  const propertyTypeName = normalizePropertyTypeLabel(property.type?.name) || 'Propiedad'
  const propertyAddress = property.address?.street_name || property.address || property.real_address || 'Dirección no disponible'
  const propertyPublicUrl = `https://www.silviafernandezpropiedades.com.ar/propiedad/${property.id}`
  // Si la rotación no respondió, no concentrar el fallback en una sola persona:
  // se sortea entre el equipo para no repetir siempre el mismo número.
  const fallbackPool = rotationOp(property) === 'alquiler' ? FALLBACK_CONTACTS.filter((c) => !RENT_EXCLUDED.test(c.name)) : FALLBACK_CONTACTS
  const whatsappNumber = assignedAgent?.phone || fallbackPool[Math.floor(Math.random() * fallbackPool.length)].phone
  const whatsappMessage = `Hola, consulto por esta propiedad: ${property.publication_title || propertyTypeName}\n\n${propertyPublicUrl}`
  const whatsappHref = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(whatsappMessage)}`

  const handleWhatsAppClick = (extraSource) => {
    logWhatsAppClick({
      name: assignedAgent?.name,
      phone: whatsappNumber,
      source: extraSource || 'property-detail',
      propertyId: String(property.id),
      propertyTitle: property.publication_title || propertyTypeName,
      assigned: Boolean(assignedAgent),
      op: rotationOp(property),
    })
  }

  const normalizeText = (value) => {
    if (value === null || value === undefined) return ''
    return String(value)
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .trim()
  }

  // Fotos "PF" (Proyección a Futuro): remodelaciones con IA, no van en la galería normal
  const isAIRemodelPhoto = (photo) => normalizeText(photo?.description) === 'pf'
  // La portada elegida en el CRM abre la galería; el resto sigue en el orden cargado
  const galleryPhotos = (() => {
    const list = photos.filter((photo) => !isAIRemodelPhoto(photo))
    const coverIndex = list.findIndex((photo) => photo.is_front_cover)
    if (coverIndex <= 0) return list
    return [list[coverIndex], ...list.slice(0, coverIndex), ...list.slice(coverIndex + 1)]
  })()
  const aiRemodelPhotos = photos.filter(isAIRemodelPhoto)
  galleryLenRef.current = galleryPhotos.length

  // Videos de la propiedad (YouTube, reels de Instagram y MP4 subidos al CRM)
  const propertyVideos = getPropertyVideos(property)
  const coverPhotoUrl = getCoverPhoto(property) || galleryPhotos[0]?.thumb || '/assets/images/logo.jpg'

  // Secuencia de medios del carrusel principal: la portada primero y enseguida los videos
  const mediaItems = galleryPhotos.map((photo, index) => ({ type: 'photo', photo, index }))
  if (propertyVideos.length) {
    mediaItems.splice(Math.min(1, mediaItems.length), 0, ...propertyVideos.map((video) => ({ type: 'video', video })))
  }
  const firstVideoIndex = mediaItems.findIndex((item) => item.type === 'video')
  const currentMediaItem = mediaItems[currentMediaIndex] || mediaItems[0]
  const thumbnailItems = mediaItems.slice(0, 5)
  const remainingMediaCount = mediaItems.length - thumbnailItems.length
  // Título/descripción cargado en el CRM para la foto actual (las "PF" ya quedaron afuera de galleryPhotos)
  const currentPhotoCaption =
    currentMediaItem?.type === 'photo' ? galleryPhotos[currentMediaItem.index]?.description : null

  const isSaleOperationType = (op) => {
    const t = normalizeText(op?.operation_type)
    return t.includes('venta') || t === 'sale' || op?.operation_id === 1
  }
  const isRentalOperationType = (op) => {
    const t = normalizeText(op?.operation_type)
    return t.includes('alquiler') || t === 'rent' || op?.operation_id === 2
  }

  const isTemporaryRentalOperationType = (op) => {
    const t = normalizeText(op?.operation_type)
    return t.includes('temporari') || t.includes('temporal')
  }

  const saleOperation = operations.find(isSaleOperationType)
  const rentalOperation = operations.find((op) => op !== saleOperation && isRentalOperationType(op))
  // Propiedades en venta y alquiler (o alquiler temporario) a la vez: mostramos ambos precios
  // en vez de uno solo (antes solo se mostraba mainOperation, la primera operación de Tokko)
  const operationsToShow = saleOperation && rentalOperation ? [saleOperation, rentalOperation] : [mainOperation]

  const temporaryRentalOperation = operations.find(isTemporaryRentalOperationType)
  // Solo mostramos el calendario de reservas cuando Tokko marca la propiedad como alquiler
  // temporario de forma explícita (flag o tipo de operación); si no, es una propiedad normal.
  const isTemporaryRentalProperty = Boolean(property.has_temporary_rent) || Boolean(temporaryRentalOperation)

  const parsePositiveNumber = (value) => {
    if (value === null || value === undefined || value === '') return null

    const parsed = Number(value)
    if (!Number.isFinite(parsed) || parsed <= 0) return null

    return parsed
  }

  const getFirstPositiveNumber = (...values) => {
    for (const value of values) {
      const parsed = parsePositiveNumber(value)
      if (parsed !== null) return parsed
    }
    return null
  }

  const parseBooleanValue = (value) => {
    if (typeof value === 'boolean') return value
    if (typeof value === 'number') return value > 0

    const text = normalizeText(value)
    if (!text) return false

    const truthyValues = new Set(['true', '1', 'si', 'yes', 'y', 'apto', 'acepta', 'eligible', 'apto credito', 'apto credito hipotecario'])
    return truthyValues.has(text) || text.startsWith('apto')
  }

  const getBooleanFromKeys = (source, keys) => {
    for (const key of keys) {
      if (source?.[key] !== undefined && source?.[key] !== null) {
        return parseBooleanValue(source[key])
      }
    }
    return false
  }

  const hasKeywordInCollections = (collections, keywords) => {
    const normalizedKeywords = keywords.map(normalizeText)

    return collections
      .filter(Array.isArray)
      .some((items) =>
        items.some((item) => {
          const itemText = normalizeText(item?.name || item?.label || item?.value || item)
          return normalizedKeywords.some((keyword) => itemText.includes(keyword))
        })
      )
  }

  const formatSurface = (value) =>
    new Intl.NumberFormat('es-AR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(value)

  const surface = getFirstPositiveNumber(
    property.surface,
    property.total_surface,
    property.total_surface_m2
  )

  const roofedSurface = getFirstPositiveNumber(
    property.roofed_surface,
    property.roofed_surface_m2
  )

  const bedrooms = getFirstPositiveNumber(property.suite_amount, property.bedrooms)
  const bathrooms = getFirstPositiveNumber(property.bathroom_amount, property.bathrooms)
  const parking = getFirstPositiveNumber(property.parking_lot_amount, property.garage_amount, property.garages)
  const rooms = getFirstPositiveNumber(property.room_amount, property.rooms)
  const frontMeasure = getFirstPositiveNumber(property.front_measure, property.front, property.lot_frontage)
  const depthMeasure = getFirstPositiveNumber(property.depth_measure, property.depth, property.lot_depth)

  const getExtraAttributeValue = (names) => {
    const attributes = Array.isArray(property.extra_attributes) ? property.extra_attributes : []
    const normalizedNames = names.map(normalizeText)
    const match = attributes.find((attr) => normalizedNames.includes(normalizeText(attr?.name)))
    return match?.value ?? null
  }

  const age = getFirstPositiveNumber(property.age)
  // distanciaMar es texto libre cargado a mano en el CRM (ej: "500m", "5 cuadras"), por eso
  // se muestra tal cual en vez de pasarlo por formatSurface como el resto de las medidas.
  const manualDistanceToSea = typeof property.distanciaMar === 'string' ? formatDistanceToSea(property.distanciaMar) : ''
  const distanceToSea = manualDistanceToSea || getFirstPositiveNumber(
    getExtraAttributeValue(['distancia', 'distancia al mar', 'distancia mar'])
  )

  const isCreditEligible =
    property.aptoCredito === true ||
    getBooleanFromKeys(property, ['apto_credito', 'apto_credit', 'aptoCredito', 'credit_approved', 'is_credit', 'credit_eligible']) ||
    hasKeywordInCollections([property.tags, property.custom_tags, property.features, property.amenities], ['apto credito', 'apto credito hipotecario', 'credit eligible'])

  const isFinancingEligible =
    property.aptoFinanciacion === true ||
    getBooleanFromKeys(property, ['apto_financiacion', 'aptoFinanciacion', 'financiacion', 'financing', 'apto_financing', 'financing_eligible']) ||
    hasKeywordInCollections([property.tags, property.custom_tags, property.features, property.amenities], ['apto financiacion', 'financiacion', 'financing']) ||
    property.extra_attributes?.some(attr => attr.name?.toLowerCase() === 'financiacion' && attr.value === 'true')

  const acceptsPets =
    property.aptoMascotas === true ||
    getBooleanFromKeys(property, ['acepta_mascotas', 'aceptaMascotas', 'pets_allowed', 'accept_pets']) ||
    hasKeywordInCollections([property.tags, property.custom_tags, property.features, property.amenities], ['acepta mascotas', 'mascotas', 'pets allowed', 'pet friendly'])

  // Capacidad de personas del alquiler temporario ("Hasta 6 personas" -> "Hasta 6" + "Personas")
  const guestsLabel = isTemporaryRentalProperty ? (property.guests_capacity_label || '') : ''

  // En alquiler temporario no mostramos superficies ni medidas del lote en Características
  const showMeasures = !isTemporaryRentalProperty

  const mainFeatures = [
    guestsLabel && {
      key: 'guests',
      icon: FaUsers,
      value: guestsLabel.replace(/\s*personas$/i, ''),
      label: 'Personas'
    },
    showMeasures && surface && {
      key: 'surface',
      icon: FaRuler,
      value: `${formatSurface(surface)}m²`,
      label: 'Sup. total'
    },
    showMeasures && roofedSurface && {
      key: 'roofed_surface',
      icon: FaRuler,
      value: `${formatSurface(roofedSurface)}m²`,
      label: 'Sup. cub'
    },
    bedrooms && {
      key: 'bedrooms',
      icon: FaBed,
      value: bedrooms,
      label: Number(bedrooms) === 1 ? 'Dormitorio' : 'Dormitorios'
    },
    bathrooms && {
      key: 'bathrooms',
      icon: FaBath,
      value: bathrooms,
      label: Number(bathrooms) === 1 ? 'Baño' : 'Baños'
    },
    parking && {
      key: 'parking',
      icon: FaCar,
      value: parking,
      label: Number(parking) === 1 ? 'Cochera' : 'Cocheras'
    },
    rooms && {
      key: 'rooms',
      icon: FaHome,
      value: rooms,
      label: Number(rooms) === 1 ? 'Ambiente' : 'Ambientes'
    },
    showMeasures && frontMeasure && {
      key: 'front_measure',
      icon: FaArrowsAltH,
      value: `${formatSurface(frontMeasure)}m`,
      label: 'Frente'
    },
    showMeasures && depthMeasure && {
      key: 'depth_measure',
      icon: FaArrowsAltV,
      value: `${formatSurface(depthMeasure)}m`,
      label: 'Fondo'
    },
    distanceToSea && {
      key: 'distance_to_sea',
      icon: FaWater,
      value: manualDistanceToSea ? manualDistanceToSea : `${formatSurface(distanceToSea)} m`,
      label: 'Del mar'
    },
    age && {
      key: 'age',
      icon: FaCalendarAlt,
      value: age,
      label: 'Antigüedad (años)'
    },
    isCreditEligible && {
      key: 'credit',
      icon: FaUniversity,
      value: 'Sí',
      label: 'Crédito',
    },
    isFinancingEligible && {
      key: 'financing',
      icon: FaDollarSign,
      value: 'Sí',
      label: 'Financiación',
    },
    acceptsPets && {
      key: 'pets',
      icon: FaPaw,
      value: 'Sí',
      label: 'Mascotas',
    }
  ].filter(Boolean)

  // Navegación del carrusel principal (fotos + video)
  const nextMedia = () => {
    setCurrentMediaIndex((prev) => (prev + 1) % mediaItems.length)
  }

  const prevMedia = () => {
    setCurrentMediaIndex((prev) => (prev - 1 + mediaItems.length) % mediaItems.length)
  }

  // Navegación de imágenes en el lightbox de pantalla completa
  const nextLightboxImage = () => {
    setLightboxIndex((prev) => (prev + 1) % galleryPhotos.length)
  }

  const prevLightboxImage = () => {
    setLightboxIndex((prev) => (prev - 1 + galleryPhotos.length) % galleryPhotos.length)
  }

  // Deslizar con el dedo (W7): izquierda = siguiente, derecha = anterior
  const swipe = (onNext, onPrev) => ({
    onTouchStart: (ev) => { touchStartX.current = ev.touches[0].clientX; touchStartY.current = ev.touches[0].clientY },
    onTouchEnd: (ev) => {
      if (touchStartX.current === null) return
      const dx = ev.changedTouches[0].clientX - touchStartX.current
      const dy = ev.changedTouches[0].clientY - touchStartY.current
      touchStartX.current = null
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) (dx < 0 ? onNext : onPrev)()
    },
  })

  // Navegación de imágenes en el modal "Remodelar con IA"
  const nextAIImage = () => {
    setAiLightboxIndex((prev) => (prev + 1) % aiRemodelPhotos.length)
  }

  const prevAIImage = () => {
    setAiLightboxIndex((prev) => (prev - 1 + aiRemodelPhotos.length) % aiRemodelPhotos.length)
  }

  // Formatear precio de una operación puntual (Venta, Alquiler o Alquiler temporario)
  // Misma regla de precios que el resto de la web (helpers/index.js)
  const formatOperationPrice = (op) => formatSharedOperationPrice(op)

  // Compartir
  const handleShare = () => {
    if (navigator.share) {
      navigator.share({
        title: property.publication_title,
        text: `Mirá esta propiedad: ${property.publication_title}`,
        url: window.location.href
      })
    } else {
      navigator.clipboard.writeText(window.location.href)
      alert('¡Enlace copiado al portapapeles!')
    }
  }

  useEffect(() => {
    const handleResize = () => {
      sidebarTopRef.current = 0
      updateSidebarState()
    }

    const updateSidebarState = () => {
      if (!sidebarRef.current || window.innerWidth <= 1024) {
        setSidebarMode('relative')
        return
      }

      if (!sidebarTopRef.current) {
        sidebarTopRef.current = sidebarRef.current.getBoundingClientRect().top + window.scrollY
      }

      const FIXED_TOP = 104 // 6.5rem en px
      const activationPoint = sidebarTopRef.current - FIXED_TOP
      const sidebarH = sidebarRef.current.offsetHeight

      const footer = document.querySelector('footer')
      const footerTop = footer
        ? footer.getBoundingClientRect().top + window.scrollY
        : document.body.scrollHeight

      // Punto donde el fondo del sidebar fijo tocaría el footer
      const bottomThreshold = footerTop - sidebarH - FIXED_TOP - 24

      if (window.scrollY < activationPoint) {
        setSidebarMode('relative')
      } else if (window.scrollY >= bottomThreshold) {
        setSidebarMode('bottom')
      } else {
        setSidebarMode('fixed')
      }
    }

    updateSidebarState()
    window.addEventListener('scroll', updateSidebarState, { passive: true })
    window.addEventListener('resize', handleResize)

    return () => {
      window.removeEventListener('scroll', updateSidebarState)
      window.removeEventListener('resize', handleResize)
    }
  }, [])

  const handleContactChange = (e) => {
    const { name, value } = e.target
    setContactForm((prev) => ({ ...prev, [name]: value }))
  }

  const handlePrint = () => window.print()

  const handleCopyId = () => {
    navigator.clipboard.writeText(String(property.id))
    setIdCopied(true)
    setTimeout(() => setIdCopied(false), 1500)
  }

  const handleContactSubmit = async (e) => {
    e.preventDefault()
    setContactStatus('loading')
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...contactForm,
          propertyId: property.id,
          propertyTitle: property.publication_title || propertyTypeName,
          propertyUrl: propertyPublicUrl,
          attribution: getAttribution(),
        }),
      })
      if (!res.ok) throw new Error()
      setContactStatus('success')
      setContactForm({ name: '', email: '', phone: '', message: '' })
    } catch {
      setContactStatus('error')
    }
  }

  // Contenido reutilizable del título (dirección + precio). Se dibuja dos veces (desktop y mobile):
  // la de desktop es el <h1> de la ficha para Google (con el título de la publicación para lectores
  // de pantalla), la de mobile queda como <p> para que haya un solo h1.
  const headingTitle = (buildSearchTitle(property) || String(property.publication_title || propertyTypeName || '')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  const renderTitleBlock = (AddressTag = 'p') => (
    <div className="direction-price">
      <AddressTag className="property-main-address">
        <FaMapMarkerAlt className="address-pin-icon" />
        <span>
          {AddressTag === 'h1' && headingTitle && <span className="sr-only">{headingTitle} · </span>}
          {[formatPropertyLocation(property), String(propertyAddress || '').trim()].filter(Boolean).join(', ') || 'Ubicación a confirmar'}
        </span>
      </AddressTag>
      <div className="property-price-row">
        <div className="property-price-group">
          {operationsToShow.map((op, index) => {
            const priceText = formatOperationPrice(op)
            // Oculto desde el CRM o monto de relleno (1, 10, 100...): se ve como "Consultar precio"
            const opPriceHidden = isOperationPriceHidden(op) || priceText === CONSULTAR_PRECIO
            const opPrice = op?.prices?.[0] || {}
            return (
              <div className={`price ${opPriceHidden ? "price-consult" : ""}`} key={op?.operation_type || index}>
                <span className="operation-label">{op?.operation_type || "Consultar"}</span>
                <span className="price-value">{priceText}</span>
                {!opPriceHidden && opPrice.period && (
                  <span className="period">{opPrice.period}</span>
                )}
              </div>
            )
          })}
        </div>
        {property.is_starred_on_web && (
          <span className="badge-featured">Destacada</span>
        )}
        <button className="print-icon-btn" onClick={handlePrint} title="Imprimir / PDF">
          <FaPrint />
        </button>
      </div>
      {property.status && property.status !== 'disponible' && (
        <div className={`detail-status-ribbon ${property.status}`}>
          {property.status === 'vendida' ? 'VENDIDO' : property.status === 'alquilado' ? 'ALQUILADO' : 'RESERVADO'}
        </div>
      )}
    </div>
  );

  // Features reutilizables
  const featuresBlock = mainFeatures.length > 0 && (
    <div className="property-features">
      <h2>Características</h2>
      <div className="features-grid">
        {mainFeatures.map((feature) => {
          const Icon = feature.icon;
          return (
            <div className={`feature-item${feature.negative ? ' feature-item--negative' : ''}`} key={feature.key}>
              <Icon className="feature-icon" />
              <div>
                <span className="feature-value">{feature.value}</span>
                <span className="feature-label">{feature.label}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="property-detail-page">

      {/* ── DESKTOP: título full-width encima del grid ── */}
      <div className="property-title-section title-desktop">
        {renderTitleBlock('h1')}
      </div>

      <div className="container property-detail-container">
        <div className="left-column">
          {/* Galería */}
          <div className="property-gallery" ref={galleryRef}>
            {mediaItems.length > 0 ? (
              <>
                <div className="main-image" {...(mediaItems.length > 1 ? swipe(nextMedia, prevMedia) : {})}>
                  {currentMediaItem.type === 'video' && currentMediaItem.video.kind === 'youtube' ? (
                    <iframe
                      key={currentMediaItem.video.key}
                      className="main-video-frame"
                      src={currentMediaItem.video.embedUrl}
                      title={currentMediaItem.video.title || property.publication_title || 'Video de la propiedad'}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                    />
                  ) : currentMediaItem.type === 'video' && currentMediaItem.video.kind === 'mp4' ? (
                    <video
                      key={currentMediaItem.video.key}
                      className="main-video-frame main-video-file"
                      src={currentMediaItem.video.src}
                      poster={currentMediaItem.video.thumb || undefined}
                      controls
                      autoPlay
                      muted
                      playsInline
                      preload="metadata"
                    />
                  ) : currentMediaItem.type === 'video' ? (
                    <button
                      type="button"
                      className="reel-poster"
                      onClick={() => setReelModal(currentMediaItem.video)}
                      aria-label="Ver el reel de esta propiedad"
                    >
                      <img
                        src={currentMediaItem.video.thumb || coverPhotoUrl}
                        alt=""
                        onError={(ev) => { if (ev.currentTarget.src !== coverPhotoUrl) ev.currentTarget.src = coverPhotoUrl }}
                      />
                      <span className="reel-poster-cta">
                        <span className="reel-poster-play"><FaPlay /></span>
                        Ver el reel
                      </span>
                    </button>
                  ) : (
                    <GalleryImage
                      src={galleryPhotos[currentMediaItem.index]?.image || galleryPhotos[currentMediaItem.index]?.thumb}
                      preload={[
                        galleryPhotos[(currentMediaItem.index + 1) % galleryPhotos.length]?.image,
                        galleryPhotos[(currentMediaItem.index - 1 + galleryPhotos.length) % galleryPhotos.length]?.image,
                      ]}
                      alt={currentPhotoCaption || property.publication_title}
                      onClick={() => {
                        setLightboxIndex(currentMediaItem.index)
                        setShowLightbox(true)
                      }}
                    />
                  )}
                  {currentPhotoCaption && (
                    <div className="photo-caption">{currentPhotoCaption}</div>
                  )}
                  {currentMediaItem.type === 'photo' && (
                    <button
                      className="expand-btn"
                      onClick={() => {
                        setLightboxIndex(currentMediaItem.index)
                        setShowLightbox(true)
                      }}
                    >
                      <FaExpand />
                    </button>
                  )}
                  {mediaItems.length > 1 && (
                    <>
                      <button className="nav-btn prev-btn" onClick={prevMedia} aria-label="Foto anterior">
                        <FaChevronLeft />
                      </button>
                      <button className="nav-btn next-btn" onClick={nextMedia} aria-label="Foto siguiente">
                        <FaChevronRight />
                      </button>
                    </>
                  )}
                  <div className="image-counter">
                    {currentMediaIndex + 1} / {mediaItems.length}
                  </div>
                  {firstVideoIndex >= 0 && currentMediaItem.type === 'photo' && (
                    <button
                      type="button"
                      className="watch-video-chip"
                      onClick={() => setCurrentMediaIndex(firstVideoIndex)}
                    >
                      <FaPlay />
                      {propertyVideos.length > 1 ? `Ver videos (${propertyVideos.length})` : 'Ver video'}
                    </button>
                  )}
                  {aiRemodelPhotos.length > 0 && (
                    <button
                      className="ai-remodel-btn"
                      onClick={() => setShowAIModal(true)}
                    >
                      <span>Remodelar con IA</span>
                      <FaWandMagicSparkles />
                    </button>
                  )}
                </div>

                {mediaItems.length > 1 && (
                  <div className="thumbnails">
                    {thumbnailItems.map((item, index) =>
                      item.type === 'video' ? (
                        <div
                          key={item.video.key}
                          className={`video-thumb${currentMediaIndex === index ? " active" : ""}`}
                          onClick={() => setCurrentMediaIndex(index)}
                          role="button"
                          aria-label={`Ver ${VIDEO_KIND_LABEL[item.video.kind] || 'video'} de la propiedad`}
                        >
                          <img
                            src={item.video.thumb || coverPhotoUrl}
                            alt="Video de la propiedad"
                            onError={(ev) => { if (ev.currentTarget.src !== coverPhotoUrl) ev.currentTarget.src = coverPhotoUrl }}
                          />
                          <span className="play-icon">
                            <FaPlay />
                          </span>
                          <span className="video-thumb-kind">{VIDEO_KIND_LABEL[item.video.kind] || 'Video'}</span>
                        </div>
                      ) : (
                        <img
                          key={item.index}
                          src={imgUrl(item.photo.thumb || item.photo.image, 256)}
                          alt={`${headingTitle || 'Propiedad'} - foto ${item.index + 1}`}
                          loading="lazy"
                          className={currentMediaIndex === index ? "active" : ""}
                          onClick={() => setCurrentMediaIndex(index)}
                        />
                      )
                    )}
                    {remainingMediaCount > 0 && (
                      <div
                        className="more-photos"
                        onClick={() => {
                          setLightboxIndex(currentMediaItem.type === 'photo' ? currentMediaItem.index : 0)
                          setShowLightbox(true)
                        }}
                      >
                        +{remainingMediaCount} fotos
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="no-image">
                <FaHome />
                <p>Sin imágenes disponibles</p>
                {aiRemodelPhotos.length > 0 && (
                  <button
                    className="ai-remodel-btn"
                    onClick={() => setShowAIModal(true)}
                  >
                    <span>Remodelar con IA</span>
                    <FaWandMagicSparkles />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* ── MOBILE ONLY: título debajo de la galería ── */}
          <div className="property-title-section title-mobile">
            {renderTitleBlock('p')}
          </div>

          {/* ── MOBILE ONLY: características debajo del título ── */}
          <div className="features-mobile-slot">
            {featuresBlock}
          </div>

          {/* Contenido principal: mapa y descripción */}
          <div className="main-column">
            <div className="property-location-section">
              <div className="location-info">
                <FaMapMarkerAlt className="location-icon-big" />
                <div>
                  <p className="location-address">{propertyAddress}</p>
                  <p className="location-details">
                    {(property.location?.full_location
                      ? property.location.full_location.split('|').map(tidyPlaceName).filter(Boolean).join(' | ')
                      : formatPropertyLocation(property)) || 'Ubicación a confirmar'}
                  </p>
                </div>
              </div>
              {property.geo_lat && property.geo_long && (
                <div className="map-container">
                  <iframe
                    src={`https://www.google.com/maps?q=${property.geo_lat},${property.geo_long}&output=embed`}
                    width="100%"
                    height="350"
                    style={{ border: 0, borderRadius: "12px" }}
                    loading="lazy"
                  ></iframe>
                </div>
              )}
            </div>
            <button
              className={`mobile-id-copy-btn${idCopied ? ' copied' : ''}`}
              onClick={handleCopyId}
            >
              <FaCopy />
              {idCopied ? '¡ID copiado!' : `ID #${property.id}`}
            </button>

            {property.description && (
              <div className="property-description">
                <h2>Descripción</h2>
                <div
                  className="description-text"
                  dangerouslySetInnerHTML={{ __html: property.description }}
                />
                {property.mercadolibre_url && (
                  <a
                    href={property.mercadolibre_url}
                    className="ml-link-btn"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Ver en MercadoLibre
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ── DESKTOP: sidebar con contacto + características ── */}
        <div
          ref={sidebarRef}
          className={`sidebar-column sidebar-${sidebarMode}`}
        >
          {isTemporaryRentalProperty ? (
            <TemporaryRentalCalendarCard
              property={property}
              whatsappHref={whatsappHref}
              whatsappNumber={whatsappNumber}
              onWhatsAppClick={handleWhatsAppClick}
              onEmailClick={() => setShowContactForm(true)}
              onShare={handleShare}
              idCopied={idCopied}
              onCopyId={handleCopyId}
            />
          ) : (
            <div className="contact-card">
              <h3>¿Te interesa esta propiedad?</h3>
              <p className="contact-subtitle">Contactanos para más información</p>

              <div className="contact-buttons">
                <a
                  href={whatsappHref}
                  className="contact-btn whatsapp-btn"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => handleWhatsAppClick('property-detail-sidebar')}
                >
                  <FaWhatsapp />
                  <span>WhatsApp</span>
                </a>

                <button
                  className="contact-btn email-btn"
                  onClick={() => setShowContactForm(true)}
                >
                  <FaEnvelope />
                  <span>Email</span>
                </button>

                <a href={`tel:+${whatsappNumber}`} className="contact-btn phone-btn" onClick={() => handleWhatsAppClick('property-detail-call')}>
                  <FaPhone />
                  <span>Llamar</span>
                </a>
              </div>

              <button className="share-btn" onClick={handleShare}>
                <FaShare />
                Compartir propiedad
              </button>

              <button
                className={`property-id-btn${idCopied ? ' copied' : ''}`}
                onClick={handleCopyId}
                title="Copiar ID"
              >
                {idCopied ? '¡ID copiado!' : `ID #${property.id}`}
              </button>
            </div>
          )}


          {/* ── DESKTOP ONLY: características en sidebar ── */}
          {featuresBlock}
        </div>
      </div>

      {/* Barra de contacto fija en mobile (tabbar inferior) */}
      <div className="mobile-contact-bar">
        <a
          href={whatsappHref}
          className="mobile-bar-btn whatsapp-bar-btn"
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => handleWhatsAppClick('property-detail-mobile-bar')}
        >
          <FaWhatsapp />
          <span>WhatsApp</span>
        </a>
        <button
          className="mobile-bar-btn email-bar-btn"
          onClick={() => setShowContactForm(true)}
        >
          <FaEnvelope />
          <span>Email</span>
        </button>
        <a href={`tel:+${whatsappNumber}`} className="mobile-bar-btn phone-bar-btn" onClick={() => handleWhatsAppClick('property-detail-call-mobile')}>
          <FaPhone />
          <span>Llamar</span>
        </a>
        <button className="mobile-bar-btn share-bar-btn" onClick={handleShare}>
          <FaShare />
          <span>Compartir</span>
        </button>
      </div>

      {/* Reel de Instagram en grande (vertical) */}
      {reelModal && printMounted && createPortal(
        <div className="reel-modal" onClick={() => setReelModal(null)} role="dialog" aria-modal="true" aria-label="Reel de la propiedad">
          <div className="reel-modal-box" onClick={(ev) => ev.stopPropagation()}>
            <button type="button" className="reel-modal-close" onClick={() => setReelModal(null)} aria-label="Cerrar">
              <FaTimes />
            </button>
            <iframe
              className="reel-modal-frame"
              src={reelModal.embedUrl}
              title={reelModal.title || 'Reel de la propiedad'}
              allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
              allowFullScreen
              scrolling="no"
            />
            <a className="reel-modal-link" href={reelModal.watchUrl} target="_blank" rel="noopener noreferrer">
              Abrir en Instagram
            </a>
          </div>
        </div>,
        document.body
      )}

      {/* Lightbox para galería completa */}
      {showLightbox && (
        <div className="lightbox" onClick={() => setShowLightbox(false)}>
          <button
            className="lightbox-close"
            onClick={() => setShowLightbox(false)}
          >
            <FaTimes />
          </button>
          <button
            className="lightbox-nav prev"
            onClick={(e) => {
              e.stopPropagation();
              prevLightboxImage();
            }}
          >
            <FaChevronLeft />
          </button>
          <button
            className="lightbox-nav next"
            onClick={(e) => {
              e.stopPropagation();
              nextLightboxImage();
            }}
          >
            <FaChevronRight />
          </button>
          <GalleryImage
            src={galleryPhotos[lightboxIndex]?.image}
            preload={[
              galleryPhotos[(lightboxIndex + 1) % galleryPhotos.length]?.image,
              galleryPhotos[(lightboxIndex - 1 + galleryPhotos.length) % galleryPhotos.length]?.image,
            ]}
            alt={galleryPhotos[lightboxIndex]?.description || property.publication_title}
            onClick={(e) => e.stopPropagation()}
            {...swipe(nextLightboxImage, prevLightboxImage)}
          />
          {galleryPhotos[lightboxIndex]?.description && (
            <div className="lightbox-caption">{galleryPhotos[lightboxIndex].description}</div>
          )}
          <div className="lightbox-counter">
            {lightboxIndex + 1} / {galleryPhotos.length}
          </div>
        </div>
      )}

      {/* Formulario de contacto modal */}
      {showContactForm && (
        <div
          className="modal-overlay"
          onClick={() => setShowContactForm(false)}
        >
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <button
              className="modal-close"
              onClick={() => setShowContactForm(false)}
            >
              <FaTimes />
            </button>
            <h3>Contactar por esta propiedad</h3>
            <form className="contact-form" onSubmit={handleContactSubmit}>
              <input
                type="text"
                name="name"
                placeholder="Nombre *"
                value={contactForm.name}
                onChange={handleContactChange}
                required
              />
              <input
                type="email"
                name="email"
                placeholder="Email *"
                value={contactForm.email}
                onChange={handleContactChange}
                required
              />
              <input
                type="tel"
                name="phone"
                placeholder="Teléfono *"
                value={contactForm.phone}
                onChange={handleContactChange}
                required
              />
              <textarea
                name="message"
                placeholder="Mensaje (opcional)"
                rows="4"
                value={contactForm.message}
                onChange={handleContactChange}
              />
              <button type="submit" className="submit-btn" disabled={contactStatus === 'loading'}>
                {contactStatus === 'loading' ? 'Enviando...' : 'Enviar consulta'}
              </button>
              {contactStatus === 'success' && (
                <p style={{ color: '#1a6b45', fontWeight: 600, marginTop: '0.5rem' }}>
                  ¡Consulta enviada! Te contactaremos pronto.
                </p>
              )}
              {contactStatus === 'error' && (
                <p style={{ color: '#dc2626', marginTop: '0.5rem' }}>
                  Error al enviar. Por favor intentá de nuevo.
                </p>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Modal "Remodelar con IA" — proyección a futuro */}
      {showAIModal && (
        <div
          className="ai-modal-overlay"
          onClick={() => setShowAIModal(false)}
        >
          <div className="ai-modal-content" onClick={(e) => e.stopPropagation()}>
            <button
              className="modal-close"
              onClick={() => setShowAIModal(false)}
            >
              <FaTimes />
            </button>
            <h3>
              <FaWandMagicSparkles className="ai-modal-icon" />
              Remodelación con IA
            </h3>
            <p className="ai-modal-subtitle">
              Así se vería esta propiedad remodelada: una proyección a futuro generada con inteligencia artificial.
            </p>
            <div className="ai-modal-grid">
              {aiRemodelPhotos.map((photo, index) => (
                <img
                  key={index}
                  src={photo.image || photo.thumb}
                  alt={`Proyección a futuro ${index + 1}`}
                  onClick={() => setAiLightboxIndex(index)}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Lightbox para las imágenes de "Remodelar con IA" */}
      {aiLightboxIndex !== null && (
        <div className="lightbox" onClick={() => setAiLightboxIndex(null)}>
          <button
            className="lightbox-close"
            onClick={() => setAiLightboxIndex(null)}
          >
            <FaTimes />
          </button>
          {aiRemodelPhotos.length > 1 && (
            <>
              <button
                className="lightbox-nav prev"
                onClick={(e) => {
                  e.stopPropagation();
                  prevAIImage();
                }}
              >
                <FaChevronLeft />
              </button>
              <button
                className="lightbox-nav next"
                onClick={(e) => {
                  e.stopPropagation();
                  nextAIImage();
                }}
              >
                <FaChevronRight />
              </button>
            </>
          )}
          <img
            src={aiRemodelPhotos[aiLightboxIndex]?.image}
            alt="Proyección a futuro"
            onClick={(e) => e.stopPropagation()}
          />
          <div className="lightbox-counter">
            {aiLightboxIndex + 1} / {aiRemodelPhotos.length}
          </div>
        </div>
      )}

      {/* Componente de impresión — oculto en pantalla, visible al imprimir */}
      {/* Portal a <body> para que al imprimir se oculte el resto con display:none y salga una sola hoja */}
      {printMounted && createPortal(
        <div className="pp-print-wrapper">
          <Print property={property} />
        </div>,
        document.body
      )}

    </div>
  );
}
