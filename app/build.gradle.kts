import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}


android {
    namespace = "kr.yonglong.ytllmsubtitle"
    compileSdk = 36

    defaultConfig {
        applicationId = "kr.yonglong.ytllmsubtitle"
        minSdk = 29
        targetSdk = 36
        versionCode = 12
        versionName = "1.1.1"
    }

    buildFeatures {
        buildConfig = true
    }

    val ksProps = Properties().apply {
        val f = listOf(
            rootProject.file("keystore.properties"),
            file("C:/Users/sovit/src/yt-llm-subtitle-secrets/keystore.properties")
        ).firstOrNull { it.exists() }
        if (f != null) f.inputStream().use { load(it) }
    }
    signingConfigs {
        if (ksProps.getProperty("storeFile") != null) {
            create("release") {
                storeFile = file(ksProps.getProperty("storeFile"))
                storePassword = ksProps.getProperty("storePassword")
                keyAlias = ksProps.getProperty("keyAlias")
                keyPassword = ksProps.getProperty("keyPassword")
            }
        }
    }

    // 디버그 전용 테스트 구독 토큰은 소스에 하드코딩하지 않는다(공개 저장소). -PytllmDevTestToken=… 또는 YTLLM_DEV_TOKEN.
    val devTestToken: String = ((project.findProperty("ytllmDevTestToken") as String?)
        ?: System.getenv("YTLLM_DEV_TOKEN") ?: "").trim()

    buildTypes {
        debug {
            buildConfigField("String", "DEV_TEST_TOKEN", "\"" + devTestToken.replace("\\", "\\\\").replace("\"", "\\\"") + "\"")
        }
        release {
            isMinifyEnabled = false
            buildConfigField("String", "DEV_TEST_TOKEN", "\"\"")
            signingConfigs.findByName("release")?.let { signingConfig = it }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.04.00"))
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui-tooling-preview")
    debugImplementation("androidx.compose.ui:ui-tooling")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.android.billingclient:billing-ktx:8.3.0")
    // Play In-App Review (별점 흐름, 2.0.2 = VidWall/택시 핀 버전과 동일)
    implementation("com.google.android.play:review-ktx:2.0.2")
    implementation("androidx.compose.material:material-icons-core")
    implementation("androidx.fragment:fragment-ktx:1.8.6")
    testImplementation("junit:junit:4.13.2")
}
