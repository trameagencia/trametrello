"use client";

import Image from "next/image";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { buttonPrimary, inputBase } from "@/components/ui";

/** Destino depois do login (?next=/b/...), só caminhos internos. */
function nextPath() {
  const next = new URLSearchParams(window.location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

/** Traduz os erros do Supabase Auth para uma frase que diga o que fazer. */
function errorMessage(error: { code?: string; status?: number; message?: string }) {
  switch (error.code) {
    case "over_email_send_rate_limit":
      return "O limite de e-mails de acesso por hora foi atingido. Entre com a sua senha ou tente o link de novo em cerca de 1 hora.";
    case "over_request_rate_limit":
      return "Muitas tentativas seguidas. Espere alguns minutos e tente de novo.";
    case "email_address_not_authorized":
      return "O sistema ainda não consegue mandar e-mail para esse endereço. Entre com senha ou peça acesso à TRAME.";
    case "invalid_credentials":
      return "E-mail ou senha incorretos. Se você nunca criou uma senha, peça uma à TRAME ou entre pelo link.";
    case "email_not_confirmed":
      return "Esse e-mail ainda não foi confirmado. Peça à TRAME para liberar o seu acesso.";
  }
  if (error.status === 429) return "Muitas tentativas. Espere alguns minutos e tente de novo.";
  return "Não foi possível entrar agora. Confira o e-mail e tente de novo.";
}

export function LoginForm({ linkError }: { linkError: boolean }) {
  const [mode, setMode] = useState<"password" | "link">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState(
    linkError ? "Esse link expirou ou já foi usado (só o último link enviado vale). Entre com a senha ou peça outro link." : "",
  );

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("sending");
    setError("");
    const supabase = createClient();
    if (mode === "password") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setError(errorMessage(error));
        setStatus("idle");
        return;
      }
      window.location.assign(nextPath());
      return;
    }
    const next = nextPath();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback${next === "/" ? "" : `?next=${encodeURIComponent(next)}`}`,
      },
    });
    if (error) {
      setError(errorMessage(error));
      setStatus("idle");
    } else {
      setStatus("sent");
    }
  }

  function switchMode(m: "password" | "link") {
    setMode(m);
    setError("");
    setStatus("idle");
  }

  const tab = (active: boolean) =>
    `flex-1 rounded-full px-3 py-1.5 text-sm transition ${active ? "bg-white font-medium text-ink shadow-sm" : "text-ink-2 hover:text-ink"}`;

  return (
    <main className="flex min-h-screen flex-col bg-trame">
      <div className="flex flex-1 items-center justify-center px-4">
        <div className="w-full max-w-sm">
          <Image src="/trame-logo.png" alt="TRAME" width={308} height={67} priority className="mx-auto h-10 w-auto" />
          <div className="mt-10 rounded-3xl bg-white/90 p-8 shadow-[0_20px_60px_rgba(0,0,0,0.12)] backdrop-blur">
            <h1 className="text-[22px] font-semibold tracking-tight text-ink">Entrar</h1>
            <div className="mt-4 flex gap-1 rounded-full bg-black/[0.05] p-1">
              <button type="button" className={tab(mode === "password")} onClick={() => switchMode("password")}>
                Com senha
              </button>
              <button type="button" className={tab(mode === "link")} onClick={() => switchMode("link")}>
                Link por e-mail
              </button>
            </div>
            {status === "sent" ? (
              <p className="mt-6 rounded-2xl bg-[#34c759]/12 p-4 text-[15px] text-[#1a7f37]">
                Pronto! Abra o link que enviamos para <strong>{email}</strong>. Só o último link enviado funciona.
              </p>
            ) : (
              <form onSubmit={onSubmit} className="mt-5 space-y-3">
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="voce@empresa.com.br"
                  className={`${inputBase} w-full`}
                />
                {mode === "password" && (
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Senha"
                    className={`${inputBase} w-full`}
                  />
                )}
                <button disabled={status === "sending"} className={`${buttonPrimary} w-full py-2.5`}>
                  {status === "sending" ? "Aguarde…" : mode === "password" ? "Entrar" : "Receber link de acesso"}
                </button>
                {error && <p className="text-sm text-[#d70015]">{error}</p>}
                <p className="text-xs text-ink-3">
                  {mode === "password"
                    ? "Sem senha ainda? Entre pelo link por e-mail e crie a sua em “Minha conta”, ou peça uma à TRAME."
                    : "O link chega em poucos minutos. Peça só uma vez: cada novo pedido invalida o anterior."}
                </p>
              </form>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
