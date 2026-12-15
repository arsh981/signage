package com.attiregeeks.signage

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.text.InputType
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.text.style.RelativeSizeSpan
import android.text.style.StyleSpan
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import android.widget.Toast
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Full-screen signage player. Two ways to get videos:
 *  - Shopify page mode (address contains "/pages/"): reads video links pasted into a web page,
 *    e.g. https://attiregeeks.com/pages/signage, and plays them in order. Write [mute] on the page for no sound.
 *  - Dashboard mode (any other address): uses the Signage dashboard server with pairing codes.
 *  - First run: asks for the server address, then shows a 6-digit code to enter in the dashboard.
 *  - Once connected: downloads the playlist's videos and plays them on a loop.
 *  - Checks the server every 30 seconds for changes; keeps playing offline from local storage.
 *  - Press BACK or MENU on the remote (or long-press the screen) for the settings menu.
 */
@androidx.annotation.OptIn(markerClass = [UnstableApi::class])
class MainActivity : Activity() {

    private lateinit var prefs: Prefs
    private lateinit var cache: MediaCache
    private lateinit var updater: Updater
    private lateinit var playerView: PlayerView
    private lateinit var imageView: ImageView
    private lateinit var message: TextView
    private var player: ExoPlayer? = null

    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private val busy = AtomicBoolean(false)
    private var running = false

    /** Version of the playlist on screen; null while nothing is playing (unpaired, starting up). */
    private var playingVersion: String? = null
    /** What is on screen: videos and images in order. */
    private class Slide(val file: File, val isImage: Boolean, val seconds: Int)
    private var slides: List<Slide> = emptyList()
    private var slideIndex = 0
    private var slidesMuted = false
    private val nextSlide = Runnable { showSlide(slideIndex + 1) }

    private var okPresses = 0
    private var lastOkPress = 0L

    private val pollTask = object : Runnable {
        override fun run() {
            if (!running) return
            syncNow()
            main.postDelayed(this, if (playingVersion == null) 10_000L else 30_000L)
        }
    }

    // ---------------------------------------------------------------- lifecycle

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        cache = MediaCache(this)
        updater = Updater(this) { main.post { offerUpdate() } }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val match = ViewGroup.LayoutParams.MATCH_PARENT
        val root = FrameLayout(this)
        root.setBackgroundColor(Color.BLACK)

        playerView = PlayerView(this)
        playerView.useController = false
        playerView.resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
        playerView.setShutterBackgroundColor(Color.BLACK)
        playerView.keepScreenOn = true

        message = TextView(this)
        message.setTextColor(Color.WHITE)
        message.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26f)
        message.gravity = Gravity.CENTER
        message.setPadding(48, 48, 48, 48)
        message.setBackgroundColor(Color.BLACK)

        // Invisible layer on top so a long-press on touch screens opens the menu.
        val touchLayer = View(this)
        touchLayer.isLongClickable = true
        touchLayer.setOnLongClickListener { showMenu(); true }

        imageView = ImageView(this)
        imageView.scaleType = ImageView.ScaleType.FIT_CENTER
        imageView.setBackgroundColor(Color.BLACK)
        imageView.visibility = View.GONE

        root.addView(playerView, FrameLayout.LayoutParams(match, match))
        root.addView(imageView, FrameLayout.LayoutParams(match, match))
        root.addView(message, FrameLayout.LayoutParams(match, match))
        root.addView(touchLayer, FrameLayout.LayoutParams(match, match))
        setContentView(root)
        hideSystemUi()
        showMessage("Starting…")
    }

    override fun onStart() {
        super.onStart()
        running = true
        if (cloudAvailable() && !prefs.migratedToCloud) {
            // Earlier versions defaulted to the Shopify page; move them to SignageGeeks cloud once.
            prefs.migratedToCloud = true
            if (prefs.serverUrl == BuildConfig.DEFAULT_SERVER) {
                prefs.serverUrl = ""
                prefs.token = null
                prefs.lastConfig = null
            }
        }
        if (prefs.serverUrl.isBlank() && !cloudAvailable()) {
            askServerUrl(firstRun = true)
        } else {
            startWork()
        }
    }

    override fun onStop() {
        super.onStop()
        running = false
        main.removeCallbacks(pollTask)
        releasePlayer()
    }

    override fun onDestroy() {
        super.onDestroy()
        io.shutdownNow()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemUi()
    }

    @Suppress("DEPRECATION")
    private fun hideSystemUi() {
        window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                or View.SYSTEM_UI_FLAG_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN)
    }

    private fun startWork() {
        if (!running) return
        // Start playing what we already have straight away, even without internet.
        prefs.lastConfig?.let { applyConfig(it, fromCache = true) }
        if (playingVersion == null) showMessage("Connecting…")
        main.removeCallbacks(pollTask)
        main.post(pollTask)
        maybeAskOverlayPermission()
    }

    // ---------------------------------------------------------------- remote control

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        when (event.keyCode) {
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> {
                if (event.action == KeyEvent.ACTION_UP) showMenu()
                return true
            }
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> {
                if (event.action == KeyEvent.ACTION_UP) {
                    val now = SystemClock.uptimeMillis()
                    okPresses = if (now - lastOkPress < 1500) okPresses + 1 else 1
                    lastOkPress = now
                    if (okPresses >= 3) {
                        okPresses = 0
                        showMenu()
                    }
                }
                return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    @Deprecated("Deprecated in Java")
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        showMenu()
    }

    // ---------------------------------------------------------------- syncing with the server

    private fun syncNow() {
        if (!busy.compareAndSet(false, true)) return
        val server = prefs.serverUrl
        io.execute {
            try {
                when {
                    isCloudMode(server) -> doCloudSync(allowReRegister = true)
                    isPageMode(server) -> doPageSync(server)
                    else -> doSync(server, allowReRegister = true)
                }
                // After the screen is up to date: is there a newer app? (at most every 6 hours)
                if (isCloudMode(server)) updater.checkInBackground(Api(BuildConfig.CLOUD_URL, BuildConfig.VERSION_NAME))
            } catch (e: Exception) {
                main.post {
                    if (running && playingVersion == null) {
                        showMessage("Can't reach the internet or server.\nRetrying…\n\n${e.message ?: ""}")
                    }
                }
            } finally {
                busy.set(false)
            }
        }
    }

    /** Runs on the background thread. */
    private fun doSync(server: String, allowReRegister: Boolean) {
        val api = Api(server, BuildConfig.VERSION_NAME)
        val token: String = prefs.token ?: api.register("${Build.MANUFACTURER} ${Build.MODEL}")
            .getString("token")
            .also { prefs.token = it }

        val resp = api.config(token)
        if (resp.code == 404 && allowReRegister) {
            // This screen was removed in the dashboard: start over with a new code.
            prefs.token = null
            prefs.lastConfig = null
            main.post { stopPlayback() }
            doSync(server, allowReRegister = false)
            return
        }
        val cfg = resp.body
        if (resp.code != 200 || cfg == null) throw IOException("Server error (HTTP ${resp.code})")

        if (!cfg.optBoolean("paired")) {
            val code = cfg.optString("code")
            main.post { showPairing(code) }
            return
        }

        downloadAndApply(api, token, cfg)
    }

    /** Runs on the background thread: fetches any missing videos, then switches the screen over. */
    private fun downloadAndApply(api: Api, token: String?, cfg: JSONObject) {
        val items = parseItems(cfg)
        items.forEachIndexed { i, item ->
            if (!cache.has(item)) {
                main.post {
                    if (running && playingVersion == null) showMessage("Downloading videos… ${i + 1} of ${items.size}")
                }
                cache.download(api, token, item)
            }
        }
        val json = cfg.toString()
        prefs.lastConfig = json
        main.post { applyConfig(json, fromCache = false) }
    }

    // ---------------------------------------------------------------- SignageGeeks cloud (hub Worker)

    private fun cloudAvailable() = BuildConfig.CLOUD_URL.isNotBlank()

    private fun isCloudMode(url: String) = url.isBlank() && cloudAvailable()

    /** Runs on the background thread. */
    private fun doCloudSync(allowReRegister: Boolean) {
        val api = Api(BuildConfig.CLOUD_URL, BuildConfig.VERSION_NAME)
        val token: String = prefs.token ?: run {
            val r = api.rpc("device_register", JSONObject().put("p_model", "${Build.MANUFACTURER} ${Build.MODEL}"))
            val body = r.body
            if (r.code != 200 || body == null || body.optString("token").isBlank()) {
                throw IOException("Could not get a code (HTTP ${r.code})")
            }
            body.getString("token").also { prefs.token = it }
        }
        val resp = api.rpc("device_config", JSONObject().put("p_token", token).put("p_app_version", BuildConfig.VERSION_NAME))
        val cfg = resp.body
        if (resp.code != 200 || cfg == null) throw IOException("Server error (HTTP ${resp.code})")
        if (cfg.optString("error") == "unknown_device") {
            // This TV was removed in the dashboard: get a new code.
            prefs.token = null
            prefs.lastConfig = null
            main.post { stopPlayback() }
            if (allowReRegister) doCloudSync(allowReRegister = false)
            return
        }
        if (!cfg.optBoolean("paired")) {
            val code = cfg.optString("code")
            main.post { showPairing(code) }
            return
        }
        if (cfg.optBoolean("blocked")) {
            prefs.lastConfig = null
            val msg = cfg.optString("message").ifBlank { "This screen's subscription has ended." }
            main.post {
                if (running) {
                    stopPlayback()
                    showMessage(msg)
                }
            }
            return
        }
        downloadAndApply(api, null, cfg)
    }

    // ---------------------------------------------------------------- Shopify page mode

    private fun isPageMode(url: String) = url.contains("/pages/")

    /**
     * Runs on the background thread. First asks the theme for the "Signage screens" list
     * (page?view=signage-feed, built from Shopify admin → Content → Metaobjects).
     * If the theme doesn't have it, falls back to video links pasted into the page.
     */
    private fun doPageSync(pageUrl: String) {
        val api = Api(pageUrl, BuildConfig.VERSION_NAME)
        val feedUrl = pageUrl.substringBefore('?') + "?view=signage-feed&t=" + (System.currentTimeMillis() / 30_000)
        val feed: JSONObject? = try {
            val text = api.fetchText(feedUrl).trim()
            if (text.startsWith("{")) JSONObject(text) else null
        } catch (e: Exception) {
            null
        }
        val screens = feed?.optJSONArray("screens")
        if (screens != null) {
            syncFromFeed(api, pageUrl, screens)
        } else {
            syncFromLinks(api, pageUrl)
        }
    }

    private fun syncFromFeed(api: Api, pageUrl: String, screens: JSONArray) {
        if (screens.length() == 0) {
            main.post {
                if (running) {
                    stopPlayback()
                    showMessage("No screens yet.\n\nIn Shopify admin go to Content → Metaobjects → Signage screens\nand add one.")
                }
            }
            return
        }
        var chosen: JSONObject? = null
        for (i in 0 until screens.length()) {
            val o = screens.optJSONObject(i) ?: continue
            if (o.optString("handle") == prefs.screenHandle) chosen = o
        }
        if (chosen == null && screens.length() == 1) {
            chosen = screens.optJSONObject(0)
            prefs.screenHandle = chosen?.optString("handle") ?: ""
        }
        if (chosen == null) {
            main.post { askWhichScreen(screens) }
            return
        }

        val videos = chosen.optJSONArray("videos") ?: JSONArray()
        val urls = ArrayList<String>()
        for (i in 0 until videos.length()) {
            var u = videos.optJSONObject(i)?.optString("url") ?: continue
            if (u.isBlank()) continue
            if (u.startsWith("//")) u = "https:$u"
            urls.add(u)
        }
        playUrls(api, chosen.optString("name").ifBlank { "This screen" }, urls, chosen.optBoolean("muted"))
    }

    /** Fallback: video links pasted straight into the page's text. */
    private fun syncFromLinks(api: Api, pageUrl: String) {
        val html = api.fetchText(pageUrl)
        // Only look inside the page's main content, so header/footer videos are ignored.
        val start = html.indexOf("<main")
        val end = html.lastIndexOf("</main>")
        val region = if (start >= 0 && end > start) html.substring(start, end) else html
        val muted = region.contains("[mute]", ignoreCase = true)

        val rx = Regex("""(?:https?:)?//[^\s"'<>]+?\.(?:mp4|m4v|mov|webm)(?:\?[^\s"'<>]*)?""", RegexOption.IGNORE_CASE)
        val urls = ArrayList<String>()
        for (m in rx.findAll(region)) {
            var u = m.value.replace("&amp;", "&")
            if (u.startsWith("//")) u = "https:$u"
            // A pasted link usually appears twice in the HTML (link + text): keep it once.
            if (urls.isEmpty() || urls[urls.size - 1] != u) urls.add(u)
        }
        playUrls(api, Uri.parse(pageUrl).lastPathSegment ?: "This screen", urls, muted)
    }

    private fun playUrls(api: Api, name: String, urls: List<String>, muted: Boolean) {
        val items = JSONArray()
        for (u in urls) {
            var ext = u.substringBefore('?').substringAfterLast('.').lowercase()
            if (!Regex("^[a-z0-9]{1,5}$").matches(ext)) ext = "mp4"
            items.put(JSONObject().put("id", sha1(u).take(20)).put("ext", ext).put("size", 0).put("url", u))
        }
        val cfg = JSONObject()
            .put("paired", true)
            .put("screen", JSONObject().put("name", name).put("muted", muted))
            .put("playlist", JSONObject().put("version", sha1(urls.joinToString("\n") + muted).take(16)).put("items", items))
        downloadAndApply(api, null, cfg)
    }

    private var choosingScreen = false

    /** Shown on the TV when the shop has several screens and this TV hasn't picked one yet. */
    private fun askWhichScreen(screens: JSONArray) {
        if (!running || choosingScreen || isFinishing) return
        choosingScreen = true
        stopPlayback()
        showMessage("Choose which screen this TV is.")
        val names = Array(screens.length()) { i -> screens.optJSONObject(i)?.optString("name")?.ifBlank { null } ?: "Screen ${i + 1}" }
        AlertDialog.Builder(this)
            .setTitle("Which screen is this TV?")
            .setItems(names) { _, which ->
                prefs.screenHandle = screens.optJSONObject(which)?.optString("handle") ?: ""
                prefs.lastConfig = null
                showMessage("Loading ${names[which]}…")
                syncNow()
            }
            .setOnDismissListener { choosingScreen = false }
            .setCancelable(false)
            .show()
    }

    private fun sha1(text: String): String =
        MessageDigest.getInstance("SHA-1").digest(text.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }

    private fun parseItems(cfg: JSONObject): List<VideoInfo> {
        val arr = cfg.optJSONObject("playlist")?.optJSONArray("items") ?: return emptyList()
        val safe = Regex("^[A-Za-z0-9]{1,64}$")
        val list = ArrayList<VideoInfo>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val id = o.optString("id").replace("-", "")  // database ids are UUIDs with dashes
            val ext = o.optString("ext")
            if (!safe.matches(id) || !safe.matches(ext)) continue
            val isImage = o.optString("kind") == "image"
            val secs = o.optInt("duration", 10).coerceIn(2, 3600)
            list.add(VideoInfo(id, ext, o.optLong("size"), o.optString("url"), isImage, secs))
        }
        return list
    }

    // ---------------------------------------------------------------- playback

    private fun applyConfig(json: String, fromCache: Boolean) {
        if (!running) return
        val cfg = try { JSONObject(json) } catch (e: Exception) { return }
        if (!cfg.optBoolean("paired")) return
        val playlist = cfg.optJSONObject("playlist") ?: return
        val screen = cfg.optJSONObject("screen")
        val muted = screen?.optBoolean("muted") ?: false
        // A cached start uses a different marker so the first fresh sync always refreshes it.
        val version = (if (fromCache) "cache:" else "") + playlist.optString("version")
        val items = parseItems(cfg)
        val ready = items.filter { cache.has(it) }
        val files = ready.map { cache.fileFor(it) }

        if (files.isEmpty()) {
            stopPlayback()
            playingVersion = version
            val name = screen?.optString("name")?.takeIf { it.isNotBlank() } ?: "This screen"
            showMessage(
                if (items.isEmpty() && isPageMode(prefs.serverUrl)) "$name has no videos yet.\n\nAdd videos to it in Shopify admin →\nContent → Metaobjects → Signage screens."
                else if (items.isEmpty()) "$name is connected.\n\nChoose a playlist for it in the dashboard:\n${BuildConfig.DASHBOARD_URL}"
                else "Getting videos ready…"
            )
            return
        }
        if (version == playingVersion && slides.isNotEmpty()) return

        playingVersion = version
        play(ready.map { Slide(cache.fileFor(it), it.isImage, it.seconds) }, muted)
        if (!fromCache) cache.cleanup(items.map { cache.fileFor(it).name }.toSet())
    }

    private fun play(list: List<Slide>, muted: Boolean) {
        hideMessage()
        slides = list
        slidesMuted = muted
        showSlide(0)
    }

    private fun ensurePlayer(): ExoPlayer = player ?: ExoPlayer.Builder(this).build().also { ep ->
        player = ep
        playerView.player = ep
        ep.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) {
                // Video finished: go to the next item (a single video simply loops).
                if (state == Player.STATE_ENDED && slides.size > 1) showSlide(slideIndex + 1)
            }

            override fun onPlayerError(error: PlaybackException) {
                // Skip a video that won't play instead of stopping the whole screen.
                main.removeCallbacks(nextSlide)
                main.postDelayed(nextSlide, 3000)
            }
        })
    }

    private fun showSlide(i: Int) {
        main.removeCallbacks(nextSlide)
        if (!running || slides.isEmpty()) return
        slideIndex = ((i % slides.size) + slides.size) % slides.size
        val s = slides[slideIndex]
        if (s.isImage) {
            player?.pause()
            playerView.visibility = View.INVISIBLE
            val bmp = decodeForScreen(s.file)
            if (bmp == null) {
                main.postDelayed(nextSlide, 1000)
                return
            }
            imageView.setImageBitmap(bmp)
            imageView.visibility = View.VISIBLE
            if (slides.size > 1) main.postDelayed(nextSlide, s.seconds * 1000L)
        } else {
            imageView.visibility = View.GONE
            imageView.setImageDrawable(null)
            playerView.visibility = View.VISIBLE
            val p = ensurePlayer()
            p.setMediaItem(MediaItem.fromUri(Uri.fromFile(s.file)))
            p.repeatMode = if (slides.size == 1) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
            p.volume = if (slidesMuted) 0f else 1f
            p.prepare()
            p.playWhenReady = true
        }
    }

    /** Loads an image no bigger than the screen, so large photos don't run the TV box out of memory. */
    private fun decodeForScreen(file: File): Bitmap? = try {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, bounds)
        val dm = resources.displayMetrics
        val maxW = maxOf(dm.widthPixels, 1280)
        val maxH = maxOf(dm.heightPixels, 720)
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= maxW || bounds.outHeight / (sample * 2) >= maxH) sample *= 2
        BitmapFactory.decodeFile(file.absolutePath, BitmapFactory.Options().apply { inSampleSize = sample })
    } catch (e: Throwable) {
        null
    }

    private fun stopPlayback() {
        main.removeCallbacks(nextSlide)
        slides = emptyList()
        player?.stop()
        player?.clearMediaItems()
        imageView.setImageDrawable(null)
        imageView.visibility = View.GONE
        playerView.visibility = View.VISIBLE
        playingVersion = null
    }

    private fun releasePlayer() {
        main.removeCallbacks(nextSlide)
        slides = emptyList()
        playerView.player = null
        player?.release()
        player = null
        imageView.setImageDrawable(null)
        playingVersion = null
    }

    // ---------------------------------------------------------------- messages

    private fun showMessage(text: CharSequence) {
        message.text = text
        message.visibility = View.VISIBLE
    }

    private fun hideMessage() {
        message.visibility = View.GONE
    }

    private fun showPairing(code: String) {
        if (!running) return
        stopPlayback()
        val host = if (isCloudMode(prefs.serverUrl)) BuildConfig.DASHBOARD_URL else (Uri.parse(prefs.serverUrl).host ?: prefs.serverUrl)
        val pretty = if (code.length == 6) code.substring(0, 3) + " " + code.substring(3) else code
        val sb = SpannableStringBuilder()
        sb.append("Screen code\n\n")
        val start = sb.length
        sb.append(pretty)
        sb.setSpan(RelativeSizeSpan(3.2f), start, sb.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        sb.setSpan(StyleSpan(Typeface.BOLD), start, sb.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        val hint = sb.length
        sb.append("\n\nGo to $host → Screens → Add screen\nand enter this code.")
        sb.setSpan(ForegroundColorSpan(Color.LTGRAY), hint, sb.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        sb.setSpan(RelativeSizeSpan(0.7f), hint, sb.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        showMessage(sb)
    }

    // ---------------------------------------------------------------- menu & settings

    private fun showMenu() {
        if (isFinishing) return
        val options = arrayOf(
            "Check for changes now",
            "Change page / server address",
            "Choose which screen this TV is",
            "Disconnect this screen (shows a new code)",
            "Allow auto-start after power on",
            "Check for app update",
            "Exit app",
            "Close menu",
        )
        AlertDialog.Builder(this)
            .setTitle("SignageGeeks ${BuildConfig.VERSION_NAME}" + if (prefs.serverUrl.isBlank()) "" else " · ${prefs.serverUrl}")
            .setItems(options) { _, which ->
                when (which) {
                    0 -> { syncNow(); toast("Checking…") }
                    1 -> askServerUrl(firstRun = false)
                    2 -> {
                        prefs.screenHandle = ""
                        prefs.lastConfig = null
                        stopPlayback()
                        showMessage("Loading screens…")
                        syncNow()
                    }
                    3 -> {
                        prefs.token = null
                        prefs.lastConfig = null
                        stopPlayback()
                        cache.cleanup(emptySet())
                        showMessage("Getting a new code…")
                        syncNow()
                    }
                    4 -> openOverlaySettings()
                    5 -> {
                        toast("Checking for an update…")
                        io.execute {
                            val found = try { updater.checkNow(Api(BuildConfig.CLOUD_URL, BuildConfig.VERSION_NAME)) } catch (e: Exception) { false }
                            main.post { if (found) offerUpdate() else toast("This is the newest version (${BuildConfig.VERSION_NAME})") }
                        }
                    }
                    6 -> finishAndRemoveTask()
                }
            }
            .show()
    }

    /** A newer app has been downloaded: ask on screen, then hand it to Android's installer. */
    private fun offerUpdate() {
        if (isFinishing || !running || updater.offered) return
        updater.offered = true
        AlertDialog.Builder(this)
            .setTitle("SignageGeeks update")
            .setMessage("A new version of the SignageGeeks app is ready. Install it now? Your screen stays connected.")
            .setPositiveButton("Install") { _, _ -> updater.install(this) }
            .setNegativeButton("Later", null)
            .show()
    }

    private fun askServerUrl(firstRun: Boolean) {
        val input = EditText(this)
        input.setText(if (cloudAvailable()) prefs.serverUrl else prefs.serverUrl.ifBlank { BuildConfig.DEFAULT_SERVER })
        input.hint = if (cloudAvailable()) "Leave empty for SignageGeeks dashboard" else ""
        input.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        input.setSingleLine(true)
        input.setSelection(input.text.length)
        val box = FrameLayout(this)
        box.setPadding(56, 16, 56, 0)
        box.addView(input)

        AlertDialog.Builder(this)
            .setTitle("Video page address")
            .setMessage(if (cloudAvailable()) "Leave this EMPTY to use your SignageGeeks dashboard (recommended)." else "Your Shopify signage page (for example attiregeeks.com/pages/signage), or a Signage dashboard address.")
            .setView(box)
            .setCancelable(!firstRun)
            .setPositiveButton("Save") { _, _ ->
                var url = input.text.toString().trim().trimEnd('/')
                if (url.isEmpty() && !cloudAvailable()) url = BuildConfig.DEFAULT_SERVER
                if (url.isNotEmpty() && !url.startsWith("http://") && !url.startsWith("https://")) url = "https://$url"
                if (url != prefs.serverUrl) {
                    prefs.serverUrl = url
                    prefs.token = null
                    prefs.lastConfig = null
                    stopPlayback()
                }
                startWork()
            }
            .show()
    }

    private fun maybeAskOverlayPermission() {
        if (Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(this) || prefs.askedOverlay) return
        prefs.askedOverlay = true
        AlertDialog.Builder(this)
            .setTitle("Start automatically")
            .setMessage("So the videos start by themselves when the TV or box is switched on, allow SignageGeeks to \"Display over other apps\" on the next screen.")
            .setPositiveButton("Open settings") { _, _ -> openOverlaySettings() }
            .setNegativeButton("Not now", null)
            .show()
    }

    private fun openOverlaySettings() {
        if (Build.VERSION.SDK_INT < 23) {
            toast("Auto-start is already allowed on this device")
            return
        }
        try {
            startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
        } catch (e: Exception) {
            try {
                startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION))
            } catch (e2: Exception) {
                toast("This device has no such setting. Auto-start may still work: restart the device to test.")
            }
        }
    }

    private fun toast(text: String) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()
}
