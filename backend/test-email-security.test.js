describe('test email endpoint security', () => {
  let app;
  let sendVerificationEmail;
  const previous = {
    vercel: process.env.VERCEL,
    nodeEnv: process.env.NODE_ENV,
    jwtSecret: process.env.JWT_SECRET,
    refreshSecret: process.env.JWT_REFRESH_SECRET,
  };

  beforeAll(() => {
    process.env.VERCEL = '1';
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test-only-jwt-secret-not-production-32';
    process.env.JWT_REFRESH_SECRET = 'test-only-refresh-secret-not-production-32';
    jest.resetModules();
    jest.isolateModules(() => {
      const email = require('./utils/email');
      sendVerificationEmail = jest.spyOn(email, 'sendVerificationEmail');
      app = require('./server');
    });
  });

  afterAll(() => {
    if (sendVerificationEmail) sendVerificationEmail.mockRestore();
    if (previous.vercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previous.vercel;
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous.nodeEnv;
    if (previous.jwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous.jwtSecret;
    if (previous.refreshSecret === undefined) delete process.env.JWT_REFRESH_SECRET;
    else process.env.JWT_REFRESH_SECRET = previous.refreshSecret;
  });

  test('does not register a public email-sending route or call the mailer', () => {
    const registeredPaths = app._router.stack
      .filter((layer) => layer.route)
      .map((layer) => layer.route.path);

    expect(registeredPaths).not.toContain('/api/test-email');
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });
});
