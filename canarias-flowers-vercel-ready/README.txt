رفع المشروع على Vercel
1) ارفع محتويات الفولدر ده على GitHub في Repository خاص (Private)، أو من الترمينال داخل الفولدر:  npx vercel
2) في Vercel: Add New > Project > اختار الـ Repository > Deploy (Framework: Other)
3) افتح المشروع > Storage > Upstash for Redis > Create > Connect to Project
4) Deployments > Redeploy   (لازم، علشان متغيرات قاعدة البيانات تتقري)
المتجر: https://اسم-المشروع.vercel.app     الأدمن: /admin

لتغيير كلمة السر: Settings > Environment Variables: ضيف ADMIN_EMAIL و ADMIN_PASSWORD ثم Redeploy.
