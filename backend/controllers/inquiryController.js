const Inquiry  = require('../models/Inquiry');
const Agent    = require('../models/Agent');
const { sendWhatsAppNotification } = require('../services/whatsapp');
const { sendInquiryConfirmation, sendAdminNotification } = require('../services/emailService');

// ── Validation helpers ─────────────────────────────────────
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?\d{7,15}$/;

function validateInquiryInput({ fullName, email, phone, studioId, studioTitle }) {
  const errors = [];
  if (!fullName || fullName.trim().length < 2)      errors.push('Full name is required (min 2 chars).');
  if (!email    || !EMAIL_RE.test(email.trim()))    errors.push('Valid email address is required.');
  if (!phone)                                        errors.push('Phone number is required.');
  else {
    const cleaned = phone.replace(/[\s\-().]/g, '');
    if (!PHONE_RE.test(cleaned))                     errors.push('Invalid phone number format.');
  }
  if (!studioId)    errors.push('Studio ID is required.');
  if (!studioTitle) errors.push('Studio title is required.');
  return errors;
}

function buildFullPhone(countryCode, phone) {
  if (!phone) return '';
  const raw = String(phone).replace(/^0/, '').replace(/[\s\-]/g, '');
  if (countryCode) return `${countryCode}${raw}`;
  if (raw.startsWith('+')) return raw;
  return `+${raw}`;
}

function extractCity(location) {
  if (!location) return '';
  const parts = location.split(',');
  return (parts[parts.length - 1] || '').trim();
}

// ── Auto-assign to least-loaded available agent ────────────
async function autoAssignAgent(city) {
  try {
    // find agents that handle this city (or all cities if none specified)
    const filter = { isAvailable: true };
    if (city) filter.$or = [{ cities: city }, { cities: { $size: 0 } }];

    const agents = await Agent.find(filter).lean();
    if (!agents.length) return null;

    // pick agent with fewest open inquiries
    const counts = await Promise.all(
      agents.map(a => Inquiry.countDocuments({
        assignedTo: a._id,
        status: { $in: ['new', 'contacted', 'qualified'] }
      }))
    );

    let minIdx = 0;
    counts.forEach((c, i) => { if (c < counts[minIdx]) minIdx = i; });

    // Don't assign if already at max load
    if (counts[minIdx] >= agents[minIdx].maxLoad) return null;
    return agents[minIdx]._id;
  } catch (e) {
    console.error('Auto-assign error:', e.message);
    return null;
  }
}

// ── POST /api/inquiries ────────────────────────────────────
async function createInquiry(req, res) {
  try {
    const {
      fullName, email, phone, countryCode, message,
      preferredContact,
      studioId, studioTitle, studioLocation, studioType, studioRent, studioUrl,
      source
    } = req.body;

    // Validate
    const errors = validateInquiryInput({ fullName, email, phone, studioId, studioTitle });
    if (errors.length) {
      return res.status(400).json({ success: false, message: errors[0], errors });
    }

    const fullPhone = buildFullPhone(countryCode, phone);
    const city      = extractCity(studioLocation);
    const neighbourhood = (studioLocation || '').split(',')[0].trim();

    // Duplicate check: same email + studioId within last 24h
    const recent = await Inquiry.findOne({
      email: email.trim().toLowerCase(),
      studioId,
      createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
    });
    if (recent) {
      return res.status(429).json({
        success: false,
        message: 'You already submitted an enquiry for this listing today. Our team will be in touch soon!'
      });
    }

    // Auto-assign
    const assignedTo = await autoAssignAgent(city);

    // Create inquiry
    const inquiry = new Inquiry({
      fullName:   fullName.trim(),
      email:      email.trim().toLowerCase(),
      phone:      fullPhone,
      message:    (message || '').trim().substring(0, 1000),
      preferredContact: Array.isArray(preferredContact) ? preferredContact : (preferredContact ? [preferredContact] : []),
      studioId,
      studioTitle,
      studioLocation: studioLocation || '',
      studioType:     studioType     || '',
      studioRent:     studioRent     || '',
      studioUrl:      studioUrl      || '',
      city,
      assignedTo,
      source:    source || 'enquiry-modal',
      userAgent: (req.headers['user-agent'] || '').substring(0, 300),
      ip:        req.ip || req.connection?.remoteAddress || ''
    });

    inquiry.addTimelineEvent('Inquiry created', 'System', { source: inquiry.source });
    if (assignedTo) inquiry.addTimelineEvent(`Auto-assigned to agent`, 'System', { agentId: assignedTo });

    await inquiry.save();

    // ── WhatsApp ────────────────────────────────────────────
    let waUrl = null;
    try {
      const waResult = await sendWhatsAppNotification({
        phone:        fullPhone,
        fullName:     inquiry.fullName,
        studioTitle,
        studioUrl:    studioUrl || '',
        neighbourhood
      });

      if (waResult.sent) {
        inquiry.waMessageSent = true;
        inquiry.addTimelineEvent('WhatsApp message sent via Cloud API', 'System');
      } else if (waResult.method === 'fallback') {
        inquiry.waFallbackUrl = waResult.waUrl;
        waUrl = waResult.waUrl;
        inquiry.addTimelineEvent('WhatsApp fallback URL generated', 'System');
      }
    } catch (e) {
      console.error('WhatsApp error:', e.message);
    }

    // ── Email to client ─────────────────────────────────────
    try {
      await sendInquiryConfirmation({
        fullName:      inquiry.fullName,
        email:         inquiry.email,
        studioTitle,
        studioLocation,
        studioType,
        studioRent,
        studioUrl
      });
      inquiry.emailSent = true;
      inquiry.addTimelineEvent('Confirmation email sent to client', 'System');
    } catch (e) {
      console.error('Client email error:', e.message);
    }

    // ── Email to admin ──────────────────────────────────────
    try {
      await sendAdminNotification({
        fullName:        inquiry.fullName,
        email:           inquiry.email,
        phone:           inquiry.phone,
        message:         inquiry.message,
        preferredContact: (inquiry.preferredContact || []).join(', '),
        studioTitle,
        studioUrl,
        inquiryId:       inquiry._id.toString()
      });
      inquiry.adminNotified = true;
    } catch (e) {
      console.error('Admin email error:', e.message);
    }

    await inquiry.save();

    return res.status(201).json({
      success: true,
      message: 'Enquiry received! We\'ll be in touch soon.',
      data: {
        inquiryId: inquiry._id,
        emailSent: inquiry.emailSent,
        waMessageSent: inquiry.waMessageSent,
        waUrl   // populated if Cloud API not available
      }
    });

  } catch (err) {
    console.error('createInquiry error:', err);
    res.status(500).json({ success: false, message: 'Failed to submit enquiry. Please try again.' });
  }
}

module.exports = { createInquiry };

