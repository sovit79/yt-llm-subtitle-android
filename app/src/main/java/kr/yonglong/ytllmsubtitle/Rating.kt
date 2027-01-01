package kr.yonglong.ytllmsubtitle

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.google.android.play.core.review.ReviewManagerFactory

// 별점 흐름 (VidWall·택시 선례 이식): 내부 5점 선택 -> 4~5점 Play 인앱 리뷰,
// 1~3점 내부 피드백(로컬 저장 + mailto:sovit79@gmail.com 초안).
// 자동 팝업은 앱 실행 3회 이상 + 미평가 + 물어본 뒤 14일 경과 시.
// 수동 진입은 설정 탭 "안내" 카드의 별점 버튼. 색상은 MainActivity 팔레트(CardBg/Ink/Muted/Line/Accent/Amber) 재사용.

object RatingState {
    private const val KEY_LAUNCHES = "rating_launches"
    private const val KEY_ASKED_AT = "rating_asked_at_ms"
    private const val KEY_EVER_STARS = "rating_ever_stars"
    private const val KEY_FB_TEXT = "rating_last_feedback"
    private const val KEY_FB_STARS = "rating_last_feedback_stars"
    private const val KEY_FB_AT = "rating_last_feedback_at_ms"

    const val AUTO_LAUNCHES_THRESHOLD = 3
    private const val ASK_COOLDOWN_MS = 14L * 24 * 60 * 60 * 1000

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("ytsub_prefs", Context.MODE_PRIVATE)

    fun onLaunch(ctx: Context) {
        val p = prefs(ctx)
        p.edit().putInt(KEY_LAUNCHES, p.getInt(KEY_LAUNCHES, 0) + 1).apply()
    }

    fun launches(ctx: Context): Int = prefs(ctx).getInt(KEY_LAUNCHES, 0)

    /** 자동 팝업 조건: 한 번도 평가 안 함 + 실행 3회 이상 + 물어본 뒤 14일 경과(또는 처음). */
    fun shouldPrompt(ctx: Context): Boolean {
        val p = prefs(ctx)
        if (p.getInt(KEY_EVER_STARS, 0) > 0) return false
        if (p.getInt(KEY_LAUNCHES, 0) < AUTO_LAUNCHES_THRESHOLD) return false
        val askedAt = p.getLong(KEY_ASKED_AT, 0L)
        if (askedAt > 0L && System.currentTimeMillis() - askedAt < ASK_COOLDOWN_MS) return false
        return true
    }

    fun markAsked(ctx: Context) {
        prefs(ctx).edit().putLong(KEY_ASKED_AT, System.currentTimeMillis()).apply()
    }

    fun markRated(ctx: Context, stars: Int) {
        prefs(ctx).edit().putInt(KEY_EVER_STARS, stars).apply()
    }

    fun everRatedStars(ctx: Context): Int = prefs(ctx).getInt(KEY_EVER_STARS, 0)

    fun saveFeedback(ctx: Context, stars: Int, text: String) {
        prefs(ctx).edit()
            .putString(KEY_FB_TEXT, text)
            .putInt(KEY_FB_STARS, stars)
            .putLong(KEY_FB_AT, System.currentTimeMillis())
            .apply()
    }

    fun lastFeedback(ctx: Context): Triple<Int, String, Long> {
        val p = prefs(ctx)
        return Triple(
            p.getInt(KEY_FB_STARS, 0),
            p.getString(KEY_FB_TEXT, "") ?: "",
            p.getLong(KEY_FB_AT, 0L),
        )
    }
}

/**
 * Play In-App Review (com.google.android.play:review-ktx 2.0.2).
 * Google may silently skip the dialog (quota / already reviewed / sideloaded build); safe no-op then.
 * No store-listing fallback: this app is Play-only (billing), in-app review only.
 */
fun requestPlayReview(activity: Activity) {
    try {
        val manager = ReviewManagerFactory.create(activity)
        manager.requestReviewFlow().addOnCompleteListener { requestTask ->
            if (requestTask.isSuccessful) {
                try {
                    manager.launchReviewFlow(activity, requestTask.result)
                        .addOnCompleteListener { /* quota: silently skipped by Play */ }
                } catch (_: Exception) {
                }
            }
        }
    } catch (_: Exception) {
        // Play not present: keep the internal rating only.
    }
}

/** 1~3점 피드백: 로컬에 먼저 저장하고 mailto 초안을 연다(메일 앱 없어도 유실 없음). */
fun sendFeedbackMail(ctx: Context, stars: Int, text: String) {
    try {
        val subject = "AI Subtitle Translator feedback (${stars}★) v${BuildConfig.VERSION_NAME}"
        val body = buildString {
            append(text)
            append("\n\n— AI 자막 리번역 ")
            append(BuildConfig.VERSION_NAME)
            append(" (code ")
            append(BuildConfig.VERSION_CODE)
            append(")")
        }
        ctx.startActivity(
            Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:sovit79@gmail.com")).apply {
                putExtra(Intent.EXTRA_SUBJECT, subject)
                putExtra(Intent.EXTRA_TEXT, body)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
        )
    } catch (_: Exception) {
        // No mail app: the feedback is already saved locally via RatingState.saveFeedback.
    }
}

@Composable
fun RatingStarsDialog(
    onDismiss: () -> Unit,
    onSubmit: (Int) -> Unit,
) {
    var picked by remember { mutableStateOf(0) }
    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = CardBg) {
            Column(
                Modifier.padding(20.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    I18n.t("AI 자막 리번역 어떠셨나요?"),
                    fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Ink,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(16.dp))
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceEvenly,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    for (i in 1..5) {
                        Box(
                            Modifier
                                .size(56.dp)
                                .clickable { picked = i },
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                if (i <= picked) "★" else "☆",
                                fontSize = 42.sp,
                                color = if (i <= picked) Amber else Muted,
                            )
                        }
                    }
                }
                Spacer(Modifier.height(12.dp))
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.End,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    TextButton(onClick = onDismiss) {
                        Text(I18n.t("나중에"), fontSize = 14.sp, color = Muted)
                    }
                    Spacer(Modifier.size(8.dp))
                    Button(
                        onClick = { if (picked > 0) onSubmit(picked) },
                        enabled = picked > 0,
                        shape = RoundedCornerShape(12.dp),
                    ) {
                        Text(I18n.t("별점 보내기"), fontSize = 14.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

@Composable
fun RatingFeedbackDialog(
    stars: Int,
    onDismiss: () -> Unit,
    onSend: (String) -> Unit,
) {
    var text by remember { mutableStateOf("") }
    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = CardBg) {
            Column(Modifier.padding(20.dp)) {
                Text(
                    I18n.t("고쳐줬으면 하는 점을 알려주세요"),
                    fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Ink,
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    I18n.t("{n}★로 평가해 주셨네요. 아쉬운 점을 알려주세요. 메일 앱에서 작성 화면이 열리고, 거기서 보내기 전까지 전송되지 않습니다.").replace("{n}", "$stars"),
                    fontSize = 13.sp, color = Muted,
                )
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = text,
                    onValueChange = { text = it },
                    placeholder = {
                        Text(I18n.t("예: 자막이 늦게 나와요 / 번역이 어색해요…"), fontSize = 13.sp, color = Muted)
                    },
                    modifier = Modifier.fillMaxWidth().heightIn(min = 96.dp),
                    textStyle = androidx.compose.ui.text.TextStyle(color = Ink, fontSize = 13.sp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = Accent,
                        unfocusedBorderColor = Line,
                        cursorColor = Accent,
                    ),
                )
                Spacer(Modifier.height(12.dp))
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.End,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    TextButton(onClick = onDismiss) {
                        Text(I18n.t("취소"), fontSize = 14.sp, color = Muted)
                    }
                    Spacer(Modifier.size(8.dp))
                    OutlinedButton(
                        onClick = { onSend(text.trim()) },
                        shape = RoundedCornerShape(12.dp),
                    ) {
                        Text(I18n.t("메일 앱으로 쓰기"), fontSize = 14.sp)
                    }
                }
            }
        }
    }
}
