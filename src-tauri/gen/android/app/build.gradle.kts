import groovy.json.JsonSlurper
import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

val isPlayStoreBuild = System.getenv("PLAYSTORE_BUILD")?.equals("true", ignoreCase = true) == true
val isExperimentalBuild = System.getenv("VITE_APP_CHANNEL")?.equals("experimental", ignoreCase = true) == true

@Suppress("UNCHECKED_CAST")
val editionsRegistry = JsonSlurper().parse(file("../../../../config/editions.json")) as Map<String, Any>
@Suppress("UNCHECKED_CAST")
val editionsMap = editionsRegistry["editions"] as Map<String, Map<String, Any>>
val requestedEdition = (System.getenv("APP_EDITION") ?: System.getenv("VITE_APP_EDITION") ?: "")
    .trim()
    .lowercase()
    .ifEmpty { (editionsRegistry["defaultEdition"] as? String) ?: "all" }
val editionConfig = editionsMap[requestedEdition]
    ?: error("APP_EDITION='$requestedEdition' tidak ditemukan di config/editions.json. Valid: ${editionsMap.keys}")
@Suppress("UNCHECKED_CAST")
val editionAndroid = editionConfig["android"] as Map<String, String>
val editionAppLabel = (editionConfig["appName"] as String) + if (isExperimentalBuild && !isPlayStoreBuild) " EXP" else ""
val editionOauthScheme = editionAndroid["oauthScheme"] ?: "gopos"

android {
    compileSdk = 36
    namespace = "com.ariscaplastik.kasmini.pos"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = if (isPlayStoreBuild) "false" else "true"
        manifestPlaceholders["appLabel"] = editionAppLabel
        manifestPlaceholders["oauthScheme"] = editionOauthScheme
        applicationId = when {
            isPlayStoreBuild -> editionAndroid["playStorePackageId"]!!
            !System.getenv("ANDROID_APP_ID").isNullOrBlank() -> System.getenv("ANDROID_APP_ID")!!
            isExperimentalBuild -> editionAndroid["expPackageId"]!!
            else -> editionAndroid["sideloadPackageId"]!!
        }
        minSdk = 24
        targetSdk = 36
        versionCode = System.getenv("ANDROID_VERSION_CODE")?.toIntOrNull()
            ?: tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = System.getenv("ANDROID_VERSION_NAME")?.takeIf { it.isNotBlank() }
            ?: tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    sourceSets {
        if (requestedEdition != "all" && file("src/$requestedEdition/res").exists()) {
            getByName("release") {
                res.srcDir("src/$requestedEdition/res")
            }
            getByName("debug") {
                res.srcDir("src/$requestedEdition/res")
            }
        }
        if (isPlayStoreBuild) {
            getByName("release") {
                manifest.srcFile("src/playStore/AndroidManifest.xml")
            }
        }
    }
    val releaseKeystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
    val hasReleaseKeystore = !releaseKeystorePath.isNullOrBlank() && file(releaseKeystorePath).exists()
    if (hasReleaseKeystore) {
        signingConfigs {
            create("release") {
                storeFile = file(releaseKeystorePath!!)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD") ?: ""
                keyAlias = System.getenv("ANDROID_KEY_ALIAS") ?: ""
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD") ?: ""
            }
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            if (hasReleaseKeystore) {
                signingConfig = signingConfigs.getByName("release")
            }
            ndk {
                debugSymbolLevel = if (isPlayStoreBuild) "FULL" else "NONE"
            }
            optimization {
               enable = false
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    // Pin 16 KB ELF page-size aligned versions for Android 15/16 & Google Play compliance
    constraints {
        implementation("androidx.camera:camera-core:1.4.2") {
            because("16 KB ELF page alignment for libimage_processing_util_jni.so & libsurface_util_jni.so")
        }
        implementation("androidx.camera:camera-camera2:1.4.2") {
            because("Match CameraX 1.4.2 16 KB alignment")
        }
        implementation("androidx.camera:camera-lifecycle:1.4.2") {
            because("Match CameraX 1.4.2 16 KB alignment")
        }
        implementation("androidx.camera:camera-view:1.4.2") {
            because("Match CameraX 1.4.2 16 KB alignment")
        }
        implementation("com.google.mlkit:barcode-scanning:17.3.0") {
            because("16 KB ELF page alignment for libbarhopper_v3.so on arm64-v8a & x86_64")
        }
    }
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = file("tauri.build.gradle.kts"))
