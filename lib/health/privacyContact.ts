// Inbound only: never infer an outbound identity or reveal the forwarding destination.
export function privacyContact(env: NodeJS.ProcessEnv = process.env) {
  return env.PRIVACY_INBOX_VERIFIED === "true" ? "privacy@ahhway.com" : null;
}
