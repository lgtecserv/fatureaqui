import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

interface SendDocumentEmailPayload {
  toEmail: string;
  toName?: string;
  subject?: string;
  message?: string;
  documentNumber?: string;
  documentType?: string;
  companyName?: string;
  companyEmail?: string;
  companyPhone?: string;
  companyLogoUrl?: string;
  totalAmount?: string;
  attachmentBase64: string;
  attachmentFilename: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Sessão inválida ou token em falta." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    if (supabaseUrl && supabaseAnonKey) {
      const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const {
        data: { user },
        error: authError,
      } = await supabaseClient.auth.getUser();
      if (authError || !user) {
        return new Response(JSON.stringify({ error: "Não autorizado. Faça login novamente." }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!resendApiKey) {
      throw new Error("RESEND_API_KEY não configurada nos Secrets do Supabase.");
    }

    const payload: SendDocumentEmailPayload = await req.json();
    const toEmail = payload.toEmail?.trim();

    if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
      return new Response(JSON.stringify({ error: "Endereço de email de destino inválido." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const rawBase64 = payload.attachmentBase64 || "";
    const cleanBase64 = rawBase64.includes(",") ? rawBase64.split(",")[1] : rawBase64;
    if (!cleanBase64) {
      return new Response(JSON.stringify({ error: "Ficheiro PDF em anexo vazio ou inválido." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const docType = payload.documentType?.trim() || "Documento";
    const docNum = payload.documentNumber?.trim() || "";
    const companyName = payload.companyName?.trim() || "FatureAqui";
    const toName = payload.toName?.trim() || "Prezado(a) Cliente";
    const safeFilename = (payload.attachmentFilename?.trim() || "documento.pdf").replace(/[^\w.\-() ]+/g, "_");
    const subject =
      payload.subject?.trim() ||
      `${docType}${docNum ? ` ${docNum}` : ""} — ${companyName}`;

    const customMessageHtml = payload.message?.trim()
      ? `<p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.6; white-space: pre-line;">${escapeHtml(
          payload.message.trim()
        )}</p>`
      : "";

    const totalBadgeHtml = payload.totalAmount
      ? `<div style="margin: 18px 0; padding: 14px 16px; background-color: #FFF7ED; border: 1px solid #FED7AA; border-radius: 10px;">
          <span style="display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #9A3412; font-weight: 700;">Valor Total do Documento</span>
          <span style="display: block; margin-top: 4px; font-size: 20px; font-weight: 800; color: #EA580C;">${escapeHtml(
            payload.totalAmount
          )}</span>
        </div>`
      : "";

    const logoBlockHtml = payload.companyLogoUrl
      ? `<img src="${escapeHtml(payload.companyLogoUrl)}" alt="${escapeHtml(
          companyName
        )}" style="max-height: 44px; max-width: 180px; width: auto; height: auto; display: block; margin: 0 auto 12px;" />`
      : `<img src="https://www.fatureaqui.com/logo.png" alt="FatureAqui" style="max-height: 36px; width: auto; height: auto; display: block; margin: 0 auto 12px;" />`;

    const htmlBody = `<!doctype html>
<html lang="pt">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F3F4F6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #F3F4F6; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 14px; overflow: hidden; border: 1px solid #E5E7EB;">
          <tr>
            <td style="padding: 28px 32px 20px; text-align: center; background-color: #FFFFFF; border-bottom: 1px solid #F3F4F6;">
              ${logoBlockHtml}
              <h1 style="margin: 0; font-size: 20px; font-weight: 700; color: #111827;">
                ${escapeHtml(docType)}${docNum ? ` <span style="color: #EA580C;">${escapeHtml(docNum)}</span>` : ""}
              </h1>
              <p style="margin: 6px 0 0; font-size: 13px; color: #6B7280;">
                Emitido por <strong>${escapeHtml(companyName)}</strong>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 32px;">
              <p style="margin: 0 0 16px; color: #111827; font-size: 15px; line-height: 1.6;">
                Olá, <strong>${escapeHtml(toName)}</strong>,
              </p>
              <p style="margin: 0 0 16px; color: #374151; font-size: 15px; line-height: 1.6;">
                Enviamos em anexo o documento <strong>${escapeHtml(docType)}${
      docNum ? ` ${escapeHtml(docNum)}` : ""
    }</strong> emitido por <strong>${escapeHtml(companyName)}</strong> em formato PDF.
              </p>
              ${customMessageHtml}
              ${totalBadgeHtml}
              <p style="margin: 16px 0 0; color: #4B5563; font-size: 13px; line-height: 1.6;">
                Caso tenha alguma dúvida sobre este documento, responda diretamente a este email${
                  payload.companyPhone ? ` ou contacte-nos pelo telefone ${escapeHtml(payload.companyPhone)}` : ""
                }.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 18px 32px; background-color: #F9FAFB; border-top: 1px solid #F3F4F6; text-align: center;">
              <p style="margin: 0; font-size: 12px; color: #6B7280;">
                <strong>${escapeHtml(companyName)}</strong>${
      payload.companyEmail ? ` &middot; ${escapeHtml(payload.companyEmail)}` : ""
    }
              </p>
              <p style="margin: 6px 0 0; font-size: 11px; color: #9CA3AF;">
                Enviado com segurança através da plataforma FatureAqui
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const fromName = companyName.replace(/[<>"]/g, "").trim() || "FatureAqui";
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resendApiKey}`,
      },
      body: JSON.stringify({
        from: `${fromName} via FatureAqui <suporte@fatureaqui.com>`,
        reply_to: payload.companyEmail?.trim() || "contato@lgtecserv.com",
        to: [toEmail],
        subject,
        html: htmlBody,
        attachments: [
          {
            filename: safeFilename.endsWith(".pdf") ? safeFilename : `${safeFilename}.pdf`,
            content: cleanBase64,
          },
        ],
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || data.error?.message || "Erro ao enviar email via Resend");
    }

    return new Response(JSON.stringify({ success: true, id: data.id, sentTo: toEmail }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    console.error("send-document-email error:", errMsg);
    return new Response(JSON.stringify({ error: errMsg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
