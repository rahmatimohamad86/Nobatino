require('express-async-errors');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { appOrigin, nodeEnv } = require('./config/env');
const { optionalAuth } = require('./middleware/auth');
const { notFound, errorHandler } = require('./middleware/errors');
const authRoutes = require('./routes/auth');
const customerRoutes = require('./routes/customer');
const publicRoutes = require('./routes/public');
const appointmentRoutes = require('./routes/appointments');
const barberRoutes = require('./routes/barber');
const salonManagementRoutes = require('./routes/salon-management');
const financeRoutes = require('./routes/finance');
const subscriptionRoutes = require('./routes/subscriptions');
const accessControlRoutes = require('./routes/access-control');
const notificationRoutes = require('./routes/notifications');
const backupRoutes = require('./routes/backups');

const app = express();
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: nodeEnv === 'production' ? undefined : false,
  crossOriginEmbedderPolicy: false
}));
app.use(cors({ origin: appOrigin, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false }));
app.use('/api/auth/register', rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false }));

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'nobatino-api', version: '2.34.0' }));
app.use('/api', optionalAuth);
app.use('/api/auth', authRoutes);
app.use('/api/customer', customerRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/barber', barberRoutes);
app.use('/api/management', salonManagementRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/subscriptions', subscriptionRoutes);
app.use('/api/access-control', accessControlRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/backups', backupRoutes);
app.use(express.static(path.resolve(__dirname, '../../client')));
app.get('*', (_req, res) => res.sendFile(path.resolve(__dirname, '../../client/index.html')));
app.use(notFound);
app.use(errorHandler);

module.exports = { app };
