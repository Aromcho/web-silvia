import express from 'express';
import {
  conClave, getDatos, crearReserva, editarReserva, borrarReserva, guardarConfig, importarDelCrm,
  crearGasto, editarGasto, borrarGasto, descontarGastos,
} from '../../controllers/reservasFabi.controller.js';

// Planilla de temporada de Fabiana (/reservas-fabi). Todo pide la clave del link.
const reservasFabiRouter = express.Router();

reservasFabiRouter.use(conClave);
reservasFabiRouter.get('/datos', getDatos);
reservasFabiRouter.post('/reservas', crearReserva);
reservasFabiRouter.put('/reservas/:id', editarReserva);
reservasFabiRouter.delete('/reservas/:id', borrarReserva);
reservasFabiRouter.put('/config', guardarConfig);
reservasFabiRouter.post('/importar', importarDelCrm);
reservasFabiRouter.post('/gastos', crearGasto);
reservasFabiRouter.post('/gastos/descontar', descontarGastos);
reservasFabiRouter.put('/gastos/:id', editarGasto);
reservasFabiRouter.delete('/gastos/:id', borrarGasto);

export default reservasFabiRouter;
