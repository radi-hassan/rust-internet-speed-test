# Rust Internet Speed Test (WebAssembly)

تطبيق ويب مستقل وسريع لفحص سرعة الإنترنت وجودة الاتصال باستخدام محرك **Rust** المترجم إلى **WebAssembly (WASM)**، مصمم للعمل بسلاسة على **أجهزة الكمبيوتر وهواتف Android** عبر المتصفح مع دعم التثبيت كتطبيق ويب (PWA).

## المميزات

- **محرك Rust + WebAssembly خفيف جدًا (~29 KB):** بدون مكتبات خارجية، يحسب سرعات النقل واستقرار الاتصال بدقة وسرعة عالية.
- **قياس فعلي عبر خوادم حقيقية (Cloudflare Speed Test):**
  - سرعة التنزيل (**Download**) بوحدة `Mbps`.
  - سرعة الرفع (**Upload**) بوحدة `Mbps`.
  - زمن الاستجابة (**Ping**) والحد الأدنى/الأقصى بوحدة `ms`.
  - التذبذب (**Jitter**) ونسبة فقدان الحزم (**Packet Loss %**) ومؤشر **استقرار الاتصال (%)**.
- **وضع توفير البيانات (Data-Saver Mode):**
  - **وضع توفير البيانات (السريع):** يستهلك ~3 MB فقط (مثالي لهواتف Android وباقات البيانات).
  - **الوضع الدقيق (القياسي):** يستهلك ~12 MB لقياس السرعات العالية بدقة أكبر.
  - عرض مباشر لكمية البيانات المستهلكة في كل فحص.
- **سجل الاختبارات (Test History):** حفظ تلقائي لآخر 20 اختبارًا داخل المتصفح (`localStorage`) مع إمكانية إعادة الفحص أو مسح السجل.
- **واجهة عربية حديثة (`RTL`) ومتجاوبة:** تعمل على شاشات الهواتف والحواسيب مع دعم PWA (`manifest.json`).

## هيكل المشروع

```text
rust-internet-speed-test/
├── .github/workflows/build-wasm.yml   # بناء واختبار Rust WASM تلقائيًا
├── engine/
│   ├── Cargo.toml                     # إعدادات حزمة Rust
│   └── src/lib.rs                     # محرك الحسابات والاستقرار + اختبارات الوحدة
├── web/
│   ├── styles.css                     # تصميم الواجهة المتجاوبة
│   ├── app.js                         # ربط محرك Rust WASM وإدارة القياس والسجل
│   ├── manifest.json                  # إعدادات PWA لهواتف Android
│   └── rust_speed_engine.wasm         # الملف المترجم من Rust
├── index.html                         # الصفحة الرئيسية للتطبيق
└── README.md
```

## التشغيل والمعاينة

- **الرابط المباشر (GitHub Pages):**
  https://radi-hassan.github.io/rust-internet-speed-test/
- **التشغيل المحلي:**
  ```bash
  python3 -m http.server 8080
  ```
  ثم افتح `http://localhost:8080` في المتصفح (على الكمبيوتر أو هاتف Android).

## إعادة بناء محرك Rust محليًا (اختياري)

```bash
cd engine
rustup target add wasm32-unknown-unknown
cargo test
cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/rust_speed_engine.wasm ../web/rust_speed_engine.wasm
```
