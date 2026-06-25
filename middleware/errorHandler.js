/**
 * Global error handler — เป็น 4-arg function ที่ Express จะเรียกเมื่อ
 * middleware/route ก่อนหน้าโยน error หรือ next(err)
 */
function errorHandler(err, req, res, next) {
    console.error('Error:', err);
    res.status(500).json({ message: 'Internal server error' });
}

module.exports = { errorHandler };
