package com.attiregeeks.signage

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import java.io.File

/**
 * The app's own updates. The server says which versionCode is newest; when it is newer than this
 * app, the APK is downloaded in the background and [onReady] is called so the TV can ask before
 * installing. Android always shows its own "Install?" screen too: nothing installs silently.
 * Only works when the new APK is signed with the same key as this one (see build.gradle.kts).
 */
class Updater(private val activity: Activity, private val onReady: () -> Unit) {
    private val dir = File(activity.cacheDir, "updates").apply { mkdirs() }
    private val apk = File(dir, "SignageGeeks.apk")
    private var lastCheck = 0L
    /** Set once the TV has been asked, so it isn't asked again every 30 seconds. */
    @Volatile var offered = false

    /** Call from the background thread on every sync; checks at most every 6 hours. */
    fun checkInBackground(api: Api) {
        val now = System.currentTimeMillis()
        if (now - lastCheck < 6 * 3600_000L) return
        lastCheck = now
        try { if (checkNow(api)) onReady() } catch (_: Exception) { /* try again later */ }
    }

    /** Background thread. True when a newer app has been downloaded and is ready to install. */
    fun checkNow(api: Api): Boolean {
        val r = api.latestApp()
        val body = r.body ?: return false
        val latest = body.optInt("versionCode", 0)
        val url = body.optString("url")
        if (r.code != 200 || latest <= BuildConfig.VERSION_CODE || url.isBlank()) return false
        val part = File(dir, "SignageGeeks.apk.part")
        api.download(url, null, part)
        // Must be a real APK of this app and actually newer, or Android would refuse it anyway.
        @Suppress("DEPRECATION")
        val info = activity.packageManager.getPackageArchiveInfo(part.absolutePath, 0)
        @Suppress("DEPRECATION")
        val code = if (Build.VERSION.SDK_INT >= 28) info?.longVersionCode ?: 0L else (info?.versionCode ?: 0).toLong()
        if (info == null || info.packageName != activity.packageName || code <= BuildConfig.VERSION_CODE) {
            part.delete()
            return false
        }
        apk.delete()
        if (!part.renameTo(apk)) return false
        offered = false
        return true
    }

    /** Opens Android's installer for the downloaded update. Main thread. */
    fun install(activity: Activity) {
        if (!apk.exists()) return
        if (Build.VERSION.SDK_INT >= 26 && !activity.packageManager.canRequestPackageInstalls()) {
            // One-time switch: "Allow from this source" for SignageGeeks.
            Toast.makeText(activity, "Allow SignageGeeks to install updates, then press Back.", Toast.LENGTH_LONG).show()
            offered = false
            activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}")))
            return
        }
        val uri = if (Build.VERSION.SDK_INT >= 24) {
            FileProvider.getUriForFile(activity, "${activity.packageName}.files", apk)
        } else {
            Uri.fromFile(apk)
        }
        @Suppress("DEPRECATION")
        val intent = Intent(Intent.ACTION_INSTALL_PACKAGE).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try { activity.startActivity(intent) } catch (e: Exception) {
            Toast.makeText(activity, "Could not open the installer: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }
}
