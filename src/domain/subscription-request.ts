import {periodLabels} from './subscription-policy';
import {statusNames, type Entitlements} from './billing';

// Subscriptions are requested on WhatsApp and activated manually by the platform owner after payment.
// 07730694474 in international format, without "+" or the leading zero, as wa.me requires.
export const subscriptionWhatsApp = '9647730694474';

export type SubscriptionRequest = {
  plan: {name: string; priceIqd: number; periodMonths: number};
  teacherName: string;
  email: string;
  schoolName: string;
  workspaceName: string;
  workspaceId: string;
  currentPlan: string;
  status: Entitlements['status'];
  endsAt: string;
};

const day = (value: string) => new Date(value).toLocaleDateString('ar-IQ', {timeZone: 'Asia/Baghdad'});

export function subscriptionRequestMessage(r: SubscriptionRequest) {
  return [
    'السلام عليكم، أريد الاشتراك في منصة مسار.',
    '',
    `الباقة المطلوبة: ${r.plan.name}`,
    `مدة الاشتراك: ${periodLabels[r.plan.periodMonths] ?? `${r.plan.periodMonths} أشهر`}`,
    `السعر: ${r.plan.priceIqd.toLocaleString('ar-IQ')} د.ع`,
    '',
    `الاسم: ${r.teacherName || '—'}`,
    `البريد الإلكتروني: ${r.email || '—'}`,
    `المدرسة: ${r.schoolName}`,
    `المساحة: ${r.workspaceName}`,
    `رقم المساحة: ${r.workspaceId}`,
    `الاشتراك الحالي: ${r.currentPlan} · ${statusNames[r.status]} · ينتهي ${day(r.endsAt)}`,
  ].join('\n');
}

export const whatsappLink = (text: string) => `https://wa.me/${subscriptionWhatsApp}?text=${encodeURIComponent(text)}`;

// Deletion is also requested through WhatsApp; the platform admin suspends the workspace and then erases its personal data.
export function deletionRequestMessage(r: {
  teacherName: string;
  email: string;
  schoolName: string;
  workspaceName: string;
  workspaceId: string;
}) {
  return [
    'السلام عليكم، أطلب حذف مساحتي في منصة مسار ومحو بياناتها الشخصية نهائيًا.',
    '',
    `الاسم: ${r.teacherName || '—'}`,
    `البريد الإلكتروني: ${r.email || '—'}`,
    `المدرسة: ${r.schoolName}`,
    `المساحة: ${r.workspaceName}`,
    `رقم المساحة: ${r.workspaceId}`,
    '',
    'أؤكد أنني صدّرت ما أحتاجه من بيانات قبل الحذف.',
  ].join('\n');
}
