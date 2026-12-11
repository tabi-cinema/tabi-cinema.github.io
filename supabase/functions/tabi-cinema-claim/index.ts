// 旅シネマ Plus(買い切り)の購入コードを発行する Edge Function。
// Stripe の決済ページ(Payment Link)から app/?plus_session={CHECKOUT_SESSION_ID} に戻ってきたアプリが呼ぶ。
// Stripe に決済セッションを問い合わせ、支払い済みで旅シネマ Plus の価格を含む場合だけコードを返す。
// 同じ決済セッションには、何度呼ばれても同じコードを返す(再読み込み・別端末で開き直しても安全)。
//
// 必要なシークレット(Supabase の Edge Function Secrets に設定する。リポジトリには書かない):
//   STRIPE_SECRET_KEY      … Stripe の制限付きキー(Checkout Sessions の読み取りだけを許可したもの)
//   TABI_CINEMA_PRICE_ID   … 旅シネマ Plus の価格ID(price_...)
// SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY は Supabase が自動で用意する。
// デプロイ: verify_jwt は false(アプリは公開用キーで呼ぶため。中で Stripe の決済を確かめる)。

const ALLOWED_ORIGINS = ['https://tabi-cinema.github.io'];
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 紛らわしい 0/1/I/O は使わない

function cors(origin: string | null): Record<string, string> {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
    'Vary': 'Origin',
  };
}

function reply(status: number, body: unknown, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(origin), 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function newCode(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => ALPHABET[b % 32]).join(''); // 256は32で割り切れるので偏りなし
  return `TC-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== 'POST') return reply(405, { error: 'method' }, origin);

  const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
  const priceId = Deno.env.get('TABI_CINEMA_PRICE_ID');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!stripeKey || !priceId || !supabaseUrl || !serviceKey) return reply(503, { error: 'not_configured' }, origin);

  let sessionId = '';
  try { sessionId = String((await req.json())?.session_id ?? ''); } catch { /* 下で弾く */ }
  if (!/^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(sessionId)) return reply(400, { error: 'bad_session' }, origin);

  const res = await fetch(
    `https://api.stripe.com/v1/checkout/sessions/${sessionId}?expand[]=line_items`,
    { headers: { Authorization: `Bearer ${stripeKey}` } },
  );
  if (res.status === 404) return reply(404, { error: 'not_found' }, origin);
  if (!res.ok) {
    // 原因を調べられるよう、Stripe の状態コードとエラーの種類だけを返す(キーなどの値は含まない)
    const detail = await res.json().catch(() => ({}));
    console.error('stripe', res.status, detail?.error?.type, detail?.error?.code);
    return reply(502, { error: 'stripe', status: res.status, code: detail?.error?.code ?? detail?.error?.type ?? null }, origin);
  }
  const session = await res.json();

  const paid = session.status === 'complete' && session.payment_status === 'paid';
  const hasPlus = (session.line_items?.data ?? []).some((item: { price?: { id?: string } }) => item.price?.id === priceId);
  if (!paid) return reply(402, { error: 'unpaid' }, origin);
  if (!hasPlus) return reply(400, { error: 'other_product' }, origin);

  const rpc = await fetch(`${supabaseUrl}/rest/v1/rpc/tabi_cinema_issue_license`, {
    method: 'POST',
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      p_session: sessionId, p_code: newCode(),
      p_amount: session.amount_total ?? null, p_currency: session.currency ?? null,
    }),
  });
  if (!rpc.ok) return reply(500, { error: 'issue' }, origin);
  const code = await rpc.json();
  return reply(200, { code }, origin);
});
