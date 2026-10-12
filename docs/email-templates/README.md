# رسائل البريد (تأكيد الحساب، إعادة تعيين كلمة المرور، تغيير البريد)

قوالب عربية بهوية مسار: الشعار، وزر واضح، وجدول بالتفاصيل، ورابط احتياطي، وتنبيه أمان. يُولّدان بالأمر:

```powershell
node scripts/build-email-templates.mjs
```

## التركيب في Supabase

1. **Authentication ← URL Configuration:**
   - Site URL: `https://masar-wine.vercel.app`
   - Redirect URLs: `https://masar-wine.vercel.app/auth/callback` و`https://masar-wine.vercel.app/auth/callback?next=/reset-password` و`https://masar-wine.vercel.app/auth/callback?next=/settings`
2. **Authentication ← Email Templates:**

| القالب في Supabase | العنوان (Subject) | الملف |
|---|---|---|
| Confirm signup | `مسار · تأكيد بريدك الإلكتروني` | [confirm-signup.html](confirm-signup.html) |
| Reset Password | `مسار · إعادة تعيين كلمة المرور` | [reset-password.html](reset-password.html) |
| Change Email Address | `مسار · تأكيد تغيير البريد الإلكتروني` | [change-email.html](change-email.html) |

انسخ محتوى الملف كاملًا إلى خانة Message body، ثم Save.

## ملاحظات

- **الروابط:** تستخدم `token_hash` وتذهب مباشرة إلى `/auth/callback` في التطبيق، فتعمل حتى لو فُتح الرابط من جهاز أو متصفح آخر غير الذي سُجّل منه.
- **الشعار:** يُحمَّل من `{{ .SiteURL }}/icons/icon-192.png`، لذا يجب أن يكون Site URL هو عنوان الموقع الحي.
- **الإرسال:** خدمة Supabase الافتراضية محدودة (بضع رسائل في الساعة) وقد تصل إلى البريد المزعج. للاستخدام الفعلي اضبط SMTP خاصًا من **Project Settings ← Authentication ← SMTP**، واجعل اسم المرسل «مسار».
