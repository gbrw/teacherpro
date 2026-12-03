# نشر V1 على Cloudflare Workers

هذا الفرع (`cloudflare/opennext`) مبني على `a42987a`، آخر نسخة إنتاج على Vercel. لا يحتوي على الترحيلين 0060 و0061، ولا يحتاج أي تغيير في قاعدة البيانات.

## ما تغيّر

- ترقية `next` و`eslint-config-next` من 16.4.3 إلى 16.4.6. ‏`@opennextjs/cloudflare` 1.20.17 يتطلب 16.4.5 على الأقل، وهي أيضاً ترقية الأمان المطلوبة.
- إضافة `@opennextjs/cloudflare` 1.20.17 و`wrangler` 4.165.0، والسماح لـ`workerd` بتشغيل سكربت التثبيت في `pnpm-workspace.yaml`.
- `wrangler.jsonc`: اسم الـWorker هو `teacherpro`، وفيه `nodejs_compat` وربط `IMAGES` لـ`next/image`. ‏`keep_vars` يحافظ على متغيرات اللوحة، و`TRUSTED_IP_HEADER=cf-connecting-ip`.
- `src/server/db.ts`: الـWorker لا يستطيع استعمال اتصال فُتح أثناء طلب آخر، فكل عملية على Cloudflare تفتح اتصالها وتغلقه قبل أن تنتهي. خارج Cloudflare يبقى الـpool المشترك كما هو. الاختبار: `tests/unit/db-connect.test.ts`.
- `public/_headers` لتخزين ملفات `/_next/static` مؤقتاً، وتجاهل `.open-next` و`.wrangler` في git وESLint وPrettier.

## إعدادات مشروع `teacherpro` في Cloudflare

Settings ← Build:

| الحقل | القيمة |
|---|---|
| Build command | `pnpm run cf:build` |
| Deploy command | `pnpm run cf:deploy` |
| Previews Base ← Build command | `pnpm run cf:build` (Preview command يبقى `npx wrangler preview`) |
| Root directory | `/` |

**Build variables**، لأن Next.js يضمّنها في الملفات وقت البناء:

- `APP_URL`: الرابط النهائي بـ`https://`، بلا `/` في آخره.
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

انتبه: كل فرع معاينة يأخذ نسخة من إعدادات Previews Base عند أول بناء له، ولا يتحدث بعدها. لتغيير إعدادات فرع موجود ادخل إلى Overview ← الفرع ← Settings.

**متغيرات التشغيل**:

- القيم العامة موجودة في `wrangler.jsonc`: ‏`APP_URL` و`NEXT_PUBLIC_SUPABASE_URL` و`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` و`TRUSTED_IP_HEADER`، للإنتاج تحت `vars` وللمعاينات تحت `previews.vars`. يجب أن تطابق متغيرات البناء.
- `AUTH_GOOGLE_ENABLED` و`AUTH_APPLE_ENABLED` و`PAYMENTS_MODE` وأسماء النماذج اختيارية، وتُضاف من اللوحة عند الحاجة.
- **Secret**: `DATABASE_URL`، وهو رابط `teacherpro_app` عبر pooler بالمنفذ 6543، بالإضافة إلى `RATE_LIMIT_SECRET` ومفاتيح AI و`WAYL_*`.
- **لا تضف** `MIGRATION_DATABASE_URL` ولا `TEST_DATABASE_URL`، ولا `ENABLE_LOCAL_DEMO=true`.

## بعد أول بناء ناجح، وقبل إبلاغ المستخدمين

1. اختبر على رابط `workers.dev` أو رابط النسخة: الصفحة الرئيسية، والدخول والخروج، وفتح صف وحفظ حضور ودرجة، ورفع ملف، وتصدير تقرير. تحقق أيضاً أن ترويسة `Content-Security-Policy` تحمل nonce.
2. Supabase ← Authentication ← URL Configuration: اجعل Site URL الرابط الجديد، وأضف `https://<النطاق>/auth/callback` إلى Redirect URLs. افعل الشيء نفسه عند Google إن كان الدخول بـGoogle مفعّلاً.
3. Domains & Routes: اربط النطاق المخصص.

## مخاطر معروفة

- **`src/proxy.ts`** يعمل كـmiddleware بـNode.js. يقول OpenNext إن دعمه على Cloudflare **تجريبي**. هذا الملف يضبط CSP بـnonce وجلسة Supabase والتحويل إلى `/login`، فاختباره في البند 1 إلزامي.
- لم يُختبر التغليف محلياً، لأن Windows يرفض إنشاء symlink دون Developer Mode، ولا يوجد WSL أو Docker صالح. **أول بناء على Cloudflare هو أول اختبار للتغليف.** وقد يتجاوز حجم الـWorker حد الخطة المجانية، فيحتاج خطة Workers Paid.
- أصبح كل طلب يفتح اتصالاً جديداً بقاعدة البيانات، فالزمن أعلى من Vercel. ‏Hyperdrive من Cloudflare يقلل ذلك لاحقاً، لكنه يربط المشروع بـCloudflare أكثر.
- التغييرات المحفوظة على أجهزة المعلمين تحت الرابط القديم لا يراها الرابط الجديد.
