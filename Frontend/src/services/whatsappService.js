/**
 * WhatsApp Service - rotación de agentes y tracking de consultas
 * API Base: /api/whatsapp/
 */

import { getAttribution } from './attribution';

const buildUrl = (endpoint) => `/api/whatsapp${endpoint}`;

// Asesor fijo por visitante: el que consulta por varias propiedades desde el mismo dispositivo
// habla siempre con el mismo asesor. Se guarda por tipo de operación porque en alquiler no
// entran Silvia ni Pablo; si el de venta también sirve para alquiler (o al revés), se reusa.
// Dura 30 días desde la última consulta.
const STICKY_KEY = 'sf_wa_asesor';
const STICKY_MS = 30 * 24 * 60 * 60 * 1000;
const poolOf = (op) => (op === 'alquiler' ? 'alquiler' : 'venta');
const otherPool = (op) => (poolOf(op) === 'alquiler' ? 'venta' : 'alquiler');
const digits = (v) => String(v || '').replace(/\D/g, '');

const readSticky = () => {
  try {
    const data = JSON.parse(window.localStorage.getItem(STICKY_KEY) || 'null');
    if (!data || typeof data !== 'object') return {};
    const out = {};
    for (const k of ['venta', 'alquiler']) {
      const a = data[k];
      if (a?.phone && Date.now() - (a.at || 0) < STICKY_MS) out[k] = a;
    }
    return out;
  } catch {
    return {};
  }
};

const saveSticky = (op, agent) => {
  try {
    const data = readSticky();
    data[poolOf(op)] = { name: agent.name || '', phone: digits(agent.phone), at: Date.now() };
    window.localStorage.setItem(STICKY_KEY, JSON.stringify(data));
  } catch {
    // sin localStorage (modo privado viejo): rota como antes
  }
};

/** Operación para la rotación: sin operación de venta = alquiler/temporario (ahí no van Silvia ni Pablo) */
export const rotationOpOf = (property) => {
  const ops = property?.operations || [];
  if (!ops.length) return undefined;
  const sale = ops.some((o) => /venta|sale/i.test(o?.operation_type || '') || o?.operation_id === 1);
  return sale ? 'venta' : 'alquiler';
};

/**
 * Se dispara cuando otra pestaña guarda el asesor del visitante (ej. abrió 3 fichas en pestañas
 * y consultó en una): las demás se actualizan para mandar al mismo asesor.
 */
export const onStickyAgentChange = (cb) => {
  if (typeof window === 'undefined') return () => {};
  const handler = (e) => { if (e.key === STICKY_KEY) cb(); };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
};

/**
 * Asesor para el botón de WhatsApp y «Llamar». Si el visitante ya consultó desde este dispositivo,
 * vuelve el mismo asesor (sticky). Si no, solo mira el turno (peek): la rotación avanza cuando
 * alguien consulta de verdad (logWhatsAppClick), no cada vez que se abre una página.
 * Devuelve null si el backend no responde.
 * @returns {Promise<{name: string, phone: string, sticky?: boolean} | null>}
 */
export const getNextWhatsAppAgent = async (op) => {
  try {
    const sticky = typeof window !== 'undefined' ? readSticky() : {};
    const prefer = (sticky[poolOf(op)] || sticky[otherPool(op)])?.phone;
    const qs = `peek=1${op ? `&op=${encodeURIComponent(op)}` : ''}${prefer ? `&prefer=${encodeURIComponent(prefer)}` : ''}`;
    const res = await fetch(buildUrl(`/next-agent?${qs}`), { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
};

/**
 * Registra una consulta enviada por WhatsApp. Nunca debe romper la navegación
 * al chat, por eso no propaga errores.
 * @param {{name?: string, phone: string, source: string, propertyId?: string, propertyTitle?: string, assigned?: boolean}} payload
 */
export const logWhatsAppClick = (payload) => {
  try {
    // Consulta por rotación: queda guardado el asesor del visitante. Si ya era el suyo (repeat),
    // el backend no mueve el turno.
    let body = payload;
    if (payload?.assigned && payload.phone) {
      const repeat = Object.values(readSticky()).some((a) => digits(a.phone) === digits(payload.phone));
      saveSticky(payload.op, payload);
      body = { ...payload, repeat };
    }
    fetch(buildUrl('/click'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      // Con el origen del visitante (campaña, anuncio o sitio) y su código «Ref.» (X6)
      body: JSON.stringify({ ...body, attribution: getAttribution() }),
    }).catch(() => {});
  } catch {
    // no-op
  }
};
