-- Melhorias pedidas pela equipe (dez/2026):
--   * links de texto, arte e aberto no cartão
--   * etiquetas padrão com cores (e gerenciáveis pela equipe)
--   * histórico de movimentação de cada cartão
--   * comentário editado fica marcado como "editado"
--   * imagens coladas no comentário ficam só no comentário (não viram anexo duplicado)
--   * notificações (menções, cartões em que a pessoa é responsável)
--   * duplicar cartão
-- Só acrescenta tabelas, colunas, funções e gatilhos: pode rodar com o sistema no ar.

-- ---------------------------------------------------------------------------
-- Links do cartão
-- ---------------------------------------------------------------------------

alter table public.cards add column if not exists text_link text;
alter table public.cards add column if not exists art_link text;
alter table public.cards add column if not exists open_link text;

-- ---------------------------------------------------------------------------
-- Comentários: edição marcada e imagens dentro do comentário
-- ---------------------------------------------------------------------------

alter table public.comments add column if not exists edited_at timestamptz;

-- Ao editar: marca como editado e não deixa trocar de cartão ou de autor.
create or replace function public.comment_on_update()
returns trigger language plpgsql as $$
begin
  new.card_id := old.card_id;
  new.author_id := old.author_id;
  new.created_at := old.created_at;
  if new.body is distinct from old.body then
    new.edited_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists comments_on_update on public.comments;
create trigger comments_on_update before update on public.comments
  for each row execute function public.comment_on_update();

-- Imagem colada num comentário: fica ligada ao comentário e some junto com ele.
alter table public.attachments
  add column if not exists comment_id uuid references public.comments (id) on delete cascade;
create index if not exists attachments_comment_idx on public.attachments (comment_id);

-- ---------------------------------------------------------------------------
-- Quem é da equipe TRAME (em qualquer quadro)
-- ---------------------------------------------------------------------------

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from board_members where user_id = auth.uid() and kind = 'team'
  );
$$;

-- ---------------------------------------------------------------------------
-- Etiquetas padrão (as mesmas para todos os quadros)
-- ---------------------------------------------------------------------------

create table if not exists public.labels (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  color text not null default '#579dff' check (color ~* '^#[0-9a-f]{6}$'),
  position double precision not null default 0,
  created_at timestamptz not null default now()
);

alter table public.labels enable row level security;
drop policy if exists labels_select on public.labels;
create policy labels_select on public.labels for select using (auth.uid() is not null);
drop policy if exists labels_write on public.labels;
create policy labels_write on public.labels for all using (public.is_staff()) with check (public.is_staff());

insert into public.labels (name, color, position) values
  ('CLIENTE INTERNO',   '#0c66e4', 1000),
  ('SOLICITAÇÃO CI',    '#6cc3e0', 2000),
  ('CAMPANHA',          '#9f8fef', 3000),
  ('CSAT',              '#94c748', 4000),
  ('URGENTE',           '#f87168', 5000),
  ('ENTREGA ÚNICA',     '#4bce97', 6000),
  ('COPA CRIA',         '#f5cd47', 7000),
  ('ENTREGA MÚLTIPLA',  '#fea362', 8000),
  ('MULTICANAL',        '#e774bb', 9000)
on conflict (name) do nothing;

-- Etiquetas que os cartões já usam continuam existindo (em cinza).
insert into public.labels (name, color, position)
select distinct l, '#8590a2', 20000 from public.cards, unnest(labels) as l
on conflict (name) do nothing;

-- Renomear ou excluir uma etiqueta atualiza todos os cartões que a usam.
create or replace function public.labels_sync_cards()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    update cards set labels = array_remove(labels, old.name) where old.name = any(labels);
    return old;
  end if;
  if new.name is distinct from old.name then
    update cards set labels = array_replace(labels, old.name, new.name) where old.name = any(labels);
  end if;
  return new;
end;
$$;
drop trigger if exists labels_sync on public.labels;
create trigger labels_sync after update or delete on public.labels
  for each row execute function public.labels_sync_cards();

-- ---------------------------------------------------------------------------
-- Histórico do cartão
-- ---------------------------------------------------------------------------

-- team_only: evento que o cliente não deve ver (coluna só da equipe, data de criação).
create table if not exists public.card_activity (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards (id) on delete cascade,
  board_id uuid not null references public.boards (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  kind text not null,
  data jsonb not null default '{}',
  team_only boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists card_activity_card_idx on public.card_activity (card_id, created_at);

alter table public.card_activity enable row level security;
drop policy if exists activity_select on public.card_activity;
create policy activity_select on public.card_activity for select using (
  public.can_view_card(card_id) and (not team_only or public.is_team(board_id))
);
-- Ninguém escreve direto: só os gatilhos abaixo.

-- ---------------------------------------------------------------------------
-- Notificações
-- ---------------------------------------------------------------------------

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  board_id uuid references public.boards (id) on delete cascade,
  card_id uuid references public.cards (id) on delete cascade,
  kind text not null,
  data jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;
drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select using (user_id = auth.uid());
drop policy if exists notifications_update on public.notifications;
create policy notifications_update on public.notifications for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists notifications_delete on public.notifications;
create policy notifications_delete on public.notifications for delete using (user_id = auth.uid());

-- Registra um evento no histórico e avisa quem precisa saber.
-- p_notify: quem deve ser avisado (além disso, sempre só quem pode ver o cartão/evento).
create or replace function public.log_card_event(
  p_card uuid, p_kind text, p_data jsonb, p_team_only boolean, p_notify uuid[] default '{}'
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_card cards%rowtype;
  v_col_team boolean;
  v_actor uuid := auth.uid();
  v_board_name text;
  v_payload jsonb;
begin
  select * into v_card from cards where id = p_card;
  if not found then return; end if;
  select team_only into v_col_team from columns where id = v_card.column_id;
  select name into v_board_name from boards where id = v_card.board_id;

  insert into card_activity (card_id, board_id, actor_id, kind, data, team_only)
  values (p_card, v_card.board_id, v_actor, p_kind, coalesce(p_data, '{}'), p_team_only);

  if coalesce(array_length(p_notify, 1), 0) = 0 then return; end if;

  v_payload := coalesce(p_data, '{}') || jsonb_build_object(
    'card_title', v_card.title, 'card_number', v_card.number, 'board_name', v_board_name
  );

  insert into notifications (user_id, actor_id, board_id, card_id, kind, data)
  select distinct u, v_actor, v_card.board_id, p_card, p_kind, v_payload
  from unnest(p_notify) as u
  join profiles p on p.id = u
  left join board_members bm on bm.board_id = v_card.board_id and bm.user_id = u
  where u is distinct from v_actor
    and (p.is_admin or bm.user_id is not null)
    -- cliente não recebe aviso de cartão ou evento que ele não enxerga
    and (p.is_admin or bm.kind = 'team' or (not coalesce(v_col_team, false) and not p_team_only));
end;
$$;
revoke execute on function public.log_card_event(uuid, text, jsonb, boolean, uuid[]) from public;
revoke execute on function public.log_card_event(uuid, text, jsonb, boolean, uuid[]) from anon, authenticated;

create or replace function public.card_assignee_ids(p_card uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(user_id), '{}') from card_assignees where card_id = p_card;
$$;

-- Cartões: criação, mudança de coluna, título, datas, etiquetas, links, concluir, arquivar.
create or replace function public.cards_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_from columns%rowtype;
  v_to columns%rowtype;
  v_added text[];
  v_removed text[];
  v_assignees uuid[];
begin
  if tg_op = 'INSERT' then
    select * into v_to from columns where id = new.column_id;
    perform log_card_event(new.id, 'created',
      jsonb_build_object('column', v_to.name) || coalesce(
        (select jsonb_build_object('from_number', number, 'from_title', title) from cards
          where id = nullif(current_setting('trame.duplicated_from', true), '')::uuid), '{}'),
      coalesce(v_to.team_only, false));
    return new;
  end if;

  v_assignees := card_assignee_ids(new.id);

  if new.column_id is distinct from old.column_id then
    select * into v_from from columns where id = old.column_id;
    select * into v_to from columns where id = new.column_id;
    perform log_card_event(new.id, 'moved',
      jsonb_build_object('from', v_from.name, 'to', v_to.name),
      coalesce(v_from.team_only, false) or coalesce(v_to.team_only, false),
      v_assignees);
  end if;
  if new.title is distinct from old.title then
    perform log_card_event(new.id, 'renamed', jsonb_build_object('from', old.title, 'to', new.title), false);
  end if;
  if new.description is distinct from old.description then
    perform log_card_event(new.id, 'description', '{}', false);
  end if;
  if new.due_date is distinct from old.due_date then
    perform log_card_event(new.id, 'due_date', jsonb_build_object('from', old.due_date, 'to', new.due_date), false, v_assignees);
  end if;
  if new.start_date is distinct from old.start_date then
    perform log_card_event(new.id, 'start_date', jsonb_build_object('from', old.start_date, 'to', new.start_date), true);
  end if;
  if new.labels is distinct from old.labels then
    select coalesce(array_agg(l), '{}') into v_added from unnest(new.labels) l where not l = any(old.labels);
    select coalesce(array_agg(l), '{}') into v_removed from unnest(old.labels) l where not l = any(new.labels);
    if cardinality(v_added) + cardinality(v_removed) > 0 then
      perform log_card_event(new.id, 'labels', jsonb_build_object('added', v_added, 'removed', v_removed), false);
    end if;
  end if;
  if new.text_link is distinct from old.text_link then
    perform log_card_event(new.id, 'link', jsonb_build_object('field', 'texto', 'to', new.text_link), false);
  end if;
  if new.art_link is distinct from old.art_link then
    perform log_card_event(new.id, 'link', jsonb_build_object('field', 'arte', 'to', new.art_link), false);
  end if;
  if new.open_link is distinct from old.open_link then
    perform log_card_event(new.id, 'link', jsonb_build_object('field', 'aberto', 'to', new.open_link), false);
  end if;
  if (new.completed_at is null) is distinct from (old.completed_at is null) then
    perform log_card_event(new.id, case when new.completed_at is null then 'reopened' else 'completed' end, '{}', false, v_assignees);
  end if;
  if (new.archived_at is null) is distinct from (old.archived_at is null) then
    perform log_card_event(new.id, case when new.archived_at is null then 'restored' else 'archived' end, '{}', false);
  end if;
  return new;
end;
$$;
drop trigger if exists cards_activity_ins on public.cards;
create trigger cards_activity_ins after insert on public.cards
  for each row execute function public.cards_activity();
drop trigger if exists cards_activity_upd on public.cards;
create trigger cards_activity_upd after update on public.cards
  for each row execute function public.cards_activity();

-- Responsáveis: registra e avisa quem foi adicionado.
create or replace function public.assignees_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  -- Ao duplicar um cartão, os responsáveis copiados não geram aviso.
  if current_setting('trame.duplicating', true) = 'on' then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    select coalesce(full_name, split_part(email, '@', 1)) into v_name from profiles where id = new.user_id;
    perform log_card_event(new.card_id, 'assigned', jsonb_build_object('user', v_name, 'user_id', new.user_id), false, array[new.user_id]);
    return new;
  end if;
  if not exists (select 1 from cards where id = old.card_id) then return old; end if;
  select coalesce(full_name, split_part(email, '@', 1)) into v_name from profiles where id = old.user_id;
  perform log_card_event(old.card_id, 'unassigned', jsonb_build_object('user', v_name, 'user_id', old.user_id), false);
  return old;
end;
$$;
drop trigger if exists assignees_activity on public.card_assignees;
create trigger assignees_activity after insert or delete on public.card_assignees
  for each row execute function public.assignees_activity();

-- Peças do checklist: adicionada, pronta, reaberta, removida.
create or replace function public.checklist_activity()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if current_setting('trame.duplicating', true) = 'on' then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    perform log_card_event(new.card_id, 'item_added', jsonb_build_object('item', new.title), false);
  elsif tg_op = 'DELETE' then
    if exists (select 1 from cards where id = old.card_id) then
      perform log_card_event(old.card_id, 'item_removed', jsonb_build_object('item', old.title), false);
    end if;
    return old;
  elsif new.done is distinct from old.done then
    perform log_card_event(new.card_id, case when new.done then 'item_done' else 'item_undone' end,
      jsonb_build_object('item', new.title), false, card_assignee_ids(new.card_id));
  end if;
  return new;
end;
$$;
drop trigger if exists checklist_activity on public.checklist_items;
create trigger checklist_activity after insert or update or delete on public.checklist_items
  for each row execute function public.checklist_activity();

-- Anexos (os do comentário ficam de fora: já aparecem no próprio comentário).
create or replace function public.attachments_activity()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.comment_id is null then
      perform log_card_event(new.card_id, 'attached', jsonb_build_object('file', new.name), false);
    end if;
    return new;
  end if;
  if old.comment_id is null and exists (select 1 from cards where id = old.card_id) then
    perform log_card_event(old.card_id, 'detached', jsonb_build_object('file', old.name), false);
  end if;
  return old;
end;
$$;
drop trigger if exists attachments_activity on public.attachments;
create trigger attachments_activity after insert or delete on public.attachments
  for each row execute function public.attachments_activity();

-- Comentários: avisa os mencionados (@) e os responsáveis pelo cartão.
-- Não entra no histórico porque o próprio comentário já aparece lá.
create or replace function public.comments_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_card cards%rowtype;
  v_col_team boolean;
  v_board_name text;
  v_excerpt text := left(regexp_replace(new.body, '\s+', ' ', 'g'), 140);
  v_new_mentions uuid[];
begin
  select * into v_card from cards where id = new.card_id;
  select team_only into v_col_team from columns where id = v_card.column_id;
  select name into v_board_name from boards where id = v_card.board_id;

  if tg_op = 'UPDATE' then
    select coalesce(array_agg(m), '{}') into v_new_mentions from unnest(new.mentions) m where not m = any(old.mentions);
  else
    v_new_mentions := new.mentions;
  end if;

  insert into notifications (user_id, actor_id, board_id, card_id, kind, data)
  select r.u, new.author_id, v_card.board_id, new.card_id, r.kind,
         jsonb_build_object('card_title', v_card.title, 'card_number', v_card.number,
                            'board_name', v_board_name, 'excerpt', v_excerpt, 'comment_id', new.id)
  from (
    select distinct on (u) u, kind from (
      select unnest(v_new_mentions) as u, 'mention' as kind, 0 as prio
      union all
      select user_id, 'comment', 1 from card_assignees where card_id = new.card_id and tg_op = 'INSERT'
    ) x order by u, prio
  ) r
  join profiles p on p.id = r.u
  left join board_members bm on bm.board_id = v_card.board_id and bm.user_id = r.u
  where r.u <> new.author_id
    and (p.is_admin or bm.user_id is not null)
    and (p.is_admin or bm.kind = 'team' or not coalesce(v_col_team, false));
  return new;
end;
$$;
drop trigger if exists comments_notify on public.comments;
create trigger comments_notify after insert or update of mentions on public.comments
  for each row execute function public.comments_notify();

-- ---------------------------------------------------------------------------
-- Duplicar cartão (com checklist, etiquetas, datas, links e responsáveis;
-- sem comentários e anexos). Fica logo abaixo do original, com número novo.
-- ---------------------------------------------------------------------------

create or replace function public.duplicate_card(p_card uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_src cards%rowtype;
  v_new uuid := gen_random_uuid();
  v_next double precision;
  r record;
  v_map jsonb := '{}';
  v_id uuid;
begin
  select * into v_src from cards where id = p_card;
  if not found or not public.can_view_card(p_card) or not public.can_edit_board(v_src.board_id) then
    raise exception 'Sem permissão para duplicar este cartão';
  end if;

  select min(position) into v_next from cards
  where column_id = v_src.column_id and position > v_src.position and archived_at is null;

  perform set_config('trame.duplicated_from', p_card::text, true);
  insert into cards (id, board_id, column_id, title, description, position, start_date, due_date, labels,
                     text_link, art_link, open_link, created_by)
  values (v_new, v_src.board_id, v_src.column_id, v_src.title || ' (cópia)', v_src.description,
          case when v_next is null then v_src.position + 1000 else (v_src.position + v_next) / 2 end,
          v_src.start_date, v_src.due_date, v_src.labels,
          v_src.text_link, v_src.art_link, v_src.open_link, auth.uid());
  perform set_config('trame.duplicated_from', '', true);

  perform set_config('trame.duplicating', 'on', true);
  for r in select * from checklist_items where card_id = p_card order by parent_id nulls first, position loop
    v_id := gen_random_uuid();
    v_map := v_map || jsonb_build_object(r.id::text, v_id);
    insert into checklist_items (id, card_id, parent_id, title, done, assignee_id, due_date, position)
    values (v_id, v_new, (v_map ->> r.parent_id::text)::uuid, r.title, false, r.assignee_id, r.due_date, r.position);
  end loop;
  insert into card_assignees (card_id, user_id)
  select v_new, user_id from card_assignees where card_id = p_card;
  perform set_config('trame.duplicating', '', true);
  return v_new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tempo real
-- ---------------------------------------------------------------------------

do $$
begin
  begin
    alter publication supabase_realtime add table public.notifications;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.card_activity;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.labels;
  exception when duplicate_object then null;
  end;
end $$;
