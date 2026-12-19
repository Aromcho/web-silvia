// Motor del mapa (MapLibre GL). La librería se baja solo al entrar a /mapa, así el resto del sitio
// no carga nada nuevo. El fondo es de OpenFreeMap: gratis, sin clave
// y sin tope de vistas (el mapa viejo usaba CARTO, que corta el uso gratis al millón de mosaicos
// por mes y dejaba de andar a mitad de mes).

export const MAPLIBRE_VERSION = '5.24.2'

export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/positron'

// Villa Gesell, Mar de las Pampas, Las Gaviotas y Mar Azul
export const ZONE_CENTER = [-57.0, -37.3]
export const ZONE_ZOOM = 12

let loading = null

// MapLibre se baja de jsDelivr (CDN gratuito, sin tope) con su huella SRI: si el archivo cambiara,
// el navegador no lo ejecuta. Solo se pide al abrir el mapa.
const MAPLIBRE_JS = `https://cdn.jsdelivr.net/npm/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.js`
const MAPLIBRE_CSS = `https://cdn.jsdelivr.net/npm/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.css`
const MAPLIBRE_JS_SRI = 'sha384-X6kbdejl82fAIaiA17OIV7LfhWyT6rQvwuUjE6h1+vcrMM+DMjVkzy6lgHDrNksF'
const MAPLIBRE_CSS_SRI = 'sha384-uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK'

export function loadMaplibre() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Sin navegador'))
  if (!document.querySelector('link[data-maplibre]')) {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = MAPLIBRE_CSS
    link.integrity = MAPLIBRE_CSS_SRI
    link.crossOrigin = 'anonymous'
    link.dataset.maplibre = '1'
    document.head.appendChild(link)
  }
  if (window.maplibregl) return Promise.resolve(window.maplibregl)
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = MAPLIBRE_JS
      script.integrity = MAPLIBRE_JS_SRI
      script.crossOrigin = 'anonymous'
      script.async = true
      script.onload = () => (window.maplibregl ? resolve(window.maplibregl) : reject(new Error('No se pudo cargar el mapa')))
      script.onerror = () => {
        loading = null
        script.remove()
        reject(new Error('No se pudo cargar el mapa'))
      }
      document.head.appendChild(script)
    })
  }
  return loading
}

// Coordenadas válidas (el CRM a veces deja 0 o vacío)
export function coordsOf(property) {
  const lat = Number(property?.geo_lat)
  const lng = Number(property?.geo_long)
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat === 0 || lng === 0) return null
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  return { lat, lng }
}

// «USD 120.000» -> «US$ 120 mil»; «USD 1.250.000» -> «US$ 1,25 M». Para las píldoras del mapa.
export function shortMoney(amount, currency) {
  const n = Number(amount)
  if (!Number.isFinite(n) || n <= 0) return ''
  const sign = currency === 'ARS' ? '$' : 'US$'
  if (n >= 1e6) return `${sign} ${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 2 })} M`
  if (n >= 1e4) return `${sign} ${Math.round(n / 1e3).toLocaleString('es-AR')} mil`
  return `${sign} ${n.toLocaleString('es-AR')}`
}

// Íconos chicos por tipo (SVG en línea, 24x24)
const ICON_PATHS = {
  casa: 'M12 3 2 11h3v9h5v-6h4v6h5v-9h3z',
  depto: 'M5 21V3h10v4h4v14h-6v-4h-2v4zm3-14h2V5H8zm4 0h2V5h-2zM8 11h2V9H8zm4 0h2V9h-2zm4 0h2V9h-2zM8 15h2v-2H8zm4 0h2v-2h-2zm4 0h2v-2h-2z',
  lote: 'M4 4h16v16H4zm2 2v12h12V6zm2 2h3v3H8zm5 0h3v3h-3zm-5 5h3v3H8zm5 0h3v3h-3z',
  complejo: 'M2 21v-9l5-4 5 4v9h-3v-5H5v5zm12 0V9l4-3 4 3v12h-3v-4h-2v4z',
  local: 'M4 4h16l1 5a3 3 0 0 1-5 2 3 3 0 0 1-4 0 3 3 0 0 1-4 0 3 3 0 0 1-5-2zm1 9h14v8h-5v-5h-4v5H5z',
}

export function typeKey(property) {
  const name = String(property?.type?.name || '').toLowerCase()
  if (name.includes('terreno') || name.includes('lote')) return 'lote'
  if (name.includes('depart')) return 'depto'
  if (name.includes('hotel') || name.includes('complejo') || name.includes('cabaña') || name.includes('caba')) return 'complejo'
  if (name.includes('local') || name.includes('comercial')) return 'local'
  return 'casa'
}

export const TYPE_LABELS = { casa: 'Casa', depto: 'Depto.', lote: 'Lote', complejo: 'Complejo', local: 'Local' }

export function iconSvg(key) {
  const path = ICON_PATHS[key] || ICON_PATHS.casa
  return `<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" focusable="false"><path fill="currentColor" d="${path}"/></svg>`
}
