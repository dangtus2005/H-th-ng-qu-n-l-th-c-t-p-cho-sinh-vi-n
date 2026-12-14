import express from 'express';
import cors from 'cors';
import path from 'node:path';
import routes from './routes';
import { expireTeams } from './services/team-lifecycle';
import { expireOffers } from './services/matching/expiry';
import { errorHandler } from './utils/error-handler';
import { defenseReminders, internshipReminders, deliverEmails } from './services/campaign-notices';
import * as thesisReports from './controllers/thesis-reports.controller';

export const app = express();

app.disable('x-powered-by');
app.use(cors({ origin: 'http://localhost:5173' }));
app.use(express.json({ limit: '32kb' }));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  );
  if (_req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});
app.use(routes);
app.use(express.static(path.resolve(__dirname, '../../frontend')));
app.use(errorHandler);

if (require.main === module) {
  const remind = () => thesisReports.remindReportDeadlines().catch(err => console.error('Lỗi nhắc hạn báo cáo',err.message));
  const expire = () => Promise.all([expireOffers(), expireTeams()]).catch(error =>
    console.error('Lỗi chốt kết quả ghép quá hạn', error.message),
  );
  void expire();
  setInterval(expire, 60_000).unref();

  let delivering = false;
  const send = async () => {
    if (delivering) return;
    delivering = true;
    try { await defenseReminders(); await internshipReminders(); await deliverEmails(); }
    catch { console.error('Không thể xử lý hàng đợi thông báo'); }
    finally { delivering = false; }
  };
  void send();
  setInterval(send, 60000).unref();
  remind();
  setInterval(remind, 15 * 60 * 1000).unref();
  const port = process.env.PORT || 8000;
  app.listen(port, () => console.log(`Ứng dụng đang chạy tại http://localhost:${port}`));
}
