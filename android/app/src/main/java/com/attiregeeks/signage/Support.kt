package com.attiregeeks.signage

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Saved settings on the device. SharedPreferences is safe to use from any thread. */
class Prefs(ctx: Context) {
    private val sp = ctx.getSharedPreferences("signage", Context.MODE_PRIVATE)

    var serverUrl: String
        get() = sp.getString("server", "") ?: ""
        set(v) { sp.edit().putString("server", v).apply() }

    var token: String?
        get() = sp.getString("token", null)
        set(v) { sp.edit().putString("token", v).apply() }

    /** Last playlist received from the server, so the screen keeps playing offline. */
    var lastConfig: String?
        get() = sp.getString("lastConfig", null)
        set(v) { sp.edit().putString("lastConfig", v).apply() }

    /** Which "Signage screen" entry (Shopify metaobject handle) this TV plays. */
    var screenHandle: String
        get() = sp.getString("screenHandle", "") ?: ""
        set(v) { sp.edit().putString("screenHandle", v).apply() }

    var migratedToCloud: Boolean
        get() = sp.getBoolean("migratedToCloud", false)
        set(v) { sp.edit().putBoolean("migratedToCloud", v).apply() }

    var askedOverlay: Boolean
        get() = sp.getBoolean("askedOverlay", false)
        set(v) { sp.edit().putBoolean("askedOverlay", v).apply() }
}

/** One video in the playlist, as sent by the server. */
/** One item in the playlist: a video, or an image shown for [seconds]. */
data class VideoInfo(
    val id: String, val ext: String, val size: Long, val url: String,
    val isImage: Boolean = false, val seconds: Int = 10,
)

/** Talks to the signage server. All calls block, so run them off the main thread. */
class Api(base: String, private val appVersion: String, private val anonKey: String? = null) {
    private val base = base.trim().trimEnd('/')

    class Response(val code: Int, val body: JSONObject?)

    fun register(model: String): JSONObject {
        val r = request("POST", "/api/device/register", null, JSONObject().put("model", model))
        val body = r.body
        if (r.code != 200 || body == null) throw IOException("Could not register with the server (HTTP ${r.code})")
        return body
    }

    fun config(token: String): Response = request("GET", "/api/device/config", token, null)

    /** SignageGeeks cloud: call a device function (same calls the old Supabase backend took). */
    fun rpc(fn: String, body: JSONObject): Response = request("POST", "/rest/v1/rpc/$fn", null, body)

    /** SignageGeeks cloud: newest app version, as { versionCode, url }. */
    fun latestApp(): Response = request("GET", "/app-version", null, null)

    /** Downloads a video. [pathOrUrl] is a server path ("/api/...") or a full web address. */
    fun download(pathOrUrl: String, token: String?, dest: File) {
        val absolute = pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")
        val conn = if (absolute) URL(pathOrUrl).openConnection() as HttpURLConnection else open(pathOrUrl, token)
        conn.instanceFollowRedirects = true
        conn.connectTimeout = 20_000
        conn.readTimeout = 60_000
        try {
            val code = conn.responseCode
            if (code != 200) throw IOException("Video download failed (HTTP $code)")
            conn.inputStream.use { input ->
                FileOutputStream(dest).use { out -> input.copyTo(out, 64 * 1024) }
            }
        } finally {
            conn.disconnect()
        }
    }

    /** Reads a web page (used for Shopify page mode). */
    fun fetchText(url: String): String {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.instanceFollowRedirects = true
        conn.connectTimeout = 15_000
        conn.readTimeout = 30_000
        conn.setRequestProperty("User-Agent", "SignageGeeks/$appVersion (Android)")
        conn.setRequestProperty("Cache-Control", "no-cache")
        try {
            val code = conn.responseCode
            if (code == 404) throw IOException("Page not found (check the page address and that the page is visible)")
            if (code != 200) throw IOException("Could not open the page (HTTP $code)")
            return conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    private fun open(path: String, token: String?): HttpURLConnection {
        val conn = URL(base + path).openConnection() as HttpURLConnection
        conn.setRequestProperty("X-App-Version", appVersion)
        if (token != null) conn.setRequestProperty("Authorization", "Bearer $token")
        return conn
    }

    private fun request(method: String, path: String, token: String?, body: JSONObject?): Response {
        val conn = open(path, token)
        conn.connectTimeout = 15_000
        conn.readTimeout = 30_000
        conn.requestMethod = method
        conn.setRequestProperty("Accept", "application/json")
        if (anonKey != null) {
            conn.setRequestProperty("apikey", anonKey)
            conn.setRequestProperty("Authorization", "Bearer $anonKey")
        }
        try {
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            val json = try {
                if (text.isNotBlank()) JSONObject(text) else null
            } catch (e: Exception) {
                null
            }
            return Response(code, json)
        } finally {
            conn.disconnect()
        }
    }
}

/** Keeps downloaded videos on the device so playback survives internet outages. */
class MediaCache(ctx: Context) {
    private val dir = File(ctx.filesDir, "media").apply { mkdirs() }

    fun fileFor(item: VideoInfo) = File(dir, "${item.id}.${item.ext}")

    fun has(item: VideoInfo): Boolean {
        val f = fileFor(item)
        return f.exists() && (item.size <= 0 || f.length() == item.size)
    }

    fun download(api: Api, token: String?, item: VideoInfo) {
        val part = File(dir, "${item.id}.part")
        part.delete()
        try {
            api.download(item.url, token, part)
            if (item.size > 0 && part.length() != item.size) {
                throw IOException("Video download was incomplete")
            }
            val dest = fileFor(item)
            dest.delete()
            if (!part.renameTo(dest)) throw IOException("Could not save the video (storage full?)")
        } finally {
            part.delete()
        }
    }

    /** Deletes videos that are no longer in the playlist. */
    fun cleanup(keepNames: Set<String>) {
        dir.listFiles()?.forEach { f ->
            if (f.name !in keepNames && !f.name.endsWith(".part")) f.delete()
        }
    }
}

/** Opens the player when the TV box is switched on. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED ||
            action == "android.intent.action.QUICKBOOT_POWERON" ||
            action == Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            val launch = Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            try {
                context.startActivity(launch)
            } catch (e: Exception) {
                // Some devices block this until "Display over other apps" is allowed.
            }
        }
    }
}
