// Builds the Supabase Auth email templates (Arabic, RTL, Masar identity) into docs/email-templates/.
// Paste each file into Supabase → Authentication → Email Templates. Links use token_hash, so they work
// on any device or browser (no PKCE verifier needed) and land on /auth/callback in the app.
import {mkdir, writeFile} from 'node:fs/promises';

const font = "'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, Arial, sans-serif";
const logo = '{{ .SiteURL }}/icons/icon-192.png';

function layout({preheader, title, intro, button, link, details, note}) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;" dir="rtl">
<tr><td align="center" style="padding:0 0 20px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-left:12px;"><img src="${logo}" width="52" height="52" alt="مسار" style="display:block;border:0;border-radius:14px;"></td>
<td style="font-family:${font};text-align:right;">
<div style="font-size:24px;font-weight:700;color:#1e3a8a;line-height:1.2;">مسار</div>
<div style="font-size:12px;color:#64748b;line-height:1.6;">نظام ذكي لإدارة ومتابعة الطلبة</div>
</td>
</tr></table>
</td></tr>
<tr><td style="background:#ffffff;border-radius:20px;border:1px solid #e2e8f0;overflow:hidden;">
<div style="height:6px;background:#2563eb;background-image:linear-gradient(90deg,#2dd4bf,#2563eb);font-size:0;line-height:0;">&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="padding:32px 32px 8px;font-family:${font};text-align:right;">
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.5;color:#0f172a;">${title}</h1>
<p style="margin:0;font-size:15px;line-height:1.9;color:#334155;">${intro}</p>
</td></tr>
<tr><td align="center" style="padding:24px 32px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td align="center" style="border-radius:12px;background:#2563eb;">
<a href="${link}" target="_blank" style="display:inline-block;padding:14px 36px;font-family:${font};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">${button}</a>
</td>
</tr></table>
</td></tr>
<tr><td style="padding:0 32px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border-radius:12px;border:1px solid #e2e8f0;">
${details
  .map(
    (
      [label, value],
      i
    ) => `<tr><td style="padding:12px 16px;font-family:${font};font-size:13px;color:#64748b;white-space:nowrap;${i ? 'border-top:1px solid #e2e8f0;' : ''}">${label}</td>
<td style="padding:12px 16px;font-family:${font};font-size:13px;color:#0f172a;font-weight:600;text-align:left;${i ? 'border-top:1px solid #e2e8f0;' : ''}" dir="auto">${value}</td></tr>`
  )
  .join('\n')}
</table>
</td></tr>
<tr><td style="padding:20px 32px 0;font-family:${font};text-align:right;">
<p style="margin:0 0 6px;font-size:13px;line-height:1.8;color:#64748b;">إذا لم يعمل الزر، انسخ هذا الرابط والصقه في المتصفح:</p>
<p style="margin:0;font-size:12px;line-height:1.7;word-break:break-all;" dir="ltr"><a href="${link}" style="color:#1d4ed8;">${link}</a></p>
</td></tr>
<tr><td style="padding:20px 32px 32px;font-family:${font};text-align:right;">
<p style="margin:0;padding:14px 16px;background:#fff7ed;border-radius:12px;font-size:13px;line-height:1.8;color:#9a3412;">${note}</p>
</td></tr>
</table>
</td></tr>
<tr><td align="center" style="padding:24px 16px 0;font-family:${font};">
<p style="margin:0 0 4px;font-size:12px;line-height:1.8;color:#94a3b8;">هذه رسالة تلقائية من مسار، يُرجى عدم الرد عليها.</p>
<p style="margin:0;font-size:12px;line-height:1.8;"><a href="{{ .SiteURL }}" style="color:#64748b;text-decoration:none;" dir="ltr">MASAR · مسار</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

const templates = {
  'confirm-signup': {
    subject: 'مسار · تأكيد بريدك الإلكتروني',
    html: layout({
      preheader: 'خطوة واحدة لتفعيل حسابك في مسار.',
      title: 'أهلًا بك في مسار 👋',
      intro:
        'شكرًا لتسجيلك. اضغط الزر أدناه لتأكيد بريدك الإلكتروني وتفعيل حسابك، ثم أنشئ صفك الأول وابدأ بإضافة الطلاب.',
      button: 'تأكيد البريد الإلكتروني',
      link: '{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=signup',
      details: [
        ['البريد الإلكتروني', '{{ .Email }}'],
        ['الخطوة التالية', 'إنشاء الصف وإضافة الطلاب'],
        ['الفترة التجريبية', 'مجانية لمدة 3 أشهر'],
      ],
      note: 'إذا لم تنشئ حسابًا في مسار، تجاهل هذه الرسالة ولن يُفعَّل أي حساب.',
    }),
  },
  'reset-password': {
    subject: 'مسار · إعادة تعيين كلمة المرور',
    html: layout({
      preheader: 'رابط لتعيين كلمة مرور جديدة لحسابك في مسار.',
      title: 'إعادة تعيين كلمة المرور',
      intro: 'وصلنا طلب لتعيين كلمة مرور جديدة لحسابك. اضغط الزر أدناه واختر كلمة مرور جديدة.',
      button: 'تعيين كلمة مرور جديدة',
      link: '{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery',
      details: [
        ['الحساب', '{{ .Email }}'],
        ['صلاحية الرابط', 'ساعة واحدة، ولمرة واحدة فقط'],
      ],
      note: 'إذا لم تطلب ذلك، تجاهل هذه الرسالة؛ كلمة مرورك الحالية تبقى كما هي. لا تشارك هذا الرابط مع أي شخص.',
    }),
  },
  'change-email': {
    subject: 'مسار · تأكيد تغيير البريد الإلكتروني',
    html: layout({
      preheader: 'أكّد عنوان بريدك الجديد في مسار.',
      title: 'تأكيد تغيير البريد الإلكتروني',
      intro:
        'طلبتَ تغيير البريد الإلكتروني لحسابك في مسار. اضغط الزر أدناه لتأكيد التغيير؛ بعدها تسجّل الدخول بالبريد الجديد.',
      button: 'تأكيد البريد الجديد',
      link: '{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email_change',
      details: [
        ['البريد الحالي', '{{ .Email }}'],
        ['البريد الجديد', '{{ .NewEmail }}'],
      ],
      note: 'إذا لم تطلب هذا التغيير، تجاهل الرسالة وغيّر كلمة مرورك؛ يبقى بريدك الحالي كما هو.',
    }),
  },
};

const dir = new URL('../docs/email-templates/', import.meta.url);
await mkdir(dir, {recursive: true});
for (const [name, t] of Object.entries(templates)) {
  await writeFile(new URL(`${name}.html`, dir), t.html);
  console.log(`${name}.html — subject: ${t.subject}`);
}
