import type { Request, Response } from 'express';
import { pool } from '../config/db';
import { campaignAccess, globalRole } from '../utils/campaign-access';
import { fail, uuid } from '../utils/validation';
import ExcelJS from 'exceljs';

// Every aggregate is derived from the same authorized population, including exports.
export async function data(req: Request) {
  const role = req.user!.active_role;
  if (!['SYSTEM_ADMIN','TRAINING_DEPT','FACULTY_MANAGER','DEPT_HEAD','LECTURER','STUDENT','ENTERPRISE_MENTOR'].includes(role)) fail('Không có quyền xem dashboard',403);
  const s = req.user!.scope;
  let c;
  if(role==='ENTERPRISE_MENTOR') {
    c=(await pool.query(`SELECT c.* FROM campaigns c LEFT JOIN majors m ON m.id=c.major_id
      WHERE c.id=$1 AND ($3::uuid IS NULL OR c.faculty_id=$3) AND ($4::uuid IS NULL OR c.id=$4)
      AND ($5::uuid IS NULL OR c.major_id IS NULL OR c.major_id=$5)
      AND ($6::uuid IS NULL OR m.department_id IS NULL OR m.department_id=$6)
      AND EXISTS(SELECT FROM internship_placements p WHERE p.campaign_id=c.id AND p.company_mentor_id=$2
        AND p.status IN ('APPROVED','IN_PROGRESS','COMPLETED'))`,
      [uuid(req.params.id,'Đợt'),req.user!.sub,s.faculty_id,s.campaign_id,s.major_id,s.department_id])).rows[0];
    if(!c)fail('Không có đợt thực tập được phân công',403);
  } else c=await campaignAccess(req,req.params.id);
  const management = globalRole(req) || ['FACULTY_MANAGER','DEPT_HEAD'].includes(role);
  const lecturer = req.query.lecturer_id ? uuid(req.query.lecturer_id,'Giảng viên') : null;
  const company = req.query.company_id ? uuid(req.query.company_id,'Doanh nghiệp') : null;
  const major = req.query.major_id ? uuid(req.query.major_id,'Ngành') : null;
  const {rows} = await pool.query(`WITH students AS (
    SELECT st.user_id FROM student_profiles st JOIN majors m ON m.id=st.major_id
    JOIN departments d ON d.id=m.department_id
    WHERE d.faculty_id=$2 AND ($3::uuid IS NULL OR d.id=$3) AND ($4::uuid IS NULL OR m.id=$4)
      AND ($8::uuid IS NULL OR m.id=$8) AND ($11::uuid IS NULL OR m.id=$11)
  ), groups AS (
    SELECT g.id,a.id AS assignment_id,a.supervisor_id FROM student_groups g
    LEFT JOIN thesis_assignments a ON a.group_id=g.id AND a.campaign_id=g.campaign_id
    WHERE g.campaign_id=$1 AND EXISTS(SELECT FROM group_members gm JOIN students st ON st.user_id=gm.student_id
      WHERE gm.group_id=g.id AND gm.confirmation_status='CONFIRMED')
      AND ($5 OR ($6='LECTURER' AND a.supervisor_id=$7) OR ($6='STUDENT' AND EXISTS(
        SELECT FROM group_members gm WHERE gm.group_id=g.id AND gm.student_id=$7 AND gm.confirmation_status='CONFIRMED')))
      AND ($9::uuid IS NULL OR a.supervisor_id=$9) AND $10::uuid IS NULL
  ), placements AS (
    SELECT p.* FROM internship_placements p JOIN students st ON st.user_id=p.student_id
    WHERE p.campaign_id=$1 AND ($5 OR ($6='STUDENT' AND p.student_id=$7)
      OR (p.status IN ('APPROVED','IN_PROGRESS','COMPLETED') AND (($6='LECTURER' AND p.supervisor_lecturer_id=$7)
        OR ($6='ENTERPRISE_MENTOR' AND p.company_mentor_id=$7))))
      AND ($9::uuid IS NULL OR p.supervisor_lecturer_id=$9) AND ($10::uuid IS NULL OR p.company_id=$10)
  ), people AS (
    SELECT gm.student_id FROM group_members gm JOIN groups g ON g.id=gm.group_id
    JOIN students st ON st.user_id=gm.student_id WHERE gm.confirmation_status='CONFIRMED'
    UNION SELECT student_id FROM placements
    UNION SELECT e.student_id FROM campaign_enrollments e JOIN students st ON st.user_id=e.student_id
      WHERE e.campaign_id=$1 AND $9::uuid IS NULL AND $10::uuid IS NULL AND ($5 OR ($6='STUDENT' AND e.student_id=$7))
  ), reports AS (
    SELECT DISTINCT ON (s.assignment_id,s.milestone_id) s.milestone_id,s.is_late
    FROM submissions s JOIN groups g ON g.assignment_id=s.assignment_id
    ORDER BY s.assignment_id,s.milestone_id,s.version_number DESC
  ), internship_reports_latest AS (
    SELECT DISTINCT ON (r.placement_id,r.milestone_id) r.milestone_id,r.late_minutes
    FROM internship_reports r JOIN placements p ON p.id=r.placement_id AND p.status IN ('APPROVED','IN_PROGRESS','COMPLETED')
    ORDER BY r.placement_id,r.milestone_id,r.version_number DESC
  ) SELECT
    (SELECT count(*)::int FROM groups) AS groups,
    (SELECT count(*)::int FROM groups WHERE assignment_id IS NOT NULL) AS matched,
    (SELECT count(*)::int FROM people WHERE $6<>'STUDENT' OR student_id=$7) AS students,
    (SELECT count(*)::int FROM placements WHERE status IN ('APPROVED','IN_PROGRESS','COMPLETED')) AS placements,
    (SELECT count(*)::int FROM placements WHERE status='PENDING_VERIFICATION') AS waiting_placements,
    (SELECT count(*)::int FROM topics t WHERE t.campaign_id=$1 AND $10::uuid IS NULL
      AND ($11::uuid IS NULL OR $8::uuid IS NULL OR $8=$11)
      AND ($9::uuid IS NULL OR t.supervisor_id=$9)
      AND ($5 OR ($6='LECTURER' AND t.supervisor_id=$7) OR ($6='STUDENT' AND t.status='APPROVED'))
      AND ($3::uuid IS NULL OR t.department_id=$3)
      AND ($4::uuid IS NULL AND $8::uuid IS NULL OR EXISTS(SELECT FROM majors m WHERE m.department_id=t.department_id
        AND ($4::uuid IS NULL OR m.id=$4) AND ($8::uuid IS NULL OR m.id=$8)))) AS topics,
    coalesce((SELECT json_agg(x) FROM (SELECT DISTINCT u.id,u.full_name AS name FROM users u WHERE u.id IN (
      SELECT supervisor_id FROM groups UNION SELECT supervisor_lecturer_id FROM placements) ORDER BY u.full_name,u.id) x),'[]') AS lecturers,
    coalesce((SELECT json_agg(x) FROM (SELECT DISTINCT co.id,co.name FROM companies co JOIN placements p ON p.company_id=co.id ORDER BY co.name,co.id) x),'[]') AS companies,
    coalesce((SELECT json_agg(x) FROM (
      SELECT m.title,m.phase,m.end_at,
        (SELECT count(*)::int FROM reports r WHERE r.milestone_id=m.id) AS thesis_submitted,
        (SELECT count(*)::int FROM reports r WHERE r.milestone_id=m.id AND r.is_late) AS thesis_late,
        (SELECT count(*)::int FROM internship_reports_latest r WHERE r.milestone_id=m.id) AS internship_submitted,
        (SELECT count(*)::int FROM internship_reports_latest r WHERE r.milestone_id=m.id AND r.late_minutes>0) AS internship_late
      FROM campaign_milestones m WHERE m.campaign_id=$1 AND m.phase::text IN ('OUTLINE_SUBMISSION','MIDTERM_REPORT_1','MIDTERM_REPORT_2','FINAL_SUBMISSION')
      ORDER BY m.sequence_order,m.id) x),'[]') AS reports,
    coalesce((SELECT json_agg(x) FROM (
      SELECT CASE WHEN f.final_numeric_score>=5 THEN 'Đạt' ELSE 'Chưa đạt' END AS label,count(*)::int AS count
      FROM final_grades f JOIN people p ON p.student_id=f.student_id WHERE f.campaign_id=$1
        AND f.final_numeric_score IS NOT NULL AND ($5 OR f.is_published) AND ($6<>'STUDENT' OR f.student_id=$7)
      GROUP BY 1 ORDER BY 1) x),'[]') AS grades`,
    [c.id,c.faculty_id,globalRole(req)?null:s.department_id,globalRole(req)?null:s.major_id,management,role,req.user!.sub,major,lecturer,company,c.major_id]);
  return {campaign:{id:c.id,name:c.name,type:c.type},role,generated_at:new Date().toISOString(),...rows[0],unmatched:rows[0].groups-rows[0].matched};
}

export const dashboard = async(req:Request,res:Response) => { res.json(await data(req)); };

export const exportWorkbook = async(req:Request,res:Response) => {
  const d=await data(req);
  const book=new ExcelJS.Workbook();
  const summary=book.addWorksheet('Tổng hợp');
  summary.addRows([['Đợt',d.campaign.name],['Thời điểm',d.generated_at],['Vai trò',d.role],
    ['Số đề tài',d.topics],['Số sinh viên trong phạm vi',d.students],['Số nhóm',d.groups],['Đã phân công',d.matched],['Chưa phân công',d.unmatched],
    ['Thực tập đã duyệt',d.placements],['Thực tập chờ duyệt',d.waiting_placements]]);
  const progress=book.addWorksheet('Tiến độ');
  progress.addRow(['Mốc','Đồ án đã nộp','Đồ án trễ','Thực tập đã nộp','Thực tập trễ']);
  d.reports.forEach((r:any)=>progress.addRow([r.title,r.thesis_submitted,r.thesis_late,r.internship_submitted,r.internship_late]));
  const grades=book.addWorksheet('Phân bố điểm');
  grades.addRow(['Kết quả (ngưỡng 5/10)','Số sinh viên có điểm']);
  d.grades.forEach((g:any)=>grades.addRow([g.label,g.count]));
  book.worksheets.forEach(sheet=>{
    sheet.views=[{state:'frozen',ySplit:1}];
    sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};
    sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF2457C5'}};
    sheet.columns.forEach(col=>{col.width=30;});
  });
  res.attachment('bao-cao-tong-hop.xlsx').type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(Buffer.from(await book.xlsx.writeBuffer()));
};
