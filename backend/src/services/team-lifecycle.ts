import type { PoolClient } from 'pg';
import { createHash } from 'node:crypto';
import { pool } from '../config/db';
import { fail } from '../utils/validation';
import { pairKey, type Candidate } from './team-matching';

type DB = Pick<PoolClient, 'query'>;
export async function notifyTeam(db: DB, ids: string[], reference: string, message: string) {
  await db.query(
    `INSERT INTO notifications(recipient_id,title,content,type,reference_type,reference_id,action_url)
    SELECT DISTINCT id,'Nhóm đồ án',$3,'MATCH_RESULT','campaigns',$2::uuid,'#thesis-groups' FROM unnest($1::uuid[]) AS id`,
    [ids, reference, message],
  );
}

export async function expireTeams(db: DB = pool, campaignId: string | null = null) {
  await db.query(
    `WITH due AS (
      SELECT c.id FROM campaigns c WHERE ($1::uuid IS NULL OR c.id=$1)
      AND EXISTS(SELECT FROM team_runs r JOIN team_proposals p ON p.run_id=r.id
        WHERE r.campaign_id=c.id AND p.status='PENDING' AND p.expires_at<=statement_timestamp())
      FOR UPDATE OF c SKIP LOCKED
    ), expired AS (
      UPDATE team_proposals p SET status='EXPIRED' FROM due JOIN team_runs r ON r.campaign_id=due.id
      WHERE p.run_id=r.id AND p.status='PENDING' AND p.expires_at<=statement_timestamp()
      RETURNING p.id,r.campaign_id
    ), logged AS (
      INSERT INTO audit_logs(action,entity_table,entity_id)
      SELECT 'EXPIRE_TEAM','team_proposals',id FROM expired
    )
    INSERT INTO notifications(recipient_id,title,content,type,reference_type,reference_id,action_url)
    SELECT m.student_id,'Đề xuất nhóm hết hạn','Bạn đã trở lại danh sách chờ ghép nhóm.',
      'MATCH_RESULT','campaigns',e.campaign_id,'#thesis-groups'
    FROM expired e JOIN team_members m ON m.proposal_id=e.id`,
    [campaignId],
  );
}

// Run inside the same campaign transaction for manual and automatic joins.
export async function finishJoining(db: PoolClient, campaign: string, ids: string[]) {
  await db.query(
    'DELETE FROM team_preferences WHERE campaign_id=$1 AND student_id=ANY($2::uuid[])',
    [campaign, ids],
  );
  await db.query('DELETE FROM group_requests WHERE campaign_id=$1 AND student_id=ANY($2::uuid[])', [
    campaign,
    ids,
  ]);
  await db.query(
    `UPDATE group_members SET confirmation_status='DECLINED' WHERE campaign_id=$1 AND student_id=ANY($2::uuid[]) AND confirmation_status='PENDING'`,
    [campaign, ids],
  );
  const { rows } = await db.query(
    `WITH cancelled AS (
    UPDATE team_proposals p SET status='CANCELLED' FROM team_runs r WHERE p.run_id=r.id AND r.campaign_id=$1
      AND p.status='PENDING' AND EXISTS (SELECT FROM team_members m WHERE m.proposal_id=p.id AND m.student_id=ANY($2::uuid[]))
    RETURNING p.id
  ) SELECT m.student_id FROM cancelled c JOIN team_members m ON m.proposal_id=c.id WHERE NOT (m.student_id=ANY($2::uuid[]))`,
    [campaign, ids],
  );
  if (rows.length)
    await notifyTeam(
      db,
      rows.map((m) => m.student_id),
      campaign,
      'Một thành viên đã vào nhóm khác. Bạn đang chờ ghép lại.',
    );
}

export async function roster(db: DB, id: string, ids: string[] | null = null) {
  const { rows } = await db.query<
    Candidate & { full_name: string; code: string; grouped: boolean; joined_at: Date | null }
  >(
    `
    SELECT u.id,u.full_name,u.code,coalesce(s.skills,'{}') skills,
      t.directions,t.desired_skills,t.preferred_role,t.slots,t.mode,t.willing_leader,t.joined_at,
      EXISTS(SELECT FROM group_members gm WHERE gm.campaign_id=c.id AND gm.student_id=u.id AND gm.confirmation_status='CONFIRMED') grouped
    FROM campaigns c JOIN campaign_eligible_students e ON e.campaign_id=c.id
    JOIN users u ON u.id=e.student_id JOIN student_profiles s ON s.user_id=u.id
    JOIN majors m ON m.id=s.major_id JOIN departments d ON d.id=m.department_id
    LEFT JOIN team_preferences t ON t.campaign_id=c.id AND t.student_id=u.id
    WHERE c.id=$1 AND ($2::uuid[] IS NULL OR u.id=ANY($2)) AND u.is_active AND e.status='ELIGIBLE'
      AND (NOT c.enforce_min_credits OR e.verified_credits>=c.min_credits_required)
      AND (c.prerequisite_note IS NULL OR e.verified_prerequisite=c.prerequisite_note)
      AND d.faculty_id=c.faculty_id AND (c.major_id IS NULL OR s.major_id=c.major_id)
      AND (c.training_system IS NULL OR m.training_system=c.training_system)
      AND EXISTS(SELECT FROM user_roles ur JOIN roles role ON role.id=ur.role_id WHERE ur.user_id=u.id AND role.code='STUDENT')
    ORDER BY t.joined_at,u.id`,
    [id, ids],
  );
  return rows;
}

export async function snapshot(db: DB, campaign: any) {
  await expireTeams(db, campaign.id);
  if (
    (
      await db.query(
        `SELECT FROM team_runs r JOIN team_proposals p ON p.run_id=r.id
    WHERE r.campaign_id=$1 AND p.status='PENDING' LIMIT 1`,
        [campaign.id],
      )
    ).rowCount
  )
    fail('Vẫn còn đề xuất chờ xác nhận. Hãy đợi kết thúc vòng trước.', 409);
  const students = (await roster(db, campaign.id)).filter((s) => !s.grouped && s.joined_at);
  const { rows } = await db.query(
    `SELECT DISTINCT a.student_id a,b.student_id b
    FROM team_runs r JOIN team_proposals p ON p.run_id=r.id JOIN team_members a ON a.proposal_id=p.id
    JOIN team_members b ON b.proposal_id=p.id AND a.student_id<b.student_id
    WHERE r.campaign_id=$1 AND p.status IN ('DECLINED','EXPIRED') ORDER BY a,b`,
    [campaign.id],
  );
  const input = { students, excluded: rows.map((r) => pairKey(r.a, r.b)) };
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([campaign.max_students_per_topic, input]))
    .digest('hex');
  return { input, fingerprint };
}

export async function latest(db: DB, campaign: string) {
  return (
    await db.query('SELECT * FROM team_runs WHERE campaign_id=$1 ORDER BY round DESC LIMIT 1', [
      campaign,
    ])
  ).rows[0];
}

export async function proposals(
  db: DB,
  campaign: string,
  student: string | null,
  run: string | null,
) {
  return (
    await db.query(
      `SELECT p.id,p.status,p.expires_at,p.score,p.details,p.direction,
    json_agg(json_build_object('full_name',u.full_name,'code',u.code,'leader',p.leader_id=m.student_id,
    'me',m.student_id=$2,'decision',m.decision,'role',t.preferred_role) ORDER BY u.code) members
    FROM team_runs r JOIN team_proposals p ON p.run_id=r.id JOIN team_members m ON m.proposal_id=p.id
    JOIN users u ON u.id=m.student_id LEFT JOIN team_preferences t ON t.student_id=u.id AND t.campaign_id=r.campaign_id
    WHERE r.campaign_id=$1 AND (r.id=$3 OR ($2::uuid IS NOT NULL AND p.status='PENDING'
      AND p.expires_at>clock_timestamp() AND EXISTS (SELECT FROM team_members own WHERE own.proposal_id=p.id AND own.student_id=$2)))
    GROUP BY p.id ORDER BY p.score DESC,p.id`,
      [campaign, student, run],
    )
  ).rows;
}
