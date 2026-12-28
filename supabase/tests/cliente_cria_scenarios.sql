-- Cenários da migração 0006: cliente cria cartão e edita só o conteúdo do que criou.
-- Roda depois de rls_scenarios.sql e melhorias_scenarios.sql.
\set ON_ERROR_STOP 0
grant all on all tables in schema public to authenticated;
set role authenticated;
\echo '--- cliente (comenta) cria cartão na coluna visível'
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
insert into cards (id, board_id, column_id, title, labels, start_date, description, text_link)
values ('d0000000-0000-0000-0000-0000000000c1','b0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001',
        'Demanda do cliente','{URGENTE}','2026-12-01','briefing','https://texto');
select title, created_by, labels, start_date, description, text_link from cards where id='d0000000-0000-0000-0000-0000000000c1';
\echo '--- (deve falhar) cria em coluna só da equipe'
insert into cards (board_id, column_id, title) values ('b0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002','espiando');
\echo '--- (deve falhar) cria em nome de outro'
insert into cards (board_id, column_id, title, created_by) values ('b0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','falso','00000000-0000-0000-0000-000000000002');
select count(*) as falso_com_outro_autor from cards where title='falso' and created_by <> '00000000-0000-0000-0000-000000000003';
\echo '--- edita conteúdo do próprio cartão'
update cards set title='Demanda editada', description='novo briefing', art_link='https://arte', open_link='https://x', due_date='2027-01-10' where id='d0000000-0000-0000-0000-0000000000c1';
select title, description, art_link, due_date from cards where id='d0000000-0000-0000-0000-0000000000c1';
\echo '--- (deve falhar) etiquetas / arquivar / data de criação no próprio cartão'
update cards set labels='{CSAT}' where id='d0000000-0000-0000-0000-0000000000c1';
update cards set archived_at=now() where id='d0000000-0000-0000-0000-0000000000c1';
update cards set start_date='2026-01-01' where id='d0000000-0000-0000-0000-0000000000c1';
\echo '--- (0 linhas) não edita cartão da equipe'
update cards set title='hack' where id='d0000000-0000-0000-0000-000000000001';
select title from cards where id='d0000000-0000-0000-0000-000000000001';
\echo '--- peças no próprio cartão'
insert into checklist_items (card_id, title) values ('d0000000-0000-0000-0000-0000000000c1','Arte stories');
select title from checklist_items where card_id='d0000000-0000-0000-0000-0000000000c1';
\echo '--- (deve falhar) peça em cartão da equipe'
insert into checklist_items (card_id, title) values ('d0000000-0000-0000-0000-000000000001','hack');
\echo '--- mover e concluir pelo sistema continuam funcionando'
select move_card('d0000000-0000-0000-0000-0000000000c1','c0000000-0000-0000-0000-000000000001',99);
select set_card_completed('d0000000-0000-0000-0000-0000000000c1', true);
select completed_at is not null as concluido from cards where id='d0000000-0000-0000-0000-0000000000c1';
\echo '--- (deve falhar) cliente só vê não cria'
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000004';
insert into cards (board_id, column_id, title) values ('b0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','leitor');
\echo '--- equipe recebe aviso e edita tudo'
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select kind, data->>'card_title' as titulo from notifications where kind='client_created';
update cards set labels='{CSAT}', start_date='2026-12-30' where id='d0000000-0000-0000-0000-0000000000c1';
select labels, start_date from cards where id='d0000000-0000-0000-0000-0000000000c1';
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select count(*) as aviso_admin from notifications where kind='client_created';
insert into cards (board_id, column_id, title) values ('b0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','Da equipe');
select title, created_by from cards where title='Da equipe';
