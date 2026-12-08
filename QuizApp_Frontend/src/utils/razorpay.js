// Razorpay's payment window. Its script is only downloaded when someone pays.
const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';
let loading = null;

function loadScript() {
  if (window.Razorpay) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      loading = null; // the next click tries again
      reject(new Error('Could not load the payment window. Check your connection (or ad blocker) and try again.'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

// Opens the window; resolves when it closes: true if the browser saw a payment succeed.
// Only a hint: the server checks with Razorpay itself.
export async function openCheckout({ orderId, amount, currency, keyId, planName }, user) {
  await loadScript();
  return new Promise((resolve) => {
    new window.Razorpay({
      key: keyId,
      order_id: orderId,
      amount,
      currency,
      name: 'Quizora',
      description: `Quizora ${planName}`,
      prefill: { name: user?.name, email: user?.email },
      theme: { color: '#059669' },
      handler: () => resolve(true),
      modal: { ondismiss: () => resolve(false) },
    }).open();
  });
}
