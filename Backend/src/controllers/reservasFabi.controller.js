import crypto from 'crypto';
import mongoose from 'mongoose';
import { ReservaFabi, ReservaFabiConfig, GastoFabi } from '../models/ReservaFabi.model.js';

// /reservas-fabi: planilla de temporada de Fabiana, sin login. Se entra con el link que tiene la
// clave (?k=…); la página la manda en el header x-clave. Acá solo está el hash: el repo es público.
const CLAVE_HASH = 'c50bb81ef1ada00bf4ede095dc6881c4bf0fefcc6ac97ace48d05d872146dcdf';
// La web usa otra base; el CRM vive en el Mongo local del VPS (igual que lo lee la Agenda)
const CRM_URI = process.env.CRM_MONGO_URI || 'mongodb://127.0.0.1:27017/crm_inmobiliaria';
const TEMPORADA = { desde: '2026-12-01', hasta: '2027-04-30' };
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{2}:\d{2}$/;

export function conClave(req, res, next) {
  const k = String(req.get('x-clave') || '');
  const h = crypto.createHash('sha256').update(k).digest();
  const ok = k && crypto.timingSafeEqual(h, Buffer.from(CLAVE_HASH, 'hex'));
  if (!ok) return res.status(401).json({ message: 'Link no válido' });
  res.set('Cache-Control', 'no-store');
  return next();
}

const dia = (d) => new Date(d).toISOString().slice(0, 10);
const txt = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const num = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};
const lista = (v) => [...new Set((Array.isArray(v) ? v : []).map((s) => txt(s, 60)).filter(Boolean))].slice(0, 40);

function casaDe(p) {
  const base = p.address || p.publication_title || `#${p.id}`;
  const unidad = p.temporaryRental?.unitLabel;
  return unidad && !base.toLowerCase().includes(String(unidad).toLowerCase()) ? `${base} · ${unidad}` : base;
}

let crmConn = null;
async function crmDb() {
  if (!crmConn) crmConn = mongoose.createConnection(CRM_URI, { serverSelectionTimeoutMS: 5000 }).asPromise().catch((e) => { crmConn = null; throw e; });
  return crmConn;
}

async function getConfig() {
  return ReservaFabiConfig.findOneAndUpdate(
    { clave: 'config' },
    { $setOnInsert: { clave: 'config' } },
    { upsert: true, new: true, lean: true },
  );
}

// Casas de alquiler temporario del CRM (para elegir al cargar una reserva)
let casasCache = { at: 0, casas: [] };
async function casasDelCrm() {
  if (Date.now() - casasCache.at < 5 * 60 * 1000) return casasCache.casas;
  const db = await crmDb();
  const props = await db.collection('properties').find(
    {
      $or: [{ 'operations.operation_type': { $regex: /tempor/i } }, { temporaryRental: { $type: 'object' } }],
      deleted_at: null,
      status: { $nin: ['vendida', 'no_disponible'] },
    },
    { projection: { id: 1, address: 1, publication_title: 1, 'temporaryRental.localidad': 1, 'temporaryRental.unitLabel': 1, 'internal_data.property_owners.name': 1 } },
  ).toArray();
  const casas = props
    .map((p) => ({
      id: String(p.id),
      casa: casaDe(p),
      localidad: p.temporaryRental?.localidad || '',
      // Dueño tal como está en el CRM (viene de Tokko), para las liquidaciones de gastos
      propietario: [...new Set((p.internal_data?.property_owners || []).map((o) => String(o?.name || '').trim()).filter(Boolean))].join(' y '),
    }))
    .sort((a, b) => a.casa.localeCompare(b.casa, 'es'));
  casasCache = { at: Date.now(), casas };
  return casas;
}

function limpieza(v = {}, prev = {}) {
  return {
    jefa: v.jefa !== undefined ? txt(v.jefa, 60) : (prev.jefa || ''),
    quien: v.quien !== undefined ? txt(v.quien, 80) : (prev.quien || ''),
    horas: v.horas !== undefined ? num(v.horas) : (prev.horas ?? null),
    hecha: v.hecha !== undefined ? Boolean(v.hecha) : Boolean(prev.hecha),
    nota: v.nota !== undefined ? txt(v.nota, 300) : (prev.nota || ''),
  };
}

function campos(body, prev = {}) {
  const out = {};
  if (body.casa !== undefined) out.casa = txt(body.casa, 160);
  if (body.crmPropertyId !== undefined) out.crmPropertyId = txt(body.crmPropertyId, 30);
  if (body.localidad !== undefined) out.localidad = txt(body.localidad, 80);
  if (body.huesped !== undefined) out.huesped = txt(body.huesped, 120);
  if (body.telefono !== undefined) out.telefono = txt(body.telefono, 40);
  if (body.personas !== undefined) out.personas = num(body.personas);
  if (body.ingreso !== undefined && FECHA.test(body.ingreso)) out.ingreso = body.ingreso;
  if (body.egreso !== undefined && FECHA.test(body.egreso)) out.egreso = body.egreso;
  if (body.horaIngreso !== undefined && HORA.test(body.horaIngreso)) out.horaIngreso = body.horaIngreso;
  if (body.horaEgreso !== undefined && HORA.test(body.horaEgreso)) out.horaEgreso = body.horaEgreso;
  if (body.notas !== undefined) out.notas = txt(body.notas, 1000);
  if (body.limpiezaIngreso) out.limpiezaIngreso = limpieza(body.limpiezaIngreso, prev.limpiezaIngreso);
  if (body.limpiezaEgreso) out.limpiezaEgreso = limpieza(body.limpiezaEgreso, prev.limpiezaEgreso);
  return out;
}

export async function getDatos(req, res, next) {
  try {
    const [reservas, config, casas, gastos] = await Promise.all([
      ReservaFabi.find({ borrada: false }).sort({ ingreso: 1, casa: 1 }).lean(),
      getConfig(),
      casasDelCrm().catch(() => []),
      GastoFabi.find({ borrado: false }).sort({ fecha: 1, casa: 1 }).lean(),
    ]);
    return res.json({ reservas, config, casas, gastos, temporada: TEMPORADA });
  } catch (error) {
    return next(error);
  }
}

export async function crearReserva(req, res, next) {
  try {
    const data = campos(req.body || {});
    if (!data.casa || !data.ingreso || !data.egreso) return res.status(400).json({ message: 'Faltan la casa o las fechas' });
    if (data.egreso < data.ingreso) return res.status(400).json({ message: 'El egreso es antes del ingreso' });
    const reserva = await ReservaFabi.create({ ...data, origen: 'manual' });
    return res.status(201).json(reserva);
  } catch (error) {
    return next(error);
  }
}

export async function editarReserva(req, res, next) {
  try {
    const prev = await ReservaFabi.findOne({ _id: req.params.id, borrada: false }).lean();
    if (!prev) return res.status(404).json({ message: 'No existe' });
    const data = campos(req.body || {}, prev);
    const ingreso = data.ingreso || prev.ingreso;
    const egreso = data.egreso || prev.egreso;
    if (egreso < ingreso) return res.status(400).json({ message: 'El egreso es antes del ingreso' });
    if (data.casa === '') delete data.casa;
    const reserva = await ReservaFabi.findByIdAndUpdate(req.params.id, { $set: data }, { new: true }).lean();
    return res.json(reserva);
  } catch (error) {
    return next(error);
  }
}

// Se marca como borrada (no se pierde y no vuelve a entrar si se traen las del CRM otra vez)
export async function borrarReserva(req, res, next) {
  try {
    await ReservaFabi.updateOne({ _id: req.params.id }, { $set: { borrada: true } });
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
}

export async function guardarConfig(req, res, next) {
  try {
    const set = {};
    if (req.body?.jefas) set.jefas = lista(req.body.jefas);
    if (req.body?.personal) set.personal = lista(req.body.personal);
    const config = await ReservaFabiConfig.findOneAndUpdate({ clave: 'config' }, { $set: set }, { upsert: true, new: true, lean: true });
    return res.json(config);
  } catch (error) {
    return next(error);
  }
}

// Copia las reservas de la temporada que están en el CRM y todavía no están acá. Nunca pisa lo que
// ya se cargó o editó en la planilla.
export async function importarDelCrm(req, res, next) {
  try {
    const db = await crmDb();
    const props = await db.collection('properties').find(
      { 'temporaryRental.bookings.0': { $exists: true } },
      { projection: { id: 1, address: 1, publication_title: 1, 'temporaryRental.bookings': 1, 'temporaryRental.localidad': 1, 'temporaryRental.unitLabel': 1 } },
    ).toArray();
    const ya = new Set((await ReservaFabi.find({ crmBookingId: { $ne: null } }).select('crmBookingId').lean()).map((r) => r.crmBookingId));
    const nuevas = [];
    let enTemporada = 0;
    for (const p of props) {
      for (const b of p.temporaryRental?.bookings || []) {
        if (!b.startDate || !b.endDate || b.status === 'bloqueado') continue;
        const ingreso = dia(b.startDate);
        const egreso = dia(b.endDate);
        if (egreso < TEMPORADA.desde || ingreso > TEMPORADA.hasta) continue;
        enTemporada += 1;
        if (ya.has(String(b._id))) continue;
        nuevas.push({
          casa: casaDe(p),
          crmPropertyId: String(p.id),
          localidad: p.temporaryRental?.localidad || '',
          huesped: b.guestName || '',
          telefono: b.guestPhone || '',
          personas: b.guests || null,
          ingreso,
          egreso,
          notas: b.notes || '',
          origen: 'crm',
          crmBookingId: String(b._id),
        });
      }
    }
    if (nuevas.length) await ReservaFabi.insertMany(nuevas);
    await ReservaFabiConfig.updateOne({ clave: 'config' }, { $set: { importadoAt: new Date() } }, { upsert: true });
    return res.json({ nuevas: nuevas.length, enTemporada });
  } catch (error) {
    return next(error);
  }
}

/* ---------- Gastos por propietario ---------- */
function camposGasto(body) {
  const out = {};
  if (body.fecha !== undefined && FECHA.test(body.fecha)) out.fecha = body.fecha;
  if (body.casa !== undefined) out.casa = txt(body.casa, 160);
  if (body.crmPropertyId !== undefined) out.crmPropertyId = txt(body.crmPropertyId, 30);
  if (body.propietario !== undefined) out.propietario = txt(body.propietario, 120);
  if (body.concepto !== undefined) out.concepto = txt(body.concepto, 120);
  if (body.monto !== undefined) out.monto = num(body.monto);
  if (body.moneda !== undefined) out.moneda = body.moneda === 'USD' ? 'USD' : 'ARS';
  if (body.quien !== undefined) out.quien = txt(body.quien, 80);
  if (body.nota !== undefined) out.nota = txt(body.nota, 500);
  if (body.liquidado !== undefined) out.liquidado = Boolean(body.liquidado);
  return out;
}

export async function crearGasto(req, res, next) {
  try {
    const data = camposGasto(req.body || {});
    if (!data.casa || !data.fecha || !data.concepto) return res.status(400).json({ message: 'Faltan la casa, la fecha o el concepto' });
    if (!data.monto) return res.status(400).json({ message: 'Falta el monto' });
    const gasto = await GastoFabi.create(data);
    return res.status(201).json(gasto);
  } catch (error) {
    return next(error);
  }
}

export async function editarGasto(req, res, next) {
  try {
    const data = camposGasto(req.body || {});
    if (data.casa === '') delete data.casa;
    if (data.concepto === '') delete data.concepto;
    if ('monto' in data && !data.monto) return res.status(400).json({ message: 'Falta el monto' });
    const gasto = await GastoFabi.findOneAndUpdate({ _id: req.params.id, borrado: false }, { $set: data }, { new: true }).lean();
    if (!gasto) return res.status(404).json({ message: 'No existe' });
    return res.json(gasto);
  } catch (error) {
    return next(error);
  }
}

export async function borrarGasto(req, res, next) {
  try {
    await GastoFabi.updateOne({ _id: req.params.id }, { $set: { borrado: true } });
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
}

// Marca varios gastos como ya descontados en la liquidación (o los vuelve a dejar pendientes)
export async function descontarGastos(req, res, next) {
  try {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter((id) => mongoose.isValidObjectId(id)).slice(0, 500);
    const liquidado = req.body?.liquidado !== false;
    if (!ids.length) return res.json({ ok: true, n: 0 });
    const r = await GastoFabi.updateMany({ _id: { $in: ids }, borrado: false }, { $set: { liquidado } });
    return res.json({ ok: true, n: r.modifiedCount });
  } catch (error) {
    return next(error);
  }
}
