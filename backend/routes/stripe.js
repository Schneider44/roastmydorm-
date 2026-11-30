const express = require('express');
const router = express.Router();
const Stripe = require('stripe');
const User = require('../models/User');
const { auth } = require('../middleware/auth');
const { asyncHandler, errors } = require('../utils/helpers');

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_placeholder', {
  apiVersion: '2024-06-20'
});

const PRICE_ID = process.env.STRIPE_PRICE_ID;
const CLIENT_URL = process.env.CLIENT_URL || 'https://www.roastmydorm.com';

// ─────────────────────────────────────────────
// POST /api/stripe/create-checkout-session
// Creates a Stripe Checkout session for the $20/mo Premium subscription.
// Requires the user to be logged in (auth middleware).
// ─────────────────────────────────────────────
router.post('/create-checkout-session', auth, asyncHandler(async (req, res) => {
  if (!process.env.STRIPE_SECRET_KEY || !PRICE_ID) {
    throw errors.badRequest('Stripe is not configured. Set STRIPE_SECRET_KEY and STRIPE_PRICE_ID.');
  }

  const user = await User.findById(req.user._id);
  if (!user) throw errors.unauthorized('User not found.');

  // Reuse a Stripe customer if we already created one for this user.
  let customerId = user.stripeCustomerId;
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: user.email,
      name: `${user.firstName} ${user.lastName}`.trim(),
      metadata: { userId: user._id.toString() }
    });
    customerId = customer.id;
    user.stripeCustomerId = customerId;
    await user.save();
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    payment_method_types: ['card'],
    customer: customerId,
    line_items: [{ price: PRICE_ID, quantity: 1 }],
    // metadata is duplicated on subscription so the webhook can resolve the user
    // without a DB lookup if the customer object is missing the metadata.
    subscription_data: { metadata: { userId: user._id.toString() } },
    success_url: `${CLIENT_URL}/subscription-success.html?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${CLIENT_URL}/subscription-cancel.html`,
    allow_promotion_codes: true
  });

  res.json({ success: true, url: session.url, sessionId: session.id });
}));

// ─────────────────────────────────────────────
// GET /api/stripe/status
// Returns the current user's subscription status (for dashboard / UI gating).
// ─────────────────────────────────────────────
router.get('/status', auth, asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id)
    .select('subscriptionStatus stripeCurrentPeriodEnd stripeSubscriptionId');

  if (!user) throw errors.unauthorized('User not found.');

  res.json({
    success: true,
    data: {
      status: user.subscriptionStatus,
      currentPeriodEnd: user.stripeCurrentPeriodEnd,
      hasSubscription: Boolean(user.stripeSubscriptionId)
    }
  });
}));

// ─────────────────────────────────────────────
// POST /api/stripe/cancel
// Cancels the user's subscription at period end (they keep access until then).
// ─────────────────────────────────────────────
router.post('/cancel', auth, asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user || !user.stripeSubscriptionId) {
    throw errors.badRequest('No active subscription to cancel.');
  }

  const subscription = await stripe.subscriptions.update(user.stripeSubscriptionId, {
    cancel_at_period_end: true
  });

  res.json({
    success: true,
    message: 'Subscription will be canceled at the end of the current billing period.',
    cancelAt: subscription.cancel_at ? new Date(subscription.cancel_at * 1000) : null
  });
}));

// ─────────────────────────────────────────────
// POST /api/stripe/billing-portal
// Returns a URL to Stripe's hosted Customer Portal so the user can manage
// payment methods, invoices, and cancellation themselves.
// ─────────────────────────────────────────────
router.post('/billing-portal', auth, asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user || !user.stripeCustomerId) {
    throw errors.badRequest('No Stripe customer record. Subscribe first.');
  }

  const portal = await stripe.billingPortal.sessions.create({
    customer: user.stripeCustomerId,
    return_url: `${CLIENT_URL}/dashboard.html`
  });

  res.json({ success: true, url: portal.url });
}));

module.exports = router;

// ─────────────────────────────────────────────
// Webhook handler (exported separately because it needs raw body parsing —
// must be mounted in server.js BEFORE express.json()).
// ─────────────────────────────────────────────
const webhookHandler = async (req, res) => {
  const signature = req.headers['stripe-signature'];
  const secret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!secret) {
    console.error('[stripe webhook] STRIPE_WEBHOOK_SECRET is not set');
    return res.status(500).send('Webhook not configured');
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, signature, secret);
  } catch (err) {
    console.error('[stripe webhook] signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        const userId = session.metadata && session.metadata.userId;
        const subscriptionId = session.subscription;
        const customerId = session.customer;

        // Resolve user: prefer metadata, fall back to customer match
        let user = userId ? await User.findById(userId) : null;
        if (!user && customerId) user = await User.findOne({ stripeCustomerId: customerId });

        if (user && subscriptionId) {
          const sub = await stripe.subscriptions.retrieve(subscriptionId);
          user.subscriptionStatus = sub.status;
          user.stripeSubscriptionId = sub.id;
          user.stripeCustomerId = sub.customer;
          user.stripePriceId = sub.items.data[0] && sub.items.data[0].price.id;
          user.stripeCurrentPeriodEnd = new Date(sub.current_period_end * 1000);
          await user.save();
          console.log(`[stripe] subscription active for user ${user._id}`);
        }
        break;
      }

      case 'customer.subscription.updated':
      case 'customer.subscription.created': {
        const sub = event.data.object;
        const user = await User.findOne({ stripeCustomerId: sub.customer });
        if (user) {
          user.subscriptionStatus = sub.status;
          user.stripeSubscriptionId = sub.id;
          user.stripePriceId = sub.items.data[0] && sub.items.data[0].price.id;
          user.stripeCurrentPeriodEnd = new Date(sub.current_period_end * 1000);
          await user.save();
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const sub = event.data.object;
        const user = await User.findOne({ stripeCustomerId: sub.customer });
        if (user) {
          user.subscriptionStatus = 'inactive';
          user.stripeCurrentPeriodEnd = null;
          await user.save();
        }
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object;
        const user = await User.findOne({ stripeCustomerId: invoice.customer });
        if (user) {
          user.subscriptionStatus = 'past_due';
          await user.save();
        }
        break;
      }

      default:
        // Ignore other events
        break;
    }

    res.json({ received: true });
  } catch (err) {
    console.error('[stripe webhook] handler error:', err.message);
    res.status(500).json({ error: 'Webhook handler failed' });
  }
};

module.exports.webhookHandler = webhookHandler;

