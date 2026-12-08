#!/usr/bin/env node
"use strict";

/* ============================================================================
   متوازي · مولّد الأرشفة البرمجية (Programmatic SEO Generator)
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

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const MEALS_PATH = path.join(ROOT, "meals.json");
const TODAY = new Date().toISOString().slice(0, 10);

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
    metaTitle: "جدول سعرات الأكلات الشعبية السعودية للدايت (كبسة، معصوب، عريكة، جريش، فول) — متوازي",
    metaDesc: "دليل السعرات الحرارية والماكروز للأكلات الشعبية والتراثية السعودية من كل المناطق بحصص موزونة بالميزان والمقاييس المنزلية لنزول الوزن بدون حرمان.",
    intro: "لا تحتاج تحرم نفسك من أكلات ديرتك عشان ينزل وزنك. هذا الدليل يوضّح السعرات الحرارية والبروتين والحصة الموزونة لأشهر الأكلات الشعبية والتراثية السعودية من نجد والحجاز والجنوب والشرقية والشمال.",
    filter: (m) => isSaudiTraditional(m)
  },
  {
    slug: "restaurants-cafes",
    title: "سعرات أكلات المطاعم والبوفيهات والكافيهات في السعودية",
    shortTitle: "المطاعم والكافيهات والبوفيه",
    icon: "🍽️",
    metaTitle: "سعرات أكلات المطاعم والبوفيهات والكافيهات للدايت في السعودية — متوازي",
    metaDesc: "تعرف على السعرات الحرارية ونصائح الطلب الذكي من المطاعم، الشواية، البخاري، البوفيهات، الكافيهات، والبقالة أثناء الدايت ونزول الوزن.",
    intro: "طلعة المطعم أو فطور الدوام أو قهوة العصر ما تخرب دايتك إذا عرفت تطلب بذكاء. استعرض خيارات المطاعم والكافيهات والبوفيهات المحسوبة بالسعرات والبروتين مع نصائح الطلب الذكي.",
    filter: (m) => isDiningOut(m)
  },
  {
    slug: "high-protein",
    title: "وجبات دايت عالية البروتين للشبع وحماية العضل",
    shortTitle: "وجبات عالية البروتين",
    icon: "🥩",
    metaTitle: "وجبات دايت عالية البروتين محسوبة السعرات والماكروز — متوازي",
    metaDesc: "قائمة وجبات فطور وغداء وعشاء عالية البروتين من أكل البيت والمطاعم لزيادة الشبع وحماية الكتلة العضلية أثناء نزول الوزن.",
    intro: "البروتين الكافي هو سر الشبع الطويل وحماية عضلاتك أثناء حرق الدهون. اخترنا لك هنا أعلى الوجبات غنىً بالبروتين بمقادير واضحة وسهلة التطبيق.",
    filter: (m) => (m.tags || []).includes("عالي_البروتين") || (m.macros && m.macros.protein >= 28)
  },
  {
    slug: "breakfast",
    title: "سعرات وجبات الفطور الصحي والشعبي للدايت",
    shortTitle: "وجبات الفطور",
    icon: "🍳",
    metaTitle: "سعرات فطور الدايت السعودي والشعبي والسريع (90 وجبة محسوبة) — متوازي",
    metaDesc: "جدول سعرات وجبات الفطور لنزول الوزن: شكشوكة، فول، تميس، بيض، شوفان، ساندويشات الدوام، وفطور البوفيه بحصص موزونة.",
    intro: "فطور مشبع وموزون يضبط شهيتك طول اليوم. تصفّح خيارات الفطور الشعبي والمنزلي وفطور الدوام السريع بالسعرات والماكروز الدقيقة.",
    filter: (m) => m.category === "breakfast"
  },
  {
    slug: "lunch",
    title: "سعرات وجبات الغداء للدايت (كبسات، مشاوي، إيدامات، وبحري)",
    shortTitle: "وجبات الغداء",
    icon: "🍗",
    metaTitle: "سعرات وجبات الغداء للدايت: كبسة، رز بخاري، مشاوي، وأكل البيت — متوازي",
    metaDesc: "كم سعرة في غداء الدايت؟ دليل شامل لـ 120 وجبة غداء مشبعة من الكبسات، الإيدامات، المشاوي، والأسماك بحصص الميزان والكوب.",
    intro: "وجبة الغداء هي عمود اليوم في البيت السعودي. اكتشف كيف تاكل الكبسة والمضغوط والإيدامات والمشاوي بحصص ذكية تحافظ على عجز السعرات.",
    filter: (m) => m.category === "lunch"
  },
  {
    slug: "dinner-snacks",
    title: "سعرات العشاء الخفيف والسناكات وحلى القهوة السعودية",
    shortTitle: "العشاء والسناكات والقهوة",
    icon: "☕",
    metaTitle: "سعرات العشاء الخفيف للدايت وسناكات القهوة السعودية والكافيهات — متوازي",
    metaDesc: "خيارات عشاء خفيف ومشبع للنوم المريح + سناكات وحلى القهوة السعودية والبقالة والكافيهات بسعرات محسوبة لنزول الوزن.",
    intro: "عشاء خفيف يريح معدتك قبل النوم، وسناكات موزونة مع فنجان القهوة السعودية تمنع نوبات الجوع والحرمان آخر الليل.",
    filter: (m) => m.category === "dinner" || m.category === "snack"
  }
];

/* الأنماط المشتركة لصفحات دليل السعرات */
const SHARED_STYLES = `
  :root {
    --primary: #0f766e;
    --primary-dark: #115e59;
    --primary-soft: #f0fdfa;
    --primary-border: #99f6e4;
    --accent: #f97316;
    --accent-soft: #fff7ed;
    --accent-border: #fed7aa;
    --text-dark: #0f172a;
    --text-muted: #64748b;
    --border: #e2e8f0;
  }
  body.cal-guide-body {
    background: #f8fafc;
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
      radial-gradient(circle at 85% 15%, rgba(15, 118, 110, 0.08) 0%, transparent 45%),
      radial-gradient(circle at 12% 85%, rgba(249, 115, 22, 0.08) 0%, transparent 45%),
      linear-gradient(180deg, #f0fdfa 0%, #f8fafc 100%);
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
    box-shadow: 0 8px 20px rgba(15, 118, 110, 0.07);
  }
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
    color: #c2410c;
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
    background: #f8fafc;
    padding: 3px 8px;
    border-radius: 6px;
  }
  .cta-parallel-banner {
    background: linear-gradient(135deg, #0f172a 0%, #134e4a 100%);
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
  .btn-cta-orange:hover { background: #ea580c; }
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
      <a href="/" class="logo" aria-label="متوازي — الرئيسية">
        <span class="logo__symbol" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 32 32" fill="none">
            <path d="M7 23C7 15.268 13.268 9 21 9" stroke="#0F766E" stroke-width="3.5" stroke-linecap="round"/>
            <path d="M11 27C11 19.268 17.268 13 25 13" stroke="#F97316" stroke-width="3.5" stroke-linecap="round"/>
            <circle cx="21" cy="9" r="2.5" fill="#0F766E"/>
            <circle cx="25" cy="13" r="2.5" fill="#F97316"/>
          </svg>
        </span>
        <span class="logo__text">متوازي</span>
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
    <a href="/" style="color:#0f766e; font-weight:800; text-decoration:none;">الرئيسية</a> ·
    <a href="/calories" style="color:#0f766e; font-weight:800; text-decoration:none;">دليل سعرات الأكلات (400 وجبة)</a> ·
    <a href="/calculator" style="color:#0f766e; font-weight:800; text-decoration:none;">حاسبة السعرات</a> ·
    <a href="/bmi" style="color:#0f766e; font-weight:800; text-decoration:none;">حاسبة الوزن المثالي (BMI)</a> ·
    <a href="/stories" style="color:#0f766e; font-weight:800; text-decoration:none;">قصص النجاح</a> ·
    <a href="/start" style="color:#0f766e; font-weight:800; text-decoration:none;">ابدأ الاستمارة الصحية</a> ·
    <a href="/terms" style="color:#64748b; text-decoration:none;">الشروط</a> ·
    <a href="/privacy" style="color:#64748b; text-decoration:none;">الخصوصية</a>
  </div>`;
}

function renderMealCardHtml(m) {
  const cm = CAT_META[m.category] || CAT_META.lunch;
  return `
  <a href="/calories/${esc(m.slug)}" class="meal-seo-card" data-cat="${esc(m.category)}" data-saudi="${isSaudiTraditional(m) ? "1" : "0"}" data-dining="${isDiningOut(m) ? "1" : "0"}" data-hp="${m.macros.protein >= 28 ? "1" : "0"}">
    <div>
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

function renderHeadCommon({ title, desc, canonical, jsonLd, extraCss }) {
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
  <meta name="theme-color" content="#0f766e">
  <link rel="canonical" href="${esc(canonical)}">
  <link rel="manifest" href="/manifest.json">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any">
  <meta property="og:type" content="article">
  <meta property="og:locale" content="ar_SA">
  <meta property="og:site_name" content="متوازي">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:image" content="https://motawazi.com/og-image.jpg">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(desc)}">
  <meta name="twitter:image" content="https://motawazi.com/og-image.jpg">
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800;900&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/style.css?v=20261126d">
  <style>${SHARED_STYLES}${extraCss || ""}</style>
</head>`;
}

/* ============================================================================
   1. توليد الصفحة الأم: /calories (dist/calories.html)
   ============================================================================ */
function buildHubPage() {
  const canonical = "https://motawazi.com/calories";
  const title = "دليل السعرات الحرارية للأكلات السعودية والمطاعم (400 وجبة للدايت) — متوازي";
  const desc = "ابحث في جدول السعرات الحرارية لـ 400 أكلة سعودية وشعبية ومطاعم وكافيهات مع وزن الميزان والحصة المنزلية والبروتين والكارب والدهون لنزول الوزن بدون حرمان.";

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "متوازي", "item": "https://motawazi.com/" },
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
        "isPartOf": { "@id": "https://motawazi.com/#website" }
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
      box-shadow: 0 4px 16px rgba(15, 118, 110, 0.08);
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
    <div class="cal-pill-badge">🍱 موسوعة متوازي الغذائية · 400 وجبة محسوبة بالميزان والحصة المنزلية</div>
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
      <h2 id="hub-cta-h">تبغى هذي الأكلات مرتبة في جدول يومي مفصّل على سعراتك؟</h2>
      <p>بدل ما تجمع وتحسب كل وجبة بنفسك، في <strong>متوازي</strong> يبني لك النظام خطتك من أكلات بيتك ومطاعمك مع مسار تمارين آمن للمفاصل، ويراجعها أخصائي تغذية مرخص ومدرب لياقة معتمد.</p>
      <div class="cta-parallel-actions">
        <a href="/start" class="btn-cta-orange">ابدأ استمارتك الصحية الآن ←</a>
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
    const canonical = `https://motawazi.com/calories/category/${cat.slug}`;

    const jsonLd = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "متوازي", "item": "https://motawazi.com/" },
            { "@type": "ListItem", "position": 2, "name": "دليل السعرات الحرارية", "item": "https://motawazi.com/calories" },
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
            "url": `https://motawazi.com/calories/${m.slug}`,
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
      <a href="/calories" class="cat-chip-link">📚 كل الوجبات (400)</a>
      ${navChips}
    </nav>
  </section>

  <main class="cal-wrap">
    <nav class="cal-breadcrumbs" aria-label="مسار الصفحة">
      <a href="/">متوازي</a> <span>←</span>
      <a href="/calories">دليل السعرات</a> <span>←</span>
      <span>${esc(cat.shortTitle)}</span>
    </nav>

    <div class="meals-cards-grid">
      ${items.map(renderMealCardHtml).join("\n")}
    </div>

    <section class="cta-parallel-banner">
      <h2>خلّ هذي الأكلات جزء من خطة نزول وزنك اليومية 🎯</h2>
      <p>في متوازي ما نعطيك قائمة أرقام وبس — نفصّل لك جدول أكل يومي من خياراتك المفضلة مع بدائل فورية ومسار تمارين يحمي مفاصلك بمراجعة المختصين.</p>
      <div class="cta-parallel-actions">
        <a href="/start" class="btn-cta-orange">ابدأ استمارتك الصحية ←</a>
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
      box-shadow: 0 10px 28px rgba(15, 118, 110, 0.06);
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
    .meal-detail-desc {
      margin: 0;
      font-size: 0.96rem;
      color: var(--text-muted);
      line-height: 1.65;
      max-width: 620px;
    }
    .kcal-big-badge {
      background: linear-gradient(135deg, #fff7ed 0%, #ffedd5 100%);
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
      color: #c2410c;
      line-height: 1.05;
    }
    .kcal-big-badge__lbl {
      font-size: 0.8rem;
      font-weight: 800;
      color: #9a3412;
    }
    .detail-macros-row {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-bottom: 20px;
    }
    .detail-macro-pill {
      background: #f8fafc;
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
      background: #f8fafc;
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
  `;

  allMeals.forEach((meal) => {
    const cm = CAT_META[meal.category] || CAT_META.lunch;
    const dining = isDiningOut(meal);
    const canonical = `https://motawazi.com/calories/${meal.slug}`;

    const title = `سعرات ${meal.name} (${meal.baseCalories} سعرة) والماكروز للدايت — متوازي`;
    const desc = `كم سعرة حرارية في ${meal.name}؟ تحتوي الحصة الموزونة (${meal.portion}) على ${meal.baseCalories} سعرة، ${meal.macros.protein} جم بروتين، ${meal.macros.carbs} جم كارب، و${meal.macros.fat} جم دهون.`;

    const stepsTitle = dining
      ? "💡 نصائح الطلب الذكي وتناولها بدون تخريب الدايت"
      : `👨‍🍳 خطوات التحضير الصحي الموزون (${meal.prepTimeMinutes || 10} دقيقة)`;

    const pct1500 = Math.round((meal.baseCalories / 1500) * 100);
    const pct1800 = Math.round((meal.baseCalories / 1800) * 100);

    const faq1Q = `كم سعرة حرارية في ${meal.name}؟`;
    const faq1A = `تحتوي الحصة الموزونة من ${meal.name} (${meal.portion}) على ${meal.baseCalories} سعرة حرارية تقريباً، وتتوزع قيمتها الغذائية على ${meal.macros.protein} جرام بروتين، و${meal.macros.carbs} جرام كربوهيدرات، و${meal.macros.fat} جرام دهون.`;

    const faq2Q = `هل يصلح تناول ${meal.name} أثناء الدايت ونزول الوزن؟`;
    const faq2A = `نعم، يمكن إدراج ${meal.name} ضمن نظام غذائي لنزول الوزن عند الالتزام بالحصة المحسوبة (${meal.scaleWeightText || meal.portion}) بحيث تكون ضمن احتياجك اليومي من السعرات الحرارية. تعادل هذه الوجبة نحو ${pct1800}% من نظام بـ 1800 سعرة أو ${pct1500}% من نظام بـ 1500 سعرة.`;

    const jsonLd = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "متوازي", "item": "https://motawazi.com/" },
            { "@type": "ListItem", "position": 2, "name": "دليل السعرات الحرارية", "item": "https://motawazi.com/calories" },
            { "@type": "ListItem", "position": 3, "name": meal.name, "item": canonical }
          ]
        },
        {
          "@type": "MenuItem",
          "@id": canonical + "#item",
          "name": meal.name,
          "description": meal.description || desc,
          "nutrition": {
            "@type": "NutritionInformation",
            "servingSize": meal.portion,
            "calories": `${meal.baseCalories} calories`,
            "proteinContent": `${meal.macros.protein} g`,
            "carbohydrateContent": `${meal.macros.carbs} g`,
            "fatContent": `${meal.macros.fat} g`
          }
        },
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

    const weightsRowsHtml = (meal.scaleWeights || []).map((w) => `
      <tr>
        <td><strong>${esc(w.item)}</strong></td>
        <td>${esc(w.weight)}</td>
        <td>${esc(w.household)}</td>
      </tr>`).join("");

    const stepsHtml = (meal.preparationSteps || []).map((s) =>
      `<li>${esc(s)}</li>`
    ).join("");

    const tagsHtml = (meal.tags || []).map((t) =>
      `<span class="tag-chip"># ${esc(formatTag(t))}</span>`
    ).join("");

    const related = pickRelatedMeals(meal);
    const relatedHtml = related.map(renderMealCardHtml).join("\n");

    const waText =
      `🍽️ سعرات ${meal.name} في دليل متوازي:\n` +
      `🔥 السعرات: ${meal.baseCalories} سعرة (${meal.portion})\n` +
      `🥩 بروتين: ${meal.macros.protein} جم | 🌾 كارب: ${meal.macros.carbs} جم | 🥑 دهون: ${meal.macros.fat} جم\n\n` +
      `التفاصيل والمقادير هنا:\n${canonical}`;
    const waHref = `https://wa.me/?text=${encodeURIComponent(waText)}`;

    const html = `${renderHeadCommon({ title, desc, canonical, jsonLd, extraCss: detailCss })}
<body class="cal-guide-body">
  ${renderHeaderHtml()}

  <main class="cal-wrap">
    <nav class="cal-breadcrumbs" aria-label="مسار الصفحة">
      <a href="/">متوازي</a> <span>←</span>
      <a href="/calories">دليل السعرات</a> <span>←</span>
      <span>${esc(meal.name)}</span>
    </nav>

    <article class="meal-detail-card">
      <div class="meal-detail-top">
        <div>
          <span class="cal-pill-badge" style="margin-bottom:4px;">${cm.icon} ${esc(cm.fullAr)} · حصة موزونة للدايت</span>
          <h1 class="meal-detail-title">سعرات ${esc(meal.name)}</h1>
          <p class="meal-detail-desc">${esc(meal.description)}</p>
        </div>
        <div class="kcal-big-badge" aria-label="إجمالي السعرات الحرارية">
          <span class="kcal-big-badge__num">${meal.baseCalories}</span>
          <span class="kcal-big-badge__lbl">سعرة حرارية</span>
        </div>
      </div>

      <div class="detail-macros-row" aria-label="توزيع الماكروز">
        <div class="detail-macro-pill">
          <span>🥩 البروتين</span>
          <strong>${meal.macros.protein} جم</strong>
        </div>
        <div class="detail-macro-pill">
          <span>🌾 الكربوهيدرات</span>
          <strong>${meal.macros.carbs} جم</strong>
        </div>
        <div class="detail-macro-pill">
          <span>🥑 الدهون</span>
          <strong>${meal.macros.fat} جم</strong>
        </div>
      </div>

      <div class="detail-two-cols">
        <section class="detail-subbox" aria-labelledby="portion-h">
          <h2 id="portion-h">⚖️ الحصة الموزونة (بالميزان والمقياس المنزلي)</h2>
          <p style="margin:0 0 10px; font-size:0.88rem; color:#0f766e; font-weight:800;">الحصة الكاملة: ${esc(meal.portion)}</p>
          ${weightsRowsHtml ? `
          <table class="weights-table">
            <thead>
              <tr><th>المكوّن</th><th>وزن الميزان</th><th>المقياس المنزلي</th></tr>
            </thead>
            <tbody>${weightsRowsHtml}</tbody>
          </table>` : `<p style="font-size:0.88rem;">${esc(meal.scaleWeightText || meal.portion)}</p>`}
        </section>

        <section class="detail-subbox" aria-labelledby="steps-h">
          <h2 id="steps-h">${stepsTitle}</h2>
          <ol class="steps-list">
            ${stepsHtml}
          </ol>
        </section>
      </div>

      <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:12px; padding-top:12px; border-top:1px solid #f1f5f9;">
        <div class="tags-wrap" style="margin-top:0;">${tagsHtml}</div>
        <a href="${waHref}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:6px; background:#f0fdf4; border:1px solid #86efac; color:#15803d; text-decoration:none; padding:8px 14px; border-radius:10px; font-size:0.84rem; font-weight:800;">📲 شارك البطاقة في واتساب</a>
      </div>
    </article>

    <!-- جسر التحويل الذكي لمتوازي -->
    <section class="cta-parallel-banner" aria-labelledby="meal-cta-h">
      <h2 id="meal-cta-h">تحب تاكل «${esc(meal.name)}» وينزل وزنك بدون حرمان؟</h2>
      <p>في <strong>متوازي</strong> يدخل أكل بيتك ومطاعمك المفضل ضمن جدول يومي موزون على سعراتك بالضبط مع <strong>زر «بدّل»</strong> ومسار تمارين آمن لمفاصلك، بمراجعة أخصائي تغذية مرخص ومدرب لياقة معتمد.</p>
      <div class="cta-parallel-actions">
        <a href="/start" class="btn-cta-orange">فصّل جدولك الشخصي الآن ←</a>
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
        <a href="/calories" style="color:var(--primary); font-size:0.86rem; font-weight:800; text-decoration:none;">تصفّح الـ 400 وجبة ←</a>
      </div>
      <div class="meals-cards-grid">
        ${relatedHtml}
      </div>
    </section>

    <p class="legal-line">القيم الغذائية تقديرية للحصة الموضحة، وتختلف باختلاف المكونات وطريقة الطهي. النتائج تختلف من شخص لآخر حسب الالتزام والحالة الصحية.</p>
    ${renderFooterLinksHtml()}
  </main>
</body>
</html>`;

    fs.writeFileSync(path.join(mealsDir, `${meal.slug}.html`), html, "utf8");
  });
}

/* ============================================================================
   4. توليد dist/sitemap.xml الشامل لجميع صفحات الموقع + الـ 400 وجبة + التصنيفات
   ============================================================================ */
function buildSitemap() {
  const urls = [
    { loc: "https://motawazi.com/", lastmod: TODAY, changefreq: "weekly", priority: "1.0" },
    { loc: "https://motawazi.com/calculator", lastmod: TODAY, changefreq: "weekly", priority: "0.95" },
    { loc: "https://motawazi.com/bmi", lastmod: TODAY, changefreq: "weekly", priority: "0.95" },
    { loc: "https://motawazi.com/calories", lastmod: TODAY, changefreq: "weekly", priority: "0.95" },
    { loc: "https://motawazi.com/stories", lastmod: TODAY, changefreq: "monthly", priority: "0.9" },
    { loc: "https://motawazi.com/start", lastmod: TODAY, changefreq: "monthly", priority: "0.85" }
  ];

  SEO_CATEGORIES.forEach((cat) => {
    urls.push({
      loc: `https://motawazi.com/calories/category/${cat.slug}`,
      lastmod: TODAY,
      changefreq: "weekly",
      priority: "0.85"
    });
  });

  allMeals.forEach((meal) => {
    urls.push({
      loc: `https://motawazi.com/calories/${meal.slug}`,
      lastmod: TODAY,
      changefreq: "monthly",
      priority: "0.75"
    });
  });

  urls.push(
    { loc: "https://motawazi.com/terms", lastmod: "2026-11-26", changefreq: "yearly", priority: "0.4" },
    { loc: "https://motawazi.com/privacy", lastmod: "2026-11-26", changefreq: "yearly", priority: "0.4" }
  );

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls
      .map(
        (u) =>
          `  <url>\n` +
          `    <loc>${u.loc}</loc>\n` +
          `    <lastmod>${u.lastmod}</lastmod>\n` +
          `    <changefreq>${u.changefreq}</changefreq>\n` +
          `    <priority>${u.priority}</priority>\n` +
          `  </url>`
      )
      .join("\n") +
    `\n</urlset>\n`;

  fs.writeFileSync(path.join(DIST, "sitemap.xml"), xml, "utf8");
  return urls.length;
}

buildHubPage();
buildCategoryPages();
buildIndividualMealPages();
const totalUrls = buildSitemap();

console.log(
  `✅ [SEO] تم توليد دليل السعرات بنجاح: 1 صفحة أم + ${SEO_CATEGORIES.length} تصنيفات + ${allMeals.length} صفحة وجبة (${totalUrls} رابط في dist/sitemap.xml).`
);
