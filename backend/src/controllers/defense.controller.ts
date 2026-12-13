import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import type { PoolClient } from 'pg';
import { pool } from '../config/db';
import { activeCampaign, pdf, withCampaign } from '../utils/academic';
import { campaignAccess, globalRole, timestamp } from '../utils/campaign-access';
import { requireUnpublished } from '../utils/result-lock';
import { fail, text, uuid } from '../utils/validation';
import { audit } from '../utils/audit';
import { gradeScores, rubricFor } from './rubrics.controller';

export function manages(req: Request) {
  const u = req.user!;
  return (
    globalRole(req) ||
    (u.active_role === 'FACULTY_MANAGER' && !u.scope.department_id && !u.scope.major_id)
  );
}

const assignments = `SELECT a.*,g.name AS group_name,g.leader_id,t.title_vi,t.research_field,t.co_supervisor_id,
 u.full_name AS supervisor,rv.full_name AS reviewer,s.id AS schedule_id,s.start_time,s.end_time,
 c.name AS council,c.room,s.meeting_minutes_qa,s.revision_notes,dep.filename,dep.approved_at,
 (SELECT jsonb_agg(jsonb_build_object('id',m.student_id,'name',su.full_name) ORDER BY su.full_name)
 FROM group_members m JOIN users su ON su.id=m.student_id WHERE m.group_id=g.id AND m.confirmation_status='CONFIRMED') AS students,
 (SELECT jsonb_agg(jsonb_build_object('id',cm.lecturer_id,'name',cu.full_name,'position',cm.position))
 FROM council_members cm JOIN users cu ON cu.id=cm.lecturer_id WHERE cm.council_id=c.id) AS members
 FROM thesis_assignments a JOIN student_groups g ON g.id=a.group_id JOIN topics t ON t.id=a.topic_id
 JOIN users u ON u.id=a.supervisor_id LEFT JOIN users rv ON rv.id=a.reviewer_id
 LEFT JOIN defense_schedules s ON s.assignment_id=a.id LEFT JOIN defense_councils c ON c.id=s.council_id
 LEFT JOIN defense_deposits dep ON dep.assignment_id=a.id WHERE a.campaign_id=$1`;

function visible(req: Request, a: any) {
  const u = req.user!;
  return (
    manages(req) ||
    (u.active_role === 'STUDENT' && a.students?.some((s: any) => s.id === u.sub)) ||
    (u.active_role === 'LECTURER' &&
      (u.sub === a.supervisor_id ||
        u.sub === a.reviewer_id ||
        a.members?.some((m: any) => m.id === u.sub)))
  );
}

export async function lecturers(db: Pick<PoolClient, 'query'>, c: any) {
  return (
    await db.query(
      `SELECT l.user_id AS id,u.full_name AS name,l.specialization,
 (SELECT count(*) FROM thesis_assignments a WHERE a.reviewer_id=l.user_id AND a.campaign_id=$2)::int AS load
 FROM lecturer_profiles l JOIN users u ON u.id=l.user_id AND u.is_active JOIN departments d ON d.id=l.department_id
 WHERE d.faculty_id=$1 AND EXISTS(SELECT FROM user_roles ur JOIN roles r ON r.id=ur.role_id
 WHERE ur.user_id=u.id AND r.code='LECTURER' AND (ur.campaign_id IS NULL OR ur.campaign_id=$2)
 AND (ur.faculty_id IS NULL OR ur.faculty_id=$1) AND (ur.major_id IS NULL OR ur.major_id=$3)
 AND (ur.department_id IS NULL OR $4::uuid IS NULL OR ur.department_id=$4))
 ORDER BY load,u.full_name,l.user_id`,
      [c.faculty_id, c.id, c.major_id, c.department_id],
    )
  ).rows;
}
export const list = async (req: Request, res: Response) => {
  const c = await campaignAccess(req, req.params.id);
  const rows = (await pool.query(assignments + ' ORDER BY g.name,a.id', [c.id])).rows.filter((a) =>
    visible(req, a),
  );
  const templates = (
    await pool.query(
      `SELECT b.slot,t.id,t.name,t.criteria FROM campaign_rubric_templates b JOIN rubric_templates t ON t.id=b.template_id
 WHERE b.campaign_id=$1 AND b.slot IN ('THESIS_COUNCIL','THESIS_REVIEWER')`,
      [c.id],
    )
  ).rows;
  const grades = (
    await pool.query(
      `SELECT g.assignment_id,g.student_id,g.slot,g.evaluator_id,g.total_score,g.scores,g.comment,t.criteria,t.id AS template_id
 FROM defense_grades g JOIN rubric_templates t ON t.id=g.template_id WHERE g.assignment_id=ANY($1::uuid[])
 AND ($2 OR g.evaluator_id=$3 OR ($4 AND g.student_id=$3 AND EXISTS(SELECT FROM final_grades f WHERE f.student_id=g.student_id AND f.campaign_id=$5 AND f.is_published)))`,
      [
        rows.map((a) => a.id),
        manages(req),
        req.user!.sub,
        req.user!.active_role === 'STUDENT',
        c.id,
      ],
    )
  ).rows;
  res.json({
    manager: manages(req),
    me: req.user!.sub,
    assignments: rows,
    templates,
    grades,
    lecturers: manages(req) ? await lecturers(pool, c) : [],
  });
};

async function schedule(db: PoolClient, c: any, a: any, b: any) {
  if (a.status !== 'ALLOWED_TO_DEFEND' || a.schedule_id)
    fail('Cần phân công đủ tư cách bảo vệ và chưa có lịch', 409);
  const reviewer = uuid(b.reviewer_id, 'Phản biện'),
    chair = uuid(b.chair_id, 'Chủ tịch'),
    secretary = uuid(b.secretary_id, 'Thư ký');
  const ids = [reviewer, chair, secretary];
  const allowed = new Set((await lecturers(db, c)).map((l) => l.id));
  if (
    new Set(ids).size !== 3 ||
    ids.includes(a.supervisor_id) ||
    ids.includes(a.co_supervisor_id) ||
    ids.some((id) => !allowed.has(id))
  )
    fail('Chọn ba giảng viên khác nhau trong khoa, khác người hướng dẫn');
  const start = timestamp(b.start_time, 'Bắt đầu'),
    end = timestamp(b.end_time, 'Kết thúc');
  if (
    new Date(start).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }) !==
    new Date(end).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
  )
    fail('Phiên bảo vệ cần nằm trong một ngày');
  if (start >= end) fail('Giờ kết thúc phải sau giờ bắt đầu');
  const configured = (
    await db.query(
      "SELECT start_at,end_at,is_locked_override FROM campaign_milestones WHERE campaign_id=$1 AND phase='DEFENSE_COUNCIL'",
      [c.id],
    )
  ).rows[0];
  if (
    configured &&
    (configured.is_locked_override ||
      new Date(start) < configured.start_at ||
      new Date(end) > configured.end_at)
  )
    fail('Lịch phải nằm trong mốc bảo vệ đang mở của đợt', 409);
  const room = text(b.room, 'Phòng', 100),
    name = text(b.name, 'Tên hội đồng', 255);
  // Serialize scheduling across campaigns that share rooms or lecturers.
  await db.query("SELECT pg_advisory_xact_lock(hashtext('defense-schedule'))");
  const clash = await db.query(
    `SELECT FROM defense_schedules s JOIN defense_councils c ON c.id=s.council_id
 WHERE s.start_time<$2 AND s.end_time>$1 AND (lower(trim(c.room))=lower(trim($3)) OR EXISTS
 (SELECT FROM council_members cm WHERE cm.council_id=c.id AND cm.lecturer_id=ANY($4::uuid[])))`,
    [start, end, room, ids],
  );
  if (clash.rowCount) fail('Trùng phòng hoặc trùng lịch giảng viên', 409);
  let council = (
    await db.query(
      `SELECT c.id FROM defense_councils c WHERE c.campaign_id=$1 AND lower(c.name)=lower($2)
 AND lower(c.room)=lower($3) AND c.defense_date=($4::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
 AND EXISTS(SELECT FROM council_members WHERE council_id=c.id AND lecturer_id=$5 AND position='REVIEWER_MEMBER')
 AND EXISTS(SELECT FROM council_members WHERE council_id=c.id AND lecturer_id=$6 AND position='CHAIRMAN')
 AND EXISTS(SELECT FROM council_members WHERE council_id=c.id AND lecturer_id=$7 AND position='SECRETARY')
 ORDER BY c.id LIMIT 1`,
      [c.id, name, room, start, ...ids],
    )
  ).rows[0];
  if (!council) {
    const created = await db.query(
      `INSERT INTO defense_councils(campaign_id,code,name,room,defense_date,start_time,end_time)
 VALUES($1,$2,$3,$4,($5::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,($5::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::time,
 ($6::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::time) RETURNING id`,
      [c.id, 'HD-' + randomUUID(), name, room, start, end],
    );
    council = created.rows[0];
    for (const [i, position] of ['REVIEWER_MEMBER', 'CHAIRMAN', 'SECRETARY'].entries()) {
      await db.query(
        'INSERT INTO council_members(council_id,lecturer_id,position) VALUES($1,$2,$3)',
        [council.id, ids[i], position],
      );
    }
  } else {
    await db.query(
      `UPDATE defense_councils SET start_time=least(start_time,($2::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::time),
 end_time=greatest(end_time,($3::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::time) WHERE id=$1`,
      [council.id, start, end],
    );
  }
  await db.query('UPDATE thesis_assignments SET reviewer_id=$1 WHERE id=$2', [reviewer, a.id]);
  await db.query(
    'INSERT INTO defense_schedules(council_id,assignment_id,presentation_order,start_time,end_time) VALUES($1,$2,1,$3,$4)',
    [council.id, a.id, start, end],
  );
  await db.query(
    `WITH ordered AS (SELECT id,row_number() OVER(ORDER BY start_time,id) AS seq FROM defense_schedules WHERE council_id=$1)
 UPDATE defense_schedules s SET presentation_order=o.seq FROM ordered o WHERE o.id=s.id`,
    [council.id],
  );
  await db.query(
    `INSERT INTO notifications(recipient_id,type,title,content,reference_id) SELECT DISTINCT uid,'DEFENSE_SCHEDULE','Đã xếp lịch bảo vệ',$1::text,$2::uuid
 FROM unnest($3::uuid[]) uid`,
    [
      a.title_vi +
        ' · ' +
        room +
        ' · ' +
        new Date(start).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
      a.id,
      [...ids, a.supervisor_id, ...a.students.map((s: any) => s.id)],
    ],
  );
}

export const change = async (req: Request, res: Response) => {
  const action = String(req.params.action ?? 'deposit'),
    who = req.user!,
    b = req.body ?? {};
  await withCampaign(req, async (db, c) => {
    const {
      rows: [a],
    } = await db.query(assignments + ' AND a.id=$2', [
      c.id,
      uuid(req.params.assignmentId, 'Phân công'),
    ]);
    if (!a || !visible(req, a)) fail('Không tìm thấy phân công', 404);
    if (!activeCampaign(c.status)) fail('Đợt đã đóng hoặc chưa mở', 409);
    if (!['deposit', 'accept'].includes(action)) await requireUnpublished(db, c.id);
    const member = who.active_role === 'LECTURER' && a.members?.find((m: any) => m.id === who.sub);
    let detail: Record<string, unknown> = {};
    switch (action) {
      case 'schedule':
        if (!manages(req)) fail('Chỉ quản lý được xếp lịch', 403);
        await schedule(db, c, a, b);
        detail = { reviewer_id: b.reviewer_id, start_time: b.start_time, room: b.room };
        break;
      case 'grade': {
        const slot = b.slot;
        if (
          !(
            slot === 'THESIS_REVIEWER' &&
            who.active_role === 'LECTURER' &&
            who.sub === a.reviewer_id
          ) &&
          !(slot === 'THESIS_COUNCIL' && member)
        )
          fail('Không thuộc vai trò chấm', 403);
        if (!a.schedule_id || a.status !== 'ALLOWED_TO_DEFEND' || a.meeting_minutes_qa)
          fail('Phiếu chấm đã đóng hoặc chưa có lịch', 409);
        if (slot === 'THESIS_COUNCIL' && Date.now() < new Date(a.start_time).getTime())
          fail('Chưa đến phiên bảo vệ', 409);
        const student = uuid(b.student_id, 'Sinh viên');
        if (!a.students.some((s: any) => s.id === student)) fail('Sinh viên ngoài nhóm');
        const key = [a.id, student, who.sub, slot];
        const prev = (
          await db.query(
            'SELECT * FROM defense_grades WHERE assignment_id=$1 AND student_id=$2 AND evaluator_id=$3 AND slot=$4',
            key,
          )
        ).rows[0];
        const rubric = await rubricFor(db, c.id, slot, prev?.template_id);
        if (b.template_id !== rubric.id) fail('Rubric đã thay đổi, hãy tải lại', 409);
        const grade = gradeScores(rubric, b.scores);
        await db.query(
          `INSERT INTO defense_grades(assignment_id,student_id,evaluator_id,slot,template_id,scores,total_score,comment) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
 ON CONFLICT(assignment_id,student_id,evaluator_id,slot) DO UPDATE SET scores=excluded.scores,total_score=excluded.total_score,comment=excluded.comment`,
          [
            ...key,
            rubric.id,
            JSON.stringify(grade.scores),
            grade.total_score,
            b.comment ? text(b.comment, 'Nhận xét', 2000) : null,
          ],
        );
        detail = {
          student_id: student,
          slot,
          previous: prev?.total_score ?? null,
          total_score: grade.total_score,
        };
        break;
      }
      case 'minutes':
        if (!member || !['SECRETARY', 'CHAIRMAN'].includes(member.position))
          fail('Chỉ chủ tịch hoặc thư ký lập biên bản', 403);
        if (
          a.status !== 'ALLOWED_TO_DEFEND' ||
          a.meeting_minutes_qa ||
          Date.now() < new Date(a.start_time).getTime()
        )
          fail('Chưa thể chốt hoặc biên bản đã chốt', 409);
        if (
          (
            await db.query('SELECT count(*)::int AS n FROM defense_grades WHERE assignment_id=$1', [
              a.id,
            ])
          ).rows[0].n !==
          a.students.length * (1 + a.members.length)
        )
          fail('Chưa đủ phiếu phản biện và hội đồng cho từng sinh viên', 409);
        await db.query(
          'UPDATE defense_schedules SET meeting_minutes_qa=$2,revision_notes=$3,post_defense_revision_required=$4,is_revision_approved=$5 WHERE id=$1',
          [
            a.schedule_id,
            text(b.minutes, 'Biên bản', 12000),
            b.revision ? text(b.revision, 'Yêu cầu chỉnh sửa', 3000) : null,
            !!b.revision,
            !b.revision,
          ],
        );
        break;
      case 'deposit': {
        if (who.active_role !== 'STUDENT' || who.sub !== a.leader_id)
          fail('Chỉ trưởng nhóm nộp lưu chiểu', 403);
        if (!a.meeting_minutes_qa || a.approved_at)
          fail('Cần biên bản đã chốt và hồ sơ còn mở', 409);
        const m = (
          await db.query(
            `SELECT now() BETWEEN m.start_at AND greatest(m.end_at,o.extended_until) AND NOT coalesce(m.is_locked_override,false) AS open
 FROM campaign_milestones m LEFT JOIN timeline_overrides o ON o.milestone_id=m.id AND o.target_user_id=$2
 WHERE m.campaign_id=$1 AND m.phase='POST_DEFENSE_ARCHIVE'`,
            [c.id, who.sub],
          )
        ).rows[0];
        if (m && !m.open) fail('Ngoài mốc nộp lưu chiểu', 403);
        const f = pdf(req)!;
        await db.query(
          `INSERT INTO defense_deposits(assignment_id,filename,content,submitted_by) VALUES($1,$2,$3,$4)
 ON CONFLICT(assignment_id) DO UPDATE SET filename=excluded.filename,content=excluded.content,submitted_at=now(),submitted_by=excluded.submitted_by`,
          [a.id, f.name, f.bytes, who.sub],
        );
        detail = { filename: f.name };
        break;
      }
      case 'accept':
        if (!manages(req) && !(who.active_role === 'LECTURER' && who.sub === a.supervisor_id))
          fail('Chỉ khoa hoặc giảng viên hướng dẫn duyệt lưu chiểu', 403);
        if (!a.filename || a.approved_at) fail('Chưa có bản nộp cần duyệt', 409);
        await db.query(
          'UPDATE defense_deposits SET approved_at=now(),approved_by=$2 WHERE assignment_id=$1',
          [a.id, who.sub],
        );
        await db.query('UPDATE defense_schedules SET is_revision_approved=true WHERE id=$1', [
          a.schedule_id,
        ]);
        await db.query("UPDATE thesis_assignments SET status='COMPLETED' WHERE id=$1", [a.id]);
        break;
      default:
        fail('Thao tác không tồn tại', 404);
    }
    await audit(
      db,
      req,
      'DEFENSE_' + action.toUpperCase(),
      'thesis_assignments',
      a.id,
      null,
      detail,
    );
  });
  res.json({ message: 'Đã lưu' });
};

export const download = async (req: Request, res: Response) => {
  const c = await campaignAccess(req, req.params.id);
  const {
    rows: [a],
  } = await pool.query(assignments + ' AND a.id=$2', [
    c.id,
    uuid(req.params.assignmentId, 'Phân công'),
  ]);
  if (!a || !visible(req, a) || !a.filename) fail('Không tìm thấy bản lưu chiểu', 404);
  const f = (
    await pool.query('SELECT content FROM defense_deposits WHERE assignment_id=$1', [a.id])
  ).rows[0];
  res.attachment(a.filename).type('application/pdf').send(f.content);
};
