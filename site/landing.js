// SignageGeeks landing content. Injected into #sg-landing on attiregeeks.com/pages/signagegeeks.
(() => {
  const root = document.getElementById('sg-landing');
  if (!root) return;
  const base = 'https://arsh981.github.io/signage/site/';
  const dash = '/pages/signage-dashboard';
  const apk = 'https://attiregeeks.com/apk';
  root.innerHTML = `
  <nav class="sg-nav"><div class="sg-wrap">
    <a class="sg-brand" href="#sg-top"><img src="${base}icon.png" alt="">SignageGeeks</a>
    <div class="sg-links"><a href="#sg-features">Features</a><a href="#sg-pricing">Pricing</a><a href="#sg-faq">Questions</a></div>
    <div class="sg-actions"><a class="sg-signin" href="${dash}">Sign in</a><a class="sg-cta sg-cta-sm" href="${dash}#signup">Free trial</a></div>
  </div></nav>
  <div class="sg-hero" id="sg-top"><div class="sg-wrap">
    <img class="sg-logo" src="${base}logo.png" alt="SignageGeeks: digital signage made simple">
    <h1>Turn any TV into a <em>digital menu board</em> or promo screen</h1>
    <p class="sg-sub">Upload your videos and images, put them in a playlist, and they play on your shop TVs on a loop. Change them from your phone in seconds.</p>
    <a class="sg-cta" href="${dash}#signup">Start 7-day free trial</a><a class="sg-ghost" href="${apk}">⬇ Download the TV app</a>
    <p class="sg-small">No card needed for the trial · Cancel anytime</p>
  </div></div>

  <section id="sg-features"><div class="sg-wrap">
    <h2>Everything a small business needs</h2>
    <div class="sg-grid">
      <div class="sg-card"><span class="sg-ic">🎬</span><b>Videos &amp; images</b><p>MP4 videos and JPG/PNG posters. Choose how long each image shows.</p></div>
      <div class="sg-card"><span class="sg-ic">📺</span><b>Works on any Android TV</b><p>Google TV, Fire TV, Android TV boxes, smart TVs and tablets.</p></div>
      <div class="sg-card"><span class="sg-ic">📶</span><b>Keeps playing offline</b><p>Videos are saved on the TV. Internet down? Your screen keeps playing.</p></div>
      <div class="sg-card"><span class="sg-ic">⚡</span><b>Starts by itself</b><p>After a power cut the TV opens SignageGeeks and plays automatically.</p></div>
      <div class="sg-card"><span class="sg-ic">🟢</span><b>Live status</b><p>See which screens are online from your dashboard.</p></div>
      <div class="sg-card"><span class="sg-ic">🔢</span><b>Easy 6-digit pairing</b><p>The TV shows a code. Type it in the dashboard and you’re live.</p></div>
    </div>
  </div></section>

  <section><div class="sg-wrap">
    <h2>Up and running in 3 steps</h2>
    <div class="sg-grid sg-steps">
      <div class="sg-card"><b>Create your account</b><p>Sign up free and upload your videos and images.</p></div>
      <div class="sg-card"><b>Install the app on your TV</b><p>On the TV, open the free <i>Downloader</i> app and type <b>attiregeeks.com/apk</b>. On a phone or computer, just <a href="${apk}">tap here to download</a>.</p><p><span class="sg-note">Android only:</span> works on Android TVs and boxes like Google TV and Fire TV. For Samsung, LG, Roku or Apple TV, plug in an Android box.</p></div>
      <div class="sg-card"><b>Enter the code</b><p>The TV shows a 6-digit code. Add it in your dashboard, pick a playlist, done.</p></div>
    </div>
  </div></section>

  <section id="sg-pricing"><div class="sg-wrap">
    <h2>Simple pricing</h2>
    <p class="sg-small" style="text-align:center;margin:-8px 0 22px">Billed monthly until you cancel · No shipping · Cancel anytime</p>
    <div class="sg-plans">
      <div class="sg-price" data-plan="single">
        <h3>Per screen</h3>
        <div class="sg-amt">$15 <span>CAD / screen / month</span></div>
        <div class="sg-qty"><button type="button" class="sg-minus" aria-label="Fewer">−</button><b class="sg-n">1</b><button type="button" class="sg-plus" aria-label="More">+</button><span class="sg-qlabel">screen</span></div>
        <p class="sg-total">$15 CAD every month</p>
        <button type="button" class="sg-cta sg-buy">Buy now</button>
      </div>
      <div class="sg-price sg-best" data-plan="pack5">
        <span class="sg-badge">Best value</span>
        <h3>5-screen package</h3>
        <div class="sg-amt">$30 <span>CAD / month for 5 screens</span></div>
        <div class="sg-qty"><button type="button" class="sg-minus" aria-label="Fewer">−</button><b class="sg-n">1</b><button type="button" class="sg-plus" aria-label="More">+</button><span class="sg-qlabel">package = 5 screens</span></div>
        <p class="sg-total">$30 CAD every month</p>
        <button type="button" class="sg-cta sg-buy">Buy now</button>
      </div>
    </div>
    <ul class="sg-incl">
      <li>Unlimited videos, images &amp; playlists</li>
      <li>1 GB storage per screen</li>
      <li>Offline playback &amp; auto-start</li>
      <li>Online status for every screen</li>
    </ul>
    <p class="sg-small" style="text-align:center">After paying, <a href="${dash}#signup" style="color:#9ab8ff">create your account</a> with the <b>same email</b> you used at checkout. Your screens turn on automatically.</p>
    <p style="text-align:center;margin-top:18px">Not sure yet? <a class="sg-ghost" style="margin-left:6px" href="${dash}#signup">Start 7-day free trial (up to 2 screens)</a></p>
    <p class="sg-err" style="text-align:center;color:#ff8a8a"></p>
  </div></section>

  <section class="sg-faq" id="sg-faq"><div class="sg-wrap" style="max-width:780px">
    <h2>Questions</h2>
    <details><summary>What TV do I need?</summary><p>Any TV with Android TV or Google TV built in, or any TV with an HDMI port plus a Google TV Streamer, Fire TV Stick or Android TV box.</p></details>
    <details><summary>Can I make my ads in Canva?</summary><p>Yes. Download your Canva design as MP4 (video) or PNG (image) and upload it to your dashboard.</p></details>
    <details><summary>How do I pay?</summary><p>Click Buy now on this page, or later in the Billing tab of your dashboard. Pick $15 per screen or the $30 5-screen package. You're billed monthly through our secure shop until you cancel, with no shipping charges.</p></details>
    <details><summary>Can I cancel?</summary><p>Yes, anytime. Your screens keep working until the end of the month you paid for.</p></details>
  </div></section>

  <div class="sg-band"><div class="sg-wrap">
    <h2>Ready to light up your screens?</h2>
    <a class="sg-cta" href="${dash}#signup">Start 7-day free trial</a>
    <p class="sg-small">Already have an account? <a href="${dash}" style="color:#9ab8ff">Sign in</a></p>
  </div></div>`;

  // On this page the AttireGeeks header's account icon opens SignageGeeks sign-in (not the clothing shop account).
  document.querySelectorAll('a.header__icon--account, a.menu-drawer__account').forEach((a) => {
    a.href = dash;
    a.title = 'SignageGeeks sign in';
    a.setAttribute('aria-label', 'SignageGeeks sign in');
    a.querySelectorAll('.visually-hidden').forEach((s) => (s.textContent = 'SignageGeeks sign in'));
    if (a.classList.contains('menu-drawer__account')) a.lastChild && (a.lastChild.textContent = ' SignageGeeks sign in');
  });

  // ---------- Buy now: monthly subscription via the AttireGeeks shop cart ----------
  const PLANS = {
    single: { handle: 'signagegeeks-1-screen-monthly', price: 15, unit: (n) => n === 1 ? 'screen' : 'screens' },
    pack5: { handle: 'signagegeeks-5-screen-package-monthly', price: 30, unit: (n) => (n === 1 ? 'package' : 'packages') + ' = ' + n * 5 + ' screens' },
  };
  const err = root.querySelector('.sg-err');
  root.querySelectorAll('.sg-price[data-plan]').forEach((card) => {
    const plan = PLANS[card.dataset.plan];
    let n = 1;
    const show = () => {
      card.querySelector('.sg-n').textContent = n;
      card.querySelector('.sg-qlabel').textContent = plan.unit(n);
      card.querySelector('.sg-total').textContent = '$' + plan.price * n + ' CAD every month';
      card.querySelector('.sg-minus').disabled = n <= 1;
    };
    card.querySelector('.sg-minus').onclick = () => { n = Math.max(1, n - 1); show(); };
    card.querySelector('.sg-plus').onclick = () => { n = Math.min(50, n + 1); show(); };
    const btn = card.querySelector('.sg-buy');
    btn.onclick = async () => {
      err.textContent = ''; btn.disabled = true; btn.textContent = 'Opening checkout…';
      try {
        const prod = await fetch('/products/' + plan.handle + '.js').then((r) => (r.ok ? r.json() : null));
        if (!prod) throw new Error('This plan is not available right now. Please try again soon.');
        const variant = prod.variants.find((v) => v.available) || prod.variants[0];
        const sp = (prod.selling_plan_groups || []).flatMap((g) => g.selling_plans || []);
        const monthly = sp.find((s) => /month/i.test(s.name)) || sp[0];
        if (!monthly) throw new Error('Monthly billing is not available right now. Please try again soon.');
        await fetch('/cart/clear.js', { method: 'POST' });
        const add = await fetch('/cart/add.js', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: [{ id: variant.id, quantity: n, selling_plan: monthly.id }] }) });
        if (!add.ok) throw new Error('Could not start checkout. Please try again.');
        location.href = '/checkout';
      } catch (e) { err.textContent = e.message; btn.disabled = false; btn.textContent = 'Buy now'; }
    };
    show();
  });
})();
