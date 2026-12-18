-- Cenários da migração 0005: etiquetas, histórico, notificações, comentário editado, duplicar.
-- Roda depois de rls_scenarios.sql (usa os mesmos usuários e quadro).
\set ON_ERROR_STOP 0
grant all on all tables in schema public to authenticated;
grant execute on function duplicate_card(uuid) to authenticated;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select name, color from labels order by position;
insert into card_assignees values ('d0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003');
insert into card_assignees values ('d0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002');
update cards set labels = '{URGENTE,CSAT}', start_date='2026-12-20', due_date='2026-12-22' where id='d0000000-0000-0000-0000-000000000001';
select move_card('d0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002',5);
select move_card('d0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001',5);
insert into comments (card_id, author_id, body, mentions) values ('d0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','oi @cliente','{00000000-0000-0000-0000-000000000003}');
update labels set name='MUITO URGENTE' where name='URGENTE';
select labels from cards where id='d0000000-0000-0000-0000-000000000001';
select log_card_event('d0000000-0000-0000-0000-000000000001','x','{}',false);
select duplicate_card('d0000000-0000-0000-0000-000000000001') is not null as dup;
select number, title, labels from cards order by number;
\echo '--- cliente vê histórico'
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
select kind, data from card_activity order by created_at;
select kind, data->>'excerpt' as ex from notifications order by created_at;
update comments set body='editado' ;
insert into comments (card_id, author_id, body) values ('d0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','meu');
update comments set body='meu editado' where body='meu';
select body, edited_at is not null as editado from comments order by created_at;
insert into labels (name) values ('cliente cria');
\echo '--- equipe'
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select kind, team_only from card_activity order by created_at;
select kind from notifications order by created_at;
insert into labels (name, color) values ('NOVA', '#123456');
