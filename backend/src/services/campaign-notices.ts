import nodemailer from 'nodemailer';
import type { Request, Response } from 'express';
import { pool } from '../config/db';
import { withCampaign } from '../utils/academic';
import { fail, text, uuid } from '../utils/validation';
import { audit } from '../utils/audit';
import { canManageCampaign } from '../utils/campaign-access';

export const broadcast = async (req: Request, res: Response) => {
  if (!canManageCampaign(req)) fail('Chỉ quản lý đợt gửi thông báo', 403);
  const b = req.body ?? {},
    title = text(b.title, 'Tiêu đề', 250),
    content = text(b.content, 'Nội dung', 4000);
  if (!['campaign', 'class', 'group'].includes(b.scope)) fail('Phạm vi không hợp lệ');
  const target =
    b.scope === 'group'
      ? uuid(b.target, 'Nhóm')
      : b.scope === 'class'
        ? text(b.target, 'Mã lớp', 50)
        : null;
  const count = await withCampaign(req, async (db, c) => {
    const sent = await db.query(
      `INSERT INTO notifications(recipient_id,type,title,content,reference_id)
 SELECT DISTINCT u.id,'ANNOUNCEMENT',$2::text,$3::text,$1::uuid FROM users u JOIN student_profiles st ON st.user_id=u.id
 WHERE u.is_active AND (EXISTS(SELECT FROM campaign_enrollments e WHERE e.campaign_id=$1 AND e.student_id=u.id)
 OR EXISTS(SELECT FROM campaign_eligible_students e WHERE e.campaign_id=$1 AND e.student_id=u.id AND e.status='ELIGIBLE')
 OR EXISTS(SELECT FROM group_members m WHERE m.campaign_id=$1 AND m.student_id=u.id AND m.confirmation_status='CONFIRMED'))
 AND NOT EXISTS(SELECT FROM campaign_eligible_students e WHERE e.campaign_id=$1 AND e.student_id=u.id AND e.status='DROPPED_OUT')
 AND ($4='campaign' OR ($4='class' AND st.class_name=$5) OR ($4='group' AND EXISTS(
 SELECT FROM group_members m WHERE m.campaign_id=$1 AND m.group_id::text=$5 AND m.student_id=u.id AND m.confirmation_status='CONFIRMED')))`,
      [c.id, title, content, b.scope, target],
    );
    if (!sent.rowCount) fail('Phạm vi đã chọn chưa có người nhận', 404);
    await audit(db, req, 'BROADCAST_NOTICE', 'campaigns', c.id, null, {
      title,
      scope: b.scope,
      target,
      count: sent.rowCount,
    });
    return sent.rowCount;
  });
  res.json({ message: 'Đã gửi cho ' + count + ' sinh viên', count });
};
export async function defenseReminders() {
  await pool.query(`INSERT INTO notifications(recipient_id,title,content,type,reference_id)
 SELECT DISTINCT r.uid,'Nhắc lịch bảo vệ',t.title_vi||' · '||c.room||' · '||to_char(s.start_time AT TIME ZONE 'Asia/Ho_Chi_Minh','DD/MM/YYYY HH24:MI'),
 'DEFENSE_REMINDER',s.id FROM defense_schedules s JOIN defense_councils c ON c.id=s.council_id JOIN thesis_assignments a ON a.id=s.assignment_id
 JOIN topics t ON t.id=a.topic_id CROSS JOIN LATERAL (SELECT student_id uid FROM group_members WHERE group_id=a.group_id AND confirmation_status='CONFIRMED'
 UNION SELECT lecturer_id FROM council_members WHERE council_id=c.id UNION SELECT a.supervisor_id) r
 WHERE s.start_time>now() AND s.start_time<=now()+interval '24 hours' AND a.status='ALLOWED_TO_DEFEND' ON CONFLICT DO NOTHING`);
}
export async function internshipReminders() {
  await pool.query(`INSERT INTO notifications(recipient_id,title,content,type,reference_id)
 SELECT p.student_id,'Sắp đến hạn nộp báo cáo thực tập',c.name||' · '||m.title,'INTERNSHIP_DUE',m.id
 FROM internship_placements p JOIN campaigns c ON c.id=p.campaign_id JOIN campaign_milestones m ON m.campaign_id=c.id
 LEFT JOIN timeline_overrides o ON o.milestone_id=m.id AND o.target_user_id=p.student_id
 WHERE p.status IN ('APPROVED','IN_PROGRESS') AND c.status IN ('OPEN','IN_PROGRESS','DEFENSE')
 AND m.phase IN ('FINAL_SUBMISSION','MIDTERM_REPORT_1','MIDTERM_REPORT_2','OUTLINE_SUBMISSION')
 AND NOT coalesce(m.is_locked_override,false) AND now()>=m.start_at AND greatest(m.end_at,o.extended_until)>now()
 AND greatest(m.end_at,o.extended_until)<=now()+interval '24 hours'
 AND NOT EXISTS(SELECT FROM internship_reports r WHERE r.placement_id=p.id AND r.milestone_id=m.id)
 AND NOT EXISTS(SELECT FROM campaign_results cr WHERE cr.campaign_id=c.id AND cr.published_at IS NOT NULL)
 ON CONFLICT DO NOTHING`);
}
export async function deliverEmails(
  transport?: Pick<ReturnType<typeof nodemailer.createTransport>, 'sendMail'>,
) {
  if (!transport && (!process.env.SMTP_HOST || !process.env.SMTP_FROM)) return 0;
  const mail =
    transport ??
    nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      connectionTimeout: 5000,
      socketTimeout: 10000,
      ...(process.env.SMTP_USER
        ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }
        : {}),
    });
  let delivered = 0;
  for (let i = 0; i < 25; i++) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const {
        rows: [n],
      } =
        await db.query(`SELECT n.id,n.title,n.content,u.email FROM notifications n JOIN users u ON u.id=n.recipient_id AND u.is_active
 WHERE NOT n.is_email_sent AND n.email_next_attempt<=now() ORDER BY n.email_next_attempt,n.id LIMIT 1 FOR UPDATE OF n SKIP LOCKED`);
      if (!n) {
        await db.query('COMMIT');
        break;
      }
      try {
        await mail.sendMail({
          from: process.env.SMTP_FROM,
          to: n.email,
          subject: n.title,
          text: n.content,
          messageId: '<' + n.id + '@qlth.local>',
        });
        await db.query('UPDATE notifications SET is_email_sent=true WHERE id=$1', [n.id]);
        delivered++;
      } catch {
        await db.query(
          "UPDATE notifications SET email_next_attempt=now()+interval '30 minutes' WHERE id=$1",
          [n.id],
        );
      }
      await db.query('COMMIT');
    } catch (e) {
      await db.query('ROLLBACK');
      throw e;
    } finally {
      db.release();
    }
  }
  return delivered;
}
