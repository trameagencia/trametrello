"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  cardNumber,
  displayName,
  positionBetween,
  type Activity,
  type Attachment,
  type CardSummary,
  type ChecklistItem,
  type Column,
  type Comment,
  type Label,
  type Member,
  type Permissions,
} from "@/lib/types";
import { describeActivity } from "@/lib/activity";
import { MentionInput } from "./MentionInput";
import { LabelPicker } from "./LabelPicker";
import {
  Avatar,
  CheckCircle,
  LabelChip,
  LockIcon,
  RichText,
  buttonDanger,
  buttonPrimary,
  buttonSecondary,
  formatDateLong,
  formatDate,
  formatDateTime,
  inputBase,
  mentionedIds,
} from "./ui";

type Props = {
  card: CardSummary;
  columns: Column[];
  members: Member[];
  labels: Label[];
  permissions: Permissions;
  /** Equipe vendo como equipe: mostra o que é só da equipe (data de criação). */
  showTeamInfo: boolean;
  currentUserId: string;
  onClose: () => void;
  onChanged: () => void;
  onOpenCard: (id: string) => void;
};

const SHOW_DETAILS_KEY = "trame:mostrar-detalhes";

export function CardModal({
  card,
  columns,
  members,
  labels,
  permissions,
  showTeamInfo,
  currentUserId,
  onClose,
  onChanged,
  onOpenCard,
}: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [showDetails, setShowDetails] = useState(() =>
    typeof window === "undefined" ? true : window.localStorage.getItem(SHOW_DETAILS_KEY) !== "0",
  );
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { canEdit, canComment, isTeam } = permissions;
  // Cliente que comenta edita o conteúdo dos cartões que ele mesmo criou.
  const canEditContent = canEdit || (canComment && !!card.created_by && card.created_by === currentUserId);
  const archived = !!card.archived_at;
  const completed = !!card.completed_at;

  const fetchDetails = useCallback(async () => {
    const [i, c, a, h] = await Promise.all([
      supabase.from("checklist_items").select("*").eq("card_id", card.id).order("position"),
      supabase.from("comments").select("*").eq("card_id", card.id).order("created_at"),
      supabase.from("attachments").select("*").eq("card_id", card.id).order("created_at"),
      supabase.from("card_activity").select("*").eq("card_id", card.id).order("created_at"),
    ]);
    const attachments = (a.data ?? []) as Attachment[];
    // Imagens dos comentários: links temporários para mostrar a miniatura.
    const images = attachments.filter((x) => x.comment_id);
    const urls: Record<string, string> = {};
    if (images.length) {
      const { data } = await supabase.storage.from("attachments").createSignedUrls(
        images.map((x) => x.storage_path),
        60 * 60,
      );
      data?.forEach((d, idx) => d.signedUrl && (urls[images[idx].id] = d.signedUrl));
    }
    return {
      items: (i.data ?? []) as ChecklistItem[],
      comments: (c.data ?? []) as Comment[],
      attachments,
      activity: (h.data ?? []) as Activity[],
      urls,
    };
  }, [supabase, card.id]);

  const apply = useCallback((d: Awaited<ReturnType<typeof fetchDetails>>) => {
    setItems(d.items);
    setComments(d.comments);
    setAttachments(d.attachments);
    setActivity(d.activity);
    setImageUrls(d.urls);
  }, []);

  const load = useCallback(async () => apply(await fetchDetails()), [apply, fetchDetails]);

  // Recarrega quando o quadro recebe uma atualização (o objeto do cartão muda).
  useEffect(() => {
    let active = true;
    fetchDetails().then((d) => active && apply(d));
    return () => {
      active = false;
    };
  }, [fetchDetails, apply, card]);

  // Abrir o cartão marca como lidos os avisos dele.
  useEffect(() => {
    supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("card_id", card.id)
      .eq("user_id", currentUserId)
      .is("read_at", null)
      .then(() => window.dispatchEvent(new Event("trame:notifications")));
  }, [supabase, card.id, currentUserId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Esc dentro de um campo só sai do campo.
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select")) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function run(promise: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await promise;
    if (error) setError(error.message);
    await load();
    onChanged();
  }

  const updateCard = (patch: Record<string, unknown>) => run(supabase.from("cards").update(patch).eq("id", card.id));

  const profileOf = (id: string | null) => members.find((m) => m.user_id === id)?.profile;
  const column = columns.find((c) => c.id === card.column_id);
  const doneCount = items.filter((i) => i.done).length;
  const topItems = items.filter((i) => !i.parent_id);
  const childrenOf = (id: string) => items.filter((i) => i.parent_id === id);

  function addItem(title: string, parentId: string | null) {
    const siblings = items.filter((i) => i.parent_id === parentId);
    return run(
      supabase.from("checklist_items").insert({
        card_id: card.id,
        parent_id: parentId,
        title,
        position: positionBetween(siblings[siblings.length - 1]?.position),
      }),
    );
  }

  const labelColor = (name: string) => labels.find((l) => l.name === name)?.color;

  // Comentários e histórico juntos, do mais novo para o mais antigo (como no Trello).
  const timeline = [
    ...comments.map((c) => ({ type: "comment" as const, at: c.created_at, item: c })),
    ...(showDetails ? activity.map((a) => ({ type: "activity" as const, at: a.created_at, item: a })) : []),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  async function copyLink() {
    const url = `${window.location.origin}/b/${card.board_id}?card=${card.id}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt("Copie o link do cartão:", url);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function duplicate() {
    const { data, error } = await supabase.rpc("duplicate_card", { p_card: card.id });
    if (error) return setError(error.message);
    onChanged();
    if (data) onOpenCard(String(data));
  }

  async function addComment(body: string, images: File[]) {
    const { data, error } = await supabase
      .from("comments")
      .insert({ card_id: card.id, author_id: currentUserId, body, mentions: mentionedIds(body, members) })
      .select("id")
      .single();
    if (error || !data) {
      setError(error?.message ?? "Não foi possível comentar");
      return false;
    }
    for (const file of images) {
      const path = `${card.board_id}/${card.id}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
      const up = await supabase.storage.from("attachments").upload(path, file, { contentType: file.type });
      if (up.error) {
        setError(up.error.message);
        continue;
      }
      await supabase.from("attachments").insert({
        card_id: card.id,
        comment_id: data.id,
        storage_path: path,
        name: file.name,
        size_bytes: file.size,
        mime_type: file.type || null,
        uploaded_by: currentUserId,
      });
    }
    await load();
    onChanged();
    return true;
  }

  async function deleteComment(c: Comment) {
    if (!confirm("Apagar este comentário?")) return;
    const files = attachments.filter((a) => a.comment_id === c.id).map((a) => a.storage_path);
    if (files.length) await supabase.storage.from("attachments").remove(files);
    await run(supabase.from("comments").delete().eq("id", c.id));
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/25 p-3 backdrop-blur-sm sm:p-10"
      onMouseDown={onClose}
    >
      <div
        className="animate-sheet w-full max-w-4xl overflow-hidden rounded-3xl bg-white shadow-[0_24px_80px_rgba(0,0,0,0.25)]"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal
      >
        {archived && (
          <div className="flex items-center gap-3 bg-[#fff6cc] px-6 py-2.5 text-sm text-[#7a5d00]">
            <span className="flex-1">Este cartão está arquivado e não aparece no quadro.</span>
            {canEdit && (
              <button onClick={() => updateCard({ archived_at: null })} className="font-medium underline">
                Restaurar
              </button>
            )}
          </div>
        )}

        <div className="flex items-start gap-3 px-6 pt-6 pb-4">
          <span className="mt-1.5">
            <CheckCircle
              checked={completed}
              disabled={!canComment}
              onChange={(done) => run(supabase.rpc("set_card_completed", { p_card: card.id, p_done: done }))}
              label={completed ? "Marcar como não concluído" : "Marcar como concluído"}
            />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold text-ink-3 tabular-nums">Comunicação {cardNumber(card.number)}</div>
            <EditableText
              value={card.title}
              disabled={!canEditContent}
              className="w-full text-[22px] leading-tight font-semibold tracking-tight text-ink"
              onSave={(title) => title.trim() && updateCard({ title: title.trim() })}
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm text-ink-2">
              {completed && <span className="rounded-full bg-[#34c759]/15 px-2 py-0.5 text-xs font-medium text-[#1a7f37]">Concluído</span>}
              <span>na coluna</span>
              {canComment && !archived ? (
                <select
                  value={card.column_id}
                  onChange={(e) => run(supabase.rpc("move_card", { p_card: card.id, p_column: e.target.value, p_position: Date.now() }))}
                  className="rounded-lg bg-black/[0.05] px-2 py-0.5 font-medium text-ink outline-none"
                >
                  {columns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.team_only ? " (só equipe)" : ""}
                    </option>
                  ))}
                </select>
              ) : (
                <strong className="font-medium text-ink">{column?.name}</strong>
              )}
              {column?.team_only && (
                <span className="inline-flex items-center gap-1 text-[#8a6d00]">
                  <LockIcon /> cliente não vê
                </span>
              )}
            </div>
          </div>
          <button
            onClick={copyLink}
            className="rounded-full px-3 py-1.5 text-sm text-ink-2 transition hover:bg-black/5 hover:text-ink"
            title="Copiar o link deste cartão para compartilhar"
          >
            {copied ? "Link copiado ✓" : "🔗 Copiar link"}
          </button>
          <button onClick={onClose} className="rounded-full p-2 text-ink-2 transition hover:bg-black/5 hover:text-ink" aria-label="Fechar">
            <svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M2 2l10 10M12 2L2 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {error && (
          <p className="mx-6 mb-2 rounded-xl bg-[#ff3b30]/10 px-3 py-2 text-sm text-[#d70015]" onClick={() => setError(null)}>
            {error}
          </p>
        )}

        <div className="grid gap-8 px-6 pb-6 md:grid-cols-[1fr_220px]">
          <div className="min-w-0 space-y-7">
            {card.labels.length > 0 && (
              <div className="-mt-3 flex flex-wrap gap-1">
                {card.labels.map((l) => (
                  <LabelChip key={l} label={l} color={labelColor(l)} />
                ))}
              </div>
            )}

            <Section title="Descrição">
              <DescriptionEditor
                value={card.description}
                members={members}
                canEdit={canEditContent}
                onSave={(description) => updateCard({ description })}
              />
            </Section>

            <Section title="Links">
              <div className="space-y-2">
                <LinkField label="Link do texto" value={card.text_link} canEdit={canEditContent} onSave={(v) => updateCard({ text_link: v })} />
                <LinkField label="Link da arte" value={card.art_link} canEdit={canEditContent} onSave={(v) => updateCard({ art_link: v })} />
                <LinkField label="Link aberto" value={card.open_link} canEdit={canEditContent} onSave={(v) => updateCard({ open_link: v })} />
              </div>
            </Section>

            <Section title="Peças a entregar" aside={items.length ? `${doneCount} de ${items.length}` : undefined}>
              {items.length > 0 && (
                <div className="mb-3 h-1 overflow-hidden rounded-full bg-black/[0.06]">
                  <div
                    className={`h-full rounded-full transition-all ${doneCount === items.length ? "bg-[#34c759]" : "bg-accent"}`}
                    style={{ width: `${(doneCount / items.length) * 100}%` }}
                  />
                </div>
              )}
              <ul className="space-y-1">
                {topItems.map((item) => (
                  <li key={item.id}>
                    <ChecklistRow
                      item={item}
                      members={members}
                      attachments={attachments.filter((a) => a.checklist_item_id === item.id)}
                      canEdit={canEditContent}
                      canComment={canComment}
                      onToggle={(done) => run(supabase.rpc("toggle_checklist_item", { p_item: item.id, p_done: done }))}
                      onUpdate={(patch) => run(supabase.from("checklist_items").update(patch).eq("id", item.id))}
                      onDelete={() => run(supabase.from("checklist_items").delete().eq("id", item.id))}
                      onUpload={(file) => upload(file, item.id)}
                      onDownload={download}
                      onAddSub={canEditContent ? (title) => addItem(title, item.id) : undefined}
                    />
                    {childrenOf(item.id).length > 0 && (
                      <ul className="ml-7 space-y-1 border-l border-line pl-3">
                        {childrenOf(item.id).map((sub) => (
                          <li key={sub.id}>
                            <ChecklistRow
                              item={sub}
                              members={members}
                              attachments={attachments.filter((a) => a.checklist_item_id === sub.id)}
                              canEdit={canEditContent}
                              canComment={canComment}
                              small
                              onToggle={(done) => run(supabase.rpc("toggle_checklist_item", { p_item: sub.id, p_done: done }))}
                              onUpdate={(patch) => run(supabase.from("checklist_items").update(patch).eq("id", sub.id))}
                              onDelete={() => run(supabase.from("checklist_items").delete().eq("id", sub.id))}
                              onUpload={(file) => upload(file, sub.id)}
                              onDownload={download}
                            />
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
              {canEditContent && <AddInline placeholder="Nova peça (ex.: Arte feed 1080×1350)" button="Adicionar" onAdd={(title) => addItem(title, null)} />}
            </Section>

            <Section title="Anexos">
              <ul className="space-y-1.5">
                {attachments
                  .filter((a) => !a.checklist_item_id && !a.comment_id)
                  .map((a) => (
                    <AttachmentRow
                      key={a.id}
                      attachment={a}
                      canDelete={isTeam || a.uploaded_by === currentUserId}
                      onDownload={() => download(a)}
                      onDelete={() => removeAttachment(a)}
                    />
                  ))}
              </ul>
              {canComment && <UploadButton onFile={(f) => upload(f, null)} label="Anexar arquivo" />}
            </Section>

            <Section
              title="Comentários e atividade"
              action={
                <button
                  onClick={() => {
                    const next = !showDetails;
                    setShowDetails(next);
                    window.localStorage.setItem(SHOW_DETAILS_KEY, next ? "1" : "0");
                  }}
                  className="rounded-full bg-black/[0.05] px-3 py-1 text-xs font-medium text-ink transition hover:bg-black/[0.09]"
                >
                  {showDetails ? "Ocultar detalhes" : "Mostrar detalhes"}
                </button>
              }
            >
              {canComment && <CommentComposer members={members} onSubmit={addComment} />}
              <ul className="mt-4 space-y-4">
                {timeline.map((entry) =>
                  entry.type === "comment" ? (
                    <CommentItem
                      key={entry.item.id}
                      comment={entry.item}
                      author={profileOf(entry.item.author_id)}
                      members={members}
                      images={attachments.filter((a) => a.comment_id === entry.item.id)}
                      imageUrls={imageUrls}
                      canEdit={entry.item.author_id === currentUserId}
                      canDelete={entry.item.author_id === currentUserId || isTeam}
                      onSave={(body) =>
                        run(supabase.from("comments").update({ body, mentions: mentionedIds(body, members) }).eq("id", entry.item.id))
                      }
                      onDelete={() => deleteComment(entry.item)}
                    />
                  ) : (
                    <li key={entry.item.id} className="flex items-start gap-2.5 text-sm">
                      <Avatar profile={profileOf(entry.item.actor_id)} size="sm" />
                      <div className="min-w-0 flex-1 pt-0.5 leading-snug text-ink-2">
                        <strong className="font-semibold text-ink">{displayName(profileOf(entry.item.actor_id))}</strong>{" "}
                        {describeActivity(entry.item)}
                        {entry.item.team_only && (
                          <span className="ml-1.5 inline-flex translate-y-px items-center gap-1 text-xs text-[#8a6d00]" title="O cliente não vê este registro">
                            <LockIcon />
                          </span>
                        )}
                        <div className="text-xs text-ink-3">{formatDateTime(entry.item.created_at)}</div>
                      </div>
                    </li>
                  ),
                )}
              </ul>
            </Section>
          </div>

          <aside className="space-y-6 text-sm">
            <Section title="Responsáveis">
              <div className="flex flex-col gap-1.5">
                {members
                  .filter((m) => card.assignee_ids.includes(m.user_id))
                  .map((m) => (
                    <span key={m.user_id} className="flex items-center gap-2 text-ink">
                      <Avatar profile={m.profile} size="sm" /> {displayName(m.profile)}
                    </span>
                  ))}
              </div>
              {canEdit && (
                <select
                  value=""
                  onChange={(e) => {
                    const id = e.target.value;
                    if (!id) return;
                    run(
                      card.assignee_ids.includes(id)
                        ? supabase.from("card_assignees").delete().eq("card_id", card.id).eq("user_id", id)
                        : supabase.from("card_assignees").insert({ card_id: card.id, user_id: id }),
                    );
                  }}
                  className="mt-2 w-full rounded-lg bg-black/[0.05] px-2 py-1.5 text-ink outline-none"
                >
                  <option value="">Adicionar ou remover…</option>
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {card.assignee_ids.includes(m.user_id) ? "✓ " : ""}
                      {displayName(m.profile)}
                    </option>
                  ))}
                </select>
              )}
            </Section>

            <Section title="Datas">
              <div className="space-y-2">
                {showTeamInfo && (
                  <DateField
                    label="Criação"
                    hint="só a equipe vê"
                    value={card.start_date}
                    disabled={!canEdit}
                    onChange={(v) => updateCard({ start_date: v })}
                  />
                )}
                <DateField
                  label="Deadline do cliente"
                  value={card.due_date}
                  disabled={!canEditContent}
                  onChange={(v) => updateCard({ due_date: v })}
                />
              </div>
            </Section>

            <Section title="Etiquetas">
              {canEdit ? (
                <LabelPicker
                  labels={labels}
                  selected={card.labels}
                  canManage={isTeam}
                  onToggle={(name) =>
                    updateCard({
                      labels: card.labels.includes(name) ? card.labels.filter((x) => x !== name) : [...card.labels, name],
                    })
                  }
                  onLabelsChanged={onChanged}
                  onError={setError}
                />
              ) : (
                <div className="flex flex-wrap gap-1">
                  {card.labels.length ? (
                    card.labels.map((l) => <LabelChip key={l} label={l} color={labelColor(l)} />)
                  ) : (
                    <span className="text-ink-3">Nenhuma</span>
                  )}
                </div>
              )}
            </Section>

            {canEdit && (
              <Section title="Ações">
                <div className="flex flex-col gap-2">
                  {!archived && (
                    <button onClick={duplicate} className={buttonSecondary}>
                      Duplicar
                    </button>
                  )}
                  {archived ? (
                    <button onClick={() => updateCard({ archived_at: null })} className={buttonSecondary}>
                      Restaurar
                    </button>
                  ) : (
                    <button
                      onClick={async () => {
                        await updateCard({ archived_at: new Date().toISOString() });
                        onClose();
                      }}
                      className={buttonSecondary}
                    >
                      Arquivar
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      if (!confirm("Excluir de vez este cartão? Isso não pode ser desfeito. Para guardar o histórico, use Arquivar.")) return;
                      await run(supabase.from("cards").delete().eq("id", card.id));
                      onClose();
                    }}
                    className={buttonDanger}
                  >
                    Excluir
                  </button>
                </div>
              </Section>
            )}
          </aside>
        </div>
      </div>
    </div>
  );

  async function upload(file: File, checklistItemId: string | null) {
    const path = `${card.board_id}/${card.id}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
    const { error } = await supabase.storage.from("attachments").upload(path, file, { contentType: file.type });
    if (error) return setError(error.message);
    await run(
      supabase.from("attachments").insert({
        card_id: card.id,
        checklist_item_id: checklistItemId,
        storage_path: path,
        name: file.name,
        size_bytes: file.size,
        mime_type: file.type || null,
        uploaded_by: currentUserId,
      }),
    );
  }

  async function download(a: Attachment) {
    const { data, error } = await supabase.storage.from("attachments").createSignedUrl(a.storage_path, 60, { download: a.name });
    if (error || !data) return setError(error?.message ?? "Não foi possível baixar");
    window.open(data.signedUrl, "_blank");
  }

  async function removeAttachment(a: Attachment) {
    if (!confirm(`Apagar o anexo "${a.name}"?`)) return;
    await supabase.storage.from("attachments").remove([a.storage_path]);
    await run(supabase.from("attachments").delete().eq("id", a.id));
  }
}

/** Nome de arquivo seguro para o Storage. */
function safeFileName(name: string) {
  return name.normalize("NFD").replace(/[^\w.\-]+/g, "_");
}

/** Ano com 4 dígitos e data que existe de verdade. */
function isCompleteDate(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const year = Number(v.slice(0, 4));
  return year >= 2000 && year <= 2099 && !Number.isNaN(Date.parse(v));
}

/**
 * Campo de data que só salva quando a data está completa (ao sair do campo ou com Enter).
 * Antes salvava a cada tecla: ao digitar o ano, o "0002" ia para o banco, a tela recarregava
 * e o campo travava.
 */
export function DateInput({
  value,
  onChange,
  className,
  ariaLabel,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  className?: string;
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState(value ?? "");
  const [synced, setSynced] = useState(value);
  const [focused, setFocused] = useState(false);
  if (synced !== value) {
    setSynced(value);
    if (!focused) setDraft(value ?? "");
  }
  function commit() {
    if (draft === (value ?? "")) return;
    if (!draft) return onChange(null);
    if (isCompleteDate(draft)) onChange(draft);
    else setDraft(value ?? "");
  }
  return (
    <input
      type="date"
      min="2000-01-01"
      max="2099-12-31"
      aria-label={ariaLabel}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className={className}
    />
  );
}

function DateField({
  label,
  hint,
  value,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string | null;
  disabled: boolean;
  onChange: (v: string | null) => void;
}) {
  return (
    <label className="block">
      <span className="text-xs text-ink-2">
        {label}
        {hint && <span className="text-ink-3"> · {hint}</span>}
      </span>
      {disabled ? (
        <span className="mt-0.5 block text-ink">{value ? formatDateLong(value) : "Sem data"}</span>
      ) : (
        <DateInput
          value={value}
          onChange={onChange}
          ariaLabel={label}
          className="mt-0.5 w-full rounded-lg bg-black/[0.05] px-2 py-1.5 text-ink outline-none focus:ring-4 focus:ring-accent/15"
        />
      )}
    </label>
  );
}

/** Descrição no estilo do Trello: mostra o texto com links; clicar abre um editor que cresce com o texto. */
function DescriptionEditor({
  value,
  members,
  canEdit,
  onSave,
}: {
  value: string;
  members: Member[];
  canEdit: boolean;
  onSave: (v: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  if (editing) {
    const save = () => {
      if (draft !== value) onSave(draft);
      setEditing(false);
    };
    return (
      <div>
        <MentionInput
          value={draft}
          onChange={setDraft}
          members={members}
          rows={8}
          autoFocus
          autoGrow
          onSubmit={save}
          placeholder="Briefing, textos, referências, links… Use @ para mencionar alguém."
          className={`${inputBase} max-h-[70vh] min-h-48 w-full resize-y overflow-y-auto leading-relaxed`}
        />
        <div className="mt-2 flex items-center gap-3">
          <button onClick={save} className={`${buttonPrimary} py-1.5`}>
            Salvar
          </button>
          <button
            onClick={() => {
              setDraft(value);
              setEditing(false);
            }}
            className="text-sm text-ink-2 hover:text-ink"
          >
            Cancelar
          </button>
          <span className="ml-auto text-xs text-ink-3">⌘/Ctrl + Enter salva</span>
        </div>
      </div>
    );
  }

  const open = () => {
    if (!canEdit) return;
    setDraft(value);
    setEditing(true);
  };

  if (!value) {
    return canEdit ? (
      <button
        onClick={open}
        className="block min-h-20 w-full rounded-xl bg-black/[0.04] px-3.5 py-3 text-left text-[15px] text-ink-3 transition hover:bg-black/[0.07]"
      >
        Adicione uma descrição mais detalhada…
      </button>
    ) : (
      <p className="text-[15px] text-ink-3">Sem descrição.</p>
    );
  }
  return (
    <div
      onClick={(e) => {
        // Clicar num link abre o link; clicar no texto edita.
        if ((e.target as HTMLElement).closest("a")) return;
        open();
      }}
      className={`rounded-xl text-[15px] leading-relaxed break-words whitespace-pre-wrap text-ink ${
        canEdit ? "-mx-2 cursor-text px-2 py-1 transition hover:bg-black/[0.03]" : ""
      }`}
      title={canEdit ? "Clique para editar" : undefined}
    >
      <RichText text={value} members={members} />
    </div>
  );
}

/** Coloca https:// quando a pessoa cola só "drive.google.com/…". */
function normalizeUrl(v: string) {
  const t = v.trim();
  if (!t) return null;
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`;
}

function LinkField({
  label,
  value,
  canEdit,
  onSave,
}: {
  label: string;
  value: string | null;
  canEdit: boolean;
  onSave: (v: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const save = () => {
    const next = normalizeUrl(draft);
    if (next !== (value ?? null)) onSave(next);
    setEditing(false);
  };

  return (
    <div className="flex items-center gap-3 rounded-xl bg-black/[0.03] px-3 py-2 text-sm">
      <span className="w-28 shrink-0 text-xs font-medium text-ink-2">{label}</span>
      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") {
              setDraft(value ?? "");
              setEditing(false);
            }
          }}
          placeholder="Cole o link aqui"
          className="min-w-0 flex-1 rounded-lg bg-white px-2 py-1 outline-none ring-1 ring-line focus:ring-4 focus:ring-accent/15"
        />
      ) : value ? (
        <a href={value} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-accent hover:underline" title={value}>
          {value.replace(/^https?:\/\//, "")}
        </a>
      ) : (
        <span className="min-w-0 flex-1 text-ink-3">Sem link</span>
      )}
      {canEdit && !editing && (
        <button
          onClick={() => {
            setDraft(value ?? "");
            setEditing(true);
          }}
          className="shrink-0 text-xs font-medium text-ink-2 hover:text-ink"
        >
          {value ? "Editar" : "Adicionar"}
        </button>
      )}
    </div>
  );
}

/** Pega as imagens de um colar (Ctrl+V) ou de um arrastar e soltar. */
function imagesFrom(list: DataTransferItemList | FileList | null | undefined) {
  const files: File[] = [];
  if (!list) return files;
  for (const entry of Array.from(list as ArrayLike<DataTransferItem | File>)) {
    const file = entry instanceof File ? entry : entry.kind === "file" ? entry.getAsFile() : null;
    if (file && file.type.startsWith("image/")) files.push(file);
  }
  return files;
}

function ImagePreviews({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  if (!files.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {urls.map((u, i) => (
        <span key={u} className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={u} alt="" className="h-20 w-20 rounded-lg object-cover ring-1 ring-black/10" />
          <button
            onClick={() => onRemove(i)}
            className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-ink text-xs text-white"
            aria-label="Tirar imagem"
          >
            ×
          </button>
        </span>
      ))}
    </div>
  );
}

function CommentComposer({
  members,
  onSubmit,
}: {
  members: Member[];
  onSubmit: (body: string, images: File[]) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const [images, setImages] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const addImages = (files: File[]) => files.length && setImages((prev) => [...prev, ...files]);

  async function submit() {
    if ((!text.trim() && !images.length) || busy) return;
    setBusy(true);
    const ok = await onSubmit(text.trim(), images);
    setBusy(false);
    if (ok) {
      setText("");
      setImages([]);
    }
  }
  return (
    <div>
      <MentionInput
        value={text}
        onChange={setText}
        members={members}
        rows={2}
        autoGrow
        placeholder="Escreva um comentário… Use @ para mencionar. Cole (Ctrl+V) ou arraste imagens."
        onSubmit={submit}
        onPaste={(e) => {
          const files = imagesFrom(e.clipboardData?.items);
          if (files.length) {
            e.preventDefault();
            addImages(files);
          }
        }}
        onDrop={(e) => {
          const files = imagesFrom(e.dataTransfer?.files);
          if (files.length) {
            e.preventDefault();
            addImages(files);
          }
        }}
        className={`${inputBase} max-h-[50vh] w-full resize-y`}
      />
      <ImagePreviews files={images} onRemove={(i) => setImages((prev) => prev.filter((_, idx) => idx !== i))} />
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          addImages(imagesFrom(e.target.files));
          e.target.value = "";
        }}
      />
      <div className="mt-2 flex items-center gap-3">
        {(text.trim() || images.length > 0) && (
          <button onClick={submit} disabled={busy} className={`${buttonPrimary} py-1.5`}>
            {busy ? "Enviando…" : "Comentar"}
          </button>
        )}
        <button onClick={() => fileRef.current?.click()} className="text-sm text-ink-2 hover:text-ink">
          🖼 Imagem
        </button>
        {text.trim() && <span className="text-xs text-ink-3">⌘/Ctrl + Enter para enviar</span>}
      </div>
    </div>
  );
}

function CommentItem({
  comment,
  author,
  members,
  images,
  imageUrls,
  canEdit,
  canDelete,
  onSave,
  onDelete,
}: {
  comment: Comment;
  author: Member["profile"] | undefined;
  members: Member[];
  images: Attachment[];
  imageUrls: Record<string, string>;
  canEdit: boolean;
  canDelete: boolean;
  onSave: (body: string) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const save = () => {
    if (draft.trim() && draft.trim() !== comment.body) onSave(draft.trim());
    setEditing(false);
  };
  return (
    <li className="flex gap-2.5">
      <Avatar profile={author} />
      <div className="min-w-0 flex-1">
        <div className="text-xs text-ink-3">
          <strong className="font-semibold text-ink">{displayName(author)}</strong>
          <span className="ml-1.5">{formatDateTime(comment.created_at)}</span>
          {comment.edited_at && (
            <span className="ml-1.5 italic" title={`Editado em ${formatDateTime(comment.edited_at)}`}>
              (editado)
            </span>
          )}
          {canEdit && !editing && (
            <button
              onClick={() => {
                setDraft(comment.body);
                setEditing(true);
              }}
              className="ml-2 hover:text-ink"
            >
              Editar
            </button>
          )}
          {canDelete && !editing && (
            <button onClick={onDelete} className="ml-2 hover:text-[#d70015]">
              Apagar
            </button>
          )}
        </div>
        {editing ? (
          <div className="mt-1">
            <MentionInput
              value={draft}
              onChange={setDraft}
              members={members}
              rows={2}
              autoFocus
              autoGrow
              onSubmit={save}
              className={`${inputBase} max-h-[50vh] w-full resize-y`}
            />
            <div className="mt-1.5 flex items-center gap-3">
              <button onClick={save} className={`${buttonPrimary} py-1`}>
                Salvar
              </button>
              <button onClick={() => setEditing(false)} className="text-sm text-ink-2 hover:text-ink">
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          (comment.body || images.length > 0) && (
            <div className="mt-1 rounded-2xl rounded-tl-md bg-black/[0.04] px-3.5 py-2.5 text-[15px] leading-relaxed break-words whitespace-pre-wrap text-ink">
              {comment.body && <RichText text={comment.body} members={members} />}
              {images.length > 0 && (
                <div className={`flex flex-wrap gap-2 ${comment.body ? "mt-2" : ""}`}>
                  {images.map((img) =>
                    imageUrls[img.id] ? (
                      <a key={img.id} href={imageUrls[img.id]} target="_blank" rel="noopener noreferrer" title={img.name}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={imageUrls[img.id]}
                          alt={img.name}
                          className="max-h-64 max-w-full rounded-lg object-contain ring-1 ring-black/10"
                        />
                      </a>
                    ) : (
                      <span key={img.id} className="text-sm text-ink-3">
                        🖼 {img.name}
                      </span>
                    ),
                  )}
                </div>
              )}
            </div>
          )
        )}
      </div>
    </li>
  );
}

function ChecklistRow({
  item,
  members,
  attachments,
  canEdit,
  canComment,
  small,
  onToggle,
  onUpdate,
  onDelete,
  onUpload,
  onDownload,
  onAddSub,
}: {
  item: ChecklistItem;
  members: Member[];
  attachments: Attachment[];
  canEdit: boolean;
  canComment: boolean;
  small?: boolean;
  onToggle: (done: boolean) => void;
  onUpdate: (patch: Partial<ChecklistItem>) => void;
  onDelete: () => void;
  onUpload: (file: File) => void;
  onDownload: (a: Attachment) => void;
  onAddSub?: (title: string) => void;
}) {
  const assignee = members.find((m) => m.user_id === item.assignee_id);
  const [addingSub, setAddingSub] = useState(false);
  const [details, setDetails] = useState(false);
  return (
    <div className="group rounded-xl px-2 py-1.5 transition hover:bg-black/[0.03]">
      <div className="flex items-center gap-2.5">
        <CheckCircle
          size="sm"
          checked={item.done}
          disabled={!canComment}
          onChange={onToggle}
          label={item.done ? "Desmarcar peça" : "Marcar peça como pronta"}
        />
        <EditableText
          value={item.title}
          disabled={!canEdit}
          className={`min-w-0 flex-1 ${small ? "text-sm" : "text-[15px]"} ${item.done ? "text-ink-3 line-through" : "text-ink"}`}
          onSave={(title) => title.trim() && onUpdate({ title: title.trim() })}
        />
        {assignee && <Avatar profile={assignee.profile} size="sm" />}
        {item.due_date && <span className="text-xs text-ink-2">{formatDate(item.due_date)}</span>}
        {attachments.length > 0 && <span className="text-xs text-ink-2">📎 {attachments.length}</span>}
        <div className="flex items-center gap-0.5 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
          {(canEdit || canComment) && (
            <button
              onClick={() => setDetails((v) => !v)}
              className="rounded-full px-2 py-0.5 text-xs text-ink-2 hover:bg-black/5 hover:text-ink"
              aria-label="Detalhes da peça"
            >
              •••
            </button>
          )}
          {canEdit && (
            <button onClick={onDelete} className="rounded-full px-1.5 text-ink-3 hover:text-[#d70015]" aria-label="Remover">
              ×
            </button>
          )}
        </div>
      </div>
      {details && (
        <div className="mt-2 ml-7 flex flex-wrap items-center gap-2 text-xs text-ink-2">
          {canEdit ? (
            <>
              <select
                value={item.assignee_id ?? ""}
                onChange={(e) => onUpdate({ assignee_id: e.target.value || null })}
                className="rounded-lg bg-black/[0.05] px-2 py-1 outline-none"
              >
                <option value="">Sem responsável</option>
                {members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {displayName(m.profile)}
                  </option>
                ))}
              </select>
              <DateInput
                value={item.due_date}
                ariaLabel="Prazo da peça"
                onChange={(v) => onUpdate({ due_date: v })}
                className="rounded-lg bg-black/[0.05] px-2 py-1 outline-none"
              />
            </>
          ) : (
            assignee && <span>{displayName(assignee.profile)}</span>
          )}
          {attachments.map((a) => (
            <button key={a.id} onClick={() => onDownload(a)} className="max-w-48 truncate text-accent hover:underline">
              📎 {a.name}
            </button>
          ))}
          {canComment && <UploadButton onFile={onUpload} label="Anexar peça" small />}
          {onAddSub && (
            <button onClick={() => setAddingSub(true)} className="text-accent hover:underline">
              + Sub-item
            </button>
          )}
        </div>
      )}
      {addingSub && onAddSub && (
        <div className="ml-7">
          <AddInline
            autoFocus
            placeholder="Novo sub-item"
            button="Adicionar"
            onAdd={(title) => {
              onAddSub(title);
            }}
            onCancel={() => setAddingSub(false)}
          />
        </div>
      )}
    </div>
  );
}

function AttachmentRow({
  attachment,
  canDelete,
  onDownload,
  onDelete,
}: {
  attachment: Attachment;
  canDelete: boolean;
  onDownload: () => void;
  onDelete: () => void;
}) {
  return (
    <li className="flex items-center gap-2 rounded-xl bg-black/[0.03] px-3 py-2 text-sm">
      <button onClick={onDownload} className="min-w-0 flex-1 truncate text-left text-accent hover:underline">
        📎 {attachment.name}
      </button>
      <span className="text-xs text-ink-3">{formatDateTime(attachment.created_at)}</span>
      {canDelete && (
        <button onClick={onDelete} className="text-ink-3 hover:text-[#d70015]" aria-label="Apagar anexo">
          ×
        </button>
      )}
    </li>
  );
}

function UploadButton({ onFile, label, small }: { onFile: (f: File) => void; label: string; small?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <input
        ref={ref}
        type="file"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          await onFile(file);
          setBusy(false);
        }}
      />
      <button
        onClick={() => ref.current?.click()}
        disabled={busy}
        className={small ? "text-accent hover:underline" : `${buttonSecondary} mt-2.5 py-1.5`}
      >
        {busy ? "Enviando…" : label}
      </button>
    </>
  );
}

function Section({
  title,
  aside,
  action,
  children,
}: {
  title: string;
  aside?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-ink-2">{title}</h3>
        {aside && <span className="text-xs text-ink-3 tabular-nums">{aside}</span>}
        {action}
      </div>
      {children}
    </section>
  );
}

function EditableText({
  value,
  onSave,
  disabled,
  className,
}: {
  value: string;
  onSave: (v: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    setSynced(value);
    setDraft(value);
  }
  const commit = () => draft !== value && onSave(draft);

  if (disabled) return <span className={className}>{value}</span>;
  return (
    <input
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className={`-mx-1 rounded-lg bg-transparent px-1 outline-none focus:bg-black/[0.03] focus:ring-4 focus:ring-accent/15 ${className ?? ""}`}
    />
  );
}

function AddInline({
  onAdd,
  onCancel,
  placeholder,
  button,
  compact,
  autoFocus,
}: {
  onAdd: (text: string) => void;
  onCancel?: () => void;
  placeholder: string;
  button: string;
  compact?: boolean;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState("");
  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!text.trim()) return;
    onAdd(text.trim());
    setText("");
  }
  return (
    <form onSubmit={submit} className="mt-2 flex gap-2">
      <input
        value={text}
        autoFocus={autoFocus}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onCancel?.()}
        placeholder={placeholder}
        className={`${inputBase} min-w-0 flex-1 ${compact ? "px-2.5 py-1 text-xs" : "py-1.5 text-sm"}`}
      />
      <button className={`${buttonPrimary} ${compact ? "px-3 py-1 text-xs" : "py-1.5"}`}>{button}</button>
      {onCancel && (
        <button type="button" onClick={onCancel} className="text-sm text-ink-2 hover:text-ink">
          Cancelar
        </button>
      )}
    </form>
  );
}
