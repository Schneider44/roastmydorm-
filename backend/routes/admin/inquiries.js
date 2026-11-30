const express  = require('express');
const router   = express.Router();
const Inquiry  = require('../../models/Inquiry');
const Agent    = require('../../models/Agent');

// All routes here are already protected by auth + isAdmin (applied in admin/index.js)

// ── GET /api/admin/inquiries ───────────────────────────────
// Query params: status, city, studioId, assignedTo, search, page, limit, from, to, sort
router.get('/', async (req, res) => {
  try {
    const {
      status, city, studioId, assignedTo,
      search, page = 1, limit = 25,
      from, to, sort = '-createdAt'
    } = req.query;

    const filter = {};
    if (status)     filter.status     = status;
    if (city)       filter.city       = { $regex: city, $options: 'i' };
    if (studioId)   filter.studioId   = studioId;
    if (assignedTo) filter.assignedTo = assignedTo === 'unassigned' ? null : assignedTo;

    if (from || to) {
      filter.createdAt = {};
      if (from) filter.createdAt.$gte = new Date(from);
      if (to)   filter.createdAt.$lte = new Date(to);
    }

    if (search) {
      const re = { $regex: search, $options: 'i' };
      filter.$or = [{ fullName: re }, { email: re }, { phone: re }, { studioTitle: re }];
    }

    const skip  = (parseInt(page) - 1) * parseInt(limit);
    const [inquiries, total] = await Promise.all([
      Inquiry.find(filter)
        .populate('assignedTo', 'name email avatar')
        .sort(sort)
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      Inquiry.countDocuments(filter)
    ]);

    res.json({
      success: true,
      data: {
        inquiries,
        pagination: {
          total,
          page: parseInt(page),
          limit: parseInt(limit),
          pages: Math.ceil(total / parseInt(limit))
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── GET /api/admin/inquiries/stats ─────────────────────────
router.get('/stats', async (req, res) => {
  try {
    const now         = new Date();
    const today       = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const thisWeek    = new Date(today.getTime() - 7  * 86400000);
    const thisMonth   = new Date(now.getFullYear(), now.getMonth(), 1);

    const [
      total, newCount, contacted, qualified,
      closedWon, closedLost, todayCount, weekCount, monthCount,
      byCity, byStudio, conversionData
    ] = await Promise.all([
      Inquiry.countDocuments(),
      Inquiry.countDocuments({ status: 'new' }),
      Inquiry.countDocuments({ status: 'contacted' }),
      Inquiry.countDocuments({ status: 'qualified' }),
      Inquiry.countDocuments({ status: 'closed_won' }),
      Inquiry.countDocuments({ status: 'closed_lost' }),
      Inquiry.countDocuments({ createdAt: { $gte: today } }),
      Inquiry.countDocuments({ createdAt: { $gte: thisWeek } }),
      Inquiry.countDocuments({ createdAt: { $gte: thisMonth } }),
      // top cities
      Inquiry.aggregate([
        { $group: { _id: '$city', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 5 }
      ]),
      // top listings
      Inquiry.aggregate([
        { $group: { _id: '$studioTitle', studioId: { $first: '$studioId' }, count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 8 }
      ]),
      // daily submissions last 14 days
      Inquiry.aggregate([
        { $match: { createdAt: { $gte: new Date(Date.now() - 14 * 86400000) } } },
        { $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          count: { $sum: 1 }
        }},
        { $sort: { _id: 1 } }
      ])
    ]);

    const conversionRate = total > 0 ? ((closedWon / total) * 100).toFixed(1) : 0;

    res.json({
      success: true,
      data: {
        overview: { total, newCount, contacted, qualified, closedWon, closedLost, conversionRate },
        volume:   { today: todayCount, week: weekCount, month: monthCount },
        byCity,
        byStudio,
        dailyTrend: conversionData
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── GET /api/admin/inquiries/:id ───────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const inquiry = await Inquiry.findById(req.params.id)
      .populate('assignedTo', 'name email phone avatar role');
    if (!inquiry) return res.status(404).json({ success: false, message: 'Inquiry not found' });
    res.json({ success: true, data: inquiry });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── PATCH /api/admin/inquiries/:id ─────────────────────────
// Update status, priority, assignedTo
router.patch('/:id', async (req, res) => {
  try {
    const { status, priority, assignedTo } = req.body;
    const inquiry = await Inquiry.findById(req.params.id);
    if (!inquiry) return res.status(404).json({ success: false, message: 'Inquiry not found' });

    const actor = req.user?.firstName || req.user?.email || 'Admin';

    if (status && status !== inquiry.status) {
      const old = inquiry.status;
      inquiry.status = status;
      inquiry.addTimelineEvent(`Status changed: ${old} → ${status}`, actor);
    }
    if (priority) inquiry.priority = priority;
    if (assignedTo !== undefined) {
      const old = inquiry.assignedTo;
      inquiry.assignedTo = assignedTo || null;
      if (assignedTo) {
        const agent = await Agent.findById(assignedTo).lean();
        inquiry.addTimelineEvent(`Assigned to ${agent?.name || assignedTo}`, actor);
      } else if (old) {
        inquiry.addTimelineEvent('Unassigned from agent', actor);
      }
    }

    await inquiry.save();
    const populated = await inquiry.populate('assignedTo', 'name email avatar');
    res.json({ success: true, data: populated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── POST /api/admin/inquiries/:id/notes ────────────────────
router.post('/:id/notes', async (req, res) => {
  try {
    const { text } = req.body;
    if (!text?.trim()) return res.status(400).json({ success: false, message: 'Note text required' });

    const inquiry = await Inquiry.findById(req.params.id);
    if (!inquiry) return res.status(404).json({ success: false, message: 'Inquiry not found' });

    const author = req.user?.firstName || req.user?.email || 'Admin';
    inquiry.notes.push({ text: text.trim().substring(0, 1000), author });
    inquiry.addTimelineEvent(`Note added by ${author}`, author);
    await inquiry.save();
    res.json({ success: true, data: inquiry.notes });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── DELETE /api/admin/inquiries/:id/notes/:noteId ──────────
router.delete('/:id/notes/:noteId', async (req, res) => {
  try {
    const inquiry = await Inquiry.findById(req.params.id);
    if (!inquiry) return res.status(404).json({ success: false, message: 'Inquiry not found' });
    inquiry.notes = inquiry.notes.filter(n => n._id.toString() !== req.params.noteId);
    await inquiry.save();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── POST /api/admin/inquiries/bulk ─────────────────────────
// Bulk status update
router.post('/bulk', async (req, res) => {
  try {
    const { ids, status } = req.body;
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ success: false, message: 'ids array required' });
    if (!status) return res.status(400).json({ success: false, message: 'status required' });

    await Inquiry.updateMany({ _id: { $in: ids } }, { $set: { status } });
    res.json({ success: true, updated: ids.length });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── DELETE /api/admin/inquiries/:id ────────────────────────
router.delete('/:id', async (req, res) => {
  try {
    await Inquiry.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── AGENTS sub-resource ────────────────────────────────────
router.get('/agents/list', async (req, res) => {
  try {
    const agents = await Agent.find().lean();
    // add open inquiry count
    const counts = await Promise.all(
      agents.map(a => Inquiry.countDocuments({
        assignedTo: a._id,
        status: { $in: ['new', 'contacted', 'qualified'] }
      }))
    );
    const result = agents.map((a, i) => ({ ...a, openInquiries: counts[i] }));
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/agents', async (req, res) => {
  try {
    const agent = new Agent(req.body);
    await agent.save();
    res.status(201).json({ success: true, data: agent });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.patch('/agents/:id', async (req, res) => {
  try {
    const agent = await Agent.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
    if (!agent) return res.status(404).json({ success: false, message: 'Agent not found' });
    res.json({ success: true, data: agent });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.delete('/agents/:id', async (req, res) => {
  try {
    await Agent.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
