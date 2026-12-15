import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.kapt")
}

fun resolveConfiguredBackendUrl(includeLocalProperties: Boolean): String {
    val propUrl = (project.findProperty("MAYGAM_BACKEND_URL") as? String)?.trim()
    val envUrl = System.getenv("MAYGAM_BACKEND_URL")?.trim()
    val localPropsUrl = if (includeLocalProperties) {
        rootProject.file("local.properties")
            .takeIf { it.exists() }
            ?.let { file ->
                Properties().apply { file.inputStream().use { load(it) } }
                    .getProperty("MAYGAM_BACKEND_URL")
                    ?.trim()
            }
    } else null
    val resolved = propUrl?.takeIf { it.isNotEmpty() }
        ?: envUrl?.takeIf { it.isNotEmpty() }
        ?: localPropsUrl?.takeIf { it.isNotEmpty() }
        ?: ""
    if (resolved.isNotEmpty()) {
        require(resolved.startsWith("https://") && resolved.trimEnd('/').endsWith("/api/v1")) {
            "MAYGAM_BACKEND_URL must be an https://.../api/v1 URL"
        }
        require(!resolved.lowercase().contains("pdtechno")) {
            "MAYGAM_BACKEND_URL must not reference unrelated hosts"
        }
    }
    return resolved
}

val debugBackendUrl = resolveConfiguredBackendUrl(includeLocalProperties = true)
val releaseBackendUrl = resolveConfiguredBackendUrl(includeLocalProperties = false)
fun escapeBuildConfig(v: String): String = v.replace("\\", "\\\\").replace("\"", "\\\"")

android {
    namespace = "com.maygam.smsgateway"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.maygam.smsgateway"
        minSdk = 26
        targetSdk = 35
        versionCode = 3
        versionName = "1.1.0"
        buildConfigField("String", "MAYGAM_BACKEND_URL", "\"\"")
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
            buildConfigField("String", "MAYGAM_BACKEND_URL", "\"${escapeBuildConfig(debugBackendUrl)}\"")
        }
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            buildConfigField("String", "MAYGAM_BACKEND_URL", "\"${escapeBuildConfig(releaseBackendUrl)}\"")
            // Signing is intentionally NOT configured here. See APK_BUILD_GUIDE.md.
        }
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.09.00"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.compose.ui:ui-tooling-preview")
    debugImplementation("androidx.compose.ui:ui-tooling")

    implementation("androidx.activity:activity-compose:1.9.2")
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.6")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.6")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.6")
    implementation("androidx.navigation:navigation-compose:2.8.3")

    implementation("androidx.datastore:datastore-preferences:1.1.1")
    implementation("androidx.room:room-runtime:2.6.1")
    implementation("androidx.room:room-ktx:2.6.1")
    kapt("androidx.room:room-compiler:2.6.1")

    implementation("androidx.work:work-runtime-ktx:2.9.1")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    implementation("com.google.zxing:core:3.5.3")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20231013")
}
