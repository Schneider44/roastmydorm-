const mongoose = require('mongoose');

const agentSchema = new mongoose.Schema({
  name:        { type: String, required: true, trim: true, maxlength: 100 },
  email:       { type: String, required: true, trim: true, lowercase: true, unique: true },
  phone:       { type: String, trim: true, maxlength: 30, default: '' },
  avatar:      { type: String, default: '' },
  role:        { type: String, enum: ['agent', 'senior_agent', 'manager'], default: 'agent' },
  isAvailable: { type: Boolean, default: true },
  cities:      [{ type: String }],  // cities this agent handles
  languages:   [{ type: String }],
  maxLoad:     { type: Number, default: 20 }, // max simultaneous inquiries
}, { timestamps: true });

// Virtual: how many open inquiries this agent currently has
agentSchema.virtual('activeInquiryCount', {
  ref:         'Inquiry',
  localField:  '_id',
  foreignField: 'assignedTo',
  count:       true,
  match:       { status: { $in: ['new', 'contacted', 'qualified'] } }
});

module.exports = mongoose.model('Agent', agentSchema);
