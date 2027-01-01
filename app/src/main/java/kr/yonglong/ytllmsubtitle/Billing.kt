package kr.yonglong.ytllmsubtitle

import android.app.Activity
import android.content.Context
import android.util.Log
import com.android.billingclient.api.AcknowledgePurchaseParams
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

/**
 * Google Play 월 구독 + 프록시 라이선스 확인.
 * Play Console 상품 ID: ytllm_unlimited_monthly (월간 자동 갱신)
 */
object Billing {
    const val TAG = "YtSubBilling"
    const val SUB_PRODUCT = "ytllm_unlimited_monthly"

    private var client: BillingClient? = null
    @Volatile var productReady: Boolean = false
    @Volatile var priceText: String = ""
    @Volatile var priceError: Boolean = false
    @Volatile var busy: Boolean = false

    private const val MAX_RETRIES = 3
    @Volatile private var retryCount = 0
    @Volatile private var retryScheduled = false
    private val mainHandler = android.os.Handler(android.os.Looper.getMainLooper())

    // UI observes these
    @Volatile var onStateChanged: (() -> Unit)? = null
    @Volatile var lastMessage: String = ""

    private fun notifyUi() { try { onStateChanged?.invoke() } catch (_: Throwable) {} }

    private val purchasesListener = PurchasesUpdatedListener { result, purchases ->
        Log.i(TAG, "purchase update code=${result.responseCode} size=${purchases?.size ?: 0}")
        if (result.responseCode == BillingClient.BillingResponseCode.OK && purchases != null) {
            for (p in purchases) {
                if (p.purchaseState == Purchase.PurchaseState.PURCHASED) {
                    handlePurchase(p)
                } else if (p.purchaseState == Purchase.PurchaseState.PENDING) {
                    lastMessage = I18n.t("결제 승인 대기 중입니다…")
                    notifyUi()
                }
            }
        } else if (result.responseCode != BillingClient.BillingResponseCode.USER_CANCELED) {
            lastMessage = I18n.t("결제 실패 (코드 {c})").replace("{c}", result.responseCode.toString())
            notifyUi()
        }
    }

    fun connect(activity: Activity) {
        if (client?.isReady == true) return
        val ctx = activity.applicationContext
        client = BillingClient.newBuilder(ctx)
            .setListener(purchasesListener)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .build()
        client?.startConnection(stateListener(activity))
    }

    /** Play Billing 연결이 끊기거나 실패하면 지수 간격(2s·4s·6s)으로 다시 시도한다. 3회 실패 시 가격 대신 오류 + 재시도 버튼. */
    private fun stateListener(activity: Activity): BillingClientStateListener = object : BillingClientStateListener {
        override fun onBillingSetupFinished(result: BillingResult) {
            if (result.responseCode == BillingClient.BillingResponseCode.OK) {
                retryCount = 0
                priceError = false
                queryProduct(activity)
                restorePurchases(activity.applicationContext)
            } else {
                Log.w(TAG, "billing setup failed ${result.responseCode}")
                scheduleRetry(activity, "setup ${result.responseCode}")
            }
        }
        override fun onBillingServiceDisconnected() {
            Log.w(TAG, "billing disconnected")
            scheduleRetry(activity, "disconnected")
        }
    }

    private fun scheduleRetry(activity: Activity, reason: String) {
        if (retryScheduled) return
        if (retryCount >= MAX_RETRIES) {
            if (priceText.isBlank()) {
                priceError = true
                notifyUi()
            }
            return
        }
        retryCount++
        retryScheduled = true
        Log.i(TAG, "retry #$retryCount after $reason")
        mainHandler.postDelayed({
            retryScheduled = false
            val c = client
            if (c != null && !c.isReady) c.startConnection(stateListener(activity)) else queryProduct(activity)
        }, 2000L * retryCount)
    }

    /** 사용자가 "다시 시도"를 눌렀을 때: 재시도 횟수를 초기화하고 즉시 다시 연결한다. */
    fun retry(activity: Activity) {
        retryCount = 0
        retryScheduled = false
        priceError = false
        notifyUi()
        val c = client
        if (c != null && !c.isReady) c.startConnection(stateListener(activity)) else connect(activity)
    }

    private fun queryProduct(activity: Activity) {
        val params = QueryProductDetailsParams.newBuilder()
            .setProductList(listOf(
                QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(SUB_PRODUCT)
                    .setProductType(BillingClient.ProductType.SUBS)
                    .build()
            )).build()
        client?.queryProductDetailsAsync(params) { res, details ->
            if (res.responseCode == BillingClient.BillingResponseCode.OK) {
                val pd = details.productDetailsList.firstOrNull { it.productId == SUB_PRODUCT }
                if (pd != null) {
                    productDetailsCache = pd
                    productReady = true
                    priceError = false
                    priceText = pd.subscriptionOfferDetails?.firstOrNull()?.pricingPhases?.pricingPhaseList?.firstOrNull()?.formattedPrice ?: ""
                    Log.i(TAG, "product ready price=$priceText")
                } else {
                    Log.w(TAG, "product details missing")
                    scheduleRetry(activity, "no product details")
                }
            } else {
                Log.w(TAG, "product query failed ${res.responseCode}")
                scheduleRetry(activity, "query ${res.responseCode}")
            }
            notifyUi()
        }
    }

    fun buy(activity: Activity): Boolean {
        val c = client ?: return false
        if (!c.isReady) return false
        val pd = productDetailsCache ?: return false
        val offerToken = pd.subscriptionOfferDetails?.firstOrNull()?.offerToken ?: return false
        val params = BillingFlowParams.newBuilder()
            .setProductDetailsParamsList(listOf(
                BillingFlowParams.ProductDetailsParams.newBuilder()
                    .setProductDetails(pd)
                    .setOfferToken(offerToken)
                    .build()
            )).build()
        c.launchBillingFlow(activity, params)
        return true
    }

    private var productDetailsCache: ProductDetails? = null

    fun restorePurchases(ctx: Context) {
        val c = client ?: return
        c.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS).build()) { res, list ->
            if (res.responseCode == BillingClient.BillingResponseCode.OK) {
                val active = list.firstOrNull { it.purchaseState == Purchase.PurchaseState.PURCHASED && it.products.contains(SUB_PRODUCT) }
                if (active != null) handlePurchase(active)
            }
        }
    }

    private fun handlePurchase(p: Purchase) {
        // acknowledge so Google does not auto-refund after 3 days
        if (!p.isAcknowledged) {
            client?.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.purchaseToken).build()) { r ->
                Log.i(TAG, "ack code=${r.responseCode}")
            }
        }
        verifyWithServer(p.purchaseToken)
    }

    /** Verifies the purchase token against our proxy and stores the subscription state. */
    fun verifyWithServer(token: String) {
        busy = true
        lastMessage = I18n.t("구독 확인 중…")
        notifyUi()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val body = JSONObject().put("purchaseToken", token).toString()
                    .toRequestBody("application/json; charset=utf-8".toMediaType())
                val req = Request.Builder().url(SubSettings.PROXY_BASE + "/api/license/activate").post(body)
                    .header("User-Agent", "AIJaumak-Android/1.0").build()
                YoutubeClient.http.newCall(req).execute().use { res ->
                    val text = res.body?.string() ?: ""
                    val o = try { JSONObject(text) } catch (_: Throwable) { JSONObject() }
                    val active = o.optBoolean("active", false)
                    val expires = if (o.isNull("expiresAt")) "" else o.optString("expiresAt", "")
                    val state = o.optString("state", "")
                    Log.i(TAG, "license verify active=$active state=$state expires=$expires")
                    activeHolder?.let { ctx ->
                        val s = SettingsStore.load(ctx)
                        val updated = if (active) {
                            s.copy(subToken = token, subActive = true, subExpiresAt = expires, subPlan = o.optString("productId", ""), useMode = "sub")
                        } else {
                            s.copy(subToken = token, subActive = false)
                        }
                        SettingsStore.save(ctx, updated)
                    }
                    lastMessage = when {
                        active -> I18n.t("구독이 활성화되었습니다")
                        state == "NOT_FOUND" -> I18n.t("구독 정보를 찾을 수 없습니다")
                        o.has("error") -> I18n.t("서버 확인 실패: {e}").replace("{e}", o.optString("error"))
                        else -> I18n.t("구독이 만료되었거나 비활성 상태입니다 ({s})").replace("{s}", state)
                    }
                }
            } catch (e: Throwable) {
                lastMessage = I18n.t("서버 연결 실패: {e}").replace("{e}", e.message ?: I18n.t("오류"))
            } finally {
                busy = false
                notifyUi()
            }
        }
    }

    /** Set from the Activity so verification results can be persisted. */
    var activeHolder: Context? = null
}
