"use server";

import { createClient as createAdminClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient, requireProfile } from "@/lib/supabase/server";
import { supabaseUrl } from "@/lib/supabase/env";

export type InviteState = { message: string; ok: boolean } | null;

export async function inviteMember(boardId: string, _prev: InviteState, formData: FormData): Promise<InviteState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const kind = formData.get("kind") === "team" ? "team" : "client";
  const access = kind === "team" ? "edit" : String(formData.get("access") ?? "comment");
  const password = String(formData.get("password") ?? "");
  if (!email) return { ok: false, message: "Informe um e-mail." };
  if (password && password.length < 8) return { ok: false, message: "A senha provisória precisa ter pelo menos 8 caracteres." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("invite_to_board", {
    p_board: boardId,
    p_email: email,
    p_kind: kind,
    p_access: access,
  });
  if (error) return { ok: false, message: error.message };
  revalidatePath(`/b/${boardId}/membros`);

  if (data === "member") return { ok: true, message: `${email} já tinha conta e foi adicionado ao quadro.` };

  // Sem conta ainda. Com senha provisória, cria a conta já confirmada (sem e-mail nenhum);
  // o gatilho do banco transforma o convite em acesso ao quadro na hora.
  const admin = adminClient();
  if (password) {
    if (!admin) return { ok: false, message: NO_SERVICE_KEY };
    const { error: createError } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (createError) return { ok: false, message: `Não foi possível criar a conta: ${createError.message}` };
    revalidatePath(`/b/${boardId}/membros`);
    return {
      ok: true,
      message: `Conta criada. Mande para a pessoa o endereço https://trametrello.vercel.app, o e-mail ${email} e a senha provisória; ela pode trocar a senha em “Minha conta”.`,
    };
  }

  // Sem senha: com a chave de serviço configurada, o Supabase manda o convite por e-mail.
  if (admin) {
    const origin = (await headers()).get("origin") ?? process.env.NEXT_PUBLIC_SITE_URL ?? "";
    const { error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${origin}/auth/callback`,
    });
    if (!inviteError) return { ok: true, message: `Convite enviado para ${email}.` };
  }
  return {
    ok: true,
    message: `${email} foi convidado. Mande o endereço do sistema para a pessoa entrar com esse e-mail pelo link; o quadro aparece no primeiro acesso.`,
  };
}

const NO_SERVICE_KEY =
  "Para criar contas com senha, falta configurar a chave SUPABASE_SERVICE_ROLE_KEY na Vercel. Convide sem senha por enquanto.";

/** Cliente com a chave de serviço (só no servidor). Null se a chave não estiver configurada. */
function adminClient() {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return serviceKey ? createAdminClient(supabaseUrl, serviceKey, { auth: { persistSession: false } }) : null;
}

/** Admin define uma nova senha para um membro do quadro (para quem esqueceu ou nunca criou). */
export async function setMemberPassword(boardId: string, userId: string, _prev: InviteState, formData: FormData): Promise<InviteState> {
  const password = String(formData.get("password") ?? "");
  if (password.length < 8) return { ok: false, message: "Use pelo menos 8 caracteres." };
  const { supabase, profile } = await requireProfile();
  if (!profile.is_admin) return { ok: false, message: "Só administradores podem definir a senha de outra pessoa." };
  const { data: member } = await supabase
    .from("board_members")
    .select("user_id")
    .eq("board_id", boardId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!member) return { ok: false, message: "Essa pessoa não é membro deste quadro." };
  const admin = adminClient();
  if (!admin) return { ok: false, message: NO_SERVICE_KEY };
  const { error } = await admin.auth.admin.updateUserById(userId, { password, email_confirm: true });
  if (error) return { ok: false, message: `Não foi possível salvar: ${error.message}` };
  return { ok: true, message: "Senha definida. Mande a senha para a pessoa por um canal seguro (ex.: WhatsApp)." };
}

export async function updateMember(boardId: string, userId: string, formData: FormData) {
  const kind = formData.get("kind") === "team" ? "team" : "client";
  const access = kind === "team" ? "edit" : String(formData.get("access") ?? "comment");
  const supabase = await createClient();
  await supabase.from("board_members").update({ kind, access }).eq("board_id", boardId).eq("user_id", userId);
  revalidatePath(`/b/${boardId}/membros`);
}

export async function removeMember(boardId: string, userId: string) {
  const supabase = await createClient();
  await supabase.from("board_members").delete().eq("board_id", boardId).eq("user_id", userId);
  revalidatePath(`/b/${boardId}/membros`);
}

export async function cancelInvite(boardId: string, email: string) {
  const supabase = await createClient();
  await supabase.from("board_invites").delete().eq("board_id", boardId).eq("email", email);
  revalidatePath(`/b/${boardId}/membros`);
}
