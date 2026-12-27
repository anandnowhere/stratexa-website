/* Public runtime configuration. Never put secrets in this file.
   Razorpay key ID and Google OAuth client ID are public identifiers;
   all verification happens on the OVH backend. */
window.STRATEXA_CONFIG = Object.freeze({
  apiBase: "https://api.stratexa.in",
  liveFeedUrls: [
    "https://dashboard.stratexa.in/api/status",
    "https://anand.stratexa.in/api/status" // legacy fallback; retire after OVH cutover
  ],
  googleClientId: "820463101505-lbk0g5bk9v8489ub9fdlv8sj243skt16.apps.googleusercontent.com",
  razorpayKeyId: "rzp_test_TwLmMkL5i6ynm5",
  supportEmail: "hello@stratexa.in"
});
