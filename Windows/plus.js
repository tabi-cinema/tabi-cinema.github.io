'use strict';
// 旅シネマ Plus(買い切り)と広告枠の土台。
// ・購入すると「購入コード」(TC-XXXX-XXXX-XXXX)が出る。ログインはなく、コードを入れた端末・ブラウザで Plus が有効になる。
// ・Plus の中身: 広告を出さない/新しいテンプレート(テンプレートは追加しだい tabiPlus.active() で切り替える)。
// ・販売を始めるまでは PLUS_CONFIG.enabled=false のまま。購入コードを持っている人(テスト用を含む)だけに入口を出す。
// ・広告は AD_CONFIG.client を入れるまで何もしない。入れるときは index.html のコンテンツセキュリティポリシーも広げる。
const PLUS_CONFIG = {
  enabled: false,          // 販売開始で true にする
  checkoutUrl: '',         // Stripe の Payment Link(成功後の戻り先は app/?plus_session={CHECKOUT_SESSION_ID})
  priceLabel: '480円(税込)・買い切り',
};
const AD_CONFIG = {
  client: '',              // AdSense の審査に通ったら ca-pub-... を入れる
  slots: {history: '', guide: ''},
};
window.tabiPlus = (() => {
  const API = 'https://cwulnisorrucpmglwjtr.supabase.co';
  const KEY = 'sb_publishable_fa9614S8fN0fiTlZqKz3gQ_uZKQsv-L'; // 公開用のキー(購入コードの確認関数だけを呼ぶ)
  const STORE = 'tc_plus';
  const RECHECK_DAYS = 7;
  const listeners = [];
  const byId = id => document.getElementById(id);

  function normalize(text) {
    const v = String(text || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
    if (!/^TC[2-9A-HJ-NP-Z]{12}$/.test(v)) return '';
    return 'TC-' + v.slice(2, 6) + '-' + v.slice(6, 10) + '-' + v.slice(10, 14);
  }
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
      return saved && normalize(saved.code) ? saved : null;
    } catch { return null; }
  }
  function save(code) {
    try { localStorage.setItem(STORE, JSON.stringify({code, checkedAt: Date.now()})); } catch {}
    changed();
  }
  function clear() {
    try { localStorage.removeItem(STORE); } catch {}
    changed();
  }
  const active = () => !!load();
  function changed() {
    render();
    for (const fn of listeners) { try { fn(active()); } catch {} }
  }
  async function check(code) {
    const res = await fetch(API + '/rest/v1/rpc/tabi_cinema_check_license', {
      method: 'POST',
      headers: {apikey: KEY, 'Content-Type': 'application/json'},
      body: JSON.stringify({p_code: code}),
    });
    if (!res.ok) throw new Error('check ' + res.status);
    return (await res.json()) === true;
  }
  async function claim(sessionId) {
    const res = await fetch(API + '/functions/v1/tabi-cinema-claim', {
      method: 'POST',
      headers: {apikey: KEY, 'Content-Type': 'application/json'},
      body: JSON.stringify({session_id: sessionId}),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !normalize(body.code)) throw new Error(body.error || ('claim ' + res.status));
    return normalize(body.code);
  }

  // 画面
  function status(text) { byId('plusStatus').textContent = text; }
  function render() {
    const saved = load();
    const entry = byId('openPlus');
    if (entry) {
      entry.hidden = !(PLUS_CONFIG.enabled || saved);
      entry.textContent = saved ? '旅シネマ Plus(有効)' : '旅シネマ Plus';
    }
    if (!byId('plus')) return;
    byId('plusPrice').textContent = PLUS_CONFIG.priceLabel;
    byId('plusBuy').hidden = !!saved || !(PLUS_CONFIG.enabled && PLUS_CONFIG.checkoutUrl);
    if (PLUS_CONFIG.checkoutUrl) byId('plusBuy').href = PLUS_CONFIG.checkoutUrl;
    byId('plusSoon').hidden = !!saved || !!(PLUS_CONFIG.enabled && PLUS_CONFIG.checkoutUrl);
    byId('plusActive').hidden = !saved;
    byId('plusRedeem').hidden = !!saved;
    if (saved) byId('plusCode').textContent = saved.code;
    renderAds();
  }
  function open(message) {
    render();
    show('plus');
    status(message || '');
  }

  async function redeem() {
    const code = normalize(byId('plusInput').value);
    if (!code) { status('購入コードは「TC-」で始まる12文字(例: TC-ABCD-2345-EFGH)です。'); return; }
    byId('plusApply').disabled = true;
    status('確認しています…');
    try {
      if (await check(code)) {
        byId('plusInput').value = '';
        save(code);
        status('旅シネマ Plus が有効になりました。');
      } else {
        status('この購入コードは使えません。入力に誤りがないか確かめてください。');
      }
    } catch {
      status('確認できませんでした。通信できる場所で、もう一度お試しください。');
    } finally {
      byId('plusApply').disabled = false;
    }
  }

  // Stripe の決済から戻ってきたとき(app/?plus_session=cs_...)
  async function returnFromCheckout() {
    const params = new URLSearchParams(location.search);
    const sessionId = params.get('plus_session');
    if (!sessionId) return;
    params.delete('plus_session');
    try { history.replaceState(history.state, '', location.pathname + (params.toString() ? '?' + params : '') + location.hash); } catch {}
    open('ご購入ありがとうございます。購入コードを発行しています…');
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const code = await claim(sessionId);
        save(code);
        status('ご購入ありがとうございます。下の購入コードを控えておいてください(スクリーンショットでもかまいません)。');
        return;
      } catch (error) {
        if (String(error.message) === 'unpaid' && attempt < 2) { await new Promise(r => setTimeout(r, 2500)); continue; }
        break;
      }
    }
    status('購入コードを発行できませんでした。通信できる場所で、決済完了のページからもう一度アプリを開いてください。解決しない場合は公式サイトのお問い合わせからお知らせください(決済のメールに書かれた番号以外の個人情報は書かないでください)。');
  }

  // 前回の確認から日がたったら、コードが取り消されていないか確かめる(通信できないときはそのまま使える)
  async function recheck() {
    const saved = load();
    if (!saved || Date.now() - (saved.checkedAt || 0) < RECHECK_DAYS * 864e5) return;
    try {
      if (await check(saved.code)) save(saved.code);
      else clear();
    } catch {}
  }

  // 広告枠: AdSense の設定を入れるまでは何も出さない。Plus の人には出さない。
  let adScript;
  function renderAds() {
    const on = !!AD_CONFIG.client && !active();
    for (const slot of document.querySelectorAll('.ad-slot')) {
      const unit = AD_CONFIG.slots[slot.dataset.ad];
      slot.hidden = !(on && unit);
      if (slot.hidden || slot.dataset.filled) continue;
      if (!adScript) {
        adScript = document.createElement('script');
        adScript.async = true;
        adScript.crossOrigin = 'anonymous';
        adScript.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(AD_CONFIG.client);
        document.head.append(adScript);
      }
      const ins = document.createElement('ins');
      ins.className = 'adsbygoogle';
      ins.style.display = 'block';
      ins.dataset.adClient = AD_CONFIG.client;
      ins.dataset.adSlot = unit;
      ins.dataset.adFormat = 'auto';
      ins.dataset.fullWidthResponsive = 'true';
      slot.append(ins);
      slot.dataset.filled = '1';
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch {}
    }
  }

  function init() {
    byId('openPlus')?.addEventListener('click', () => open());
    byId('plusApply')?.addEventListener('click', redeem);
    byId('plusInput')?.addEventListener('keydown', event => { if (event.key === 'Enter') redeem(); });
    byId('plusCopy')?.addEventListener('click', async () => {
      const saved = load();
      if (!saved) return;
      try { await navigator.clipboard.writeText(saved.code); status('購入コードをコピーしました。'); }
      catch { status('コピーできませんでした。コードを書き写してください。'); }
    });
    byId('plusRemove')?.addEventListener('click', () => {
      clear();
      status('この端末では Plus を解除しました。購入コードを入力すれば、また使えます。');
    });
    render();
    returnFromCheckout();
    recheck();
  }
  init();
  return {active, salesOpen: () => PLUS_CONFIG.enabled, onChange: fn => listeners.push(fn), normalize};
})();
