import type { Request, Response } from 'express';
import type { PoolClient } from 'pg';
import { pool } from '../config/db';
import { thesisCampaign, thesisWrite, requireStaffPhase } from '../utils/thesis-campaign';
import { canManageCampaign } from '../utils/campaign-access';
import { audit } from '../utils/audit';
import { fail, uuid } from '../utils/validation';
import { gateState } from '../services/campaign-gate';
import { defaults, preferences, settings } from '../services/team-matching';
import {
  expireTeams,
  finishJoining,
  latest,
  notifyTeam,
  proposals,
  roster,
  snapshot,
} from '../services/team-lifecycle';
import { runTeamPreview } from '../services/matching/worker';

function manager(req: Request) {
  if (!canManageCampaign(req)) fail('Bạn không có quyền điều phối ghép nhóm', 403);
}
function student(req: Request) {
  if (req.user!.active_role !== 'STUDENT') fail('Chức năng dành cho sinh viên', 403);
  return req.user!.sub;
}
async function checkGate(db: PoolClient, req: Request, id: string) {
  const gate = await gateState(req, id, 'DIRECTION_SELECTION', db);
  if (!gate.allowed) fail(gate.reason, 403);
}
export async function mine(req: Request, res: Response) {
  const user = student(req);
  const c = await thesisCampaign(req);
  const gate = await gateState(req, c.id, 'DIRECTION_SELECTION');
  const pref = (
    await pool.query('SELECT * FROM team_preferences WHERE campaign_id=$1 AND student_id=$2', [
      c.id,
      user,
    ])
  ).rows[0];
  const skills =
    (await pool.query('SELECT skills FROM student_profiles WHERE user_id=$1', [user])).rows[0]
      ?.skills ?? [];
  const pending = (await proposals(pool, c.id, user, null))[0];
  const groups = gate.allowed
    ? (
        await pool.query(
          `
    SELECT g.id,g.name,g.research_direction,u.full_name leader_name,$3::int-n.size AS remaining,r.status
    FROM student_groups g JOIN users u ON u.id=g.leader_id
    LEFT JOIN group_requests r ON r.group_id=g.id AND r.student_id=$2
    CROSS JOIN LATERAL (SELECT count(*)::int size FROM group_members WHERE group_id=g.id AND confirmation_status<>'DECLINED') n
    WHERE g.campaign_id=$1 AND g.recruiting AND n.size<$3
      AND NOT EXISTS(SELECT FROM group_members WHERE campaign_id=$1 AND student_id=$2 AND (confirmation_status='CONFIRMED' OR (group_id=g.id AND confirmation_status='PENDING')))
      AND NOT EXISTS(SELECT FROM topic_registrations WHERE group_id=g.id)
      AND NOT EXISTS(SELECT FROM thesis_assignments WHERE group_id=g.id)
      AND NOT EXISTS(SELECT FROM matching_offers WHERE group_id=g.id AND status='PENDING')
    ORDER BY g.name,g.id`,
          [c.id, user, c.max_students_per_topic ?? 2],
        )
      ).rows
    : [];
  res.json({ pref, skills, pending, groups, capacity: c.max_students_per_topic ?? 2 });
}

export async function save(req: Request, res: Response) {
  const user = student(req);
  await thesisWrite(req, async (db, c) => {
    await expireTeams(db, c.id);
    if ((await proposals(db, c.id, user, null)).length)
      fail('Hãy phản hồi đề xuất đang chờ trước khi thay đổi đăng ký', 409);
    if (req.method === 'DELETE') {
      await db.query('DELETE FROM team_preferences WHERE campaign_id=$1 AND student_id=$2', [
        c.id,
        user,
      ]);
      await audit(db, req, 'LEAVE_TEAM_POOL', 'campaigns', c.id);
      return;
    }
    await checkGate(db, req, c.id);
    if ((c.max_students_per_topic ?? 2) < 2) fail('Đợt chỉ cho phép làm cá nhân', 409);
    if (
      (
        await db.query(
          "SELECT FROM group_members WHERE campaign_id=$1 AND student_id=$2 AND confirmation_status='CONFIRMED'",
          [c.id, user],
        )
      ).rowCount
    )
      fail('Bạn đã có nhóm', 409);
    const p = preferences(req.body);
    await db.query(
      `INSERT INTO team_preferences(campaign_id,student_id,directions,desired_skills,preferred_role,slots,mode,willing_leader)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(campaign_id,student_id) DO UPDATE SET
      directions=$3,desired_skills=$4,preferred_role=$5,slots=$6,mode=$7,willing_leader=$8`,
      [
        c.id,
        user,
        p.directions,
        p.desired_skills,
        p.preferred_role,
        p.slots,
        p.mode,
        p.willing_leader,
      ],
    );
    await audit(db, req, 'SAVE_TEAM_PREFERENCES', 'campaigns', c.id);
  });
  res.json({ ok: true });
}

export async function overview(req: Request, res: Response) {
  manager(req);
  const c = await thesisCampaign(req);
  await expireTeams(pool, c.id);
  const people = await roster(pool, c.id);
  const run = await latest(pool, c.id);
  const teams = run ? await proposals(pool, c.id, null, run.id) : [];
  const unmatched = new Map<string, string>(
    run?.unmatched.map((s: { id: string; reason: string }) => [s.id, s.reason]),
  );
  const free = people.filter((p) => !p.grouped);
  const states = new Map<string, string>();
  for (const t of teams) for (const m of t.members) states.set(m.code, t.status);
  res.json({
    eligible: people.length,
    grouped: people.length - free.length,
    capacity: c.max_students_per_topic ?? 2,
    config: run?.config ?? defaults,
    run: run && { id: run.id, round: run.round, published_at: run.published_at },
    teams,
    students: free.map((s) => ({
      code: s.code,
      full_name: s.full_name,
      joined_at: s.joined_at,
      reason: !s.joined_at
        ? 'Chưa đăng ký'
        : (unmatched.get(s.id) ??
          ({ DRAFT: 'Đã có đề xuất thử', PENDING: 'Chờ xác nhận' } as Record<string, string>)[
            states.get(s.code) ?? ''
          ] ??
          'Chờ lượt ghép tiếp theo'),
    })),
  });
}

export async function preview(req: Request, res: Response) {
  manager(req);
  const start = await thesisWrite(req, async (db, c) => {
    await requireStaffPhase(db, c, 'DIRECTION_SELECTION');
    const config = settings(req.body, c.max_students_per_topic ?? 2);
    const data = await snapshot(db, c);
    if (!data.input.students.length) fail('Chưa có sinh viên đăng ký ghép nhóm', 409);
    return { ...data, config, last: (await latest(db, c.id))?.id };
  });
  const result = await runTeamPreview(start.input, start.config);
  const run = await thesisWrite(req, async (db, c) => {
    await requireStaffPhase(db, c, 'DIRECTION_SELECTION');
    const last = await latest(db, c.id);
    if (last?.id !== start.last || (await snapshot(db, c)).fingerprint !== start.fingerprint)
      fail('Dữ liệu đã thay đổi. Vui lòng chạy lại.', 409);
    const record = (
      await db.query(
        `INSERT INTO team_runs(campaign_id,round,config,fingerprint,unmatched) VALUES($1,$2,$3,$4,$5) RETURNING id,round`,
        [
          c.id,
          (last?.round ?? 0) + 1,
          start.config,
          start.fingerprint,
          JSON.stringify(result.unmatched),
        ],
      )
    ).rows[0];
    for (const t of result.teams) {
      await db.query(
        `WITH draft AS (
        INSERT INTO team_proposals(run_id,leader_id,direction,score,details) VALUES($1,$2,$3,$4,$5) RETURNING id)
        INSERT INTO team_members(proposal_id,student_id) SELECT draft.id,student FROM draft CROSS JOIN unnest($6::uuid[]) AS student`,
        [record.id, t.leader_id, t.direction, t.score, t.details, t.ids],
      );
    }
    await audit(db, req, 'PREVIEW_TEAMS', 'team_runs', record.id, null, {
      teams: result.teams.length,
      unmatched: result.unmatched.length,
    });
    return record;
  });
  res.status(201).json(run);
}

export async function publish(req: Request, res: Response) {
  manager(req);
  const id = uuid(req.params.runId, 'Lượt ghép');
  await thesisWrite(req, async (db, c) => {
    await requireStaffPhase(db, c, 'DIRECTION_SELECTION');
    const run = await latest(db, c.id);
    if (run?.id !== id || run.published_at)
      fail('Chỉ công bố được bản chạy thử mới nhất chưa công bố', 409);
    if ((await snapshot(db, c)).fingerprint !== run.fingerprint)
      fail('Danh sách hoặc hồ sơ đã thay đổi. Vui lòng chạy lại.', 409);
    const result = await db.query(
      `UPDATE team_proposals p SET status='PENDING',
      expires_at=least(m.end_at,statement_timestamp()+make_interval(hours=>$3))
      FROM campaign_milestones m WHERE m.campaign_id=$2 AND m.phase='DIRECTION_SELECTION'
      AND m.end_at>statement_timestamp() AND p.run_id=$1 AND p.status='DRAFT' RETURNING p.id`,
      [id, c.id, run.config.hours],
    );
    if (!result.rowCount) fail('Không có đề xuất để công bố hoặc đã hết hạn', 409);
    await db.query('UPDATE team_runs SET published_at=clock_timestamp() WHERE id=$1', [id]);
    const { rows } = await db.query(
      'SELECT m.student_id FROM team_members m JOIN team_proposals p ON p.id=m.proposal_id WHERE p.run_id=$1',
      [id],
    );
    await notifyTeam(
      db,
      rows.map((r) => r.student_id),
      c.id,
      'Có đề xuất nhóm mới trong đợt ' + c.name + '. Hãy vào Nhóm đồ án để phản hồi.',
    );
    if (run.unmatched.length) {
      await notifyTeam(
        db,
        run.unmatched.map((s: { id: string }) => s.id),
        c.id,
        'Bạn chưa có nhóm trong lượt ghép của đợt ' +
          c.name +
          '. Đăng ký vẫn được giữ. Bạn có thể tìm nhóm đang tuyển hoặc chờ lượt tiếp theo.',
      );
    }
    await audit(db, req, 'PUBLISH_TEAMS', 'team_runs', id);
  });
  res.json({ ok: true });
}

export async function respond(req: Request, res: Response) {
  const user = student(req);
  const id = uuid(req.params.proposalId, 'Đề xuất');
  const decision = req.body?.decision;
  if (!['CONFIRMED', 'DECLINED'].includes(decision)) fail('Phản hồi không hợp lệ');
  const groupId = await thesisWrite(req, async (db, c) => {
    const t = (
      await db.query(
        `SELECT p.*,m.decision,p.expires_at>clock_timestamp() AS valid FROM team_proposals p
      JOIN team_runs r ON r.id=p.run_id JOIN team_members m ON m.proposal_id=p.id
      WHERE p.id=$1 AND r.campaign_id=$2 AND m.student_id=$3 AND r.published_at IS NOT NULL FOR UPDATE OF p`,
        [id, c.id, user],
      )
    ).rows[0];
    if (!t) fail('Không tìm thấy đề xuất', 404);
    if (t.decision === decision) return t.group_id;
    if (t.status !== 'PENDING' || !t.valid || t.decision !== 'PENDING')
      fail('Đề xuất đã đóng hoặc bạn đã phản hồi', 409);
    if (decision === 'CONFIRMED') await checkGate(db, req, c.id);
    await db.query('UPDATE team_members SET decision=$3 WHERE proposal_id=$1 AND student_id=$2', [
      id,
      user,
      decision,
    ]);
    const members = (await db.query('SELECT * FROM team_members WHERE proposal_id=$1', [id])).rows;
    const ids = members.map((m) => m.student_id);
    await audit(db, req, 'RESPOND_TEAM', 'team_proposals', id, null, { decision });
    if (decision === 'DECLINED') {
      await db.query("UPDATE team_proposals SET status='DECLINED' WHERE id=$1", [id]);
      await notifyTeam(
        db,
        ids,
        c.id,
        'Đề xuất không được tất cả thành viên xác nhận. Bạn đang chờ ghép lại.',
      );
    } else if (members.every((m) => m.decision === 'CONFIRMED')) {
      const eligible = await roster(db, c.id, ids);
      if (
        ids.length < 2 ||
        ids.length > (c.max_students_per_topic ?? 2) ||
        eligible.length !== ids.length ||
        eligible.some((s) => s.grouped || !s.joined_at)
      )
        fail('Danh sách không còn hợp lệ hoặc đã vượt giới hạn nhóm', 409);
      const group = (
        await db.query(
          `INSERT INTO student_groups(campaign_id,name,leader_id,research_direction)
        VALUES($1,$2,$3,$4) RETURNING id`,
          [c.id, 'Nhóm ' + t.direction + ' · ' + id.slice(0, 6), t.leader_id, t.direction],
        )
      ).rows[0];
      // The database trigger already confirms the leader.
      await db.query(
        `INSERT INTO group_members(group_id,student_id,campaign_id,confirmation_status)
        SELECT $1,member,$2,'CONFIRMED' FROM unnest($3::uuid[]) member WHERE member<>$4`,
        [group.id, c.id, ids, t.leader_id],
      );
      await db.query("UPDATE team_proposals SET status='CONFIRMED',group_id=$2 WHERE id=$1", [
        id,
        group.id,
      ]);
      await finishJoining(db, c.id, ids);
      await notifyTeam(db, ids, c.id, 'Tất cả thành viên đã xác nhận. Nhóm của bạn đã được tạo.');
      await audit(db, req, 'CREATE_MATCHED_GROUP', 'student_groups', group.id, null, {
        proposal: id,
      });
      return group.id;
    }
    return null;
  });
  res.json({ group_id: groupId });
}
