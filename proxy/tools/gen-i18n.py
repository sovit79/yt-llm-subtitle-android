#!/usr/bin/env python3
"""Generate buy-page translations for the 46 extension locales (ko source).

Reuses the Chrome extension's existing i18n-data.js where strings already exist
(app name, server name, run button, footer/legal, copied labels) and fills the
remaining buy-page UI strings via MyMemory's free API. Results are cached in
tools/.i18n-cache.json so the job can resume after quota limits.
"""
import json, os, re, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
EXT_I18N = os.environ.get("EXT_I18N", os.path.join(HERE, "../../../yt-llm-subtitle/i18n-data.js"))
OUT = os.path.join(HERE, "../src/i18n-data.js")
CACHE = os.path.join(HERE, ".i18n-cache.json")

LANGS = ["en","ja","zh-CN","zh-TW","es","pt","fr","de","it","nl","ru","uk","pl","tr","ar","hi","id","vi","th","sv","da","fi","no","cs","el","he","ro","hu","ms","bn","fa","sk","bg","hr","sr","lt","lv","et","ca","ta","te","ur","sw","af","fil","kk"]

# locale code -> MyMemory target code
MM = {"zh-CN":"zh-CN","zh-TW":"zh-TW","pt":"pt-BR","no":"no","fil":"tl"}

# Explicit localized method lists for the PayApp tab. These are hand-written
# (not machine-translated) so stale cache entries can never resurrect a payment
# method that PayApp does not offer.
PAYAPP_TAB = {
  "ko": "원화 — PayApp (신용/체크카드·휴대폰·계좌이체·스마일페이·애플페이)",
  "en": "KRW — PayApp (card, mobile phone, bank transfer, Apple Pay, etc.)",
  "ja": "ウォン — PayApp（カード・携帯電話・銀行振込・Apple Pay など）",
  "zh-CN": "韩元 — PayApp（银行卡、手机、银行转账、Apple Pay 等）",
  "zh-TW": "韓元 — PayApp（信用卡、手機、銀行轉帳、Apple Pay 等）",
  "es": "KRW — PayApp (tarjeta, teléfono móvil, transferencia bancaria, Apple Pay, etc.)",
  "pt": "KRW — PayApp (cartão, celular, transferência bancária, Apple Pay, etc.)",
  "fr": "KRW — PayApp (carte, téléphone portable, virement bancaire, Apple Pay, etc.)",
  "de": "KRW — PayApp (Karte, Mobiltelefon, Banküberweisung, Apple Pay usw.)",
  "it": "KRW — PayApp (carta, telefono cellulare, bonifico bancario, Apple Pay, ecc.)",
  "nl": "KRW — PayApp (kaart, mobiele telefoon, bankoverschrijving, Apple Pay, enz.)",
  "ru": "KRW — PayApp (карта, мобильный телефон, банковский перевод, Apple Pay и т. д.)",
  "uk": "KRW — PayApp (картка, мобільний телефон, банківський переказ, Apple Pay тощо)",
  "pl": "KRW — PayApp (karta, telefon komórkowy, przelew bankowy, Apple Pay itp.)",
  "tr": "KRW — PayApp (kart, cep telefonu, banka havalesi, Apple Pay vb.)",
  "ar": "KRW — PayApp (بطاقة، هاتف محمول، تحويل بنكي، Apple Pay، إلخ)",
  "hi": "KRW — PayApp (कार्ड, मोबाइल फ़ोन, बैंक ट्रांसफ़र, Apple Pay, आदि)",
  "id": "KRW — PayApp (Kartu, Ponsel, Transfer Bank, Apple Pay, dll.)",
  "vi": "KRW — PayApp (thẻ, điện thoại di động, chuyển khoản ngân hàng, Apple Pay, v.v.)",
  "th": "KRW — PayApp (บัตร, โทรศัพท์มือถือ, โอนผ่านธนาคาร, Apple Pay ฯลฯ)",
  "sv": "KRW — PayApp (kort, mobiltelefon, banköverföring, Apple Pay etc.)",
  "da": "KRW — PayApp (kort, mobiltelefon, bankoverførsel, Apple Pay osv.)",
  "fi": "KRW — PayApp (kortti, matkapuhelin, pankkisiirto, Apple Pay jne.)",
  "no": "KRW — PayApp (kort, mobiltelefon, bankoverføring, Apple Pay osv.)",
  "cs": "KRW — PayApp (karta, mobilní telefon, bankovní převod, Apple Pay atd.)",
  "el": "KRW — PayApp (κάρτα, κινητό τηλέφωνο, τραπεζική μεταφορά, Apple Pay κ.λπ.)",
  "he": "KRW — PayApp (כרטיס אשראי, טלפון נייד, העברה בנקאית, Apple Pay וכו')",
  "ro": "KRW — PayApp (card, telefon mobil, transfer bancar, Apple Pay etc.)",
  "hu": "KRW — PayApp (kártya, mobiltelefon, banki átutalás, Apple Pay stb.)",
  "ms": "KRW — PayApp (Kad, Telefon bimbit, Pindahan Bank, Apple Pay, dll.)",
  "bn": "KRW — PayApp (কার্ড, মোবাইল ফোন, ব্যাংক ট্রান্সফার, Apple Pay ইত্যাদি)",
  "fa": "KRW — PayApp (کارت، تلفن همراه، انتقال بانکی، Apple Pay و غیره)",
  "sk": "KRW — PayApp (karta, mobilný telefón, bankový prevod, Apple Pay atď.)",
  "bg": "KRW — PayApp (карта, мобилен телефон, банков превод, Apple Pay и др.)",
  "hr": "KRW — PayApp (kartica, mobilni telefon, bankovni prijenos, Apple Pay itd.)",
  "sr": "KRW — PayApp (картица, мобилни телефон, банковни пренос, Apple Pay итд.)",
  "lt": "KRW — PayApp (kortelė, mobilusis telefonas, banko pavedimas, Apple Pay ir kt.)",
  "lv": "KRW — PayApp (karte, mobilais tālrunis, bankas pārskaitījums, Apple Pay utt.)",
  "et": "KRW — PayApp (kaart, mobiiltelefon, pangaulekanne, Apple Pay jne.)",
  "ca": "KRW — PayApp (targeta, telèfon mòbil, transferència bancària, Apple Pay, etc.)",
  "ta": "KRW — PayApp (அட்டை, மொபைல் போன், வங்கி பணப்பரிமாற்றம், Apple Pay போன்றவை)",
  "te": "KRW — PayApp (కార్డ్, మొబైల్ ఫోన్, బ్యాంక్ బదిలీ, Apple Pay మొదలైనవి)",
  "ur": "KRW — PayApp (کارڈ، موبائل فون، بینک ٹرانسفر، Apple Pay وغیرہ)",
  "sw": "KRW — PayApp (kadi, simu ya mkononi, uhamisho wa benki, Apple Pay, n.k.)",
  "af": "KRW — PayApp (kaart, selfoon, bankoorhandiging, Apple Pay, ens.)",
  "fil": "KRW — PayApp (card, mobile phone, bank transfer, Apple Pay, atbp.)",
  "kk": "KRW — PayApp (карта, ұялы телефон, банк аударымы, Apple Pay және т.б.)",
}

SRC = {
  "licenseKey":"라이선스 키",
  "copyKey":"키 복사",
  "buyAgain":"새로 충전하기",
  "step1":"유튜브에서 {ext} 확장 패널을 엽니다.",
  "step2":"LLM 목록에서 {server}를 선택합니다.",
  "step3":"API 키 칸에 위 키를 붙여넣고 {run}을 누릅니다.",
  "chooseAmount":"충전 금액 선택",
  "planSub":"결제 후 크레딧 즉시 지급 · 사용 전 크레딧 환불 문의",
  "payappTab":"원화 — PayApp (신용/체크카드·휴대폰·계좌이체·스마일페이·애플페이)",
  "credits":"크레딧",
  "bonus":"보너스",
  "phoneLabel":"휴대폰 번호 (PayApp 결제 요청에 필요, 숫자만)",
  "paypalNote":"PayPal(USD)은 {email} 계정으로 청구됩니다. 한국에 등록된 PayPal 계정으로는 한국 PayPal 계정에 결제가 되지 않을 수 있습니다 — 카드 결제 또는 PayApp(₩)을 이용하세요. 결제 후 키가 표시됩니다.",
  "payBtn":"결제 진행",
  "haveKey":"이미 키가 있나요?",
  "haveKeySub":"충전한 크레딧 잔액을 확인하세요.",
  "checkBtn":"잔액 확인",
  "footer2":"결제: PayApp(원화) / PayPal(USD) · 카드 정보는 저장되지 않습니다.",
  "phoneErr":"휴대폰 번호를 01012345678 형식으로 입력하세요.",
  "opening":"결제 페이지를 여는 중…",
  "startFail":"결제를 시작하지 못했습니다.",
  "paidTitle":"결제 완료",
  "paidSub":"위 라이선스 키를 복사해 확장 설정에 붙여넣으세요. 키는 비밀번호처럼 보관하세요.",
  "refundedTitle":"결제가 취소되었습니다",
  "refundedSub":"다시 충전하려면 위에서 금액을 선택하세요.",
  "orderChecking":"결제 확인 중…",
  "orderSub":"결제가 완료되면 자동으로 라이선스 키가 표시됩니다. 이 화면을 닫지 마세요.",
  "waitMsg":"결제를 마치셨다면 잠시만 기다려 주세요. 자동 확인됩니다.",
  "delayMsg":"결제 확인이 지연되고 있습니다. sovit79@gmail.com으로 주문번호 {id}를 보내주세요.",
  "orderNotFound":"주문을 찾을 수 없습니다.",
  "keyFormatErr":"키 형식이 올바르지 않습니다. (ytk_로 시작하는 44자)",
  "checkingBalance":"확인 중…",
  "balanceErr":"키를 확인하지 못했습니다.",
  "balanceOk":"잔액 {credits} 크레딧 · 사용한 토큰 {tokens}",
  "serverErr":"서버 오류",
  "invalidRequest":"잘못된 요청",
  "unknownPlan":"알 수 없는 상품입니다.",
  "providerMismatch":"상품과 결제 수단이 맞지 않습니다.",
  "orderCreateFail":"주문을 만들지 못했습니다.",
  "payappFail":"PayApp 결제 요청을 만들지 못했습니다. 잠시 후 다시 시도하세요.",
  "badOrderId":"주문번호가 올바르지 않습니다.",
  "needLicense":"라이선스 키가 필요합니다.",
  "licenseNotFound":"라이선스 키를 찾을 수 없습니다.",
  "tooManyRequests":"요청이 너무 많습니다. 잠시 후 다시 시도하세요.",
  "serverConfigErr":"서버 설정 오류",
}

# T266 live pricing copy (not machine-translated): ko/en match the served /buy
# page verbatim; the other locales (never served by the legacy bundle) use the
# neutral numeric hint. Keep in sync with src/buy.js priceHint/monthWorth usage.
PRICE_HINT = {
    "ko": "₩1,000 ≈ 100시간 · ₩3,000(3,200크레딧) ≈ 300시간",
    "en": "₩1,000 ≈ 100 hours · ₩3,000 (3,200 credits) ≈ 300 hours (a month's worth)",
}
MONTH_WORTH = {"ko": "약 300시간", "en": "~300 hours"}
DEFAULT_PRICE_HINT = "₩1,000 ≈ 100h · ₩3,000 (3,200 credits) ≈ 300h"
DEFAULT_MONTH_WORTH = "~300h"

EMAILS = ["sovit79@gmail.com", "hsstaple79@gmail.com"]

def load_ext():
    src = open(EXT_I18N, encoding="utf-8").read()
    o = json.loads(src[src.index("=") + 1:].strip().rstrip(";"))
    return o

def ext_val(o, lang, key):
    try:
        i = o["keys"].index(key)
        vals = o["d"].get(lang) or o["d"].get("en")
        return vals[i]
    except Exception:
        return None

def fetch_chunk(text, target, email):
    url = "https://api.mymemory.translated.net/get?q=" + urllib.parse.quote(text) + \
          f"&langpair=ko|{target}&de={email}"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=40) as r:
        data = json.loads(r.read().decode("utf-8"))
    if data.get("quotaFinished"):
        raise RuntimeError("quota")
    rs = data.get("responseStatus")
    if rs not in (200, "200", None):
        raise RuntimeError(f"status {rs}: {data.get('responseDetails')}")
    out = (data.get("responseData") or {}).get("translatedText") or ""
    if "MYMEMORY WARNING" in out.upper():
        raise RuntimeError("quota")
    return out

def parse_numbered(out, n):
    lines = [l for l in out.split("\n") if l.strip()]
    got = {}
    for l in lines:
        m = re.match(r"^\s*(\d+)\s*[:：]\s*(.*)$", l)
        if m:
            got[int(m.group(1))] = m.group(2).strip()
    return got if len(got) == n else None

def translate_lang(lang):
    o = load_ext()
    keys = list(SRC)
    res = {}
    todo = []
    for k in keys:
        res[k] = SRC[k] if lang == "ko" else None
        if lang != "ko":
            todo.append(k)
    # Try chunked requests
    text_lines = [f"{i}: {SRC[k]}" for i, k in enumerate(keys)]
    email_idx = 0
    for attempt in range(18):
        remaining_keys = [k for k in keys if not res.get(k)]
        if not remaining_keys:
            break
        # chunk into groups of <= 10 keys to limit parse risk
        idxs = [keys.index(k) for k in remaining_keys]
        chunks = [idxs[i:i+10] for i in range(0, len(idxs), 10)]
        progressed = False
        for chunk in chunks:
            text = "\n".join(f"{j}: {SRC[keys[j]]}" for j, idx in enumerate(chunk) if False)  # placeholder
            text = "\n".join(f"{pos}: {SRC[keys[idx]]}" for pos, idx in enumerate(chunk))
            target = MM.get(lang, lang)
            try:
                out = fetch_chunk(text, target, EMAILS[email_idx % len(EMAILS)])
                parsed = parse_numbered(out, len(chunk))
                if parsed:
                    for pos, idx in enumerate(chunk):
                        res[keys[idx]] = parsed[pos]
                    progressed = True
                else:
                    # split to single strings
                    for idx in chunk:
                        k = keys[idx]
                        try:
                            single = fetch_chunk(SRC[k], target, EMAILS[email_idx % len(EMAILS)])
                            res[k] = single.strip()
                            progressed = True
                            time.sleep(0.15)
                        except Exception as e:
                            if str(e) == "quota":
                                raise
                            res[k] = None
            except Exception as e:
                if str(e) == "quota":
                    email_idx += 1
                    if email_idx >= len(EMAILS) * 2:
                        return res, "quota"
                    time.sleep(1.0)
                    break
                time.sleep(0.5)
            time.sleep(0.2)
        if not progressed:
            break
    return res, None

def main():
    cache = {}
    if os.path.exists(CACHE):
        cache = json.load(open(CACHE, encoding="utf-8"))
    o = load_ext()
    final = {}
    for lang in ["ko"] + LANGS:
        if lang != "ko" and lang in cache and cache[lang].get("_done"):
            tr = dict(cache[lang])
            missing = [k for k in SRC if not tr.get(k)]
            if missing:
                # ko source strings added/changed since this locale was cached:
                # translate only the missing keys and persist the cache.
                print("retranslating", lang, ",".join(missing), flush=True)
                target = MM.get(lang, lang)
                eidx = 0
                for k in missing:
                    for _attempt in range(6):
                        try:
                            got = fetch_chunk(SRC[k], target, EMAILS[eidx % len(EMAILS)])
                            if got.strip():
                                tr[k] = got.strip()
                                break
                        except Exception as e:
                            if str(e) == "quota":
                                eidx += 1
                                if eidx >= len(EMAILS) * 2:
                                    break
                                time.sleep(1.0)
                            else:
                                time.sleep(0.5)
                    time.sleep(0.2)
                cache[lang] = dict(tr, _done=True)
                json.dump(cache, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)
        elif lang == "ko":
            tr = {k: SRC[k] for k in SRC}
        else:
            print("translating", lang, flush=True)
            tr, err = translate_lang(lang)
            cache[lang] = tr
            json.dump(cache, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)
            if err:
                print("  quota hit at", lang, flush=True)
                time.sleep(2)
                continue
            tr["_done"] = True
            cache[lang] = tr
            json.dump(cache, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)
        # Assemble final dict: reused extension strings + translated.
        # The extension data has no "ko" (Korean is its source language), so
        # ext_val("ko", ...) would fall through to English; keep Korean here.
        if lang == "ko":
            extName = "AI 자막 리번역"
            serverName = "AI 자막 크레딧 서버"
            runBtn = "번역 다시 실행"
            creditTopup = "크레딧 충전"
            subLine1 = "내 LLM 키가 없어도 크레딧을 충전해 번역할 수 있습니다."
            subLine2 = "크레딧은 자막 묶음(약 48줄)당 최소 1크레딧 차감됩니다(1크레딧 ≈ 1원, 토큰이 많으면 조금 더). 잔액은 충전 페이지에서 키로 확인할 수 있습니다."
            footer1 = "라이선스 키는 비밀번호처럼 보관하세요. 사용 전 크레딧은 결제 후 7일 내 전액 환불, 문의: sovit79@gmail.com"
            copied = "복사됨!"
            copyLong = "길게 눌러 복사"
        else:
            extName = ext_val(o, lang, "AI 자막 리번역") or "AI Subtitle Retranslate"
            serverName = ext_val(o, lang, "AI 자막 크레딧 서버") or "AI Subtitle Credit Server"
            runBtn = ext_val(o, lang, "번역 다시 실행") or "Run translation"
            creditTopup = ext_val(o, lang, "크레딧 충전") or "Credit top-up"
            subLine1 = ext_val(o, lang, "내 LLM 키가 없어도 크레딧을 충전해 번역할 수 있습니다.") or ""
            subLine2 = ext_val(o, lang, "크레딧은 자막 묶음(약 48줄)당 최소 1크레딧 차감됩니다(1크레딧 ≈ 1원, 토큰이 많으면 조금 더). 잔액은 충전 페이지에서 키로 확인할 수 있습니다.") or ""
            footer1 = ext_val(o, lang, "라이선스 키는 비밀번호처럼 보관하세요. 사용 전 크레딧은 결제 후 7일 내 전액 환불, 문의: sovit79@gmail.com") or ""
            copied = ext_val(o, lang, "복사됨!") or "Copied!"
            copyLong = ext_val(o, lang, "길게 눌러 복사") or "Press and hold to copy"
        d = {}
        for k in SRC:
            v = tr.get(k) or SRC[k]
            d[k] = v
        d["payappTab"] = PAYAPP_TAB[lang]
        d["extName"] = extName
        d["serverName"] = serverName
        d["runBtn"] = runBtn
        d["title"] = f"{extName} — {creditTopup}"
        d["sub"] = (subLine1 + " " + subLine2).strip()
        d["footer1"] = footer1
        d["copied"] = copied
        d["copyLong"] = copyLong
        d["priceHint"] = PRICE_HINT.get(lang, DEFAULT_PRICE_HINT)
        d["monthWorth"] = MONTH_WORTH.get(lang, DEFAULT_MONTH_WORTH)
        final[lang] = d
        cache[lang] = dict(tr, _done=True)
        json.dump(cache, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)
    out = "// Generated by tools/gen-i18n.py — buy page strings for 47 locales (ko + 46 extension locales).\n"
    out += "export const BUY_I18N = " + json.dumps(final, ensure_ascii=False) + ";\n"
    open(OUT, "w", encoding="utf-8").write(out)
    print("wrote", OUT, "locales:", len(final))

if __name__ == "__main__":
    main()
