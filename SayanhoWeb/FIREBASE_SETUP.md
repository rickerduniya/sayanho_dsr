# Firebase Setup Guide (`sayanho_dsr`)

This repo uses **Firebase Authentication** (Google Sign-In + Email/Password + Forgot Password) and **Cloud Firestore (Spark free plan)** with a hard cap of **5 cloud projects per user** (`slot_1`–`slot_5`) and **10 floor-plan images per project** (`floor_1`–`floor_10`).

Render (`Sayanho.Backend`) stays **100% stateless**: it only keeps the read-only `Data/schedule.db` and verifies Firebase ID tokens via `FirebaseAdmin`.

---

## 1. Create a Firebase Project (No Credit Card Required)
1. Open <https://console.firebase.google.com/> and sign in with your Google account.
2. Create a new project on the **Spark (no-cost)** plan.
3. Click the **Web (`</>`)** icon to register a web app and copy the config values.

## 2. Enable Authentication
In **Build → Authentication → Sign-in method**:
1. Enable **Google** (choose your support email).
2. Enable **Email/Password** (enables email signup, sign-in, and **Forgot password** reset emails automatically).
3. Go to **Authentication → Settings → Authorized domains** and add:
   - `sayanho-dsr.vercel.app`
   - `sayanhoweb.vercel.app` *(if still used)*
   - `localhost`
   - Any preview/custom domain you deploy to.
4. *(Optional)* Customize the reset email sender name/subject under **Authentication → Templates → Password reset**.

## 3. Create Cloud Firestore & Publish Rules
1. Go to **Build → Firestore Database → Create database**.
2. Choose **Standard edition**, pick a region closest to your users (e.g., `asia-south1` Mumbai), and start in **Production mode**.
3. Open the **Rules** tab and paste the contents of [`firestore.rules`](./firestore.rules), then click **Publish**.

## 4. Configure Frontend Environment Variables (Local & Vercel)
Copy [`Sayanho.Frontend/.env.example`](./Sayanho.Frontend/.env.example) to `Sayanho.Frontend/.env.local` for local dev, and add the same keys in **Vercel → Project Settings → Environment Variables**:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

*(Keep `VITE_API_URL=https://sayanho-g22t.onrender.com/api` in production.)*

Redeploy on Vercel after adding the env vars (Vite bakes `VITE_*` values at build time).

## 5. Configure Backend Secret on Render
1. In Firebase Console → **Project settings → Service accounts → Generate new private key**, download the JSON file.
2. **Never commit this JSON file to Git** (it is also ignored by `.gitignore`).
3. In **Render → `sayanho-backend` → Environment**, add:
   - `FIREBASE_PROJECT_ID` = your Firebase project ID
   - `FIREBASE_CREDENTIALS_JSON` = the full service account JSON string (or a base64-encoded version of it)
   - `ALLOWED_ORIGINS` = `https://sayanho-dsr.vercel.app` *(optional — already listed in `appsettings.Production.json`)*
4. Deploy/restart Render.

## 6. How Storage Fits Free Quotas (≤100 Users × 5 Projects)
- **Project JSON (SLD + Layout):** Gzipped with `pako` and Base64-encoded (`payloadGzipB64`). Typical size: **~10–80 KiB** per project (measured 24.8× reduction on the largest sample diagram in this repo).
- **Floor-plan images:** Resized/compressed client-side via Canvas to **WebP** (≤650 KB raw / ≤870 KB Base64) and saved under `assets/floor_1..floor_10`.
- **Local cache:** IndexedDB (`LayoutImageStore`) caches images with a SHA-256 hash so reopening a project skips re-downloading unchanged images (0 reads, 0 egress).
- **Overflow / backups:** Because Firestore Spark has no automated backups, users can always export/import full `.sayanho` files locally from the **File** menu or **Save to Cloud** dialog.
