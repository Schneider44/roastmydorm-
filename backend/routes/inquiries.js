const express    = require('express');
const rateLimit  = require('express-rate-limit');
const router     = express.Router();
const { createInquiry } = require('../controllers/inquiryController');

// Stricter rate limit for inquiry submission: 5 per 15 min per IP
const inquiryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { success: false, message: 'Too many enquiries submitted. Please wait 15 minutes.' },
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * POST /api/inquiries
 * Submit a new enquiry (public)
 */
router.post('/', inquiryLimiter, createInquiry);

module.exports = router;

