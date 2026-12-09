import "server-only";
import { sql, type Kysely } from "kysely";

export async function up<T>(db: Kysely<T>) {
  await sql`lock table feedback, comment, user_upvote in share row exclusive mode`.execute(
    db,
  );
  await sql`alter table comment add column "isStatusChange" boolean not null default false`.execute(
    db,
  );
  // A contributor could also submit the old writer's exact markup. Recognize it
  // only when the matching post status and history row share a transaction.
  // A single-transaction restore also rewrites migration rows with that xid.
  // Preserve discussion whenever later edits or a restore erased this evidence.
  await sql`update comment c set "isStatusChange"=true
    from feedback p, unnest(enum_range(null::feedback_status)) s(label)
    where p.id=c."postId" and p.status=s.label and p.xmin=c.xmin and c."authorId" is not null
      and not exists (select 1 from kysely_migration m where m.xmin=c.xmin)
      and c."parentCommentId" is null and c.revision=1 and c."moderationState"='disabled'
      and c."plainText"='Updated status to '||s.label::text
      and c.content='Updated status to <span data-type="status" data-id="'||c."postId"||
        '" data-label="'||replace(s.label::text,' ','-')||'">'||s.label::text||'</span>'`.execute(
    db,
  );
  await sql`delete from user_upvote v where not exists (select 1 from feedback where id=v."contentId")
    and not exists (select 1 from comment where id=v."contentId")`.execute(db);
  for (const table of ["feedback", "comment"] as const) {
    const target = sql.table(table);
    await sql`with totals as (select t.id, count(v."userId") as votes from ${target} t
      left join user_upvote v on v."contentId"=t.id group by t.id)
      update ${target} t set upvotes=totals.votes from totals
      where t.id=totals.id and t.upvotes<>totals.votes`.execute(db);
    await sql`alter table ${target} add check (upvotes>=0)`.execute(db);
  }
  await sql`create function remove_content_votes() returns trigger language plpgsql
    set search_path from current as $body$ begin
      delete from user_upvote where "contentId"=old.id;
      return old;
    end $body$`.execute(db);
  for (const table of ["feedback", "comment"] as const)
    await sql`create trigger remove_votes after delete on ${sql.table(table)}
      for each row execute function remove_content_votes()`.execute(db);
  // The user FK cascades away memberships. Account deletion must also remove
  // their contribution to the surviving content counters.
  await sql`create function remove_user_vote_totals() returns trigger language plpgsql
    set search_path from current as $body$ begin
      update feedback t set upvotes=upvotes-1 from user_upvote v where v."userId"=old.id and t.id=v."contentId";
      update comment t set upvotes=upvotes-1 from user_upvote v where v."userId"=old.id and t.id=v."contentId";
      return old;
    end $body$`.execute(db);
  await sql`create trigger remove_vote_totals before delete on "user"
    for each row execute function remove_user_vote_totals()`.execute(db);
}
