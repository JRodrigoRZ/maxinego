import type { CreateStoreInput } from './superadminService';
import { registrationPhone } from './ownerContact';

export const ALTA_STEPS = ['Comercio', 'Administrador', 'Plan y revisión'] as const;
export const initialStoreDraft = (): CreateStoreInput => ({
  name: '', slug: '', store_type: 'general', ownerName: '', ownerEmail: '', ownerPhone: '',
  planId: 'basic', status: 'inactivo',
});
export function storeSlug(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
export function validateStoreDraft(draft: CreateStoreInput, step: number, confirmPublication = false) {
  const errors: Record<string,string> = {};
  if (step === 0 || step === 2) {
    if (!draft.name.trim()) errors.name = 'Ingresá el nombre del comercio.';
    if (!storeSlug(draft.slug?.trim() || draft.name)) errors.slug = 'Ingresá un enlace válido con letras o números.';
    if (!['general','restaurante','moda','servicios','billar','salud'].includes(draft.store_type)) errors.store_type = 'Seleccioná un rubro válido.';
  }
  if (step === 1 || step === 2) {
    if (!draft.ownerName.trim()) errors.ownerName = 'Ingresá el nombre del administrador.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.ownerEmail.trim())) errors.ownerEmail = 'Ingresá un correo válido.';
    if (!registrationPhone(draft.ownerPhone)) errors.ownerPhone = 'Ingresá un teléfono válido de 7 a 15 dígitos.';
  }
  if (step === 2) {
    if (!['basic','pro'].includes(draft.planId)) errors.planId = 'Seleccioná Basic o Pro.';
    if (!['inactivo','activo','prueba'].includes(draft.status)) errors.status = 'Seleccioná un estado válido.';
    if (draft.store_type === 'salud' && draft.status !== 'inactivo') errors.status = 'Salud se prepara en privado, sin publicación ni pacientes reales.';
    if (draft.status !== 'inactivo' && !confirmPublication) errors.confirm = 'Confirmá expresamente la publicación del comercio.';
  }
  return errors;
}
