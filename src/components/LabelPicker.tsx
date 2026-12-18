"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { positionBetween, type Label } from "@/lib/types";
import { LABEL_COLORS, LabelChip, buttonDanger, buttonPrimary, textOn } from "./ui";

type Props = {
  labels: Label[];
  selected: string[];
  /** Equipe: pode criar, editar e excluir etiquetas. */
  canManage: boolean;
  onToggle: (name: string) => void;
  onLabelsChanged: () => void;
  onError: (msg: string) => void;
};

/** Etiquetas do cartão, no estilo do Trello: lista com as padrão, busca e cores. */
export function LabelPicker({ labels, selected, canManage, onToggle, onLabelsChanged, onError }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ id: string | null; name: string; color: string } | null>(null);

  const colorOf = (name: string) => labels.find((l) => l.name === name)?.color;
  const filtered = labels.filter((l) => l.name.toLowerCase().includes(query.trim().toLowerCase()));

  async function saveLabel() {
    if (!editing) return;
    const name = editing.name.trim().toUpperCase();
    if (!name) return;
    const { error } = editing.id
      ? await supabase.from("labels").update({ name, color: editing.color }).eq("id", editing.id)
      : await supabase
          .from("labels")
          .insert({ name, color: editing.color, position: positionBetween(labels[labels.length - 1]?.position) });
    if (error) return onError(error.code === "23505" ? "Já existe uma etiqueta com esse nome." : error.message);
    setEditing(null);
    onLabelsChanged();
  }

  async function deleteLabel() {
    if (!editing?.id) return;
    if (!confirm(`Excluir a etiqueta "${editing.name}"? Ela sai de todos os cartões de todos os quadros.`)) return;
    const { error } = await supabase.from("labels").delete().eq("id", editing.id);
    if (error) return onError(error.message);
    setEditing(null);
    onLabelsChanged();
  }

  return (
    <div className="relative">
      <div className="flex flex-wrap gap-1">
        {selected.map((l) => (
          <LabelChip key={l} label={l} color={colorOf(l)} />
        ))}
        <button
          onClick={() => setOpen((v) => !v)}
          className="rounded-md bg-black/[0.05] px-2 py-0.5 text-[11px] font-semibold text-ink-2 hover:bg-black/[0.09] hover:text-ink"
          aria-label="Escolher etiquetas"
        >
          {selected.length ? "Editar" : "+ Etiqueta"}
        </button>
      </div>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => (setOpen(false), setEditing(null))} />
          <div
            className="absolute top-8 right-0 z-40 w-72 rounded-2xl border border-line bg-white p-3 shadow-2xl"
            onKeyDown={(e) => {
              // Esc fecha só esta caixinha, não o cartão.
              if (e.key !== "Escape") return;
              e.stopPropagation();
              if (editing) setEditing(null);
              else setOpen(false);
            }}
          >
            {editing ? (
              <div className="space-y-3">
                <div className="text-center text-sm font-semibold text-ink">{editing.id ? "Editar etiqueta" : "Nova etiqueta"}</div>
                <div className="flex justify-center rounded-xl bg-black/[0.03] p-4">
                  <span
                    style={{ backgroundColor: editing.color, color: textOn(editing.color) }}
                    className="rounded-md px-3 py-1 text-xs font-semibold tracking-wide"
                  >
                    {editing.name.trim().toUpperCase() || "NOME"}
                  </span>
                </div>
                <input
                  autoFocus
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && saveLabel()}
                  placeholder="Nome da etiqueta"
                  className="w-full rounded-lg bg-black/[0.05] px-2.5 py-1.5 text-sm outline-none focus:ring-4 focus:ring-accent/15"
                />
                <div className="grid grid-cols-7 gap-1.5">
                  {LABEL_COLORS.map((c) => (
                    <button
                      key={c}
                      onClick={() => setEditing({ ...editing, color: c })}
                      style={{ backgroundColor: c }}
                      className={`h-7 rounded-md transition ${editing.color === c ? "ring-2 ring-ink ring-offset-2" : "hover:opacity-80"}`}
                      aria-label={`Cor ${c}`}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={saveLabel} className={`${buttonPrimary} py-1.5`}>
                    Salvar
                  </button>
                  <button onClick={() => setEditing(null)} className="text-sm text-ink-2 hover:text-ink">
                    Voltar
                  </button>
                  {editing.id && (
                    <button onClick={deleteLabel} className={`${buttonDanger} ml-auto px-3 py-1.5`}>
                      Excluir
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar etiquetas…"
                  className="w-full rounded-lg bg-black/[0.05] px-2.5 py-1.5 text-sm outline-none focus:ring-4 focus:ring-accent/15"
                />
                <ul className="scroll-soft mt-2 max-h-72 space-y-1 overflow-y-auto">
                  {filtered.map((l) => (
                    <li key={l.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selected.includes(l.name)}
                        onChange={() => onToggle(l.name)}
                        className="h-4 w-4 accent-[#0071e3]"
                        aria-label={l.name}
                      />
                      <button
                        onClick={() => onToggle(l.name)}
                        style={{ backgroundColor: l.color, color: textOn(l.color) }}
                        className="min-w-0 flex-1 truncate rounded-md px-2.5 py-1.5 text-left text-xs font-semibold tracking-wide transition hover:brightness-95"
                      >
                        {l.name}
                      </button>
                      {canManage && (
                        <button
                          onClick={() => setEditing({ id: l.id, name: l.name, color: l.color })}
                          className="rounded-md p-1 text-ink-3 hover:bg-black/5 hover:text-ink"
                          aria-label={`Editar ${l.name}`}
                        >
                          ✎
                        </button>
                      )}
                    </li>
                  ))}
                  {filtered.length === 0 && <li className="px-1 py-2 text-sm text-ink-3">Nenhuma etiqueta.</li>}
                </ul>
                {canManage && (
                  <button
                    onClick={() => setEditing({ id: null, name: query, color: LABEL_COLORS[7] })}
                    className="mt-2 w-full rounded-lg bg-black/[0.05] py-1.5 text-sm font-medium text-ink hover:bg-black/[0.09]"
                  >
                    Criar nova etiqueta
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
