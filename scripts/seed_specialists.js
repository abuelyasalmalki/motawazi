"use strict";

/* ============================================================
   متوازي · بذور العيّنتين التجريبيتين في Firestore
   ============================================================
   الاستخدام (بعد ضبط GOOGLE_APPLICATION_CREDENTIALS أو firebase login):
     node scripts/seed_specialists.js              ← إنشاء/تحديث العيّنتين
     node scripts/seed_specialists.js --hide-demo  ← إخفاء كل is_demo بضغطة واحدة عند الإطلاق
     node scripts/seed_specialists.js --show-demo  ← إعادة إظهار العيّنات للعرض
   ============================================================ */

const admin = require("firebase-admin");
const { DEMO_SPECIALISTS } = require("../functions/specialists");

async function main() {
  const args = process.argv.slice(2);
  const hideDemo = args.includes("--hide-demo");
  const showDemo = args.includes("--show-demo");

  if (!admin.apps.length) {
    admin.initializeApp({ projectId: process.env.GCLOUD_PROJECT || "motawazi-prod" });
  }
  const db = admin.firestore();
  const col = db.collection("specialists");

  if (hideDemo || showDemo) {
    const snap = await col.where("is_demo", "==", true).get();
    if (snap.empty) {
      console.log("لا توجد عيّنات is_demo في Firestore.");
      return;
    }
    const batch = db.batch();
    snap.forEach((doc) => {
      batch.set(doc.ref, {
        hidden: hideDemo,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
    });
    await batch.commit();
    console.log(hideDemo
      ? `✅ تم إخفاء ${snap.size} عيّنة تجريبية بنجاح.`
      : `✅ تم إظهار ${snap.size} عيّنة تجريبية بنجاح.`);
    return;
  }

  for (const s of DEMO_SPECIALISTS) {
    const ref = col.doc(s.id);
    const prev = await ref.get();
    await ref.set(Object.assign({}, s, {
      createdAt: prev.exists && prev.data().createdAt
        ? prev.data().createdAt
        : admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    }), { merge: true });
    console.log(`✅ تمت إضافة/تحديث العيّنة: ${s.id} (${s.name})`);
  }
}

main().catch((err) => {
  console.error("❌ فشل السكربت:", err);
  process.exit(1);
});
