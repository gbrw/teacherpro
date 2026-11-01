// Invite a friend: each school shares a link with its short code; the first paid activation of one invited friend
// adds a free month to the inviting school (see db/migrations/0041_referral.sql).
export type Referral = {code: string; joined: number; rewardedAt: string | null};
export const referralCookie = 'masar_ref';
export const validReferralCode = (v: unknown): v is string => typeof v === 'string' && /^[0-9A-Fa-f]{8}$/.test(v);
export const referralLink = (origin: string, code: string) => `${origin}/register?ref=${code}`;
export const referralMessage = (link: string) =>
  `أستخدم «مسار» لتسجيل الحضور والدرجات وطباعة التقارير، وأنصحك به. سجّل من رابطي مجانًا وجرّب الدرجات والامتحانات 30 يومًا:\n${link}`;
