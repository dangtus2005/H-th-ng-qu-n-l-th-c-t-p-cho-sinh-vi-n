import type { Request, Response } from 'express';
import type { PoolClient } from 'pg';
import { pool } from '../config/db';
import { activeCampaign, withCampaign } from '../utils/academic';
import { campaignAccess, canManageCampaign, timestamp } from '../utils/campaign-access';
import { requireUnpublished } from '../utils/result-lock';
import { audit } from '../utils/audit';
import { fail, text, uuid } from '../utils/validation';
import { lecturers } from './defense.controller';

const types = [
  'CHANGE_TOPIC',
  'CHANGE_SUPERVISOR',
  'CHANGE_COMPANY',
  'EXTEND_DEADLINE',
  'DEFER_DEFENSE',
  'WITHDRAW_COURSE',
];
type DB = Pick<PoolClient, 'query'>;
async function profile(db: DB, c: string, student: string) {
  const {
    rows: [a],
  } = await db.query(
    `SELECT a.*,g.leader_id,(SELECT count(*)::int FROM group_members WHERE group_id=g.id AND confirmation_status='CONFIRMED') AS size
 FROM thesis_assignments a JOIN student_groups g ON g.id=a.group_id JOIN group_members m ON m.group_id=g.id AND m.confirmation_status='CONFIRMED'
 WHERE a.campaign_id=$1 AND m.student_id=$2`,
    [c, student],
  );
  const {
    rows: [p],
  } = await db.query(
    "SELECT * FROM internship_placements WHERE campaign_id=$1 AND student_id=$2 AND status IN ('APPROVED','IN_PROGRESS')",
    [c, student],
  );
  const enrolled = !!(
    await db.query('SELECT FROM campaign_enrollments WHERE campaign_id=$1 AND student_id=$2', [
      c,
      student,
    ])
  ).rowCount;
  const withdrawn = !!(
    await db.query(
      "SELECT FROM campaign_eligible_students WHERE campaign_id=$1 AND student_id=$2 AND status='DROPPED_OUT'",
      [c, student],
    )
  ).rowCount;
  return { a, p, enrolled, withdrawn };
}
async function options(db: DB, c: any) {
  const topics = (
    await db.query(
      "SELECT id,title_vi AS name FROM topics WHERE campaign_id=$1 AND status='APPROVED' ORDER BY title_vi",
      [c.id],
    )
  ).rows;
  const companies = (
    await db.query(
      'SELECT id,name FROM companies WHERE managing_faculty_id=$1 AND is_verified ORDER BY name',
      [c.faculty_id],
    )
  ).rows;
  const milestones = (
    await db.query(
      'SELECT id,title AS name FROM campaign_milestones WHERE campaign_id=$1 ORDER BY start_at',
      [c.id],
    )
  ).rows;
  return { topics, companies, milestones, lecturers: await lecturers(db, c) };
}
export const list = async (req: Request, res: Response) => {
  const c = await campaignAccess(req, req.params.id),
    u = req.user!,
    manager = canManageCampaign(req),
    student = u.active_role === 'STUDENT';
  if (!manager && !student && u.active_role !== 'LECTURER') fail('Ngoài phạm vi xử lý đơn', 403);
  const rows = (
    await pool.query(
      `SELECT e.*,u.full_name AS requester,coalesce(t.title_vi,l.full_name,co.name,m.title) AS target_label FROM exception_requests e JOIN users u ON u.id=e.requester_id
 LEFT JOIN topics t ON e.type='CHANGE_TOPIC' AND t.id::text=e.payload_data->>'target'
 LEFT JOIN users l ON e.type='CHANGE_SUPERVISOR' AND l.id::text=e.payload_data->>'target'
 LEFT JOIN companies co ON e.type='CHANGE_COMPANY' AND co.id::text=e.payload_data->>'target'
 LEFT JOIN campaign_milestones m ON e.type='EXTEND_DEADLINE' AND m.id::text=e.payload_data->>'target'
 WHERE e.campaign_id=$1 AND ($2 OR ($3 AND e.requester_id=$4) OR ($5 AND e.payload_data->>'adviser'=($4::uuid)::text)) ORDER BY e.created_at DESC`,
      [c.id, manager, student, u.sub, u.active_role === 'LECTURER'],
    )
  ).rows;
  const groups = manager
    ? (
        await pool.query('SELECT id,name FROM student_groups WHERE campaign_id=$1 ORDER BY name', [
          c.id,
        ])
      ).rows
    : [];
  res.json({
    manager,
    student,
    groups,
    requests: rows,
    ...(student ? await options(pool, c) : {}),
  });
};

async function validate(db: DB, c: any, student: string, type: string, b: any) {
  const { a, p, enrolled, withdrawn } = await profile(db, c.id, student);
  if (withdrawn || !(a || p || enrolled)) fail('Sinh viên chưa tham gia hoặc đã bỏ đợt', 409);
  if (
    ['CHANGE_TOPIC', 'CHANGE_SUPERVISOR', 'DEFER_DEFENSE'].includes(type) &&
    (!a || a.leader_id !== student)
  )
    fail('Chỉ trưởng nhóm đã phân công được gửi đơn cho nhóm', 403);
  if (a && ['COMPLETED', 'FAILED'].includes(a.status)) fail('Phân công đã kết thúc', 409);
  const data: any = {
    assignment: a?.id ?? null,
    placement: p?.id ?? null,
    adviser:
      (type === 'CHANGE_COMPANY'
        ? p?.supervisor_lecturer_id
        : (a?.supervisor_id ?? p?.supervisor_lecturer_id)) ?? null,
  };
  if (type === 'EXTEND_DEADLINE') {
    data.target = uuid(b.target, 'Mốc');
    data.until = timestamp(b.until, 'Hạn mới');
    if (
      !(
        await db.query(
          `SELECT FROM campaign_milestones m LEFT JOIN timeline_overrides o ON o.milestone_id=m.id AND o.target_user_id=$4
 WHERE m.campaign_id=$1 AND m.id=$2 AND $3::timestamptz>greatest(now(),m.end_at,o.extended_until)`,
          [c.id, data.target, data.until, student],
        )
      ).rowCount
    )
      fail('Hạn mới phải sau hạn hiện tại của sinh viên và thuộc đúng đợt');
  }
  if (type === 'CHANGE_COMPANY') {
    data.target = uuid(b.target, 'Doanh nghiệp');
    if (
      !p ||
      p.company_id === data.target ||
      !(
        await db.query(
          'SELECT FROM companies WHERE id=$1 AND managing_faculty_id=$2 AND is_verified',
          [data.target, c.faculty_id],
        )
      ).rowCount
    )
      fail('Chọn doanh nghiệp đã xác minh khác nơi hiện tại');
    if (
      (await db.query('SELECT FROM internship_rubric_grades WHERE placement_id=$1', [p.id]))
        .rowCount
    )
      fail('Hồ sơ đã chấm điểm', 409);
    data.previous = p.company_id;
  }
  if (type === 'CHANGE_TOPIC' || type === 'CHANGE_SUPERVISOR') {
    if ((await db.query('SELECT FROM defense_schedules WHERE assignment_id=$1', [a.id])).rowCount)
      fail('Đã xếp lịch bảo vệ', 409);
    data.previous = a.topic_id;
    data.oldSupervisor = a.supervisor_id;
    data.target = uuid(b.target, 'Lựa chọn mới');
    if (type === 'CHANGE_TOPIC') {
      const {
        rows: [t],
      } = await db.query(
        `SELECT supervisor_id FROM topics t WHERE id=$1 AND campaign_id=$2 AND status='APPROVED'
 AND least(t.max_students,$4)>=$3 AND supervisor_id IS NOT NULL
 AND NOT EXISTS(SELECT FROM matching_offers WHERE topic_id=t.id AND status='PENDING')
 AND NOT EXISTS(SELECT FROM thesis_assignments WHERE topic_id=t.id)`,
        [data.target, c.id, a.size, c.max_students_per_topic],
      );
      if (!t) fail('Đề tài chưa duyệt, thiếu chỗ hoặc đã được giữ chỗ', 409);
      data.supervisor = t.supervisor_id;
    } else {
      if (
        data.target === a.supervisor_id ||
        !(await lecturers(db, c)).some((l) => l.id === data.target)
      )
        fail('Chọn người hướng dẫn mới trong khoa');
      data.supervisor = data.target;
    }
    if (
      data.supervisor !== a.supervisor_id &&
      !(
        await db.query(
          `SELECT FROM lecturer_quotas q WHERE q.campaign_id=$1 AND q.lecturer_id=$2
 AND current_assigned_students+$3+(SELECT count(*) FROM matching_offers o JOIN group_members m ON m.group_id=o.group_id AND m.confirmation_status='CONFIRMED' WHERE o.campaign_id=$1 AND o.supervisor_id=$2 AND o.status='PENDING')<=max_students
 AND (SELECT count(*) FROM thesis_assignments WHERE campaign_id=$1 AND supervisor_id=$2)+(SELECT count(*) FROM matching_offers WHERE campaign_id=$1 AND supervisor_id=$2 AND status='PENDING')<max_topics`,
          [c.id, data.supervisor, a.size],
        )
      ).rowCount
    )
      fail('Giảng viên mới chưa có hoặc đã hết hạn mức', 409);
  }
  if (
    a &&
    ['WITHDRAW_COURSE', 'DEFER_DEFENSE'].includes(type) &&
    (await db.query('SELECT FROM defense_grades WHERE assignment_id=$1', [a.id])).rowCount
  )
    fail('Đã có điểm bảo vệ, cần xử lý điểm trước', 409);
  if (type === 'DEFER_DEFENSE' && a.status !== 'ALLOWED_TO_DEFEND')
    fail('Nhóm chưa được phép bảo vệ', 409);
  return { data, a, p };
}
export const submit = async (req: Request, res: Response) => {
  const b = req.body ?? {},
    u = req.user!,
    reason = text(b.reason, 'Lý do', 2000);
  if (u.active_role !== 'STUDENT') fail('Chỉ sinh viên gửi yêu cầu', 403);
  if (!types.includes(b.type)) fail('Loại yêu cầu không hợp lệ');
  const id = await withCampaign(req, async (db, c) => {
    if (!activeCampaign(c.status)) fail('Đợt đang đóng', 409);
    await requireUnpublished(db, c.id);
    const { data } = await validate(db, c, u.sub, b.type, b);
    if (
      (
        await db.query(
          "SELECT FROM exception_requests WHERE campaign_id=$1 AND requester_id=$2 AND type=$3 AND status IN ('PENDING','APPROVED_STEP_1')",
          [c.id, u.sub, b.type],
        )
      ).rowCount
    )
      fail('Đã có yêu cầu cùng loại đang chờ', 409);
    const {
      rows: [row],
    } = await db.query(
      'INSERT INTO exception_requests(campaign_id,requester_id,type,reason,payload_data) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [c.id, u.sub, b.type, reason, data],
    );
    if (data.adviser)
      await db.query(
        "INSERT INTO notifications(recipient_id,title,content,type,reference_id) VALUES($1,'Đơn cần cho ý kiến',$2,'EXCEPTION',$3)",
        [data.adviser, reason, row.id],
      );
    await audit(db, req, 'SUBMIT_EXCEPTION', 'exception_requests', row.id, null, { type: b.type });
    return row.id;
  });
  res.status(201).json({ id });
};
export const decide = async (req: Request, res: Response) => {
  const decision = req.body?.decision,
    comment = text(req.body?.comment, 'Ý kiến xử lý', 2000);
  if (!['approve', 'reject', 'cancel'].includes(decision)) fail('Quyết định không hợp lệ');
  await withCampaign(req, async (db, c) => {
    const u = req.user!,
      {
        rows: [e],
      } = await db.query(
        'SELECT * FROM exception_requests WHERE id=$1 AND campaign_id=$2 FOR UPDATE',
        [uuid(req.params.requestId, 'Đơn'), c.id],
      );
    if (!e) fail('Không tìm thấy đơn', 404);
    if (!['PENDING', 'APPROVED_STEP_1'].includes(e.status)) fail('Đơn đã xử lý', 409);
    let next = 'REJECTED';
    if (decision === 'cancel') {
      if (u.active_role !== 'STUDENT' || u.sub !== e.requester_id)
        fail('Chỉ người gửi được rút', 403);
      next = 'CANCELLED';
    } else {
      const step1 = e.status === 'PENDING' && !!e.payload_data.adviser;
      if (
        step1 ? !(u.active_role === 'LECTURER' && u.sub === e.payload_data.adviser) : !canManageCampaign(req)
      )
        fail('Chưa đến lượt hoặc ngoài quyền duyệt', 403);
      if (decision === 'approve') {
        if (!activeCampaign(c.status)) fail('Đợt đang đóng', 409);
        await requireUnpublished(db, c.id);
        const { data, a } = await validate(db, c, e.requester_id, e.type, e.payload_data);
        if (
          ['adviser', 'assignment', 'placement', 'previous', 'oldSupervisor', 'supervisor'].some(
            (k) => data[k] !== e.payload_data[k],
          )
        )
          fail('Phân công đã thay đổi, cần gửi lại đơn', 409);
        next = step1 ? 'APPROVED_STEP_1' : 'APPROVED_FINAL';
        if (!step1) await applyDecision(db, c, a, e, data, u.sub);
      }
      const prefix = step1 ? 'step1' : 'final';
      await db.query(
        `UPDATE exception_requests SET ${prefix}_approver_id=$2,${prefix}_at=now(),${prefix}_comment=$3 WHERE id=$1`,
        [e.id, u.sub, comment],
      );
    }
    await db.query('UPDATE exception_requests SET status=$2 WHERE id=$1', [e.id, next]);
    await db.query(
      "INSERT INTO notifications(recipient_id,title,content,type,reference_id) VALUES($1,'Cập nhật đơn của bạn',$2,'EXCEPTION',$3)",
      [e.requester_id, comment, e.id],
    );
    await audit(
      db,
      req,
      'DECIDE_EXCEPTION',
      'exception_requests',
      e.id,
      { status: e.status },
      { status: next, type: e.type, comment, change: e.payload_data },
    );
  });
  res.json({ message: 'Đã xử lý đơn' });
};

async function applyDecision(db: PoolClient, c: any, a: any, e: any, d: any, actor: string) {
  const student = e.requester_id;
  switch (e.type) {
    case 'CHANGE_TOPIC':
    case 'CHANGE_SUPERVISOR':
      if (d.supervisor !== a.supervisor_id) {
        await db.query(
          'UPDATE lecturer_quotas SET current_assigned_students=greatest(current_assigned_students-$3,0) WHERE campaign_id=$1 AND lecturer_id=$2',
          [c.id, a.supervisor_id, a.size],
        );
        await db.query(
          'UPDATE lecturer_quotas SET current_assigned_students=current_assigned_students+$3 WHERE campaign_id=$1 AND lecturer_id=$2',
          [c.id, d.supervisor, a.size],
        );
      }
      await db.query(
        'UPDATE thesis_assignments SET topic_id=$2,supervisor_id=$3,reviewer_id=NULL,updated_at=now() WHERE id=$1',
        [a.id, e.type === 'CHANGE_TOPIC' ? d.target : a.topic_id, d.supervisor],
      );
      if (e.type === 'CHANGE_TOPIC') {
        await db.query(
          "UPDATE matching_offers SET status='SUPERSEDED' WHERE group_id=$1 AND topic_id=$2 AND status='CONFIRMED'",
          [a.group_id, a.topic_id],
        );
        await db.query("UPDATE topics SET status='APPROVED' WHERE id=$1", [a.topic_id]);
        await db.query("UPDATE topics SET status='ASSIGNED' WHERE id=$1", [d.target]);
      }
      break;
    case 'CHANGE_COMPANY':
      await db.query(
        "UPDATE internship_placements SET company_id=$2,company_mentor_id=NULL,position_id=NULL,status='PENDING_VERIFICATION' WHERE id=$1",
        [d.placement, d.target],
      );
      break;
    case 'EXTEND_DEADLINE':
      await db.query(
        `INSERT INTO timeline_overrides(milestone_id,target_user_id,extended_until,reason,granted_by) VALUES($1,$2,$3,$4,$5)
 ON CONFLICT(milestone_id,target_user_id) DO UPDATE SET extended_until=excluded.extended_until,reason=excluded.reason,granted_by=excluded.granted_by`,
        [d.target, student, d.until, e.reason, actor],
      );
      break;
    case 'DEFER_DEFENSE': {
      const old = (
        await db.query(
          'DELETE FROM defense_schedules WHERE assignment_id=$1 RETURNING council_id',
          [a.id],
        )
      ).rows[0];
      if (old)
        await db.query(
          'DELETE FROM defense_councils WHERE id=$1 AND NOT EXISTS(SELECT FROM defense_schedules WHERE council_id=$1)',
          [old.council_id],
        );
      await db.query(
        "UPDATE thesis_assignments SET status='BANNED_FROM_DEFENSE',reviewer_id=NULL,defense_ban_reason=$2 WHERE id=$1",
        [a.id, 'Hoãn bảo vệ · ' + e.reason],
      );
      break;
    }
    case 'WITHDRAW_COURSE':
      await db.query(
        `INSERT INTO campaign_eligible_students(campaign_id,student_id,status,ineligible_reason,verified_by) VALUES($1,$2,'DROPPED_OUT',$3,$4)
 ON CONFLICT(campaign_id,student_id) DO UPDATE SET status=excluded.status,ineligible_reason=excluded.ineligible_reason,verified_by=excluded.verified_by`,
        [c.id, student, e.reason, actor],
      );
      await db.query('DELETE FROM campaign_enrollments WHERE campaign_id=$1 AND student_id=$2', [
        c.id,
        student,
      ]);
      await db.query(
        "UPDATE internship_placements SET status='CANCELLED' WHERE campaign_id=$1 AND student_id=$2 AND status IN ('APPROVED','IN_PROGRESS','PENDING_VERIFICATION')",
        [c.id, student],
      );
      await db.query(
        "UPDATE group_members SET confirmation_status='DECLINED' WHERE student_id=$1 AND campaign_id=$2 AND confirmation_status='PENDING'",
        [student, c.id],
      );
      if (!a) {
        const group = (
          await db.query(
            "SELECT g.* FROM student_groups g JOIN group_members m ON m.group_id=g.id WHERE g.campaign_id=$1 AND m.student_id=$2 AND m.confirmation_status='CONFIRMED'",
            [c.id, student],
          )
        ).rows[0];
        if (group) {
          const successor = (
            await db.query(
              "SELECT student_id FROM group_members WHERE group_id=$1 AND student_id<>$2 AND confirmation_status='CONFIRMED' ORDER BY joined_at,student_id LIMIT 1",
              [group.id, student],
            )
          ).rows[0];
          if (group.leader_id === student && successor)
            await db.query('UPDATE student_groups SET leader_id=$2 WHERE id=$1', [
              group.id,
              successor.student_id,
            ]);
          if (group.leader_id !== student || successor)
            await db.query('DELETE FROM group_members WHERE group_id=$1 AND student_id=$2', [
              group.id,
              student,
            ]);
          await db.query(
            "UPDATE matching_offers SET status='EXPIRED',responded_at=now() WHERE group_id=$1 AND status='PENDING'",
            [group.id],
          );
          if (!successor && group.leader_id === student)
            await db.query(
              "UPDATE topic_registrations SET status='CANCELLED' WHERE group_id=$1 AND status='PENDING_LECTURER'",
              [group.id],
            );
        }
      }

      if (a) {
        if (a.size === 1) {
          await db.query('DELETE FROM defense_schedules WHERE assignment_id=$1', [a.id]);
          await db.query("UPDATE thesis_assignments SET status='FAILED' WHERE id=$1", [a.id]);
        } else {
          if (a.leader_id === student)
            await db.query(
              "UPDATE student_groups SET leader_id=(SELECT student_id FROM group_members WHERE group_id=$1 AND student_id<>$2 AND confirmation_status='CONFIRMED' ORDER BY joined_at,student_id LIMIT 1) WHERE id=$1",
              [a.group_id, student],
            );
          await db.query('DELETE FROM group_members WHERE group_id=$1 AND student_id=$2', [
            a.group_id,
            student,
          ]);
        }
        await db.query(
          'UPDATE lecturer_quotas SET current_assigned_students=greatest(0,current_assigned_students-1) WHERE campaign_id=$1 AND lecturer_id=$2',
          [c.id, a.supervisor_id],
        );
      }
      break;
  }
}
