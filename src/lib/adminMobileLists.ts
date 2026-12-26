import type { OrderStatus, StoreType } from '../types';

export const PAGE_SIZE = 12;
export const ORDER_GROUPS = [
  { id: 'all', label: 'Todos', statuses: [] },
  { id: 'attention', label: 'Por atender', statuses: ['pendiente', 'recibido'] },
  { id: 'progress', label: 'En proceso', statuses: ['pagado', 'en_preparacion', 'despachado'] },
  { id: 'closed', label: 'Finalizados', statuses: ['completado', 'cancelado'] },
] as const satisfies readonly { id: string; label: string; statuses: readonly OrderStatus[] }[];
export type OrderGroup = typeof ORDER_GROUPS[number]['id'];

export function orderGroupIncludes(group: OrderGroup, status: OrderStatus): boolean {
  return group === 'all' || ORDER_GROUPS.some(g => g.id === group && (g.statuses as readonly OrderStatus[]).includes(status));
}

export function catalogCopy(type: StoreType) {
  switch (type) {
    case 'restaurante': return { title: 'Menú del restaurante', create: 'Nuevo platillo', edit: 'Editar platillo', nameLabel: 'Nombre del platillo' };
    case 'moda': return { title: 'Prendas y productos', create: 'Nuevo producto', edit: 'Editar producto', nameLabel: 'Nombre del producto' };
    case 'billar': return { title: 'Bebidas, alimentos y accesorios', create: 'Nuevo producto', edit: 'Editar producto', nameLabel: 'Nombre del producto' };
    case 'salud': return { title: 'Consultas y productos', create: 'Agregar al catálogo', edit: 'Editar artículo', nameLabel: 'Nombre de la consulta o producto' };
    case 'servicios': return { title: 'Servicios y productos', create: 'Agregar al catálogo', edit: 'Editar artículo', nameLabel: 'Nombre del servicio o producto' };
    default: return { title: 'Catálogo de productos', create: 'Nuevo producto', edit: 'Editar producto', nameLabel: 'Nombre del producto' };
  }
}
