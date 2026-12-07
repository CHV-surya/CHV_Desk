import { createApp } from './app.js';
import { env } from './config/env.js';
import { checkDatabaseConnection } from './db/index.js';
import cron from 'node-cron';
import { runRetentionCleanup } from './modules/retention/retention.service.js';
import { runChatAutoRetentionCleanup } from './modules/chat/chat.service.js';

const app = createApp();

const server = app.listen(env.PORT, async () => {
  console.log(`\n==============================================`);
  console.log(`🚀 WorkTrack Backend running on http://localhost:${env.PORT}`);
  console.log(`📡 Environment: ${env.NODE_ENV}`);
  console.log(`🌐 Allowed Frontend Origin: ${env.CLIENT_URL}`);
  
  const isDbReady = await checkDatabaseConnection();
  if (isDbReady) {
    console.log(`✅ Connected to Neon PostgreSQL successfully!`);
  } else {
    console.warn(`⚠️ Warning: Database connection check failed.`);
  }
  console.log(`==============================================\n`);

  // Monthly retention job: For local standalone server runtime only (in production on Vercel, Vercel Cron is used)
  if (!process.env.VERCEL && env.NODE_ENV !== 'production') {
    cron.schedule('5 0 1 * *', async () => {
      console.log('⏰ Running local dev retention cleanup...');
      try {
        const result = await runRetentionCleanup(false);
        console.log('✅ Local retention cleanup completed:', result.message);
      } catch (err) {
        console.error('❌ Local retention cleanup error:', err);
      }
    }, {
      timezone: 'Asia/Kolkata',
    });

    // Daily chat retention job (00:15 IST) for local standalone runtime
    cron.schedule('15 0 * * *', async () => {
      console.log('⏰ Running local dev chat auto-retention cleanup...');
      try {
        const result = await runChatAutoRetentionCleanup();
        console.log('✅ Local chat auto-retention check:', result.skipped ? result.reason : result.message);
      } catch (err) {
        console.error('❌ Local chat auto-retention error:', err);
      }
    }, {
      timezone: 'Asia/Kolkata',
    });
  }
});

process.on('SIGTERM', () => {
  console.log('SIGTERM signal received: closing HTTP server');
  server.close(() => {
    console.log('HTTP server closed');
  });
});

