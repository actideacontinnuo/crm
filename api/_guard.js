// Helpers de control de acceso por registro (row-level) — compartidos entre routers.
//
// Modelo de 3 roles (prospectos, clientes, ops, cotizaciones): Propietario,
// Ejecutivo de cuenta, Ejecutivo asignado (+ 'Ejecutivo' legado para registros
// muy viejos). req.rolFilter (identidad del usuario) se setea para roles
// 'ejecutivo' y 'administracion' no-oficina-total; el admin y Oscar ven todo.

const { PROPIETARIOS_ESPECIALES } = require('./_roles');

// "Oficina total": ve y EDITA todos los registros como Dirección, pero NO elimina
// (salvo el admin). Son: el admin (Natalia) y el personal de administración que
// NO es propietario especial (Oscar). Eduardo/Alfredo son 'administracion' pero
// propietarios especiales, así que conservan acceso por fila (solo lo suyo).
function esOficinaTotal(user) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'administracion') return false;
  const ident = user.ejec || user.nombre || '';
  return !PROPIETARIOS_ESPECIALES.includes(ident) && !PROPIETARIOS_ESPECIALES.includes(user.nombre);
}

// Identidad para el filtro por fila (row-level). Los ejecutivos traen 'ejec';
// los administracion-especiales traen su nombre como identidad de propietario.
function identidadRol(user) {
  return user?.ejec || user?.nombre || null;
}

// ── Modelo de 3 roles comerciales ──────────────────────────
// Registros donde la identidad aparece en cualquiera de los 3 roles (o en el
// campo legado 'ejec'). El filtrado por fila se hace con perteneceAlRegistro.

// ¿La identidad aparece en alguno de los 3 roles (o el legado) del objeto ya mapeado?
function perteneceAlRegistro(obj, ident) {
  return [obj.propietario, obj.ejecCuenta, obj.ejecAsignado, obj.ejec].includes(ident);
}

// Bloquea acceso a un registro donde el usuario no aparece en ningún rol
function assertRolAccess(req, res, obj) {
  if (req.rolFilter && !perteneceAlRegistro(obj, req.rolFilter)) {
    res.status(403).json({ error: 'No tienes permiso para ver o modificar este registro' });
    return false;
  }
  return true;
}

// Alta de proveedores (confirmación 17-nov-2026, punto 2): pueden dar de alta Alexia, Ximena,
// Natalia, Óscar, Eduardo y Alfredo — es decir, los roles ejecutivo, administración y admin.
// Se decide por rol (no por nombre); cualquier otro rol o sesión sin rol queda fuera.
const ROLES_ALTA_PROVEEDOR = ['admin', 'administracion', 'ejecutivo'];
function altaProveedores(req, res, next) {
  if (req.method === 'POST' && !ROLES_ALTA_PROVEEDOR.includes(req.user?.role)) {
    return res.status(403).json({ error: 'No tienes permiso para dar de alta proveedores' });
  }
  next();
}

// Pagos a proveedores por proyecto (confirmación 17-nov-2026, punto 3):
//  - Oficina total (Natalia y Óscar): todo, como hasta ahora (Óscar registra los pagos realizados);
//    eliminar sigue siendo solo del admin.
//  - Ejecutivos (Ximena y Alexia): solo REGISTRAR la cotización inicial de un proveedor dentro de
//    un proyecto suyo (POST /) y ver lo de sus proyectos (GET /). Abonar pagos, editar o eliminar no.
//  - Cualquier otro rol: sin acceso (igual que antes).
function accesoDeudas(req, res, next) {
  const user = req.user;
  if (esOficinaTotal(user)) {
    if (req.method === 'DELETE' && user.role !== 'admin') return res.status(403).json({ error: 'Solo el Admin puede eliminar registros' });
    return next();
  }
  if (user?.role === 'ejecutivo' && req.path === '/' && (req.method === 'POST' || req.method === 'GET')) {
    req.rolFilter = identidadRol(user); // el router acota a las OPs donde aparece esta identidad
    return next();
  }
  return res.status(403).json({ error: 'Acceso restringido a Dirección y Administración' });
}

module.exports = {
  esOficinaTotal, identidadRol, altaProveedores, accesoDeudas,
  perteneceAlRegistro, assertRolAccess,
};
