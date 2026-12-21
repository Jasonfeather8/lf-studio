export const DEFAULT_FROM = "onboarding@resend.dev";

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  from?: string;
}

export type SendEmailError = "NOT_CONFIGURED" | "UNAVAILABLE" | "REJECTED";
export type SendEmailResult = { ok: true } | { ok: false; error: SendEmailError };

export const sendEmail = async (input: SendEmailInput): Promise<SendEmailResult> => {
  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  if (!resendApiKey) {
    console.error("[email] Resend API key is not configured");
    return { ok: false, error: "NOT_CONFIGURED" };
  }

  const body = {
    from: input.from ?? DEFAULT_FROM,
    to: input.to,
    subject: input.subject,
    html: input.html,
  };

  let resendResponse: Response;
  try {
    resendResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  } catch {
    console.error("[email] Resend request failed");
    return { ok: false, error: "UNAVAILABLE" };
  }

  if (!resendResponse.ok) {
    console.error("[email] Resend rejected request", { status: resendResponse.status });
    return { ok: false, error: "REJECTED" };
  }

  return { ok: true };
};
