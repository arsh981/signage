# Signage: videos on your shop TVs

## Your dashboard: Shopify admin → Content → Metaobjects → Signage screens

Everything lives on attiregeeks.com (Shopify). No extra hosting.

**Each TV is one "Signage screen" entry** with:
- **Name**, e.g. "Meat counter", "Front window"
- **Videos**: click *Add* to pick videos from Shopify Files (or upload new ones there), and drag to reorder
- **Mute**: True = no sound

Save, and the TVs showing that screen update within about 30 seconds. To add another TV, click **Add entry**.

**Uploading new videos:** Shopify admin → **Content → Files** → Upload (MP4 works best; Canva: Share → Download → MP4). Or upload straight from the *Videos → Add* picker.

**Setting up a TV**
1. Install the app from **https://attiregeeks.com/apk** (same file as the GitHub release)
   (Fire TV / Google TV: use the free *Downloader* app and type that address).
2. Open **SignageGeeks**. The address `https://attiregeeks.com/pages/signage` is already filled in: press **Save**.
3. If you have more than one screen entry, the TV asks **"Which screen is this TV?"**: pick one.
4. Allow "Display over other apps" when asked, so it starts by itself after a power cut.

Videos are saved on the TV box, so they keep playing without internet. To open the app menu, press **Back** or **Menu** on the remote (or long-press the screen). From there you can choose a different screen, check for changes, or exit.

**How it works (for reference):** the theme file `templates/page.signage-feed.liquid` (copy in `shopify/`) turns the Signage screens into a small list the app reads at `attiregeeks.com/pages/signage?view=signage-feed`. Don't delete the "Signage" page or that theme file. If you switch to a new theme, copy that file into it.

---

# Advanced: your own dashboard server (optional)

Everything below is only needed if you later want the full dashboard, with pairing codes, online status and playlists per screen. It needs a host such as Railway.

## Signage dashboard

Show your videos on TVs (in the shop, the window, the counter) and change them from any phone or computer.

**What's in this folder**

| Folder | What it is |
|---|---|
| `server/` | The website, meant for **signage.attiregeeks.com**. You sign in, upload videos, make playlists and choose what each TV plays. |
| `android/` | The **Signage** Android app for the TV box, Google TV, Fire TV, an Android TV, or a tablet. It plays the videos full screen on a loop. |
| `.github/workflows/` | Builds the app file (`Signage.apk`) for you on GitHub, so you don't need Android Studio. |

**How it works**

1. Upload videos on the website and put them in a playlist (for example "Weekend specials").
2. Open the Signage app on the TV. It shows a 6-digit code.
3. On the website, go to **Screens → Add screen**, type the code and choose a playlist. The TV starts playing.
4. Change the playlist at any time. The TVs update within about 30 seconds.

The app saves every video on the TV box, so it **keeps playing if the internet goes down**. It also **starts by itself after a power cut**.

---

## Step 1: Put the project on GitHub (free)

1. Make a free account at github.com.
2. Create a **new private repository**, for example `signage`.
3. Click **"uploading an existing file"** and drag in everything inside this folder, including the hidden `.github` folder. (On a Mac, press Cmd + Shift + . in Finder to see hidden folders.) Click **Commit changes**.

## Step 2: Get the Android app (APK)

1. In your repository, open the **Actions** tab. If GitHub asks, enable workflows.
2. Click **Build Android APK**, then **Run workflow**. It runs by itself whenever the app code changes.
3. Wait about 5 minutes for the green tick. The newest app is then always at https://github.com/arsh981/signage/releases/latest/download/SignageGeeks.apk

*If you have Android Studio, you can instead open the `android` folder and choose Build → Build APK(s).*

## Step 3: Put the website online at signage.attiregeeks.com

Shopify (or any normal shop website) can't run this server itself. You host it on a small cloud service, then point a **subdomain** of attiregeeks.com at it. These steps use **Railway** (railway.com). Any host that runs Docker and has permanent storage will work the same way.

1. Sign in to Railway with your GitHub account. Choose **New Project → Deploy from GitHub repo** and pick your `signage` repository.
2. Open the service's **Settings** and set **Root Directory** to `/server`. Railway will find the `Dockerfile`.
3. Under **Variables**, add:
   - `ADMIN_PASSWORD`: the password you'll use to sign in. Make it long.
   - `DATA_DIR` = `/data`
4. Add a **Volume** to the service with mount path **`/data`**. This is where your videos are kept. Without it, uploads disappear when the server restarts. Make it big enough for your videos, for example 5–10 GB.
5. Under **Networking**, click **Generate Domain** and test that address in your browser. Then add a **Custom Domain**: `signage.attiregeeks.com`. Railway shows you a **CNAME** value.
6. Go to wherever attiregeeks.com's DNS is managed. If you bought the domain through Shopify, that's Shopify's domain settings. Add a **CNAME** record:
   - Name / host: `signage`
   - Value / points to: the value Railway gave you

   Your shop at attiregeeks.com is not affected. After a few minutes, `https://signage.attiregeeks.com` opens the Signage sign-in page.

Railway charges a small monthly fee based on usage. Check its current pricing.

## Step 4: Set up each TV

1. **Install the APK** on the TV box. Turn on "Install unknown apps" for the app you install from. Common ways to install:
   - **Fire TV / Google TV:** install the free **Downloader** app and enter the link to your APK. You can also copy the APK with a USB stick or the "Send Files to TV" app.
   - **Android tablet:** open the APK file and tap Install.
2. Open **SignageGeeks**. The first time, it asks for the server address. `https://signage.attiregeeks.com` is already filled in. Press **Save**.
3. When asked, allow **"Display over other apps"**. This lets the app start by itself after the box is switched on.
4. The TV now shows a **6-digit code**. On the website, go to **Screens → Add screen**, enter the code, give the screen a name (for example "Meat counter"), and pick a playlist.

**On the TV remote:** press **Back** or **Menu**, or press **OK three times**, to open the app menu. On a touch screen, long-press anywhere. From the menu you can check for changes, change the server, disconnect the screen, or exit.

## No Android box? Use the browser player

Any screen with a web browser can open **https://signage.attiregeeks.com/player**. It shows a code and plays the same way. The Android app is still better: it saves videos for offline playback and starts by itself after a power cut. Most browsers only start video automatically with the sound **muted**.

---

## Tips for videos

- Export as **MP4 (H.264), 1080p**. Canva: Share → Download → MP4 Video.
- Keep files small and fast to download, ideally under 200 MB each. The maximum upload is 2 GB, which you can change with the `MAX_UPLOAD_MB` variable.
- Tick **Mute sound** on a screen in the dashboard if that TV should stay silent.
- To change the address the app suggests, edit `DEFAULT_SERVER` in `android/app/build.gradle.kts`.

## Running it on your own computer (for testing)

```
cd server
npm install
ADMIN_PASSWORD=yourpassword npm start
```
Then open http://localhost:3000. In the TV app, use your computer's local address, for example `http://192.168.1.20:3000`.

## Settings (server environment variables)

| Variable | Meaning | Default |
|---|---|---|
| `ADMIN_PASSWORD` | Dashboard password (required) | none |
| `DATA_DIR` | Where videos and settings are saved | `server/data` |
| `PORT` | Web port | `3000` |
| `MAX_UPLOAD_MB` | Largest video upload in MB | `2048` |

## Hosting hub.attiregeeks.com on Cloudflare

The hub (landing page, `/signage/` dashboard, `/apk`, and `/loyalty`) is set up to run as a Cloudflare Worker named `attiregeeks-hub`:

- `wrangler.jsonc` tells Cloudflare to run `hub/build.sh` and serve the `public/` folder.
- `cloudflare/worker.js` handles the three special addresses: `/signage` adds the trailing slash, `/apk` sends you to the latest app download, and `/loyalty` shows the LoyaltyGeeks app from its own host.
- `vercel.json` stays until hub.attiregeeks.com has fully moved, so the old Vercel copy keeps working meanwhile. Delete it (and the Vercel project) afterwards.

To deploy by hand: `npx wrangler deploy`. Normally Cloudflare deploys by itself whenever `main` changes.
