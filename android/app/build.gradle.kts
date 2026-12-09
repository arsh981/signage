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
        versionCode = 4
        versionName = "3.1"
        // SignageGeeks cloud (Supabase). The anon key is public by design; security is in the database rules.
        val supabaseUrl = (project.findProperty("signage.supabaseUrl") as String?) ?: ""
        val supabaseKey = (project.findProperty("signage.supabaseAnonKey") as String?) ?: ""
        val dashboardUrl = (project.findProperty("signage.dashboardUrl") as String?) ?: "attiregeeks.com/pages/signage-dashboard"
        buildConfigField("String", "SUPABASE_URL", "\"$supabaseUrl\"")
        buildConfigField("String", "SUPABASE_ANON_KEY", "\"$supabaseKey\"")
        buildConfigField("String", "DASHBOARD_URL", "\"$dashboardUrl\"")
        // Old Shopify-page address, kept so "Change address" can still use it.
        buildConfigField("String", "DEFAULT_SERVER", "\"https://attiregeeks.com/pages/signage\"")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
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
}
