// Screen and package counters in the SignageGeeks price list.
// Plans are paid in the dashboard's Billing tab, so the buttons just start an account.
const PLANS = {
  single: { price: 15, unit: (n) => (n === 1 ? 'screen' : 'screens') },
  pack5: { price: 50, unit: (n) => `${n === 1 ? 'package' : 'packages'}, ${n * 5} screens` },
};
document.querySelectorAll('.offer').forEach((card) => {
  const plan = PLANS[card.dataset.plan];
  const [minus, plus] = card.querySelectorAll('.qty button');
  let n = 1;
  const show = () => {
    card.querySelector('.n').textContent = n;
    card.querySelector('.unit').textContent = plan.unit(n);
    card.querySelector('.total').textContent = `$${plan.price * n} CAD every month`;
    minus.disabled = n <= 1;
    plus.disabled = n >= 50;
  };
  minus.onclick = () => { n--; show(); };
  plus.onclick = () => { n++; show(); };
  show();
});
document.getElementById('y').textContent = new Date().getFullYear();
