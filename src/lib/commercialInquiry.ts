export const OFFER_PLANS = ['basic', 'pro'] as const;
export const OFFER_PERIODS = [1, 6, 12] as const;
export type OfferPlan = (typeof OFFER_PLANS)[number];
export type OfferPeriod = (typeof OFFER_PERIODS)[number];
export type InquiryChoice = { plan: OfferPlan | ''; period: OfferPeriod | '' };
const STORAGE_KEY = 'maxinego.inquiry-choice.v1';
export const OFFER_NAMES: Record<OfferPlan, string> = { basic: 'Basic', pro: 'Pro' };
export const OFFER_PRICES: Record<OfferPlan, Record<OfferPeriod, number>> = {
  basic: { 1: 49, 6: 245, 12: 490 },
  pro: { 1: 99, 6: 495, 12: 990 },
};
export const periodLabel = (n: OfferPeriod) => n === 1 ? '1 mes' : `${n} meses`;
export const parsePlan = (value: unknown) => value === 'basic' || value === 'pro' ? value : '';
export const parsePeriod = (value: unknown): OfferPeriod | '' => {
  if (value === 1 || value === '1') return 1;
  if (value === 6 || value === '6') return 6;
  if (value === 12 || value === '12') return 12;
  return '';
};
export function loadInquiryChoice(): InquiryChoice {
  const blank = { plan: '', period: '' } as const;
  if (typeof window === 'undefined') return blank;
  const params = new URLSearchParams(window.location.search);
  if (params.has('plan') || params.has('periodo')) {
    return { plan: parsePlan(params.get('plan')), period: parsePeriod(params.get('periodo')) };
  }
  try {
    const data = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? '{}');
    return { plan: parsePlan(data?.plan), period: parsePeriod(data?.period) };
  } catch {
    return blank;
  }
}
export function saveInquiryChoice(choice: InquiryChoice) {
  try { window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(choice)); } catch { /* Storage may be disabled. */ }
}
export function inquiryMessageLines({ plan, period }: InquiryChoice): string[] {
  if (!plan && !period) return [];
  return [
    '',
    '📋 *Plan de interés:*',
    `• *Plan:* ${plan ? `MaxiNego ${OFFER_NAMES[plan]}` : 'A definir'}`,
    `• *Período:* ${period ? periodLabel(period) : 'A definir'}`,
    ...(plan && period ? [`• *Importe del período:* Bs ${OFFER_PRICES[plan][period]}`] : []),
  ];
}
