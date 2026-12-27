/* Public runtime configuration. Never put secrets in this file.
   Razorpay key ID and Google OAuth client ID are public identifiers;
   all verification happens on the OVH backend. */
window.STRATEXA_CONFIG = Object.freeze({
  apiBase: "https://api.stratexa.in",
  liveFeedUrls: [
    "https://dashboard.stratexa.in/api/status",
    "https://anand.stratexa.in/api/status" // legacy fallback; retire after OVH cutover
  ],
  googleClientId: "",
  razorpayKeyId: "",
  supportEmail: "hello@stratexa.in"
});
