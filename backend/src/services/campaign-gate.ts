import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { pool } from '../config/db';
import { campaignAccess } from '../utils/campaign-access';
import { eligibilityReason } from '../utils/eligibility';
import { resultState } from '../utils/result-lock';
import { fail } from '../utils/validation';

export const phases = [
  'CAMPAIGN_ENROLLMENT',
  'TOPIC_SUBMISSION',
  'TOPIC_APPROVAL',
  'DIRECTION_SELECTION',
  'WISH_REGISTRATION',
  'MATCHING',
  'OUTLINE_SUBMISSION',
  'MIDTERM_REPORT_1',
  'MIDTERM_REPORT_2',
  'FINAL_SUBMISSION',
  'GRADING_REVIEW',
  'DEFENSE_COUNCIL',
  'POST_DEFENSE_ARCHIVE',
  'CAMPAIGN_CLOSURE',
];

export async function targetStudent(
  client: Pick<PoolClient, 'query'>,
  campaign: any,
  studentId: string,
) {
  const student = (
    await client.query(
      `SELECT p.*,d.faculty_id,m.training_system FROM student_profiles p JOIN majors m ON m.id=p.major_id JOIN departments d ON d.id=m.department_id JOIN users u ON u.id=p.user_id WHERE p.user_id=$1 AND u.is_active=true AND EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND r.code='STUDENT')`,
      [studentId],
    )
  ).rows[0];
  if (
    !student ||
    student.faculty_id !== campaign.faculty_id ||
    (campaign.major_id && student.major_id !== campaign.major_id) ||
    (campaign.training_system && student.training_system !== campaign.training_system)
  ) {
    fail('Sinh viên không thuộc khoa/ngành/hệ đào tạo của đợt', 403);
  }
  return student;
}

export async function gateState(
  req: Request,
  id: unknown,
  phase: string,
  client: Pick<PoolClient, 'query'> = pool,
) {
  if (!phases.includes(phase)) {
    fail('Giai đoạn không hợp lệ');
  }
  const campaign = await campaignAccess(req, id, false, client);
  const now = new Date();
  const locked = (reason: string) => ({
    allowed: false,
    reason,
    server_time: now.toISOString(),
    effective_end: null as string | null,
    registered: false,
  });
  if ((await resultState(client, campaign.id))?.published_at) return locked('Đợt đã công bố điểm');
  if (phase === 'MATCHING') {
    if (
      !['LECTURER', 'SYSTEM_ADMIN', 'TRAINING_DEPT', 'FACULTY_MANAGER'].includes(
        req.user!.active_role,
      )
    ) {
      return locked('Bạn không có quyền xử lý ở mốc ghép cặp');
    }
    if (campaign.type === 'INTERNSHIP' || !['OPEN', 'IN_PROGRESS'].includes(campaign.status)) {
      return locked('Đợt không cho phép ghép đề tài');
    }
    const matching = (
      await client.query(
        "SELECT * FROM campaign_milestones WHERE campaign_id=$1 AND phase='MATCHING'",
        [campaign.id],
      )
    ).rows[0];
    if (!matching) return locked('Chưa cấu hình mốc ghép cặp');
    if (matching.is_locked_override) return locked('Giai đoạn ghép cặp đang khóa');
    if (now < new Date(matching.start_at)) return locked('Chưa đến giờ ghép cặp');
    if (now >= new Date(matching.end_at)) return locked('Đã hết giờ ghép cặp');
    const wish = (
      await client.query(
        `SELECT GREATEST(m.end_at, max(o.extended_until)) AS effective_end
       FROM campaign_milestones m LEFT JOIN timeline_overrides o ON o.milestone_id=m.id
       WHERE m.campaign_id=$1 AND m.phase='WISH_REGISTRATION' GROUP BY m.id`,
        [campaign.id],
      )
    ).rows[0];
    if (!wish || now < new Date(wish.effective_end)) {
      return locked('Chỉ ghép cặp sau khi hết hạn nguyện vọng và các gia hạn');
    }
    return {
      ...locked('Đang trong thời gian ghép cặp'),
      allowed: true,
      effective_end: new Date(matching.end_at).toISOString(),
    };
  }
  if (!['OPEN', 'IN_PROGRESS', 'DEFENSE'].includes(campaign.status)) {
    return locked('Đợt chưa mở hoặc đã đóng');
  }
  if (req.user!.active_role !== 'STUDENT') {
    return locked('Chuyển sang vai trò Sinh viên để đăng ký');
  }
  if (
    campaign.type === 'INTERNSHIP' &&
    ['DIRECTION_SELECTION', 'WISH_REGISTRATION'].includes(phase)
  ) {
    return locked('Đợt thực tập không có nguyện vọng đề tài');
  }
  if (
    phase === 'WISH_REGISTRATION' &&
    (
      await client.query(
        "SELECT 1 FROM matching_offers WHERE campaign_id=$1 AND status='PENDING' LIMIT 1",
        [campaign.id],
      )
    ).rowCount
  )
    return locked('Đợt đang chờ xác nhận kết quả ghép');
  try {
    await targetStudent(client, campaign, req.user!.sub);
  } catch {
    return locked('Hồ sơ không thuộc ngành/hệ đào tạo của đợt');
  }
  const eligibility = (
    await client.query(
      'SELECT status,verified_credits,verified_prerequisite FROM campaign_eligible_students WHERE campaign_id=$1 AND student_id=$2',
      [campaign.id, req.user!.sub],
    )
  ).rows[0];
  if (eligibility?.status !== 'ELIGIBLE') {
    return locked('Bạn chưa có trong danh sách đủ điều kiện');
  }
  const issue = eligibilityReason(campaign, eligibility);
  if (issue) return locked(issue);
  if (phase === 'TOPIC_SUBMISSION' && !campaign.allow_student_propose_topic) {
    return locked('Đợt không cho phép sinh viên tự đề xuất');
  }
  const milestone = (
    await client.query(
      `SELECT m.*,o.extended_until FROM campaign_milestones m
       LEFT JOIN timeline_overrides o ON o.milestone_id=m.id AND o.target_user_id=$2
       WHERE m.campaign_id=$1 AND (m.phase=$3 OR ($3='CAMPAIGN_ENROLLMENT' AND m.phase='WISH_REGISTRATION'))
       ORDER BY (m.phase=$3) DESC LIMIT 1`,
      [campaign.id, req.user!.sub, phase],
    )
  ).rows[0];
  if (!milestone) {
    return locked('Chưa cấu hình mốc thời gian');
  }
  if (milestone.is_locked_override === true) {
    return locked('Giai đoạn đã được Khoa khóa thủ công');
  }
  if (now < new Date(milestone.start_at)) {
    return locked('Chưa tới thời gian mở đăng ký');
  }
  const end = new Date(
    Math.max(
      new Date(milestone.end_at).getTime(),
      milestone.extended_until ? new Date(milestone.extended_until).getTime() : 0,
    ),
  );
  const registered = !!(
    await client.query(
      'SELECT 1 FROM campaign_enrollments WHERE campaign_id=$1 AND student_id=$2',
      [campaign.id, req.user!.sub],
    )
  ).rowCount;
  return {
    allowed: now < end,
    reason: now < end ? 'Đang trong thời gian cho phép' : 'Đã hết hạn',
    server_time: now.toISOString(),
    effective_end: end.toISOString(),
    registered,
  };
}
