# Signage: videos on your shop TVs

## The simple way: Shopify only (no extra hosting)

1. **Upload a video:** Shopify admin → **Content → Files** → Upload. Use MP4 if you can (Canva: Share → Download → MP4).
2. **Copy its link:** click the uploaded file and copy its link (it starts with `https://cdn.shopify.com/videos/...`).
3. **Paste it into the signage page:** Shopify admin → **Online Store → Pages → Signage**. Put one link per line, in the order they should play, then Save.
   - Type `[mute]` anywhere on the page to play without sound.
   - Need a different screen to show different videos? Make another page, for example `signage-window`, and point that TV at `attiregeeks.com/pages/signage-window`.
4. **On the TV:** install the Signage app from
   **https://github.com/arsh981/signage/releases/latest/download/Signage.apk**
   (on Fire TV / Google TV, use the free *Downloader* app and type that address). Open it. When it asks for the address, keep `https://attiregeeks.com/pages/signage` and press Save.

The TV checks the page every 30 seconds and saves the videos on the box, so they keep playing without internet. It also starts by itself after a power cut. To open the app menu, press **Back** or **Menu** on the remote.

The page isn't in your shop's menu, so customers won't see it unless they have the link.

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
3. Wait about 5 minutes for the green tick. The newest app is then always at https://github.com/arsh981/signage/releases/latest/download/Signage.apk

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
2. Open **Signage**. The first time, it asks for the server address. `https://signage.attiregeeks.com` is already filled in. Press **Save**.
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
