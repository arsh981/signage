// SignageGeeks landing content. Injected into #sg-landing on attiregeeks.com/pages/signagegeeks.
(() => {
  const root = document.getElementById('sg-landing');
  if (!root) return;
  const base = 'https://arsh981.github.io/signage/site/';
  const dash = '/pages/signage-dashboard';
  const apk = 'https://attiregeeks.com/apk';
  root.innerHTML = `
  <div class="sg-hero"><div class="sg-wrap">
    <img class="sg-logo" src="${base}logo.png" alt="SignageGeeks: digital signage made simple">
    <h1>Turn any TV into a <em>digital menu board</em> or promo screen</h1>
    <p class="sg-sub">Upload your videos and images, put them in a playlist, and they play on your shop TVs on a loop. Change them from your phone in seconds.</p>
    <a class="sg-cta" href="${dash}#signup">Start 7-day free trial</a><a class="sg-ghost" href="${apk}">⬇ Download the TV app</a>
    <p class="sg-small">No card needed for the trial · Cancel anytime</p>
  </div></div>

  <section><div class="sg-wrap">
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
      <div class="sg-card"><b>Install the app on your TV</b><p>On the TV, open the free <i>Downloader</i> app and type <b>attiregeeks.com/apk</b>. On a phone or computer, just <a href="${apk}">tap here to download</a>.</p><p><b>Android only:</b> works on Android TVs and boxes like Google TV and Fire TV. For Samsung, LG, Roku or Apple TV, plug in an Android box.</p></div>
      <div class="sg-card"><b>Enter the code</b><p>The TV shows a 6-digit code. Add it in your dashboard, pick a playlist, done.</p></div>
    </div>
  </div></section>

  <section id="sg-pricing"><div class="sg-wrap">
    <h2>Simple pricing</h2>
    <div class="sg-price">
      <div class="sg-amt">$15 <span>CAD / screen / month</span></div>
      <div class="sg-amt">$30 <span>CAD / month for 5 screens</span></div>
      <ul>
        <li>Unlimited videos, images &amp; playlists</li>
        <li>1 GB storage per screen</li>
        <li>Offline playback &amp; auto-start</li>
        <li>Online status for every screen</li>
        <li>7-day free trial (up to 2 screens)</li>
        <li>Billed monthly until you cancel</li>
      </ul>
      <a class="sg-cta" href="${dash}#signup">Start free trial</a>
    </div>
  </div></section>

  <section class="sg-faq"><div class="sg-wrap" style="max-width:780px">
    <h2>Questions</h2>
    <details><summary>What TV do I need?</summary><p>Any TV with Android TV or Google TV built in, or any TV with an HDMI port plus a Google TV Streamer, Fire TV Stick or Android TV box.</p></details>
    <details><summary>Can I make my ads in Canva?</summary><p>Yes. Download your Canva design as MP4 (video) or PNG (image) and upload it to your dashboard.</p></details>
    <details><summary>How do I pay?</summary><p>After your trial, subscribe in the Billing tab of your dashboard. Choose how many screens you need, and checkout is through our secure shop.</p></details>
    <details><summary>Can I cancel?</summary><p>Yes, anytime. Your screens keep working until the end of the month you paid for.</p></details>
  </div></section>

  <div class="sg-band"><div class="sg-wrap">
    <h2>Ready to light up your screens?</h2>
    <a class="sg-cta" href="${dash}#signup">Start 7-day free trial</a>
    <p class="sg-small">Already have an account? <a href="${dash}" style="color:#9ab8ff">Sign in</a></p>
  </div></div>`;
})();
