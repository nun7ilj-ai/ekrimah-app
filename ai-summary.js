const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS
    }
  });
}

function toFiniteNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function sanitizeText(value, fallback = "") {
  return String(value ?? fallback)
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 80);
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS
  });
}

export async function onRequestPost(context) {
  try {
    const { request, env } = context;

    if (!env?.GEMINI_API_KEY) {
      return jsonResponse(
        { error: "GEMINI_API_KEY غير مضبوط في إعدادات Cloudflare Pages/Worker." },
        500
      );
    }

    const contentType = request.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      return jsonResponse({ error: "يجب إرسال الطلب بصيغة JSON." }, 415);
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonResponse({ error: "بيانات JSON غير صالحة." }, 400);
    }

    const branch = sanitizeText(body.branch, "عكرمة") || "عكرمة";
    const totals = body.totals && typeof body.totals === "object" ? body.totals : {};
    const count = Math.max(0, Math.trunc(toFiniteNumber(body.count, 0)));

    const sales = toFiniteNumber(totals.sales, 0);
    const deliveryNet = toFiniteNumber(totals.deliveryNet, 0);
    const deliveryFeeLost = toFiniteNumber(totals.deliveryFeeLost, 0);
    const expenses = toFiniteNumber(totals.expenses, 0);
    const profit = toFiniteNumber(totals.profit, 0);
    const totalIn = sales + deliveryNet;

    const systemInstruction = [
      `أنت مساعد مالي وتشغيلي لفرع مطعم ${branch}.`,
      "اعتمد فقط على الأرقام المعطاة ولا تخترع أي بيانات أو نسب غير مذكورة.",
      "اكتب ملخصاً عربياً مختصراً وواضحاً لصاحب المحل يتضمن:",
      "(1) حالة اليوم في سطر، (2) أهم تنبيه مالي أو تشغيلي، (3) خطوة عملية واحدة لنهاية الوردية."
    ].join("\n");

    const prompt = [
      "أرقام اليوم:",
      `- إجمالي الدخل (مبيعات + صافي توصيل): ${totalIn.toFixed(2)} ر.س`,
      `- المبيعات والتحويلات: ${sales.toFixed(2)} ر.س`,
      `- صافي التوصيل: ${deliveryNet.toFixed(2)} ر.س`,
      `- عمولات التوصيل المخصومة: ${deliveryFeeLost.toFixed(2)} ر.س`,
      `- المصروفات والموردين: ${expenses.toFixed(2)} ر.س`,
      `- الصافي التقديري: ${profit.toFixed(2)} ر.س`,
      `- عدد الحركات: ${count}`
    ].join("\n");

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    const url =
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

    let geminiRes;
    try {
      geminiRes = await fetch(url, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": env.GEMINI_API_KEY
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemInstruction }]
          },
          contents: [
            {
              role: "user",
              parts: [{ text: prompt }]
            }
          ],
          generationConfig: {
            temperature: 0.25,
            maxOutputTokens: 400
          }
        })
      });
    } finally {
      clearTimeout(timeoutId);
    }

    const data = await geminiRes.json().catch(() => ({}));

    if (!geminiRes.ok) {
      return jsonResponse(
        {
          error: data?.error?.message || "فشل طلب Gemini.",
          status: geminiRes.status
        },
        geminiRes.status
      );
    }

    const parts = data?.candidates?.[0]?.content?.parts;
    const summary = Array.isArray(parts)
      ? parts
          .map((p) => (typeof p?.text === "string" ? p.text : ""))
          .join("\n")
          .trim()
      : "";

    if (!summary) {
      return jsonResponse(
        { error: "تعذر استخراج نص الملخص من النموذج." },
        502
      );
    }

    return jsonResponse({ summary, source: "gemini" }, 200);
  } catch (err) {
    const isTimeout = err?.name === "AbortError";
    return jsonResponse(
      {
        error: isTimeout
          ? "انتهت مهلة الاتصال بخدمة Gemini."
          : err?.message || "خطأ داخلي في الخادم."
      },
      isTimeout ? 504 : 500
    );
  }
}
