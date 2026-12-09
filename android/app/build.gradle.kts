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
        versionCode = 1
        versionName = "1.0"
        // Address the app suggests the first time it opens. You can still type another one on the TV.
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
