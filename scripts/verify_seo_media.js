#!/usr/bin/env node
"use strict";

/* ============================================================================
   مُتَوازِن · فاحص جودة الأرشفة والصور وبناء dist/ (QA Verification Script)
   ============================================================================
   يتحقق آلياً من:
   1. تطابق ملفي بنك الوجبات meals.json و functions/meals.sa.json
   2. سلامة ملفات WebP المسجلة في config/media_manifest.json وأحجامها ونصوص alt
   3. صلاحية JSON-LD ونوع Schema (Recipe / MenuItem / Article) في صفحات الدفعة التجريبية
   4. صلاحية dist/sitemap.xml وامتداد الصور xmlns:image
   5. عدم تسرّب أي ملفات حساسة (.env, scripts/, functions/, node_modules/) إلى dist/
   ============================================================================ */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const MEALS_ROOT_PATH = path.join(ROOT, "meals.json");
const MEALS_FN_PATH = path.join(ROOT, "functions", "meals.sa.json");
const MANIFEST_PATH = path.join(ROOT, "config", "media_manifest.json");
const PILOT_PATH = path.join(__dirname, "pilot_targets.json");

const MAX_MAIN_BYTES = 220 * 1024;
const MAX_THUMB_BYTES = 80 * 1024;
const FORBIDDEN_ALT_PATTERNS = [/يعالج/, /يشفي/, /مضمون/, /ضمان النتيجة/, /يضمن/, /علاج نهائي/];

const errors = [];
const warnings = [];
let checksPassed = 0;

function pass(msg) {
  checksPassed++;
  console.log("  ✅ " + msg);
}

function fail(msg) {
  errors.push(msg);
  console.error("  ❌ " + msg);
}

function warn(msg) {
  warnings.push(msg);
  console.warn("  ⚠️ " + msg);
}

function toSlug(id) {
  return String(id)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function isDiningOut(meal) {
  const tags = meal.tags || [];
  return tags.some((t) =>
    ["خارج_البيت", "مطاعم", "كافيهات", "بوفيه", "بقالة", "وجبات_سريعة", "مولات"].includes(t)
  );
}

function flattenMeals(mealsData) {
  const all = [];
  const slugSet = new Set();
  ["breakfast", "lunch", "dinner", "snack"].forEach((catKey) => {
    ((mealsData.meals && mealsData.meals[catKey]) || []).forEach((m) => {
      let slug = toSlug(m.id);
      if (slugSet.has(slug)) slug = slug + "-" + catKey;
      slugSet.add(slug);
      all.push(Object.assign({}, m, { category: catKey, slug }));
    });
  });
  return all;
}

function extractJsonLd(html, label) {
  const matches = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
  if (!matches.length) {
    fail(`${label}: لا يوجد وسم JSON-LD`);
    return [];
  }
  const parsed = [];
  for (const m of matches) {
    try {
      parsed.push(JSON.parse(m[1]));
    } catch (e) {
      fail(`${label}: خطأ في تحليل JSON-LD (${e.message})`);
    }
  }
  return parsed;
}

function flattenGraphNodes(blocks) {
  const nodes = [];
  for (const b of blocks) {
    if (b && Array.isArray(b["@graph"])) {
      nodes.push(...b["@graph"]);
    } else if (b) {
      nodes.push(b);
    }
  }
  return nodes;
}

console.log("🔎 بدء فحص جودة الأرشفة والصور لـ motawazen.com ...\n");

// 1. تطابق ملفي بنك الوجبات
console.log("1) فحص تطابق meals.json و functions/meals.sa.json");
const mealsRootData = JSON.parse(fs.readFileSync(MEALS_ROOT_PATH, "utf8"));
const mealsFnData = JSON.parse(fs.readFileSync(MEALS_FN_PATH, "utf8"));
const allMeals = flattenMeals(mealsRootData);
const allFnMeals = flattenMeals(mealsFnData);

if (allMeals.length !== allFnMeals.length) {
  fail(`اختلاف عدد الوجبات: meals.json (${allMeals.length}) مقابل functions/meals.sa.json (${allFnMeals.length})`);
} else {
  let idMismatch = 0;
  for (let i = 0; i < allMeals.length; i++) {
    if (allMeals[i].id !== allFnMeals[i].id) idMismatch++;
  }
  if (idMismatch > 0) {
    fail(`اختلاف ترتيب أو معرّفات ${idMismatch} وجبة بين الملفين.`);
  } else {
    pass(`الملفان متطابقان تماماً (${allMeals.length} وجبة).`);
  }
}

// 2. فحص config/media_manifest.json والملفات الفعلية
console.log("\n2) فحص سجل الوسائط config/media_manifest.json وصور WebP");
const manifest = fs.existsSync(MANIFEST_PATH)
  ? JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"))
  : { meals: {}, guides: {} };

const mealEntries = Object.entries(manifest.meals || {});
const guideEntries = Object.entries(manifest.guides || {});

function checkManifestEntry(kind, slug, entry) {
  const relMain = String(entry.image || "").replace(/^\//, "");
  const relThumb = String(entry.imageSm || "").replace(/^\//, "");
  const srcMain = path.join(ROOT, relMain);
  const srcThumb = path.join(ROOT, relThumb);
  const distMain = path.join(DIST, relMain);
  const distThumb = path.join(DIST, relThumb);

  for (const [label, fp, limit] of [
    ["الجذر الرئيسية", srcMain, MAX_MAIN_BYTES],
    ["الجذر المصغّرة", srcThumb, MAX_THUMB_BYTES],
    ["dist الرئيسية", distMain, MAX_MAIN_BYTES],
    ["dist المصغّرة", distThumb, MAX_THUMB_BYTES]
  ]) {
    if (!fs.existsSync(fp)) {
      fail(`${kind}/${slug} (${label}): الملف غير موجود -> ${fp}`);
    } else {
      const sz = fs.statSync(fp).size;
      if (sz === 0) fail(`${kind}/${slug} (${label}): الملف فارغ`);
      else if (sz > limit) fail(`${kind}/${slug} (${label}): الحجم ${(sz / 1024).toFixed(1)} KB يتجاوز الحد ${(limit / 1024).toFixed(0)} KB`);
    }
  }

  const alt = String(entry.alt || "").trim();
  if (!alt || alt.length < 10) {
    fail(`${kind}/${slug}: النص البديل (alt) فارغ أو قصير جداً`);
  } else if (FORBIDDEN_ALT_PATTERNS.some((re) => re.test(alt))) {
    fail(`${kind}/${slug}: النص البديل (alt) يحتوي على ادعاء طبي محظور`);
  }
}

if (mealEntries.length + guideEntries.length === 0) {
  pass("سجل الوسائط صالح ومهيأ (0 صور مولّدة حتى الآن — بانتظار إضافة GEMINI_API_KEY).");
} else {
  mealEntries.forEach(([slug, e]) => checkManifestEntry("meals", slug, e));
  guideEntries.forEach(([slug, e]) => checkManifestEntry("guides", slug, e));
  pass(`تم فحص ${mealEntries.length} صورة وجبة و ${guideEntries.length} صورة دليل.`);
}

// 3. فحص صفحات الدفعة التجريبية + كل صفحة لها صورة في manifest
console.log("\n3) فحص صفحات HTML وبيانات Schema (Recipe / MenuItem / Article)");
if (!fs.existsSync(DIST)) {
  fail("مجلد dist/ غير موجود. شغّل build_site.sh أولاً.");
} else {
  const pilot = fs.existsSync(PILOT_PATH)
    ? JSON.parse(fs.readFileSync(PILOT_PATH, "utf8"))
    : { meals: [], guides: [] };
  const mealsById = new Map(allMeals.map((m) => [m.id, m]));

  const mealSlugsToCheck = new Set([
    ...(pilot.meals || []).map((pm) => {
      const m = mealsById.get(pm.id);
      return m ? m.slug : null;
    }).filter(Boolean),
    ...mealEntries.map(([slug]) => slug)
  ]);

  const mealsBySlug = new Map(allMeals.map((m) => [m.slug, m]));
  for (const slug of mealSlugsToCheck) {
    const meal = mealsBySlug.get(slug);
    const htmlPath = path.join(DIST, "calories", `${slug}.html`);
    if (!fs.existsSync(htmlPath)) {
      fail(`صفحة الوجبة غير موجودة في dist: calories/${slug}.html`);
      continue;
    }
    const html = fs.readFileSync(htmlPath, "utf8");
    const blocks = extractJsonLd(html, `calories/${slug}`);
    const nodes = flattenGraphNodes(blocks);
    const hasBreadcrumb = nodes.some((n) => n["@type"] === "BreadcrumbList");
    const hasFaq = nodes.some((n) => n["@type"] === "FAQPage");

    if (!hasBreadcrumb) fail(`calories/${slug}: ينقصه BreadcrumbList`);
    if (!hasFaq) fail(`calories/${slug}: ينقصه FAQPage`);

    if (meal && !isDiningOut(meal)) {
      const recipe = nodes.find((n) => n["@type"] === "Recipe");
      if (!recipe) {
        fail(`calories/${slug}: وجبة منزلية وينقصها Schema من نوع Recipe`);
      } else {
        if (!recipe.nutrition) fail(`calories/${slug}: Recipe ينقصه nutrition`);
        if (!Array.isArray(recipe.recipeIngredient) || !recipe.recipeIngredient.length) {
          fail(`calories/${slug}: Recipe ينقصه recipeIngredient`);
        }
        if (!Array.isArray(recipe.recipeInstructions) || !recipe.recipeInstructions.length) {
          fail(`calories/${slug}: Recipe ينقصه recipeInstructions`);
        }
        if (!recipe.image) fail(`calories/${slug}: Recipe ينقصه image`);
      }
    } else if (meal) {
      const menuItem = nodes.find((n) => n["@type"] === "MenuItem");
      if (!menuItem) fail(`calories/${slug}: وجبة مطعم وينقصها Schema من نوع MenuItem`);
      else if (!menuItem.image) fail(`calories/${slug}: MenuItem ينقصه image`);
    }

    const mEntry = (manifest.meals || {})[slug];
    if (mEntry) {
      if (!html.includes(mEntry.image)) fail(`calories/${slug}: HTML لا يربط الصورة ${mEntry.image}`);
      if (!html.includes(`alt="`)) fail(`calories/${slug}: ينقصه وسم alt للصورة`);
      if (!html.includes(`https://motawazen.com${mEntry.image}`)) {
        fail(`calories/${slug}: og:image لا يشير إلى صورة الوجبة المخصصة`);
      }
    }
    pass(`calories/${slug}.html — Schema سليم${mEntry ? " + صورة WebP مرتبطة" : ""}`);
  }

  const guideSlugsToCheck = new Set([
    ...(pilot.guides || []).map((g) => g.slug),
    ...guideEntries.map(([slug]) => slug)
  ]);

  for (const slug of guideSlugsToCheck) {
    const htmlPath = path.join(DIST, "guides", `${slug}.html`);
    if (!fs.existsSync(htmlPath)) {
      fail(`صفحة الدليل غير موجودة في dist: guides/${slug}.html`);
      continue;
    }
    const html = fs.readFileSync(htmlPath, "utf8");
    const blocks = extractJsonLd(html, `guides/${slug}`);
    const nodes = flattenGraphNodes(blocks);
    const article = nodes.find((n) => n["@type"] === "Article");
    if (!article) fail(`guides/${slug}: ينقصه Schema من نوع Article`);
    else if (!article.image) fail(`guides/${slug}: Article ينقصه image`);

    const gEntry = (manifest.guides || {})[slug];
    if (gEntry) {
      if (!html.includes(gEntry.image)) fail(`guides/${slug}: HTML لا يربط الصورة ${gEntry.image}`);
      if (!html.includes(`https://motawazen.com${gEntry.image}`)) {
        fail(`guides/${slug}: og:image لا يشير إلى صورة الدليل المخصصة`);
      }
    }
    pass(`guides/${slug}.html — Schema سليم${gEntry ? " + صورة WebP مرتبطة" : ""}`);
  }
}

// 4. فحص dist/sitemap.xml
console.log("\n4) فحص dist/sitemap.xml وامتداد الصور xmlns:image");
const sitemapPath = path.join(DIST, "sitemap.xml");
if (!fs.existsSync(sitemapPath)) {
  fail("dist/sitemap.xml غير موجود.");
} else {
  const xml = fs.readFileSync(sitemapPath, "utf8");
  if (!xml.includes('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"')) {
    fail("dist/sitemap.xml لا يتضمن تعريف xmlns:image");
  }
  const locs = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].trim());
  const imgLocs = [...xml.matchAll(/<image:loc>(.*?)<\/image:loc>/g)].map((m) => m[1].trim());

  if (locs.length < allMeals.length) {
    fail(`عدد الروابط في sitemap (${locs.length}) أقل من عدد الوجبات (${allMeals.length})`);
  }
  for (const imgUrl of imgLocs) {
    const rel = imgUrl.replace(/^https:\/\/motawazen\.com\//, "");
    const fp = path.join(DIST, rel);
    if (!fs.existsSync(fp)) {
      fail(`صورة مذكورة في sitemap غير موجودة في dist/: ${rel}`);
    }
  }
  const expectedImgs = mealEntries.length + guideEntries.length;
  if (imgLocs.length !== expectedImgs) {
    warn(`عدد صور sitemap (${imgLocs.length}) يختلف عن عدد سجلات manifest (${expectedImgs}).`);
  }
  pass(`sitemap.xml سليم: ${locs.length} رابط صفحة + ${imgLocs.length} رابط صورة.`);
}

// 5. حارس الأمان: عدم تسرّب ملفات حساسة إلى dist/
console.log("\n5) فحص عدم تسرّب الملفات الحساسة إلى dist/");
const forbiddenList = [".env", ".env.local", ".env.example", "scripts", "functions", "tests", "node_modules"];
let leaks = 0;
for (const item of forbiddenList) {
  if (fs.existsSync(path.join(DIST, item))) {
    fail(`تسرّب أمني: تم العثور على dist/${item}`);
    leaks++;
  }
}
if (leaks === 0) {
  pass("مجلد dist/ نظيف من أي أسرار أو سكربتات أو ملفات خادم.");
}

console.log(`\n════════════════════════════════════════`);
console.log(`الفحوصات الناجحة: ${checksPassed} | التحذيرات: ${warnings.length} | الأخطاء: ${errors.length}`);
if (errors.length > 0) {
  process.exit(1);
}
console.log("🎉 جميع فحوصات الجودة والأرشفة والأمان نجحت!");
