import { Schema, model } from 'mongoose';

// Planilla de temporada de Fabiana (alquileres temporarios): ingresos, egresos y limpieza de cada
// reserva. Es aparte de la Agenda y del CRM: solo la ve quien tiene el link de /reservas-fabi.
// Las reservas que ya estaban en el CRM se copiaron una vez (origen «crm»); las nuevas las carga ella.
const limpiezaSchema = new Schema({
  jefa: { type: String, default: '' },     // a qué jefa de limpieza se le da la hoja
  quien: { type: String, default: '' },    // quién limpió
  horas: { type: Number, default: null },  // cuántas horas le llevó
  hecha: { type: Boolean, default: false },
  nota: { type: String, default: '' },
}, { _id: false });

const reservaSchema = new Schema({
  casa: { type: String, required: true, trim: true },
  crmPropertyId: { type: String, default: '' },
  localidad: { type: String, default: '' },
  huesped: { type: String, default: '', trim: true },
  telefono: { type: String, default: '', trim: true },
  personas: { type: Number, default: null },
  ingreso: { type: String, required: true, index: true }, // AAAA-MM-DD
  horaIngreso: { type: String, default: '14:00' },
  egreso: { type: String, required: true, index: true },  // AAAA-MM-DD
  horaEgreso: { type: String, default: '10:00' },
  notas: { type: String, default: '' },
  limpiezaIngreso: { type: limpiezaSchema, default: () => ({}) },
  limpiezaEgreso: { type: limpiezaSchema, default: () => ({}) },
  origen: { type: String, enum: ['crm', 'manual'], default: 'manual' },
  crmBookingId: { type: String, index: true, sparse: true },
  borrada: { type: Boolean, default: false, index: true },
}, { timestamps: true });

const configSchema = new Schema({
  clave: { type: String, unique: true, default: 'config' },
  jefas: { type: [String], default: [] },
  personal: { type: [String], default: [] },
  importadoAt: Date,
}, { timestamps: true });

// Gastos que Fabi paga por cada casa (corte de pasto, limpieza, arreglos…) y después le descuenta al
// propietario en la liquidación.
const gastoSchema = new Schema({
  fecha: { type: String, required: true, index: true }, // AAAA-MM-DD
  casa: { type: String, required: true, trim: true },
  crmPropertyId: { type: String, default: '' },
  propietario: { type: String, default: '', trim: true },
  concepto: { type: String, required: true, trim: true },
  monto: { type: Number, required: true },
  moneda: { type: String, enum: ['ARS', 'USD'], default: 'ARS' },
  quien: { type: String, default: '', trim: true }, // quién hizo el trabajo
  nota: { type: String, default: '' },
  liquidado: { type: Boolean, default: false }, // ya descontado en la liquidación
  borrado: { type: Boolean, default: false, index: true },
}, { timestamps: true });

export const GastoFabi = model('GastoFabi', gastoSchema, 'gastos_fabi');
export const ReservaFabi = model('ReservaFabi', reservaSchema, 'reservas_fabi');
export const ReservaFabiConfig = model('ReservaFabiConfig', configSchema, 'reservas_fabi_config');
