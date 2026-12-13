import type { ErrorRequestHandler } from 'express';
import multer from 'multer';

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof multer.MulterError) {
    res.status(400).json({
      message:
        error.code === 'LIMIT_FILE_SIZE'
          ? 'File vượt giới hạn: Excel 5 MB, biểu mẫu 10 MB'
          : 'Dữ liệu tải lên không hợp lệ',
    });
    return;
  }
  const status = [400, 403, 404, 409, 413].includes(error.status)
    ? error.status
    : error.type === 'entity.parse.failed'
      ? 400
      : error.code === '23505'
        ? 409
        : ['23503', '23514', '22001', '22P02', '22007', '22008'].includes(error.code)
          ? 400
          : error.code === 'ENOENT'
            ? 404
            : 500;
  if (status === 500) {
    console.error('Request error:', error);
  }
  res.status(status).json({
    message:
      status === 413
        ? 'Dữ liệu yêu cầu quá lớn'
        : status === 409
          ? error.status === 409
            ? error.message
            : 'Mã hoặc dữ liệu đã tồn tại'
          : status === 404
            ? error.status === 404
              ? error.message
              : 'Không tìm thấy file'
            : status === 403
              ? error.message
              : status === 400
                ? error.status === 400 && error.type !== 'entity.parse.failed'
                  ? error.message
                  : 'Dữ liệu không hợp lệ hoặc bản ghi liên quan không tồn tại'
                : 'Không thể xử lý yêu cầu lúc này',
  });
};
