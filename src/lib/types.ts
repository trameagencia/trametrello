export type MemberKind = "team" | "client";
export type Access = "edit" | "comment" | "view";

export type Profile = {
  id: string;
  email: string;
  full_name: string | null;
  is_admin: boolean;
};

export type Board = {
  id: string;
  name: string;
  client_name: string | null;
  color: string;
};

export type Column = {
  id: string;
  board_id: string;
  name: string;
  position: number;
  team_only: boolean;
};

export type Card = {
  id: string;
  board_id: string;
  column_id: string;
  /** Número sequencial do cartão dentro do quadro (cliente), dado pelo banco. */
  number: number;
  title: string;
  description: string;
  position: number;
  /** Data de criação/produção. */
  start_date: string | null;
  /** Deadline final do cliente. */
  due_date: string | null;
  labels: string[];
  /** Links do cartão: texto (copy), arte e um link livre. */
  text_link: string | null;
  art_link: string | null;
  open_link: string | null;
  created_by: string | null;
  archived_at: string | null;
  completed_at: string | null;
};

export type CardSummary = Card & {
  checklist_total: number;
  checklist_done: number;
  comment_count: number;
  attachment_count: number;
  assignee_ids: string[];
};

export type ChecklistItem = {
  id: string;
  card_id: string;
  parent_id: string | null;
  title: string;
  done: boolean;
  assignee_id: string | null;
  due_date: string | null;
  position: number;
};

export type Comment = {
  id: string;
  card_id: string;
  author_id: string;
  body: string;
  mentions: string[];
  created_at: string;
  edited_at: string | null;
};

export type Attachment = {
  id: string;
  card_id: string;
  checklist_item_id: string | null;
  /** Imagem colada num comentário: aparece só no comentário. */
  comment_id: string | null;
  storage_path: string;
  name: string;
  size_bytes: number | null;
  mime_type: string | null;
  uploaded_by: string | null;
  created_at: string;
};

/** Etiqueta padrão (a mesma para todos os quadros). */
export type Label = {
  id: string;
  name: string;
  color: string;
  position: number;
};

/** Um evento do histórico do cartão. */
export type Activity = {
  id: string;
  card_id: string;
  actor_id: string | null;
  kind: string;
  data: Record<string, unknown>;
  team_only: boolean;
  created_at: string;
};

export type Notification = {
  id: string;
  actor_id: string | null;
  board_id: string | null;
  card_id: string | null;
  kind: string;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
};

export type Member = {
  user_id: string;
  kind: MemberKind;
  access: Access;
  profile: Pick<Profile, "id" | "email" | "full_name">;
};

/** O que o usuário atual pode fazer neste quadro. */
export type Permissions = {
  isTeam: boolean;
  canEdit: boolean;
  canComment: boolean;
  /** Pode criar cartões (equipe e clientes que comentam ou editam). */
  canCreate: boolean;
};

export function permissionsFor(isAdmin: boolean, member?: { kind: MemberKind; access: Access }): Permissions {
  if (isAdmin || member?.kind === "team") return { isTeam: true, canEdit: true, canComment: true, canCreate: true };
  const access = member?.access ?? "view";
  return { isTeam: false, canEdit: access === "edit", canComment: access !== "view", canCreate: access !== "view" };
}

export function displayName(p?: Pick<Profile, "email" | "full_name"> | null) {
  if (!p) return "Alguém";
  return p.full_name || p.email.split("@")[0];
}

/** Número da comunicação para exibir, ex.: 7 → "#007". */
export function cardNumber(n?: number | null) {
  return n ? `#${String(n).padStart(3, "0")}` : "";
}

/** Posição entre dois vizinhos, para reordenar sem renumerar tudo. */
export function positionBetween(before?: number, after?: number) {
  if (before === undefined && after === undefined) return 1000;
  if (before === undefined) return after! - 1000;
  if (after === undefined) return before + 1000;
  return (before + after) / 2;
}
