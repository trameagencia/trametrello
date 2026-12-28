-- TRAME 0006: clientes criam cartões (demandas) no quadro deles.
--
-- Quem é cliente com acesso "comentar" (o padrão) ou "editar" agora pode:
--   * criar cartões nas colunas que enxerga;
--   * no cartão que ele mesmo criou: mudar título, descrição, links, deadline
--     e as peças a entregar (anexar arquivos e comentar já era permitido).
-- Etiquetas, responsáveis, data de criação, arquivar e apagar seguem só com a equipe
-- (ou clientes com acesso "editar", como antes).
-- A equipe do quadro (e os admins) recebe um aviso no sino quando um cliente cria um cartão.
-- Pode rodar mais de uma vez sem problema.

-- Quem criou o cartão passa a ser gravado sozinho.
alter table public.cards alter column created_by set default auth.uid();

-- Pode editar este cartão? Equipe/cliente "editar" em qualquer cartão;
-- cliente "comentar" só nos cartões que ele criou.
create or replace function public.can_edit_card(p_card uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from cards k
    where k.id = p_card
      and public.can_view_column(k.column_id)
      and (
        public.can_edit_board(k.board_id)
        or (public.can_comment_board(k.board_id) and k.created_by = auth.uid())
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- Cartões
-- ---------------------------------------------------------------------------

drop policy if exists cards_insert on public.cards;
create policy cards_insert on public.cards for insert with check (
  public.can_view_column(column_id)
  and board_id = (select c.board_id from columns c where c.id = column_id)
  and (
    public.can_edit_board(board_id)
    or (public.can_comment_board(board_id) and created_by = auth.uid())
  )
);

drop policy if exists cards_update on public.cards;
create policy cards_update on public.cards for update
  using (
    public.can_view_column(column_id)
    and (
      public.can_edit_board(board_id)
      or (public.can_comment_board(board_id) and created_by = auth.uid())
    )
  )
  with check (
    public.can_view_column(column_id)
    and board_id = (select c.board_id from columns c where c.id = column_id)
    and (
      public.can_edit_board(board_id)
      or (public.can_comment_board(board_id) and created_by = auth.uid())
    )
  );

-- Cliente que só comenta: no próprio cartão mexe apenas no conteúdo.
-- (Mover e concluir continuam pelas funções move_card e set_card_completed.)
-- Função sem "security definer" de propósito: assim current_user mostra se a
-- mudança veio direto do site ('authenticated') ou de uma função do sistema.
create or replace function public.cards_client_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') or public.can_edit_board(new.board_id) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.labels := '{}';
    new.start_date := null;
    new.archived_at := null;
    new.completed_at := null;
    return new;
  end if;

  if new.board_id is distinct from old.board_id
     or new.column_id is distinct from old.column_id
     or new.created_by is distinct from old.created_by
     or new.labels is distinct from old.labels
     or new.start_date is distinct from old.start_date
     or new.archived_at is distinct from old.archived_at
     or new.completed_at is distinct from old.completed_at
     or new.number is distinct from old.number then
    raise exception 'Clientes só podem mudar título, descrição, links e deadline do cartão';
  end if;
  return new;
end;
$$;
drop trigger if exists cards_client_guard on public.cards;
create trigger cards_client_guard before insert or update on public.cards
  for each row execute function public.cards_client_guard();

-- ---------------------------------------------------------------------------
-- Peças a entregar: o cliente também monta a lista no cartão que criou
-- ---------------------------------------------------------------------------

drop policy if exists checklist_write on public.checklist_items;
create policy checklist_write on public.checklist_items for all
  using (public.can_edit_card(card_id))
  with check (public.can_edit_card(card_id));

-- ---------------------------------------------------------------------------
-- Aviso para a equipe quando o cliente cria um cartão
-- ---------------------------------------------------------------------------

create or replace function public.cards_notify_client_created()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_team(new.board_id) then
    return new;
  end if;

  insert into notifications (user_id, actor_id, board_id, card_id, kind, data)
  select distinct u.id, auth.uid(), new.board_id, new.id, 'client_created',
         jsonb_build_object(
           'card_title', new.title, 'card_number', new.number,
           'board_name', (select name from boards where id = new.board_id)
         )
  from (
    select user_id as id from board_members where board_id = new.board_id and kind = 'team'
    union
    select id from profiles where is_admin
  ) u
  where u.id <> auth.uid();
  return new;
end;
$$;
drop trigger if exists cards_notify_client_created on public.cards;
create trigger cards_notify_client_created after insert on public.cards
  for each row execute function public.cards_notify_client_created();
