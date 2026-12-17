-- Numeração automática das comunicações (cartões) de cada cliente.
-- Cada quadro é um cliente: o 1º cartão do quadro é o nº 1, o 2º é o nº 2, e assim por diante.
-- O número é dado pelo banco e não muda; o título continua editável.
-- Números de cartões excluídos não são reaproveitados.
-- Só acrescenta colunas, funções e gatilhos: pode rodar com o sistema no ar.

alter table public.boards add column if not exists card_seq integer not null default 0;
alter table public.cards add column if not exists number integer;

-- Numera os cartões que já existem, por ordem de criação dentro de cada quadro.
with numbered as (
  select id, board_id, row_number() over (partition by board_id order by created_at, id) as n
  from public.cards
  where number is null
),
base as (
  select board_id, coalesce(max(number), 0) as top from public.cards group by board_id
)
update public.cards c
set number = numbered.n + base.top
from numbered join base using (board_id)
where c.id = numbered.id;

update public.boards b
set card_seq = greatest(b.card_seq, coalesce((select max(number) from public.cards c where c.board_id = b.id), 0));

-- Dá o próximo número ao criar um cartão e impede que alguém troque o número depois.
-- security definer: quem cria o cartão (inclusive cliente) não precisa poder editar o quadro.
create or replace function public.card_assign_number()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update boards set card_seq = card_seq + 1 where id = new.board_id returning card_seq into new.number;
  elsif new.number is distinct from old.number then
    new.number := old.number;
  end if;
  return new;
end;
$$;

drop trigger if exists cards_assign_number on public.cards;
create trigger cards_assign_number before insert or update of number on public.cards
  for each row execute function public.card_assign_number();

alter table public.cards alter column number set not null;
create unique index if not exists cards_board_number_idx on public.cards (board_id, number);
