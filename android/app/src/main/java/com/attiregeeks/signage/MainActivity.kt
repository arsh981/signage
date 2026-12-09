package com.attiregeeks.signage

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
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
    private lateinit var playerView: PlayerView
    private lateinit var message: TextView
    private var player: ExoPlayer? = null

    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private val busy = AtomicBoolean(false)
    private var running = false

    /** Version of the playlist on screen; null while nothing is playing (unpaired, starting up). */
    private var playingVersion: String? = null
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

        root.addView(playerView, FrameLayout.LayoutParams(match, match))
        root.addView(message, FrameLayout.LayoutParams(match, match))
        root.addView(touchLayer, FrameLayout.LayoutParams(match, match))
        setContentView(root)
        hideSystemUi()
        showMessage("Starting…")
    }

    override fun onStart() {
        super.onStart()
        running = true
        if (prefs.serverUrl.isBlank()) {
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
        if (playingVersion == null) showMessage("Connecting to\n${prefs.serverUrl}…")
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
                if (isPageMode(server)) doPageSync(server) else doSync(server, allowReRegister = true)
            } catch (e: Exception) {
                main.post {
                    if (running && playingVersion == null) {
                        showMessage("Can't reach the server.\nRetrying…\n\n${prefs.serverUrl}\n${e.message ?: ""}")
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

    // ---------------------------------------------------------------- Shopify page mode

    private fun isPageMode(url: String) = url.contains("/pages/")

    /** Runs on the background thread. Reads the video links from the page and plays them in order. */
    private fun doPageSync(pageUrl: String) {
        val api = Api(pageUrl, BuildConfig.VERSION_NAME)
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

        val items = JSONArray()
        for (u in urls) {
            val ext = u.substringBefore('?').substringAfterLast('.').lowercase()
            items.put(JSONObject().put("id", sha1(u).take(20)).put("ext", ext).put("size", 0).put("url", u))
        }
        val name = Uri.parse(pageUrl).lastPathSegment ?: "This screen"
        val cfg = JSONObject()
            .put("paired", true)
            .put("screen", JSONObject().put("name", name).put("muted", muted))
            .put("playlist", JSONObject().put("version", sha1(urls.joinToString("\n") + muted).take(16)).put("items", items))
        downloadAndApply(api, null, cfg)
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
            val id = o.optString("id")
            val ext = o.optString("ext")
            if (!safe.matches(id) || !safe.matches(ext)) continue
            list.add(VideoInfo(id, ext, o.optLong("size"), o.optString("url")))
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
        val files = items.filter { cache.has(it) }.map { cache.fileFor(it) }

        if (files.isEmpty()) {
            stopPlayback()
            playingVersion = version
            val name = screen?.optString("name")?.takeIf { it.isNotBlank() } ?: "This screen"
            showMessage(
                if (items.isEmpty() && isPageMode(prefs.serverUrl)) "No videos yet.\n\nPaste video links into the page:\n${prefs.serverUrl}"
                else if (items.isEmpty()) "$name is connected.\n\nChoose a playlist for it in the dashboard."
                else "Getting videos ready…"
            )
            return
        }
        if (version == playingVersion && player != null) return

        playingVersion = version
        play(files, muted)
        if (!fromCache) cache.cleanup(items.map { cache.fileFor(it).name }.toSet())
    }

    private fun play(files: List<File>, muted: Boolean) {
        hideMessage()
        val p = player ?: ExoPlayer.Builder(this).build().also { ep ->
            player = ep
            playerView.player = ep
            ep.addListener(object : Player.Listener {
                override fun onPlayerError(error: PlaybackException) {
                    // Skip a video that won't play instead of stopping the whole screen.
                    main.postDelayed({
                        val pl = player ?: return@postDelayed
                        if (pl.mediaItemCount > 1) pl.seekToNextMediaItem() else pl.seekTo(0, 0L)
                        pl.prepare()
                        pl.play()
                    }, 3000)
                }
            })
        }
        p.setMediaItems(files.map { MediaItem.fromUri(Uri.fromFile(it)) }, true)
        p.repeatMode = Player.REPEAT_MODE_ALL
        p.volume = if (muted) 0f else 1f
        p.prepare()
        p.playWhenReady = true
    }

    private fun stopPlayback() {
        player?.stop()
        player?.clearMediaItems()
        playingVersion = null
    }

    private fun releasePlayer() {
        playerView.player = null
        player?.release()
        player = null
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
        val host = Uri.parse(prefs.serverUrl).host ?: prefs.serverUrl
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
            "Disconnect this screen (shows a new code)",
            "Allow auto-start after power on",
            "Exit app",
            "Close menu",
        )
        AlertDialog.Builder(this)
            .setTitle("Signage ${BuildConfig.VERSION_NAME} · ${prefs.serverUrl}")
            .setItems(options) { _, which ->
                when (which) {
                    0 -> { syncNow(); toast("Checking…") }
                    1 -> askServerUrl(firstRun = false)
                    2 -> {
                        prefs.token = null
                        prefs.lastConfig = null
                        stopPlayback()
                        cache.cleanup(emptySet())
                        showMessage("Getting a new code…")
                        syncNow()
                    }
                    3 -> openOverlaySettings()
                    4 -> finishAndRemoveTask()
                }
            }
            .show()
    }

    private fun askServerUrl(firstRun: Boolean) {
        val input = EditText(this)
        input.setText(prefs.serverUrl.ifBlank { BuildConfig.DEFAULT_SERVER })
        input.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        input.setSingleLine(true)
        input.setSelection(input.text.length)
        val box = FrameLayout(this)
        box.setPadding(56, 16, 56, 0)
        box.addView(input)

        AlertDialog.Builder(this)
            .setTitle("Video page address")
            .setMessage("Your Shopify signage page (for example attiregeeks.com/pages/signage), or a Signage dashboard address.")
            .setView(box)
            .setCancelable(!firstRun)
            .setPositiveButton("Save") { _, _ ->
                var url = input.text.toString().trim().trimEnd('/')
                if (url.isEmpty()) url = BuildConfig.DEFAULT_SERVER
                if (!url.startsWith("http://") && !url.startsWith("https://")) url = "https://$url"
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
            .setMessage("So the videos start by themselves when the TV or box is switched on, allow Signage to \"Display over other apps\" on the next screen.")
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
