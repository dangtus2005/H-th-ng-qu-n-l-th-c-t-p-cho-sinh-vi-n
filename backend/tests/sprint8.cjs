// Integration and browser acceptance on an isolated copy of the local database.
// Never changes demo passwords/data. Requires PostgreSQL tools and optional PLAYWRIGHT_MODULE.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawnSync}=require('node:child_process');
process.chdir(path.join(__dirname,'..'));
require('dotenv').config({quiet:true});
const {Client}=require('pg');
const source=new URL(process.env.DATABASE_URL);
if(!['localhost','127.0.0.1','[::1]'].includes(source.hostname))throw Error('Chỉ kiểm thử trên CSDL cục bộ');
const admin=new Client({connectionString:source.href});
const name='qlth_s8_test_'+require('node:crypto').randomBytes(8).toString('hex');
let created=false,pool,server,browser,checks=0;
const log=[];
function pass(label){log.push(label);console.log('PASS '+label);checks++;}
async function run(){
  await admin.connect();
  const pgBin=process.env.PG_BIN||'C:/Program Files/PostgreSQL/18/bin';
  const env={...process.env,PGHOST:source.hostname,PGPORT:source.port||'5432',PGUSER:decodeURIComponent(source.username),PGPASSWORD:decodeURIComponent(source.password),PGDATABASE:decodeURIComponent(source.pathname.slice(1))};
  const dump=spawnSync(path.join(pgBin,'pg_dump.exe'),['--no-owner','--no-privileges'],{env,windowsHide:true,maxBuffer:64*1024*1024});
  if(dump.status!==0)throw Error('Không sao chép được CSDL cục bộ');
  await admin.query('CREATE DATABASE '+name);created=true;
  const restored=spawnSync(path.join(pgBin,'psql.exe'),['-X','-q','-v','ON_ERROR_STOP=1','-f','-'],{env:{...env,PGDATABASE:name},input:dump.stdout,windowsHide:true,maxBuffer:64*1024*1024});
  if(restored.status!==0)throw Error('Khôi phục bản kiểm thử thất bại');
  const target=new URL(source);target.pathname='/'+name;process.env.DATABASE_URL=target.href;
  pool=require('../dist/config/db').pool;
  for(const migration of ['011_thesis_tasks.sql','012_thesis_followup.sql','013_internship_weekly_difficulties.sql','014_defense_and_requests.sql'])await pool.query(fs.readFileSync('migrations/'+migration,'utf8'));
  const q=async(sql,args)=>(await pool.query(sql,args)).rows;
  const [a]=await q('SELECT a.*,g.leader_id,c.faculty_id FROM thesis_assignments a JOIN student_groups g ON g.id=a.group_id JOIN campaigns c ON c.id=a.campaign_id WHERE g.leader_id IS NOT NULL LIMIT 1');
  assert(a,'Cần một nhóm đã có phân công trong dữ liệu mẫu');
  server=require('../dist/server').app.listen(0,'127.0.0.1');await new Promise(ok=>server.once('listening',ok));
  const origin='http://127.0.0.1:'+server.address().port,base=origin+'/api/v1';
  async function call(route,token,status=200,body){const r=await fetch(base+route,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});const isJson=r.headers.get('content-type')?.includes('application/json');const data=isJson?await r.json():Buffer.from(await r.arrayBuffer());assert.equal(r.status,status,route+': '+(isJson?JSON.stringify(data):'binary'));return{r,data};}
  async function login(id,role){const password=require('node:crypto').randomUUID();const [u]=await q('UPDATE users SET password_hash=$2,is_active=true WHERE id=$1 RETURNING email',[id,await require('bcryptjs').hash(password,4)]);let{data}=await call('/auth/login',null,200,{email:u.email,password});if(data.active_role.role_code!==role){const r=data.available_roles.find(r=>r.role_code===role);assert(r);data=(await call('/auth/switch-role',data.access_token,200,{user_role_id:r.user_role_id})).data;}return data.access_token;}
  const [manager]=await q("SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE r.code='SYSTEM_ADMIN' LIMIT 1");
  const adminToken=await login(manager.user_id,'SYSTEM_ADMIN'),sv=await login(a.leader_id,'STUDENT'),gv=await login(a.supervisor_id,'LECTURER');
  const route='/campaigns/'+a.campaign_id+'/dashboard';
  await call(route,null,401);await call(route,'forged',401);await call(route+'/export',null,401);pass('Từ chối chưa đăng nhập / token giả cho dashboard và xuất file');
  const all=(await call(route,adminToken)).data;
  const [expected]=await q('SELECT count(DISTINCT g.id)::int AS groups,count(DISTINCT a.id)::int AS matched FROM student_groups g LEFT JOIN thesis_assignments a ON a.group_id=g.id WHERE g.campaign_id=$1 AND EXISTS(SELECT FROM group_members gm WHERE gm.group_id=g.id AND gm.confirmation_status=\'CONFIRMED\')',[a.campaign_id]);
  assert.equal(all.groups,expected.groups);assert.equal(all.matched,expected.matched);assert.equal(all.unmatched,all.groups-all.matched);pass('Đối chiếu số nhóm và phân công dashboard với SQL');
  const own=(await call(route,sv)).data;assert.equal(own.groups,1);assert.equal(own.students,1);assert.equal(own.matched,1);pass('Sinh viên chỉ thấy nhóm của mình và không đếm sinh viên khác');
  const lecturer=(await call(route,gv)).data;const [n]=await q('SELECT count(*)::int AS n FROM thesis_assignments WHERE campaign_id=$1 AND supervisor_id=$2',[a.campaign_id,a.supervisor_id]);assert.equal(lecturer.matched,n.n);pass('Giảng viên chỉ thống kê nhóm được phân công');
  const [faculty]=await q("SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE r.code='FACULTY_MANAGER' AND ur.faculty_id=$1 AND ur.department_id IS NULL AND ur.major_id IS NULL LIMIT 1",[a.faculty_id]);
  assert(faculty,'Cần tài khoản Khoa trong dữ liệu mẫu');const khoa=await login(faculty.user_id,'FACULTY_MANAGER');assert.equal((await call(route,khoa)).data.matched,all.matched);pass('Khoa xem được số liệu đúng phạm vi');
  const [foreign]=await q('SELECT id FROM campaigns WHERE faculty_id<>$1 LIMIT 1',[a.faculty_id]);assert(foreign);await call('/campaigns/'+foreign.id+'/dashboard',sv,403);await call('/campaigns/'+foreign.id+'/dashboard/export',sv,403);pass('Chặn xem và xuất báo cáo ngoài khoa');
  await call(route+'?major_id=invalid',adminToken,400);await call('/campaigns/not-a-uuid/dashboard',adminToken,400);pass('Kiểm tra mã đợt và bộ lọc không hợp lệ');
  const impossible=require('node:crypto').randomUUID();const empty=(await call(route+'?lecturer_id='+impossible,adminToken)).data;assert.equal(empty.matched,0);assert.equal(empty.groups,0);pass('Bộ lọc rỗng không làm lộ hoặc cộng nhầm số liệu');
  const filtered=(await call(route+'?lecturer_id='+a.supervisor_id,adminToken)).data;assert.equal(filtered.matched,n.n);pass('Lọc giảng viên khớp SQL');
  const excel=(await call(route+'/export',adminToken));assert(excel.r.headers.get('content-type').includes('spreadsheetml'));
  const book=new(require('exceljs').Workbook)();await book.xlsx.load(excel.data);assert.equal(book.worksheets.length,3);assert.equal(book.getWorksheet('Tổng hợp').getCell('B7').value,all.matched);assert.equal(book.getWorksheet('Tiến độ').rowCount,all.reports.length+1);pass('Excel mở được, đủ 3 sheet và số liệu khớp dashboard');
  const filteredBook=new(require('exceljs').Workbook)();await filteredBook.xlsx.load((await call(route+'/export?lecturer_id='+impossible,adminToken)).data);assert.equal(filteredBook.getWorksheet('Tổng hợp').getCell('B7').value,0);pass('Excel giữ nguyên bộ lọc');
  const [m]=await q("INSERT INTO campaign_milestones(campaign_id,phase,title,start_at,end_at,sequence_order) VALUES($1,'FINAL_SUBMISSION','Sprint 8 acceptance',now()-interval '1 day',now()+interval '1 day',99) ON CONFLICT(campaign_id,phase) DO UPDATE SET title=excluded.title RETURNING id",[a.campaign_id]);
  if(m){
    const [last]=await q('SELECT coalesce(max(version_number),0)::int AS v FROM submissions WHERE assignment_id=$1 AND milestone_id=$2',[a.id,m.id]);
    await q('INSERT INTO submissions(assignment_id,milestone_id,submitted_by,version_number,is_late,late_minutes) VALUES($1,$2,$3,$4,false,0),($1,$2,$3,$5,true,30)',[a.id,m.id,a.leader_id,last.v+1,last.v+2]);
    const d=(await call(route,sv)).data;const report=d.reports.find(r=>r.phase==='FINAL_SUBMISSION');const [count]=await q('SELECT count(DISTINCT assignment_id)::int AS n FROM submissions WHERE assignment_id=$1 AND milestone_id=$2',[a.id,m.id]);assert.equal(report.thesis_submitted,count.n);assert.equal(report.thesis_late,count.n);pass('Đếm theo bài nộp mới nhất, không cộng các phiên bản');
  }
  await q('INSERT INTO final_grades(campaign_id,student_id,assignment_id,final_numeric_score,is_published) VALUES($1,$2,$3,8,false) ON CONFLICT(campaign_id,student_id) DO UPDATE SET final_numeric_score=8,is_published=false',[a.campaign_id,a.leader_id,a.id]);
  assert.equal((await call(route,sv)).data.grades.length,0);
  await q('UPDATE final_grades SET is_published=true WHERE campaign_id=$1 AND student_id=$2',[a.campaign_id,a.leader_id]);
  assert.deepEqual((await call(route,sv)).data.grades,[{label:'Đạt',count:1}]);pass('Không lộ điểm trước công bố, hiển thị điểm của mình sau công bố');
  const resultRoute='/campaigns/'+a.campaign_id+'/results/export?format=xlsx';
  await call(resultRoute,sv,403);
  const gradesBook=new(require('exceljs').Workbook)();await gradesBook.xlsx.load((await call(resultRoute,adminToken)).data);assert(gradesBook.getWorksheet('Báo cáo'));pass('Xuất bảng điểm Excel, chặn sinh viên xuất bảng điểm toàn đợt');
  const durations=[];for(let i=0;i<20;i++){const start=performance.now();await call(route,adminToken);durations.push(performance.now()-start);}durations.sort((a,b)=>a-b);const p95=durations[18];assert(p95<2000);pass('Hiệu năng cục bộ 20 lượt: p95='+p95.toFixed(1)+'ms (ngưỡng 2000ms, dữ liệu demo)');
  assert.equal(excel.r.headers.get('cache-control'),'no-store');assert.equal(excel.r.headers.get('x-content-type-options'),'nosniff');pass('Header chống lưu cache dữ liệu và chống MIME sniffing');
  if(process.env.PLAYWRIGHT_MODULE){
    const {chromium}=require(process.env.PLAYWRIGHT_MODULE);browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
    const context=await browser.newContext();await context.addCookies([{name:'qlth_session',value:adminToken,domain:new URL(origin).hostname,path:'/api/v1',httpOnly:true}]);
    const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+'/#dashboard');await page.locator('[data-dashboard-content] .data-table').waitFor();
    await page.locator('[data-dashboard-campaign]').selectOption(a.campaign_id);await page.waitForFunction(name=>document.querySelector('[data-dashboard-content] h2')?.textContent===name,all.campaign.name);
    const download=page.waitForEvent('download');await page.locator('[data-dashboard-export]').click();assert.equal((await download).suggestedFilename(),'bao-cao-tong-hop.xlsx');pass('Trình duyệt tải Excel từ dashboard');
    await page.emulateMedia({media:'print'});assert.equal(await page.locator('.sidebar').isVisible(),false);assert.equal(await page.locator('.dashboard-controls').isVisible(),false);await page.emulateMedia({media:'screen'});pass('Bản in PDF ẩn menu và bộ lọc');
    const artifact=process.env.SPRINT8_ARTIFACT_DIR;if(artifact){fs.mkdirSync(artifact,{recursive:true});await page.screenshot({path:path.join(artifact,'dashboard-desktop.png'),fullPage:true});await page.pdf({path:path.join(artifact,'bao-cao-dashboard.pdf'),format:'A4',printBackground:true});}
    await page.setViewportSize({width:390,height:844});await page.waitForTimeout(250);assert(await page.locator('[data-dashboard-export]').isVisible());
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    if(artifact)await page.screenshot({path:path.join(artifact,'dashboard-mobile.png'),fullPage:true});
    assert.deepEqual(errors,[]);pass('Giao diện điện thoại 390px không tràn trang; bảng cuộn ngang và không lỗi JavaScript');
    await q('UPDATE campaigns SET name=$2 WHERE id=$1',[a.campaign_id,'<img src=x onerror="window.dashboardXss=true">']);
    await page.locator('[data-dashboard-refresh]').click();await page.waitForFunction(()=>document.querySelector('[data-dashboard-content] h2')?.textContent.includes('<img'));
    assert.equal(await page.evaluate(()=>window.dashboardXss),undefined);assert.equal(await page.locator('[data-dashboard-content] h2 img').count(),0);pass('Escape HTML tên đợt, chặn XSS trong dashboard');
    await context.close();
  }else console.warn('SKIP trình duyệt: thiếu PLAYWRIGHT_MODULE');
  console.log('TOTAL '+checks+' checks');
  if(process.env.SPRINT8_ARTIFACT_DIR)fs.writeFileSync(path.join(process.env.SPRINT8_ARTIFACT_DIR,'results.json'),JSON.stringify({date:new Date().toISOString(),checks:log},null,2));
}
run().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();if(server)await new Promise(ok=>server.close(ok));if(pool)await pool.end();if(created)await admin.query('DROP DATABASE '+name);await admin.end();});
