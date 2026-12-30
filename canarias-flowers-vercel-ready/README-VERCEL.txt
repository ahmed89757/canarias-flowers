CANARIAS FLOWERS — VERCEL DEPLOYMENT

Project structure
- public/index.html: storefront
- public/admin.html: Arabic admin dashboard (/admin)
- api/index.js: Vercel Node.js serverless API
- vercel.json: routes /api/* to the API function

REQUIRED BEFORE FIRST DEPLOY
1. Import this folder/repository into Vercel. Framework Preset: Other.
2. Create/connect an Upstash Redis database from Vercel Storage (or use an existing Upstash Redis REST database).
3. In Vercel > Project > Settings > Environment Variables, add:
   - KV_REST_API_URL = the Upstash Redis REST URL
   - KV_REST_API_TOKEN = the Upstash Redis REST token
   - ADMIN_EMAIL = the administrator login email
   - ADMIN_PASSWORD = a new, unique, strong password (at least 16 characters recommended)
   Apply these variables to Production (and Preview if needed).
4. Redeploy after adding the variables.
5. Test:
   - https://YOUR-DOMAIN.vercel.app/
   - https://YOUR-DOMAIN.vercel.app/admin
   - Admin login with ADMIN_EMAIL and ADMIN_PASSWORD.

IMPORTANT
- Do not commit Redis tokens or passwords to GitHub.
- The API now refuses administrator login unless ADMIN_EMAIL and ADMIN_PASSWORD are configured in Vercel. It does not use the embedded fallback credential.
- The project stores products, orders, settings and uploaded product/receipt images in Redis. Vercel's temporary filesystem is not used for production data.
- The included run-local.js is for local preview only and is excluded from deployment.
- First launch starts with sample products and default store/payment settings if Redis has no cf:db record. Review/change these from the admin dashboard before accepting real orders.
- Verify the bank transfer details and business/contact information shown by the storefront before going live.
- This package does not connect a custom domain or change any existing Vercel project.
