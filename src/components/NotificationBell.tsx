"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { describeNotification } from "@/lib/activity";
import { cardNumber, displayName, type Notification, type Profile } from "@/lib/types";
import { Avatar, formatDateTime } from "./ui";

type Row = Notification & { actor: Pick<Profile, "email" | "full_name"> | null };

/** Sino com os avisos: menções, comentários e mudanças nos cartões em que a pessoa é responsável. */
export function NotificationBell({ userId }: { userId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState(false);
  const [onlyUnread, setOnlyUnread] = useState(false);

  const fetchRows = useCallback(async () => {
    const { data } = await supabase
      .from("notifications")
      .select("*, actor:profiles!notifications_actor_id_fkey(email, full_name)")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);
    return (data ?? []) as Row[];
  }, [supabase, userId]);

  const reload = useCallback(() => {
    fetchRows().then(setRows);
  }, [fetchRows]);

  useEffect(() => {
    let active = true;
    fetchRows().then((r) => active && setRows(r));
    const channel = supabase
      .channel(`notifications:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, reload)
      .subscribe();
    window.addEventListener("trame:notifications", reload);
    window.addEventListener("focus", reload);
    const interval = setInterval(reload, 60_000);
    return () => {
      active = false;
      supabase.removeChannel(channel);
      window.removeEventListener("trame:notifications", reload);
      window.removeEventListener("focus", reload);
      clearInterval(interval);
    };
  }, [supabase, userId, fetchRows, reload]);

  const unread = rows.filter((r) => !r.read_at).length;
  const shown = onlyUnread ? rows.filter((r) => !r.read_at) : rows;

  async function markAllRead() {
    setRows((prev) => prev.map((r) => ({ ...r, read_at: r.read_at ?? new Date().toISOString() })));
    await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", userId).is("read_at", null);
  }

  async function openRow(r: Row) {
    setOpen(false);
    if (!r.read_at) {
      setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, read_at: new Date().toISOString() } : x)));
      await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", r.id);
    }
    if (!r.board_id || !r.card_id) return;
    // Se o quadro já está aberto, só abre o cartão; senão vai até ele.
    const event = new CustomEvent("trame:open-card", { detail: { boardId: r.board_id, cardId: r.card_id }, cancelable: true });
    if (window.dispatchEvent(event)) router.push(`/b/${r.board_id}?card=${r.card_id}`);
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="relative flex h-9 w-9 items-center justify-center rounded-full text-ink/75 transition hover:bg-black/5 hover:text-ink"
        aria-label={unread ? `Notificações (${unread} novas)` : "Notificações"}
        title="Notificações"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" strokeLinejoin="round" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" strokeLinecap="round" />
        </svg>
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#ff3b30] px-1 text-[10px] font-bold text-white ring-2 ring-trame tabular-nums">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="fixed top-14 right-2 left-2 z-50 overflow-hidden rounded-2xl border border-line bg-white shadow-2xl sm:absolute sm:top-11 sm:right-0 sm:left-auto sm:w-96">
            <div className="flex items-center gap-2 border-b border-line px-4 py-3">
              <h2 className="flex-1 text-[15px] font-semibold text-ink">Notificações</h2>
              <label className="flex items-center gap-1.5 text-xs text-ink-2">
                <input type="checkbox" checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} />
                Só não lidas
              </label>
              {unread > 0 && (
                <button onClick={markAllRead} className="text-xs font-medium text-accent hover:underline">
                  Marcar todas como lidas
                </button>
              )}
            </div>
            <ul className="scroll-soft max-h-[70vh] overflow-y-auto">
              {shown.length === 0 && (
                <li className="px-4 py-8 text-center text-sm text-ink-2">
                  {onlyUnread ? "Nada novo por aqui." : "Você ainda não tem notificações."}
                </li>
              )}
              {shown.map((r) => {
                const d = r.data as { card_title?: string; card_number?: number; board_name?: string; excerpt?: string };
                return (
                  <li key={r.id}>
                    <button
                      onClick={() => openRow(r)}
                      className={`flex w-full gap-3 px-4 py-3 text-left transition hover:bg-black/[0.03] ${r.read_at ? "" : "bg-accent/[0.05]"}`}
                    >
                      <Avatar profile={r.actor} size="sm" />
                      <div className="min-w-0 flex-1 text-sm leading-snug text-ink-2">
                        <strong className="font-semibold text-ink">{displayName(r.actor)}</strong> {describeNotification(r)}{" "}
                        <strong className="font-medium text-ink">
                          {cardNumber(d.card_number)} {d.card_title}
                        </strong>
                        {d.excerpt && <p className="mt-1 line-clamp-2 rounded-lg bg-black/[0.04] px-2 py-1 text-[13px] text-ink">{d.excerpt}</p>}
                        <div className="mt-1 text-xs text-ink-3">
                          {d.board_name} · {formatDateTime(r.created_at)}
                        </div>
                      </div>
                      {!r.read_at && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent" aria-label="Não lida" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
