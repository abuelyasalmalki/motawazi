/* ============================================================
   متوازي · الاستمارة الصحية على خطوات (المتصفح)
   ============================================================
   يستطيع الزائر تعبئة الاستمارة كاملة بدون تسجيل دخول مسبق، وفي الخطوة
   الأخيرة ينشئ حسابه (بريد وكلمة مرور جديدة) أو يدخل مباشرة عبر Google
   لحفظ طلبه وإرساله للأخصائي — مع خيار تسجيل الدخول لمن لديه حساب سابق،
   واكتشاف أي استمارة سابقة تلقائياً لإتاحة استعراضها وتعديلها.

   المتصفح يجمع الإجابات ويرسلها لدالّة submitIntake — هي وحدها تتحقّق
   وتحسب السعرات وتفرز وتحفظ. التحقّق هنا للراحة فقط.

   الحدود (العمر، الطول، الوزن…) تُقرأ من /config/nutrition.json — نفس
   ملف الإعداد الذي يقرؤه الخادم (ينسخه build_site.sh). لا أرقام هنا.
   ============================================================ */
(function () {
  "use strict";

  var REGION = "europe-west1";   // نفس REGION في functions/config.js
  var GUEST_KEY = "mtz_intake_guest";
  var $ = function (id) { return document.getElementById(id); };

  var CFG = null;                // nutrition.json
  var COUNTRIES = [];            // countries.json
  var UID = null;                // معرّف المستخدم المسجّل أو null للزائر
  var A = blank();               // الإجابات
  var idx = 0;                   // الخطوة الحالية
  var sending = false;
  var inlineAuthBusy = false;    // يمنع تداخل onAuthStateChanged أثناء الدخول المباشر
  var hasExistingProfile = false;
  var existingProfileDoc = null;
  var editingFromReview = false;
  var historyDepth = 0;

  /* حالة خطوة الحساب الأخيرة للزائر */
  var authStepMode = "signup";   // "signup" | "signin"
  var authCreds = { email: "", pw: "" };

  var AUTH_ERRORS = {
    "auth/invalid-email": "البريد الإلكتروني غير صحيح.",
    "auth/missing-password": "اكتب كلمة المرور.",
    "auth/weak-password": "كلمة المرور قصيرة — اكتب ٦ أحرف أو أرقام على الأقل.",
    "auth/email-already-in-use": "هذا البريد مسجّل مسبقاً — حوّلناك لتسجيل الدخول، أدخل كلمة مرورك للمتابعة.",
    "auth/invalid-credential": "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
    "auth/wrong-password": "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
    "auth/user-not-found": "لا يوجد حساب بهذا البريد — يمكنك إنشاء حساب جديد.",
    "auth/too-many-requests": "محاولات كثيرة — انتظر قليلاً ثم جرّب مرة ثانية.",
    "auth/popup-closed-by-user": "أُغلقت نافذة Google قبل اكتمال الدخول — اضغط الزر للمحاولة مجدداً.",
    "auth/popup-blocked": "المتصفح منع نافذة Google — اسمح بالنوافذ المنبثقة أو أكمل بالبريد الإلكتروني.",
    "auth/unauthorized-domain": "هذا النطاق غير مضاف في إعدادات الدخول بـ Firebase.",
    "auth/operation-not-allowed": "طريقة الدخول هذه غير مفعّلة حالياً.",
    "auth/network-request-failed": "تعذّر الاتصال — تأكد من الإنترنت وحاول مجدداً."
  };
  function authErrText(e) {
    return AUTH_ERRORS[e && e.code] || "تعذّر إتمام الدخول حالياً، حاول مرة ثانية.";
  }

  var GOOGLE_SVG =
    '<svg width="19" height="19" viewBox="0 0 48 48" aria-hidden="true">' +
    '<path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/>' +
    '<path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>' +
    '<path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/>' +
    '<path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/>' +
    '</svg>';

  var EYE_OPEN_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_CLOSED_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

  function blank() {
    return {
      name: "", phone: "",
      country: "", sex: "", age: "", heightCm: "", weightKg: "",
      goal: "", pace: "", targetKg: "", activity: "",
      health: { diabetes: null, hypertension: null, heart: null, kidneyLiver: null,
                pregnancy: null, surgery: null, eatingDisorder: null },
      surgeryNote: "",
      medications: { has: null, text: "" },
      allergies: { has: null, text: "" },
      dislikes: "", vegetarian: null,
      consent: { terms: false, health: false },
      guardian: { name: "", relation: "", phone: "", consent: false }
    };
  }

  function cleanPhoneStr(v) {
    return String(v == null ? "" : v)
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .replace(/[\s\-()]/g, "")
      .trim();
  }

  function hasMeaningfulAnswers(ans) {
    if (!ans) return false;
    return Boolean(ans.country || ans.sex || ans.weightKg || ans.heightCm || ans.goal || ans.activity);
  }

  /* ===== أدوات ===== */
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "html") e.innerHTML = attrs[k];   // نصوصٌ ثابتة من هذا الملف فقط
      else if (k.indexOf("on") === 0) e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }

  /* الأرقام العربية والفارسية ⇒ لاتينية، والفاصلة العشرية العربية ⇒ نقطة */
  function toNum(v) {
    var s = String(v == null ? "" : v).trim()
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .replace(/[٫,]/g, ".");
    if (!s) return NaN;
    var n = Number(s);
    return isFinite(n) ? n : NaN;
  }
  function inRange(n, r) { return n >= r[0] && n <= r[1]; }

  function eligibility(age) {
    if (!Number.isInteger(age)) return "invalid";
    if (age >= CFG.minAge) return "adult";
    if (CFG.guardian.enabled && age >= CFG.guardian.minAge) return "minor";
    return "too_young";
  }

  function storeKey() { return UID ? ("mtz_intake_" + UID) : GUEST_KEY; }
  function save() {
    try { sessionStorage.setItem(storeKey(), JSON.stringify({ a: A, i: idx })); } catch (e) {}
  }
  function readDraft(key) {
    try {
      var s = JSON.parse(sessionStorage.getItem(key) || "null");
      if (s && s.a) return s;
    } catch (e) {}
    return null;
  }
  function restore() {
    var s = readDraft(storeKey()) || (UID ? readDraft(GUEST_KEY) : null);
    if (s && s.a) {
      A = merge(blank(), s.a);
      return typeof s.i === "number" ? s.i : 0;
    }
    return 0;
  }
  function clearStoredDrafts() {
    try {
      sessionStorage.removeItem(GUEST_KEY);
      if (UID) sessionStorage.removeItem("mtz_intake_" + UID);
    } catch (e) {}
  }
  function merge(base, src) {
    Object.keys(base).forEach(function (k) {
      if (!(k in src)) return;
      if (base[k] && typeof base[k] === "object" && src[k] && typeof src[k] === "object") merge(base[k], src[k]);
      else base[k] = src[k];
    });
    return base;
  }

  function updateHeaderAuthUI() {
    var signInBtn = $("headerSignInBtn");
    var accLink = $("headerAccountLink");
    if (signInBtn) signInBtn.classList.toggle("hidden", !!UID);
    if (accLink) accLink.classList.toggle("hidden", !UID);
  }

  /* ===== مكوّنات ===== */
  function choices(opts, value, onPick, two) {
    var box = el("div", { class: "choices" + (two ? " two" : "") });
    opts.forEach(function (o) {
      var b = el("button", {
        type: "button", class: "choice", "aria-pressed": String(value === o.value),
        onclick: function () {
          Array.prototype.forEach.call(box.children, function (c) { c.setAttribute("aria-pressed", "false"); });
          b.setAttribute("aria-pressed", "true");
          onPick(o.value);
        }
      }, [el("strong", { text: o.label }), o.hint ? el("small", { text: o.hint }) : null]);
      box.appendChild(b);
    });
    return box;
  }

  function yesNo(question, value, onPick, extra) {
    var wrap = el("div", { class: "yn" });
    wrap.appendChild(el("p", { text: question }));
    var extraBox = extra ? el("div", { class: "extra" + (value === true ? "" : " hidden") }, [extra]) : null;
    wrap.appendChild(choices([{ value: true, label: "نعم" }, { value: false, label: "لا" }], value, function (v) {
      onPick(v);
      if (extraBox) extraBox.classList.toggle("hidden", v !== true);
    }, true));
    if (extraBox) wrap.appendChild(extraBox);
    return wrap;
  }

  function field(label, input) {
    return el("div", {}, [el("label", { for: input.id, text: label }), input]);
  }
  function numInput(id, value, onInput, unit) {
    var i = el("input", { id: id, type: "text", inputmode: "decimal", autocomplete: "off",
      value: value === "" || value == null ? "" : String(value), dir: "ltr",
      placeholder: unit || "", oninput: function () { onInput(i.value); } });
    return i;
  }
  function textArea(id, value, onInput, ph) {
    var t = el("textarea", { id: id, maxlength: String(CFG.limits.textMax), placeholder: ph || "",
      oninput: function () { onInput(t.value); } });
    t.value = value || "";
    return t;
  }

  /* ============================================================
     الخطوات — كل خطوة: title، hint، render(box)، check() ⇒ خطأ أو null،
     وwhen() اختيارية لإخفائها.
     ============================================================ */
  var STEPS = [
    {
      id: "intro",
      title: "قبل ما نبدأ",
      render: function (box) {
        box.appendChild(el("p", { text: "بنسألك عن جسمك ونشاطك وصحتك وأكلك، عشان نحسب احتياجك اليومي التقريبي ويبني الأخصائي جدولك على أساسه." }));
        box.appendChild(el("p", { class: "muted small", text: "إجاباتك الصحية سرية، ويطّلع عليها فريق متوازي المختص (أخصائي التغذية ومدرب اللياقة) فقط. تقدر تعبّي الاستمارة كاملة الآن وتحفظ طلبك في آخر خطوة." }));
        if (!UID) {
          box.appendChild(el("div", { class: "intro-returning-box" }, [
            el("span", { text: "سجّلت استمارة سابقاً أو عندك حساب؟" }),
            el("button", {
              type: "button",
              class: "link-btn",
              style: "font-weight:800;",
              text: "سجّل دخولك لاستعراضها أو تعديلها",
              onclick: function () { openQuickLogin(); }
            })
          ]));
        }
      },
      check: function () { return null; },
      next: "ابدأ"
    },
    {
      id: "country",
      title: "وش دولتك؟",
      hint: "نعرض لك أكلات بلدك الشعبية في جدولك.",
      render: function (box) {
        var s = el("select", { id: "f_country", onchange: function () { A.country = s.value; } });
        s.appendChild(el("option", { value: "", text: "اختر الدولة" }));
        COUNTRIES.forEach(function (c) { s.appendChild(el("option", { value: c.code, text: c.name })); });
        s.value = A.country;
        box.appendChild(s);
      },
      check: function () { return A.country ? null : "اختر دولتك."; }
    },
    {
      id: "sexAge",
      title: "الجنس والعمر",
      render: function (box) {
        box.appendChild(choices([{ value: "male", label: "ذكر" }, { value: "female", label: "أنثى" }],
          A.sex, function (v) { A.sex = v; }, true));
        box.appendChild(field("العمر بالسنوات", numInput("f_age", A.age, function (v) { A.age = v; }, "مثال: 30")));
      },
      check: function () {
        if (!A.sex) return "اختر الجنس.";
        var n = toNum(A.age);
        if (!Number.isInteger(n) || !inRange(n, [1, CFG.limits.age[1]])) return "اكتب عمرك بالسنوات.";
        return null;
      },
      after: function () {
        if (eligibility(toNum(A.age)) === "too_young") { showTooYoung(); return false; }
        return true;
      }
    },
    {
      /* شاشة ولي الأمر — مخفيّة ما دام guardian.enabled = false في الإعداد.
         لإرجاعها: فعّلها في functions/nutrition.config.json فقط. */
      id: "guardian",
      title: "موافقة ولي الأمر",
      hint: function () { return "لأن عمرك أقل من " + CFG.minAge + " سنة، نحتاج موافقة ولي أمرك، والأخصائي بيتواصل معه."; },
      when: function () { return eligibility(toNum(A.age)) === "minor"; },
      render: function (box) {
        var g = A.guardian;
        box.appendChild(field("اسم ولي الأمر", el("input", { id: "f_gname", type: "text", maxlength: "80", value: g.name,
          oninput: function (e) { g.name = e.target.value; } })));
        box.appendChild(field("صلته بك", el("input", { id: "f_grel", type: "text", maxlength: "40", value: g.relation,
          placeholder: "مثال: الأب", oninput: function (e) { g.relation = e.target.value; } })));
        box.appendChild(field("جوال ولي الأمر", el("input", { id: "f_gphone", type: "tel", maxlength: "25", dir: "ltr",
          value: g.phone, oninput: function (e) { g.phone = e.target.value; } })));
        var cb = el("input", { type: "checkbox", id: "f_gconsent", onchange: function () { g.consent = cb.checked; } });
        cb.checked = g.consent;
        box.appendChild(el("label", { class: "check", for: "f_gconsent" }, [cb,
          el("span", { text: "ولي أمري اطّلع على الخدمة ووافق على اشتراكي ومعالجة بياناتي الصحية." })]));
      },
      check: function () {
        var g = A.guardian;
        if (!g.name.trim() || !g.relation.trim()) return "اكتب اسم ولي الأمر وصلته بك.";
        if (!/^[0-9+\s-]{7,25}$/.test(g.phone.trim())) return "اكتب جوال ولي الأمر.";
        if (!g.consent) return "موافقة ولي الأمر مطلوبة.";
        return null;
      }
    },
    {
      id: "body",
      title: "الطول والوزن الحالي",
      render: function (box) {
        box.appendChild(field("الطول (سم)", numInput("f_h", A.heightCm, function (v) { A.heightCm = v; }, "مثال: 165")));
        box.appendChild(field("الوزن الحالي (كجم)", numInput("f_w", A.weightKg, function (v) { A.weightKg = v; }, "مثال: 80")));
      },
      check: function () {
        if (!inRange(toNum(A.heightCm), CFG.limits.heightCm)) return "اكتب طولك بالسنتيمتر (بين " + CFG.limits.heightCm[0] + " و" + CFG.limits.heightCm[1] + ").";
        if (!inRange(toNum(A.weightKg), CFG.limits.weightKg)) return "اكتب وزنك بالكيلو (بين " + CFG.limits.weightKg[0] + " و" + CFG.limits.weightKg[1] + ").";
        return null;
      }
    },
    {
      id: "goal",
      title: "وش هدفك؟",
      render: function (box) {
        var paceBox = el("div", { class: A.goal === "lose" ? "" : "hidden" });
        box.appendChild(choices([
          { value: "lose", label: "نزول الوزن" },
          { value: "maintain", label: "المحافظة على وزني", hint: "مع جدول أكل ورياضة منتظم" }
        ], A.goal, function (v) { A.goal = v; paceBox.classList.toggle("hidden", v !== "lose"); }));
        var d = CFG.paceDeficits;
        paceBox.appendChild(el("p", { class: "step-hint", style: "margin-top:18px", text: "السرعة اللي تناسبك:" }));
        paceBox.appendChild(choices([
          { value: "slow", label: "هادئ", hint: "نقص تقريبي " + d.slow + " سعرة في اليوم — أسهل في الالتزام" },
          { value: "moderate", label: "متوسط", hint: "نقص تقريبي " + d.moderate + " سعرة في اليوم" },
          { value: "faster", label: "أسرع", hint: "نقص تقريبي " + d.faster + " سعرة في اليوم — يحتاج التزام أعلى" }
        ], A.pace, function (v) { A.pace = v; }));
        paceBox.appendChild(el("p", { class: "muted small", text: "السعرات ما تنزل تحت حد أدنى آمن مهما كانت السرعة، والأخصائي يراجعها." }));
        box.appendChild(paceBox);
      },
      check: function () {
        if (!A.goal) return "اختر هدفك.";
        if (A.goal === "lose" && !A.pace) return "اختر السرعة اللي تناسبك.";
        return null;
      }
    },
    {
      id: "target",
      title: "وزنك المستهدف",
      hint: "تقدر تعدّله لاحقاً مع الأخصائي.",
      when: function () { return A.goal === "lose"; },
      render: function (box) {
        box.appendChild(field("الوزن المستهدف (كجم)", numInput("f_t", A.targetKg, function (v) { A.targetKg = v; }, "مثال: 70")));
      },
      check: function () {
        var t = toNum(A.targetKg);
        if (!inRange(t, CFG.limits.weightKg)) return "اكتب الوزن المستهدف بالكيلو.";
        if (!(t < toNum(A.weightKg))) return "الوزن المستهدف لازم يكون أقل من وزنك الحالي (" + toNum(A.weightKg) + " كجم).";
        return null;
      }
    },
    {
      id: "activity",
      title: "مستوى نشاطك اليومي",
      render: function (box) {
        box.appendChild(choices([
          { value: "sedentary", label: "خامل", hint: "أغلب يومك جالس، وما تمارس رياضة" },
          { value: "light", label: "خفيف", hint: "مشي أو رياضة خفيفة ١–٣ أيام في الأسبوع" },
          { value: "moderate", label: "متوسط", hint: "رياضة متوسطة ٣–٥ أيام في الأسبوع" },
          { value: "high", label: "عالي", hint: "رياضة قوية ٦–٧ أيام في الأسبوع، أو عمل بدني" }
        ], A.activity, function (v) { A.activity = v; }));
      },
      check: function () { return A.activity ? null : "اختر مستوى نشاطك."; }
    },
    {
      id: "health1",
      title: "أسئلة صحية",
      hint: "إجاباتك تساعد الأخصائي يبني لك جدول مناسب.",
      render: function (box) {
        var h = A.health;
        [["diabetes", "عندك سكري؟"], ["hypertension", "عندك ضغط؟"],
         ["heart", "عندك أي مرض في القلب؟"], ["kidneyLiver", "عندك أي مرض في الكلى أو الكبد؟"]]
          .forEach(function (q) { box.appendChild(yesNo(q[1], h[q[0]], function (v) { h[q[0]] = v; })); });
      },
      check: function () {
        var h = A.health;
        return [h.diabetes, h.hypertension, h.heart, h.kidneyLiver].some(function (v) { return v === null; })
          ? "جاوب على كل الأسئلة." : null;
      }
    },
    {
      id: "health2",
      title: "أسئلة صحية",
      render: function (box) {
        var h = A.health;
        if (A.sex === "female") {
          box.appendChild(yesNo("أنتِ حامل أو مرضعة حالياً؟", h.pregnancy, function (v) { h.pregnancy = v; }));
        }
        box.appendChild(yesNo("سويت قبل عملية في المعدة أو للسمنة؟ (مثل التكميم أو التحويل أو البالون)", h.surgery,
          function (v) { h.surgery = v; },
          field("وش العملية ومتى تقريباً؟ (اختياري)", textArea("f_surg", A.surgeryNote, function (v) { A.surgeryNote = v; }))));
      },
      check: function () {
        var h = A.health;
        if (A.sex === "female" && h.pregnancy === null) return "جاوبي على سؤال الحمل والرضاعة.";
        if (h.surgery === null) return "جاوب على سؤال العمليات.";
        return null;
      }
    },
    {
      id: "eating",
      title: "علاقتك بالأكل",
      hint: "سؤال مهم، وإجابتك سرية ويطّلع عليها الأخصائي فقط.",
      render: function (box) {
        box.appendChild(yesNo(
          "عانيت حالياً أو سابقاً من اضطراب في الأكل؟ مثل نوبات أكل كثير بدون تحكّم (الشره)، أو تقييد شديد للأكل (فقدان الشهية العصبي)، أو الاستفراغ بعد الأكل.",
          A.health.eatingDisorder, function (v) { A.health.eatingDisorder = v; }));
      },
      check: function () { return A.health.eatingDisorder === null ? "جاوب على السؤال." : null; }
    },
    {
      id: "meds",
      title: "الأدوية والحساسية",
      render: function (box) {
        var m = A.medications, al = A.allergies;
        box.appendChild(yesNo("تستخدم أي أدوية حالياً؟", m.has, function (v) { m.has = v; },
          field("وش الأدوية؟", textArea("f_meds", m.text, function (v) { m.text = v; }, "اسم الدواء، وإذا تعرف الجرعة"))));
        box.appendChild(yesNo("عندك حساسية من أكلات معيّنة؟", al.has, function (v) { al.has = v; },
          field("وش الأكلات؟", textArea("f_all", al.text, function (v) { al.text = v; }, "مثال: الفول السوداني، الروبيان"))));
      },
      check: function () {
        var m = A.medications, al = A.allergies;
        if (m.has === null || al.has === null) return "جاوب على السؤالين.";
        if (m.has && !m.text.trim()) return "اكتب أسماء الأدوية.";
        if (al.has && !al.text.trim()) return "اكتب الأكلات اللي عندك منها حساسية.";
        return null;
      }
    },
    {
      id: "prefs",
      title: "تفضيلاتك في الأكل",
      render: function (box) {
        box.appendChild(field("أكلات ما تحبها (اختياري)",
          textArea("f_dis", A.dislikes, function (v) { A.dislikes = v; }, "مثال: الباذنجان، السمك")));
        box.appendChild(yesNo("أنت نباتي؟", A.vegetarian, function (v) { A.vegetarian = v; }));
      },
      check: function () { return A.vegetarian === null ? "جاوب على سؤال النباتي." : null; }
    },
    {
      id: "contact",
      title: "بيانات التواصل لإشعارك باعتماد جدولك 🎯",
      hint: "اكتب اسمك ورقم الواتساب لنربط خطتك باسمك ونرسل لك إشعار اعتماد الأخصائي لجدولك.",
      render: function (box) {
        box.appendChild(field("الاسم الكريم", el("input", {
          id: "f_name", type: "text", maxlength: "80", autocomplete: "name",
          placeholder: "مثال: محمد العتيبي / سارة",
          value: A.name || "",
          oninput: function (e) { A.name = e.target.value; }
        })));
        box.appendChild(field("رقم الجوال (واتساب)", el("input", {
          id: "f_phone", type: "tel", inputmode: "tel", maxlength: "20", autocomplete: "tel", dir: "ltr",
          placeholder: "05xxxxxxxx",
          value: A.phone || "",
          oninput: function (e) { A.phone = e.target.value; }
        })));
        box.appendChild(el("p", {
          class: "muted small",
          style: "margin-top:10px; line-height:1.55;",
          text: "🔒 رقمك سري ويُستخدم فقط لإشعارك باعتماد جدولك ومتابعة الأخصائي معك — بدون أي رسائل تسويقية مزعجة."
        }));
      },
      check: function () {
        if (!A.name || A.name.trim().length < 2) return "اكتب اسمك الكريم.";
        var ph = cleanPhoneStr(A.phone);
        if (!/^\+?[0-9]{7,16}$/.test(ph)) return "اكتب رقم الجوال بشكل صحيح (مثال: 05xxxxxxxx).";
        return null;
      }
    },
    {
      id: "consent",
      title: "الموافقات",
      render: function (box) {
        var c = A.consent;
        function cbox(id, key, kids) {
          var i = el("input", { type: "checkbox", id: id, onchange: function () { c[key] = i.checked; } });
          i.checked = c[key];
          return el("label", { class: "check", for: id }, [i, el("span", {}, kids)]);
        }
        box.appendChild(cbox("f_terms", "terms", ["قرأت ", el("a", { href: "/terms", target: "_blank", text: "الشروط والأحكام" }), " وأوافق عليها."]));
        box.appendChild(cbox("f_health", "health", ["أوافق على معالجة بياناتي الصحية لغرض إعداد جدولي ومتابعتي، كما هو موضح في ",
          el("a", { href: "/privacy", target: "_blank", text: "سياسة الخصوصية" }), "."]));
      },
      check: function () {
        if (!A.consent.terms) return "الموافقة على الشروط مطلوبة.";
        if (!A.consent.health) return "الموافقة على معالجة البيانات الصحية مطلوبة.";
        return null;
      }
    },
    {
      id: "review",
      title: function () {
        return hasExistingProfile ? "استمارتك المسجّلة — راجع أو عدّل إجاباتك" : "راجع إجاباتك";
      },
      hint: function () {
        return hasExistingProfile
          ? "اضغط «تعديل» بجانب أي إجابة ترغب بتحديثها، ثم اضغط «حفظ التعديلات وإرسالها»."
          : "اضغط «تعديل» عند أي إجابة تبي تغيّرها.";
      },
      render: function (box) { box.appendChild(reviewList()); },
      check: function () { return null; },
      next: function () {
        if (!UID) return "التالي: حفظ الطلب وإرساله";
        return hasExistingProfile ? "حفظ التعديلات وإرسالها" : "إرسال الاستمارة";
      }
    },
    {
      id: "account",
      when: function () { return !UID; },
      badge: "✅ اكتملت إجاباتك بنجاح — خطوة أخيرة",
      title: function () {
        return authStepMode === "signup"
          ? "احفظ طلبك وأرسله للأخصائي"
          : "سجّل دخولك لحفظ وإرسال طلبك";
      },
      hint: function () {
        return authStepMode === "signup"
          ? "لحفظ استمارتك الصحية وإرسالها لأخصائي التغذية ومتابعة اعتماد جدولك، أنشئ حسابك الآن ببريدك الإلكتروني وكلمة مرور جديدة — أو ادخل مباشرةً بحساب Google."
          : "سجّل دخولك بحسابك الحالي لحفظ طلبك وإرساله للأخصائي (وإذا كانت لديك استمارة سابقة ستظهر لك لتتمكن من استعراضها وتعديلها).";
      },
      render: function (box) {
        var isUp = authStepMode === "signup";

        /* محوّل التبويب بين حساب جديد وحساب حالي */
        var tabs = el("div", { class: "intake-auth-tabs", role: "tablist" }, [
          el("button", {
            type: "button",
            class: "intake-auth-tab" + (isUp ? " active" : ""),
            text: "إنشاء حساب جديد",
            onclick: function () {
              if (sending || inlineAuthBusy || authStepMode === "signup") return;
              authStepMode = "signup";
              authCreds.pw = "";
              render();
            }
          }),
          el("button", {
            type: "button",
            class: "intake-auth-tab" + (!isUp ? " active" : ""),
            text: "عندي حساب سابق",
            onclick: function () {
              if (sending || inlineAuthBusy || authStepMode === "signin") return;
              authStepMode = "signin";
              authCreds.pw = "";
              render();
            }
          })
        ]);
        box.appendChild(tabs);

        /* زر الدخول المباشر عبر Google */
        var gBtn = el("button", {
          type: "button",
          id: "btnStepGoogle",
          class: "btn--google-modern",
          html: GOOGLE_SVG + '<span>' + (isUp ? "حفظ وإرسال الطلب مباشرة عبر Google" : "تسجيل الدخول السريع عبر Google") + '</span>',
          onclick: function () { handleStepGoogleAuth(); }
        });
        box.appendChild(gBtn);

        box.appendChild(el("div", { class: "divider", text: "أو بالبريد الإلكتروني" }));

        /* حقل البريد الإلكتروني */
        var emailInp = el("input", {
          id: "f_auth_email",
          type: "email",
          inputmode: "email",
          autocomplete: "email",
          dir: "ltr",
          placeholder: "name@example.com",
          value: authCreds.email || "",
          oninput: function (e) { authCreds.email = e.target.value; },
          onkeydown: function (e) { if (e.key === "Enter") { e.preventDefault(); onNext(); } }
        });
        box.appendChild(field("البريد الإلكتروني", emailInp));

        /* حقل كلمة المرور مع زر إظهار/إخفاء */
        var pwInp = el("input", {
          id: "f_auth_pw",
          type: "password",
          autocomplete: isUp ? "new-password" : "current-password",
          dir: "ltr",
          placeholder: isUp ? "٦ أحرف أو أرقام على الأقل" : "••••••••",
          value: authCreds.pw || "",
          oninput: function (e) { authCreds.pw = e.target.value; },
          onkeydown: function (e) { if (e.key === "Enter") { e.preventDefault(); onNext(); } }
        });
        var eyeBtn = el("button", {
          type: "button",
          class: "btn-pw-eye",
          "aria-label": "إظهار أو إخفاء كلمة المرور",
          html: EYE_OPEN_SVG,
          onclick: function () {
            var show = pwInp.type === "password";
            pwInp.type = show ? "text" : "password";
            eyeBtn.innerHTML = show ? EYE_CLOSED_SVG : EYE_OPEN_SVG;
          }
        });
        var pwWrap = el("div", { class: "pw-field-wrap" }, [pwInp, eyeBtn]);
        box.appendChild(el("div", {}, [
          el("label", { for: "f_auth_pw", text: isUp ? "كلمة المرور الجديدة" : "كلمة المرور" }),
          pwWrap
        ]));

        if (!isUp) {
          var forgotRow = el("div", { style: "margin-top:8px; text-align:left;" }, [
            el("button", {
              type: "button",
              class: "link-btn",
              style: "font-size:0.84rem;",
              text: "نسيت كلمة المرور؟",
              onclick: function () {
                var em = (authCreds.email || "").trim();
                if (!em) {
                  $("err").textContent = "اكتب بريدك الإلكتروني أولاً ثم اضغط «نسيت كلمة المرور».";
                  emailInp.focus();
                  return;
                }
                Auth.resetPassword(em).then(function () {
                  $("err").style.color = "var(--ok)";
                  $("err").textContent = "إذا كان البريد مسجّلاً، سيصلك رابط تعيين كلمة مرور جديدة.";
                }).catch(function (err) {
                  $("err").style.color = "";
                  $("err").textContent = authErrText(err);
                });
              }
            })
          ]);
          box.appendChild(forgotRow);
        }

        /* زر بارز وواضح للتبديل لمن لديه حساب سابق */
        box.appendChild(el("button", {
          type: "button",
          class: "btn-switch-account-mode",
          text: isUp
            ? "👤 عندك حساب من قبل؟ اضغط هنا لتسجيل دخولك"
            : "✨ ما عندك حساب؟ اضغط هنا لإنشاء حساب جديد",
          onclick: function () {
            if (sending || inlineAuthBusy) return;
            authStepMode = isUp ? "signin" : "signup";
            authCreds.pw = "";
            render();
          }
        }));
      },
      check: function () {
        var em = (authCreds.email || "").trim();
        if (!em || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return "اكتب بريدك الإلكتروني بشكل صحيح.";
        if (!authCreds.pw) return "اكتب كلمة المرور.";
        if (authStepMode === "signup" && authCreds.pw.length < 6) {
          return "كلمة المرور الجديدة قصيرة — اكتب ٦ أحرف أو أرقام على الأقل.";
        }
        return null;
      },
      next: function () {
        return authStepMode === "signup" ? "إنشاء الحساب وإرسال الطلب" : "تسجيل الدخول والمتابعة";
      }
    }
  ];

  function stepIndex(id) {
    for (var i = 0; i < STEPS.length; i++) if (STEPS[i].id === id) return i;
    return 0;
  }
  function visible(i) { var s = STEPS[i]; return !s.when || s.when(); }

  /* يعيد فهرس أول خطوة بيانات غير مكتملة قبل المراجعة، أو -1 إذا كانت كلها سليمة */
  function firstInvalidDataStep() {
    var revIdx = stepIndex("review");
    for (var i = 0; i < revIdx; i++) {
      if (!visible(i)) continue;
      if (STEPS[i].check()) return i;
      if (STEPS[i].id === "sexAge" && eligibility(toNum(A.age)) === "too_young") return i;
    }
    return -1;
  }
  function allDataStepsValid() {
    return firstInvalidDataStep() === -1;
  }

  /* ===== المراجعة ===== */
  var LBL = {
    sex: { male: "ذكر", female: "أنثى" },
    goal: { lose: "نزول الوزن", maintain: "المحافظة على الوزن" },
    pace: { slow: "هادئ", moderate: "متوسط", faster: "أسرع" },
    activity: { sedentary: "خامل", light: "خفيف", moderate: "متوسط", high: "عالي" }
  };
  function yn(v) { return v === true ? "نعم" : v === false ? "لا" : "—"; }
  function countryName(code) {
    for (var i = 0; i < COUNTRIES.length; i++) if (COUNTRIES[i].code === code) return COUNTRIES[i].name;
    return code;
  }
  function reviewList() {
    var h = A.health;
    var rows = [
      ["country", "الدولة", countryName(A.country)],
      ["sexAge", "الجنس والعمر", (LBL.sex[A.sex] || "—") + "، " + toNum(A.age) + " سنة"],
      ["body", "الطول والوزن", toNum(A.heightCm) + " سم، " + toNum(A.weightKg) + " كجم"],
      ["goal", "الهدف", (LBL.goal[A.goal] || "—") + (A.goal === "lose" ? " — " + (LBL.pace[A.pace] || "") : "")]
    ];
    if (A.goal === "lose") rows.push(["target", "الوزن المستهدف", toNum(A.targetKg) + " كجم"]);
    rows.push(["activity", "النشاط", LBL.activity[A.activity] || "—"]);
    rows.push(["health1", "السكري / الضغط / القلب / الكلى والكبد",
      [h.diabetes, h.hypertension, h.heart, h.kidneyLiver].map(yn).join(" / ")]);
    if (A.sex === "female") rows.push(["health2", "حمل أو رضاعة", yn(h.pregnancy)]);
    rows.push(["health2", "عملية سابقة", yn(h.surgery) + (h.surgery && A.surgeryNote ? " — " + A.surgeryNote : "")]);
    rows.push(["eating", "اضطرابات الأكل", yn(h.eatingDisorder)]);
    rows.push(["meds", "الأدوية", A.medications.has ? A.medications.text : "لا"]);
    rows.push(["meds", "الحساسية", A.allergies.has ? A.allergies.text : "لا"]);
    rows.push(["prefs", "أكلات ما تحبها", A.dislikes || "—"]);
    rows.push(["prefs", "نباتي", yn(A.vegetarian)]);
    rows.push(["contact", "الاسم والجوال", (A.name || "").trim() + " · " + cleanPhoneStr(A.phone)]);

    var dl = el("dl", { class: "review" });
    rows.forEach(function (r) {
      dl.appendChild(el("dt", {}, [r[1] + " · ", el("button", { type: "button", class: "link-btn edit", text: "تعديل",
        onclick: function () {
          editingFromReview = true;
          go(stepIndex(r[0]), true);
        } })]));
      dl.appendChild(el("dd", { text: r[2] }));
    });
    return dl;
  }

  /* ===== التنقّل ===== */
  function render() {
    if (!visible(idx)) {
      idx = nextVisible(idx, -1);
      if (idx < 0) idx = 0;
    }
    var s = STEPS[idx];
    var total = STEPS.filter(function (_, i) { return visible(i); }).length;
    var pos = STEPS.slice(0, idx + 1).filter(function (_, i) { return visible(i); }).length;
    var pct = Math.round((pos / total) * 100);
    $("bar").style.width = pct + "%";
    if ($("stepCounterText")) $("stepCounterText").textContent = "الخطوة " + pos + " من " + total;
    if ($("stepPercentText")) $("stepPercentText").textContent = pct + "%";

    /* تحديث شريط الاستمارة السابقة وأزراره السريعة */
    var notice = $("editNotice");
    if (notice) {
      notice.classList.toggle("hidden", !hasExistingProfile);
      var btnJump = $("btnJumpToReview");
      var btnRestart = $("btnRestartStepByStep");
      if (btnJump) btnJump.classList.toggle("hidden", !hasExistingProfile || s.id === "review" || !allDataStepsValid());
      if (btnRestart) btnRestart.classList.toggle("hidden", !hasExistingProfile || s.id !== "review");
    }

    var box = $("step");
    box.innerHTML = "";
    var badge = typeof s.badge === "function" ? s.badge() : s.badge;
    if (badge) box.appendChild(el("div", { class: "intake-ready-banner", text: badge }));
    var title = typeof s.title === "function" ? s.title() : s.title;
    box.appendChild(el("h1", { class: "step-title", text: title }));
    var hint = typeof s.hint === "function" ? s.hint() : s.hint;
    if (hint) box.appendChild(el("p", { class: "step-hint", text: hint }));
    var body = el("div");
    s.render(body);
    box.appendChild(body);

    $("err").style.color = "";
    $("err").textContent = "";

    var btnReturn = $("btnReturnReview");
    if (btnReturn) {
      btnReturn.classList.toggle("hidden", !(editingFromReview && s.id !== "review" && s.id !== "account"));
    }

    $("back").classList.toggle("hidden", idx === 0);
    $("back").disabled = false;
    var nextLabel = typeof s.next === "function" ? s.next() : (s.next || "التالي");
    $("next").textContent = nextLabel;
    $("next").disabled = false;
    window.scrollTo(0, 0);
    var first = box.querySelector("input,select,textarea");
    if (first && idx > 0 && window.matchMedia("(min-width: 720px)").matches) first.focus();
  }

  function go(i, push) {
    idx = i;
    save();
    if (push) {
      historyDepth++;
      history.pushState({ step: i }, "");
    }
    render();
  }

  function nextVisible(from, dir) {
    var i = from + dir;
    while (i >= 0 && i < STEPS.length && !visible(i)) i += dir;
    return i;
  }

  function onNext() {
    var s = STEPS[idx];
    $("err").style.color = "";
    var e = s.check();
    if (e) { $("err").textContent = e; return; }
    if (s.after && !s.after()) return;

    if (s.id === "review") {
      if (UID) {
        submit();
      } else {
        go(nextVisible(idx, 1), true);
      }
      return;
    }
    if (s.id === "account") {
      handleAccountStepEmailAuth();
      return;
    }
    go(nextVisible(idx, 1), true);
  }

  function onBack() {
    if (sending || inlineAuthBusy) return;
    if (idx <= 0) return;
    if (historyDepth > 0) {
      history.back();
    } else {
      var prev = nextVisible(idx, -1);
      if (prev >= 0) {
        idx = prev;
        save();
        history.replaceState({ step: idx }, "");
        render();
      }
    }
  }

  function onReturnToReview() {
    if (sending || inlineAuthBusy) return;
    var s = STEPS[idx];
    var e = s.check();
    if (e) { $("err").textContent = e; return; }
    if (s.after && !s.after()) return;
    var bad = firstInvalidDataStep();
    if (bad >= 0) {
      go(bad, true);
    } else {
      go(stepIndex("review"), true);
    }
  }

  window.addEventListener("popstate", function (ev) {
    if (historyDepth > 0) historyDepth--;
    if ($("tooYoung") && !$("tooYoung").classList.contains("hidden")) {
      $("tooYoung").classList.add("hidden");
      $("form").classList.remove("hidden");
    }
    var i = ev.state && typeof ev.state.step === "number" ? ev.state.step : 0;
    if (i >= 0 && i < STEPS.length) {
      idx = visible(i) ? i : nextVisible(i, -1);
      if (idx < 0) idx = 0;
      save();
      render();
    }
  });

  /* ===== أقل من السن المسموح ===== */
  function showTooYoung() {
    $("form").classList.add("hidden");
    $("tooYoung").classList.remove("hidden");
    historyDepth++;
    history.pushState({ step: idx, tooYoung: true }, "");
    window.scrollTo(0, 0);
  }

  /* ============================================================
     التعامل مع الاستمارة السابقة ودخول الحساب المباشر
     ============================================================ */
  function statusLabelAr(st) {
    if (st === "approved" || st === "delivered") return "معتمدة ومفعّلة ✓";
    if (st === "under_review") return "قيد مراجعة الأخصائي";
    return "تم استلام الطلب وقيد المراجعة";
  }

  function loadExistingProfileForEdit(profileDoc) {
    hasExistingProfile = true;
    existingProfileDoc = profileDoc || {};
    clearStoredDrafts();
    A = merge(blank(), existingProfileDoc.answers || {});
    /* الاستمارة السابقة محفوظة بموافقة مسبقة؛ نُبقي مربّعَي الموافقة مفعّلين لتسهيل التعديل المباشر */
    A.consent = { terms: true, health: true };

    var bad = firstInvalidDataStep();
    if (bad === -1) {
      idx = stepIndex("review");
      editingFromReview = true;
    } else {
      idx = bad;
      editingFromReview = false;
    }

    $("boot").classList.add("hidden");
    if ($("quickLoginCard")) $("quickLoginCard").classList.add("hidden");
    if ($("existingIntakeCard")) $("existingIntakeCard").classList.add("hidden");
    $("form").classList.remove("hidden");
    history.replaceState({ step: idx }, "");
    render();
  }

  function showExistingIntakeChoiceCard(profileDoc) {
    hasExistingProfile = true;
    existingProfileDoc = profileDoc || {};
    var prevAns = existingProfileDoc.answers || {};
    var metaBox = $("existingIntakeMeta");
    if (metaBox) {
      metaBox.innerHTML = "";
      var lines = [];
      if (prevAns.name) lines.push("👤 الاسم المسجّل: " + prevAns.name);
      if (prevAns.weightKg) {
        var goalTxt = prevAns.goal === "lose" ? "نزول الوزن" : (prevAns.goal === "maintain" ? "المحافظة على الوزن" : "");
        lines.push("⚖️ الوزن في الاستمارة السابقة: " + prevAns.weightKg + " كجم" + (goalTxt ? " (" + goalTxt + ")" : ""));
      }
      lines.push("📌 حالة الطلب الحالي: " + statusLabelAr(existingProfileDoc.status));
      lines.forEach(function (t) {
        metaBox.appendChild(el("div", { text: t }));
      });
    }
    if ($("existingIntakeErr")) $("existingIntakeErr").textContent = "";
    $("boot").classList.add("hidden");
    $("form").classList.add("hidden");
    if ($("quickLoginCard")) $("quickLoginCard").classList.add("hidden");
    $("existingIntakeCard").classList.remove("hidden");
    window.scrollTo(0, 0);
  }

  function syncUserDisplayName(user) {
    var trimmed = (A.name || "").trim();
    if (!user || !trimmed) return;
    if (!user.displayName) {
      user.updateProfile({ displayName: trimmed }).catch(function () {});
    }
    firebase.firestore().collection("users").doc(user.uid).set({
      name: user.displayName || trimmed,
      email: user.email || "",
      updated: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true }).catch(function () {});
  }

  /* يُستدعى بعد نجاح الدخول/التسجيل في الخطوة الأخيرة لإرسال الطلب أو إظهار الاستمارة السابقة */
  function afterEndStepAuth(user) {
    UID = user.uid;
    updateHeaderAuthUI();
    syncUserDisplayName(user);

    return firebase.firestore().collection("profiles").doc(user.uid).get().then(function (snap) {
      inlineAuthBusy = false;
      if (snap.exists) {
        /* الحساب يملك استمارة سابقة بالفعل ➔ نخبر العميل ونخيّره بين تعديل استمارته السابقة أو اعتماد إجاباته الجديدة */
        sending = false;
        showExistingIntakeChoiceCard(snap.data() || {});
        return;
      }
      /* لا توجد استمارة سابقة ➔ حفظ وإرسال الاستمارة مباشرةً */
      submitAnswersForUser(user);
    }).catch(function () {
      inlineAuthBusy = false;
      submitAnswersForUser(user);
    });
  }

  function setAccountStepBusy(busy, label) {
    inlineAuthBusy = busy;
    $("next").disabled = busy;
    $("back").disabled = busy;
    var gBtn = $("btnStepGoogle");
    if (gBtn) gBtn.disabled = busy;
    if (busy && label) {
      $("next").textContent = label;
    } else if (!busy && STEPS[idx]) {
      var nl = STEPS[idx].next;
      $("next").textContent = typeof nl === "function" ? nl() : (nl || "التالي");
    }
  }

  function handleAccountStepEmailAuth() {
    if (sending || inlineAuthBusy) return;
    var bad = firstInvalidDataStep();
    if (bad >= 0) {
      go(bad, true);
      $("err").textContent = STEPS[bad].check() || "أكمل هذه الخطوة أولاً.";
      return;
    }
    var em = (authCreds.email || "").trim();
    var pw = authCreds.pw;
    $("err").style.color = "";
    $("err").textContent = "";

    var isUp = authStepMode === "signup";
    setAccountStepBusy(true, isUp ? "جاري إنشاء الحساب وإرسال طلبك…" : "جاري تسجيل الدخول…");

    var p = isUp
      ? Auth.signUpEmail((A.name || "").trim() || "عميل متوازي", em, pw)
      : Auth.signInEmail(em, pw);

    p.then(function () {
      var u = firebase.auth().currentUser;
      if (!u) throw new Error("no_user");
      return afterEndStepAuth(u);
    }).catch(function (e) {
      setAccountStepBusy(false);
      if (isUp && e && e.code === "auth/email-already-in-use") {
        authStepMode = "signin";
        authCreds.pw = "";
        render();
        $("err").textContent = AUTH_ERRORS["auth/email-already-in-use"];
        var pwField = $("f_auth_pw");
        if (pwField) pwField.focus();
        return;
      }
      $("err").textContent = authErrText(e);
    });
  }

  function handleStepGoogleAuth() {
    if (sending || inlineAuthBusy) return;
    var bad = firstInvalidDataStep();
    if (bad >= 0) {
      go(bad, true);
      $("err").textContent = STEPS[bad].check() || "أكمل هذه الخطوة أولاً.";
      return;
    }
    $("err").style.color = "";
    $("err").textContent = "";
    setAccountStepBusy(true, "جاري المتابعة عبر Google…");

    Auth.signInGoogle().then(function () {
      var u = firebase.auth().currentUser;
      if (!u) throw new Error("no_user");
      return afterEndStepAuth(u);
    }).catch(function (e) {
      setAccountStepBusy(false);
      $("err").textContent = authErrText(e);
    });
  }

  /* ===== بطاقة الدخول السريع (لمن ضغط «عندك حساب؟ دخول» قبل إكمال الاستمارة) ===== */
  function openQuickLogin() {
    if (!$("quickLoginCard")) return;
    $("boot").classList.add("hidden");
    $("form").classList.add("hidden");
    if ($("tooYoung")) $("tooYoung").classList.add("hidden");
    if ($("existingIntakeCard")) $("existingIntakeCard").classList.add("hidden");
    $("qlMsg").textContent = "";
    $("qlMsg").className = "msg";
    $("quickLoginCard").classList.remove("hidden");
    window.scrollTo(0, 0);
    if ($("qlEmail")) $("qlEmail").focus();
  }

  function closeQuickLogin() {
    if (!$("quickLoginCard")) return;
    $("quickLoginCard").classList.add("hidden");
    $("form").classList.remove("hidden");
    render();
  }

  function handleQuickLoginSuccess(user) {
    UID = user.uid;
    updateHeaderAuthUI();
    return firebase.firestore().collection("profiles").doc(user.uid).get().then(function (snap) {
      inlineAuthBusy = false;
      $("quickLoginCard").classList.add("hidden");
      if (snap.exists) {
        var docData = snap.data() || {};
        if (hasMeaningfulAnswers(A)) {
          showExistingIntakeChoiceCard(docData);
        } else {
          loadExistingProfileForEdit(docData);
        }
      } else {
        if (!A.name && user.displayName && !/@/.test(user.displayName)) {
          A.name = user.displayName.trim();
        }
        if (STEPS[idx] && STEPS[idx].id === "account") {
          idx = stepIndex("review");
        }
        save();
        $("form").classList.remove("hidden");
        render();
      }
    }).catch(function () {
      inlineAuthBusy = false;
      $("quickLoginCard").classList.add("hidden");
      $("form").classList.remove("hidden");
      render();
    });
  }

  function setupQuickLoginEvents() {
    var signInBtn = $("headerSignInBtn");
    if (signInBtn) signInBtn.addEventListener("click", openQuickLogin);

    var backBtn = $("qlBackToForm");
    if (backBtn) backBtn.addEventListener("click", function () {
      if (!inlineAuthBusy) closeQuickLogin();
    });

    var qlTogglePw = $("qlTogglePw");
    var qlPw = $("qlPw");
    if (qlTogglePw && qlPw) {
      qlTogglePw.addEventListener("click", function () {
        var show = qlPw.type === "password";
        qlPw.type = show ? "text" : "password";
        qlTogglePw.innerHTML = show ? EYE_CLOSED_SVG : EYE_OPEN_SVG;
      });
    }

    var qlForgot = $("qlForgot");
    if (qlForgot) {
      qlForgot.addEventListener("click", function () {
        var em = ($("qlEmail").value || "").trim();
        if (!em) {
          $("qlMsg").className = "msg err";
          $("qlMsg").textContent = "اكتب بريدك الإلكتروني أولاً ثم اضغط «نسيت كلمة المرور».";
          return;
        }
        Auth.resetPassword(em).then(function () {
          $("qlMsg").className = "msg ok";
          $("qlMsg").textContent = "إذا كان البريد مسجّلاً، سيصلك رابط لتعيين كلمة مرور جديدة.";
        }).catch(function (e) {
          $("qlMsg").className = "msg err";
          $("qlMsg").textContent = authErrText(e);
        });
      });
    }

    function runQuickAuth(promise) {
      if (inlineAuthBusy) return;
      inlineAuthBusy = true;
      $("qlSubmit").disabled = true;
      $("qlGoogle").disabled = true;
      $("qlMsg").className = "msg";
      $("qlMsg").textContent = "جاري تسجيل الدخول وفحص استمارتك…";
      promise.then(function () {
        var u = firebase.auth().currentUser;
        if (!u) throw new Error("no_user");
        return handleQuickLoginSuccess(u);
      }).catch(function (e) {
        inlineAuthBusy = false;
        $("qlMsg").className = "msg err";
        $("qlMsg").textContent = authErrText(e);
      }).then(function () {
        $("qlSubmit").disabled = false;
        $("qlGoogle").disabled = false;
      });
    }

    var qlGoogle = $("qlGoogle");
    if (qlGoogle) {
      qlGoogle.addEventListener("click", function () {
        runQuickAuth(Auth.signInGoogle());
      });
    }

    var qlForm = $("qlForm");
    if (qlForm) {
      qlForm.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var em = ($("qlEmail").value || "").trim();
        var pw = $("qlPw").value || "";
        if (!em || !pw) {
          $("qlMsg").className = "msg err";
          $("qlMsg").textContent = "اكتب البريد الإلكتروني وكلمة المرور.";
          return;
        }
        runQuickAuth(Auth.signInEmail(em, pw));
      });
    }

    /* أزرار بطاقة الاستمارة السابقة */
    var btnLoadExisting = $("btnLoadExistingIntake");
    if (btnLoadExisting) {
      btnLoadExisting.addEventListener("click", function () {
        if (sending) return;
        loadExistingProfileForEdit(existingProfileDoc);
      });
    }

    var btnUseNew = $("btnUseNewGuestAnswers");
    if (btnUseNew) {
      btnUseNew.addEventListener("click", function () {
        if (sending) return;
        var u = firebase.auth().currentUser;
        if (!u) return;
        var bad = firstInvalidDataStep();
        if (bad >= 0) {
          $("existingIntakeCard").classList.add("hidden");
          $("form").classList.remove("hidden");
          go(bad, true);
          return;
        }
        btnUseNew.disabled = true;
        btnUseNew.textContent = "جاري تحديث وإرسال استمارتك…";
        if (btnLoadExisting) btnLoadExisting.disabled = true;
        submitAnswersForUser(u, function (errMsg) {
          btnUseNew.disabled = false;
          btnUseNew.textContent = "🔄 تحديث استمارتي بالإجابات التي عبّأتها الآن";
          if (btnLoadExisting) btnLoadExisting.disabled = false;
          if ($("existingIntakeErr")) $("existingIntakeErr").textContent = errMsg || "تعذّر التحديث، حاول مجدداً.";
        });
      });
    }

    /* أزرار شريط التنبيه العلوي للاستمارة السابقة */
    var btnJump = $("btnJumpToReview");
    if (btnJump) {
      btnJump.addEventListener("click", function () {
        if (allDataStepsValid()) go(stepIndex("review"), true);
      });
    }
    var btnRestart = $("btnRestartStepByStep");
    if (btnRestart) {
      btnRestart.addEventListener("click", function () {
        editingFromReview = true;
        go(0, true);
      });
    }
  }

  /* ===== الإرسال ===== */
  var ERR_STEP = {
    name: "contact", phone: "contact",
    country: "country", sex: "sexAge", age: "sexAge", heightCm: "body", weightKg: "body",
    goal: "goal", pace: "goal", targetKg: "target", targetKg_not_lower: "target", activity: "activity",
    "health.diabetes": "health1", "health.hypertension": "health1", "health.heart": "health1",
    "health.kidneyLiver": "health1", "health.pregnancy": "health2", "health.surgery": "health2",
    surgeryNote: "health2", "health.eatingDisorder": "eating",
    medications: "meds", "medications.text": "meds", allergies: "meds", "allergies.text": "meds",
    dislikes: "prefs", vegetarian: "prefs", "consent.terms": "consent", "consent.health": "consent"
  };

  function payload() {
    var h = A.health;
    var out = {
      name: (A.name || "").trim(), phone: cleanPhoneStr(A.phone),
      country: A.country, sex: A.sex, age: toNum(A.age),
      heightCm: toNum(A.heightCm), weightKg: toNum(A.weightKg),
      goal: A.goal, pace: A.goal === "lose" ? A.pace : null,
      targetKg: A.goal === "lose" ? toNum(A.targetKg) : null,
      activity: A.activity,
      health: {
        diabetes: h.diabetes, hypertension: h.hypertension, heart: h.heart, kidneyLiver: h.kidneyLiver,
        pregnancy: A.sex === "female" ? h.pregnancy : false,
        surgery: h.surgery, eatingDisorder: h.eatingDisorder
      },
      surgeryNote: h.surgery ? A.surgeryNote.trim() : "",
      medications: { has: A.medications.has, text: A.medications.has ? A.medications.text.trim() : "" },
      allergies: { has: A.allergies.has, text: A.allergies.has ? A.allergies.text.trim() : "" },
      dislikes: A.dislikes.trim(),
      vegetarian: A.vegetarian,
      consent: { terms: A.consent.terms, health: A.consent.health }
    };
    if (eligibility(out.age) === "minor") {
      out.guardian = { name: A.guardian.name.trim(), relation: A.guardian.relation.trim(),
                       phone: A.guardian.phone.trim(), consent: A.guardian.consent };
    }
    return out;
  }

  /* ===== حساب السعرات والفرز في المتصفح (احتياط عند غياب الدالة السحابية) ===== */
  function bmiOf(weightKg, heightCm) {
    var m = heightCm / 100;
    return Math.round((weightKg / (m * m)) * 10) / 10;
  }

  function bmrMifflin(sex, weightKg, heightCm, age) {
    return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === "male" ? 5 : -161);
  }

  function computeClientCalc(a, cfg) {
    var bmr = bmrMifflin(a.sex, a.weightKg, a.heightCm, a.age);
    var tdee = bmr * (cfg.activityFactors ? cfg.activityFactors[a.activity] : 1.375);
    var deficit = a.goal === "lose" ? (cfg.paceDeficits ? cfg.paceDeficits[a.pace] : 500) : (cfg.maintainDeficit || 0);
    var raw = tdee - deficit;
    var minKcal = (cfg.minCalories && cfg.minCalories[a.sex]) || (a.sex === "male" ? 1500 : 1200);
    var floored = Math.max(raw, minKcal);
    var step = cfg.roundKcalTo || 50;
    var kcal = Math.round(floored / step) * step;
    if (kcal < minKcal) kcal = Math.ceil(minKcal / step) * step;

    var grams = {};
    var macros = (cfg.macros) || { protein: 0.25, carbs: 0.45, fat: 0.30 };
    var kcalPerGram = (cfg.kcalPerGram) || { protein: 4, carbs: 4, fat: 9 };
    ["protein", "carbs", "fat"].forEach(function (k) {
      grams[k] = Math.round((kcal * macros[k]) / kcalPerGram[k]);
    });

    return {
      kcal: kcal,
      macros: grams,
      bmr: Math.round(bmr),
      tdee: Math.round(tdee),
      deficit: deficit,
      raisedToMin: raw < minKcal,
      minKcal: minKcal,
      bmi: bmiOf(a.weightKg, a.heightCm),
      targetBmi: a.targetKg ? bmiOf(a.targetKg, a.heightCm) : null,
      configVersion: cfg.version || "1.0"
    };
  }

  function computeClientTriage(a, calc, cfg, elig) {
    var reasons = [];
    var healthKeys = ["diabetes", "hypertension", "heart", "kidneyLiver", "pregnancy", "surgery", "eatingDisorder"];
    healthKeys.forEach(function (k) {
      if (a.health && a.health[k]) reasons.push(k);
    });
    if (a.medications && a.medications.has) reasons.push("medications");
    if (elig === "minor") reasons.push("minor");
    var bmiCfg = cfg.bmi || { reviewBelow: 18.5, reviewAtOrAbove: 35, targetBelow: 18.5 };
    if (calc.bmi < bmiCfg.reviewBelow) reasons.push("bmi_low");
    if (calc.bmi >= bmiCfg.reviewAtOrAbove) reasons.push("bmi_high");
    if (calc.targetBmi !== null && calc.targetBmi < bmiCfg.targetBelow) reasons.push("target_bmi_low");
    return { flagged: reasons.length > 0, reasons: reasons };
  }

  function resetSubmitButtons() {
    sending = false;
    inlineAuthBusy = false;
    $("next").disabled = false;
    $("back").disabled = false;
    var gBtn = $("btnStepGoogle");
    if (gBtn) gBtn.disabled = false;
    if (STEPS[idx]) {
      var nl = STEPS[idx].next;
      $("next").textContent = typeof nl === "function" ? nl() : (nl || "التالي");
    }
  }

  function submit() {
    if (sending) return;
    var user = firebase.auth().currentUser;
    if (!user) {
      UID = null;
      updateHeaderAuthUI();
      go(stepIndex("account"), true);
      return;
    }
    submitAnswersForUser(user);
  }

  function submitAnswersForUser(user, onErrorCb) {
    sending = true;
    $("next").disabled = true;
    $("back").disabled = true;
    $("next").textContent = "جاري حفظ وإرسال طلبك…";
    $("err").textContent = "";

    var answersPayload = payload();

    firebase.app().functions(REGION).httpsCallable("submitIntake")({ answers: answersPayload })
      .then(function () {
        clearStoredDrafts();
        location.replace("/summary");
      })
      .catch(function (e) {
        var d = (e && e.details) || {};
        if (d.code === "age_not_eligible") {
          resetSubmitButtons();
          showTooYoung();
          return;
        }
        if (d.code === "locked") {
          resetSubmitButtons();
          var lockMsg = "طلبك قيد المراجعة حالياً — لتعديل بياناتك تواصل مع الأخصائي.";
          if (onErrorCb) { onErrorCb(lockMsg); return; }
          $("err").innerHTML = "";
          $("err").appendChild(el("span", {}, [lockMsg + " ",
            el("a", { href: "/summary", text: "شوف حالة طلبك" })]));
          return;
        }
        if (d.errors && Array.isArray(d.errors) && d.errors.length) {
          resetSubmitButtons();
          var targetStepId = ERR_STEP[d.errors[0]];
          if ($("existingIntakeCard")) $("existingIntakeCard").classList.add("hidden");
          $("form").classList.remove("hidden");
          if (targetStepId) go(stepIndex(targetStepId), true);
          $("err").textContent = "يرجى مراجعة البيانات في هذه الخطوة وإكمالها بشكل صحيح.";
          return;
        }

        // إذا كانت دالة السحابة غير متاحة، يتم الحفظ الاحتياطي في قاعدة البيانات
        console.warn("[متوازي] دالة السحابة غير متاحة، جاري الحفظ المباشر في قاعدة البيانات:", e);
        directFirestoreSave(user, answersPayload, onErrorCb);
      });
  }

  function directFirestoreSave(user, p, onErrorCb) {
    try {
      var calc = computeClientCalc(p, CFG || {});
      var tri = computeClientTriage(p, calc, CFG || {}, eligibility(p.age));
      var now = firebase.firestore.FieldValue.serverTimestamp();
      var db = firebase.firestore();
      var docRef = db.collection("profiles").doc(user.uid);

      var writePromise;
      if (hasExistingProfile && existingProfileDoc && (existingProfileDoc.status || "received") === "received") {
        writePromise = docRef.update({
          answers: p,
          consent: {
            terms: true,
            health: true,
            version: "v1-2026-11",
            at: now
          },
          updatedAt: now
        });
      } else {
        var profileDoc = {
          uid: user.uid,
          answers: p,
          calc: calc,
          triage: tri,
          status: "received",
          consent: {
            terms: true,
            health: true,
            version: "v1-2026-11",
            at: now
          },
          createdAt: now,
          updatedAt: now
        };
        writePromise = docRef.set(profileDoc);
      }

      writePromise
        .then(function () {
          return db.collection("weights").doc(user.uid).collection("entries").doc("intake").set({
            weightKg: p.weightKg,
            source: "intake",
            date: now
          }).catch(function () {});
        })
        .then(function () {
          clearStoredDrafts();
          location.replace("/summary");
        })
        .catch(function (err) {
          console.error("[متوازي] خطأ عند حفظ الاستمارة في فايرستور:", err);
          resetSubmitButtons();
          var msg = (err && err.code === "permission-denied")
            ? "تعذّر حفظ التعديل حالياً — تأكد من اتصال الإنترنت أو تواصل مع الدعم."
            : "تعذّر الإرسال، تأكد من اتصال الإنترنت وحاول مرة ثانية.";
          if (onErrorCb) onErrorCb(msg);
          else $("err").textContent = msg;
        });
    } catch (ex) {
      console.error("[متوازي] استثناء أثناء إعداد البيانات:", ex);
      resetSubmitButtons();
      var fallbackMsg = "حدث خطأ غير متوقع، حاول مرة ثانية.";
      if (onErrorCb) onErrorCb(fallbackMsg);
      else $("err").textContent = fallbackMsg;
    }
  }

  /* ===== التشغيل ===== */
  function fail(msg) {
    $("boot").className = "msg err";
    $("boot").textContent = msg;
  }

  function loadConfig() {
    return Promise.all([
      fetch("/config/nutrition.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw r; return r.json(); }),
      fetch("/config/countries.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw r; return r.json(); })
    ]).then(function (res) { CFG = res[0]; COUNTRIES = res[1]; });
  }

  function startForm(prefill) {
    if (prefill) {
      clearStoredDrafts();
      A = merge(blank(), prefill);
      A.consent = { terms: true, health: true };
      idx = allDataStepsValid() ? stepIndex("review") : 0;
    } else {
      var i = restore();
      if (i < 0 || i >= STEPS.length || !visible(i)) i = 0;
      if ((STEPS[i].id === "review" || STEPS[i].id === "account") && !allDataStepsValid()) {
        i = firstInvalidDataStep();
        if (i < 0) i = 0;
      }
      idx = i;
    }
    history.replaceState({ step: idx }, "");
    $("boot").classList.add("hidden");
    $("form").classList.remove("hidden");
    render();
  }

  function start() {
    if (!window.Auth || !Auth.ready) { fail("الخدمة غير متاحة حالياً."); return; }
    setupQuickLoginEvents();

    var cfgPromise = loadConfig();
    var begun = false;

    Auth.onChange(function (u) {
      if (inlineAuthBusy) return;
      if (begun) {
        UID = u ? u.uid : null;
        updateHeaderAuthUI();
        return;
      }
      begun = true;
      UID = u ? u.uid : null;
      updateHeaderAuthUI();

      /* ١ — زائر جديد (غير مسجّل دخول): يفتح الاستمارة فوراً بدون إجباره على تسجيل الدخول أولاً */
      if (!u) {
        cfgPromise.then(function () {
          startForm(null);
          if (new URLSearchParams(location.search).get("edit") === "1") {
            openQuickLogin();
          }
        }).catch(function (err) {
          console.error("[متوازي] فشل تحميل إعداد الاستمارة:", err);
          fail("تعذّر التحميل، حدّث الصفحة.");
        });
        return;
      }

      /* ٢ — مستخدم مسجّل دخول مسبقاً: نفحص إن كانت لديه استمارة سابقة لعرضها وإتاحة تعديلها */
      Promise.all([
        cfgPromise,
        firebase.firestore().collection("profiles").doc(u.uid).get()
      ]).then(function (res) {
        var snap = res[1];
        if (snap.exists) {
          var p = snap.data() || {};
          var guestDraft = readDraft(GUEST_KEY);
          if (guestDraft && hasMeaningfulAnswers(guestDraft.a) && new URLSearchParams(location.search).get("edit") !== "1") {
            A = merge(blank(), guestDraft.a);
            showExistingIntakeChoiceCard(p);
          } else {
            loadExistingProfileForEdit(p);
          }
        } else {
          startForm(null);
          if (!A.name && u.displayName && !/@/.test(u.displayName)) {
            A.name = u.displayName.trim();
            save();
            render();
          }
        }
      }).catch(function (err) {
        console.error("[متوازي] فشل تحميل الملف الشخصي:", err);
        fail("تعذّر التحميل، حدّث الصفحة.");
      });
    });
  }

  $("next").addEventListener("click", onNext);
  $("back").addEventListener("click", onBack);
  if ($("btnReturnReview")) $("btnReturnReview").addEventListener("click", onReturnToReview);
  window.addEventListener("load", start);
})();
