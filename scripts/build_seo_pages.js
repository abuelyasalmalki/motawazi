#!/usr/bin/env node
"use strict";

/* ============================================================================
   متوازن · مولّد الأرشفة البرمجية (Programmatic SEO Generator)
   ============================================================================
   يُستدعى تلقائياً من build_site.sh بعد نسخ الملفات الأساسية إلى dist/ ليولّد:
   1. الصفحة الأم التفاعلية: dist/calories.html  ──► /calories
   2. صفحات التصنيفات (6 صفحات): dist/calories/category/<cat>.html ──► /calories/category/<cat>
   3. صفحات الوجبات المستقلة (400 صفحة): dist/calories/<slug>.html ──► /calories/<slug>
   4. تحديث dist/sitemap.xml بجميع صفحات الموقع وصفحات دليل السعرات تلقائياً.

   الالتزام الصارم بـ CLAUDE.md:
   - لا وعود طبية أو ضمان نتائج؛ كل صفحة تتضمن تنويه اختلاف النتائج حسب الالتزام.
   - لا كشف لخوارزمية بناء الجداول الكاملة؛ تُعرض القيمة الغذائية لكل وجبة منفردة
     مع دعوة لتفصيل الجدول الكامل بإشراف المختصين عبر /start.
   ============================================================================ */

const fs = require("fs");
const path = require("path");
const { GUIDES } = require("./seo_guides_data");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const MEALS_PATH = path.join(ROOT, "meals.json");
const MANIFEST_PATH = path.join(ROOT, "config", "media_manifest.json");
const TODAY = new Date().toISOString().slice(0, 10);
const DEFAULT_PUBLISHED_DATE = "2026-12-08";

const MEDIA_MANIFEST = fs.existsSync(MANIFEST_PATH)
  ? JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"))
  : { meals: {}, guides: {} };

function resolveMedia(type, slug) {
  const bucket = MEDIA_MANIFEST && MEDIA_MANIFEST[type];
  const entry = bucket && bucket[slug];
  if (entry && entry.image) {
    const relMain = String(entry.image).replace(/^\//, "");
    const absMain = path.join(ROOT, relMain);
    if (fs.existsSync(absMain)) {
      const relSm = entry.imageSm ? String(entry.imageSm).replace(/^\//, "") : "";
      const hasSm = relSm && fs.existsSync(path.join(ROOT, relSm));
      return {
        image: "/" + relMain.replace(/\\/g, "/"),
        imageSm: hasSm ? "/" + relSm.replace(/\\/g, "/") : "/" + relMain.replace(/\\/g, "/"),
        alt: entry.alt || slug,
        width: entry.width || 1200,
        height: entry.height || 675,
        thumbWidth: entry.thumbWidth || 480,
        thumbHeight: entry.thumbHeight || 270,
        publishedAt: entry.publishedAt || DEFAULT_PUBLISHED_DATE,
        updatedAt: entry.updatedAt || DEFAULT_PUBLISHED_DATE
      };
    }
  }
  return null;
}

function safeJsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, "\\u003c");
}

if (!fs.existsSync(DIST)) {
  console.error("خطأ: مجلد dist/ غير موجود. شغّل build_site.sh أولاً.");
  process.exit(1);
}

const mealsData = JSON.parse(fs.readFileSync(MEALS_PATH, "utf8"));

/* تحويل معرّف الوجبة إلى رابط نظيف قياسي بدون أحرف خاصة */
function toSlug(id) {
  return String(id)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function esc(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const CAT_META = {
  breakfast: { label: "فطور", icon: "🍳", fullAr: "وجبة فطور" },
  lunch: { label: "غداء", icon: "🍗", fullAr: "وجبة غداء" },
  dinner: { label: "عشاء", icon: "🍲", fullAr: "وجبة عشاء" },
  snack: { label: "سناك وخفيف", icon: "🥜", fullAr: "وجبة خفيفة وسناك" }
};

const TAG_LABELS = {
  "شعبي": "أكلة شعبية",
  "تراثي": "تراثي أصيل",
  "خارج_البيت": "مطاعم وخارج البيت",
  "مطاعم": "خيار مطاعم",
  "كافيهات": "كافيهات",
  "بوفيه": "بوفيه وفطور",
  "بقالة": "سناك بقالة",
  "عالي_البروتين": "عالي البروتين",
  "قليل_السعرات": "قليل السعرات",
  "قليل_الكارب": "قليل الكارب",
  "ألياف_عالية": "غني بالألياف",
  "سريع": "تحضير سريع",
  "سريع_جداً": "جاهز بدقائق",
  "اقتصادي": "اقتصادي",
  "نباتي": "نباتي",
  "قهوة_سعودية": "مع القهوة السعودية",
  "دوام": "مناسب للدوام",
  "نجدي": "مطبخ نجدي",
  "حجازي": "مطبخ حجازي",
  "جنوبي": "مطبخ جنوبي",
  "شرقاوي": "مطبخ شرقاوي",
  "قصيمي": "مطبخ قصيمي",
  "جازاني": "مطبخ جازاني",
  "شمالي": "مطبخ شمالي",
  "حائلي": "مطبخ حائلي",
  "شامي": "مطبخ شامي",
  "خليجي": "مطبخ خليجي",
  "بحري": "مأكولات بحرية",
  "مشاوي": "مشاوي",
  "حلى_خفيف": "حلى خفيف موزون",
  "حلى_صحي": "حلى صحي",
  "رمضاني": "مناسب لرمضان"
};

function formatTag(t) {
  return TAG_LABELS[t] || String(t).replace(/_/g, " ");
}

function isDiningOut(meal) {
  const tags = meal.tags || [];
  return tags.some((t) =>
    ["خارج_البيت", "مطاعم", "كافيهات", "بوفيه", "بقالة", "وجبات_سريعة", "مولات"].includes(t)
  );
}

function isSaudiTraditional(meal) {
  const tags = meal.tags || [];
  return tags.some((t) =>
    ["شعبي", "تراثي", "نجدي", "حجازي", "جنوبي", "شرقاوي", "قصيمي", "جازاني", "عسيري", "حائلي", "شمالي", "مديني", "أحسائي", "مكاوي", "طائفي", "نجراني", "الباحة", "الجوف", "قهوة_سعودية"].includes(t)
  );
}

/* تجميع الـ 400 وجبة والتحقق من فرادة الـ slugs */
const allMeals = [];
const slugSet = new Set();

["breakfast", "lunch", "dinner", "snack"].forEach((catKey) => {
  const arr = (mealsData.meals && mealsData.meals[catKey]) || [];
  arr.forEach((m) => {
    let slug = toSlug(m.id);
    if (slugSet.has(slug)) {
      slug = slug + "-" + catKey;
    }
    slugSet.add(slug);
    allMeals.push(Object.assign({}, m, { category: catKey, slug: slug }));
  });
});

/* تعريف صفحات التصنيفات الـ 6 عالية البحث */
const SEO_CATEGORIES = [
  {
    slug: "saudi-traditional",
    title: "سعرات الأكلات الشعبية السعودية في الدايت",
    shortTitle: "الأكلات الشعبية السعودية",
    icon: "🇸🇦",
    metaTitle: "جدول سعرات الأكلات الشعبية السعودية للدايت (كبسة، معصوب، عريكة، جريش، فول) — متوازن",
    metaDesc: "دليل السعرات الحرارية والماكروز للأكلات الشعبية والتراثية السعودية من كل المناطق بحصص موزونة بالميزان والمقاييس المنزلية لنزول الوزن بدون حرمان.",
    intro: "لا تحتاج تحرم نفسك من أكلات ديرتك عشان ينزل وزنك. هذا الدليل يوضّح السعرات الحرارية والبروتين والحصة الموزونة لأشهر الأكلات الشعبية والتراثية السعودية من نجد والحجاز والجنوب والشرقية والشمال.",
    filter: (m) => isSaudiTraditional(m)
  },
  {
    slug: "restaurants-cafes",
    title: "سعرات أكلات المطاعم والبوفيهات والكافيهات في السعودية",
    shortTitle: "المطاعم والكافيهات والبوفيه",
    icon: "🍽️",
    metaTitle: "سعرات أكلات المطاعم والبوفيهات والكافيهات للدايت في السعودية — متوازن",
    metaDesc: "تعرف على السعرات الحرارية ونصائح الطلب الذكي من المطاعم، الشواية، البخاري، البوفيهات، الكافيهات، والبقالة أثناء الدايت ونزول الوزن.",
    intro: "طلعة المطعم أو فطور الدوام أو قهوة العصر ما تخرب دايتك إذا عرفت تطلب بذكاء. استعرض خيارات المطاعم والكافيهات والبوفيهات المحسوبة بالسعرات والبروتين مع نصائح الطلب الذكي.",
    filter: (m) => isDiningOut(m)
  },
  {
    slug: "high-protein",
    title: "وجبات دايت عالية البروتين للشبع وحماية العضل",
    shortTitle: "وجبات عالية البروتين",
    icon: "🥩",
    metaTitle: "وجبات دايت عالية البروتين محسوبة السعرات والماكروز — متوازن",
    metaDesc: "قائمة وجبات فطور وغداء وعشاء عالية البروتين من أكل البيت والمطاعم لزيادة الشبع وحماية الكتلة العضلية أثناء نزول الوزن.",
    intro: "البروتين الكافي هو سر الشبع الطويل وحماية عضلاتك أثناء حرق الدهون. اخترنا لك هنا أعلى الوجبات غنىً بالبروتين بمقادير واضحة وسهلة التطبيق.",
    filter: (m) => (m.tags || []).includes("عالي_البروتين") || (m.macros && m.macros.protein >= 28)
  },
  {
    slug: "breakfast",
    title: "سعرات وجبات الفطور الصحي والشعبي للدايت",
    shortTitle: "وجبات الفطور",
    icon: "🍳",
    metaTitle: "سعرات فطور الدايت السعودي والشعبي والسريع (90 وجبة محسوبة) — متوازن",
    metaDesc: "جدول سعرات وجبات الفطور لنزول الوزن: شكشوكة، فول، تميس، بيض، شوفان، ساندويشات الدوام، وفطور البوفيه بحصص موزونة.",
    intro: "فطور مشبع وموزون يضبط شهيتك طول اليوم. تصفّح خيارات الفطور الشعبي والمنزلي وفطور الدوام السريع بالسعرات والماكروز الدقيقة.",
    filter: (m) => m.category === "breakfast"
  },
  {
    slug: "lunch",
    title: "سعرات وجبات الغداء للدايت (كبسات، مشاوي، إيدامات، وبحري)",
    shortTitle: "وجبات الغداء",
    icon: "🍗",
    metaTitle: "سعرات وجبات الغداء للدايت: كبسة، رز بخاري، مشاوي، وأكل البيت — متوازن",
    metaDesc: "كم سعرة في غداء الدايت؟ دليل شامل لـ 120 وجبة غداء مشبعة من الكبسات، الإيدامات، المشاوي، والأسماك بحصص الميزان والكوب.",
    intro: "وجبة الغداء هي عمود اليوم في البيت السعودي. اكتشف كيف تاكل الكبسة والمضغوط والإيدامات والمشاوي بحصص ذكية تحافظ على عجز السعرات.",
    filter: (m) => m.category === "lunch"
  },
  {
    slug: "dinner-snacks",
    title: "سعرات العشاء الخفيف والسناكات وحلى القهوة السعودية",
    shortTitle: "العشاء والسناكات والقهوة",
    icon: "☕",
    metaTitle: "سعرات العشاء الخفيف للدايت وسناكات القهوة السعودية والكافيهات — متوازن",
    metaDesc: "خيارات عشاء خفيف ومشبع للنوم المريح + سناكات وحلى القهوة السعودية والبقالة والكافيهات بسعرات محسوبة لنزول الوزن.",
    intro: "عشاء خفيف يريح معدتك قبل النوم، وسناكات موزونة مع فنجان القهوة السعودية تمنع نوبات الجوع والحرمان آخر الليل.",
    filter: (m) => m.category === "dinner" || m.category === "snack"
  }
];

/* الأنماط المشتركة لصفحات دليل السعرات */
const SHARED_STYLES = `
  :root {
    --primary: #0D3B26;
    --primary-dark: #092B1B;
    --primary-soft: #EEF4F0;
    --primary-border: #C5D9CD;
    --accent: #C89F53;
    --accent-soft: #FAF4E6;
    --accent-border: #E5CE93;
    --text-dark: #0f172a;
    --text-muted: #64748b;
    --border: #e2e8f0;
  }
  body.cal-guide-body {
    background: #FAF8F5;
    font-family: 'Tajawal', system-ui, -apple-system, sans-serif;
    color: var(--text-dark);
    margin: 0;
  }
  .cal-wrap {
    max-width: 1040px;
    margin: 0 auto;
    padding: 0 16px 56px;
  }
  .cal-breadcrumbs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--text-muted);
    padding: 16px 0 8px;
  }
  .cal-breadcrumbs a {
    color: var(--primary);
    text-decoration: none;
  }
  .cal-breadcrumbs a:hover {
    text-decoration: underline;
  }
  .cal-hero {
    background:
      radial-gradient(circle at 85% 15%, rgba(13, 59, 38, 0.08) 0%, transparent 45%),
      radial-gradient(circle at 12% 85%, rgba(200, 159, 83, 0.08) 0%, transparent 45%),
      linear-gradient(180deg, #EEF4F0 0%, #FAF8F5 100%);
    border-bottom: 1px solid var(--border);
    padding: 36px 16px 28px;
    text-align: center;
    margin-bottom: 24px;
  }
  .cal-pill-badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: #ffffff;
    border: 1px solid var(--primary-border);
    color: var(--primary-dark);
    font-size: 0.82rem;
    font-weight: 800;
    padding: 5px 13px;
    border-radius: 999px;
    margin-bottom: 10px;
  }
  .cal-hero h1 {
    font-size: 1.8rem;
    font-weight: 900;
    margin: 0 auto 10px;
    max-width: 740px;
    line-height: 1.35;
  }
  .cal-hero p {
    font-size: 0.98rem;
    color: var(--text-muted);
    max-width: 650px;
    margin: 0 auto;
    line-height: 1.7;
  }
  .cat-chips-nav {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: center;
    margin: 18px 0 6px;
  }
  .cat-chip-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: #ffffff;
    border: 1.5px solid var(--border);
    color: var(--text-dark);
    text-decoration: none;
    padding: 7px 13px;
    border-radius: 999px;
    font-size: 0.84rem;
    font-weight: 800;
    transition: all 0.15s ease;
  }
  .cat-chip-link:hover, .cat-chip-link.is-active {
    background: var(--primary-soft);
    border-color: var(--primary);
    color: var(--primary-dark);
  }
  .meals-cards-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
    gap: 14px;
  }
  .meal-seo-card {
    background: #ffffff;
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 16px;
    text-decoration: none;
    color: inherit;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
  }
  .meal-seo-card:hover {
    transform: translateY(-2px);
    border-color: var(--primary-border);
    box-shadow: 0 8px 20px rgba(13, 59, 38, 0.07);
  }
  .meal-seo-card__thumb {
    aspect-ratio: 16 / 9;
    width: 100%;
    overflow: hidden;
    border-radius: 12px;
    margin-bottom: 10px;
    background: var(--primary-soft);
    border: 1px solid var(--primary-border);
  }
  .meal-seo-card__thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .meal-hero-figure, .guide-hero-figure {
    margin: 0 0 18px;
    border-radius: 16px;
    overflow: hidden;
    border: 1px solid var(--primary-border);
    background: var(--primary-soft);
  }
  .meal-hero-figure img, .guide-hero-figure img {
    display: block;
    width: 100%;
    height: auto;
    aspect-ratio: 16 / 9;
    object-fit: cover;
  }
  .hero-figcaption {
    padding: 8px 14px;
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--text-muted);
    background: #FAF8F5;
    border-top: 1px solid var(--border);
  }
  .related-guides-box {
    background: #ffffff;
    border: 1px solid var(--border);
    border-radius: 18px;
    padding: 18px 20px;
    margin-top: 22px;
  }
  .related-guides-box h2 {
    margin: 0 0 12px;
    font-size: 1.08rem;
    font-weight: 900;
    color: var(--primary-dark);
  }
  .related-guides-links {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
    gap: 10px;
  }
  .related-guide-pill {
    display: flex;
    flex-direction: column;
    gap: 4px;
    background: var(--primary-soft);
    border: 1px solid var(--primary-border);
    border-radius: 12px;
    padding: 12px 14px;
    text-decoration: none;
    color: var(--primary-dark);
    font-weight: 800;
    font-size: 0.88rem;
    line-height: 1.45;
    transition: border-color 0.14s ease, transform 0.14s ease;
  }
  .related-guide-pill:hover {
    border-color: var(--primary);
    transform: translateY(-1px);
  }
  .related-guide-pill span {
    font-size: 0.76rem;
    color: var(--text-muted);
    font-weight: 700;
  }
  .inline-cta-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    background: linear-gradient(135deg, #FAF4E6 0%, #EEF4F0 100%);
    border: 1.5px solid var(--accent-border);
    border-radius: 16px;
    padding: 14px 16px;
    margin: 16px 0 18px;
  }
  .inline-cta-strip__text {
    flex: 1;
    min-width: 210px;
    font-size: 0.9rem;
    font-weight: 800;
    color: var(--primary-dark);
    line-height: 1.5;
  }
  .inline-cta-strip__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .inline-cta-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 9px 14px;
    border-radius: 10px;
    font-size: 0.84rem;
    font-weight: 900;
    text-decoration: none;
    white-space: nowrap;
  }
  .inline-cta-btn--primary {
    background: var(--primary);
    color: #ffffff;
  }
  .inline-cta-btn--primary:hover { background: var(--primary-dark); }
  .inline-cta-btn--accent {
    background: #ffffff;
    border: 1.5px solid var(--primary-border);
    color: var(--primary-dark);
  }
  .inline-cta-btn--accent:hover { border-color: var(--primary); }
  .meal-seo-card__top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
  }
  .meal-seo-card__cat {
    font-size: 0.76rem;
    font-weight: 800;
    color: var(--primary-dark);
    background: var(--primary-soft);
    border: 1px solid var(--primary-border);
    padding: 2px 9px;
    border-radius: 999px;
  }
  .meal-seo-card__kcal {
    font-size: 0.88rem;
    font-weight: 900;
    color: #8F6B29;
    background: var(--accent-soft);
    border: 1px solid var(--accent-border);
    padding: 3px 10px;
    border-radius: 999px;
  }
  .meal-seo-card__title {
    font-size: 1.02rem;
    font-weight: 900;
    margin: 0 0 6px;
    line-height: 1.4;
    color: var(--text-dark);
  }
  .meal-seo-card__portion {
    font-size: 0.83rem;
    color: var(--text-muted);
    margin: 0 0 12px;
    line-height: 1.55;
  }
  .meal-seo-card__macros {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 0.77rem;
    font-weight: 800;
    color: #334155;
    border-top: 1px solid #f1f5f9;
    padding-top: 10px;
  }
  .meal-seo-card__macros span {
    background: #FAF8F5;
    padding: 3px 8px;
    border-radius: 6px;
  }
  .cta-parallel-banner {
    background: linear-gradient(135deg, #0f172a 0%, #0D3B26 100%);
    color: #ffffff;
    border-radius: 20px;
    padding: 24px 20px;
    margin-top: 28px;
    text-align: center;
  }
  .cta-parallel-banner h2, .cta-parallel-banner h3 {
    margin: 0 0 8px;
    font-size: 1.28rem;
    font-weight: 900;
    color: #ffffff;
  }
  .cta-parallel-banner p {
    margin: 0 auto 16px;
    max-width: 580px;
    font-size: 0.92rem;
    color: #cbd5e1;
    line-height: 1.65;
  }
  .cta-parallel-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    justify-content: center;
  }
  .btn-cta-orange {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    background: var(--accent);
    color: #ffffff;
    text-decoration: none;
    padding: 12px 22px;
    border-radius: 12px;
    font-weight: 900;
    font-size: 0.95rem;
  }
  .btn-cta-orange:hover { background: #8F6B29; }
  .btn-cta-ghost {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: rgba(255,255,255,0.1);
    border: 1px solid rgba(255,255,255,0.28);
    color: #ffffff;
    text-decoration: none;
    padding: 12px 18px;
    border-radius: 12px;
    font-weight: 800;
    font-size: 0.9rem;
  }
  .legal-line {
    text-align: center;
    font-size: 0.78rem;
    color: var(--text-muted);
    margin-top: 20px;
    line-height: 1.6;
  }
  @media (max-width: 640px) {
    .cal-hero h1 { font-size: 1.45rem; }
  }
`;

function renderHeaderHtml() {
  return `
  <header class="app-header">
    <div class="app-header__inner">
      <a href="/" class="logo" aria-label="مُتَوازِن — الرئيسية">
        <span class="logo__text">مُتَوازِن</span>
      </a>
      <nav class="app-header__actions" aria-label="روابط سريعة">
        <a href="/calories">دليل السعرات</a>
        <a href="/calculator">حاسبة السعرات</a>
        <a href="/start" class="btn btn--primary" style="padding:7px 14px; font-size:0.84rem; color:#fff;">ابدأ خطتك</a>
      </nav>
    </div>
  </header>`;
}

function renderFooterLinksHtml() {
  return `
  <div style="text-align:center; margin-top:26px; padding-top:18px; border-top:1px solid #e2e8f0; font-size:0.84rem; color:#64748b;">
    <a href="/" style="color:#0D3B26; font-weight:800; text-decoration:none;">الرئيسية</a> ·
    <a href="/guides" style="color:#0D3B26; font-weight:800; text-decoration:none;">أدلة نزول الوزن</a> ·
    <a href="/calories" style="color:#0D3B26; font-weight:800; text-decoration:none;">دليل سعرات الأكلات (${allMeals.length} وجبة)</a> ·
    <a href="/calculator" style="color:#0D3B26; font-weight:800; text-decoration:none;">حاسبة السعرات</a> ·
    <a href="/bmi" style="color:#0D3B26; font-weight:800; text-decoration:none;">حاسبة الوزن المثالي (BMI)</a> ·
    <a href="/stories" style="color:#0D3B26; font-weight:800; text-decoration:none;">قصص النجاح</a> ·
    <a href="/start" style="color:#0D3B26; font-weight:800; text-decoration:none;">ابدأ الاستمارة الصحية</a> ·
    <a href="/terms" style="color:#64748b; text-decoration:none;">الشروط</a> ·
    <a href="/privacy" style="color:#64748b; text-decoration:none;">الخصوصية</a> ·
    <a href="https://www.instagram.com/motawazin" target="_blank" rel="me noopener noreferrer" style="color:#64748b; text-decoration:none;">إنستقرام</a> ·
    <a href="https://www.tiktok.com/@motawazen" target="_blank" rel="me noopener noreferrer" style="color:#64748b; text-decoration:none;">تيك توك</a>
  </div>`;
}

function renderMealCardHtml(m) {
  const cm = CAT_META[m.category] || CAT_META.lunch;
  const media = resolveMedia("meals", m.slug);
  const thumbHtml = media
    ? `<div class="meal-seo-card__thumb"><img src="${esc(media.imageSm)}" srcset="${esc(media.imageSm)} ${media.thumbWidth}w, ${esc(media.image)} ${media.width}w" sizes="(max-width: 640px) 100vw, 320px" width="${media.thumbWidth}" height="${media.thumbHeight}" loading="lazy" decoding="async" alt="${esc(media.alt)}"></div>`
    : "";
  return `
  <a href="/calories/${esc(m.slug)}" class="meal-seo-card" data-cat="${esc(m.category)}" data-saudi="${isSaudiTraditional(m) ? "1" : "0"}" data-dining="${isDiningOut(m) ? "1" : "0"}" data-hp="${m.macros.protein >= 28 ? "1" : "0"}">
    <div>
      ${thumbHtml}
      <div class="meal-seo-card__top">
        <span class="meal-seo-card__cat">${cm.icon} ${esc(cm.label)}</span>
        <span class="meal-seo-card__kcal">🔥 ${m.baseCalories} سعرة</span>
      </div>
      <h3 class="meal-seo-card__title">${esc(m.name)}</h3>
      <p class="meal-seo-card__portion">⚖️ الحصة: ${esc(m.portion)}</p>
    </div>
    <div class="meal-seo-card__macros">
      <span>🥩 بروتين ${m.macros.protein} جم</span>
      <span>🌾 كارب ${m.macros.carbs} جم</span>
      <span>🥑 دهون ${m.macros.fat} جم</span>
    </div>
  </a>`;
}

function renderHeadCommon({ title, desc, canonical, jsonLd, extraCss, ogImage, ogImageAlt }) {
  const resolvedOgImage = ogImage || "https://motawazen.com/og-image.jpg";
  const isCustomWebp = Boolean(ogImage && ogImage.endsWith(".webp"));
  const ogImgMetaExtras = isCustomWebp
    ? `\n  <meta property="og:image:width" content="1200">\n  <meta property="og:image:height" content="675">${ogImageAlt ? `\n  <meta property="og:image:alt" content="${esc(ogImageAlt)}">` : ""}`
    : (ogImageAlt ? `\n  <meta property="og:image:alt" content="${esc(ogImageAlt)}">` : "");
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <!-- Google tag (gtag.js) -->
  <script async src="https://www.googletagmanager.com/gtm.js?id=GTM-MCJPGDHS"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
  </script>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta name="theme-color" content="#0D3B26">
  <link rel="canonical" href="${esc(canonical)}">
  <link rel="manifest" href="/manifest.json">
  <link rel="icon" href="/favicon.ico" sizes="any">
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
  <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">
  <link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
  <meta property="og:type" content="article">
  <meta property="og:locale" content="ar_SA">
  <meta property="og:site_name" content="مُتَوازِن">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:image" content="${esc(resolvedOgImage)}">${ogImgMetaExtras}
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(desc)}">
  <meta name="twitter:image" content="${esc(resolvedOgImage)}">
  <script type="application/ld+json">${safeJsonLd(jsonLd)}</script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800;900&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/style.css?v=20270102a">
  <style>${SHARED_STYLES}${extraCss || ""}</style>
</head>`;
}

/* ============================================================================
   1. توليد الصفحة الأم: /calories (dist/calories.html)
   ============================================================================ */
function buildHubPage() {
  const canonical = "https://motawazen.com/calories";
  const title = `دليل السعرات الحرارية للأكلات السعودية والمطاعم (${allMeals.length} وجبة للدايت) — متوازن`;
  const desc = `ابحث في جدول السعرات الحرارية لـ ${allMeals.length} أكلة سعودية وشعبية ومطاعم وكافيهات مع وزن الميزان والحصة المنزلية والبروتين والكارب والدهون لنزول الوزن بدون حرمان.`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "متوازن", "item": "https://motawazen.com/" },
          { "@type": "ListItem", "position": 2, "name": "دليل السعرات الحرارية للأكلات", "item": canonical }
        ]
      },
      {
        "@type": "CollectionPage",
        "@id": canonical + "#hub",
        "url": canonical,
        "name": title,
        "description": desc,
        "inLanguage": "ar-SA",
        "isPartOf": { "@id": "https://motawazen.com/#website" }
      }
    ]
  };

  const extraCss = `
    .hub-search-box {
      max-width: 580px;
      margin: 18px auto 6px;
      position: relative;
    }
    .hub-search-input {
      width: 100%;
      box-sizing: border-box;
      padding: 13px 18px;
      border-radius: 14px;
      border: 1.5px solid var(--primary-border);
      font-family: inherit;
      font-size: 1rem;
      font-weight: 700;
      background: #ffffff;
      box-shadow: 0 4px 16px rgba(13, 59, 38, 0.08);
    }
    .hub-search-input:focus {
      outline: none;
      border-color: var(--primary);
    }
    .hub-count-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin: 8px 0 14px;
      font-size: 0.86rem;
      font-weight: 800;
      color: var(--text-muted);
    }
  `;

  const catLinksHtml = SEO_CATEGORIES.map((c) =>
    `<a href="/calories/category/${esc(c.slug)}" class="cat-chip-link"><span>${c.icon}</span><span>${esc(c.shortTitle)}</span></a>`
  ).join("");

  const cardsHtml = allMeals.map(renderMealCardHtml).join("\n");

  const html = `${renderHeadCommon({ title, desc, canonical, jsonLd, extraCss })}
<body class="cal-guide-body">
  ${renderHeaderHtml()}
  <section class="cal-hero">
    <div class="cal-pill-badge">🍱 موسوعة متوازن الغذائية · ${allMeals.length} وجبة محسوبة بالميزان والحصة المنزلية</div>
    <h1>دليل السعرات الحرارية للأكلات السعودية والمطاعم</h1>
    <p>اعرف سعرات وبروتين أكلات بيتك، الأكلات الشعبية، وخيارات المطاعم والكافيهات — وتعلّم كيف تاكلها بحصة موزونة بدون حرمان.</p>
    <div class="hub-search-box">
      <input type="search" id="mealSearchInput" class="hub-search-input" placeholder="🔍 ابحث عن أكلة (مثال: كبسة، معصوب، فول، شاورما، شكشوكة، جريش…)" aria-label="ابحث عن أكلة لمعرفة سعراتها">
    </div>
    <nav class="cat-chips-nav" aria-label="أقسام دليل السعرات">
      ${catLinksHtml}
    </nav>
  </section>

  <main class="cal-wrap">
    <div class="hub-count-bar">
      <span id="mealsCountLabel">عرض جميع الوجبات (${allMeals.length} وجبة)</span>
      <a href="/calculator" style="color:var(--primary); text-decoration:none;">🧮 كم سعرة أحتاج يومياً؟</a>
    </div>

    <div class="meals-cards-grid" id="mealsHubGrid">
      ${cardsHtml}
    </div>

    <section class="cta-parallel-banner" aria-labelledby="hub-cta-h">
      <h2 id="hub-cta-h">🚀 أول 3 كيلو أو 14 يوم علينا مجاناً.. استلم جدولك اليومي من هذي الأكلات!</h2>
      <p>بدل حيرة الحساب اليومي، ابدأ الآن <strong>مجاناً في باقة الانطلاقة</strong> (للأصحاء بدون بطاقة بنكية) بجدول أكل من بيتك ومطاعمك ومسار تمارين آمن للمفاصل، مع باقات إشراف الأخصائي وقروب التحفيز اليومي.</p>
      <div class="cta-parallel-actions">
        <a href="/start" class="btn-cta-orange">ابدأ باقة الانطلاقة مجاناً ←</a>
        <a href="/calculator" class="btn-cta-ghost">🧮 احسب احتياجك من السعرات أولاً</a>
      </div>
    </section>

    <p class="legal-line">القيم الغذائية تقديرية وفق أوزان الميزان وطرق التحضير الموضحة لكل وجبة، وقد تختلف باختلاف المكونات والمطاعم. النتائج تختلف من شخص لآخر حسب الالتزام.</p>
    ${renderFooterLinksHtml()}
  </main>

  <script>
    (function () {
      var inp = document.getElementById("mealSearchInput");
      var grid = document.getElementById("mealsHubGrid");
      var lbl = document.getElementById("mealsCountLabel");
      if (!inp || !grid) return;
      var cards = Array.prototype.slice.call(grid.querySelectorAll(".meal-seo-card"));
      function norm(s) {
        return String(s || "")
          .replace(/[أإآ]/g, "ا")
          .replace(/ة/g, "ه")
          .replace(/ى/g, "ي")
          .toLowerCase()
          .trim();
      }
      var index = cards.map(function (c) { return norm(c.textContent); });
      inp.addEventListener("input", function () {
        var q = norm(inp.value);
        var shown = 0;
        cards.forEach(function (c, i) {
          var match = !q || index[i].indexOf(q) !== -1;
          c.style.display = match ? "" : "none";
          if (match) shown++;
        });
        if (lbl) {
          lbl.textContent = q ? ("نتائج البحث: " + shown + " وجبة") : ("عرض جميع الوجبات (" + cards.length + " وجبة)");
        }
      });
    })();
  </script>
</body>
</html>`;

  fs.writeFileSync(path.join(DIST, "calories.html"), html, "utf8");
}

/* ============================================================================
   2. توليد صفحات التصنيفات الـ 6: /calories/category/<slug>
   ============================================================================ */
function buildCategoryPages() {
  const catDir = path.join(DIST, "calories", "category");
  fs.mkdirSync(catDir, { recursive: true });

  SEO_CATEGORIES.forEach((cat) => {
    const items = allMeals.filter(cat.filter);
    const canonical = `https://motawazen.com/calories/category/${cat.slug}`;

    const jsonLd = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "متوازن", "item": "https://motawazen.com/" },
            { "@type": "ListItem", "position": 2, "name": "دليل السعرات الحرارية", "item": "https://motawazen.com/calories" },
            { "@type": "ListItem", "position": 3, "name": cat.shortTitle, "item": canonical }
          ]
        },
        {
          "@type": "ItemList",
          "name": cat.title,
          "numberOfItems": items.length,
          "itemListElement": items.slice(0, 30).map((m, idx) => ({
            "@type": "ListItem",
            "position": idx + 1,
            "url": `https://motawazen.com/calories/${m.slug}`,
            "name": `${m.name} (${m.baseCalories} سعرة حرارية)`
          }))
        }
      ]
    };

    const navChips = SEO_CATEGORIES.map((c) =>
      `<a href="/calories/category/${esc(c.slug)}" class="cat-chip-link${c.slug === cat.slug ? " is-active" : ""}"><span>${c.icon}</span><span>${esc(c.shortTitle)}</span></a>`
    ).join("");

    const html = `${renderHeadCommon({
      title: cat.metaTitle,
      desc: cat.metaDesc,
      canonical,
      jsonLd
    })}
<body class="cal-guide-body">
  ${renderHeaderHtml()}
  <section class="cal-hero">
    <div class="cal-pill-badge">${cat.icon} ${items.length} خيار موزون بالسعرات والماكروز</div>
    <h1>${esc(cat.title)}</h1>
    <p>${esc(cat.intro)}</p>
    <nav class="cat-chips-nav" aria-label="أقسام دليل السعرات">
      <a href="/calories" class="cat-chip-link">📚 كل الوجبات (${allMeals.length})</a>
      ${navChips}
    </nav>
  </section>

  <main class="cal-wrap">
    <nav class="cal-breadcrumbs" aria-label="مسار الصفحة">
      <a href="/">متوازن</a> <span>←</span>
      <a href="/calories">دليل السعرات</a> <span>←</span>
      <span>${esc(cat.shortTitle)}</span>
    </nav>

    <div class="meals-cards-grid">
      ${items.map(renderMealCardHtml).join("\n")}
    </div>

    <section class="cta-parallel-banner">
      <h2>🚀 أول 3 كيلو أو 14 يوم علينا مجاناً.. خلّ هذي الأكلات في جدولك اليومي!</h2>
      <p>ابدأ مجاناً في باقة الانطلاقة (للأصحاء بدون بطاقة بنكية) واستلم جدولك اليومي الكامل مع زر «بدّل» ومسار تمارين آمن لمفاصلك، أو اختر متابعة الأخصائي وقروب التحفيز.</p>
      <div class="cta-parallel-actions">
        <a href="/start" class="btn-cta-orange">ابدأ باقة الانطلاقة مجاناً ←</a>
        <a href="/calculator" class="btn-cta-ghost">🧮 احسب سعراتك اليومية مجاناً</a>
      </div>
    </section>

    <p class="legal-line">القيم الغذائية تقديرية وفق المقادير الموضحة. النتائج تختلف من شخص لآخر حسب الالتزام والحالة الصحية.</p>
    ${renderFooterLinksHtml()}
  </main>
</body>
</html>`;

    fs.writeFileSync(path.join(catDir, `${cat.slug}.html`), html, "utf8");
  });
}

/* ============================================================================
   3. توليد 400 صفحة وجبة مستقلة: /calories/<slug>
   ============================================================================ */
function pickRelatedMeals(meal) {
  const sameCat = allMeals.filter(
    (m) => m.slug !== meal.slug && m.category === meal.category
  );
  sameCat.sort(
    (a, b) =>
      Math.abs(a.baseCalories - meal.baseCalories) -
      Math.abs(b.baseCalories - meal.baseCalories)
  );
  return sameCat.slice(0, 6);
}

function pickPrimaryCategory(meal) {
  if (isDiningOut(meal)) return SEO_CATEGORIES.find((c) => c.slug === "restaurants-cafes");
  if (isSaudiTraditional(meal)) return SEO_CATEGORIES.find((c) => c.slug === "saudi-traditional");
  if (meal.category === "breakfast") return SEO_CATEGORIES.find((c) => c.slug === "breakfast");
  if (meal.category === "lunch") return SEO_CATEGORIES.find((c) => c.slug === "lunch");
  return SEO_CATEGORIES.find((c) => c.slug === "dinner-snacks");
}

function shortenArabicName(name, maxLen) {
  let s = String(name || "")
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (s.length <= maxLen) return s;
  const words = s.split(" ");
  let out = "";
  for (const w of words) {
    const next = out ? out + " " + w : w;
    if (next.length > maxLen) break;
    out = next;
  }
  if (!out) out = s.slice(0, maxLen);
  out = out.replace(/\s+(و|مع|في|من|على|بدون|بال|أو)$/g, "").trim();
  return out;
}

function buildMealMetaTitle(meal) {
  const kcal = meal.baseCalories;
  const prot = (meal.macros && meal.macros.protein) || 0;
  const fullName = String(meal.name || "").replace(/\s+/g, " ").trim();

  const t1 = `سعرات ${fullName} (${kcal} سعرة | ${prot}جم بروتين) — متوازن`;
  if (t1.length <= 60) return t1;

  const short1 = shortenArabicName(fullName, 26);
  const t2 = `سعرات ${short1} (${kcal} سعرة | ${prot}جم بروتين) — متوازن`;
  if (t2.length <= 60) return t2;

  const t3 = `سعرات ${fullName} (${kcal} سعرة) للدايت — متوازن`;
  if (t3.length <= 60) return t3;

  const prefix = "سعرات ";
  const suffix = ` (${kcal} سعرة) للدايت — متوازن`;
  const avail = Math.max(12, 60 - prefix.length - suffix.length);
  return prefix + shortenArabicName(fullName, avail) + suffix;
}

function buildMealMetaDesc(meal) {
  const kcal = meal.baseCalories;
  const prot = (meal.macros && meal.macros.protein) || 0;
  const carbs = (meal.macros && meal.macros.carbs) || 0;
  const fullName = String(meal.name || "").replace(/\s+/g, " ").trim();

  const build = (name, extra) =>
    `كم سعرة في ${name}؟ تحتوي الحصة على ${kcal} سعرة و${prot} جم بروتين${extra}. هل تناسب الدايت؟ اعرف السعرات والبدائل الصحية الآن.`;

  let d = build(fullName, "");
  if (d.length < 138) {
    const dCarbs = build(fullName, ` و${carbs} جم كارب`);
    if (dCarbs.length <= 158) d = dCarbs;
  }
  if (d.length < 138) {
    const dScale = `كم سعرة في ${fullName}؟ تحتوي الحصة الموزونة على ${kcal} سعرة و${prot} جم بروتين و${carbs} جم كارب. هل تناسب الدايت؟ اعرف السعرات والبدائل الصحية الآن.`;
    if (dScale.length <= 158) d = dScale;
  }
  if (d.length <= 158) return d;

  const overhead = build("", "").length;
  const avail = Math.max(12, 155 - overhead);
  return build(shortenArabicName(fullName, avail), "");
}

function pickRelatedGuides(meal) {
  const bySlug = new Map(GUIDES.map((g) => [g.slug, g]));
  const picked = [];
  const push = (slug) => {
    const g = bySlug.get(slug);
    if (g && !picked.some((x) => x.slug === g.slug)) picked.push(g);
  };
  if (isDiningOut(meal)) push("saudi-restaurants-diet-guide");
  if (isSaudiTraditional(meal)) push("saudi-diet-meal-plan");
  if (picked.length < 2) push("flexible-vs-rigid-dieting");
  if (picked.length < 2) push("weight-loss-plateau");
  return picked.slice(0, 2);
}

function buildIndividualMealPages() {
  const mealsDir = path.join(DIST, "calories");
  fs.mkdirSync(mealsDir, { recursive: true });

  const detailCss = `
    .meal-detail-card {
      background: #ffffff;
      border: 1.5px solid var(--primary-border);
      border-radius: 22px;
      padding: 24px;
      margin-top: 10px;
      box-shadow: 0 10px 28px rgba(13, 59, 38, 0.06);
    }
    .meal-detail-top {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 14px;
      border-bottom: 1px solid #f1f5f9;
      padding-bottom: 18px;
      margin-bottom: 18px;
    }
    .meal-detail-title {
      font-size: 1.6rem;
      font-weight: 900;
      margin: 6px 0 8px;
      line-height: 1.35;
      color: var(--text-dark);
    }
    .meal-detail-aliases {
      margin: 0 0 8px;
      font-size: 0.85rem;
      color: var(--text-muted);
      line-height: 1.5;
    }
    .meal-detail-desc {
      margin: 0;
      font-size: 0.96rem;
      color: var(--text-muted);
      line-height: 1.65;
      max-width: 620px;
    }
    .kcal-big-badge {
      background: linear-gradient(135deg, #FAF4E6 0%, #E5CE93 100%);
      border: 1.5px solid #fdba74;
      border-radius: 18px;
      padding: 14px 20px;
      text-align: center;
      min-width: 135px;
    }
    .kcal-big-badge__num {
      display: block;
      font-size: 2.1rem;
      font-weight: 900;
      color: #8F6B29;
      line-height: 1.05;
    }
    .kcal-big-badge__lbl {
      font-size: 0.8rem;
      font-weight: 800;
      color: #6E511D;
    }
    .detail-macros-row {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-bottom: 20px;
    }
    .detail-macro-pill {
      background: #FAF8F5;
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 12px 10px;
      text-align: center;
    }
    .detail-macro-pill strong {
      display: block;
      font-size: 1.25rem;
      font-weight: 900;
      color: var(--text-dark);
      margin-top: 3px;
    }
    .detail-macro-pill span {
      font-size: 0.8rem;
      font-weight: 700;
      color: var(--text-muted);
    }
    .detail-two-cols {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 18px;
      margin-bottom: 18px;
    }
    @media (max-width: 760px) {
      .detail-two-cols { grid-template-columns: 1fr; }
      .meal-detail-title { font-size: 1.35rem; }
    }
    .detail-subbox {
      background: #FAF8F5;
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 16px 18px;
    }
    .detail-subbox h2 {
      font-size: 1.05rem;
      font-weight: 900;
      margin: 0 0 12px;
      color: var(--text-dark);
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .weights-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.88rem;
    }
    .weights-table th, .weights-table td {
      text-align: right;
      padding: 8px 6px;
      border-bottom: 1px solid #e2e8f0;
    }
    .weights-table th {
      color: var(--text-muted);
      font-size: 0.78rem;
      font-weight: 800;
    }
    .weights-table tr:last-child td { border-bottom: none; }
    .steps-list {
      margin: 0;
      padding-inline-start: 18px;
      font-size: 0.9rem;
      line-height: 1.75;
      color: #334155;
    }
    .steps-list li { margin-bottom: 6px; }
    .tags-wrap {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 14px;
    }
    .tag-chip {
      background: var(--primary-soft);
      border: 1px solid var(--primary-border);
      color: var(--primary-dark);
      font-size: 0.76rem;
      font-weight: 800;
      padding: 3px 10px;
      border-radius: 999px;
    }
    .faq-mini-card {
      background: #ffffff;
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 20px;
      margin-top: 22px;
    }
    .faq-mini-card h2 {
      margin: 0 0 12px;
      font-size: 1.15rem;
      font-weight: 900;
    }
    .faq-mini-q {
      border-bottom: 1px solid #f1f5f9;
      padding: 10px 0;
    }
    .faq-mini-q:last-child { border-bottom: none; padding-bottom: 0; }
    .faq-mini-q h3 {
      margin: 0 0 5px;
      font-size: 0.95rem;
      font-weight: 800;
    }
    .faq-mini-q p {
      margin: 0;
      font-size: 0.88rem;
      color: var(--text-muted);
      line-height: 1.7;
    }
    /* شريط ضبط الحصة التفاعلي ومطابقة الجسم */
    .portion-scaler-bar {
      background: linear-gradient(135deg, #EEF4F0 0%, #ffffff 100%);
      border: 1.5px solid var(--primary-border);
      border-radius: 16px;
      padding: 14px 16px;
      margin-bottom: 18px;
    }
    .portion-scaler-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 10px;
    }
    .portion-scaler-title {
      font-size: 0.92rem;
      font-weight: 900;
      color: var(--primary-dark);
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .portion-active-pill {
      font-size: 0.76rem;
      font-weight: 800;
      background: #ffffff;
      border: 1px solid var(--primary-border);
      color: var(--primary);
      padding: 3px 10px;
      border-radius: 999px;
    }
    .portion-btns-row {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
    }
    .portion-btn {
      appearance: none;
      background: #ffffff;
      border: 1.5px solid var(--border);
      border-radius: 10px;
      padding: 8px 12px;
      font-family: inherit;
      font-size: 0.83rem;
      font-weight: 800;
      color: var(--text-dark);
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .portion-btn:hover {
      border-color: var(--primary);
    }
    .portion-btn.is-active {
      background: var(--primary);
      border-color: var(--primary);
      color: #ffffff;
    }
    .portion-btn--fit {
      border-color: #fdba74;
      background: #FAF4E6;
      color: #8F6B29;
    }
    .portion-btn--fit.is-active {
      background: var(--accent);
      border-color: var(--accent);
      color: #ffffff;
    }
    .body-fit-drawer {
      display: none;
      margin-top: 12px;
      padding-top: 12px;
      border-top: 1px dashed var(--primary-border);
    }
    .body-fit-drawer.is-open {
      display: block;
    }
    .bf-inputs-grid {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 8px;
      align-items: end;
    }
    @media (max-width: 760px) {
      .bf-inputs-grid {
        grid-template-columns: 1fr 1fr;
      }
      .bf-inputs-grid .bf-act-col {
        grid-column: 1 / -1;
      }
    }
    .bf-field label {
      display: block;
      font-size: 0.76rem;
      font-weight: 800;
      color: var(--text-muted);
      margin-bottom: 4px;
    }
    .bf-input, .bf-select {
      width: 100%;
      box-sizing: border-box;
      padding: 8px 10px;
      border: 1.5px solid var(--border);
      border-radius: 10px;
      font-family: inherit;
      font-size: 0.88rem;
      font-weight: 700;
      background: #ffffff;
      color: var(--text-dark);
    }
    .bf-apply-btn {
      margin-top: 10px;
      width: 100%;
      padding: 10px 14px;
      border: none;
      border-radius: 11px;
      background: var(--primary);
      color: #ffffff;
      font-family: inherit;
      font-size: 0.9rem;
      font-weight: 900;
      cursor: pointer;
    }
    .bf-apply-btn:hover { background: var(--primary-dark); }
    .bf-result-banner {
      display: none;
      margin-top: 12px;
      background: #0f172a;
      color: #ffffff;
      border-radius: 14px;
      padding: 14px 16px;
      font-size: 0.86rem;
      line-height: 1.65;
    }
    .bf-result-banner.is-visible {
      display: block;
    }
    .bf-upsell-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      margin-top: 10px;
      width: 100%;
      box-sizing: border-box;
      background: var(--accent);
      color: #ffffff;
      border: none;
      border-radius: 10px;
      padding: 10px 14px;
      font-family: inherit;
      font-size: 0.9rem;
      font-weight: 900;
      cursor: pointer;
      text-decoration: none;
    }
    .bf-upsell-btn:hover { background: #8F6B29; }
    .weight-scaled-val {
      font-weight: 800;
      color: var(--primary-dark);
      transition: background 0.2s ease;
    }
    .weight-scaled-val.is-changed {
      background: #fef3c7;
      color: #b45309;
      padding: 2px 6px;
      border-radius: 6px;
    }
  `;

  allMeals.forEach((meal) => {
    const cm = CAT_META[meal.category] || CAT_META.lunch;
    const dining = isDiningOut(meal);
    const canonical = `https://motawazen.com/calories/${meal.slug}`;

    const title = buildMealMetaTitle(meal);
    const desc = buildMealMetaDesc(meal);

    const stepsTitle = dining
      ? "💡 نصائح الطلب الذكي وتناولها بدون تخريب الدايت"
      : `👨‍🍳 خطوات التحضير الصحي الموزون (${meal.prepTimeMinutes || 10} دقيقة)`;

    const pct1500 = Math.round((meal.baseCalories / 1500) * 100);
    const pct1800 = Math.round((meal.baseCalories / 1800) * 100);

    const faq1Q = `كم سعرة حرارية في ${meal.name}؟`;
    const faq1A = `تحتوي الحصة الموزونة من ${meal.name} (${meal.portion}) على ${meal.baseCalories} سعرة حرارية تقريباً، وتتوزع قيمتها الغذائية على ${meal.macros.protein} جرام بروتين، و${meal.macros.carbs} جرام كربوهيدرات، و${meal.macros.fat} جرام دهون.`;

    const faq2Q = `هل يصلح تناول ${meal.name} أثناء الدايت ونزول الوزن؟`;
    const faq2A = `نعم، يمكن إدراج ${meal.name} ضمن نظام غذائي لنزول الوزن عند الالتزام بالحصة المحسوبة (${meal.scaleWeightText || meal.portion}) بحيث تكون ضمن احتياجك اليومي من السعرات الحرارية. تعادل هذه الوجبة نحو ${pct1800}% من نظام بـ 1800 سعرة أو ${pct1500}% من نظام بـ 1500 سعرة.`;

    const visibleAliases = Array.from(
      new Set(
        (Array.isArray(meal.displayAliases) && meal.displayAliases.length
          ? meal.displayAliases
          : Array.isArray(meal.aliases)
            ? meal.aliases
            : []
        )
          .map((a) => String(a || "").trim())
          .filter((a) => a && a !== meal.name)
      )
    ).slice(0, 4);

    const media = resolveMedia("meals", meal.slug);
    const fullImageUrl = media
      ? `https://motawazen.com${media.image}`
      : "https://motawazen.com/og-image.jpg";
    const publishedDate = (media && media.publishedAt) || DEFAULT_PUBLISHED_DATE;
    const primaryCat = pickPrimaryCategory(meal);
    const relatedGuides = pickRelatedGuides(meal);

    const nutritionLd = {
      "@type": "NutritionInformation",
      "servingSize": meal.portion,
      "calories": `${meal.baseCalories} calories`,
      "proteinContent": `${meal.macros.protein} g`,
      "carbohydrateContent": `${meal.macros.carbs} g`,
      "fatContent": `${meal.macros.fat} g`
    };

    const prepMins = Math.max(5, Number(meal.prepTimeMinutes) || 15);
    const recipeIngredients =
      Array.isArray(meal.scaleWeights) && meal.scaleWeights.length
        ? meal.scaleWeights.map((w) => `${w.item} (${w.weight} / ${w.household})`)
        : [meal.scaleWeightText || meal.portion];
    const recipeInstructions =
      Array.isArray(meal.preparationSteps) && meal.preparationSteps.length
        ? meal.preparationSteps.map((step, i) => ({
            "@type": "HowToStep",
            "position": i + 1,
            "text": step
          }))
        : [{ "@type": "HowToStep", "position": 1, "text": meal.description || desc }];

    const primaryEntityLd = dining
      ? {
          "@type": "MenuItem",
          "@id": canonical + "#item",
          "name": meal.name,
          ...(visibleAliases.length ? { "alternateName": visibleAliases } : {}),
          "description": meal.description || desc,
          "image": fullImageUrl,
          "nutrition": nutritionLd
        }
      : {
          "@type": "Recipe",
          "@id": canonical + "#recipe",
          "name": meal.name,
          ...(visibleAliases.length ? { "alternateName": visibleAliases } : {}),
          "description": meal.description || desc,
          "image": [fullImageUrl],
          "author": { "@id": "https://motawazen.com/#organization" },
          "datePublished": publishedDate,
          "prepTime": `PT${prepMins}M`,
          "totalTime": `PT${prepMins}M`,
          "recipeYield": meal.portion,
          "recipeCategory": cm.fullAr,
          "recipeCuisine": isSaudiTraditional(meal) ? "Saudi" : "Arabic",
          "keywords": (meal.tags || []).map(formatTag).join(", "),
          "recipeIngredient": recipeIngredients,
          "recipeInstructions": recipeInstructions,
          "nutrition": nutritionLd
        };

    const jsonLd = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "متوازن", "item": "https://motawazen.com/" },
            { "@type": "ListItem", "position": 2, "name": "دليل السعرات الحرارية", "item": "https://motawazen.com/calories" },
            { "@type": "ListItem", "position": 3, "name": meal.name, "item": canonical }
          ]
        },
        primaryEntityLd,
        {
          "@type": "FAQPage",
          "mainEntity": [
            {
              "@type": "Question",
              "name": faq1Q,
              "acceptedAnswer": { "@type": "Answer", "text": faq1A }
            },
            {
              "@type": "Question",
              "name": faq2Q,
              "acceptedAnswer": { "@type": "Answer", "text": faq2A }
            }
          ]
        }
      ]
    };

    const heroFigureHtml = media
      ? `<figure class="meal-hero-figure">
          <img src="${esc(media.image)}" srcset="${esc(media.imageSm)} ${media.thumbWidth}w, ${esc(media.image)} ${media.width}w" sizes="(max-width: 760px) 100vw, 960px" width="${media.width}" height="${media.height}" fetchpriority="high" decoding="async" alt="${esc(media.alt)}">
          <figcaption class="hero-figcaption">📸 ${esc(media.alt)}</figcaption>
        </figure>`
      : "";

    const relatedGuidesHtml = relatedGuides
      .map(
        (g) =>
          `<a href="/guides/${esc(g.slug)}" class="related-guide-pill"><span>${esc(g.badge)} · ${esc(g.readTime)}</span>${esc(g.title)}</a>`
      )
      .join("\n");

    const weightsRowsHtml = (meal.scaleWeights || []).map((w) => `
      <tr>
        <td><strong>${esc(w.item)}</strong></td>
        <td><span class="weight-scaled-val" data-base-weight="${esc(w.weight)}">${esc(w.weight)}</span></td>
        <td><span data-base-house="${esc(w.household)}">${esc(w.household)}</span></td>
      </tr>`).join("");

    const mealRatio = { breakfast: 0.25, lunch: 0.40, dinner: 0.25, snack: 0.10 }[meal.category] || 0.30;

    const stepsHtml = (meal.preparationSteps || []).map((s) =>
      `<li>${esc(s)}</li>`
    ).join("");

    const tagsHtml = (meal.tags || []).map((t) =>
      `<span class="tag-chip"># ${esc(formatTag(t))}</span>`
    ).join("");

    const related = pickRelatedMeals(meal);
    const relatedHtml = related.map(renderMealCardHtml).join("\n");

    const waText =
      `🍽️ سعرات ${meal.name} في دليل متوازن:\n` +
      `🔥 السعرات: ${meal.baseCalories} سعرة (${meal.portion})\n` +
      `🥩 بروتين: ${meal.macros.protein} جم | 🌾 كارب: ${meal.macros.carbs} جم | 🥑 دهون: ${meal.macros.fat} جم\n\n` +
      `التفاصيل والمقادير هنا:\n${canonical}`;
    const waHref = `https://wa.me/?text=${encodeURIComponent(waText)}`;

    const html = `${renderHeadCommon({ title, desc, canonical, jsonLd, extraCss: detailCss, ogImage: fullImageUrl, ogImageAlt: media ? media.alt : meal.name })}
<body class="cal-guide-body">
  ${renderHeaderHtml()}

  <main class="cal-wrap">
    <nav class="cal-breadcrumbs" aria-label="مسار الصفحة">
      <a href="/">متوازن</a> <span>←</span>
      <a href="/calories">دليل السعرات</a> <span>←</span>
      ${primaryCat ? `<a href="/calories/category/${esc(primaryCat.slug)}">${esc(primaryCat.shortTitle)}</a> <span>←</span>` : ""}
      <span>${esc(meal.name)}</span>
    </nav>

    <article class="meal-detail-card" id="mealCardRoot"
             data-base-kcal="${meal.baseCalories}"
             data-base-p="${meal.macros.protein}"
             data-base-c="${meal.macros.carbs}"
             data-base-f="${meal.macros.fat}"
             data-meal-ratio="${mealRatio}"
             data-meal-cat-ar="${esc(cm.fullAr)}"
             data-meal-name="${esc(meal.name)}">
      <div class="meal-detail-top">
        <div>
          <span class="cal-pill-badge" style="margin-bottom:4px;">${cm.icon} ${esc(cm.fullAr)} · حصة موزونة للدايت</span>
          <h1 class="meal-detail-title">سعرات ${esc(meal.name)}</h1>
          ${visibleAliases.length ? `<p class="meal-detail-aliases">يُعرف أيضاً بـ: ${esc(visibleAliases.join("، "))}</p>` : ""}
          <p class="meal-detail-desc">${esc(meal.description)}</p>
        </div>
        <div class="kcal-big-badge" aria-label="إجمالي السعرات الحرارية">
          <span class="kcal-big-badge__num" id="dispKcal">${meal.baseCalories}</span>
          <span class="kcal-big-badge__lbl" id="dispKcalLbl">سعرة حرارية</span>
        </div>
      </div>

      ${heroFigureHtml}

      <div class="detail-macros-row" aria-label="توزيع الماكروز">
        <div class="detail-macro-pill">
          <span>🥩 البروتين</span>
          <strong id="dispP">${meal.macros.protein} جم</strong>
        </div>
        <div class="detail-macro-pill">
          <span>🌾 الكربوهيدرات</span>
          <strong id="dispC">${meal.macros.carbs} جم</strong>
        </div>
        <div class="detail-macro-pill">
          <span>🥑 الدهون</span>
          <strong id="dispF">${meal.macros.fat} جم</strong>
        </div>
      </div>

      <!-- أداة ضبط الحصة التفاعلية ومطابقة سعرات الجسم -->
      <section class="portion-scaler-bar" aria-label="ضبط مقادير وسعرات الوجبة على احتياجك">
        <div class="portion-scaler-head">
          <span class="portion-scaler-title">🎚️ ما تناسبك الـ ${meal.baseCalories} سعرة؟ اضبط الحصة والمقادير فوراً:</span>
          <span class="portion-active-pill" id="portionActiveLabel">الحصة القياسية (100%)</span>
        </div>
        <div class="portion-btns-row" role="group" aria-label="خيارات حجم الحصة">
          <button type="button" class="portion-btn" data-mult="0.75">حصة خفيفة (−25%)</button>
          <button type="button" class="portion-btn is-active" data-mult="1">الحصة القياسية</button>
          <button type="button" class="portion-btn" data-mult="1.25">حصة أكبر (+25%)</button>
          <button type="button" class="portion-btn" data-mult="1.5">حصة مشبعة (+50%)</button>
          <button type="button" class="portion-btn portion-btn--fit" id="btnToggleBodyFit">🎯 اضبطها على مقاس جسمي</button>
        </div>

        <!-- شريط الترحيب التلقائي لمن سبق له حساب سعراته في الموقع -->
        <div id="savedCalcQuickBar" style="display:none; margin-top:10px; padding:9px 12px; background:#FAF4E6; border:1px solid #E5CE93; border-radius:10px; font-size:0.84rem; font-weight:700; color:#6E511D; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
          <span id="savedCalcQuickText"></span>
          <button type="button" id="btnApplySavedCalc" style="background:#C89F53; color:#0D3B26; border:none; border-radius:8px; padding:6px 12px; font-family:inherit; font-size:0.8rem; font-weight:800; cursor:pointer;">اضبط المقادير على سعراتي ⚡</button>
        </div>

        <!-- درج إدخال بيانات الجسم لضبط الحصة تلقائياً -->
        <div class="body-fit-drawer" id="bodyFitDrawer">
          <p style="margin:0 0 10px; font-size:0.84rem; color:var(--text-muted); font-weight:700;">أدخل بياناتك في ثوانٍ لنحسب احتياجك اليومي ونعدّل أوزان «${esc(meal.name)}» في الجدول أدناه لتناسب سعراتك بالضبط:</p>
          <div class="bf-inputs-grid">
            <div class="bf-field">
              <label for="bf_sex">الجنس</label>
              <select id="bf_sex" class="bf-select">
                <option value="male">ذكر</option>
                <option value="female">أنثى</option>
              </select>
            </div>
            <div class="bf-field">
              <label for="bf_age">العمر</label>
              <input id="bf_age" class="bf-input" type="text" inputmode="numeric" dir="ltr" value="30" placeholder="30">
            </div>
            <div class="bf-field">
              <label for="bf_h">الطول (سم)</label>
              <input id="bf_h" class="bf-input" type="text" inputmode="decimal" dir="ltr" value="170" placeholder="170">
            </div>
            <div class="bf-field">
              <label for="bf_w">الوزن (كجم)</label>
              <input id="bf_w" class="bf-input" type="text" inputmode="decimal" dir="ltr" value="85" placeholder="85">
            </div>
            <div class="bf-field bf-act-col">
              <label for="bf_act">النشاط اليومي</label>
              <select id="bf_act" class="bf-select">
                <option value="sedentary">خامل (مكتبي)</option>
                <option value="light" selected>خفيف (1–3 أيام)</option>
                <option value="moderate">متوسط (3–5 أيام)</option>
                <option value="high">عالي (6–7 أيام)</option>
              </select>
            </div>
          </div>
          <button type="button" class="bf-apply-btn" id="btnCalcMealFit">احسب واضبط مقادير هذي الأكلة لجسمي ⚡</button>
          <div id="bfErr" style="color:#dc2626; font-size:0.8rem; font-weight:700; margin-top:6px;"></div>
        </div>

        <!-- نتيجة التخصيص + جسر البيع الذكي لاشتراك متوازن -->
        <div class="bf-result-banner" id="bfResultBanner"></div>
      </section>

      <div class="detail-two-cols">
        <section class="detail-subbox" aria-labelledby="portion-h">
          <h2 id="portion-h">⚖️ الحصة الموزونة (بالميزان والمقياس المنزلي)</h2>
          <p id="portionSummaryLine" data-base-portion="${esc(meal.portion)}" style="margin:0 0 10px; font-size:0.88rem; color:#0D3B26; font-weight:800;">الحصة الكاملة: ${esc(meal.portion)}</p>
          ${weightsRowsHtml ? `
          <table class="weights-table">
            <thead>
              <tr><th>المكوّن</th><th>وزن الميزان</th><th>المقياس المنزلي</th></tr>
            </thead>
            <tbody>${weightsRowsHtml}</tbody>
          </table>` : `<p style="font-size:0.88rem;" id="fallbackScaleText" data-base-scale="${esc(meal.scaleWeightText || meal.portion)}">${esc(meal.scaleWeightText || meal.portion)}</p>`}
        </section>

        <section class="detail-subbox" aria-labelledby="steps-h">
          <h2 id="steps-h">${stepsTitle}</h2>
          <ol class="steps-list">
            ${stepsHtml}
          </ol>
        </section>
      </div>

      <div class="inline-cta-strip" aria-label="خطوتك التالية">
        <div class="inline-cta-strip__text">🎯 تبغى تدرج «${esc(meal.name)}» في يومك بدون حيرة حساب؟ اعرف سعراتك أو ابدأ جدولك الغذائي الآن.</div>
        <div class="inline-cta-strip__actions">
          <a href="/calculator" class="inline-cta-btn inline-cta-btn--accent">🧮 احسب سعراتك اليومية</a>
          <a href="/start" class="inline-cta-btn inline-cta-btn--primary">📋 ابدأ جدولك الغذائي ←</a>
        </div>
      </div>

      <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:12px; padding-top:12px; border-top:1px solid #f1f5f9;">
        <div class="tags-wrap" style="margin-top:0;">${tagsHtml}</div>
        <a href="${waHref}" id="waShareMealLink" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:6px; background:#f0fdf4; border:1px solid #86efac; color:#15803d; text-decoration:none; padding:8px 14px; border-radius:10px; font-size:0.84rem; font-weight:800;">📲 شارك البطاقة في واتساب</a>
      </div>
    </article>

    <!-- جسر التحويل الذكي لمتوازن -->
    <section class="cta-parallel-banner" aria-labelledby="meal-cta-h">
      <h2 id="meal-cta-h">🚀 أول 3 كيلو علينا مجاناً.. تاكل فيها «${esc(meal.name)}» بدون حرمان!</h2>
      <p>ابدأ اليوم <strong>مجاناً في باقة الانطلاقة</strong> (أول 3 كجم أو 14 يوماً للأصحاء بدون بطاقة بنكية): تفتح جدولك اليومي الكامل مع <strong>زر «بدّل»</strong> ومسار تمارين آمن لمفاصلك، مع إشراف الأخصائي وقروب التحفيز في باقات المتابعة.</p>
      <div class="cta-parallel-actions">
        <a href="/start" class="btn-cta-orange">ابدأ جدولك مجاناً الآن ←</a>
        <a href="/calculator" class="btn-cta-ghost">🧮 احسب كم سعرة تحتاج في اليوم</a>
      </div>
    </section>

    <!-- أسئلة شائعة مخصّصة للأكلة -->
    <section class="faq-mini-card" aria-labelledby="meal-faq-h">
      <h2 id="meal-faq-h">أسئلة شائعة حول ${esc(meal.name)} في الدايت</h2>
      <div class="faq-mini-q">
        <h3>${esc(faq1Q)}</h3>
        <p>${esc(faq1A)}</p>
      </div>
      <div class="faq-mini-q">
        <h3>${esc(faq2Q)}</h3>
        <p>${esc(faq2A)}</p>
      </div>
    </section>

    <!-- بدائل بنفس السعرات تقريباً (ربط داخلي قوي لمحركات البحث) -->
    <section style="margin-top:28px;" aria-labelledby="rel-h">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
        <h2 id="rel-h" style="margin:0; font-size:1.18rem; font-weight:900;">🔄 بدائل ${esc(cm.label)} قريبة في السعرات</h2>
        <a href="/calories" style="color:var(--primary); font-size:0.86rem; font-weight:800; text-decoration:none;">تصفّح الـ ${allMeals.length} وجبة ←</a>
      </div>
      <div class="meals-cards-grid">
        ${relatedHtml}
      </div>
    </section>

    <section class="related-guides-box" aria-labelledby="rel-guides-h">
      <h2 id="rel-guides-h">📖 أدلة وتصنيفات مرتبطة تساعدك في رحلتك</h2>
      <div class="related-guides-links">
        ${relatedGuidesHtml}
        ${primaryCat ? `<a href="/calories/category/${esc(primaryCat.slug)}" class="related-guide-pill"><span>${primaryCat.icon} تصنيف كامل</span>تصفّح قسم ${esc(primaryCat.shortTitle)} ←</a>` : ""}
      </div>
    </section>

    <p class="legal-line">القيم الغذائية تقديرية للحصة الموضحة، وتختلف باختلاف المكونات وطريقة الطهي. النتائج تختلف من شخص لآخر حسب الالتزام والحالة الصحية.</p>
    ${renderFooterLinksHtml()}
  </main>

  <script>
    (function () {
      "use strict";
      var root = document.getElementById("mealCardRoot");
      if (!root) return;

      var baseKcal = Number(root.getAttribute("data-base-kcal")) || 400;
      var baseP = Number(root.getAttribute("data-base-p")) || 0;
      var baseC = Number(root.getAttribute("data-base-c")) || 0;
      var baseF = Number(root.getAttribute("data-base-f")) || 0;
      var mealRatio = Number(root.getAttribute("data-meal-ratio")) || 0.3;
      var mealCatAr = root.getAttribute("data-meal-cat-ar") || "هذه الوجبة";
      var mealName = root.getAttribute("data-meal-name") || "";
      var CFG = null;

      function $(id) { return document.getElementById(id); }

      function toNum(v) {
        var s = String(v == null ? "" : v).trim()
          .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
          .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
          .replace(/[٫,]/g, ".");
        if (!s) return NaN;
        var n = Number(s);
        return isFinite(n) ? n : NaN;
      }

      /* تقريب أوزان الميزان لأقرب 5 جم للأوزان الكبيرة ولأقرب 1 جم للأوزان الصغيرة */
      function scaleWeightString(str, mult) {
        if (Math.abs(mult - 1) < 0.02) return str;
        return String(str).replace(/(\\d+(?:\\.\\d+)?)(\\s*(?:جم|مل|جرام|كجم))/g, function (_, numStr, unit) {
          var v = Number(numStr) * mult;
          var rounded = v >= 35 ? Math.round(v / 5) * 5 : Math.max(1, Math.round(v));
          return rounded + unit;
        });
      }

      function applyMultiplier(mult, labelText) {
        var newKcal = Math.round((baseKcal * mult) / 5) * 5;
        var newP = Math.round(baseP * mult);
        var newC = Math.round(baseC * mult);
        var newF = Math.round(baseF * mult);

        $("dispKcal").textContent = newKcal;
        $("dispP").textContent = newP + " جم";
        $("dispC").textContent = newC + " جم";
        $("dispF").textContent = newF + " جم";
        $("portionActiveLabel").textContent = labelText;

        var changed = Math.abs(mult - 1) >= 0.03;
        document.querySelectorAll("[data-base-weight]").forEach(function (el) {
          var orig = el.getAttribute("data-base-weight");
          el.textContent = scaleWeightString(orig, mult);
          el.classList.toggle("is-changed", changed);
        });

        var sumLine = $("portionSummaryLine");
        if (sumLine) {
          var basePortion = sumLine.getAttribute("data-base-portion");
          var pct = Math.round(mult * 100);
          sumLine.textContent = changed
            ? ("الحصة المعدّلة (" + pct + "% من القياسية): عدّلنا أوزان الميزان في الجدول أدناه لتطابق " + newKcal + " سعرة")
            : ("الحصة الكاملة: " + basePortion);
        }

        var fb = $("fallbackScaleText");
        if (fb) {
          fb.textContent = scaleWeightString(fb.getAttribute("data-base-scale"), mult);
        }
        return newKcal;
      }

      var multBtns = document.querySelectorAll(".portion-btn[data-mult]");
      multBtns.forEach(function (btn) {
        btn.addEventListener("click", function () {
          multBtns.forEach(function (b) { b.classList.remove("is-active"); });
          $("btnToggleBodyFit").classList.remove("is-active");
          btn.classList.add("is-active");
          var m = Number(btn.getAttribute("data-mult")) || 1;
          var pct = Math.round(m * 100);
          applyMultiplier(m, m === 1 ? "الحصة القياسية (100%)" : ("حصة معدّلة (" + pct + "%)"));
        });
      });

      var drawer = $("bodyFitDrawer");
      var btnToggle = $("btnToggleBodyFit");
      btnToggle.addEventListener("click", function () {
        var open = drawer.classList.toggle("is-open");
        if (open) {
          ensureConfig();
        }
      });

      function ensureConfig() {
        if (CFG) return Promise.resolve(CFG);
        return fetch("/config/nutrition.json", { cache: "no-cache" })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (c) { CFG = c; return c; })
          .catch(function () { return null; });
      }

      function computeDailyKcal(u, cfg) {
        var bmr = 10 * u.weightKg + 6.25 * u.heightCm - 5 * u.age + (u.sex === "male" ? 5 : -161);
        var factors = (cfg && cfg.activityFactors) || { sedentary: 1.2, light: 1.375, moderate: 1.55, high: 1.725 };
        var tdee = bmr * (factors[u.activity] || 1.375);
        var deficit = (cfg && cfg.paceDeficits && cfg.paceDeficits.moderate) || 500;
        var minMap = (cfg && cfg.minCalories) || { female: 1200, male: 1500 };
        var minKcal = minMap[u.sex] || 1200;
        var step = (cfg && cfg.roundKcalTo) || 10;
        var floored = Math.max(tdee - deficit, minKcal);
        var kcal = Math.round(floored / step) * step;
        if (kcal < minKcal) kcal = Math.ceil(minKcal / step) * step;
        return kcal;
      }

      function applyUserFit(u, dailyKcal) {
        var targetMealKcal = Math.round(dailyKcal * mealRatio);
        /* نقيّد معامل الحصة بين 0.5x و 1.85x لتبقى الوجبة واقعية ومنطقية */
        var rawMult = targetMealKcal / baseKcal;
        var mult = Math.max(0.5, Math.min(1.85, rawMult));

        multBtns.forEach(function (b) { b.classList.remove("is-active"); });
        btnToggle.classList.add("is-active");
        var actualScaledKcal = applyMultiplier(mult, "مضبوطة على سعراتك (" + Math.round(mult * 100) + "%)");

        var banner = $("bfResultBanner");
        banner.classList.add("is-visible");
        banner.innerHTML =
          '<div>✅ <strong>ضبطنا مقادير «' + mealName + '» على مقاس جسمك!</strong></div>' +
          '<div style="color:#cbd5e1; margin-top:4px;">احتياجك اليومي التقريبي لنزول الوزن هو <strong style="color:#C5D9CD;">' + dailyKcal.toLocaleString("en-US") + ' سعرة</strong>، وحصتك المناسبة لـ (' + mealCatAr + ') هي نحو <strong style="color:#fdba74;">' + actualScaledKcal + ' سعرة</strong> — حدّثنا أوزان الميزان في الجدول أدناه تلقائياً!</div>' +
          '<button type="button" class="bf-upsell-btn" id="btnFitToIntake">' +
            '<span>🚀 ابدأ جدول يومك كامل مجاناً (أول 3 كجم علينا) على ' + dailyKcal.toLocaleString("en-US") + ' سعرة</span>' +
            '<span>←</span>' +
          '</button>';

        var btnIntake = $("btnFitToIntake");
        if (btnIntake) {
          btnIntake.addEventListener("click", function () {
            try {
              var existing = JSON.parse(sessionStorage.getItem("mtz_intake_guest") || "null");
              var a = (existing && existing.a) ? existing.a : {
                name: "", phone: "",
                country: "SA", sex: "", age: "", heightCm: "", weightKg: "",
                goal: "lose", pace: "moderate", targetKg: "", activity: "",
                health: { diabetes: null, hypertension: null, heart: null, kidneyLiver: null,
                          pregnancy: null, surgery: null, eatingDisorder: null },
                surgeryNote: "",
                medications: { has: null, text: "" },
                allergies: { has: null, text: "" },
                dislikes: "", vegetarian: null,
                consent: { terms: false, health: false },
                guardian: { name: "", relation: "", phone: "", consent: false }
              };
              if (!a.country) a.country = "SA";
              a.sex = u.sex;
              a.age = String(u.age);
              a.heightCm = String(u.heightCm);
              a.weightKg = String(u.weightKg);
              a.goal = "lose";
              a.pace = "moderate";
              a.activity = u.activity;
              sessionStorage.setItem("mtz_intake_guest", JSON.stringify({ a: a, i: 5 }));
            } catch (e) {}
            window.location.href = "/start";
          });
        }
      }

      $("btnCalcMealFit").addEventListener("click", function () {
        $("bfErr").textContent = "";
        ensureConfig().then(function (cfg) {
          var minAge = (cfg && cfg.minAge) || 18;
          var L = (cfg && cfg.limits) || { age: [13, 100], heightCm: [120, 230], weightKg: [30, 300] };
          var age = toNum($("bf_age").value);
          var h = toNum($("bf_h").value);
          var w = toNum($("bf_w").value);
          var sex = $("bf_sex").value;
          var act = $("bf_act").value;

          if (!Number.isInteger(age) || age < minAge || age > L.age[1]) {
            $("bfErr").textContent = "أدخل عمراً صحيحاً للبالغين (" + minAge + "+ سنة).";
            return;
          }
          if (!(h >= L.heightCm[0] && h <= L.heightCm[1]) || !(w >= L.weightKg[0] && w <= L.weightKg[1])) {
            $("bfErr").textContent = "تأكد من إدخال الطول (سم) والوزن (كجم) بشكل صحيح.";
            return;
          }

          var u = { sex: sex, age: age, heightCm: h, weightKg: w, activity: act, goal: "lose", pace: "moderate" };
          var dailyKcal = computeDailyKcal(u, cfg);
          try {
            localStorage.setItem("mtz_user_calc", JSON.stringify(Object.assign({ kcal: dailyKcal }, u)));
          } catch (e) {}
          drawer.classList.remove("is-open");
          if ($("savedCalcQuickBar")) $("savedCalcQuickBar").style.display = "none";
          applyUserFit(u, dailyKcal);
        });
      });

      /* فحص إن كان الزائر قد حسب سعراته سابقاً في الموقع لتسهيل التخصيص بضغطة واحدة */
      try {
        var saved = JSON.parse(localStorage.getItem("mtz_user_calc") || "null");
        if (saved && saved.kcal && saved.weightKg) {
          $("bf_sex").value = saved.sex || "male";
          $("bf_age").value = saved.age || 30;
          $("bf_h").value = saved.heightCm || 170;
          $("bf_w").value = saved.weightKg || 85;
          $("bf_act").value = saved.activity || "light";

          var qBar = $("savedCalcQuickBar");
          var qTxt = $("savedCalcQuickText");
          if (qBar && qTxt) {
            var targetForSlot = Math.round(saved.kcal * mealRatio);
            qTxt.textContent = "👋 احتياجك المحفوظ هو (" + saved.kcal.toLocaleString("en-US") + " سعرة/يوم) — حصتك المناسبة هنا نحو " + targetForSlot + " سعرة:";
            qBar.style.display = "flex";
            $("btnApplySavedCalc").addEventListener("click", function () {
              qBar.style.display = "none";
              applyUserFit(saved, saved.kcal);
            });
          }
        }
      } catch (e) {}
    })();
  </script>
</body>
</html>`;

    fs.writeFileSync(path.join(mealsDir, `${meal.slug}.html`), html, "utf8");
  });
}

/* ============================================================================
   3-ب. توليد فهرس الأدلة (/guides) وصفحات الأدلة الـ 4 (/guides/<slug>)
   ============================================================================ */
function buildGuidesPages() {
  const guidesDir = path.join(DIST, "guides");
  fs.mkdirSync(guidesDir, { recursive: true });

  const guideCss = `
    .guides-index-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: 16px;
    }
    .guide-index-card {
      background: #ffffff;
      border: 1.5px solid var(--border);
      border-radius: 18px;
      padding: 20px;
      text-decoration: none;
      color: inherit;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
    }
    .guide-index-card:hover {
      transform: translateY(-2px);
      border-color: var(--primary);
      box-shadow: 0 10px 24px rgba(13, 59, 38, 0.08);
    }
    .guide-index-card h2 {
      font-size: 1.15rem;
      font-weight: 900;
      margin: 8px 0 8px;
      line-height: 1.4;
      color: var(--text-dark);
    }
    .guide-index-card p {
      font-size: 0.9rem;
      color: var(--text-muted);
      line-height: 1.7;
      margin: 0 0 14px;
    }
    .guide-article-card {
      background: #ffffff;
      border: 1px solid var(--border);
      border-radius: 22px;
      padding: 28px 26px;
      margin-top: 10px;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.04);
    }
    @media (max-width: 640px) {
      .guide-article-card { padding: 20px 16px; }
    }
    .guide-article-card h1 {
      font-size: 1.65rem;
      font-weight: 900;
      line-height: 1.38;
      margin: 8px 0 14px;
      color: var(--text-dark);
    }
    .guide-body h2 {
      font-size: 1.24rem;
      font-weight: 900;
      color: var(--primary-dark);
      margin: 26px 0 10px;
      padding-bottom: 6px;
      border-bottom: 1px solid #f1f5f9;
    }
    .guide-body p, .guide-body li {
      font-size: 0.98rem;
      line-height: 1.85;
      color: #334155;
    }
    .guide-body ul, .guide-body ol {
      padding-inline-start: 20px;
      margin: 10px 0 16px;
    }
    .guide-body li { margin-bottom: 7px; }
    .guide-body a {
      color: var(--primary);
      font-weight: 800;
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .guide-table-wrap {
      overflow-x: auto;
      margin: 14px 0 18px;
      border: 1px solid var(--border);
      border-radius: 14px;
    }
    .guide-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.88rem;
    }
    .guide-table th, .guide-table td {
      text-align: right;
      padding: 11px 10px;
      border-bottom: 1px solid #f1f5f9;
    }
    .guide-table th {
      background: #EEF4F0;
      color: var(--primary-dark);
      font-weight: 900;
      font-size: 0.82rem;
    }
    .guide-table tr:last-child td { border-bottom: none; }
  `;

  /* 1. صفحة فهرس الأدلة /guides */
  const hubCanonical = "https://motawazen.com/guides";
  const hubTitle = "أدلة متوازن العلمية لنزول الوزن والدايت في السعودية — متوازن";
  const hubDesc = "أدلة عملية وعلمية لنزول الوزن بدون حرمان: جدول دايت سعودي من أكل البيت، حل ثبات الوزن، دليل أكل المطاعم والبوفيهات، وتمارين الأوزان العالية الآمنة للركب.";

  const hubJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "متوازن", "item": "https://motawazen.com/" },
          { "@type": "ListItem", "position": 2, "name": "أدلة نزول الوزن", "item": hubCanonical }
        ]
      },
      {
        "@type": "CollectionPage",
        "url": hubCanonical,
        "name": hubTitle,
        "description": hubDesc,
        "inLanguage": "ar-SA"
      }
    ]
  };

  const hubCardsHtml = GUIDES.map((g) => {
    const gMedia = resolveMedia("guides", g.slug);
    const thumbHtml = gMedia
      ? `<div class="meal-seo-card__thumb"><img src="${esc(gMedia.imageSm)}" srcset="${esc(gMedia.imageSm)} ${gMedia.thumbWidth}w, ${esc(gMedia.image)} ${gMedia.width}w" sizes="(max-width: 640px) 100vw, 480px" width="${gMedia.thumbWidth}" height="${gMedia.thumbHeight}" loading="lazy" decoding="async" alt="${esc(gMedia.alt)}"></div>`
      : "";
    return `
    <a href="/guides/${esc(g.slug)}" class="guide-index-card">
      <div>
        ${thumbHtml}
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <span class="cal-pill-badge" style="margin:0;">${esc(g.badge)}</span>
          <span style="font-size:0.78rem; color:var(--text-muted); font-weight:700;">⏱️ ${esc(g.readTime)}</span>
        </div>
        <h2>${esc(g.title)}</h2>
        <p>${esc(g.excerpt)}</p>
      </div>
      <span style="color:var(--primary); font-weight:900; font-size:0.88rem;">اقرأ الدليل الكامل ←</span>
    </a>`;
  }).join("\n");

  const hubHtml = `${renderHeadCommon({ title: hubTitle, desc: hubDesc, canonical: hubCanonical, jsonLd: hubJsonLd, extraCss: guideCss })}
<body class="cal-guide-body">
  ${renderHeaderHtml()}
  <section class="cal-hero">
    <div class="cal-pill-badge">📖 مكتبة متوازن المعرفية · علم مبسّط وواقعي</div>
    <h1>أدلة نزول الوزن والدايت بدون حرمان</h1>
    <p>خلاصة علمية وعملية مكتوبة لواقع حياتنا في السعودية والخليج — من سفرة البيت وفطور الدوام إلى كسر ثبات الوزن وحماية المفاصل.</p>
  </section>
  <main class="cal-wrap">
    <div class="guides-index-grid">
      ${hubCardsHtml}
    </div>
    <section class="cta-parallel-banner">
      <h2>🚀 أول 3 كيلو أو 14 يوم علينا مجاناً.. ابدأ خطتك الجاهزة بدل الحسابات!</h2>
      <p>عبّئ استمارتك الصحية في دقائق لتفعيل باقة الانطلاقة المجانية فوراً (للأصحاء بدون بطاقة بنكية)، أو مراجعة الأخصائي للحالات الخاصة والمتابعة.</p>
      <div class="cta-parallel-actions">
        <a href="/start" class="btn-cta-orange">ابدأ باقة الانطلاقة مجاناً ←</a>
        <a href="/calculator" class="btn-cta-ghost">🧮 احسب سعراتك اليومية مجاناً</a>
      </div>
    </section>
    <p class="legal-line">المحتوى تثقيفي عام ولا يغني عن الاستشارة الطبية المتخصصة. النتائج تختلف من شخص لآخر حسب الالتزام والحالة الصحية.</p>
    ${renderFooterLinksHtml()}
  </main>
</body>
</html>`;

  fs.writeFileSync(path.join(DIST, "guides.html"), hubHtml, "utf8");

  /* 2. صفحات الأدلة المستقلة */
  GUIDES.forEach((g) => {
    const canonical = `https://motawazen.com/guides/${g.slug}`;
    const gMedia = resolveMedia("guides", g.slug);
    const gFullImage = gMedia
      ? `https://motawazen.com${gMedia.image}`
      : "https://motawazen.com/og-image.jpg";
    const gPublished = (gMedia && gMedia.publishedAt) || DEFAULT_PUBLISHED_DATE;
    const gModified = (gMedia && gMedia.updatedAt) || DEFAULT_PUBLISHED_DATE;

    const jsonLd = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "متوازن", "item": "https://motawazen.com/" },
            { "@type": "ListItem", "position": 2, "name": "أدلة نزول الوزن", "item": hubCanonical },
            { "@type": "ListItem", "position": 3, "name": g.title, "item": canonical }
          ]
        },
        {
          "@type": "Article",
          "headline": g.title,
          "description": g.metaDesc,
          "inLanguage": "ar-SA",
          "datePublished": gPublished,
          "dateModified": gModified,
          "mainEntityOfPage": canonical,
          "image": [gFullImage],
          "author": { "@id": "https://motawazen.com/#organization" },
          "publisher": { "@id": "https://motawazen.com/#organization" }
        },
        {
          "@type": "FAQPage",
          "mainEntity": (g.faqs || []).map((f) => ({
            "@type": "Question",
            "name": f.q,
            "acceptedAnswer": { "@type": "Answer", "text": f.a }
          }))
        }
      ]
    };

    const gHeroFigureHtml = gMedia
      ? `<figure class="guide-hero-figure">
          <img src="${esc(gMedia.image)}" srcset="${esc(gMedia.imageSm)} ${gMedia.thumbWidth}w, ${esc(gMedia.image)} ${gMedia.width}w" sizes="(max-width: 760px) 100vw, 960px" width="${gMedia.width}" height="${gMedia.height}" fetchpriority="high" decoding="async" alt="${esc(gMedia.alt)}">
          <figcaption class="hero-figcaption">📸 ${esc(gMedia.alt)}</figcaption>
        </figure>`
      : "";

    const otherGuidesHtml = GUIDES.filter((x) => x.slug !== g.slug).map((x) => `
      <a href="/guides/${esc(x.slug)}" class="guide-index-card">
        <div>
          <span class="cal-pill-badge" style="margin:0;">${esc(x.badge)}</span>
          <h2 style="font-size:1.02rem;">${esc(x.title)}</h2>
        </div>
        <span style="color:var(--primary); font-weight:900; font-size:0.85rem;">اقرأ الدليل ←</span>
      </a>`).join("\n");

    const faqsHtml = (g.faqs || []).map((f) => `
      <div style="border-bottom:1px solid #f1f5f9; padding:11px 0;">
        <h3 style="margin:0 0 5px; font-size:0.96rem; font-weight:800;">${esc(f.q)}</h3>
        <p style="margin:0; font-size:0.89rem; color:var(--text-muted); line-height:1.7;">${esc(f.a)}</p>
      </div>`).join("");

    const waHref = `https://wa.me/?text=${encodeURIComponent(g.title + "\n" + canonical)}`;

    const html = `${renderHeadCommon({ title: g.metaTitle, desc: g.metaDesc, canonical, jsonLd, extraCss: guideCss, ogImage: gFullImage, ogImageAlt: gMedia ? gMedia.alt : g.title })}
<body class="cal-guide-body">
  ${renderHeaderHtml()}
  <main class="cal-wrap">
    <nav class="cal-breadcrumbs" aria-label="مسار الصفحة">
      <a href="/">متوازن</a> <span>←</span>
      <a href="/guides">أدلة نزول الوزن</a> <span>←</span>
      <span>${esc(g.title)}</span>
    </nav>

    <article class="guide-article-card">
      <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px;">
        <span class="cal-pill-badge" style="margin:0;">${esc(g.badge)}</span>
        <span style="font-size:0.82rem; color:var(--text-muted); font-weight:700;">⏱️ ${esc(g.readTime)} · مراجعة فريق متوازن</span>
      </div>
      <h1>${esc(g.title)}</h1>
      ${gHeroFigureHtml}
      <div class="guide-body">
        ${g.bodyHtml}
      </div>
      <div class="inline-cta-strip" aria-label="خطوتك التالية">
        <div class="inline-cta-strip__text">🎯 جاهز تحوّل هذا الدليل لجدول يومي على مقاس جسمك؟ احسب سعراتك أو ابدأ خطتك المجانية الآن.</div>
        <div class="inline-cta-strip__actions">
          <a href="/calculator" class="inline-cta-btn inline-cta-btn--accent">🧮 احسب سعراتك اليومية</a>
          <a href="/start" class="inline-cta-btn inline-cta-btn--primary">📋 ابدأ جدولك الغذائي ←</a>
        </div>
      </div>
      <div style="margin-top:14px; padding-top:14px; border-top:1px solid #f1f5f9; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
        <span style="font-size:0.84rem; color:var(--text-muted); font-weight:700;">أفادك هذا الدليل؟ شاركه مع من يهتم:</span>
        <a href="${waHref}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:6px; background:#f0fdf4; border:1px solid #86efac; color:#15803d; text-decoration:none; padding:8px 14px; border-radius:10px; font-size:0.84rem; font-weight:800;">📲 مشاركة الدليل في واتساب</a>
      </div>
    </article>

    <section class="cta-parallel-banner">
      <h2>🚀 أول 3 كيلو أو 14 يوم علينا مجاناً.. طبّق هذي المبادئ في جدولك اليوم!</h2>
      <p>ابدأ مجاناً في باقة الانطلاقة (للأصحاء بدون بطاقة بنكية) بجدول أكل من بيتك ومطاعمك ومسار تمارين آمن لمفاصلك، مع إشراف الأخصائي وقروب التحفيز اليومي في باقات المتابعة.</p>
      <div class="cta-parallel-actions">
        <a href="/start" class="btn-cta-orange">ابدأ باقة الانطلاقة مجاناً ←</a>
        <a href="/calculator" class="btn-cta-ghost">🧮 احسب احتياجك من السعرات مجاناً</a>
      </div>
    </section>

    <section style="background:#ffffff; border:1px solid var(--border); border-radius:18px; padding:22px; margin-top:22px;">
      <h2 style="margin:0 0 10px; font-size:1.15rem; font-weight:900;">أسئلة شائعة</h2>
      ${faqsHtml}
    </section>

    <section style="margin-top:28px;">
      <h2 style="margin:0 0 14px; font-size:1.15rem; font-weight:900;">📖 أدلة أخرى تهمك في رحلة نزول الوزن</h2>
      <div class="guides-index-grid">
        ${otherGuidesHtml}
      </div>
    </section>

    <p class="legal-line">المعلومات الواردة للتثقيف الغذائي العام للبالغين، ولا تُعد استشارة أو وصفة طبية. النتائج تختلف من شخص لآخر حسب الالتزام والحالة الصحية.</p>
    ${renderFooterLinksHtml()}
  </main>
</body>
</html>`;

    fs.writeFileSync(path.join(guidesDir, `${g.slug}.html`), html, "utf8");
  });
}

/* ============================================================================
   4. توليد dist/sitemap.xml الشامل لجميع صفحات الموقع + الأدلة + الـ 400 وجبة
   ============================================================================ */
function buildSitemap() {
  const urls = [
    { loc: "https://motawazen.com/", lastmod: TODAY, changefreq: "weekly", priority: "1.0" },
    { loc: "https://motawazen.com/specialists", lastmod: TODAY, changefreq: "weekly", priority: "0.95" },
    { loc: "https://motawazen.com/calculator", lastmod: TODAY, changefreq: "weekly", priority: "0.95" },
    { loc: "https://motawazen.com/bmi", lastmod: TODAY, changefreq: "weekly", priority: "0.95" },
    { loc: "https://motawazen.com/calories", lastmod: TODAY, changefreq: "weekly", priority: "0.95" },
    { loc: "https://motawazen.com/guides", lastmod: TODAY, changefreq: "weekly", priority: "0.9" },
    { loc: "https://motawazen.com/stories", lastmod: TODAY, changefreq: "monthly", priority: "0.9" },
    { loc: "https://motawazen.com/start", lastmod: TODAY, changefreq: "monthly", priority: "0.85" }
  ];

  const SPECS_CONFIG_PATH = path.join(ROOT, "config", "specialists.demo.json");
  if (fs.existsSync(SPECS_CONFIG_PATH)) {
    try {
      const specs = JSON.parse(fs.readFileSync(SPECS_CONFIG_PATH, "utf8"));
      (Array.isArray(specs) ? specs : []).forEach((s) => {
        if (s && !s.hidden && s.is_demo !== true && s.slug) {
          urls.push({
            loc: `https://motawazen.com/specialists/${s.slug}`,
            lastmod: TODAY,
            changefreq: "weekly",
            priority: "0.9"
          });
        }
      });
    } catch (e) {}
  }

  GUIDES.forEach((g) => {
    const gMedia = resolveMedia("guides", g.slug);
    urls.push({
      loc: `https://motawazen.com/guides/${g.slug}`,
      lastmod: (gMedia && gMedia.updatedAt) || DEFAULT_PUBLISHED_DATE,
      changefreq: "monthly",
      priority: "0.9",
      image: gMedia
        ? {
            loc: `https://motawazen.com${gMedia.image}`,
            title: g.title,
            caption: gMedia.alt
          }
        : null
    });
  });

  SEO_CATEGORIES.forEach((cat) => {
    urls.push({
      loc: `https://motawazen.com/calories/category/${cat.slug}`,
      lastmod: TODAY,
      changefreq: "weekly",
      priority: "0.85"
    });
  });

  allMeals.forEach((meal) => {
    const mMedia = resolveMedia("meals", meal.slug);
    urls.push({
      loc: `https://motawazen.com/calories/${meal.slug}`,
      lastmod: (mMedia && mMedia.updatedAt) || DEFAULT_PUBLISHED_DATE,
      changefreq: "monthly",
      priority: "0.75",
      image: mMedia
        ? {
            loc: `https://motawazen.com${mMedia.image}`,
            title: meal.name,
            caption: mMedia.alt
          }
        : null
    });
  });

  urls.push(
    { loc: "https://motawazen.com/terms", lastmod: "2026-11-26", changefreq: "yearly", priority: "0.4" },
    { loc: "https://motawazen.com/privacy", lastmod: "2026-11-26", changefreq: "yearly", priority: "0.4" }
  );

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n` +
    urls
      .map((u) => {
        const imgXml = u.image
          ? `    <image:image>\n` +
            `      <image:loc>${esc(u.image.loc)}</image:loc>\n` +
            `      <image:title>${esc(u.image.title)}</image:title>\n` +
            `      <image:caption>${esc(u.image.caption)}</image:caption>\n` +
            `    </image:image>\n`
          : "";
        return (
          `  <url>\n` +
          `    <loc>${esc(u.loc)}</loc>\n` +
          `    <lastmod>${u.lastmod}</lastmod>\n` +
          `    <changefreq>${u.changefreq}</changefreq>\n` +
          `    <priority>${u.priority}</priority>\n` +
          imgXml +
          `  </url>`
        );
      })
      .join("\n") +
    `\n</urlset>\n`;

  fs.writeFileSync(path.join(DIST, "sitemap.xml"), xml, "utf8");
  return urls.length;
}

function buildStaticSpecialistPages() {
  const SPECS_CONFIG_PATH = path.join(ROOT, "config", "specialists.demo.json");
  if (!fs.existsSync(SPECS_CONFIG_PATH)) return 0;
  const specs = JSON.parse(fs.readFileSync(SPECS_CONFIG_PATH, "utf8"));
  const outDir = path.join(DIST, "specialists");
  fs.mkdirSync(outDir, { recursive: true });
  let count = 0;

  (Array.isArray(specs) ? specs : []).forEach((s) => {
    if (!s || s.hidden || !s.slug) return;
    const isDemo = s.is_demo === true;
    const canonical = `https://motawazen.com/specialists/${encodeURIComponent(s.slug)}`;
    const robots = isDemo ? "noindex, nofollow" : "index, follow";
    const startUrl = `/start?specialist=${encodeURIComponent(s.id)}`;
    const tagsHtml = (Array.isArray(s.specialties) ? s.specialties : [])
      .map((t) => `<span style="background:#f1f5f9;color:#1e293b;font-size:0.82rem;font-weight:700;padding:4px 12px;border-radius:999px;">${esc(t)}</span>`)
      .join(" ");

    const personJsonLd = !isDemo ? `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Person",
      name: s.name,
      jobTitle: s.title || "أخصائي تغذية",
      description: s.bio || "",
      image: s.avatarUrl ? `https://motawazen.com${s.avatarUrl}` : "https://motawazen.com/og-image.jpg",
      url: canonical,
      worksFor: { "@type": "Organization", name: "متوازن", url: "https://motawazen.com" }
    })}</script>` : "";

    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="${robots}">
<title>${esc(s.name)} — ${esc(s.title || "أخصائي تغذية")} | متوازن</title>
<meta name="description" content="${esc(s.name)} — ${esc(s.title || "أخصائي تغذية")} في منصة متوازن: ${esc(s.bio || "")}">
<link rel="canonical" href="${canonical}">
<link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800;900&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/style.css?v=20270102a">
${personJsonLd}
</head>
<body class="app">
<header class="app-header">
  <div class="app-header__inner">
    <a href="/" class="logo">
        <span class="logo__text">مُتَوازِن</span>
      </a>
    <nav class="app-header__actions"><a href="/specialists" style="font-weight:700;text-decoration:none;color:var(--primary-dark);">كل الأخصائيين</a></nav>
  </div>
</header>
<main style="max-width:660px;margin:0 auto;padding:24px 16px 64px;">
  <a href="/specialists" style="display:inline-block;color:var(--primary-dark);font-weight:800;font-size:0.88rem;text-decoration:none;margin-bottom:14px;">→ تصفّح جميع الأخصائيين</a>
  <article class="card" style="border-radius:24px;padding:24px 20px;${isDemo ? "border:1.5px dashed #f59e0b;background:#fffdf7;" : ""}">
    <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:16px;">
      <div style="width:96px;height:96px;border-radius:22px;overflow:hidden;border:2.5px solid #C5D9CD;background:#EEF4F0;flex-shrink:0;">
        ${s.avatarUrl ? `<img src="${esc(s.avatarUrl)}" alt="${esc(s.name)}" style="width:100%;height:100%;object-fit:cover;">` : ""}
      </div>
      <div style="flex:1;min-width:200px;">
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
          ${isDemo ? `<span style="background:#fef3c7;border:1px solid #fcd34d;color:#92400e;font-size:0.76rem;font-weight:800;padding:3px 10px;border-radius:999px;">نموذج عرض توضيحي</span>` : ""}
          <span style="background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;font-size:0.76rem;font-weight:800;padding:3px 10px;border-radius:999px;">متاح لاستقبال حالات جديدة</span>
        </div>
        <h1 style="font-size:1.45rem;font-weight:900;margin:0 0 4px;">${esc(s.name)}</h1>
        <p class="muted" style="margin:0 0 6px;font-weight:700;">${esc(s.title || "أخصائي تغذية")}${Number(s.yearsExp) > 0 ? ` · خبرة ${Number(s.yearsExp)} سنوات` : ""}</p>
      </div>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:7px;margin:14px 0;">${tagsHtml}</div>
    <p style="line-height:1.75;color:#334155;font-size:0.94rem;">${esc(s.bio || "")}</p>
    ${s.welcomeMessage ? `<div style="background:#EEF4F0;border:1.5px solid #C5D9CD;border-radius:18px;padding:16px 18px;margin:16px 0;line-height:1.75;font-weight:600;">${esc(s.welcomeMessage)}</div>` : ""}
    <a href="${esc(startUrl)}" class="btn" style="display:block;width:100%;box-sizing:border-box;text-align:center;border-radius:14px;font-size:1.02rem;padding:14px 18px;text-decoration:none;margin-top:10px;">${s.gender === "female" ? "ابدأ جدولك معها ←" : "ابدأ جدولك معه ←"}</a>
  </article>
  <p class="disclaimer">النتائج تختلف من شخص لآخر حسب الالتزام والحالة الصحية.</p>
</main>
</body>
</html>`;
    fs.writeFileSync(path.join(outDir, `${s.slug}.html`), html, "utf8");
    count++;
  });
  return count;
}

buildHubPage();
buildCategoryPages();
buildIndividualMealPages();
buildGuidesPages();
const specPagesCount = buildStaticSpecialistPages();
const totalUrls = buildSitemap();

console.log(
  `✅ [SEO] تم توليد صفحات الأرشفة بنجاح: دليل السعرات (${allMeals.length} وجبة + ${SEO_CATEGORIES.length} تصنيفات) + الأدلة (${GUIDES.length + 1} صفحات) — الإجمالي ${totalUrls} رابط في dist/sitemap.xml.`
);
