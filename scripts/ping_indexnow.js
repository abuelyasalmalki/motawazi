#!/usr/bin/env node
"use strict";

/* ============================================================================
   متوازن · التبليغ الفوري للأرشفة عبر بروتوكول IndexNow
   ============================================================================
   يرسل جميع روابط dist/sitemap.xml في طلب واحد إلى api.indexnow.org
   ليتم إشعار Bing (المحرّك المغذّي لبحث ChatGPT) وYandex وSeznam وNaver فوراً.
   الاستخدام بعد نشر الموقع على motawazen.com:
     node scripts/ping_indexnow.js
   ============================================================================ */

const fs = require("fs");
const path = require("path");
const https = require("https");

const HOST = "motawazen.com";
const KEY = "e7a4c9f12b8d46309a51c7e3b208f4d6";
const KEY_LOCATION = `https://${HOST}/${KEY}.txt`;
const SITEMAP_PATH = path.resolve(__dirname, "..", "dist", "sitemap.xml");

if (!fs.existsSync(SITEMAP_PATH)) {
  console.error("خطأ: dist/sitemap.xml غير موجود. شغّل build_site.sh أولاً.");
  process.exit(1);
}

const xml = fs.readFileSync(SITEMAP_PATH, "utf8");
const urlList = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].trim());

if (!urlList.length) {
  console.error("خطأ: لم يُعثر على روابط في sitemap.xml.");
  process.exit(1);
}

const payload = JSON.stringify({
  host: HOST,
  key: KEY,
  keyLocation: KEY_LOCATION,
  urlList: urlList
});

const req = https.request(
  {
    hostname: "api.indexnow.org",
    path: "/indexnow",
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(payload)
    }
  },
  (res) => {
    let body = "";
    res.on("data", (chunk) => { body += chunk; });
    res.on("end", () => {
      if (res.statusCode === 200 || res.statusCode === 202) {
        console.log(`✅ [IndexNow] تم إرسال ${urlList.length} رابط بنجاح للأرشفة الفورية (HTTP ${res.statusCode}).`);
      } else {
        console.error(`⚠️ [IndexNow] استجابة غير متوقعة (HTTP ${res.statusCode}): ${body}`);
        process.exitCode = 1;
      }
    });
  }
);

req.on("error", (err) => {
  console.error("❌ [IndexNow] فشل الاتصال:", err.message);
  process.exitCode = 1;
});

req.write(payload);
req.end();
