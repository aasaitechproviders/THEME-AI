# ThemeAI — AI Photo Editions

A public app where anyone signs in with Google, picks a theme (Vice City, 1960s, Beach, Chinese, Canada, Thailand…), uploads their own photo or a family photo, and gets the same people back in that theme. Includes an admin panel.

```
backend/   index.js          ← single-file Lambda (Express + serverless-http)
           package.json
           .env.example
frontend/  src/App.js        ← whole React app (public site + /admin)
           src/App.css
           public/_redirects ← SPA routing for Cloudflare Pages
```

Same stack as BoutiqueAI: Lambda Function URL · MongoDB · S3 · sharp · Gemini on Vertex AI (same service account) · React (CRA) on Cloudflare Pages.

---

## 1. Backend — upload `theme-ai-lambda.zip` directly

The zip already contains `node_modules` (Linux x64 build of `sharp`), `google-service-account.json` (the same key as BoutiqueAI) and a `.env` with a generated `JWT_SECRET` and the Vertex defaults.

1. Lambda → **Create function**:
   - **Runtime:** Node.js 22.x (or 20.x)
   - **Architecture:** **x86_64** (must match the bundled `sharp`)
2. **Code → Upload from → .zip file** → `theme-ai-lambda.zip`. Set the handler to `index.handler`.
3. **Configuration → General:**
   - **Memory:** 1024 MB
   - **Timeout:** 5 min
4. **Configuration → Function URL → Create:**
   - Auth type `NONE`
   - Leave **CORS off** (Express already sends the headers)
5. **Configuration → Environment variables:** add these 6. Copy the Mongo, S3 and Google values from the BoutiqueAI Lambda.

| Key | Value |
|---|---|
| `MONGO_URI` | same cluster is fine (data goes to DB `theme_ai`) |
| `AWS_S3_BUCKET` | same bucket as BoutiqueAI |
| `S3_PUBLIC_BASE_URL` | e.g. `https://<bucket>.s3.ap-southeast-2.amazonaws.com` |
| `GOOGLE_CLIENT_ID` | the BoutiqueAI OAuth Web client ID |
| `ADMIN_EMAIL` | your admin login |
| `ADMIN_PASSWORD` | your admin password |

Optional overrides: `AWS_S3_REGION` (default `ap-southeast-2`), `VERTEX_LOCATION` (default `global`), `VERTEX_MODEL`, `DEFAULT_DAILY_LIMIT`.

6. **Permissions:** the execution role needs `s3:PutObject`, `s3:GetObject` and `s3:DeleteObject` on the bucket. `theme-ai/*` must be publicly readable, like the BoutiqueAI images.
7. **Check:** open `https://<function-url>/health`. Every value under `config` should be `true`.

**Before production:** rotate the service-account key, `JWT_SECRET` and `ADMIN_PASSWORD`. Put the new key file in the zip, or point `GOOGLE_SERVICE_ACCOUNT_FILE` at it.

To rebuild the zip from source (on Mac or Linux):
```bash
cd backend && cp /path/to/google-service-account.json .
npm install --omit=dev --os=linux --cpu=x64 --libc=glibc
zip -r ../theme-ai-lambda.zip . -x package-lock.json
```

## 2. Google Sign-In

Go to Google Cloud Console → Credentials → open the OAuth Web client. Under **Authorized JavaScript origins**, add your site URL (e.g. `https://theme-ai.pages.dev` and your custom domain). No redirect URI is needed.

## 3. Frontend — Cloudflare Pages

**Quickest: direct upload.**
1. Unzip `theme-ai-frontend-build.zip`.
2. Edit **`config.js`** and set `API_URL` to your Function URL.
3. Cloudflare → Workers & Pages → Create → Pages → **Upload assets** → upload the folder.

**From source (Git or local build):** use `theme-ai-frontend-source.zip`.
- **Build command:** `npm run build`
- **Output directory:** `build`
- After the first deploy, edit `public/config.js` (or set the env var `REACT_APP_API_URL`).

`config.js` is served with no-cache, so you can change the API URL at any time without a rebuild.

## 4. First run

1. Open `https://yoursite/admin` and log in.
2. **Settings:** set the app name and tagline, upload your **company logo (transparent PNG)** as the watermark, and adjust size, opacity and position.
3. **Themes → New theme:**
   - Enter the name, a short public description and the **AI prompt** (era, outfits, hair, location, lighting, colours, mood).
   - Upload a cover and 1–4 reference images.
   - Fill in the creator details: name, @handle, link and photo.
4. Save, then use **Test this theme** with any photo. Tests aren't counted or saved. Tweak the prompt or references until it looks right, then switch it **Active**.
5. Share the theme link: `https://yoursite/t/<slug>`.

## How it behaves

- **Limit:** 2 photos per user per day (IST day). Change the global value in Settings, or override it per customer. It's enforced atomically, so double-taps can't exceed it.
- **Failures don't cost a credit:** if Gemini fails or blocks a photo, the slot is released and the error is logged in Admin → Generations.
- **Theme requests:** users request themes and see the status and your note. The admin can turn a request into a theme in one click, with the requester pre-filled as creator.
- **Customers:** search, view all their photos, block, override the limit, or delete the customer with all their photos.
- **Kill switch:** Settings → turn off "Generation enabled" to pause everything, e.g. for cost control.
- **Cost:** an estimated Gemini cost per generation is shown on the dashboard.

## Devices tested

Every screen (home, theme, upload → generate → result, My Photos, requests, and all admin pages including drawers and modals) was checked for layout and horizontal overflow on:
- iPhone SE 375, iPhone 14 390, Android 412, phone landscape 844×390
- iPad 768, iPad Air 820, iPad landscape 1024, iPad Pro 1366
- Laptop 1366, desktop 1680

On touch devices, inputs use 16px text so iOS doesn't zoom in, hover effects are turned off, and safe areas and `dvh` units handle the notch and browser bars.
