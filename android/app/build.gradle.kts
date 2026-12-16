plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.attiregeeks.signage"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.attiregeeks.signage"
        minSdk = 21
        targetSdk = 35
        // Raise versionCode for every app you publish, and set TV_APP_VERSION_CODE in wrangler.jsonc
        // to the same number: TVs on an older version then offer to update.
        versionCode = 6
        versionName = "4.0"
        // SignageGeeks cloud API (hub Worker). TVs only call the device_* functions; the TV's token is its key.
        val cloudUrl = (project.findProperty("signage.cloudUrl") as String?) ?: ""
        val dashboardUrl = (project.findProperty("signage.dashboardUrl") as String?) ?: "hub.attiregeeks.com/signage"
        buildConfigField("String", "CLOUD_URL", "\"$cloudUrl\"")
        buildConfigField("String", "DASHBOARD_URL", "\"$dashboardUrl\"")
        // Old Shopify-page address, kept so "Change address" can still use it.
        buildConfigField("String", "DEFAULT_SERVER", "\"https://attiregeeks.com/pages/signage\"")
    }

    buildFeatures {
        buildConfig = true
    }

    // Android only installs an update signed with the same key as the app on the TV, so every
    // published APK is signed with one fixed key (GitHub secret ANDROID_KEYSTORE_BASE64, see the
    // workflow). Without it (local builds, other branches) the usual per-computer debug key is used.
    val keystore = System.getenv("SIGNING_KEYSTORE")?.let { file(it) }?.takeIf { it.exists() }
    signingConfigs {
        if (keystore != null) {
            create("shared") {
                storeFile = keystore
                storePassword = System.getenv("SIGNING_STORE_PASSWORD")
                keyAlias = System.getenv("SIGNING_KEY_ALIAS")
                keyPassword = System.getenv("SIGNING_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        debug {
            if (keystore != null) signingConfig = signingConfigs.getByName("shared")
        }
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }
}

dependencies {
    implementation("androidx.media3:media3-exoplayer:1.5.1")
    implementation("androidx.media3:media3-ui:1.5.1")
    implementation("androidx.annotation:annotation-experimental:1.4.1")
    implementation("androidx.core:core:1.13.1") // FileProvider, to hand a downloaded update to the installer
}
