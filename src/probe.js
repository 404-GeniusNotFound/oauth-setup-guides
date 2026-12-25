import { postForm } from "./reader.js";

// Error codes a token endpoint must use (RFC 6749, section 5.2).
const OAUTH_ERROR = /^(invalid_client|invalid_grant|invalid_request|unauthorized_client|unsupported_grant_type|invalid_scope)\b/;
const FORM = { grant_type: "authorization_code", code: "made-up-code", client_id: "made-up-client", client_secret: "made-up-secret", redirect_uri: "https://example.com/callback" };

/** What a provider's answer to a made-up client shows. Returns null if it proves nothing. */
export function readAnswer(status, body) {
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  if (status >= 500 || status === 404 || !data || typeof data !== "object") return null;
  // Some providers report errors with HTTP 200, so there the message has to name the client.
  if (status < 400 && !(typeof data.errorMessage === "string" && /client_id|client_secret/i.test(data.errorMessage))) return null;
  const code = typeof data.error === "string" ? data.error : "";
  if (!OAUTH_ERROR.test(code) && !("client_id" in data) && status >= 400) return null;
  const detail = [data.error_description, data.reason, data.errorMessage, data.message].find((x) => typeof x === "string") ?? (code ? "" : JSON.stringify(data));
  const said = [code, detail.replace(/\s*(Trace ID|Correlation ID|Timestamp|request_id):?[\s\S]*$/i, "")].filter(Boolean).join(": ").slice(0, 160);
  return { said, pkce: /code_verifier|code_challenge|pkce/i.test(body) };
}

/**
 * Try the token URL once with a made-up client. Needs no account and creates nothing at the provider.
 * It shows that the URL is a live OAuth endpoint and what a wrong client looks like there. It is not a setup test.
 */
export async function probeToken(guide, { send = postForm, signal } = {}) {
  const { tokenUrl, endpointsEvidence } = guide.setup;
  // Only an address that was found on a page the provider published.
  if (!tokenUrl || endpointsEvidence.status === "uncertain") return null;
  const url = tokenUrl.replace(/^(https:\/\/login\.microsoftonline\.com\/)\{[^}]+\}/, "$1common");
  if (!/^https:\/\//.test(url) || /[{}<>]/.test(url)) return null;
  const answer = await send(url, FORM, signal).catch(() => null);
  const seen = answer && readAnswer(answer.status, answer.body);
  if (!seen) return null;
  return {
    what: `Sent a made-up client to ${url.replace("https://", "")}`,
    result: `HTTP ${answer.status}, "${seen.said}". The token URL is live and checks what it is sent.${seen.pkce ? " It asked for a PKCE code_verifier, so plan to use PKCE." : ""}`,
    date: new Date().toISOString().slice(0, 10),
    confirms: "tokenUrl",
  };
}
