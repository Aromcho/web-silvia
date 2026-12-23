import WhatsAppContact from '../models/WhatsAppContact.model.js';
import WhatsAppClick from '../models/WhatsAppClick.model.js';
import WhatsAppRotation from '../models/WhatsAppRotation.model.js';

// Mismos contactos que ya se mostraban hardcodeados en el frontend (Contact.js / WhatsAppChat.js).
// Se usan para poblar la colección la primera vez; después el listado vive en la base.
const DEFAULT_CONTACTS = [
  { name: 'Silvia', phone: '5492255509408', order: 0 },
  { name: 'Fabiana', phone: '5492255626092', order: 1 },
  { name: 'Valentin', phone: '5492255622841', order: 2 },
  { name: 'Paul', phone: '5492254602453', order: 3 },
  { name: 'Cecilia', phone: '5492216006474', order: 4 },
  { name: 'Pablo', phone: '5492255609992', order: 5 },
];

const ROTATION_KEY = 'property-detail';
// En propiedades de alquiler/temporario, Silvia y Pablo no entran en la rotación (solo venta)
const RENT_EXCLUDED_RX = /^\s*(silvia|pablo)\b/i;
const isRent = (op) => op === 'alquiler';
const rotationKey = (op) => (isRent(op) ? `${ROTATION_KEY}-alquiler` : ROTATION_KEY);
const rotationContacts = (contacts, op) =>
  isRent(op) ? contacts.filter((c) => !RENT_EXCLUDED_RX.test(c.name || '')) : contacts;

export const seedWhatsAppContacts = async () => {
  for (const contact of DEFAULT_CONTACTS) {
    await WhatsAppContact.updateOne(
      { phone: contact.phone },
      { $setOnInsert: contact },
      { upsert: true }
    );
  }
};

// Asigna, de forma rotativa y atómica (a prueba de los workers del cluster), el próximo
// contacto activo. Se usa para elegir a quién le llega el botón de WhatsApp de cada
// propiedad, repartiendo las consultas entre todos en vez de mandarlas siempre al mismo.
export const getNextAgent = async (req, res, next) => {
  try {
    const op = req.query.op;
    const contacts = rotationContacts(await WhatsAppContact.find({ active: true }).sort({ order: 1, _id: 1 }), op);
    const ROTATION_KEY = rotationKey(op);
    if (!contacts.length) {
      return res.status(404).json({ message: 'No hay contactos de WhatsApp activos' });
    }

    // ?prefer=<teléfono>: el visitante ya consultó antes desde este dispositivo. Sigue con el
    // mismo asesor (si sigue activo y le corresponde a esta operación) y el turno no se mueve.
    const digits = (v) => String(v || '').replace(/\D/g, '');
    const prefer = digits(req.query.prefer);
    if (prefer) {
      const same = contacts.find((c) => digits(c.phone) === prefer);
      if (same) return res.json({ name: same.name, phone: same.phone, sticky: true });
    }

    // ?peek=1: solo mira quién está de turno (la web lo muestra al abrir la página). El turno pasa
    // al siguiente cuando alguien consulta de verdad (logClick con assigned), no por cada visita.
    if (req.query.peek) {
      const current = await WhatsAppRotation.findOne({ key: ROTATION_KEY }).lean();
      const agent = contacts[(current?.cursor || 0) % contacts.length];
      return res.json({ name: agent.name, phone: agent.phone });
    }

    const state = await WhatsAppRotation.findOneAndUpdate(
      { key: ROTATION_KEY },
      { $inc: { cursor: 1 } },
      { upsert: true, new: true }
    );

    const index = (state.cursor - 1) % contacts.length;
    const agent = contacts[index];

    res.json({ name: agent.name, phone: agent.phone });
  } catch (error) {
    next(error);
  }
};

// Registra una consulta real enviada por WhatsApp (click en el botón), sea que el número
// haya salido de la rotación automática o que el visitante haya elegido el contacto a mano.
export const logClick = async (req, res, next) => {
  try {
    const { name, phone, source, propertyId, propertyTitle, assigned, attribution, op, repeat } = req.body || {};
    if (!phone) {
      return res.status(400).json({ message: 'phone es requerido' });
    }

    // Origen del visitante (X6): solo campos conocidos y cortos
    const a = attribution && typeof attribution === 'object' ? attribution : {};
    const clean = (v, n = 120) => (typeof v === 'string' ? v.slice(0, n) : '');
    await WhatsAppClick.create({
      name,
      phone,
      source,
      propertyId,
      propertyTitle,
      assigned: Boolean(assigned),
      repeat: Boolean(repeat),
      channel: clean(a.channel, 40) || 'directo',
      ref: clean(a.code, 6),
      utm: { source: clean(a.source), medium: clean(a.medium), campaign: clean(a.campaign), content: clean(a.content), term: clean(a.term) },
      referrer: clean(a.referrer, 300),
      landing: clean(a.landing, 200),
    });
    await WhatsAppContact.updateOne({ phone }, { $inc: { totalClicks: 1 } });
    // La consulta real de un visitante nuevo hace avanzar el turno: la próxima persona ve al
    // siguiente asesor. Si es alguien que vuelve a consultar (repeat), sigue con el mismo y el
    // turno no se mueve.
    if (assigned && !repeat) {
      await WhatsAppRotation.updateOne({ key: rotationKey(op) }, { $inc: { cursor: 1 } }, { upsert: true });
    }

    res.status(201).json({ ok: true });
  } catch (error) {
    next(error);
  }
};

// Endpoint de solo lectura para ver cuántas consultas se mandaron y a quién.
// Protegido con una clave simple por header porque este frontend no tiene panel de admin.
export const getStats = async (req, res, next) => {
  try {
    const key = req.headers['x-stats-key'];
    if (!process.env.WHATSAPP_STATS_KEY || key !== process.env.WHATSAPP_STATS_KEY) {
      return res.status(403).json({ message: 'Forbidden' });
    }

    const { from, to } = req.query;
    const dateFilter = {};
    if (from) dateFilter.$gte = new Date(from);
    if (to) dateFilter.$lte = new Date(to);
    const match = Object.keys(dateFilter).length ? { createdAt: dateFilter } : {};

    const [byContact, bySource, byChannel, totalClicks] = await Promise.all([
      WhatsAppClick.aggregate([
        { $match: match },
        { $group: { _id: { name: '$name', phone: '$phone' }, total: { $sum: 1 } } },
        { $sort: { total: -1 } },
      ]),
      WhatsAppClick.aggregate([
        { $match: match },
        { $group: { _id: '$source', total: { $sum: 1 } } },
        { $sort: { total: -1 } },
      ]),
      // Origen del visitante (X6): meta-ads, google, instagram, directo… Los clics anteriores
      // al registro de origen (13/11) no tienen el campo y salen como «sin dato».
      WhatsAppClick.aggregate([
        { $match: match },
        { $group: { _id: { $ifNull: ['$channel', 'sin dato'] }, total: { $sum: 1 } } },
        { $sort: { total: -1 } },
      ]),
      WhatsAppClick.countDocuments(match),
    ]);

    res.json({
      totalClicks,
      byContact: byContact.map((row) => ({
        name: row._id.name || 'Sin nombre',
        phone: row._id.phone,
        total: row.total,
      })),
      bySource: bySource.map((row) => ({ source: row._id || 'unknown', total: row.total })),
      byChannel: byChannel.map((row) => ({ channel: row._id || 'sin dato', total: row.total })),
    });
  } catch (error) {
    next(error);
  }
};
