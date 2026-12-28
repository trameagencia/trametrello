"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { buttonPrimary, inputBase } from "@/components/ui";

export function PasswordForm() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) return setState({ ok: false, message: "Use pelo menos 8 caracteres." });
    if (password !== confirm) return setState({ ok: false, message: "As duas senhas não são iguais." });
    setPending(true);
    const { error } = await createClient().auth.updateUser({ password });
    setPending(false);
    if (!error) {
      setPassword("");
      setConfirm("");
      return setState({ ok: true, message: "Senha salva. Da próxima vez, entre com o seu e-mail e essa senha." });
    }
    const message =
      error.code === "same_password"
        ? "Essa já é a sua senha atual."
        : error.code === "weak_password"
          ? "Senha fraca. Use uma senha maior, misturando letras e números."
          : error.code === "reauthentication_needed"
            ? "Por segurança, saia e entre de novo antes de trocar a senha."
            : "Não foi possível salvar a senha. Tente de novo.";
    setState({ ok: false, message });
  }

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-3 rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.06),0_0_0_0.5px_rgba(0,0,0,0.05)]"
    >
      <h2 className="text-[17px] font-semibold tracking-tight text-ink">Senha de acesso</h2>
      <p className="text-sm text-ink-2">Crie ou troque a senha para entrar sem depender do link por e-mail.</p>
      <input
        type="password"
        autoComplete="new-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Nova senha (mínimo 8 caracteres)"
        className={`${inputBase} w-full`}
      />
      <input
        type="password"
        autoComplete="new-password"
        required
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        placeholder="Repita a nova senha"
        className={`${inputBase} w-full`}
      />
      <button disabled={pending} className={`${buttonPrimary} w-full py-2.5`}>
        {pending ? "Salvando…" : "Salvar senha"}
      </button>
      {state && <p className={`text-sm ${state.ok ? "text-[#1a7f37]" : "text-[#d70015]"}`}>{state.message}</p>}
    </form>
  );
}
