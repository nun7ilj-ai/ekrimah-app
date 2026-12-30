export async function onRequestPost(context) {
  try {
    const { request, env } = context;

    if (!env.GEMINI_API_KEY) {
      return new Response(
        JSON.stringify({ error: "GEMINI_API_KEY غير مضبوط في إعدادات Cloudflare Pages." }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }

    const body = await request.json().catch(() => ({}));
    const branch = String(body.branch || "EKRIMAH");
    const totals = body.totals || {};
    const count = Number(body.count) || 0;

    const sales = Number(totals.sales) || 0;
    const deliveryNet = Number(totals.deliveryNet) || 0;
    const deliveryFeeLost = Number(totals.deliveryFeeLost) || 0;
    const expenses = Number(totals.expenses) || 0;
    const profit = Number(totals.profit) || 0;
    const totalIn = sales + deliveryNet;

    const prompt = `
أنت مساعد مالي وتشغيلي لفرع مطعم عكرمة (${branch}).
اكتب ملخصاً عربياً مختصراً وواضحاً لصاحب المحل بناءً على أرقام اليوم التالية فقط:
- إجمالي الدخل (مبيعات + صافي توصيل): ${totalIn.toFixed(2)} ر.س
- المبيعات والتحويلات: ${sales.toFixed(2)} ر.س
- صافي التوصيل: ${deliveryNet.toFixed(2)} ر.س
- عمولات التوصيل المخصومة: ${deliveryFeeLost.toFixed(2)} ر.س
- المصروفات والموردين: ${expenses.toFixed(2)} ر.س
- الصافي التقديري: ${profit.toFixed(2)} ر.س
- عدد الحركات: ${count}

اذكر: 1) حالة اليوم في سطر، 2) أهم تنبيه مالي أو تشغيلي، 3) خطوة عملية واحدة لنهاية الوردية.
`.trim();

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }]
        })
      }
    );

    const data = await geminiRes.json().catch(() => ({}));
    if (!geminiRes.ok) {
      return new Response(
        JSON.stringify({ error: data.error?.message || "فشل طلب Gemini" }),
        { status: geminiRes.status, headers: { "Content-Type": "application/json" } }
      );
    }

    const summary =
      data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ||
      "تعذر استخراج نص الملخص من النموذج.";

    return new Response(JSON.stringify({ summary }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message || "خطأ داخلي في الخادم" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
